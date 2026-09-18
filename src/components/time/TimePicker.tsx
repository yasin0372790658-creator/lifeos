// ═══════════════════════════════════════════════════════════════════════════════
// TimePicker — پنل انتخاب زمان (نمایش دیجیتال + ساعت + پریست‌ها + کیبورد)
//
// فقط یک لایه‌ی UI است؛ مقدار نرمال «HH:MM» ۲۴ساعته می‌گیرد و می‌دهد.
// • نمایش دیجیتال بزرگ با انتخاب ساعت/دقیقه/AM-PM
// • ClockFace تعاملی (کلیک + درگ) — بعد از انتخاب ساعت خودکار به دقیقه می‌رود
// • پریست‌های سریع (پیکربندی‌پذیر — presetId=…) و گزینه‌های نسبی از «الان»
// • کیبورد: تایپ ارقام روی بخش فعال، ↑↓ گام‌های ۱۰ دقیقه‌ای/۱ ساعته،
//   ←→ گام ریز، T = اکنون، Enter = تأیید، Esc = انصراف
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_PRESETS, DEFAULT_RELATIVES, from12Hour, isPM, nowTimeValue,
  relativeToValue, roundToStep, to12Hour, type TimeFormat, type TimePreset, type TimeValue,
} from '../../lib/time/time-core'
import { toPersianNum } from '../../lib/shamsi'
import ClockFace from './ClockFace'

export interface TimePickerProps {
  value: TimeValue
  onChange: (t: TimeValue) => void
  onConfirm: () => void
  onCancel: () => void
  format?: TimeFormat
  persian?: boolean
  /** پریست‌های سفارشی — پیش‌فرض DEFAULT_PRESETS؛ [] = مخفی */
  presets?: TimePreset[]
  /** گزینه‌های نسبی — پیش‌فرض DEFAULT_RELATIVES؛ [] = مخفی */
  relativeOptions?: boolean
  accent?: string
  autoFocus?: boolean
}

type Segment = 'hour' | 'minute'

const pad2 = (n: number) => String(n).padStart(2, '0')
const fa = (s: string | number) => toPersianNum(String(s))

export default function TimePicker({
  value, onChange, onConfirm, onCancel,
  format = '24h', persian = false,
  presets = DEFAULT_PRESETS, relativeOptions = true,
  accent = 'var(--accent)', autoFocus = true,
}: TimePickerProps) {
  const [segment, setSegment] = useState<Segment>('hour')
  const [draft, setDraft] = useState('') // ارقام تایپ‌شده‌ی پیوسته
  const draftTimer = useRef<number | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  // چه چیزی روی ساعت نشان بدهیم؟ دقیقه فقط وقتی segment=minute یا دقیقه عوض شده
  const clockMode = segment === 'minute' ? 'minutes' as const : 'hours' as const

  // ── پاک‌کردن دRAFT بعد از 1s توقف ──
  const bumpDraft = (d: string) => {
    setDraft(d)
    if (draftTimer.current) window.clearTimeout(draftTimer.current)
    draftTimer.current = window.setTimeout(() => setDraft(''), 900)
  }
  useEffect(() => () => { if (draftTimer.current) window.clearTimeout(draftTimer.current) }, [])

  // ── ست ساعت/دقیقه ──
  const setHour = (h: number) => onChange({ hour: ((h % 24) + 24) % 24, minute: value.minute })
  const setMinute = (m: number) => onChange({ hour: value.hour, minute: ((m % 60) + 60) % 60 })

  const switchMeridiem = () => {
    const h = value.hour
    const nh = h < 12 ? h + 12 : h - 12
    onChange({ hour: nh, minute: value.minute })
  }

  // ── کیبورد ──
  const onKeyDown = (e: React.KeyboardEvent) => {
    const key = e.key
    // تایپ ارقام — فارسی یا انگلیسی
    const faDigit = '۰۱۲۳۴۵۶۷۸۹'.indexOf(key)
    const isDigit = /^\d$/.test(key) || faDigit >= 0
    if (isDigit) {
      e.preventDefault()
      const d = faDigit >= 0 ? String(faDigit) : key
      const maxLen = segment === 'hour' ? (format === '24h' ? 2 : 2) : 2
      const next = (draft + d).slice(-maxLen)
      const n = Number(next)
      if (segment === 'hour') {
        const max = format === '24h' ? 23 : 12
        if (n > max) {
          // رقم اول بزرگ — همان را بگیر و رد کن
          const one = Number(d)
          if (one >= 1) { setHour12(one); bumpDraft(d) }
          return
        }
        setHour12(n)
        bumpDraft(next)
        // بعد از دو رقم کامل → به دقیقه برو
        if (next.length === 2) { setSegment('minute'); setDraft('') }
      } else {
        if (n > 59) return
        setMinute(n)
        bumpDraft(next)
        if (next.length === 2) { setDraft(''); onConfirmAfterSet() }
      }
      return
    }
    if (draft) { setDraft('') }

    switch (key) {
      case 'ArrowUp': {
        e.preventDefault()
        if (segment === 'hour') setHour(value.hour + (format === '12h' && e.shiftKey ? 1 : 1))
        else setMinute(value.minute + (e.shiftKey ? 5 : 1))
        break
      }
      case 'ArrowDown': {
        e.preventDefault()
        if (segment === 'hour') setHour(value.hour - 1)
        else setMinute(value.minute - (e.shiftKey ? 5 : 1))
        break
      }
      case 'ArrowRight': {
        e.preventDefault()
        if (segment === 'hour') setHour(value.hour + 1)
        else setMinute(value.minute + 1)
        break
      }
      case 'ArrowLeft': {
        e.preventDefault()
        if (segment === 'hour') setHour(value.hour - 1)
        else setMinute(value.minute - 1)
        break
      }
      case 'Tab': {
        // hour → (ampm) → minute → hour …
        e.preventDefault()
        const order: Segment[] = format === '12h' ? ['hour', 'minute'] : ['hour', 'minute']
        const idx = order.indexOf(segment)
        setSegment(order[(idx + (e.shiftKey ? order.length - 1 : 1)) % order.length])
        setDraft('')
        break
      }
      case 'a':
      case 'A':
        if (format === '12h' && value.hour >= 12) { e.preventDefault(); switchMeridiem() }
        break
      case 'p':
      case 'P':
        if (format === '12h' && value.hour < 12) { e.preventDefault(); switchMeridiem() }
        break
      case 't':
      case 'T':
        e.preventDefault()
        onChange(roundToStep(nowTimeValue(), 1))
        break
      case 'Enter':
        e.preventDefault()
        onConfirm()
        break
      case 'Escape':
        e.preventDefault()
        e.stopPropagation() // فقط پیکر بسته شود — دیالوگ والد باز بماند
        onCancel()
        break
    }
  }

  /** ست ساعت با توجه به فرمت — در 12h رقم تایپ‌شده با مریدیِم فعلی ترکیب می‌شود */
  const setHour12 = (n: number) => {
    if (format === '12h') {
      const pm = isPM(value.hour)
      onChange({ hour: from12Hour(Math.min(12, Math.max(1, n)), pm), minute: value.minute })
    } else {
      setHour(n)
    }
  }

  /** بعد از تایپ دقیقه‌ی کامل، تأیید نکن — کاربر Enter/Confirm را خودش می‌زند؛
      اما مود ساعت را بسته نگه دار. (فعلاً فقط تمرکز بماند) */
  const onConfirmAfterSet = () => { /* noop — برای خوانایی جریان */ }

  // نمایش دیجیتال — رقم‌های draft جایگزین موقت می‌شوند
  const shownHourStr = segment === 'hour' && draft ? pad2(Number(draft) || 0) : pad2(format === '12h' ? to12Hour(value.hour) : value.hour)
  const shownMinuteStr = segment === 'minute' && draft ? pad2(Number(draft) || 0) : pad2(value.minute)

  const showMeridiem = format === '12h'

  const presetsList = useMemo(() => presets ?? DEFAULT_PRESETS, [presets])

  const now = nowTimeValue()
  const relList = relativeOptions ? DEFAULT_RELATIVES : []

  return (
    <div
      ref={rootRef}
      className="tp-root"
      onKeyDown={onKeyDown}
      tabIndex={autoFocus ? -1 : undefined}
      role="group"
      aria-label="انتخاب زمان"
      style={{ outline: 'none', direction: 'rtl', fontFamily: 'inherit' }}
    >
      {/* ── نمایش دیجیتال ── */}
      <div className="tp-digital" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, direction: 'ltr', marginBottom: 4 }}>
        <button
          type="button"
          className={`tp-seg ${segment === 'hour' ? 'tp-seg-active' : ''}`}
          onClick={() => { setSegment('hour'); setDraft('') }}
          aria-label="ساعت"
          style={{
            fontVariantNumeric: 'tabular-nums',
            color: segment === 'hour' ? accent : 'var(--text-primary)',
          }}
        >{shownHourStr}</button>
        <span className="tp-colon">:</span>
        <button
          type="button"
          className={`tp-seg ${segment === 'minute' ? 'tp-seg-active' : ''}`}
          onClick={() => { setSegment('minute'); setDraft('') }}
          aria-label="دقیقه"
          style={{
            fontVariantNumeric: 'tabular-nums',
            color: segment === 'minute' ? accent : 'var(--text-primary)',
          }}
        >{shownMinuteStr}</button>
        {showMeridiem && (
          <button
            type="button"
            className="tp-ampm"
            onClick={switchMeridiem}
            title="تعویض AM/PM"
            aria-label={isPM(value.hour) ? 'بعدازظهر' : 'قبل‌ازظهر'}
            style={{ color: accent }}
          >
            {isPM(value.hour) ? (persian ? 'ب.ظ' : 'PM') : (persian ? 'ق.ظ' : 'AM')}
          </button>
        )}
      </div>

      {/* ── ساعت تعاملی ── */}
      <ClockFace
        mode={clockMode}
        hour24={format === '24h'}
        hour={value.hour}
        minute={value.minute}
        onHour={h => {
          setHour(h)
          // انتخاب ساعت → مود دقیقه (کلیک؛ درگ با onHourDragEnd)
          window.setTimeout(() => setSegment('minute'), 0)
        }}
        onMinute={m => setMinute(m)}
        onMinuteDragEnd={onConfirm}
        persian={persian}
        accent={accent}
      />

      {/* ── پریست‌ها ── */}
      {presetsList.length > 0 && (
        <div className="tp-presets" style={{ display: 'flex', gap: 5, justifyContent: 'center', flexWrap: 'wrap', marginTop: 2 }}>
          {presetsList.map(p => {
            const t: TimeValue = { hour: p.hour, minute: p.minute }
            const active = value.hour === p.hour && value.minute === p.minute
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onChange(t)}
                title={`${persian ? p.labelFa : p.labelEn} — ${pad2(format === '12h' ? to12Hour(p.hour) : p.hour)}:${pad2(p.minute)}`}
                style={{
                  padding: '3px 10px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 10.5, fontWeight: 600,
                  border: `1.5px solid ${active ? accent : 'var(--border)'}`,
                  background: active ? accent : 'transparent',
                  color: active ? '#fff' : 'var(--text-muted)',
                  transition: 'all 0.15s',
                }}
              >
                {p.icon ? `${p.icon} ` : ''}{persian ? p.labelFa : p.labelEn}
              </button>
            )
          })}
        </div>
      )}

      {/* ── گزینه‌های نسبی ── */}
      {relList.length > 0 && (
        <div style={{ display: 'flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap', marginTop: 6 }}>
          {relList.map(r => {
            const t = relativeToValue(r, now)
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onChange(t)}
                style={{
                  padding: '2px 9px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 10, border: '1px dashed var(--border)', background: 'transparent',
                  color: 'var(--text-muted)', transition: 'all 0.15s',
                }}
                onMouseEnter={e => (e.currentTarget.style.borderColor = accent)}
                onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}
              >
                {persian ? r.labelFa : r.labelEn}
                <span style={{ opacity: 0.7, marginRight: 4, direction: 'ltr', display: 'inline-block' }}>
                  {fa(pad2(t.hour))}:{fa(pad2(t.minute))}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* ── دکمه‌ها + راهنمای کیبورد ── */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
        <div className="tp-kbd-hints" style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 9.5, color: 'var(--text-muted)' }}>
          <kbd className="kbd">↑↓</kbd>
          <kbd className="kbd">T</kbd>
          <kbd className="kbd">Esc</kbd>
          <kbd className="kbd">↵</kbd>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              padding: '6px 14px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
              border: '1px solid var(--border)', background: 'transparent',
              color: 'var(--text-secondary)', fontSize: 11.5,
            }}
          >انصراف</button>
          <button
            type="button"
            onClick={onConfirm}
            className="tp-confirm"
            style={{
              padding: '6px 16px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
              border: 'none', background: accent, color: '#fff', fontSize: 11.5, fontWeight: 700,
            }}
          >تأیید</button>
        </div>
      </div>
    </div>
  )
}
