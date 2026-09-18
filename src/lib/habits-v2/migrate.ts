// ═══════════════════════════════════════════════════════════════════════════════
// Habits v2 — Migration (one-time, versioned)
//
// Converts the legacy habit shape (history map, kinds simple/timed/numeric/
// progressive/quit) into the v2 model. Runs once per app start, guarded by a
// localStorage flag; records that already look v2 are left untouched.
//
//  • boolean history        → DailyLog complete (unticked days stay empty)
//  • numeric/timed history  → DailyLog via quality thresholds
//  • quit habits            → legacy passthrough (value ≤ cap = complete)
//  • progressive plans      → GoalV2 (final_target_value = finalValue) with an
//                             active first subgoal derived from elapsed days;
//                             past days become logs on that subgoal
//  • goalId links           → preserved (goal_id + goal.habit_ids)
// ═══════════════════════════════════════════════════════════════════════════════

import type { Cycle, GoalV2, HabitV2, LegacyHabit, SubGoal } from './model'
import { newId } from './model'
import { legacyValueToLog } from './quality'
import { addDays, todayKey } from './dates'
import { ensureStringId } from '../sync/db'

const MIGRATION_FLAG = 'lifeos.habits.v2.migrated'
const MIGRATION_VERSION = 1

/** آیا این رکورد هنوز از نوع قدیمی است؟ */
export function isLegacyHabit(h: Record<string, unknown>): boolean {
  return typeof (h as { type?: unknown }).type !== 'string'
    || !('advanced_mode' in h)
}

export interface MigrationResult {
  habits: HabitV2[]
  goals: GoalV2[]
  migratedCount: number
}

/** مهاجرت لیست کامل — idempotent (اجرای دوباره تغییری نمی‌دهد) */
export function migrateHabits(rawHabits: LegacyHabit[], rawGoals: Record<string, unknown>[]): MigrationResult {
  const goalsOut: GoalV2[] = rawGoals.map(g => coerceGoalV2(g))
  const goalIndex = new Map<string, GoalV2>()
  for (const g of goalsOut) goalIndex.set(String(g.id), g)

  const habitsOut: HabitV2[] = []
  let migrated = 0

  for (const raw of rawHabits) {
    const rec = raw as unknown as Record<string, unknown>
    if (!isLegacyHabit(rec)) {
      // از قبل v2 است — فقط pass-through
      habitsOut.push(rec as unknown as HabitV2)
      continue
    }
    migrated++
    habitsOut.push(migrateOne(raw, goalIndex, goalsOut))
  }

  return { habits: habitsOut, goals: goalsOut, migratedCount: migrated }
}

function migrateOne(raw: LegacyHabit, goalIndex: Map<string, GoalV2>, goalsOut: GoalV2[]): HabitV2 {
  const id = ensureStringId(raw.id)
  const logs: NonNullable<ReturnType<typeof legacyValueToLog>>[] = []

  for (const [day, value] of Object.entries(raw.history ?? {})) {
    const log = legacyValueToLog(raw, day, value)
    if (log) logs.push(log)
  }

  const isProgressive = raw.kind === 'progressive' && raw.progressive
  const advanced = !!isProgressive || !!raw.progressive
  const type: HabitV2['type'] =
    raw.kind === 'timed' ? 'timer'
    : raw.kind === 'numeric' || raw.kind === 'progressive' ? 'counter'
    : 'boolean'

  const habit: HabitV2 = {
    id,
    title: raw.title ?? 'عادت',
    icon: raw.icon ?? '🌟',
    color: raw.color ?? '#4B3F72',
    type,
    advanced_mode: advanced,
    target_minutes: raw.kind === 'timed' ? Math.max(1, raw.targetMinutes ?? 15) : undefined,
    target_count: type === 'counter' ? Math.max(1, raw.targetValue ?? 1) : undefined,
    unit: raw.unit,
    daily_logs: logs.sort((a, b) => a.date.localeCompare(b.date)),
    created_at: raw.createdAt ?? Date.now(),
    goal_id: raw.goalId != null ? ensureStringId(raw.goalId) : undefined,
  }

  // عادت پیشرفته → هدف v2 با زیرهدف جاری مشتق‌شده از موقعیت فعلی
  if (isProgressive && raw.progressive) {
    const cfg = raw.progressive
    const gid = habit.goal_id ?? newId('g')
    habit.goal_id = gid
    habit.advanced_mode = true
    let goal = goalIndex.get(gid)
    if (!goal) {
      goal = {
        id: gid,
        title: `🎯 ${habit.title} — رسیدن به ${cfg.finalValue} ${cfg.unit}`,
        created_at: Date.now(),
        final_target_value: cfg.finalValue,
        unit: cfg.unit,
        current_stage: 'habit_forming',
        cycles: [],
        habit_ids: [],
      }
      goalIndex.set(gid, goal)
      goalsOut.push(goal)
    }
    if (!goal.habit_ids.includes(id)) goal.habit_ids.push(id)
    if (goal.cycles.length === 0) {
      goal.cycles.push(buildProgressiveStartCycle(cfg, id, habit.daily_logs))
    }
  }

  return habit
}

function buildProgressiveStartCycle(
  cfg: NonNullable<LegacyHabit['progressive']>,
  habitId: string,
  habitLogs: HabitV2['daily_logs'],
): Cycle {
  const today = todayKey()
  const elapsed = Math.max(0, Math.floor((Date.now() - new Date(cfg.startDay + 'T12:00:00').getTime()) / 86_400_000))
  const cycleIndex = Math.floor(elapsed / Math.max(1, cfg.cycleDays))
  const step = Math.max(1, cfg.stepSize)
  const target = Math.min(cfg.finalValue, cfg.startValue + cycleIndex * step)
  const duration = Math.max(1, cfg.cycleDays)
  const start = addDays(today, -(elapsed % duration))

  const sub: SubGoal = {
    id: newId('sg'),
    stage: 'habit_forming',
    target_value: target,
    duration_days: duration,
    start_date: start,
    end_date: addDays(start, duration - 1),
    is_recovery: false,
    status: 'active',
    daily_logs: habitLogs.filter(l => l.date >= start),
  }

  const cycle: Cycle = {
    id: newId('cy'),
    attempt_number: 1,
    status: 'active',
    started_at: addDays(today, -elapsed),
    sub_goals: [sub],
  }
  void habitId
  return cycle
}

/** Goals قدیمی (فرمت فعلی Goals.tsx) → GoalV2 (سازگار با subGoals دستی) */
function coerceGoalV2(g: Record<string, unknown>): GoalV2 {
  if (isGoalV2(g)) return g as unknown as GoalV2
  const id = ensureStringId(g.id)
  const now = Date.now()
  return {
    id,
    title: String(g.title ?? 'هدف'),
    created_at: (g as { createdAt?: number }).createdAt ?? now,
    final_target_value: 1,
    unit: '',
    estimated_timeline: String((g as { deadline?: unknown }).deadline ?? '') || undefined,
    current_stage: 'habit_forming',
    cycles: [{
      id: newId('cy'),
      attempt_number: 1,
      status: 'active',
      started_at: todayKey(),
      sub_goals: [],
    }],
    habit_ids: [],
  }
}

function isGoalV2(g: Record<string, unknown>): boolean {
  return 'cycles' in g && 'final_target_value' in g
}

// ─── Runner (یک‌بار در شروع برنامه، قبل از رندر صفحات) ─────────────────────────

/**
 * اجرای مهاجرت روی داده‌ی localStorage فعلی.
 * برمی‌گرداند: (habits, goals) جدید — caller آنها را در useSyncedState می‌نویسد.
 * با فلگ نسخه‌دار، فقط یک‌بار اجرا می‌شود.
 */
export function runMigrationIfNeeded(): { habits: LegacyHabit[]; goals: Record<string, unknown>[] } | null {
  try {
    if (Number(localStorage.getItem(MIGRATION_FLAG) ?? 0) >= MIGRATION_VERSION) return null
    const rawHabits = JSON.parse(localStorage.getItem('lifeos.habits') || '[]') as LegacyHabit[]
    const rawGoals = JSON.parse(localStorage.getItem('lifeos.goals') || '[]') as Record<string, unknown>[]
    const res = migrateHabits(rawHabits, rawGoals)
    localStorage.setItem('lifeos.habits', JSON.stringify(res.habits))
    localStorage.setItem('lifeos.goals', JSON.stringify(res.goals))
    localStorage.setItem(MIGRATION_FLAG, String(MIGRATION_VERSION))
    return { habits: res.habits as unknown as LegacyHabit[], goals: res.goals as unknown as Record<string, unknown>[] }
  } catch {
    return null
  }
}

