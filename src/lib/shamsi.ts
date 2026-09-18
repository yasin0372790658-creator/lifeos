// Gregorian ↔ Jalali (Shamsi) conversion
// Based on jalaali-js (Borkowski algorithm) — matches the browser's
// Intl Persian calendar exactly for the 1800–2256 range.

import { toJalaali, jalaaliMonthLength, toGregorian } from 'jalaali-js'

export const JALALI_MONTH_NAMES = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
]
const monthNames = JALALI_MONTH_NAMES
const dayNames = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه']
// getDay(): 0=Sun,1=Mon,...,6=Sat → Persian: Sat=0,Sun=1,...,Fri=6
const persianDayOrder = [1, 2, 3, 4, 5, 6, 0]

export function toShamsi(date: Date): {
  year: number
  month: number
  day: number
  monthName: string
  dayName: string
  weekDay: number // 0=Saturday, 6=Friday (Persian week)
} {
  const { jy, jm, jd } = toJalaali(date.getFullYear(), date.getMonth() + 1, date.getDate())
  return {
    year: jy,
    month: jm,
    day: jd,
    monthName: monthNames[jm - 1],
    dayName: dayNames[persianDayOrder[date.getDay()]],
    weekDay: persianDayOrder[date.getDay()],
  }
}

export function shamsiMonthDays(year: number, month: number): number {
  return jalaaliMonthLength(year, month)
}

// Get the Persian week-day (0=Sat … 6=Fri) for day 1 of a Shamsi month
export function shamsiMonthStartWeekDay(year: number, month: number): number {
  const { gy, gm, gd } = toGregorian(year, month, 1)
  const d = new Date(gy, gm - 1, gd)
  return persianDayOrder[d.getDay()]
}

export const toPersianNum = (n: number | string): string =>
  String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d])

// ─── قمری (هجری قمری) — الگوریتم جدولی استاندارد ──────────────────────────────

export const HIJRI_MONTH_NAMES = [
  'محرم', 'صفر', 'ربیع‌الاول', 'ربیع‌الثانی', 'جمادی‌الاول', 'جمادی‌الثانی',
  'رجب', 'شعبان', 'رمضان', 'شوال', 'ذی‌القعده', 'ذی‌الحجه',
]

// میلادی → عدد روز ژولینی
function gregorianToJD(gy: number, gm: number, gd: number): number {
  let y = gy, m = gm
  if (m < 3) { y -= 1; m += 12 }
  const a = Math.floor(y / 100)
  const b = 2 - a + Math.floor(a / 4)
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + gd + b - 1524
}

// عدد روز ژولینی → میلادی (الگوریتم صحیح صحیحی — بدون کسر اعشاری)
function jdToGregorian(jdn: number): { gy: number; gm: number; gd: number } {
  let l = jdn + 68569
  const n = Math.floor((4 * l) / 146097)
  l = l - Math.floor((146097 * n + 3) / 4)
  const i = Math.floor((4000 * (l + 1)) / 1461001)
  l = l - Math.floor((1461 * i) / 4) + 31
  const j = Math.floor((80 * l) / 2447)
  const gd = l - Math.floor((2447 * j) / 80)
  l = Math.floor(j / 11)
  const gm = j + 2 - 12 * l
  const gy = 100 * (n - 49) + i + l
  return { gy, gm, gd }
}

// ژولینی → هجری قمری (جدولی)
function jdToHijri(jdIn: number): { hy: number; hm: number; hd: number } {
  let l = Math.floor(jdIn) - 1948440 + 10632
  const n = Math.floor((l - 1) / 10631)
  l = l - 10631 * n + 354
  const j = Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719)
    + Math.floor(l / 5670) * Math.floor((43 * l) / 15238)
  l = l - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50)
    - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29
  const hm = Math.floor((24 * l) / 709)
  const hd = l - Math.floor((709 * hm) / 24)
  const hy = 30 * n + j - 30
  return { hy, hm, hd }
}

// هجری قمری → ژولینی (جدولی — عکس تابع بالا)
function hijriToJD(hy: number, hm: number, hd: number): number {
  return Math.floor((11 * hy + 3) / 30) + 354 * hy + 30 * hm
    - Math.floor((hm - 1) / 2) + hd + 1948440 - 385
}

export function toHijri(date: Date): { hy: number; hm: number; hd: number; monthName: string } {
  const { hy, hm, hd } = jdToHijri(gregorianToJD(date.getFullYear(), date.getMonth() + 1, date.getDate()))
  return { hy, hm, hd, monthName: HIJRI_MONTH_NAMES[hm - 1] }
}

export function hijriMonthDays(hy: number, hm: number): number {
  return hijriToJD(hy, hm === 12 ? hy + 1 : hy, hm === 12 ? 1 : hm + 1) - hijriToJD(hy, hm, 1)
}

// شماره‌ی ستون روز اول ماه قمری در هفته‌ی شنبه‌شروع (۰=شنبه … ۶=جمعه)
export function hijriMonthStartWeekDay(hy: number, hm: number): number {
  const { gy, gm, gd } = jdToGregorian(hijriToJD(hy, hm, 1))
  // JS: 0=یکشنبه … 6=شنبه → شنبه‌شروع: (getDay()+1)%7
  return (new Date(gy, gm - 1, gd).getDay() + 1) % 7
}

// تبدیل روز قمری به تاریخ میلادی (برای تطبیق با ISO ذخیره‌شده)
export function hijriToGregorianDate(hy: number, hm: number, hd: number): Date {
  const { gy, gm, gd } = jdToGregorian(hijriToJD(hy, hm, hd))
  return new Date(gy, gm - 1, gd)
}

// ─── کمکی میلادی برای گرید تقویم ──────────────────────────────────────────────

export function gregorianMonthDays(gy: number, gm: number): number {
  return new Date(gy, gm, 0).getDate()
}

export function gregorianMonthStartWeekDay(gy: number, gm: number): number {
  return (new Date(gy, gm - 1, 1).getDay() + 1) % 7
}

export const GREGORIAN_MONTH_NAMES = [
  'ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن',
  'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر',
]
