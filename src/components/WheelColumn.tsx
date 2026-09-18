// ═══════════════════════════════════════════════════════════════════════════════
// WheelColumn — ستون چرخشی (چرخ‌دنده) برای انتخاب سال/ماه/روز
//
// اسکرول snap دار native — بدون کتابخانه‌ی خارجی. مکانیک مثل iOS:
// `scroll-snap-type: y mandatory` روی container و `scroll-snap-align` روی
// آیتم‌ها. وقتی اسکرول تمام شد، نزدیک‌ترین آیتم به مرکز «مقدار» می‌شود.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useLayoutEffect, useRef } from 'react'
import { toPersianNum } from '../lib/shamsi'

export const ROW_HEIGHT = 34
const VISIBLE_ROWS = 5
const HALF = Math.floor(VISIBLE_ROWS / 2)
/** پدینگ مرکزی — تا آیتم اول به وسطِ پنجره‌ی ۵ردیفه بیاید */
const PAD = ROW_HEIGHT * HALF

export interface WheelItem {
  value: number
  label: string
}

export default function WheelColumn({ items, value, onChange, width = 76 }: {
  items: WheelItem[]
  value: number
  onChange: (v: number) => void
  width?: number | string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const settleTimer = useRef<number | null>(null)
  // آخرین مقداری که خودم گزارش کردم — تا حلقه‌ی «value → scroll» بی‌سبب لوپ نزند
  const lastEmitted = useRef<number | null>(null)
  // درگ با موس — مثل لمس: موس می‌کشد، محتوا اسکرول می‌شود
  const drag = useRef<{ startY: number; startScroll: number; moved: boolean } | null>(null)
  // بعد از درگ، click آیتم را موقتاً خاموش کن
  const suppressClickUntil = useRef(0)

  // مقدار جدید از بیرون → اسکرول به همان آیتم
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const idx = items.findIndex(i => i.value === value)
    if (idx < 0) return
    const target = idx * ROW_HEIGHT
    const diff = Math.abs(el.scrollTop - target)
    if (diff > 1) {
      lastEmitted.current = null
      el.scrollTo({ top: target, behavior: diff > ROW_HEIGHT * 4 ? 'smooth' : 'auto' })
    }
  }, [value, items])

  // بعد از mount، بدون انیمیشن روی مقدار فعلی بنشین
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const idx = items.findIndex(i => i.value === value)
    if (idx >= 0) el.scrollTop = idx * ROW_HEIGHT
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onScroll = () => {
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current)
    settleTimer.current = window.setTimeout(() => {
      const el = ref.current
      if (!el) return
      const idx = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ROW_HEIGHT)))
      const v = items[idx]?.value
      if (v === undefined) return
      // snap دقیق روی آیتم نزدیک‌تر
      if (Math.abs(el.scrollTop - idx * ROW_HEIGHT) > 0) {
        el.scrollTo({ top: idx * ROW_HEIGHT, behavior: 'smooth' })
      }
      if (v !== lastEmitted.current) {
        lastEmitted.current = v
        onChange(v)
      }
    }, 140)
  }

  // درگ شروع شد — فقط با موس (لمس خودش اسکرول native دارد)
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.pointerType !== 'mouse') return
    const el = ref.current
    if (!el) return
    drag.current = { startY: e.clientY, startScroll: el.scrollTop, moved: false }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    const el = ref.current
    if (!d || !el) return
    const dy = e.clientY - d.startY
    if (!d.moved && Math.abs(dy) < 4) return
    if (!d.moved) {
      d.moved = true
      el.setPointerCapture?.(e.pointerId)
    }
    el.scrollTop = d.startScroll - dy // موس بالا → محتوا پایین (حس چرخ‌دنده)
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    const el = ref.current
    if (!d?.moved || !el) return
    // اگر snap خود مرورگر بعد از رها کردن کاری نکرد، خودمان نزدیک‌ترین آیتم را قفل کنیم
    window.setTimeout(() => {
      const el2 = ref.current
      if (!el2) return
      const idx = Math.max(0, Math.min(items.length - 1, Math.round(el2.scrollTop / ROW_HEIGHT)))
      if (Math.abs(el2.scrollTop - idx * ROW_HEIGHT) > 0) {
        el2.scrollTo({ top: idx * ROW_HEIGHT, behavior: 'smooth' })
      }
    }, 60)
    // جلوگیری از click بعد از درگ — تا آیتم زیر موس انتخاب تصادفی نشود
    suppressClickUntil.current = Date.now() + 250
  }

  return (
    <div
      ref={ref}
      onScroll={onScroll}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        width, height: ROW_HEIGHT * VISIBLE_ROWS, overflowY: 'auto',
        overscrollBehavior: 'contain', scrollSnapType: 'y mandatory',
        scrollPaddingTop: PAD, scrollPaddingBottom: PAD,
        scrollbarWidth: 'none', msOverflowStyle: 'none',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)',
        maskImage: 'linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)',
        // فقط پدینگ عمودی — پدینگ افقی min-content ستون را منفجر می‌کند
        paddingTop: PAD, paddingBottom: PAD,
        cursor: 'grab', userSelect: 'none',
      }}
      dir="rtl"
    >
      {items.map(it => {
        const sel = it.value === value
        return (
          <div
            key={it.value}
            onClick={() => {
              if (Date.now() < suppressClickUntil.current) return // انتهای درگ، نه کلیک
              const idx = items.findIndex(i => i.value === it.value)
              if (ref.current) {
                ref.current.scrollTo({ top: idx * ROW_HEIGHT, behavior: 'smooth' })
              }
              if (it.value !== value) onChange(it.value)
            }}
            style={{
              height: ROW_HEIGHT, display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: sel ? 14.5 : 12.5, fontWeight: sel ? 800 : 500,
              color: sel ? 'var(--text-primary)' : 'var(--text-muted)',
              cursor: 'pointer', scrollSnapAlign: 'start', scrollSnapStop: 'always',
              transition: 'color 0.15s, font-size 0.15s',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {toPersianNum(it.label)}
          </div>
        )
      })}
    </div>
  )
}
