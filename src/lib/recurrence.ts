// ═══════════════════════════════════════════════════════════════════════════════
// recurrence — موتور تسک‌های تکرارشونده (مدل «بررسی روزانه»)
//
// قالب (RecurringTemplate) جدا از نمونه‌ها نگهداری می‌شود؛ نمونه‌ها تسک‌های
// معمولی با templateId + occurrence هستند.
//
// مدل جدید — هیچ نمونه‌ای برای آینده ساخته نمی‌شود:
//   • هر روز (لود اپ، تغییر قالب‌ها، عبور از نیمه‌شب) چک می‌شود که آیا امروز
//     روزِ وقوع هر قالب است یا نه؛ اگر بود و نمونه‌ی امروز هنوز وجود نداشت،
//     فقط «همان روز» ساخته می‌شود. روز غیرِ وقوع → هیچی.
//   • مزیت: حذف قالب → نمونه‌های قبلاًساخته می‌مانند و دیگر هیچ نمونه‌ی
//     آینده‌ای تولید نمی‌شود. (قبلاً ۹۰ روز جلوتر از قبل ساخته می‌شد.)
//   • روزهای ازدست‌رفته (اپ باز نشده) تا سقف BACKFILL_LIMIT_DAYS جبران
//     می‌شوند تا تاریخچه کامل بماند.
//   • نمونه‌های بازِ «آینده» (میراث مدل قدیم) در اولین بررسی حذف می‌شوند.
// ═══════════════════════════════════════════════════════════════════════════════

import type { Recurrence, RecurringTemplate, Task } from './store'
import { todayISO, shiftISO, dueLabelFromISO } from './task-utils'

/** عقب‌افتادگی مجاز: روزهای گم‌شده تا این چند روز به عقب جبران می‌شوند (جلوگیری از سیل) */
export const BACKFILL_LIMIT_DAYS = 30

/** نام کوتاه روزهای هفته — شنبه=۰ … جمعه=۶ (سازگار با تقویم برنامه) */
export const WEEKDAY_NAMES_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']
/** نام کامل روزهای هفته */
export const WEEKDAY_NAMES_FA = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه']

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** ایندکس روز هفته با شنبه=۰ … جمعه=۶ */
function weekdayIndex(d: Date): number {
  return (d.getDay() + 1) % 7
}

/** شروع هفته‌ی (شنبه)ِ یک روز */
function startOfWeek(d: Date): Date {
  const out = new Date(d)
  out.setDate(out.getDate() - weekdayIndex(d))
  out.setHours(0, 0, 0, 0)
  return out
}

function daysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate()
}

function matches(rec: Recurrence, d: Date, anchor: Date, interval: number): boolean {
  switch (rec.freq) {
    case 'daily': {
      const off = Math.round((d.getTime() - anchor.getTime()) / 86400000)
      return off >= 0 && off % interval === 0
    }
    case 'weekly': {
      const weekOff = Math.round((startOfWeek(d).getTime() - startOfWeek(anchor).getTime()) / 604800000)
      if (weekOff < 0 || weekOff % interval !== 0) return false
      return (rec.weekDays ?? []).includes(weekdayIndex(d))
    }
    case 'monthly': {
      const monthOff = (d.getFullYear() - anchor.getFullYear()) * 12 + (d.getMonth() - anchor.getMonth())
      if (monthOff < 0 || monthOff % interval !== 0) return false
      const target = rec.monthDay ?? 1
      const clamped = Math.min(target, daysInMonth(d.getFullYear(), d.getMonth()))
      return d.getDate() === clamped
    }
    case 'yearly': {
      const yearOff = d.getFullYear() - anchor.getFullYear()
      if (yearOff < 0 || yearOff % interval !== 0) return false
      if ((rec.month ?? 1) !== d.getMonth() + 1) return false
      const target = rec.monthDay ?? 1
      const clamped = Math.min(target, daysInMonth(d.getFullYear(), d.getMonth()))
      return d.getDate() === clamped
    }
  }
}

/**
 * تاریخ‌های وقوع تکرار بین fromISO و horizonISO (هر دو شامل).
 * anchor = تاریخ شروعِ شمارش بازه‌ها (روز ساخت قالب).
 * در مدل روزانه، horizonISO معمولاً «امروز» است — نه افقِ آینده.
 */
export function occurrenceDates(rec: Recurrence, anchorISO: string, fromISO: string, horizonISO: string): string[] {
  const anchor = new Date(anchorISO + 'T00:00:00')
  const from = new Date(fromISO + 'T00:00:00')
  const horizon = new Date(horizonISO + 'T00:00:00')
  const end = rec.endDate ? new Date(rec.endDate + 'T00:00:00') : null
  const interval = Math.max(1, Math.floor(rec.interval) || 1)
  const out: string[] = []
  const cur = new Date(from)
  let guard = 0
  while (cur <= horizon && guard++ < 6000) {
    if (end && cur > end) break
    if (matches(rec, cur, anchor, interval)) out.push(isoOf(cur))
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

// شمارنده‌ی سراسری برای id نمونه‌ها — جلوگیری از برخورد (مشکل Math.random با چند نمونه)
let instanceSeq = 0
function nextInstanceId(): number {
  instanceSeq += 1
  // فضای عددی جدا از تسک‌های معمولی (id=Date.now()) — همیشه یکتا در روند اجرا
  return Date.now() * 1000 + instanceSeq
}

function instanceTask(tpl: RecurringTemplate, occurrence: string): Task {
  return {
    id: nextInstanceId(),
    title: tpl.title,
    done: false,
    priority: tpl.priority,
    project: tpl.project,
    due: dueLabelFromISO(occurrence),
    energy: tpl.energy,
    status: 'todo',
    notes: tpl.notes,
    goalId: tpl.goalId,
    dueDate: occurrence,
    time: tpl.time,
    tags: tpl.tags,
    reminders: tpl.reminders,
    templateId: tpl.id,
    occurrence,
  }
}

/** هنگام ساخت قالب: فقط نمونه‌ی «امروز» — اگر امروز روزِ وقوع باشد (مدل روزانه) */
export function seedTemplate(tpl: RecurringTemplate): Task[] {
  const today = todayISO()
  const anchor = isoOf(new Date(tpl.createdAt))
  const dates = occurrenceDates(tpl.recurrence, anchor, today, today)
  return dates.map(d => instanceTask(tpl, d))
}

/** نتیجه‌ی بررسی روزانه */
export interface DailyCheckResult {
  toAdd: Task[]                                       // نمونه‌های امروز/جبرانی
  toRemove: number[]                                  // نمونه‌های بازِ آینده (میراث مدل قدیم)
  lastGeneratedByTemplate: Record<number, string | null>
}

/**
 * بررسی روزانه — قلب مدل جدید:
 * برای هر قالب، روزهایِ از lastGenerated تا «امروز» که وقوع دارند ساخته می‌شوند
 * (اگر از قبل موجود نباشند). هیچ نمونه‌ای برای بعد از امروز ساخته نمی‌شود و
 * نمونه‌های بازِ آینده‌ی همان قالب حذف می‌شوند. فراخوانی مکرر امن است.
 */
export function dailyCheck(templates: RecurringTemplate[], tasks: Task[]): DailyCheckResult {
  const today = todayISO()
  const result: DailyCheckResult = { toAdd: [], toRemove: [], lastGeneratedByTemplate: {} }
  const existing = new Set<string>()
  for (const t of tasks) {
    if (t.templateId != null && t.occurrence) existing.add(`${t.templateId}:${t.occurrence}`)
  }
  const backfillFloor = shiftISO(today, -BACKFILL_LIMIT_DAYS)

  for (const tpl of templates) {
    // قالبِ پایان‌یافته — دیگر نمونه‌ای ساخته نمی‌شود
    if (tpl.recurrence.endDate && tpl.recurrence.endDate < today) {
      result.lastGeneratedByTemplate[tpl.id] = tpl.lastGenerated ?? null
      continue
    }

    const anchor = isoOf(new Date(tpl.createdAt))
    // اولین بررسی (lastGenerated ندارند) → فقط «امروز» — نه جبرانِ تاریخچه از روزِ ساخت.
    // بررسی‌های بعدی: از روزِ بعد از آخرین بررسی تا امروز (نمونه‌های موجود با dedup رد
    // می‌شوند؛ پس نمونه‌ای که کاربر حذف کرده دوباره زنده نمی‌شود) — با سقف BACKFILL_LIMIT_DAYS.
    const fromRaw = tpl.lastGenerated ? shiftISO(tpl.lastGenerated, 1) : today
    const from = fromRaw < backfillFloor ? backfillFloor : fromRaw
    for (const d of occurrenceDates(tpl.recurrence, anchor, from, today)) {
      if (!existing.has(`${tpl.id}:${d}`)) {
        result.toAdd.push(instanceTask(tpl, d))
        existing.add(`${tpl.id}:${d}`)
      }
    }

    // مدل روزانه: نمونه‌ی بازِ «آینده» نباید وجود داشته باشد — میراث مدل قدیم پاک می‌شود
    for (const t of tasks) {
      if (t.templateId === tpl.id && t.occurrence && t.occurrence > today && !t.done) {
        result.toRemove.push(t.id)
      }
    }

    result.lastGeneratedByTemplate[tpl.id] = today
  }
  return result
}

/** نتیجه‌ی اعمال تغییر روی یک قالب */
export interface TemplateChangeResult {
  toAdd: Task[]        // حداکثر نمونه‌ی امروز (طبق برنامه‌ی جدید)
  toRemove: number[]   // نمونه‌های بازِ آینده — در مدل روزانه ساخته نمی‌شوند
  toUpdate: Task[]     // نمونه‌ی بازِ امروز — با فیلدهای جدید قالب
  lastGenerated: string | null
}

/**
 * ویرایش قالب: تاریخچه (انجام‌شده‌ها و گذشته‌ها) حفظ می‌شود؛ نمونه‌های بازِ
 * آینده حذف می‌شوند (مدل روزانه) و اگر امروز روزِ وقوع باشد، نمونه‌ی امروز
 * ساخته/به‌روز می‌شود.
 */
export function applyTemplateChange(tpl: RecurringTemplate, tasks: Task[]): TemplateChangeResult {
  const today = todayISO()
  const anchor = isoOf(new Date(tpl.createdAt))
  const todayMatches = occurrenceDates(tpl.recurrence, anchor, today, today).length > 0

  const toRemove: number[] = []
  const toUpdate: Task[] = []
  const existingByOccurrence = new Map<string, Task>()
  for (const t of tasks) {
    if (t.templateId !== tpl.id || !t.occurrence) continue
    existingByOccurrence.set(t.occurrence, t)
    if (t.occurrence > today) {
      // آینده: باز → حذف (مدل روزانه)، انجام‌شده → تاریخچه
      if (!t.done) toRemove.push(t.id)
      continue
    }
    if (t.done) continue                          // انجام‌شده حفظ می‌شود
    if (t.occurrence === today && todayMatches) {
      toUpdate.push({ ...t, ...instanceTask(tpl, t.occurrence), id: t.id, done: false, status: t.status })
    }
    // گذشته‌ی باز (عقب‌افتاده) → دست نمی‌خورد
  }

  const toAdd: Task[] = []
  if (todayMatches && !existingByOccurrence.has(today)) toAdd.push(instanceTask(tpl, today))

  return { toAdd, toRemove, toUpdate, lastGenerated: today }
}

/** نگهداری برای سازگاری import های قدیمی — دیگر استفاده نمی‌شود */
export const HORIZON_DAYS = 0
