// ═══════════════════════════════════════════════════════════════════════════════
// Habit utils — shared logic between the Habits page and the Dashboard widget.
// Single source of truth for: today key, streak computation, per-day counts
// for the yearly grid. Pure functions → fully testable.
// ═══════════════════════════════════════════════════════════════════════════════

export interface HabitLike {
  id: number | string
  history?: Record<string, boolean | number>
  done?: boolean
  kind?: 'simple' | 'timed' | 'numeric'
  targetValue?: number
}

export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function todayKey(): string {
  return dateKey(new Date())
}

/**
 * Current streak: consecutive days done, ending today (or yesterday if today
 * is not yet done — a streak doesn't break until the day actually passes).
 * Numeric habits: a day counts when the stored NUMBER reaches `targetValue`.
 */
export function computeStreak(
  history: Record<string, boolean | number> | undefined,
  anchor?: string,
  targetValue?: number,
  isDoneDayFn?: (raw: number | boolean | undefined, key: string) => boolean,
): number {
  if (!history) return 0
  const isDoneDay = (key: string): boolean => {
    if (isDoneDayFn) return isDoneDayFn(history[key], key)
    const raw = history[key]
    if (typeof raw === 'number') {
      return targetValue != null ? raw >= targetValue : raw > 0
    }
    return raw === true
  }
  let streak = 0
  const d = anchor ? new Date(anchor + 'T12:00:00') : new Date()
  if (d.toString() === 'Invalid Date') return 0
  const today = dateKey(d)
  if (isDoneDay(today)) streak = 1
  // walk backwards from today (or yesterday when today not done)
  d.setDate(d.getDate() - 1)
  while (true) {
    const key = dateKey(d)
    if (isDoneDay(key)) {
      streak++
      d.setDate(d.getDate() - 1)
    } else {
      break
    }
  }
  return streak
}

/**
 * Per-day counts for the yearly grid: for each day key (oldest → newest),
 * how many habits were done.
 * Numeric habits count when the stored number reaches their daily target.
 * Progressive habits use their per-day target (grace/min days included).
 */
export function dayCounts(habits: NumericHabitLike[], dayKeys: string[]): number[] {
  return dayKeys.map(key => habits.reduce((n, h) => n + (habitDayDone(h, key, h.history?.[key]) ? 1 : 0), 0))
}

/** Build the list of day keys ending today, oldest first (length = rows*cols) */
export function lastNDayKeys(n: number, anchor?: string): string[] {
  const keys: string[] = []
  const d = anchor ? new Date(anchor + 'T12:00:00') : new Date()
  for (let i = n - 1; i >= 0; i--) {
    const cur = new Date(d)
    cur.setDate(d.getDate() - i)
    keys.push(dateKey(cur))
  }
  return keys
}

/** How many habits were done on a specific day */
export function doneOnDay(habits: NumericHabitLike[], key: string): number {
  return habits.reduce((n, h) => n + (habitDayDone(h, key, h.history?.[key]) ? 1 : 0), 0)
}

// ─── Timed habits (عادت زمانی) ────────────────────────────────────────────────

/** مجموع دقیقه‌های ثبت‌شده‌ی امروز برای یک عادت زمانی (از لیست تمرکز) */
export function habitMinutesToday(sessions: any[], habitId: any, day: string): number {
  return (sessions || [])
    .filter(s => s && s.habitId != null && String(s.habitId) === String(habitId) && s.dateKey === day)
    .reduce((n, s) => n + (s.minutes || 0), 0)
}

// ─── Numeric habits (عادت عددی — مثلاً ۱۰ صفحه مطالعه در روز) ─────────────────

export interface NumericHabitLike {
  kind?: 'simple' | 'timed' | 'numeric' | 'progressive' | 'quit'
  targetValue?: number
  progressive?: ProgressiveConfig
  history?: Record<string, number | boolean>
}

// ─── Progressive habit (عادت پیشرفته/پلکانی) ─────────────────────────────────
// هدف روزانه به‌مرور بالا می‌رود: هر «cycleDays» روز، هدف «stepSize» واحد
// اضافه می‌شود تا به «finalValue» برسد. در هر پله، «graceDays» روزِ آخر
// با نصف هدف و «minDays» روزِ آخرِ آن با حداقل مقدار قابل قبول است.

export interface ProgressiveConfig {
  startValue: number      // مقدار روز اول (مثلاً ۵)
  finalValue: number      // مقدار نهایی هدف بزرگ (مثلاً ۶۰)
  unit: string            // 'دقیقه' | 'صفحه' | …
  cycleDays: number       // طول هر پله (مثلاً ۴۰ روز)
  stepSize: number        // افزایش در هر پله (مثلاً +۵)
  graceDays: number       // روزهای آسان (نصف هدف) در هر پله
  minDays: number         // روزهای حداقل در هر پله
  minFloorValue: number   // حداقل مقدار روز سخت (مثلاً ۱)
  startDay: string        // شروع برنامه 'YYYY-MM-DD'
}

export type ProgressiveDayType = 'full' | 'grace' | 'min'

/** ردیف پیش‌نمایش برنامه‌ی رشد (برای مودال) */
export interface ProgressivePreviewRow {
  cycle: number
  from: number
  to: number
  target: number
  grace: number
  min: number
}

export function buildProgressivePreview(cfg: ProgressiveConfig, maxRows: number = 6): ProgressivePreviewRow[] {
  const cycleDays = Math.max(1, Math.round(cfg.cycleDays))
  const cyclesNeeded = Math.max(1, Math.ceil((cfg.finalValue - cfg.startValue) / Math.max(1, cfg.stepSize)) + 1)
  const rows: ProgressivePreviewRow[] = []
  const cap = Math.min(cyclesNeeded, maxRows)
  for (let i = 0; i < cap; i++) {
    const target = Math.min(cfg.finalValue, cfg.startValue + i * Math.max(1, cfg.stepSize))
    const minDays = Math.max(0, Math.round(cfg.minDays))
    const graceDays = Math.max(0, Math.round(cfg.graceDays))
    const half = Math.round((target / 2) * 10) / 10
    rows.push({
      cycle: i + 1,
      from: i * cycleDays + 1,
      to: (i + 1) * cycleDays,
      target,
      grace: graceDays > 0 ? half : 0,
      min: minDays > 0 ? Math.max(1, cfg.minFloorValue) : 0,
    })
    if (target >= cfg.finalValue) break
  }
  return rows
}

/** هدفِ یک روز مشخص برای عادت پیشرفته + نوع آن روز */
export function progressiveDayInfo(
  cfg: ProgressiveConfig | undefined,
  day: string,
): { target: number; dayType: ProgressiveDayType; cycleIndex: number; dayInCycle: number; daysSince: number } | null {
  if (!cfg) return null
  const cycleDays = Math.max(1, Math.round(cfg.cycleDays))
  const start = new Date(cfg.startDay + 'T12:00:00')
  const cur = new Date(day + 'T12:00:00')
  if (isNaN(start.getTime()) || isNaN(cur.getTime())) return null
  const daysSince = Math.max(0, Math.round((cur.getTime() - start.getTime()) / 86_400_000))
  const cycleIndex = Math.floor(daysSince / cycleDays)
  const dayInCycle = daysSince % cycleDays
  const rawTarget = Math.min(cfg.finalValue, cfg.startValue + cycleIndex * Math.max(1, cfg.stepSize))
  const minStart = cycleDays - Math.max(0, Math.round(cfg.minDays))
  const graceStart = minStart - Math.max(0, Math.round(cfg.graceDays))

  if (cfg.minDays > 0 && dayInCycle >= minStart) {
    return { target: Math.max(1, cfg.minFloorValue), dayType: 'min', cycleIndex, dayInCycle, daysSince }
  }
  if (cfg.graceDays > 0 && dayInCycle >= graceStart) {
    const half = Math.round((rawTarget / 2) * 10) / 10
    return { target: Math.max(cfg.minFloorValue || 1, half), dayType: 'grace', cycleIndex, dayInCycle, daysSince }
  }
  return { target: rawTarget, dayType: 'full', cycleIndex, dayInCycle, daysSince }
}

/** آیا مقدار ثبت‌شده برای این روز کافی است؟ (عادت عددی/پیشرفته/ترک) */
export function habitDayDone(habit: NumericHabitLike, day: string, rawValue: number | boolean | undefined): boolean {
  if (typeof rawValue === 'number') {
    // ترک عادت: مقدارِ امروز باید «کمتر یا مساوی» هدف مجاز باشد
    if (habit.kind === 'quit') {
      const target = habit.progressive
        ? (progressiveDayInfo(habit.progressive, day)?.target ?? habit.targetValue ?? 0)
        : (habit.targetValue ?? 0)
      return rawValue <= target
    }
    if (habit.kind === 'progressive' && habit.progressive) {
      const info = progressiveDayInfo(habit.progressive, day)
      return info ? rawValue >= info.target : rawValue > 0
    }
    return rawValue >= Math.max(1, habit.targetValue || 1)
  }
  return rawValue === true
}

/** هدف مجاز «یک روز» برای عادت (عددی: حداقل لازم · ترک: سقف مجاز · پیشرفته: هدف پلکانی) */
export function habitTargetOfDay(habit: NumericHabitLike, day: string): number {
  if (habit.kind === 'progressive' && habit.progressive) {
    return progressiveDayInfo(habit.progressive, day)?.target ?? 1
  }
  if (habit.kind === 'quit') {
    return habit.progressive
      ? (progressiveDayInfo(habit.progressive, day)?.target ?? habit.targetValue ?? 0)
      : (habit.targetValue ?? 0)
  }
  return Math.max(1, habit.targetValue || 1)
}

/** وضعیت امروز یک عادت عددی/پیشرفته/ترک */
export function numericState(habit: NumericHabitLike, day: string): { value: number; target: number; done: boolean; pct: number } {
  const raw = habit.history?.[day]
  const value = typeof raw === 'number' ? raw : 0
  const target = habitTargetOfDay(habit, day)
  const done = habitDayDone(habit, day, raw)
  const pct = Math.min(1, value / Math.max(1, target))
  return { value, target, done, pct }
}
