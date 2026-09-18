// ═══════════════════════════════════════════════════════════════════════════════
// Habits v2 — Engine (spec §3, §5)
//
// Goal/Cycle/SubGoal lifecycle: on-demand subgoal chains, stage transitions,
// overall progress bar, Failure (§3.4) and Recovery (§3.5).
// Pure functions operating on plain GoalV2 objects — the caller persists them
// through useSyncedState('lifeos.goals').
// ═══════════════════════════════════════════════════════════════════════════════

import type { Cycle, GoalV2, Stage, SubGoal } from './model'
import { newId } from './model'
import { dateKey, addDays } from './dates'

// ─── Date helpers (date-string based) ─────────────────────────────────────────

/** روز جاری به‌صورت ISO — از دیتس مشترک استفاده می‌کنیم تا تست‌پذیر باشد */
export { dateKey as isoToday, addDays }

// ─── Active chain resolution ──────────────────────────────────────────────────

/** Cycle فعال فعلی (اولین active) — یا undefined */
export function activeCycle(goal: GoalV2): Cycle | undefined {
  return goal.cycles.find(c => c.status === 'active')
}

/** زیرهدف فعال فعلی (اولین active داخل cycle فعال) */
export function activeSubGoal(goal: GoalV2): SubGoal | undefined {
  return activeCycle(goal)?.sub_goals.find(s => s.status === 'active')
}

/** زیرهدف فعال + cycle والدش */
export function activeChain(goal: GoalV2): { cycle: Cycle; sub: SubGoal } | undefined {
  const cycle = activeCycle(goal)
  if (!cycle) return undefined
  const sub = cycle.sub_goals.find(s => s.status === 'active')
  return sub ? { cycle, sub } : undefined
}

/**
 * زیرهدف فعلی برای «امروز»: اگر زیرهدف فعالِ در بازه باشد همان، وگرنه اگر
 * فعالِ تمام‌شده (سررسیدش گذشته) باشد همان — تا UI پرسش «زیرهدف بعدی» نشان دهد.
 */
export function subGoalForDay(goal: GoalV2, day: string): SubGoal | undefined {
  const sub = activeSubGoal(goal)
  return sub ?? undefined
}

/** آیا زیرهدف فعال، روزهای duration_days خودش را کامل کرده؟ */
export function subGoalDurationReached(sub: SubGoal, day: string): boolean {
  return day > sub.end_date
}

/** آیا مقدار زیرهدف فعال به مقدار نهایی هدف رسیده؟ (نقطه‌ی گذار مرحله) */
export function subGoalReachedFinal(goal: GoalV2, sub: SubGoal): boolean {
  return sub.target_value >= goal.final_target_value
}

// ─── Progress bar (§3.3) ──────────────────────────────────────────────────────

/**
 * نوار پیشرفت کلی هدف:
 *   min(1, activeSubGoal.target_value / goal.final_target_value)
 * در mastery/consolidation همیشه ۱ است (target == final). با شکست/بازیابی
 * که زیرهدفِ کوچک‌تری شروع می‌شود، نوار متناسب افت می‌کند.
 */
export function overallProgress(goal: GoalV2): number {
  const sub = activeSubGoal(goal)
  if (!sub) return 0
  return Math.min(1, sub.target_value / Math.max(1e-9, goal.final_target_value))
}

// ─── Stage transitions (§3.1) ─────────────────────────────────────────────────

/** تغییر دستی مرحله — از هر دو بخش عادت‌ها و اهداف (§7) */
export function setStage(goal: GoalV2, stage: Stage): GoalV2 {
  return { ...goal, current_stage: stage }
}

/**
 * گذار خودکار به مرحله‌ی بعد وقتی زیرهدفِ با مقدار نهایی تمام شد و کاربر
 * «برو به مرحله‌ی بعدی» را انتخاب کرده است (§3.2).
 */
export function nextStage(stage: Stage): Stage | null {
  if (stage === 'habit_forming') return 'mastery'
  if (stage === 'mastery') return 'consolidation'
  return null // تثبیت — پایان مسیر
}

// ─── SubGoal construction ─────────────────────────────────────────────────────

export interface NewSubGoalInput {
  stage: Stage
  target_value: number
  duration_days: number
  start_day: string
  is_recovery?: boolean
  recovery_note?: string
}

export function makeSubGoal(input: NewSubGoalInput): SubGoal {
  const duration = Math.max(1, Math.round(input.duration_days))
  return {
    id: newId('sg'),
    stage: input.stage,
    target_value: Math.max(0.0001, input.target_value),
    duration_days: duration,
    start_date: input.start_day,
    end_date: addDays(input.start_day, duration - 1),
    is_recovery: input.is_recovery ?? false,
    recovery_note: input.is_recovery ? (input.recovery_note ?? '') : undefined,
    status: 'active',
    daily_logs: [],
  }
}

function makeCycle(attempt: number, start_day: string, sub: SubGoal): Cycle {
  return {
    id: newId('cy'),
    attempt_number: attempt,
    status: 'active',
    started_at: start_day,
    sub_goals: [sub],
  }
}

/** آخرین روزِ ثبت‌شده در کل زنجیره — برای پیوستگی start زیرهدف بعدی */
function chainEndDay(goal: GoalV2): string | undefined {
  const cycle = activeCycle(goal)
  if (!cycle || cycle.sub_goals.length === 0) return undefined
  return cycle.sub_goals[cycle.sub_goals.length - 1].end_date
}

// ─── On-demand subgoal actions (§3.2) ─────────────────────────────────────────

/**
 * «افزایش بده» — زیرهدف بعدی با مقدار و مدتِ دلخواه کاربر.
 * بعد از اتمام زیرهدف قبلی صدا زده می‌شود؛ زیرهدف قبلی completed می‌ماند.
 */
export function increaseSubGoal(
  goal: GoalV2,
  next_target_value: number,
  next_duration_days: number,
  today: string,
): GoalV2 {
  const cycle = activeCycle(goal)
  if (!cycle) return goal
  const stage = goal.current_stage
  const start = addDays(chainEndDay(goal) ?? today, 1)
  const sub = makeSubGoal({ stage, target_value: next_target_value, duration_days: next_duration_days, start_day: start })
  return replaceGoal(goal, {
    ...goal,
    cycles: goal.cycles.map(c => c.id === cycle.id ? { ...c, sub_goals: [...c.sub_goals, sub] } : c),
  })
}

/**
 * «همین مقدار رو ادامه بده» — زیرهدف جدید با همان مقدار قبلی (بدون سقف تکرار).
 */
export function repeatSubGoal(goal: GoalV2, next_duration_days: number, today: string): GoalV2 {
  const chain = activeChain(goal)
  if (!chain) return goal
  return increaseSubGoal(goal, chain.sub.target_value, next_duration_days, today)
}

/**
 * «برو به مرحله‌ی بعدی» — بعد از رسیدن به مقدار نهایی (§3.2).
 * mastery: همان مقدار نهایی برای بازه‌ی ملکه‌سازی. consolidation: بی‌پایان ادامه.
 */
export function advanceStage(
  goal: GoalV2,
  next_duration_days: number,
  today: string,
): GoalV2 {
  const ns = nextStage(goal.current_stage)
  if (!ns) return goal // تثبیت — ادامه با همان مقدار
  const chain = activeChain(goal)
  const target = chain?.sub.target_value ?? goal.final_target_value
  const g2: GoalV2 = {
    ...goal,
    current_stage: ns,
    mastery_started_at: ns === 'mastery' ? today : goal.mastery_started_at,
  }
  return increaseSubGoal(g2, target, next_duration_days, today)
}

// ─── Completing the active subgoal ────────────────────────────────────────────

/** علامت‌گذاری زیرهدف فعال به‌عنوان completed (وقتی duration تمام شد و کاربر تصمیم داد) */
export function completeActiveSubGoal(goal: GoalV2): GoalV2 {
  const cycle = activeCycle(goal)
  if (!cycle) return goal
  return replaceGoal(goal, {
    ...goal,
    cycles: goal.cycles.map(c => c.id === cycle.id ? {
      ...c,
      sub_goals: c.sub_goals.map(s => s.status === 'active' ? { ...s, status: 'completed' as const } : s),
    } : c),
  })
}

// ─── Failure (§3.4) — full reset ──────────────────────────────────────────────

/**
 * «شکست»: آرشیو کامل زنجیره‌ی فعلی + Cycle جدید از habit_forming.
 * مقدار و مدت زیرهدف اول را کاربر از نو وارد می‌کند (هیچ reuse نیست).
 * final_target_value دست‌نخورده می‌ماند (§12.2).
 */
export function failGoal(goal: GoalV2, first_target_value: number, first_duration_days: number, today: string, note?: string): GoalV2 {
  const attempt = (goal.cycles.reduce((m, c) => Math.max(m, c.attempt_number), 0) ?? 0) + 1
  const sub = makeSubGoal({ stage: 'habit_forming', target_value: first_target_value, duration_days: first_duration_days, start_day: today })
  if (note) sub.daily_logs.push({ date: today, actual_value: 0, quality: 'emergency', note })
  const cycle = makeCycle(attempt, today, sub)
  return replaceGoal(goal, {
    ...goal,
    current_stage: 'habit_forming',
    mastery_started_at: undefined,
    cycles: [
      ...goal.cycles.map(c => c.status === 'active'
        ? {
            ...c,
            status: 'archived' as const,
            archived_at: today,
            sub_goals: c.sub_goals.map(s => s.status === 'active' ? { ...s, status: 'interrupted' as const } : s),
          }
        : c),
      cycle,
    ],
  })
}

// ─── Recovery (§3.5) — soft restart inside the same cycle ─────────────────────

/**
 * «بازیابی عادت»: زیرهدف نیمه‌کاره با همان داده‌هایش بایگانی می‌شود
 * (status=interrupted، هیچ لاگی تغییر نمی‌کند) و زیرهدف جدید با همان مقدار
 * ولی مدتِ کوتاه‌ترِ انتخابی کاربر ساخته می‌شود؛ is_recovery=true و
 * recovery_note اجباری. داخل همان Cycle و همان مرحله.
 */
export function recoverGoal(
  goal: GoalV2,
  shorter_duration_days: number,
  recovery_note: string,
  today: string,
): GoalV2 {
  const chain = activeChain(goal)
  if (!chain) return goal
  const { cycle, sub } = chain
  if (!recovery_note.trim()) throw new Error('recovery_note is mandatory (§3.5)')
  const newSub = makeSubGoal({
    stage: sub.stage,
    target_value: sub.target_value, // همان مقدار — کم نمی‌شود
    duration_days: shorter_duration_days, // کوتاه‌تر، انتخاب کاربر
    start_day: today,
    is_recovery: true,
    recovery_note: recovery_note.trim(),
  })
  return replaceGoal(goal, {
    ...goal,
    cycles: goal.cycles.map(c => c.id === cycle.id ? {
      ...c,
      sub_goals: [
        ...c.sub_goals.map(s => s.id === sub.id ? { ...s, status: 'interrupted' as const } : s),
        newSub,
      ],
    } : c),
  })
}

// ─── Cycle history view (§3.4) ────────────────────────────────────────────────

/** همه‌ی تلاش‌ها برای «تاریخچه‌ی تلاش‌ها / Cycles» */
export function allCycles(goal: GoalV2): Cycle[] {
  return [...goal.cycles].sort((a, b) => a.attempt_number - b.attempt_number)
}

// ─── internal ─────────────────────────────────────────────────────────────────

/** جایگذاری امن هدف در آرایه‌ی اهداف — caller فقط نتیجه را persist می‌کند */
export function replaceGoal(goal: GoalV2, next: GoalV2): GoalV2 {
  void goal
  return next
}
