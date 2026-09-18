// ═══════════════════════════════════════════════════════════════════════════════
// format-time.ts — برچسب زمان مطابق تنظیمات کاربر (برای نمایش در همه‌ی اپ)
//
// تبدیل «HH:MM» ذخیره‌شده به برچسب نمایشی (۱۲/۲۴ساعته + ارقام فارسی).
// فقط نمایش؛ منطق نیست. جایی که settings در دسترس نیست (موتور یادآوری)،
// همان «HH:MM» خام نمایش داده می‌شود.
// ═══════════════════════════════════════════════════════════════════════════════

import { parseTime, displayTime, type TimeFormat } from './time-core'
import { toPersianNum } from '../shamsi'

export function formatTaskTime(hhmm: string | undefined, format: TimeFormat = '24h'): string {
  const t = parseTime(hhmm)
  if (!t) return hhmm ?? ''
  return displayTime(t, { format, persian: true })
}

/** برچسب زمان از ISO datetime کامل (یادآوری‌ها) — فقط بخش زمان */
export function formatDateTimeTime(iso: string | undefined, format: TimeFormat = '24h'): string {
  if (!iso) return ''
  const t = iso.slice(11, 16)
  return formatTaskTime(t, format)
}

/** ساعت+دقیقه‌ی لحظه‌ای Date به «HH:MM» نرمال (برای ذخیره) */
export function dateToHHMM(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** نمایش عدد با ارقام فارسی (helper کوچک برای فرمت‌های محلی) */
export function faNum(n: number | string): string {
  return toPersianNum(n)
}

export { getStoredTimeFormat } from './timeSettings'
