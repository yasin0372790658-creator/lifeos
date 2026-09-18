// ═══════════════════════════════════════════════════════════════════════════════
// DateTimePicker — انتخابگر تاریخ‌وساعت برای یادآوری‌ها
//
// مقدار ذخیره‌شده همیشه «YYYY-MM-DDTHH:MM» (لوکال) است — همان فرمتی که
// input مرورگر می‌داد و موتور یادآوری (new Date(iso)) می‌فهمد؛ فقط «انتخاب»
// دوگانه است: گرید مشترک MonthCalendar با سوییچ شمسی/میلادی + ساعت.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import MonthCalendar from './MonthCalendar'
import WheelDatePicker from './WheelDatePicker'
import { useFixedPopover } from './useFixedPopover'
import { shamsiLabel, gregorianLabel } from './ShamsiDatePicker'
import { toPersianNum } from '../lib/shamsi'
import { useApp } from '../lib/store'
import TimeField from './time/TimeField'
import { useTimeFormat } from '../lib/time/useTimeFormat'

const fieldStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-hover)',
  border: '1.5px solid var(--border)', borderRadius: 10,
  padding: '9px 12px', fontSize: 13, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
  transition: 'border-color 0.15s',
}

/** «YYYY-MM-DDTHH:MM» → «۲۱ شهریور ۱۴۰۵ · ۱۴:۳۰» */
export function dateTimeFaLabel(dt: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(dt)) return dt
  const [d, t] = dt.split('T')
  return `${shamsiLabel(d)} · ${toPersianNum(t.slice(0, 5))}`
}

/** «YYYY-MM-DDTHH:MM» → «۲۱ سپتامبر ۲۰۲۶ · ۱۴:۳۰» */
export function dateTimeGregLabel(dt: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(dt)) return dt
  const [d, t] = dt.split('T')
  return `${gregorianLabel(d)} · ${toPersianNum(t.slice(0, 5))}`
}

/** امروز به شکل «YYYY-MM-DDTHH:MM» — برای مقدار پیش‌فرض */
export function nowLocalMinutes(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export default function DateTimePicker({ value, onChange, clearable = false, onClear, placeholder = 'انتخاب تاریخ و ساعت…' }: {
  value: string   // «YYYY-MM-DDTHH:MM» یا رشته‌ی خالی
  onChange: (v: string) => void
  /** دکمه‌ی پاک‌کردن نشان داده شود؟ (یادآوری دوم اختیاری است) */
  clearable?: boolean
  onClear?: () => void
  placeholder?: string
}) {
  const { settings } = useApp()
  const calType = (settings as { tasksCalendarType?: 'shamsi' | 'gregorian' | 'qamari' }).tasksCalendarType ?? 'shamsi'
  const { format: timeFmt, accent: timeAccent } = useTimeFormat()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'cal' | 'wheel'>('cal')
  const [mode, setMode] = useState<'shamsi' | 'gregorian'>(calType === 'gregorian' ? 'gregorian' : 'shamsi')
  const wrapRef = useRef<HTMLDivElement>(null)

  // پاپ‌اور fixed — همیشه کامل داخل viewport (پورتال به body با مختصات ثابت)
  const { popRef, style: popStyle } = useFixedPopover(open, wrapRef, { width: 300, height: 470 })

  useEffect(() => { setMode(calType === 'gregorian' ? 'gregorian' : 'shamsi') }, [calType])

  // بستن با کلیک بیرون / Esc — کلیک داخل پاپ‌اور بستنی نیست
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!wrapRef.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, popRef])

  const hasValue = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)
  const datePart = hasValue ? value.slice(0, 10) : ''
  const timePart = hasValue ? value.slice(11, 16) : ''

  const setDatePart = (iso: string) => {
    const t = timePart || `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`
    onChange(`${iso}T${t}`)
  }
  const setTimePart = (t: string) => {
    if (!datePart) {
      // هنوز تاریخی انتخاب نشده — امروز پیش‌فرض
      const d = new Date()
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      onChange(`${iso}T${t}`)
      return
    }
    onChange(`${datePart}T${t}`)
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          style={{ ...fieldStyle, display: 'flex', alignItems: 'center', gap: 8, textAlign: 'start', cursor: 'pointer' }}
        >
          <span style={{ flexShrink: 0, fontSize: 13 }}>🔔</span>
          {hasValue ? (
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
              <span style={{ fontWeight: 700, whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>
                {dateTimeFaLabel(value)}
              </span>
              <span style={{ fontSize: 9.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {dateTimeGregLabel(value)}
              </span>
            </span>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>{placeholder}</span>
          )}
        </button>
        {clearable && value && (
          <button
            type="button"
            onClick={onClear}
            title="پاک‌کردن"
            style={{
              flexShrink: 0, width: 34, borderRadius: 10, cursor: 'pointer',
              border: '1.5px solid var(--border)', background: 'var(--bg-hover)',
              color: 'var(--text-muted)', fontSize: 14, fontFamily: 'inherit',
            }}
          >×</button>
        )}
      </div>

      {/* overlay + پاپ‌اور با portal به body — فرار از کلیپِ دیالوگ والد */}
      {open && createPortal(
        <>
          <div
            onClick={() => setOpen(false)}
            style={{
              position: 'fixed', inset: 0, zIndex: 999,
              background: 'rgba(36,27,58,0.45)', backdropFilter: 'blur(4px)',
            }}
          />
          {popStyle && (
            <div
              ref={popRef}
              className="fade-up"
              style={{
                ...popStyle,
                zIndex: 1000, background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                borderRadius: 14, padding: 12, boxShadow: '0 18px 48px rgba(0,0,0,0.3)',
                boxSizing: 'border-box', maxHeight: 'calc(100vh - 16px)', overflowY: 'auto',
              }}>
          {/* سوییچ شمسی/میلادی — هر دو با همان گرید مشترک اپ */}
          <div style={{ display: 'flex', gap: 4, justifyContent: 'center', marginBottom: 8 }}>
            {([['shamsi', 'شمسی'], ['gregorian', 'میلادی']] as const).map(([id, label]) => {
              const active = mode === id
              return (
                <button
                  key={id}
                  onClick={() => setMode(id)}
                  style={{
                    padding: '3px 14px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 10.5, fontWeight: 700, border: '1.5px solid',
                    borderColor: active ? 'var(--accent)' : 'var(--border)',
                    background: active ? 'var(--accent)' : 'transparent',
                    color: active ? 'white' : 'var(--text-muted)',
                  }}
                >{label}</button>
              )
            })}
          </div>

          {/* تب تقویم / چرخ‌دنده */}
          <div style={{ display: 'flex', gap: 4, justifyContent: 'center', marginBottom: 8 }}>
            {([['cal', '🗓 تقویم'], ['wheel', '🎡 چرخ‌دنده']] as const).map(([id, label]) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  style={{
                    padding: '3px 12px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 10, fontWeight: 700, border: '1.5px solid',
                    borderColor: active ? 'var(--accent)' : 'var(--border)',
                    background: active ? 'var(--accent)' : 'transparent',
                    color: active ? 'white' : 'var(--text-muted)',
                  }}
                >{label}</button>
              )
            })}
          </div>

          {tab === 'cal' ? (
            <MonthCalendar
              selected={datePart || null}
              onSelect={iso => { setDatePart(iso) }}
              calendarType={mode}
            />
          ) : (
            <WheelDatePicker
              value={datePart}
              onChange={iso => setDatePart(iso)}
              mode={mode}
            />
          )}

          {/* ساعت — همان TimeField مشترک کل اپ */}
          <div style={{ marginTop: 10 }}>
            <TimeField
              value={timePart}
              onChange={t => setTimePart(t)}
              format={timeFmt}
              accent={timeAccent}
              relativeOptions
            />
          </div>

          {/* انتخاب = بستن؛ مقدار هر لحظه در onChange والد است */}
          <button
            type="button"
            onClick={() => setOpen(false)}
            style={{
              marginTop: 10, width: '100%', padding: '8px 0', borderRadius: 10,
              border: 'none', cursor: 'pointer', fontFamily: 'inherit',
              background: 'var(--accent)', color: 'white', fontSize: 12.5, fontWeight: 700,
            }}
          >تأیید</button>
            </div>
          )}
        </>
      , document.body)}
    </div>
  )
}
