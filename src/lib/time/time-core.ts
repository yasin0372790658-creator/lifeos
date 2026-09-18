// ═══════════════════════════════════════════════════════════════════════════════
// time-core — هسته‌ی نرمال‌شده‌ی زمان (بدون DOM، بدون React — قابل استفاده در اندروید)
//
// منبع حقیقت: «HH:MM» دوشاخه‌ی ۲۴ساعته (string) و اعداد hour/minute.
// UI (TimePicker/TimeField) فقط یک لایه‌ی نمایش است؛ هرگز AM/PM ذخیره نمی‌شود.
// ═══════════════════════════════════════════════════════════════════════════════

import { toPersianNum } from '../shamsi'

export type TimeFormat = '24h' | '12h'

export interface TimeValue {
  hour: number   // 0..23 — نمای نرمال ۲۴ساعته
  minute: number // 0..59
}

export const MINUTES_IN_DAY = 24 * 60

// ─── تبدیل‌های پایه ────────────────────────────────────────────────────────────

export function toMinutes(t: TimeValue): number {
  return t.hour * 60 + t.minute
}

export function fromMinutes(total: number): TimeValue {
  const m = ((Math.round(total) % MINUTES_IN_DAY) + MINUTES_IN_DAY) % MINUTES_IN_DAY
  return { hour: Math.floor(m / 60), minute: m % 60 }
}

/** «HH:MM» یا بخش زمانِ «YYYY-MM-DDTHH:MM» → {hour, minute}؛ نامعتبر → null */
export function parseTime(value: string | undefined | null): TimeValue | null {
  if (!value) return null
  const m = /(?:^|T)(\d{1,2}):(\d{2})/.exec(value.trim())
  if (!m) return null
  const h = Number(m[1])
  const mm = Number(m[2])
  if (h > 23 || mm > 59) return null
  return { hour: h, minute: mm }
}

/** {hour, minute} → «HH:MM» همیشه دوشاخه */
export function formatTime(t: TimeValue): string {
  return `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`
}

/** اعتبارسنجی سریع رشته‌ی «HH:MM» */
export function isValidTimeStr(value: string | undefined | null): boolean {
  return parseTime(value) !== null
}

// ─── ۱۲ساعته ⇄ ۲۴ساعته (با مراقبت از مرز 12 AM / 12 PM) ──────────────────────

/** ساعت ۲۴ساعته → ساعت ۱۲ساعته (12, 1..11) */
export function to12Hour(h24: number): number {
  const h = h24 % 12
  return h === 0 ? 12 : h
}

/** ساعت ۱۲ساعته (1..12) + AM/PM → ساعت ۲۴ساعته (0..23) — مرز 12AM=00 و 12PM=12 */
export function from12Hour(h12: number, pm: boolean): number {
  const base = h12 % 12
  return pm ? base + 12 : base
}

export function isPM(h24: number): boolean {
  return h24 >= 12
}

// ─── نمایش ────────────────────────────────────────────────────────────────────

/** «۰۸:۳۰» یا «08:30» یا «۰۸:۳۰ ب.ظ» — فارسی فقط نمایشی است، هرگز ذخیره نمی‌شود */
export function displayTime(
  t: TimeValue,
  opts: { format?: TimeFormat; persian?: boolean } = {},
): string {
  const { format = '24h', persian = false } = opts
  const h = format === '12h' ? to12Hour(t.hour) : t.hour
  const pad = (n: number) => String(n).padStart(2, '0')
  const base = `${pad(h)}:${pad(t.minute)}`
  const body = persian ? toPersianNum(base) : base
  if (format !== '12h') return body
  const suffix = isPM(t.hour) ? 'PM' : 'AM'
  return `${body} ${suffix}`
}

/** پسوند AM/PM فقط (برای نمایش جدا در پیکر) */
export function meridiemLabel(h24: number, persian: boolean): string {
  return isPM(h24) ? (persian ? 'ب.ظ' : 'PM') : (persian ? 'ق.ظ' : 'AM')
}

// ───────────────────────────────────────────────────────────────────────────────
// نقشه‌ی کیبورد: «9» → 9؛ «09» → 9؛ ۱..۱۲ حرف: 9→09 به‌سرعت؛ کنترل overflow با
// تأخیر در TimePicker انجام می‌شود (تایپ دومین رقم).
// ───────────────────────────────────────────────────────────────────────────────

/** دو رقم تایپ‌شده‌ی پیوسته → مقدار ساعت معتبر یا null */
export function typedHour(digits: string, max: number): number | null {
  const n = Number(digits)
  if (!Number.isFinite(n) || n < 0 || n > max) return null
  return n
}

// ─── اکنون / پیش‌فرض‌ها ────────────────────────────────────────────────────────

export function nowTimeValue(): TimeValue {
  const d = new Date()
  return { hour: d.getHours(), minute: d.getMinutes() }
}

/** گرد کردن به نزدیک‌ترین مضرب step (پیش‌فرض ۵ دقیقه) */
export function roundToStep(t: TimeValue, step = 5): TimeValue {
  return fromMinutes(Math.round(toMinutes(t) / step) * step)
}

// ───────────────────────────────────────────────────────────────────────────────
// Presets — پیکربندی‌پذیر و بومی‌سازی‌پذیر؛ هرگز hardcode در UI نیست.
// مصرف‌کننده می‌تواند لیست خودش را بدهد (مثلاً «شروع کار»، «خواب»).
// ───────────────────────────────────────────────────────────────────────────────

export interface TimePreset {
  id: string
  hour: number   // 0..23 نرمال
  minute: number
  labelFa: string
  labelEn: string
  icon?: string
}

export const DEFAULT_PRESETS: TimePreset[] = [
  { id: 'morning',   hour: 8,  minute: 0,  labelFa: 'صبح',    labelEn: 'Morning',   icon: '🌅' },
  { id: 'noon',      hour: 12, minute: 0,  labelFa: 'ظهر',    labelEn: 'Noon',      icon: '☀️' },
  { id: 'afternoon', hour: 15, minute: 0,  labelFa: 'بعدازظهر', labelEn: 'Afternoon', icon: '🌤️' },
  { id: 'evening',   hour: 18, minute: 0,  labelFa: 'عصر',    labelEn: 'Evening',   icon: '🌆' },
  { id: 'night',     hour: 21, minute: 0,  labelFa: 'شب',     labelEn: 'Night',     icon: '🌙' },
]

/** گزینه‌های نسبی — همیشه از «الان» محاسبه می‌شوند، هرگز hardcode نتیجه نیست */
export interface RelativeOption {
  id: string
  minutes: number
  labelFa: string
  labelEn: string
}

export const DEFAULT_RELATIVES: RelativeOption[] = [
  { id: 'in5',  minutes: 5,   labelFa: '۵ دقیقه دیگر',  labelEn: 'In 5 minutes' },
  { id: 'in15', minutes: 15,  labelFa: '۱۵ دقیقه دیگر', labelEn: 'In 15 minutes' },
  { id: 'in30', minutes: 30,  labelFa: 'نیم ساعت دیگر', labelEn: 'In 30 minutes' },
  { id: 'in60', minutes: 60,  labelFa: 'یک ساعت دیگر',  labelEn: 'In 1 hour' },
]

export function relativeToValue(opt: RelativeOption, from: TimeValue = nowTimeValue()): TimeValue {
  return fromMinutes(toMinutes(from) + opt.minutes)
}

/** «زودتر از زمان فعلی؟» برای غیرفعال‌کردن گزینه‌های نسبی گذشته */
export function isBefore(a: TimeValue, b: TimeValue): boolean {
  return toMinutes(a) < toMinutes(b)
}
