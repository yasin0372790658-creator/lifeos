// ═════════════════════════════ habit table (chelleh) ═══════════════════════════
//
// منطق خالص «جدول چله» — بازطراحی جدول‌محور بخش عادت‌ها (درخواست کاربر).
//
// قواعد (نسخه‌ی ۳ — تاریخ‌محور):
//  ۱) هر چله یک start_date دارد؛ مربع n = start_date + (n−1) روز.
//  ۲) روزهای آینده‌ی چله قفل‌اند — نمی‌شود علفی جلو زد و در یک روز کل چلنج
//     را تمام کرد (بازخورد کاربر). ثبت فقط برای مربع‌های تاریخ‌گذشته/امروز.
//  ۳) تکمیل چله → کاربر «چله‌ی بعدی» می‌سازد. مرحله (عادت‌سازی/ملکه‌سازی/
//     تثبیت) فقط با تصمیم صریح کاربر عوض می‌شود — ممکن است ده چله در
//     عادت‌سازی باشد قبل از گذار به ملکه‌سازی (بازخورد کاربر).
//  ۴) هر چله daily_logs خودش را دارد — «تاریخِ» لاگ = شماره‌ی مربع.
//     چند ثبت/جلسه در یک روز تقویمی = همان یک مربع (چون مربع از تاریخ
//     تعیین می‌شود — بدون نیاز به last_session/last_tap).
// ══════════════════════════════════════════════════════════════════════════════

import type { DailyLog, HabitTable, HabitTableStep, HabitV2, Stage } from './model'
import { logOf, withLog, withoutLog } from './quality'
import { addDays, daysBetween, todayKey } from './dates'

/** پیش‌فرض پیشنهادی مدت چله — در فرم قابل تغییر است */
export const DEFAULT_TABLE_DAYS = 40
/** گزینه‌های سریع مدت در فرم ساخت */
export const DURATION_CHOICES = [21, 30, 40, 60, 100]

export const MIN_DAYS = 1
export const MAX_DAYS = 365

// ─── ساخت ──────────────────────────────────────────────────────────────────────

/** جدول جدید با یک چله‌ی فعال (مقدار = هدف روزانه‌ی اولیه‌ی عادت) */
export function makeTable(durationDays: number, firstTarget: number, unit?: string, opts?: {
  finalTarget?: number
  stepSize?: number
  /** مرحله‌ی مسیر چله‌ی اول (پیش‌فرض: عادت‌سازی) */
  stage?: Stage
  /** 📅 تاریخ شروع چله‌ی اول (پیش‌فرض: امروز) */
  startDate?: string
}): HabitTable {
  const duration = clampDays(durationDays)
  return {
    duration_days: duration,
    final_target: opts?.finalTarget != null ? Math.max(0.0001, opts.finalTarget) : undefined,
    unit: unit?.trim() || undefined,
    step_size: opts?.stepSize != null ? Math.max(0.0001, opts.stepSize) : undefined,
    current_step: 1,
    steps: [makeStep(firstTarget, duration, opts?.startDate ?? todayKey(), opts?.stage)],
  }
}

function makeStep(target: number, duration: number, startDate: string, stage?: Stage): HabitTableStep {
  return {
    target: Math.max(0.0001, target),
    duration_days: duration,
    start_date: startDate,
    done_days: 0,
    status: 'active',
    daily_logs: [],
    stage: stage ?? 'habit_forming',
  }
}

function clampDays(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_TABLE_DAYS
  return Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(n)))
}

// ─── مهاجرت سبک (داده‌ی نسخه‌های قبلی بدون start_date/stage) ──────────────────

/**
 * تکمیل فیلدهای جدید برای داده‌ی قدیمی. اگر استپ‌ها start_date نداشته باشند:
 *  • استپ فعال با لاگ → امروز منهای آخرین مربع پرشده (تداوم حفظ می‌شود)
 *  • بقیه → امروز
 */
export function normalizeTable(table: HabitTable, todayISO = todayKey()): HabitTable {
  let changed = false
  const steps = table.steps.map(s => {
    const stage: Stage = s.stage ?? 'habit_forming'
    const logs = s.daily_logs ?? []
    let startDate = s.start_date
    if (!startDate) {
      changed = true
      if (s.status === 'active' && logs.length > 0) {
        const maxSlot = Math.max(0, ...logs.map(l => Number(l.date)).filter(n => Number.isFinite(n)))
        startDate = addDays(todayISO, -(maxSlot - 1)) // مربع maxSlot = امروز
      } else {
        startDate = todayISO
      }
    }
    if (stage !== s.stage || logs !== s.daily_logs || startDate !== s.start_date) {
      return { ...s, stage, daily_logs: logs, start_date: startDate }
    }
    return s
  })
  return changed ? { ...table, steps } : table
}

// ─── خواندن وضعیت ──────────────────────────────────────────────────────────────

/** چله‌ی فعال جاری (یا undefined اگر جدول ندارد/چله‌ی فعالی نیست) */
export function activeStep(table: HabitTable): HabitTableStep | undefined {
  return table.steps.find(s => s.status === 'active')
}

/** هدف روزانه‌ی مؤثر چله‌ی فعال؛ جدول ندارد → undefined */
export function tableDailyTarget(table?: HabitTable): number | undefined {
  return table ? activeStep(table)?.target : undefined
}

/** تاریخ شروع استپ (داده‌ی قدیمی بدون start_date → امروز) */
export function startOf(step: HabitTableStep, todayISO = todayKey()): string {
  return step.start_date || todayISO
}

/** شماره‌های مربع‌های ثبت‌شده‌ی یک چله */
function slotsOf(step: HabitTableStep): number[] {
  return step.daily_logs
    .map(l => Number(l.date))
    .filter(n => Number.isFinite(n) && n >= 1 && n <= step.duration_days)
}

/** آمار یک چله از روی daily_logs خودش */
export function stepStats(step: HabitTableStep): {
  done: number
  complete: number
  partial: number
  lastSlot: number | undefined
} {
  const slots = slotsOf(step)
  const done = new Set(slots).size
  let complete = 0
  let partial = 0
  for (const s of slots) {
    const log = logOf(step.daily_logs, String(s))
    if (log?.quality === 'complete') complete++
    else if (log) partial++
  }
  const lastSlot = slots.length ? Math.max(...slots) : undefined
  return { done, complete, partial, lastSlot }
}

// ─── 📅 نگاشت تاریخ ↔ مربع ─────────────────────────────────────────────────────

/** تاریخ مربع n از چله (n از ۱) */
export function slotDate(step: HabitTableStep, slot: number, todayISO = todayKey()): string {
  return addDays(startOf(step, todayISO), slot - 1)
}

/** روزِ تقویمیِ مربع n — و برعکس */
export function slotOfDay(step: HabitTableStep, dayISO: string, todayISO = todayKey()): number {
  const d = daysBetween(startOf(step, todayISO), dayISO) + 1
  return d >= 1 && d <= step.duration_days ? d : 0
}

/**
 * مربعِ «امروز» — شماره‌ی مربعی که تاریخش می‌خورد امروز.
 * ۰ = امروز خارج بازه‌ی چله است (قبل از شروع یا بعد از پایان).
 */
export function todaySlot(step: HabitTableStep, todayISO: string): number {
  return slotOfDay(step, todayISO, todayISO)
}

/** مربع جاری برای نمایش/ثبت — مربعِ امروز؛ امروز خارج بازه → ۰ */
export function currentCellDay(table: HabitTable, todayISO: string): number {
  const step = activeStep(table)
  return step ? todaySlot(step, todayISO) : 0
}

/** آیا مربع n الان قابل ثبت است؟ (چله فعال + داخل بازه + تاریخ مربع ≤ امروز) */
export function isSlotEditable(step: HabitTableStep, slot: number, todayISO: string): boolean {
  if (step.status !== 'active') return false
  if (slot < 1 || slot > step.duration_days) return false
  return daysBetween(todayISO, slotDate(step, slot, todayISO)) <= 0 // تاریخ مربع ≤ امروز
}

// ─── نوشتن لاگ ─────────────────────────────────────────────────────────────────

/**
 * نوشتن/پاک‌کردن لاگ یک مربع — خالص. فقط مربع‌های قابل‌ثبت (تاریخ ≤ امروز)
 * می‌پذیرد؛ مربع آینده/چله‌ی بسته → بدون تغییر (همان reference برمی‌گردد).
 * done_days تازه می‌شود؛ پر شدن چله آن را completed می‌کند (بدون عوض کردن
 * مرحله — گذار مرحله صریح است).
 */
export function withTableLog(
  habit: HabitV2,
  day: string,
  log: { actual_value: number; quality: 'complete' | 'incomplete' | 'emergency'; note?: string } | null,
  todayISO = todayKey(),
): HabitV2 {
  const table = habit.table
  if (!table) return habit
  const idx = table.steps.findIndex(s => s.status === 'active')
  if (idx < 0) return habit
  const step = table.steps[idx]
  const slot = normalizeSlot(day, step)
  if (!isSlotEditable(step, slot, todayISO)) return habit // 🔒 قفل آینده/خارج بازه
  const key = String(slot)
  const nextLogs = log == null ? withoutLog(step.daily_logs, key) : withLog(step.daily_logs, { ...log, date: key })
  const done = new Set(nextLogs.map(l => Number(l.date)).filter(n => Number.isFinite(n))).size
  const nextStep: HabitTableStep = {
    ...step,
    daily_logs: nextLogs,
    done_days: done,
    status: done >= step.duration_days ? 'completed' as const : 'active',
  }
  const nextTable: HabitTable = {
    ...table,
    steps: table.steps.map((s, i) => (i === idx ? nextStep : s)),
  }
  return { ...habit, table: nextTable }
}

/** شماره‌ی مربع معتبر از ورودی دلخواه (غیرعددی/خارج بازه → مربعِ امروز) */
function normalizeSlot(day: string, step: HabitTableStep, todayISO = todayKey()): number {
  const n = Number(day)
  if (Number.isFinite(n) && n >= 1 && n <= step.duration_days) return Math.round(n)
  const t = todaySlot(step, todayISO)
  return t > 0 ? t : 1
}

/**
 * ثبت یک جلسه‌ی تایمر روی جدول — مربع = مربعِ امروز (تاریخ‌محور؛ چند جلسه در
 * یک روز تقویمی خودبه‌خود روی همان مربع می‌نشینند). امروز خارج بازه → بی‌اثر.
 */
export function recordTableSession(habit: HabitV2, todayISO: string, log: DailyLog): HabitV2 {
  const table = habit.table
  if (!table) return habit
  const step = activeStep(table)
  if (!step) return habit
  const slot = todaySlot(step, todayISO)
  if (slot <= 0) return habit // 🔒 امروز خارج بازه‌ی چله — ثبت ممنوع
  return withTableLog(habit, String(slot), log, todayISO)
}

/**
 * ثبت دستی (تپ داشبورد/ویجت) برای «روز تقویمی» — مربع از خودِ تاریخ تعیین
 * می‌شود. روز خارج بازه‌ی چله (قبل شروع/بعد پایان/آینده) → بی‌اثر.
 */
export function recordTableTap(
  habit: HabitV2,
  todayISO: string,
  log: { actual_value: number; quality: 'complete' | 'incomplete' | 'emergency'; note?: string } | null,
): HabitV2 {
  const table = habit.table
  if (!table) return habit
  const step = activeStep(table)
  if (!step) return habit
  const slot = todaySlot(step, todayISO)
  if (slot <= 0) return habit
  return withTableLog(habit, String(slot), log, todayISO)
}

// ─── چله‌ی بعدی و گذار مرحله ───────────────────────────────────────────────────

/** مقدار پیشنهادی چله‌ی بعدی = فعلی + گام (سقف = هدف نهایی) */
export function nextStepTarget(table: HabitTable): number {
  const step = activeStep(table) ?? table.steps[table.steps.length - 1]
  if (!step) return 1
  const base = step.target + (table.step_size ?? step.target)
  return table.final_target != null ? Math.min(table.final_target, base) : base
}

/**
 * «چله‌ی بعدی» — در همان مرحله‌ی چله‌ی قبل می‌ماند (بازخورد کاربر: ممکن است
 * ده چله در عادت‌سازی باشد؛ گذار به ملکه‌سازی/تثبیت صریح است). شروع پیش‌فرض =
 * روز بعد از آخرین روزِ آخرین چله (اگر گذشته باشد، امروز).
 */
export function startNextStep(
  table: HabitTable,
  nextTarget: number,
  opts?: { durationDays?: number; stage?: Stage; startDate?: string; todayISO?: string },
): HabitTable {
  const today = opts?.todayISO ?? todayKey()
  const duration = clampDays(opts?.durationDays ?? table.duration_days)
  const last = table.steps[table.steps.length - 1]
  const stage: Stage = opts?.stage ?? last?.stage ?? 'habit_forming'
  const dayAfterLast = last ? addDays(startOf(last, today), last.duration_days) : today
  const startDate = opts?.startDate ?? (dayAfterLast < today ? today : dayAfterLast)
  const closed = table.steps.map(s =>
    s.status === 'active' ? { ...s, status: 'completed' as const } : s)
  return {
    ...table,
    duration_days: duration,
    current_step: table.current_step + 1,
    steps: [...closed, makeStep(nextTarget, duration, startDate, stage)],
  }
}

/** گذار صریح مرحله (عادت‌سازی ← ملکه‌سازی ← تثبیت) — تاریخچه دست نمی‌خورد */
export function nextStageOf(stage: Stage | undefined): Stage {
  return stage === 'habit_forming' ? 'mastery' : 'consolidation'
}

// ─── آمار کلی برای سرصفحه‌ی کارت ────────────────────────────────────────────────

export interface TableStats {
  /** مربع «امروز» (۰ = خارج بازه) */
  dayIn: number
  duration: number
  stepTarget: number
  /** شماره‌ی چله (از ۱) */
  stepNo: number
  totalSteps: number
  totalDone: number
  totalDays: number
  /** تعداد چله‌های هر مرحله — برای تب‌های «جدول اصلی» */
  stageCounts: Record<Stage, number>
}

export function tableStats(table: HabitTable, todayISO: string): TableStats {
  const step = activeStep(table)
  const st = step ? stepStats(step) : undefined
  const totalDone = table.steps.reduce((sum, s) =>
    s === step ? sum + (st?.done ?? 0) : sum + s.done_days, 0)
  const stageCounts: Record<Stage, number> = { habit_forming: 0, mastery: 0, consolidation: 0 }
  for (const s of table.steps) stageCounts[s.stage ?? 'habit_forming']++
  return {
    dayIn: step ? todaySlot(step, todayISO) : 0,
    duration: step?.duration_days ?? table.duration_days,
    stepTarget: step?.target ?? table.steps[table.steps.length - 1]?.target ?? 1,
    stepNo: table.current_step,
    totalSteps: table.steps.length,
    totalDone,
    totalDays: table.steps.reduce((sum, s) => sum + s.duration_days, 0),
    stageCounts,
  }
}

// ─── سازگاری ───────────────────────────────────────────────────────────────────

/** آیا این عادت جدول چله دارد؟ */
export function hasTable(habit: Pick<HabitV2, 'table'>): boolean {
  return !!habit.table && habit.table.steps.length > 0
}
