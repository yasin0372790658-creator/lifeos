// ═══════════════════════════════════════════════════════════════════════════════
// useFixedPopover — جای‌گذاری پاپ‌اور به‌صورت fixed (portal به document.body)
//
// چرا؟ پاپ‌اورهای absolute داخل دیالوگ‌های اسکرول‌دار، زیر لبه‌ی صفحه می‌روند و
// کاربر باید اسکرول کند. اینجا پاپ‌اور با مختصات ثابتِ viewport رندر می‌شود و
// همیشه کامل داخل صفحه می‌ماند: اول زیر فیلد، اگر جا نشد بالای فیلد، وگرنه
// چسبیده به لبه. روی scroll/resize هم دوباره جای‌گذاری می‌شود تا با فیلد بماند.
// ═══════════════════════════════════════════════════════════════════════════════

import { useLayoutEffect, useRef, useState } from 'react'

export interface FixedPopoverDesired {
  width: number
  height: number
  /** فاصله‌ی فیلد تا پاپ‌اور (پیش‌فرض ۶) */
  gap?: number
}

/** بهترین جای fixed برای پاپ‌اور کنار anchor — همیشه کامل داخل viewport */
export function computeFixedPopoverStyle(
  anchor: HTMLElement | null,
  desired: FixedPopoverDesired,
): React.CSSProperties {
  const gap = desired.gap ?? 6
  const m = 8 // حاشیه از لبه‌های صفحه
  const W = window.innerWidth
  const H = window.innerHeight
  const width = Math.min(desired.width, W - m * 2)
  const height = Math.min(desired.height, H - m * 2)

  const rect = anchor?.getBoundingClientRect() ?? null
  if (!anchor || !rect) {
    return { position: 'fixed', left: (W - width) / 2, top: (H - height) / 2, width }
  }

  // عمودی: اول زیر فیلد؛ اگر پایین جا نشد و بالا جا داشت → بالا؛ وگرنه clamp
  let top = rect.bottom + gap
  if (top + height > H - m && rect.top - gap - height >= m) {
    top = rect.top - gap - height
  } else {
    top = Math.min(Math.max(top, m), Math.max(m, H - m - height))
  }

  // افقی: هم‌ترازی با لبه‌ی «شروع» فیلد (در RTL: راست) — اگر سرریز شد، برعکس
  const rtl = getComputedStyle(anchor).direction === 'rtl'
  let left = rtl ? rect.right - width : rect.left
  if (left < m) left = rtl ? rect.left : rect.right - width
  left = Math.min(Math.max(left, m), Math.max(m, W - m - width))

  return { position: 'fixed', left, top, width }
}

/**
 * حالت باز پاپ‌اور: استایل fixed + ref برای تشخیص کلیک داخل پاپ‌اور.
 * متن content باید حول همین height طراحی شود؛ اگر viewport کوچک‌تر بود،
 * استایل clamp می‌شود و خود content باید overflowY داشته باشد.
 */
export function useFixedPopover(
  open: boolean,
  anchorRef: React.RefObject<HTMLElement | null>,
  desired: FixedPopoverDesired,
) {
  const [style, setStyle] = useState<React.CSSProperties | null>(null)
  const popRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open) {
      setStyle(null)
      return
    }
    const update = () => setStyle(computeFixedPopoverStyle(anchorRef.current, desired))
    update()
    // اسکرولِ دیالوگِ پدر (capture) و تغییر اندازه → پاپ‌اور چسبیده به فیلد بماند
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, desired.width, desired.height])

  return { popRef, style }
}
