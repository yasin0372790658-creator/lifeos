// ═══════════════════════════════════════════════════════════════════════════════
// Habits v2 — React bridge
//
// One hook, one source of truth: useSyncedState('lifeos.habits'/'lifeos.goals')
// shared between the Habits page, the Goals page and the Dashboard widget.
// writeLog() is the SINGLE entry point for daily logging — it decides whether
// the log lands on the habit itself (simple habits) or on the active subgoal
// of the linked goal (advanced mode, spec §5).
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo } from 'react'
import { useSyncedState } from '../sync/hooks'
import type { GoalV2, HabitV2 } from './model'
import { isLegacyHabit, migrateHabits } from './migrate'
import { habitDailyTarget, logOf, withLog, withoutLog, qualityFromValue, DEFAULT_QUALITY_COLORS } from './quality'
import { todayKey } from './dates'
import { tableDailyTarget, withTableLog, recordTableTap, slotOfDay } from './table'

/** Quality colors از تنظیمات global — با override عادت در qualityColor اعمال می‌شود */
export const QUALITY_COLORS_KEY = 'lifeos.habits.v2.colors'

export function loadQualityColors(): typeof DEFAULT_QUALITY_COLORS {
  try {
    const raw = localStorage.getItem(QUALITY_COLORS_KEY)
    if (raw) return { ...DEFAULT_QUALITY_COLORS, ...(JSON.parse(raw) as object) } as typeof DEFAULT_QUALITY_COLORS
  } catch { /* ignore */ }
  return { ...DEFAULT_QUALITY_COLORS }
}

export function saveQualityColors(c: typeof DEFAULT_QUALITY_COLORS): void {
  try { localStorage.setItem(QUALITY_COLORS_KEY, JSON.stringify(c)) } catch { /* ignore */ }
}

/**
 * هدف روزانه‌ی مؤثر یک عادت — نسخه‌ی جدول/زیرهدف‌محور:
 *  ۱) حالت پیشرفته + هدف متصل → مقدار زیرهدف فعال (پلکانی، §3)
 *  ۲) عادت ساده با جدول چله → مقدار چله‌ی فعال
 *  ۳) وگرنه هدف ثابت خود عادت (فرم ساخت)
 */
export function effectiveDailyTarget(habit: HabitV2, goals?: GoalV2[]): number {
  if (habit.advanced_mode && habit.goal_id && goals?.length) {
    const goal = goals.find(g => String(g.id) === String(habit.goal_id))
    const sub = goal?.cycles.find(c => c.status === 'active')?.sub_goals.find(s => s.status === 'active')
    if (sub) return Math.max(0.0001, sub.target_value)
  }
  const t = tableDailyTarget(habit.table)
  if (t != null) return Math.max(0.0001, t)
  return habitDailyTarget(habit)
}

// ─── Store hook (shared by all three surfaces) ────────────────────────────────

export interface HabitsV2Store {
  habits: HabitV2[]
  setHabits: React.Dispatch<React.SetStateAction<HabitV2[]>>
  goals: GoalV2[]
  setGoals: React.Dispatch<React.SetStateAction<GoalV2[]>>
  /** خواندن امن هدفِ متصل */
  goalOf: (habit: HabitV2) => GoalV2 | undefined
  habitsOfGoal: (goalId: string) => HabitV2[]
}

export function useHabitsV2(): HabitsV2Store {
  const [habits, setHabits] = useSyncedState<any[]>('lifeos.habits', [])
  const [goals, setGoals] = useSyncedState<any[]>('lifeos.goals', [])

  // دفاع در برابر رکوردهای قدیمی که ممکن است از IndexedDB (نه فقط localStorage)
  // دوباره ظاهر شوند: هر بار شکل قدیمی دیدیم، به v2 تبدیل و مستقیم در localStorage
  // نوشته می‌شود؛ بعد با ایونت همگام‌سازی به همه‌ی نمونه‌ها (داشبورد/صفحه) اعلام می‌شود.
  // ❗ عمداً setHabits/setGoals صدا نمی‌زنیم: updater داخل useSyncedState خودش
  // localStorage می‌نویسد و ایونت dispatch می‌کند — یعنی setState داخل effect به
  // dispatch در فاز رندر و هشدار «Cannot update a component while rendering»
  // می‌انجامد. نوشتن مستقیم + ایونت = همگام‌سازی قانونی و رویدادمحور.
  const anyLegacy = habits.some(h => isLegacyHabit(h as unknown as Record<string, unknown>))
    || goals.some(g => !('cycles' in g && 'final_target_value' in g))
  useEffect(() => {
    if (!anyLegacy) return
    try {
      const res = migrateHabits(habits as never[], goals as never[])
      localStorage.setItem('lifeos.habits', JSON.stringify(res.habits))
      localStorage.setItem('lifeos.goals', JSON.stringify(res.goals))
      window.dispatchEvent(new CustomEvent('lifeos:synced-state:lifeos.habits', { detail: { from: 'habits-v2-migration' } }))
      window.dispatchEvent(new CustomEvent('lifeos:synced-state:lifeos.goals', { detail: { from: 'habits-v2-migration' } }))
    } catch { /* ignore */ }
  }, [anyLegacy]) // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => ({
    habits: habits as unknown as HabitV2[],
    setHabits: setHabits as unknown as React.Dispatch<React.SetStateAction<HabitV2[]>>,
    goals: goals as unknown as GoalV2[],
    setGoals: setGoals as unknown as React.Dispatch<React.SetStateAction<GoalV2[]>>,
    goalOf: (habit: HabitV2) => goals.find(g => String(g.id) === String(habit.goal_id)) as GoalV2 | undefined,
    habitsOfGoal: (goalId: string) => (habits as unknown as HabitV2[]).filter(h => String(h.goal_id) === String(goalId)),
  }), [habits, goals, setHabits, setGoals])
}

// ─── Migration bootstrap (defensive — runs once, idempotent) ──────────────────

/**
 * اگر داده‌ی localStorage هنوز قدیمی است، همان‌جا به v2 تبدیل می‌شود.
 * useSyncedState بعداً همین داده را به IndexedDB برمی‌گرداند.
 */
export function ensureV2Data(): void {
  try {
    const rawHabits = JSON.parse(localStorage.getItem('lifeos.habits') || '[]') as Record<string, unknown>[]
    const rawGoals = JSON.parse(localStorage.getItem('lifeos.goals') || '[]') as Record<string, unknown>[]
    const needs = rawHabits.some(isLegacyHabit) || rawGoals.some(g => !('cycles' in g && 'final_target_value' in g))
    if (!needs) return
    const res = migrateHabits(rawHabits as never[], rawGoals)
    localStorage.setItem('lifeos.habits', JSON.stringify(res.habits))
    localStorage.setItem('lifeos.goals', JSON.stringify(res.goals))
  } catch { /* ignore */ }
}

// ─── Log writing — the single entry point ─────────────────────────────────────

/**
 * کیفیتِ ثبت‌شده برای «روز تقویمی» یک عادت (خالی = undefined)
 * عادت جدول‌دار: مربعِ همان روز از start_date چله‌ی فعال تعیین می‌شود —
 * روز خارج بازه‌ی چله (قبل شروع/بعد پایان) → خالی.
 */
export function habitLogOf(habit: HabitV2, day: string, goals?: GoalV2[]) {
  if (habit.table) {
    const step = habit.table.steps.find(s => s.status === 'active')
    if (!step) return undefined
    const slot = slotOfDay(step, day, day)
    if (slot <= 0) return undefined
    return logOf(step.daily_logs, String(slot))
  }
  if (!habit.advanced_mode || !habit.goal_id || !goals) return logOf(habit.daily_logs, day)
  const goal = goals.find(g => String(g.id) === String(habit.goal_id))
  if (!goal) return logOf(habit.daily_logs, day)
  for (const cycle of goal.cycles) {
    if (cycle.status !== 'active') continue
    for (const sub of cycle.sub_goals) {
      const log = logOf(sub.daily_logs, day)
      if (log) return log
    }
  }
  return undefined
}

export interface LogSetters {
  setHabits: React.Dispatch<React.SetStateAction<HabitV2[]>>
  setGoals: React.Dispatch<React.SetStateAction<GoalV2[]>>
}

/**
 * ثبت/به‌روزرسانی/پاک‌کردن لاگ یک روز — مسیر درست (عادت یا زیرهدف فعال) را خودش انتخاب می‌کند.
 *
 * پارامتر اختیاری `goals`: برای تعیین «هدف مؤثر» (هدف روزانه از زیرهدف فعال یا
 * چله‌ی جدول) لازم است — عادت پیشرفته و عادت جدول‌دار بدون آن هم کار می‌کنند
 * ولی با آن دقیق‌ترند. جدول: «تاریخِ» لاگ = شماره‌ی مربع در چله‌ی فعال.
 *
 * ❗ عادت به‌صورت آبجکت کامل پاس داده می‌شود (نه فقط id) تا advanced_mode/goal_id
 * بدون خواندن از داخل updater مشخص شود — دو setState هم‌سطح و خارج از رندر:
 * هیچ‌وقت داخل updater یک setState، setState دیگری صدا زده نمی‌شود
 * (باگ React: «Cannot update a component while rendering a different component»).
 */
export function writeLog(
  setHabits: React.Dispatch<React.SetStateAction<HabitV2[]>>,
  setGoals: React.Dispatch<React.SetStateAction<GoalV2[]>>,
  habit: Pick<HabitV2, 'id' | 'advanced_mode' | 'goal_id'> & { table?: HabitV2['table'] },
  day: string,
  log: { actual_value: number; quality: 'complete' | 'incomplete' | 'emergency'; note?: string } | null,
  goals?: GoalV2[],
): void {
  const isAdvanced = !!(habit.advanced_mode && habit.goal_id)
  void isAdvanced // مسیر پیشرفته در ادامه با goal_id تعیین می‌شود

  // مسیر ۱ — عادت پیشرفته: لاگ روی زیرهدف فعالِ هدف متصل (§5)
  if (isAdvanced) {
    const goalId = String(habit.goal_id)
    setGoals(gs => gs.map(g => {
      if (String(g.id) !== goalId) return g
      const goal = g as unknown as GoalV2
      const cycles = goal.cycles.map(c => {
        if (c.status !== 'active') return c
        const idx = c.sub_goals.findIndex(s => s.status === 'active')
        if (idx < 0) return c
        const sub = c.sub_goals[idx]
        const nextLogs = log == null ? withoutLog(sub.daily_logs, day) : withLog(sub.daily_logs, { date: day, ...log })
        const nextSubs = [...c.sub_goals]
        nextSubs[idx] = { ...sub, daily_logs: nextLogs }
        return { ...c, sub_goals: nextSubs }
      })
      return { ...goal, cycles }
    }))
    // 🪞 روی خود عادت هم «آینه» می‌شود (upsert): اگر هدف/زیرهدف فعال پیدا نشود،
    // خواندن از daily_logs عادت هنوز مقدار درست می‌دهد — تیک هیچ‌وقت بی‌اثر
    // به نظر نمی‌رسد؛ سالنامه/شمارش‌ها (که از daily_logs می‌خوانند) هم
    // پیشرفت عادت‌های پیشرفته را می‌بینند.
    setHabits(hs => hs.map(h => String(h.id) === String(habit.id)
      ? { ...(h as unknown as HabitV2), daily_logs: log == null ? withoutLog((h as unknown as HabitV2).daily_logs, day) : withLog((h as unknown as HabitV2).daily_logs, { date: day, ...log }) } as unknown as (typeof hs)[number]
      : h))
    return
  }

  // مسیر ۲ — عادت ساده: لاگ مستقیم روی خود عادت
  setHabits(hs => hs.map(h => {
    if (String(h.id) !== String(habit.id)) return h
    const h2 = h as unknown as HabitV2
    // 📋 جدول چله: مسیر مخصوص — مربعِ درست از روی روز تقویمی تعیین می‌شود
    // (چند ثبتِ یک روز = یک مربع)؛ اگر چله پر شد خودکار بسته می‌شود.
    if (h2.table) return recordTableTap(h2, day, log) as unknown as (typeof hs)[number]
    const nextLogs = log == null ? withoutLog(h2.daily_logs, day) : withLog(h2.daily_logs, { date: day, ...log })
    const next: HabitV2 = { ...h2, daily_logs: nextLogs }
    return next as unknown as (typeof hs)[number]
  }))
}

/** مقدار/کیفیت امروز برای کنترل‌ها */
export function habitStateOfDay(habit: HabitV2, day: string, goals?: GoalV2[]): {
  log: ReturnType<typeof habitLogOf>
  value: number
  quality: 'complete' | 'incomplete' | 'emergency' | 'empty'
  target: number
  frac: number
} {
  const log = habitLogOf(habit, day, goals)
  const target = effectiveDailyTarget(habit, goals)
  const value = log?.actual_value ?? 0
  const quality = log?.quality ?? 'empty'
  return { log, value, quality, target, frac: Math.min(1, value / Math.max(1e-9, target)) }
}

/** آیا عادت امروز «کامل» است؟ (برای شمارش‌ها و استریک) */
export function habitDayComplete(habit: HabitV2, day: string, goals?: GoalV2[]): boolean {
  return habitStateOfDay(habit, day, goals).quality === 'complete'
}

/** استریک جدید: روزهای complete پشت‌سرهم — اما incomplete/اضطراری زنجیره را نمی‌شکنند (§1) */
export function computeV2Streak(habit: HabitV2, goals: GoalV2[] | undefined, anchor?: string): number {
  const streak = { n: 0 }
  const d = anchor ? new Date(anchor + 'T12:00:00') : new Date()
  if (isNaN(d.getTime())) return 0
  // امروز اگر ثبت نشده باشد، از دیروز شروع می‌کنیم (استریک تا پایان روز نمی‌میرد)
  if (!habitLogOf(habit, isoOf(d), goals)) d.setDate(d.getDate() - 1)
  while (true) {
    const log = habitLogOf(habit, isoOf(d), goals)
    if (log) {
      streak.n++
      d.setDate(d.getDate() - 1)
    } else {
      break
    }
  }
  return streak.n
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * ثبت سریع با کیفیت (تپ) — مقدار نماینده §4.2
 * goals اختیاری: هدف مؤثر (چله/زیرهدف) را دقیق‌تر تعیین می‌کند.
 */
export function tapQuality(
  setters: LogSetters,
  habit: HabitV2,
  day: string,
  next: 'complete' | 'incomplete' | 'emergency' | 'empty',
  goals?: GoalV2[],
): void {
  if (next === 'empty') {
    writeLog(setters.setHabits, setters.setGoals, habit, day, null, goals)
    return
  }
  const target = effectiveDailyTarget(habit, goals)
  const value = next === 'complete' ? target : next === 'incomplete' ? target * 0.5 : target * 0.25
  writeLog(setters.setHabits, setters.setGoals, habit, day, { actual_value: value, quality: next }, goals)
}

/** ثبت مقدار دقیق — کیفیت از آستانه‌ها محاسبه می‌شود (§4.2 sync دوطرفه) */
export function setValue(
  setters: LogSetters,
  habit: HabitV2,
  day: string,
  rawValue: number,
  note?: string,
  goals?: GoalV2[],
): void {
  const target = effectiveDailyTarget(habit, goals)
  if (rawValue <= 0) {
    writeLog(setters.setHabits, setters.setGoals, habit, day, null, goals)
    return
  }
  writeLog(setters.setHabits, setters.setGoals, habit, day, {
    actual_value: rawValue,
    quality: qualityFromValue(rawValue, target),
    note,
  }, goals)
}
