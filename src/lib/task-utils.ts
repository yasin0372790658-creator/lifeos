// ═══════════════════════════════════════════════════════════════════════════════
// task-utils — توابع مشترک تاریخ/برچسب برای تسک‌ها و موتور تکرارشونده
// ═══════════════════════════════════════════════════════════════════════════════

import { toShamsi, toPersianNum } from './shamsi'

export function todayISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** n روز بعد از امروز (ISO) */
export function addDaysISO(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** یک تاریخ ISO را n روز جابه‌جا می‌کند */
export function shiftISO(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** برچسب due از روی تاریخ دقیق */
export function dueLabelFromISO(iso?: string): string {
  if (!iso) return 'بعداً'
  const t = todayISO()
  if (iso === t) return 'امروز'
  if (iso === addDaysISO(1)) return 'فردا'
  // تا ۷ روز آینده → «این هفته»
  const diff = (new Date(iso + 'T00:00:00').getTime() - new Date(t + 'T00:00:00').getTime()) / 86400000
  if (diff > 0 && diff <= 7) return 'این هفته'
  if (diff < 0) return 'عقب‌افتاده'
  const s = toShamsi(new Date(iso + 'T00:00:00'))
  return `${toPersianNum(s.day)} ${s.monthName}`
}