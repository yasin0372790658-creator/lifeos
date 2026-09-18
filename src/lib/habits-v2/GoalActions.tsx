// ═══════════════════════════════════════════════════════════════════════════════
// GoalActions — مودال‌های مشترک چرخه‌ی زیرهدف (§3.2, §3.4, §3.5)
//
// از هر دو صفحه‌ی «عادت‌ها» و «اهداف» استفاده می‌شود:
//  • NextSubGoalPrompt — «زیرهدف بعدی؟» بعد از اتمام duration زیرهدف فعال
//  • FailModal — شکست: مقدار/مدت جدید از صفر + یادداشت اختیاری (§12.3)
//  • RecoverModal — بازیابی: مدت کوتاه‌تر + یادداشت اجباری (§3.5)
// ═══════════════════════════════════════════════════════════════════════════════

import { useState } from 'react'
import { toPersianNum } from '../shamsi'
import { Card } from '../ui'
import type { GoalV2 } from './model'
import { STAGE_LABEL } from './model'
import { activeSubGoal, subGoalDurationReached, subGoalReachedFinal } from './engine'
import { todayKey, daysBetween } from './dates'

export interface GoalActionHandlers {
  onIncrease: (targetValue: number, durationDays: number) => void
  onRepeat: (durationDays: number) => void
  onAdvanceStage: (durationDays: number) => void
  onFail: (targetValue: number, durationDays: number, note?: string) => void
  onRecover: (durationDays: number, note: string) => void
}

// ─── «زیرهدف بعدی؟» — بعد از اتمام مدت زیرهدف فعال ─────────────────────────────

export function NextSubGoalPrompt({ goal, handlers }: { goal: GoalV2; handlers: GoalActionHandlers }) {
  const sub = activeSubGoal(goal)
  if (!sub) return null
  if (!subGoalDurationReached(sub, todayKey())) return null
  const reachedFinal = subGoalReachedFinal(goal, sub)
  const [mode, setMode] = useState<'choose' | 'increase' | 'repeat'>('choose')
  const [nextTarget, setNextTarget] = useState(String(sub.target_value))
  const [nextDays, setNextDays] = useState(String(sub.duration_days))

  const dayIn = Math.min(sub.duration_days, daysBetween(sub.start_date, todayKey()) + 1)

  return (
    <div style={{
      margin: '6px 0 10px', padding: '12px 14px', borderRadius: 12,
      background: 'rgba(110,159,255,0.08)', border: '1px solid rgba(110,159,255,0.35)',
    }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: '#6E9FFF', marginBottom: 8 }}>
        🎯 زیرهدف «{toPersianNum(sub.target_value)} {goal.unit} × {toPersianNum(sub.duration_days)} روز» تمام شد — چه کنم؟
      </div>
      {mode === 'choose' && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button onClick={() => setMode('increase')} style={promptBtn('#6E9FFF')}>📈 افزایش بده</button>
          <button onClick={() => setMode('repeat')} style={promptBtn('#4B3F72')}>🔁 همین مقدار ادامه بده</button>
          {reachedFinal && (
            <button onClick={() => handlers.onAdvanceStage(Number(nextDays) || sub.duration_days)} style={promptBtn('#2E7D5B')}>
              ⏭ برو به مرحله‌ی بعدی ({(() => { const ns: GoalV2['current_stage'] | null = goal.current_stage === 'habit_forming' ? 'mastery' : goal.current_stage === 'mastery' ? 'consolidation' : null; return ns ? STAGE_LABEL[ns] : '—' })()})
            </button>
          )}
        </div>
      )}
      {mode === 'increase' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <NumField label="مقدار جدید" value={nextTarget} onChange={setNextTarget} suffix={goal.unit} />
          <NumField label="مدت (روز)" value={nextDays} onChange={setNextDays} suffix="روز" />
          <button
            onClick={() => handlers.onIncrease(Number(nextTarget) || sub.target_value, Math.max(1, Number(nextDays) || sub.duration_days))}
            style={promptBtn('#6E9FFF', true)}
          >✓ ساخت زیرهدف</button>
        </div>
      )}
      {mode === 'repeat' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <NumField label="مدت (روز)" value={nextDays} onChange={setNextDays} suffix="روز" />
          <button
            onClick={() => handlers.onRepeat(Math.max(1, Number(nextDays) || sub.duration_days))}
            style={promptBtn('#4B3F72', true)}
          >✓ ادامه با {toPersianNum(sub.target_value)} {goal.unit}</button>
        </div>
      )}
      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8 }}>
        زیرهدف فعلی: روز {toPersianNum(dayIn)} از {toPersianNum(sub.duration_days)} · این پرسش تا تصمیم‌گیری نمایش داده می‌شود
      </div>
    </div>
  )
}

// ─── شکست (§3.4) ──────────────────────────────────────────────────────────────

export function FailModal({ goal, onClose, onConfirm }: {
  goal: GoalV2
  onClose: () => void
  onConfirm: (targetValue: number, durationDays: number, note?: string) => void
}) {
  const [target, setTarget] = useState('5')
  const [days, setDays] = useState('30')
  const [note, setNote] = useState('')
  return (
    <ModalShell onClose={onClose} title="⚠️ شکست — شروع دوباره">
      <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.9, margin: '0 0 12px' }}>
        زنجیره‌ی فعلی آرشیو می‌شود (در «تاریخچه‌ی تلاش‌ها» می‌ماند) و یک Cycle جدید از مرحله‌ی
        عادت‌سازی باز می‌شود. مقدار و مدت زیرهدف اول را از نو وارد کنید — چیزی از قبل استفاده نمی‌شود.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <NumField label="مقدار زیرهدف اول" value={target} onChange={setTarget} suffix={goal.unit || 'واحد'} />
        <NumField label="مدت (روز)" value={days} onChange={setDays} suffix="روز" />
      </div>
      <input
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="یادداشت (اختیاری) — چرا؟"
        maxLength={200}
        style={inputStyle}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button onClick={onClose} style={ghostBtn}>انصراف</button>
        <button
          onClick={() => onConfirm(Math.max(0.0001, Number(target) || 1), Math.max(1, Number(days) || 30), note.trim() || undefined)}
          style={{ ...promptBtn('#E05A5A', true), flex: 1 }}
        >شکست را ثبت کن</button>
      </div>
    </ModalShell>
  )
}

// ─── بازیابی (§3.5) ───────────────────────────────────────────────────────────

export function RecoverModal({ goal, onClose, onConfirm }: {
  goal: GoalV2
  onClose: () => void
  onConfirm: (durationDays: number, note: string) => void
}) {
  const sub = activeSubGoal(goal)
  const [days, setDays] = useState('7')
  const [note, setNote] = useState('')
  const invalid = !note.trim()
  return (
    <ModalShell onClose={onClose} title="🔄 بازیابی عادت">
      <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.9, margin: '0 0 12px' }}>
        زیرهدف نیمه‌کاره با همان مقدار ({toPersianNum(sub?.target_value ?? 0)} {goal.unit}) و لاگ‌هایش بایگانی می‌شود؛
        زیرهدف جدید با <b>همان مقدار</b> و مدتِ کوتاه‌تری که انتخاب می‌کنید ساخته می‌شود. یادداشت اجباری است.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <NumField label="مدت کوتاه‌تر (روز)" value={days} onChange={setDays} suffix="روز" />
      </div>
      <input
        value={note}
        onChange={e => setNote(e.target.value)}
        placeholder="یادداشت (اجباری) — مثلاً: سفر بودم، مریض بودم"
        maxLength={200}
        style={{ ...inputStyle, borderColor: invalid && note.length > 0 ? '#E05A5A' : 'var(--border)' }}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button onClick={onClose} style={ghostBtn}>انصراف</button>
        <button
          disabled={invalid}
          onClick={() => onConfirm(Math.max(1, Number(days) || 7), note.trim())}
          style={{ ...promptBtn('#2E7D5B', true), flex: 1, opacity: invalid ? 0.5 : 1, cursor: invalid ? 'not-allowed' : 'pointer' }}
        >بازیابی را ثبت کن</button>
      </div>
    </ModalShell>
  )
}

// ─── shells ───────────────────────────────────────────────────────────────────

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 130, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={onClose}
    >
      <div onClick={e => e.stopPropagation()} style={{ width: 380, maxWidth: '92vw' }}>
        <Card style={{ padding: 20 }}>
          <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 12, color: 'var(--text-primary)' }}>{title}</div>
          {children}
        </Card>
      </div>
    </div>
  )
}

function NumField({ label, value, onChange, suffix }: { label: string; value: string; onChange: (v: string) => void; suffix?: string }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--text-muted)' }}>
      {label}
      <input
        type="number" min={0} step="any" inputMode="decimal"
        value={value}
        onChange={e => onChange(e.target.value)}
        style={{
          width: 72, padding: '7px 8px', borderRadius: 8, textAlign: 'center', direction: 'ltr',
          border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
          fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none',
        }}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  )
}

function promptBtn(color: string, filled = false): React.CSSProperties {
  return {
    padding: '7px 14px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
    border: `1.5px solid ${color}`, fontSize: 11.5, fontWeight: 700,
    background: filled ? color : `${color}14`, color: filled ? '#fff' : color,
    transition: 'all 0.15s',
  }
}

const ghostBtn: React.CSSProperties = {
  padding: '8px 16px', borderRadius: 9, border: '1.5px solid var(--border)',
  background: 'transparent', color: 'var(--text-secondary)', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit',
}

const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 9,
  border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
  fontSize: 12.5, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none',
}
