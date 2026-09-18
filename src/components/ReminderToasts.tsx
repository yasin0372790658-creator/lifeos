// ═══════════════════════════════════════════════════════════════════════════════
// ReminderToasts — توست‌های یادآوری داخل اپ
// موتور یادآوری (lib/reminders.ts) رویداد lifeos-reminder می‌فرستد؛
// این کامپوننت گوش می‌دهد و توست جمع‌وجور پایین-چپ نشان می‌دهد.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useState } from 'react'
import { toPersianNum } from '../lib/shamsi'
import type { ReminderPayload } from '../lib/reminders'
import { formatDateTimeTime } from '../lib/time/format-time'
import { getStoredTimeFormat } from '../lib/time/timeSettings'

interface ToastItem extends ReminderPayload {
  key: string
}

export default function ReminderToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  useEffect(() => {
    const onReminder = (e: Event) => {
      const detail = (e as CustomEvent<ReminderPayload>).detail
      if (!detail) return
      const item: ToastItem = { ...detail, key: `${detail.taskId}-${detail.reminderISO}` }
      setToasts(ts => (ts.some(t => t.key === item.key) ? ts : [...ts, item]))
      // خودکار محو شدن بعد از ۱۲ ثانیه
      setTimeout(() => setToasts(ts => ts.filter(t => t.key !== item.key)), 12000)
    }
    window.addEventListener('lifeos-reminder', onReminder)
    return () => window.removeEventListener('lifeos-reminder', onReminder)
  }, [])

  if (toasts.length === 0) return null

  return (
    <div style={{ position: 'fixed', bottom: 20, left: 20, zIndex: 400, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {toasts.map(t => (
        <div
          key={t.key}
          className="fade-up"
          style={{
            background: 'var(--bg-elevated)', borderRadius: 14,
            border: '1.5px solid #F2A65A', boxShadow: '0 8px 28px rgba(0,0,0,0.35)',
            padding: '12px 16px', minWidth: 260, maxWidth: 340,
            display: 'flex', gap: 10, alignItems: 'flex-start',
          }}
        >
          <span style={{ fontSize: 20 }}>🔔</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#F2A65A', marginBottom: 3 }}>یادآوری کار</div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.5 }}>{t.title}</div>
            {t.notes && (
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 3, lineHeight: 1.6 }}>
                {t.notes}
              </div>
            )}
            <div style={{ fontSize: 9.5, color: 'var(--text-muted)', marginTop: 4 }}>
              🕐 {toPersianNum(formatDateTimeTime(t.reminderISO, getStoredTimeFormat()))}
            </div>
          </div>
          <button
            onClick={() => setToasts(ts => ts.filter(x => x.key !== t.key))}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 15, flexShrink: 0 }}
          >×</button>
        </div>
      ))}
    </div>
  )
}
