// ═══════════════════════════════════════════════════════════════════════════════
// timeSettings — خواندن تنظیم فرمت زمان بدون React (برای توابع غیرکامپوننتی)
//
// موتور یادآوری و کامپوننت‌های بدون context (مثل توست‌ها) هم باید بتوانند
// مطابق تنظیم کاربر نمایش بدهند. ذخیره‌ی تنظیم در store انجام می‌شود؛
// اینجا فقط خواندن امن از localStorage است.
// ═══════════════════════════════════════════════════════════════════════════════

import type { TimeFormat } from './time-core'

export function getStoredTimeFormat(): TimeFormat {
  try {
    const raw = localStorage.getItem('lifeos.settings')
    if (!raw) return '24h'
    const s = JSON.parse(raw) as { timeFormat?: TimeFormat }
    return s.timeFormat === '12h' ? '12h' : '24h'
  } catch {
    return '24h'
  }
}
