// ═══════════════════════════════════════════════════════════════════════════════
// useTimeFormat — تنظیمات سراسری نمایش زمان برای همه‌ی اجزای time-*
//
// منبع: settings.timeFormat از store. ارقام فارسی همیشه در UI اپ فعال است
// (همان قرارداد بقیه‌ی اپ — toPersianNum).
// ═══════════════════════════════════════════════════════════════════════════════

import { useApp } from '../store'
import type { TimeFormat } from './time-core'

export function useTimeFormat(): { format: TimeFormat; persian: boolean; accent: string } {
  const { settings } = useApp()
  const format = (settings.timeFormat ?? '24h') as TimeFormat
  return { format, persian: true, accent: settings.accent || 'var(--accent)' }
}
