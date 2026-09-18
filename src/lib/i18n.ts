// ═══════════════════════════════════════════════════════════════════════════════
// i18n — زبان فارسی/انگلیسی برای ویجت‌های داشبورد
// فارسی → راست‌چین (RTL) · انگلیسی → چپ‌چین (LTR)
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useState } from 'react'
import { toPersianNum } from './shamsi'

export type Lang = 'fa' | 'en'

const LANG_KEY = 'lifeos.lang'
const listeners = new Set<() => void>()

export function getLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY)
    return v === 'en' ? 'en' : 'fa'
  } catch { return 'fa' }
}

export function setLangState(l: Lang) {
  try { localStorage.setItem(LANG_KEY, l) } catch { /* ignore */ }
  listeners.forEach(fn => fn())
}

/** Hook — re-renders component whenever the language changes anywhere */
export function useLang(): Lang {
  const [lang, setLang] = useState<Lang>(getLang)
  useEffect(() => {
    const fn = () => setLang(getLang())
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }, [])
  return lang
}

/** ترجمه‌ی سریع: tr(lang, 'فارسی', 'English') */
export function tr(lang: Lang, fa: string, en: string): string {
  return lang === 'fa' ? fa : en
}

/** عدد مطابق زبان: فارسی → ارقام فارسی، انگلیسی → ارقام لاتین */
export function num(lang: Lang, n: number | string): string {
  return lang === 'fa' ? toPersianNum(n) : String(n)
}

/** جهت متن مطابق زبان */
export function dirOf(lang: Lang): 'rtl' | 'ltr' {
  return lang === 'fa' ? 'rtl' : 'ltr'
}

/** ترازبندی متن مطابق زبان: فارسی راست‌چین، انگلیسی چپ‌چین */
export function alignOf(lang: Lang): 'right' | 'left' {
  return lang === 'fa' ? 'right' : 'left'
}

// ── نام‌های انگلیسی ماه/روز ──

export const EN_GREG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const EN_SHAMSI_MONTHS = ['Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar', 'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand']

export const EN_WEEK_DAYS_SHORT = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']

/** نام روز هفته‌ی میلادی به انگلیسی از Date */
export function enWeekdayName(d: Date): string {
  return d.toLocaleDateString('en-US', { weekday: 'long' })
}

/** نام ماه شمسی به انگلیسی (برای نمایش در حالت EN) */
export function enShamsiMonthName(month: number): string {
  return EN_SHAMSI_MONTHS[month - 1] ?? ''
}
