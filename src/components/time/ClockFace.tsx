// ═══════════════════════════════════════════════════════════════════════════════
// ClockFace — ساعت تعاملی SVG (کلیک + درگ)
//
// • انتخاب ساعت: حلقه‌ی بیرونی 12..11؛ در حالت ۲۴ساعته حلقه‌ی داخلی 13..23
//   (همان زبان آشنای Material با هویت بصری خود اپ).
// • انتخاب دقیقه: حلقه‌ی ۰۰..۵۵ با گام ۵ + drag پیوسته برای دقیقه‌ی دقیق.
// • درگ: pointer events + setPointerCapture — روان و بدون پرش.
// ═══════════════════════════════════════════════════════════════════════════════

import { useCallback, useRef } from 'react'
import { to12Hour } from '../../lib/time/time-core'

const VIEW = 220
const C = VIEW / 2
const R_OUTER = 92
const R_INNER = 66
const R_DOT = 6

export interface ClockFaceProps {
  mode: 'hours' | 'minutes'
  /** 24h mode: ساعت 13..23 روی حلقه‌ی داخلی */
  hour24: boolean
  hour: number          // 0..23 (نرمال)
  minute: number        // 0..59
  onHour: (h: number) => void        // h: 0..23 نرمال
  onMinute: (m: number) => void      // m: 0..59
  /** پایان درگ ساعت → بعدش مود دقیقه می‌رود */
  onHourDragEnd?: () => void
  /** پایان درگ دقیقه → معمولاً تأیید تدریجی */
  onMinuteDragEnd?: () => void
  /** نمایش ارقام فارسی */
  persian?: boolean
  accent?: string
}

const pad2 = (n: number) => String(n).padStart(2, '0')

function faOrEn(n: number, persian: boolean, pad = false): string {
  const s = pad ? pad2(n) : String(n)
  if (!persian) return s
  return s.replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d])
}

export default function ClockFace({
  mode, hour24, hour, minute, onHour, onMinute,
  onHourDragEnd, onMinuteDragEnd, persian = false, accent = 'var(--accent)',
}: ClockFaceProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const draggingRef = useRef(false)

  // مقدار فعلی روی کدام شعاع نشسته است (برای دستگیره)
  const selAngle = mode === 'hours'
    ? (hour % 12) * 30          // 12 در بالا → زاویه از 12 ساعت
    : minute * 6                // دقیقه: هر دقیقه ۶ درجه
  const selInner = mode === 'hours' && hour24 && hour >= 13 && hour <= 23
  const selR = mode === 'hours' ? (selInner ? R_INNER : R_OUTER) : R_OUTER
  const selX = C + selR * Math.sin((selAngle * Math.PI) / 180)
  const selY = C - selR * Math.cos((selAngle * Math.PI) / 180)

  /** از نقطه‌ی ماوس → مقدار (ساعت یا دقیقه) */
  const valueFromPoint = useCallback((clientX: number, clientY: number): { v: number; inner: boolean } | null => {
    const svg = svgRef.current
    if (!svg) return null
    const rect = svg.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    const dx = x - (C * rect.width) / VIEW
    const dy = y - (C * rect.height) / VIEW
    const dist = Math.sqrt(dx * dx + dy * dy)
    if (dist < 18) return null // مرکز — نادیده
    const norm = (dist / rect.width) * VIEW
    const inner = mode === 'hours' && hour24 && norm < (R_OUTER + R_INNER) / 2
    // زاویه از بالا (12)، ساعت‌گرد
    const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
    const deg = (angle + 360) % 360
    if (mode === 'minutes') {
      const v = Math.round(deg / 6) % 60
      return { v, inner: false }
    }
    const outerHour = Math.round(deg / 30) % 12 // 0..11 (0 = 12)
    if (inner) {
      // حلقه‌ی داخلی در حالت ۲۴ساعته همیشه 13..23 را نشان می‌دهد —
      // مستقل از اینکه الان AM هستیم یا PM (رفع باگ حلقه‌ی داخلی)
      return { v: 12 + (outerHour === 0 ? 12 : outerHour) % 12, inner }
    }
    return { v: outerHour === 0 ? 12 : outerHour, inner }
    // 12-hour outer ring → ساعت 12=0، 1..11 → همان؛ تبدیل نرمال:
    function from12(h: number): number {
      const base = h % 12
      return hour >= 12 ? (base === 0 ? 12 : base + 12) : base
    }
  }, [mode, hour24, hour])

  const handlePointer = useCallback((e: React.PointerEvent, isEnd: boolean) => {
    const hit = valueFromPoint(e.clientX, e.clientY)
    if (!hit) {
      if (isEnd) finish()
      return
    }
    if (mode === 'minutes') {
      onMinute(hit.v)
      if (isEnd) onMinuteDragEnd?.()
    } else {
      onHour(hit.v)
      if (isEnd) onHourDragEnd?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueFromPoint, mode, onHour, onMinute, onHourDragEnd, onMinuteDragEnd])

  const finish = () => {
    draggingRef.current = false
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    draggingRef.current = true
    svgRef.current?.setPointerCapture(e.pointerId)
    handlePointer(e, false)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current) return
    handlePointer(e, false)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (!draggingRef.current) return
    handlePointer(e, true)
    draggingRef.current = false
    svgRef.current?.releasePointerCapture?.(e.pointerId)
  }

  // ── لیبل‌ها ──
  const hourLabels = Array.from({ length: 12 }, (_, i) => i === 0 ? 12 : i) // 12,1..11
  const minuteLabels = Array.from({ length: 12 }, (_, i) => i * 5)          // 0,5..55

  const posOf = (angleDeg: number, r: number) => ({
    x: C + r * Math.sin((angleDeg * Math.PI) / 180),
    y: C - r * Math.cos((angleDeg * Math.PI) / 180),
  })

  const isSel = (v: number, inner: boolean) => {
    if (mode === 'minutes') return minute === v
    if (hour24) {
      if (inner) return hour === v
      // حلقه‌ی بیرونی در 24h: 12 + 1..11
      const norm = v === 12 ? 0 : v
      return hour === norm || hour === norm + 12
    }
    return to12Hour(hour) === v
  }

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      width={VIEW} height={VIEW}
      className="tp-clock"
      style={{ touchAction: 'none', cursor: 'pointer', userSelect: 'none', display: 'block', margin: '0 auto', direction: 'ltr' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      role="slider"
      aria-label={mode === 'hours' ? 'انتخاب ساعت' : 'انتخاب دقیقه'}
      aria-valuemin={0}
      aria-valuemax={mode === 'hours' ? 23 : 59}
      aria-valuenow={mode === 'hours' ? hour : minute}
      aria-valuetext={mode === 'hours'
        ? faOrEn(hour, persian, true)
        : faOrEn(minute, persian, true)}
      tabIndex={-1}
    >
      {/* صفحه‌ی ساعت */}
      <circle cx={C} cy={C} r={R_OUTER + 16} fill="var(--bg-hover)" opacity={0.55} />

      {/* حلقه‌ی داخلی 24h */}
      {mode === 'hours' && hour24 && (
        <circle cx={C} cy={C} r={R_INNER} fill="var(--bg-elevated)" opacity={0.7} />
      )}

      {/* لیبل‌های ساعت */}
      {mode === 'hours' && hourLabels.map(h => {
        const inner = hour24 && h >= 1 && h <= 11
        const p = posOf(h * 30, inner ? R_INNER : R_OUTER)
        // در 24h حلقه‌ی بیرونی: 12,1..11 → مقادیر نرمال 0,1..11 و 12..23
        const isOuterSel = isSel(inner ? h + 12 : (h === 12 ? 0 : h), inner)
        return (
          <g key={`h${h}`}>
            <circle
              cx={p.x} cy={p.y} r={13.5}
              fill={isOuterSel ? accent : 'transparent'}
              opacity={isOuterSel ? 1 : 0}
              className="tp-sel-ring"
            />
            <text
              x={p.x} y={p.y}
              textAnchor="middle" dominantBaseline="central"
              fontSize={14.5}
              fontWeight={isOuterSel ? 700 : 500}
              fill={isOuterSel ? '#fff' : 'var(--text-primary)'}
              style={{ pointerEvents: 'none', transition: 'fill 0.15s' }}
            >
              {faOrEn(h, persian)}
            </text>
          </g>
        )
      })}

      {/* لیبل‌های دقیقه */}
      {mode === 'minutes' && minuteLabels.map(m => {
        const p = posOf(m * 6, R_OUTER)
        const sel = minute === m
        return (
          <g key={`m${m}`}>
            <circle
              cx={p.x} cy={p.y} r={13.5}
              fill={sel ? accent : 'transparent'}
              opacity={sel ? 1 : 0}
              className="tp-sel-ring"
            />
            <text
              x={p.x} y={p.y}
              textAnchor="middle" dominantBaseline="central"
              fontSize={13}
              fontWeight={sel ? 700 : 500}
              fill={sel ? '#fff' : 'var(--text-primary)'}
              style={{ pointerEvents: 'none', transition: 'fill 0.15s' }}
            >
              {faOrEn(m, persian, true)}
            </text>
          </g>
        )
      })}

      {/* عقربه‌ی انتخاب + دستگیره */}
      <line
        x1={C} y1={C} x2={selX} y2={selY}
        stroke={accent} strokeWidth={2} className="tp-hand"
        style={{ pointerEvents: 'none' }}
      />
      <circle cx={selX} cy={selY} r={R_DOT} fill={accent} className="tp-dot" style={{ pointerEvents: 'none' }} />
      <circle cx={C} cy={C} r={3} fill={accent} style={{ pointerEvents: 'none' }} />
    </svg>
  )
}
