// ═══════════════════════════════════════════════════════════════════════════════
// Tests — habits-v2 engine (spec §3)
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  activeCycle, activeSubGoal, activeChain, overallProgress,
  increaseSubGoal, repeatSubGoal, advanceStage, nextStage,
  failGoal, recoverGoal, completeActiveSubGoal, setStage,
  makeSubGoal, subGoalDurationReached, subGoalReachedFinal,
} from '../engine'
import { addDays } from '../dates'
import type { GoalV2 } from '../model'

const T = '2026-09-01'

function mkGoal(over: Partial<GoalV2> = {}): GoalV2 {
  return {
    id: 'g1',
    title: 'هدف تست',
    created_at: 0,
    final_target_value: 60,
    unit: 'دقیقه',
    current_stage: 'habit_forming',
    cycles: [],
    habit_ids: [],
    ...over,
  }
}

function goalWithSub(target: number, duration: number, start = T): GoalV2 {
  const sub = makeSubGoal({ stage: 'habit_forming', target_value: target, duration_days: duration, start_day: start })
  return mkGoal({
    cycles: [{
      id: 'cy1', attempt_number: 1, status: 'active', started_at: start, sub_goals: [sub],
    }],
  })
}

describe('active chain resolution', () => {
  it('finds the active cycle and subgoal', () => {
    const g = goalWithSub(10, 40)
    expect(activeCycle(g)?.id).toBe('cy1')
    expect(activeSubGoal(g)?.target_value).toBe(10)
    expect(activeChain(g)?.cycle.id).toBe('cy1')
  })
  it('no active subgoal in an empty goal', () => {
    expect(activeSubGoal(mkGoal())).toBeUndefined()
    expect(overallProgress(mkGoal())).toBe(0)
  })
})

describe('overallProgress — فرمول §3.3', () => {
  it('min(1, subTarget / finalTarget)', () => {
    expect(overallProgress(goalWithSub(10, 40))).toBeCloseTo(10 / 60)
    expect(overallProgress(goalWithSub(30, 40))).toBeCloseTo(0.5)
  })
  it('caps at 1 and stays 1 through mastery/consolidation', () => {
    expect(overallProgress(goalWithSub(60, 40))).toBe(1)
    expect(overallProgress(goalWithSub(90, 40))).toBe(1)
  })
  it('drops proportionally after failure starts a smaller subgoal', () => {
    const g = failGoal(goalWithSub(60, 40), 5, 30, T)
    expect(overallProgress(g)).toBeCloseTo(5 / 60)
  })
})

describe('subgoal lifecycle — زنجیره‌ی on-demand §3.2', () => {
  it('increaseSubGoal appends a bigger subgoal starting the day after the chain end', () => {
    const g0 = goalWithSub(10, 5, T)
    const g1 = increaseSubGoal(g0, 20, 7, T)
    const subs = activeCycle(g1)!.sub_goals
    expect(subs).toHaveLength(2)
    expect(subs[0].status).toBe('active') // هنوز completed نشده — تصمیم کاربر جداست
    expect(subs[1].target_value).toBe(20)
    expect(subs[1].start_date).toBe(addDays(T, 5))
  })
  it('repeatSubGoal keeps the same value', () => {
    const g0 = goalWithSub(10, 5, T)
    const g1 = repeatSubGoal(g0, 10, T)
    const subs = activeCycle(g1)!.sub_goals
    expect(subs[1].target_value).toBe(10)
    expect(subs[1].duration_days).toBe(10)
  })
  it('completeActiveSubGoal marks actives completed', () => {
    const g0 = goalWithSub(10, 5, T)
    const g1 = completeActiveSubGoal(g0)
    expect(activeSubGoal(g1)).toBeUndefined()
    expect(activeCycle(g1)!.sub_goals[0].status).toBe('completed')
  })
  it('duration reach detection', () => {
    const sub = makeSubGoal({ stage: 'habit_forming', target_value: 10, duration_days: 5, start_day: T })
    expect(subGoalDurationReached(sub, addDays(T, 4))).toBe(false)
    expect(subGoalDurationReached(sub, addDays(T, 5))).toBe(true)
  })
  it('final value reach detection', () => {
    const g = goalWithSub(60, 5, T)
    expect(subGoalReachedFinal(g, activeSubGoal(g)!)).toBe(true)
    const g2 = goalWithSub(10, 5, T)
    expect(subGoalReachedFinal(g2, activeSubGoal(g2)!)).toBe(false)
  })
})

describe('stage transitions — §3.1', () => {
  it('nextStage path', () => {
    expect(nextStage('habit_forming')).toBe('mastery')
    expect(nextStage('mastery')).toBe('consolidation')
    expect(nextStage('consolidation')).toBeNull()
  })
  it('setStage changes manually from either page', () => {
    expect(setStage(goalWithSub(10, 5), 'mastery').current_stage).toBe('mastery')
  })
  it('advanceStage moves to mastery with the final value', () => {
    const g0 = goalWithSub(60, 5, T)
    const g1 = advanceStage(g0, 180, T)
    expect(g1.current_stage).toBe('mastery')
    const subs = activeCycle(g1)!.sub_goals
    expect(subs[1].target_value).toBe(60)
    expect(subs[1].stage).toBe('mastery')
    expect(g1.mastery_started_at).toBe(T)
  })
  it('advanceStage from consolidation is a no-op (endless)', () => {
    const g0 = setStage(goalWithSub(60, 5, T), 'consolidation')
    const g1 = advanceStage(g0, 30, T)
    expect(activeCycle(g1)!.sub_goals).toHaveLength(1)
  })
})

describe('failure — شکست §3.4', () => {
  it('archives the whole cycle, opens a new one from habit_forming', () => {
    const g0 = goalWithSub(60, 40, T)
    const g1 = failGoal(g0, 5, 30, T)
    expect(g1.cycles).toHaveLength(2)
    expect(g1.cycles[0].status).toBe('archived')
    expect(g1.cycles[0].archived_at).toBe(T)
    expect(g1.cycles[0].sub_goals[0].status).toBe('interrupted')
    const c2 = g1.cycles[1]
    expect(c2.status).toBe('active')
    expect(c2.attempt_number).toBe(2)
    expect(c2.sub_goals[0].stage).toBe('habit_forming')
    expect(c2.sub_goals[0].target_value).toBe(5) // کاربر از نو وارد کرده
    expect(g1.current_stage).toBe('habit_forming')
  })
  it('final_target_value untouched (§12.2)', () => {
    const g0 = goalWithSub(60, 40, T)
    const g1 = failGoal(g0, 5, 30, T)
    expect(g1.final_target_value).toBe(60)
  })
  it('optional failure note lands as an emergency log (§12.3)', () => {
    const g0 = goalWithSub(60, 40, T)
    const g1 = failGoal(g0, 5, 30, T, 'انگیزه‌ام رفت')
    expect(g1.cycles[1].sub_goals[0].daily_logs[0].note).toBe('انگیزه‌ام رفت')
  })
  it('works even in consolidation (§3.4 — هر مرحله‌ای)', () => {
    const g0 = setStage(goalWithSub(60, 5, T), 'consolidation')
    const g1 = failGoal(g0, 5, 30, T)
    expect(g1.current_stage).toBe('habit_forming')
    expect(g1.cycles).toHaveLength(2)
  })
})

describe('recovery — بازیابی §3.5', () => {
  it('same value, shorter user-chosen duration, same cycle', () => {
    const g0 = goalWithSub(10, 40, T)
    const g1 = recoverGoal(g0, 5, 'سفر بودم', addDays(T, 4))
    const cycle = activeCycle(g1)!
    expect(g1.cycles).toHaveLength(1) // همان cycle
    expect(cycle.sub_goals).toHaveLength(2)
    const oldSub = cycle.sub_goals[0]
    const newSub = cycle.sub_goals[1]
    expect(oldSub.status).toBe('interrupted')
    expect(oldSub.daily_logs).toEqual(g0.cycles[0].sub_goals[0].daily_logs) // دست‌نخورده
    expect(newSub.is_recovery).toBe(true)
    expect(newSub.recovery_note).toBe('سفر بودم')
    expect(newSub.target_value).toBe(10) // مقدار همان — کم نمی‌شود
    expect(newSub.duration_days).toBe(5) // کوتاه‌تر
    expect(newSub.start_date).toBe(addDays(T, 4))
  })
  it('empty note is rejected (اجباری)', () => {
    const g0 = goalWithSub(10, 40, T)
    expect(() => recoverGoal(g0, 5, '  ', T)).toThrow()
  })
})

describe('makeSubGoal invariants', () => {
  it('end_date = start + duration - 1', () => {
    const s = makeSubGoal({ stage: 'mastery', target_value: 60, duration_days: 30, start_day: T })
    expect(s.end_date).toBe(addDays(T, 29))
    expect(s.status).toBe('active')
  })
})
