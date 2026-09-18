// ═══════════════════════════════════════════════════════════════════════════════
// TaskQuickAdd — مودال کوچکِ «افزودن تسک» برای داشبورد
//
// فلسفه: تاریخ همان روزِ انتخاب‌شده‌ی تقویم است (پیش‌فرض و غیرقابل‌تغییر)؛
// کاربر فقط عنوان + یادداشت اختیاری + ساعت اختیاری می‌دهد. برای اولویت، هدف،
// تکرار و یادآوری، دکمه‌ی «تنظیمات کامل» همان مودال کامل صفحه‌ی کارها را باز می‌کند.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useState } from 'react'
import { toShamsi, toPersianNum } from '../lib/shamsi'
import { dueLabelFromISO } from '../lib/task-utils'
import TimeField from './time/TimeField'
import { useTimeFormat } from '../lib/time/useTimeFormat'

export interface QuickTaskData {
  title: string
  notes?: string
  time?: string
}

const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-hover)',
  border: '1.5px solid var(--border)', borderRadius: 10,
  padding: '9px 12px', fontSize: 13, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
  transition: 'border-color 0.15s',
}

export default function TaskQuickAdd({ open, dayISO, onClose, onSave, onOpenFull }: {
  open: boolean
  /** روزِ مقصد — از تقویم داشبورد می‌آید؛ عوض‌کردنش عمداً اینجا نیست */
  dayISO: string
  onClose: () => void
  onSave: (data: QuickTaskData) => void
  /** «تنظیمات کامل» — مودال کامل (اولویت، هدف، تکرار و…) را باز می‌کند */
  onOpenFull: () => void
}) {
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [time, setTime] = useState('')
  const [timeOpen, setTimeOpen] = useState(false)
  const { format: timeFmt, accent: timeAccent } = useTimeFormat()

  // هر بار باز شدن، فرم خالی شروع می‌شود
  useEffect(() => {
    if (open) { setTitle(''); setNotes(''); setTime(''); setTimeOpen(false) }
  }, [open])

  if (!open) return null

  // برچسب روز مقصد: «امروز · شنبه ۲۱ شهریور»
  const dayDate = new Date(dayISO + 'T12:00:00')
  const s = toShamsi(dayDate)
  const dayLabel = `${s.dayName} ${toPersianNum(s.day)} ${s.monthName}`
  const dueChip = dueLabelFromISO(dayISO)

  const submit = () => {
    if (!title.trim()) return
    onSave({
      title: title.trim(),
      notes: notes.trim() || undefined,
      time: timeOpen && time ? time : undefined,
    })
    onClose()
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        background: 'rgba(36,27,58,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      onKeyDown={e => { if (e.key === 'Escape') onClose() }}
    >
      <div className="fade-up" style={{
        background: 'var(--bg-elevated)', borderRadius: 20, padding: '20px 22px',
        width: 440, maxWidth: '92vw',
        boxShadow: '0 24px 64px rgba(0,0,0,0.3)', border: '1px solid var(--border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>➕ تسک جدید</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 18 }}>×</button>
        </div>

        {/* روز مقصد — همان انتخاب تقویم؛ چیزی برای تغییر دادن نیست */}
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 14,
          padding: '4px 12px', borderRadius: 99, fontSize: 11.5, fontWeight: 700,
          background: 'rgba(242,166,90,0.14)', color: '#C07430',
          border: '1px solid rgba(242,166,90,0.35)',
        }}>
          📅 {dueChip} · {dayLabel}
        </div>

        {/* عنوان */}
        <input
          autoFocus
          value={title}
          onChange={e => setTitle(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit() }}
          placeholder="چه کاری باید انجام بشه؟"
          style={{ ...inputStyle, marginBottom: 10 }}
          onFocus={e => (e.target.style.borderColor = '#6E9FFF')}
          onBlur={e => (e.target.style.borderColor = 'var(--border)')}
        />

        {/* یادداشت اختیاری */}
        <textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit() }}
          placeholder="یادداشت (اختیاری)…"
          rows={2}
          style={{ ...inputStyle, resize: 'none', lineHeight: 1.7, marginBottom: 10 }}
          onFocus={e => (e.target.style.borderColor = '#6E9FFF')}
          onBlur={e => (e.target.style.borderColor = 'var(--border)')}
        />

        {/* ساعت انجام — اختیاری، فقط وقتی خواستی باز می‌شود */}
        {timeOpen ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <TimeField
              value={time}
              onChange={setTime}
              format={timeFmt}
              accent={timeAccent}
              width={170}
              relativeOptions={false}
            />
            <button
              onClick={() => { setTimeOpen(false); setTime('') }}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}
            >حذف</button>
          </div>
        ) : (
          <button
            onClick={() => setTimeOpen(true)}
            style={{
              marginBottom: 10, background: 'none', border: 'none', cursor: 'pointer',
              color: '#6E9FFF', fontSize: 11.5, fontFamily: 'inherit', padding: 0,
            }}
          >+ ساعت انجام (اختیاری)</button>
        )}

        {/* دکمه‌ها */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            onClick={onOpenFull}
            title="اولویت، هدف، تکرار، یادآوری و… — مودال کامل"
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--text-muted)', fontSize: 11.5, fontFamily: 'inherit',
              marginRight: 'auto', textDecoration: 'underline', textUnderlineOffset: 3,
            }}
          >تنظیمات کامل…</button>
          <button
            onClick={onClose}
            style={{
              padding: '9px 18px', borderRadius: 10, border: '1px solid var(--border)',
              background: 'transparent', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >انصراف</button>
          <button
            onClick={submit}
            disabled={!title.trim()}
            style={{
              padding: '9px 22px', borderRadius: 10, border: 'none',
              background: title.trim() ? '#F2A65A' : 'var(--border)',
              color: title.trim() ? '#241B3A' : 'var(--text-muted)', fontSize: 13,
              fontWeight: 700, cursor: title.trim() ? 'pointer' : 'default', fontFamily: 'inherit',
              boxShadow: title.trim() ? '0 2px 8px rgba(242,166,90,0.35)' : 'none',
            }}
          >افزودن</button>
        </div>
      </div>
    </div>
  )
}
