// ═══════════════════════════════════════════════════════════════════════════════
// WheelDatePicker — انتخاب تاریخ با چرخ‌دنده (سال / ماه / روز)
//
// جایگزین روانِ «کلیک‌کلیک روی فلش ماه»: سه ستون اسکرولی مثل iOS که با یک حرکت
// انگشت/چرخ ماوس، سال و ماه و روز مستقیم انتخاب می‌شوند. در هر دو تقویم شمسی و
// میلادی کار می‌کند (mode). مقدار خروجی همیشه ISO میلادی است (مبنای ذخیره‌سازی).
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useState } from 'react'
import WheelColumn, { type WheelItem } from './WheelColumn'
import { toJalaali, toGregorian, jalaaliMonthLength } from 'jalaali-js'
import { JALALI_MONTH_NAMES, GREGORIAN_MONTH_NAMES, gregorianMonthDays } from '../lib/shamsi'
import { toPersianNum } from '../lib/shamsi'

function isoToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const SHAMSI_YEAR_MIN = 1300
const SHAMSI_YEAR_MAX = 1500
const GREG_YEAR_MIN = 1900
const GREG_YEAR_MAX = 2100

export default function WheelDatePicker({ value, onChange, mode, disableFuture = false }: {
  value: string          // ISO میلادی یا ''
  onChange: (iso: string) => void
  mode: 'shamsi' | 'gregorian'
  disableFuture?: boolean
}) {
  // (y, m, d) در «سیستم تقویم فعال» نگه داشته می‌شود — نه ISO
  const init = (): { y: number; m: number; d: number } => {
    const [gy, gm, gd] = (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : isoToday()).split('-').map(Number)
    if (mode === 'gregorian') return { y: gy, m: gm, d: gd }
    const j = toJalaali(gy, gm, gd)
    return { y: j.jy, m: j.jm, d: j.jd }
  }
  const [sel, setSel] = useState(init)

  // تغییر مقدار از بیرون (یا سوییچ تقویم) → همگام‌سازی چرخ‌ها
  useEffect(() => {
    setSel(init())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, mode])

  const years = useMemo((): WheelItem[] => {
    const [a, b] = mode === 'gregorian' ? [GREG_YEAR_MIN, GREG_YEAR_MAX] : [SHAMSI_YEAR_MIN, SHAMSI_YEAR_MAX]
    return Array.from({ length: b - a + 1 }, (_, i) => ({ value: a + i, label: String(a + i) }))
  }, [mode])

  const months = useMemo((): WheelItem[] => {
    const names = mode === 'gregorian' ? GREGORIAN_MONTH_NAMES : JALALI_MONTH_NAMES
    return names.map((n, i) => ({ value: i + 1, label: n }))
  }, [mode])

  const totalDays = mode === 'gregorian' ? gregorianMonthDays(sel.y, sel.m) : jalaaliMonthLength(sel.y, sel.m)

  const days = useMemo((): WheelItem[] =>
    Array.from({ length: totalDays }, (_, i) => ({ value: i + 1, label: String(i + 1) })),
  [totalDays])

  // روزِ نامعتبر (مثلاً ۳۱ در ماه ۳۰روزه) → به آخرین روزِ ماه جمع شود
  const dEff = Math.min(sel.d, totalDays)

  const apply = (next: { y: number; m: number; d: number }) => {
    setSel(next)
    let iso: string
    if (mode === 'gregorian') {
      iso = `${next.y}-${String(next.m).padStart(2, '0')}-${String(next.d).padStart(2, '0')}`
    } else {
      const g = toGregorian(next.y, next.m, next.d)
      iso = `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`
    }
    if (disableFuture && iso > isoToday()) iso = isoToday()
    onChange(iso)
  }

  return (
    <div dir="rtl">
      <div style={{ display: 'flex', justifyContent: 'center', gap: 2 }}>
        {/* سال */}
        <WheelColumn
          items={years}
          value={sel.y}
          onChange={v => apply({ ...sel, y: v })}
          width={72}
        />
        {/* ماه */}
        <WheelColumn
          items={months}
          value={sel.m}
          onChange={v => apply({ ...sel, m: v })}
          width={96}
        />
        {/* روز */}
        <WheelColumn
          items={days}
          value={dEff}
          onChange={v => apply({ ...sel, d: v })}
          width={60}
        />
      </div>

      {/* راهنمای کوتاه + پرش به امروز */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2, marginTop: 2 }}>
        <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
          اسکرول یا کلیک — {toPersianNum(dEff)} {months[sel.m - 1]?.label} {toPersianNum(sel.y)}
        </span>
        <button
          type="button"
          onClick={() => onChange(isoToday())}
          style={{
            padding: '3px 10px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
            fontSize: 10, fontWeight: 700, border: '1px solid var(--border)',
            background: 'var(--bg-hover)', color: 'var(--text-secondary)',
          }}
        >امروز</button>
      </div>
    </div>
  )
}
