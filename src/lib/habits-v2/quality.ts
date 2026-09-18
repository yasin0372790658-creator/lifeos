// ═══════════════════════════════════════════════════════════════════════════════
// Habits v2 — Quality (spec §4, §10)
//
// Thresholds, quick-tap representative values, aggregate day-score and
// color resolution (global from Settings, per-habit override — §10).
// Pure functions only — fully testable.
// ═══════════════════════════════════════════════════════════════════════════════

import type { DailyLog, HabitV2, LegacyHabit, LogQuality, QualityColors } from './model'

// ─── Thresholds (§4.1) ────────────────────────────────────────────────────────

export const QUALITY_THRESHOLD = {
  complete: 1,     // مقدار واقعی ≥ ۱۰۰٪ هدف روزانه
  incomplete: 0.5, // ۵۰٪ ≤ مقدار < ۱۰۰٪
  // اضطراری: < ۵۰٪ (یا دستی ثبت‌شده)
} as const

/** مقادیر نماینده‌ی تپ سریع (§4.2) — نسخه‌ی اول هاردکد (§12.4) */
export const QUICK_TAP_VALUE = {
  complete: 1,
  incomplete: 0.5,
  emergency: 0.25,
} as const

/** هدف روزانه‌ی مؤثر یک عادت (بر اساس نوع) */
export function habitDailyTarget(h: HabitV2): number {
  if (h.type === 'timer') return Math.max(1, h.target_minutes ?? 15)
  if (h.type === 'counter') return Math.max(1, h.target_count ?? 1)
  return 1 // boolean — تیکی: هدف = ۱
}

/** محاسبه‌ی کیفیت از مقدار واقعی نسبت به هدف روزانه (§4.1) */
export function qualityFromValue(actualValue: number, dailyTarget: number): LogQuality {
  const frac = actualValue / Math.max(1e-9, dailyTarget)
  if (frac >= QUALITY_THRESHOLD.complete) return 'complete'
  if (frac >= QUALITY_THRESHOLD.incomplete) return 'incomplete'
  return 'emergency'
}

/** مقدار نماینده‌ی تپ سریع برای یک کیفیت (بخش ۴.۲) */
export function quickTapValue(quality: LogQuality, dailyTarget: number): number {
  return QUICK_TAP_VALUE[quality] * dailyTarget
}

// ─── Log helpers ──────────────────────────────────────────────────────────────

export function logOf(logs: DailyLog[] | undefined, day: string): DailyLog | undefined {
  return (logs ?? []).find(l => l.date === day)
}

export function withLog(logs: DailyLog[] | undefined, log: DailyLog): DailyLog[] {
  const rest = (logs ?? []).filter(l => l.date !== log.date)
  return [...rest, log].sort((a, b) => a.date.localeCompare(b.date))
}

export function withoutLog(logs: DailyLog[] | undefined, day: string): DailyLog[] {
  return (logs ?? []).filter(l => l.date !== day)
}

// ─── Colors (§10) ─────────────────────────────────────────────────────────────

export const DEFAULT_QUALITY_COLORS: QualityColors = {
  complete: '#2E7D5B',
  incomplete: '#F2A65A',
  emergency: '#E05A5A',
}

/** رنگ نهایی یک کیفیت: override هر عادت ← تنظیم global (§10 — اولویت اول global) */
export function qualityColor(
  quality: LogQuality,
  globalColors: QualityColors,
  habit?: HabitV2,
): string {
  if (habit?.color_overrides?.[quality]) return habit.color_overrides[quality] as string
  return globalColors[quality]
}

// ─── Aggregate day score (§5) ─────────────────────────────────────────────────

/**
 * امتیاز یک روز وقتی چند عادت با هم دیده می‌شوند (فرمول §5):
 *   dayScore = (کامل×1 + ناقص×0.5 + اضطراری×0.25) / تعداد عادت‌های فعال آن روز
 * بین ۰ و ۱ — برای شدت رنگ گرادیان تقویم تجمیعی (§6.1).
 */
export function dayScore(habits: HabitV2[], day: string): number {
  let score = 0
  let counted = 0
  for (const h of habits) {
    const log = logOf(h.daily_logs, day)
    if (!log) continue // خالی — در مخرج هم حساب نمی‌شود
    counted++
    if (log.quality === 'complete') score += 1
    else if (log.quality === 'incomplete') score += 0.5
    else if (log.quality === 'emergency') score += 0.25
  }
  if (counted === 0) return 0
  return score / counted
}

// ─── Migration helpers (threshold-based conversion of old history) ────────────

/**
 * تبدیل یک مقدار قدیمی history به DailyLog.
 *  - boolean: true → complete (تیک)، false → نادیده (روز خالی)
 *  - number (عددی/زمانی): بر اساس آستانه‌ها
 *  - quit (سقف مجاز): مقدار ≤ سقف = complete، وگرنه emergency
 */
export function legacyValueToLog(
  h: LegacyHabit,
  day: string,
  raw: boolean | number | undefined,
): DailyLog | null {
  if (h.kind === 'quit') {
    if (typeof raw !== 'number') return null
    const cap = h.targetValue ?? 0
    return { date: day, actual_value: raw, quality: raw <= cap ? 'complete' : 'emergency' }
  }
  if (typeof raw === 'boolean') {
    if (!raw) return null // روز تیک‌نخورده = خالی (نه شکست)
    return { date: day, actual_value: 1, quality: 'complete' }
  }
  if (typeof raw === 'number') {
    if (raw <= 0) return null
    const target = h.kind === 'timed' ? Math.max(1, h.targetMinutes ?? 15) : Math.max(1, h.targetValue ?? 1)
    return { date: day, actual_value: raw, quality: qualityFromValue(raw, target) }
  }
  return null
}
