// ═══════════════════════════════════════════════════════════════════════════════
// CycleTap — مکانیزم ثبت روزانه (spec §4.2 + بازخورد کاربر)
//
// دو حالت:
//  • پیشرفته (simple=false): چرخش سه‌حالته‌ی کیفیت — فقط عادت‌های «پیشرفته»
//      خالی → کامل (سبز) → ناقص (زرد) → اضطراری (قرمز) → خالی
//  • ساده (simple=true): تک‌حالته — فقط تیک «انجام شد» / پاک‌کردن تیک
//
// Long-press (یا کلیک راست) → ورودی مقدار دقیق؛ کیفیت از آستانه‌ها محاسبه می‌شود.
// ═══════════════════════════════════════════════════════════════════════════════

import { useRef, useState } from 'react'
import { toPersianNum } from '../lib/shamsi'
import type { LogQuality } from '../lib/habits-v2/model'
import type { QualityColors } from '../lib/habits-v2/model'

export type TapState = LogQuality | 'empty'

const NEXT_STATE: Record<TapState, TapState> = {
  empty: 'complete',
  complete: 'incomplete',
  incomplete: 'emergency',
  emergency: 'empty',
}

export function CycleTap({
  state,
  colors,
  size = 24,
  title,
  onCycle,
  onExact,
  exactUnit,
  exactCurrent,
  simple,
}: {
  state: TapState
  colors: QualityColors
  size?: number
  title?: string
  /** هر تپ = حالت بعدی چرخه (فقط حالت پیشرفته) */
  onCycle: (next: TapState) => void
  /** مقدار دقیق وارد شد (null = پاک‌کردن) */
  onExact: (value: number | null) => void
  exactUnit?: string
  exactCurrent?: number
  /** حالت ساده: تک‌حالته — تپ = تیک «انجام شد»؛ تپ دوباره = پاک‌کردن */
  simple?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [val, setVal] = useState('')
  const holdRef = useRef<number | null>(null)
  const longPressedRef = useRef(false)
  const styleOf = (s: TapState): React.CSSProperties => {
    const bg = s === 'empty' ? 'var(--border)' : colors[s]
    return {
      width: size, height: size, borderRadius: '50%', cursor: 'pointer', flexShrink: 0,
      background: bg, border: s === 'empty' ? `1.5px solid var(--border-strong)` : 'none',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: size * 0.42, color: '#fff', fontWeight: 800,
      boxShadow: s === 'complete' ? `0 2px 6px ${colors.complete}55` : 'none',
      transition: 'background 0.15s',
    }
  }
  const icon: Record<TapState, string> = { empty: '', complete: '✓', incomplete: '≈', emergency: '!' }

  const start = () => { longPressedRef.current = false }
  const onDown = () => {
    holdRef.current = window.setTimeout(() => {
      longPressedRef.current = true
      setVal(exactCurrent != null && exactCurrent > 0 ? String(exactCurrent) : '')
      setEditing(true)
    }, 450)
  }
  const cancel = () => { if (holdRef.current != null) { clearTimeout(holdRef.current); holdRef.current = null } }
  const click = () => {
    if (longPressedRef.current) { longPressedRef.current = false; return }
    if (simple) {
      // تک‌حالته: تیک زدن / برداشتن — نه چرخش سه‌حالته
      onCycle(state === 'complete' ? 'empty' : 'complete')
      return
    }
    onCycle(NEXT_STATE[state])
  }

  if (editing) {
    return (
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
        <input
          autoFocus
          type="number" min={0} step="any" inputMode="decimal"
          value={val}
          placeholder="0"
          onChange={e => setVal(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              const n = Number(val)
              onExact(Number.isFinite(n) ? Math.max(0, n) : null)
              setEditing(false)
            }
            if (e.key === 'Escape') setEditing(false)
          }}
          onBlur={() => setEditing(false)}
          style={{
            width: 58, height: size + 2, borderRadius: 7, textAlign: 'center', direction: 'ltr',
            border: '1.5px solid var(--accent)', background: 'var(--bg-elevated)',
            fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none',
          }}
        />
        {exactUnit && <span style={{ fontSize: 9.5, color: 'var(--text-muted)', flexShrink: 0 }}>{exactUnit}</span>}
      </div>
    )
  }

  return (
    <button
      type="button"
      title={title}
      onMouseDown={onDown}
      onMouseUp={cancel}
      onMouseLeave={cancel}
      onMouseEnter={start}
      onTouchStart={onDown}
      onTouchEnd={cancel}
      onContextMenu={e => { e.preventDefault(); setVal(exactCurrent != null && exactCurrent > 0 ? String(exactCurrent) : ''); setEditing(true) }}
      onClick={click}
      style={styleOf(state)}
    >
      {icon[state]}
    </button>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function nextTapHint(state: TapState, target: number, unit?: string): string {
  const u = unit ? ` ${unit}` : ''
  switch (state) {
    case 'empty': return `تپ = کامل (${toPersianNum(target)}${u})`
    case 'complete': return `کامل ثبت شد — تپ = پاک‌کردن`
    case 'incomplete': return `ناقص ثبت شد — تپ = اضطراری · long-press = مقدار دقیق`
    case 'emergency': return `اضطراری ثبت شد — تپ = پاک‌کردن`
  }
}
