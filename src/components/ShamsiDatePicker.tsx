// ═══════════════════════════════════════════════════════════════════════════════
// ShamsiDatePicker — انتخابگر تاریخ هم‌تم با اپ، شمسی‌اول با پشتیبانی میلادی
//
// مقدار همیشه ISO میلادی است (مبنای ذخیره‌سازی مشترک)؛ فقط «انتخاب» دوگانه است.
// پاپ‌اور با مختصات fixed (portal) باز می‌شود — همیشه کامل داخل صفحه، بدون
// نیاز به اسکرول (حتی وسط دیالوگ‌های بلند). دو تب:
//  • «تقویم» — گرید MonthCalendar مشترک اپ (با پرش چرخ‌دنده‌ای ماه/سال)
//  • «چرخ‌دنده» — سه ستون iOS مانند سال/ماه/روز برای انتخاب سریع
// فیلد بسته، تاریخ را هم شمسی و هم میلادی نشان می‌دهد.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import MonthCalendar from './MonthCalendar'
import WheelDatePicker from './WheelDatePicker'
import { useFixedPopover } from './useFixedPopover'
import { toShamsi, toPersianNum } from '../lib/shamsi'
import { useApp } from '../lib/store'

export const GREGORIAN_MONTH_NAMES_FA = [
  'ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن',
  'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر',
]

/** ISO «YYYY-MM-DD» → «۲۱ شهریور ۱۴۰۵» */
export function shamsiLabel(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [gy, gm, gd] = iso.split('-').map(Number)
  const s = toShamsi(new Date(gy, gm - 1, gd))
  return `${toPersianNum(s.day)} ${s.monthName} ${toPersianNum(s.year)}`
}

/** ISO «YYYY-MM-DD» → «۲۱ سپتامبر ۲۰۲۶» */
export function gregorianLabel(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [gy, gm, gd] = iso.split('-').map(Number)
  return `${toPersianNum(gd)} ${GREGORIAN_MONTH_NAMES_FA[gm - 1]} ${toPersianNum(gy)}`
}

const fieldStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-hover)',
  border: '1.5px solid var(--border)', borderRadius: 10,
  padding: '9px 12px', fontSize: 13, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
  transition: 'border-color 0.15s', cursor: 'pointer',
}

const POP_W = 300
const POP_H = 400
/** ارتفاع پاپ‌اور حالت فقط-چرخ‌دنده (بدون هدر گرید و کوچک‌تر) */
const WHEEL_ONLY_H = 330

export default function ShamsiDatePicker({ value, onChange, disableFuture = false, wheelOnly = false }: {
  value: string          // ISO میلادی
  onChange: (iso: string) => void
  disableFuture?: boolean
  /** فقط حالت چرخ‌دنده (بدون تب تقویم) — برای انتخابگرهای ساده مثل تاریخ تولد */
  wheelOnly?: boolean
}) {
  const { settings } = useApp()
  const calType = (settings as { tasksCalendarType?: 'shamsi' | 'gregorian' | 'qamari' }).tasksCalendarType ?? 'shamsi'
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'cal' | 'wheel'>(wheelOnly ? 'wheel' : 'cal')
  // پیش‌فرض: تقویم پیش‌فرض کاربر؛ سوییچ دستی داخل پاپ‌اور است
  const [mode, setMode] = useState<'shamsi' | 'gregorian'>(calType === 'gregorian' ? 'gregorian' : 'shamsi')
  const wrapRef = useRef<HTMLDivElement>(null)

  const { popRef, style: popStyle } = useFixedPopover(open, wrapRef, { width: POP_W, height: wheelOnly ? WHEEL_ONLY_H : POP_H })

  // اگر تقویم پیش‌فرض کاربر عوض شد، مود انتخاب پاپ‌اور هم دنبالش برود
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

  const hasValue = /^\d{4}-\d{2}-\d{2}$/.test(value)

  const chipStyle = (active: boolean): React.CSSProperties => ({
    padding: '3px 14px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
    fontSize: 10.5, fontWeight: 700, border: '1.5px solid',
    borderColor: active ? 'var(--accent)' : 'var(--border)',
    background: active ? 'var(--accent)' : 'transparent',
    color: active ? 'white' : 'var(--text-muted)',
  })

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{ ...fieldStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span style={{ flexShrink: 0, fontSize: 13 }}>📅</span>
          {hasValue ? (
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
              <span style={{ fontWeight: 700, whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>
                {shamsiLabel(value)}
              </span>
              <span style={{ fontSize: 9.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                {gregorianLabel(value)}
              </span>
            </span>
          ) : (
            <span style={{ fontWeight: 700, color: 'var(--text-muted)' }}>انتخاب تاریخ…</span>
          )}
        </span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
          {calType === 'shamsi' ? 'شمسی + میلادی' : calType === 'qamari' ? 'تقویم قمری' : 'میلادی + شمسی'}
        </span>
      </button>

      {/* overlay + پاپ‌اور با portal به body — تا از containing-block و کلیپِ
          دیالوگ‌های والد (backdrop-filter/overflow) فرار کند و واقعاً fixed باشد */}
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
              }}
            >
              {/* سوییچ شمسی/میلادی + (در حالت عادی) تب‌های تقویم/چرخ‌دنده */}
              <div style={{ display: 'flex', gap: 4, justifyContent: 'center', marginBottom: 8 }}>
                {([['shamsi', 'شمسی'], ['gregorian', 'میلادی']] as const).map(([id, label]) => (
                  <button key={id} onClick={() => setMode(id)} style={chipStyle(mode === id)}>{label}</button>
                ))}
              </div>
              {!wheelOnly && (
                <div style={{ display: 'flex', gap: 4, justifyContent: 'center', marginBottom: 8 }}>
                  {([['cal', '🗓 تقویم'], ['wheel', '🎡 چرخ‌دنده']] as const).map(([id, label]) => (
                    <button key={id} onClick={() => setTab(id)} style={{ ...chipStyle(tab === id), fontSize: 10 }}>{label}</button>
                  ))}
                </div>
              )}

              {tab === 'cal' && !wheelOnly ? (
                <MonthCalendar
                  selected={value || null}
                  onSelect={iso => { onChange(iso); setOpen(false) }}
                  disableFuture={disableFuture}
                  calendarType={mode}
                />
              ) : (
                <>
                  {/* چرخ‌دنده مقدار را زنده به‌روز می‌کند — بستن فقط با تأیید/کلیک بیرون */}
                  <WheelDatePicker
                    value={value}
                    onChange={iso => onChange(iso)}
                    mode={mode}
                    disableFuture={disableFuture}
                  />
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    style={{
                      marginTop: 8, width: '100%', padding: '8px 0', borderRadius: 10,
                      border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                      background: 'var(--accent)', color: 'white', fontSize: 12.5, fontWeight: 700,
                    }}
                  >تأیید</button>
                </>
              )}
            </div>
          )}
        </>,
        document.body,
      )}
    </div>
  )
}
