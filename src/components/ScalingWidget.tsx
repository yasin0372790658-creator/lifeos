// ═══════════════════════════════════════════════════════════════════════════════
// ScalingWidget — makes widget content scale with the widget's grid size.
// When the user enlarges a widget in edit mode, fonts/numbers grow with it.
// Uses CSS `zoom` (re-flows layout, unlike transform:scale which only
// stretches pixels) + ResizeObserver to track the widget's actual box.
//
// نکته‌ی مهم: جبران اندازه با «درصد» (100/zoom%) در Chromium دقیق نیست، چون
// درصد در فضای زوم‌شده حل می‌شود و محتوا از جعبه بیرون می‌زند یا خالی می‌ماند.
// برای همین اندازه‌ی لایه‌ی داخلی با «پیکسل مطلق» (w/zoom × h/zoom) حساب می‌شود.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState, type ReactNode } from 'react'

// کف مقیاس: زیر این مقدار محتوا غیرقابل‌خواندن می‌شود. چون حالا minW/minH
// هر ویجت واقع‌بینانه است، عملاً به این کف نمی‌رسیم — فقط محافظ است.
const MIN_ZOOM = 0.5
// سقف پیش‌فرض مقیاس — هر ویجت می‌تواند سقف خودش را با maxZoom پایین‌تر بیاورد
// (مثلاً جمله‌ی انگیزشی و تسک/عادت که نوشته‌هایشان نباید بزرگ شوند)
const MAX_ZOOM = 1.6
const STEP = 0.02 // ignore sub-2% changes to avoid re-render churn

interface BoxState {
  w: number
  h: number
  zoom: number
}

export default function ScalingWidget({ baseW, baseH, dir, maxZoom = MAX_ZOOM, fluid = false, fitBy = 'both', children }: {
  baseW: number
  baseH: number
  /** جهت محتوای ویجت — فارسی: rtl (راست‌چین)، انگلیسی: ltr */
  dir?: 'rtl' | 'ltr'
  /** سقف بزرگ‌نمایی محتوا — نوشته بعد از این حد دیگر بزرگ نمی‌شود */
  maxZoom?: number
  /**
   * حالت سیال (fluid) — محتوا هیچ‌وقت زوم نمی‌شود (zoom همیشه ۱) و ۱۰۰٪ جعبه
   * را پر می‌کند؛ خودِ محتوا باید ارتجاعی باشد (flex). مثل چارت «هفته‌ی گذشته»:
   * در هر ارتفاعی محتوا همان‌جا می‌ماند و چیزی حین resize بیرون نمی‌زند.
   */
  fluid?: boolean
  /**
   * مبناي مقیاس:
   *  • 'both'   — میانگین هندسی عرض×ارتفاع (پیش‌فرض؛ مثل بقیه‌ی ویجت‌ها)
   *  • 'height' — فقط ارتفاع ملاک است؛ عرض جعبه هرچه باشد محتوا هماندازه می‌ماند
   *    (مثل ویجت ساعت: کشیدن چپ/راست فقط «بارها» را کش‌تر می‌کند، ساعت و تاریخ
   *    بزرگ نمی‌شوند و هرگز از کادر بیرون نمی‌زنند. با کشیدن بالا/پایین همه‌چیز
   *    با متناسب ارتفاع بزرگ/کوچک می‌شود.)
   */
  fitBy?: 'both' | 'height'
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<BoxState>({ w: 0, h: 0, zoom: 1 })

  useEffect(() => {
    const el = ref.current
    if (!el || !baseW || !baseH) return

    const measure = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      // 'height': فقط نسبت ارتفاع ملاک مقیاس است — عرض جعبه روی اندازه‌ی فونت‌ها
      // اثر ندارد؛ محتوای هماندازه داخل هر عرضی وسط‌چین می‌ماند.
      const z = fitBy === 'height' ? h / baseH : Math.sqrt((w / baseW) * (h / baseH))
      const clamped = Math.min(maxZoom, Math.max(MIN_ZOOM, z))
      setBox(prev =>
        Math.abs(prev.zoom - clamped) > STEP || prev.w !== w || prev.h !== h
          ? { w, h, zoom: clamped }
          : prev,
      )
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [baseW, baseH, maxZoom, fitBy])

  const { w, h, zoom } = box

  return (
    <div
      ref={ref}
      style={{
        width: '100%', height: '100%', minWidth: 0, minHeight: 0, overflow: 'hidden',
        // وقتی zoom به سقف می‌خورد و محتوا کل جعبه را پر نمی‌کند،
        // محتوا در مرکز می‌ماند (نه چسبیده به گوشه با فضای خالی یک‌طرفه)
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      {/*
        پیکسل مطلق: عرض/ارتفاع داخلی = اندازه‌ی جعبه تقسیم بر zoom، تا بعد از
        مقیاس‌شدن دقیقاً ۱۰۰٪ جعبه پر شود — بدون فضای خالی و بدون سرریز.
        dir: کل محتوای ویجت راست‌چین/چپ‌چین می‌شود (تقویم از راست شروع می‌شود،
        عنوان‌ها و متن‌ها سمت راست می‌نشینند).
      */}
      <div
        className="rgl-widget-content"
        dir={dir}
        style={
          fluid
            ? { width: '100%', height: '100%', direction: dir }
            : w && h
              ? { zoom, width: w / zoom, height: h / zoom, direction: dir }
              : dir ? { direction: dir } : undefined
        }
      >
        {children}
      </div>
    </div>
  )
}
