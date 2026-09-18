// ═══════════════════════════════════════════════════════════════════════════════
// TimeField — فیلد زمان قابل استفاده در کل اپ (Tasks, Reminders, Calendar, …)
//
// ظاهر: هم‌تم با inputهای اپ (bg-hover + border + radius 10).
// کلیک → پاپ‌اور TimePicker با جای‌گذاری هوشمند (flip عمودی/افقی).
// حالت‌ها: خالی، مقدار، disabled، error، focus، readOnly.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  displayTime, isValidTimeStr, parseTime, type TimeFormat, type TimePreset, type TimeValue,
} from '../../lib/time/time-core'
import TimePicker from './TimePicker'

export interface TimeFieldProps {
  /** «HH:MM» نرمال ۲۴ساعته یا '' — منبع حقیقت همیشه این است */
  value: string
  onChange: (hhmm: string) => void
  format?: TimeFormat
  persian?: boolean
  placeholder?: string
  disabled?: boolean
  readOnly?: boolean
  error?: boolean
  label?: string
  /** پریست‌های سفارشی؛ undefined = پیش‌فرض، [] = مخفی */
  presets?: TimePreset[]
  /** گزینه‌های نسبی نشان داده شوند؟ */
  relativeOptions?: boolean
  icon?: string
  accent?: string
  /** عرض فیلد */
  width?: number | string
  title?: string
  onOpenChange?: (open: boolean) => void
}

const fieldBase: React.CSSProperties = {
  background: 'var(--bg-hover)',
  border: '1.5px solid var(--border)', borderRadius: 10,
  padding: '9px 12px', fontSize: 13, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
  transition: 'border-color 0.15s, box-shadow 0.15s',
}

export default function TimeField({
  value, onChange, format = '24h', persian = false,
  placeholder = 'انتخاب ساعت…', disabled = false, readOnly = false,
  error = false, label, presets, relativeOptions = true,
  icon = '🕐', accent = 'var(--accent)', width = '100%', title,
  onOpenChange,
}: TimeFieldProps) {
  const [open, setOpen] = useState(false)
  const [flipV, setFlipV] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  const parsed = parseTime(value)
  const valid = value === '' || isValidTimeStr(value)

  useEffect(() => { onOpenChange?.(open) }, [open, onOpenChange])

  // بستن با کلیک بیرون
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // جای‌گذاری هوشمند پاپ‌اور: اگر پایین جا نیست، بالا باز شود
  useLayoutEffect(() => {
    if (!open) return
    const el = popRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setFlipV(r.bottom > window.innerHeight - 8 && r.height < r.top)
  }, [open])

  const tv: TimeValue = parsed ?? { hour: 9, minute: 0 }

  /** تمرکز روی بخش ساعت بعد از باز شدن — جریان کیبورد فوری شروع شود */
  const focusPicker = () => {
    window.setTimeout(() => {
      popRef.current?.querySelector<HTMLButtonElement>('.tp-seg')?.focus()
    }, 30)
  }

  const borderColor = error
    ? '#E05A5A'
    : open
      ? accent
      : 'var(--border)'

  const picker = (
    <div ref={popRef} className="fade-up tp-pop" style={{
      position: 'absolute', zIndex: 260,
      ...(flipV ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }),
      insetInlineStart: 0,
      background: 'var(--bg-elevated)', border: '1px solid var(--border)',
      borderRadius: 16, padding: 14, boxShadow: '0 18px 48px rgba(0,0,0,0.3)',
      width: 300, maxWidth: '86vw',
    }}>
      <TimePicker
        value={tv}
        onChange={t => onChange(`${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`)}
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
        format={format}
        persian={persian}
        presets={presets}
        relativeOptions={relativeOptions}
        accent={accent}
      />
    </div>
  )

  return (
    <div ref={wrapRef} style={{ position: 'relative', width }}>
      {label && (
        <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
          {label}
        </div>
      )}
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-invalid={error || undefined}
        aria-label={label ?? 'انتخاب ساعت'}
        disabled={disabled}
        title={title ?? (readOnly ? undefined : 'کلیک: انتخاب ساعت')}
        onClick={() => { if (!disabled && !readOnly) { setOpen(o => !o); if (!open) focusPicker() } }}
        onKeyDown={e => {
          if (disabled || readOnly) return
          if (e.key === 'Escape' && open) {
            // فقط پاپ‌اور بسته شود — نه دیالوگ والد (جلوگیری از اسکیپ زنجیره‌ای)
            e.preventDefault(); e.stopPropagation(); setOpen(false)
            return
          }
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
            e.preventDefault(); setOpen(true); focusPicker()
          }
        }}
        className={`tp-field ${open ? 'tp-field-open' : ''}`}
        style={{
          ...fieldBase,
          width: '100%',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          borderColor,
          cursor: disabled ? 'not-allowed' : readOnly ? 'default' : 'pointer',
          opacity: disabled ? 0.55 : 1,
          boxShadow: open ? `0 0 0 3px ${error ? 'rgba(224,90,90,0.12)' : 'var(--accent-soft)'}` : 'none',
        }}
        onMouseEnter={e => { if (!disabled && !open) e.currentTarget.style.borderColor = 'var(--border-strong)' }}
        onMouseLeave={e => { if (!open) e.currentTarget.style.borderColor = error ? '#E05A5A' : 'var(--border)' }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span style={{ flexShrink: 0, fontSize: 13, opacity: parsed ? 1 : 0.55 }}>{icon}</span>
          <span
            className="tabular"
            style={{
              fontWeight: parsed ? 700 : 400,
              whiteSpace: 'nowrap',
              color: parsed ? (error ? '#E05A5A' : 'var(--text-primary)') : 'var(--text-muted)',
            }}
          >
            {parsed ? displayTime(parsed, { format, persian }) : placeholder}
          </span>
        </span>
        {!readOnly && (
          <span style={{ fontSize: 9, color: 'var(--text-muted)', flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>▼</span>
        )}
      </button>

      {open && !disabled && !readOnly && picker}
    </div>
  )
}
