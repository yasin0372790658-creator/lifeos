// ═══════════════════════════════════════════════════════════════════════════════
// AvatarEditor — برش عکس پروفایل با زوم و جابه‌جایی (pan)
//
// به‌جای مربع‌سازی خودکارِ مرکزی، کاربر خودش تعیین می‌کند چه بخشی از عکس داخل
// دایره‌ی آواتار نمایش داده شود:
//  • درگ (ماوس/لمس) → جابه‌جایی عکس
//  • اسکرول روی عکس یا اسلایدر → زوم
// خروجی: مربع‌ی بریده‌شده به‌صورت data-URL فشرده‌ی WebP — همان فرمت قبلی ذخیره.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react'

const SIZE = 220          // قطر پیش‌نمایش (px)
const OUTPUT = 256        // ابعاد خروجی WebP (همان قبلی — آواتار کوچک و سبک)
const MIN_ZOOM = 1
const MAX_ZOOM = 4

/** clamp ساده */
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/**
 * عکس خام (data-URL) → برش کاربر → data-URL WebP مربعی.
 * scale=1 یعنی عکس دقیقاً عرض دایره را پر می‌کند (cover).
 */
export function cropToWebP(src: string, zoom: number, ox: number, oy: number, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      // scale پایه: cover — کوچک‌ترین عکس که مربع خروجی را پر می‌کند
      const base = Math.max(OUTPUT / img.width, OUTPUT / img.height)
      const s = base * zoom
      const w = img.width * s
      const h = img.height * s
      const canvas = document.createElement('canvas')
      canvas.width = OUTPUT
      canvas.height = OUTPUT
      const ctx = canvas.getContext('2d')!
      // (ox, oy) جابه‌جایی نسبی (کسرِ نیم‌قطر پیش‌نمایش) است → به خروجی مقیاس می‌شود
      ctx.drawImage(img, (OUTPUT - w) / 2 + (ox * OUTPUT) / SIZE, (OUTPUT - h) / 2 + (oy * OUTPUT) / SIZE, w, h)
      resolve(canvas.toDataURL('image/webp', quality))
    }
    img.onerror = reject
    img.src = src
  })
}

export default function AvatarEditor({ src, onDone, onCancel }: {
  src: string                    // data-URL عکس انتخاب‌شده
  onDone: (webp: string) => void
  onCancel: () => void
}) {
  const [zoom, setZoom] = useState(1)
  // جابه‌جایی نسبی به کسرِ نیم‌قطر پیش‌نمایش — مستقل از اندازه‌ی پیکسلی عکس
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ px: number; py: number; ox: number; oy: number } | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)

  // سوییچ عکس → ریست
  useEffect(() => { setZoom(1); setOffset({ x: 0, y: 0 }) }, [src])

  // حد جابه‌جایی: عکس نباید از دایره بیرون برود (مقادیر واقعی cover با ابعاد طبیعی عکس)
  const maxOffset = (): { x: number; y: number } => {
    const img = imgRef.current
    if (!img || !img.naturalWidth) return { x: 0, y: 0 }
    const cover = Math.max(SIZE / img.naturalWidth, SIZE / img.naturalHeight)
    const half = SIZE / 2
    const w = (img.naturalWidth * cover * zoom) / 2
    const h = (img.naturalHeight * cover * zoom) / 2
    return { x: Math.max(0, w - half), y: Math.max(0, h - half) }
  }

  const clampOffset = (o: { x: number; y: number }) => {
    const m = maxOffset()
    return { x: clamp(o.x, -m.x, m.x), y: clamp(o.y, -m.y, m.y) }
  }

  // درگ
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    dragRef.current = { px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    if (!d) return
    setOffset(clampOffset({ x: d.ox + (e.clientX - d.px), y: d.oy + (e.clientY - d.py) }))
  }
  const onPointerUp = () => { dragRef.current = null }

  // زوم با اسکرول — حول مرکز
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    setZoom(z => clamp(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), MIN_ZOOM, MAX_ZOOM))
  }

  const confirm = async () => {
    try { onDone(await cropToWebP(src, zoom, offset.x, offset.y)) } catch { onCancel() }
  }

  return (
    <div dir="rtl" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* قاب پیش‌نمایش */}
      <div
        ref={frameRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        style={{
          position: 'relative', width: SIZE, height: SIZE, margin: '0 auto',
          borderRadius: '50%', overflow: 'hidden',
          border: '2px solid var(--border)', background: 'var(--bg-hover)',
          cursor: 'grab',
          touchAction: 'none', userSelect: 'none',
        }}
      >
        <img
          ref={imgRef}
          src={src}
          alt=""
          draggable={false}
          style={{
            position: 'absolute', top: '50%', left: '50%',
            width: '100%', height: 'auto', minHeight: '100%', objectFit: 'cover',
            transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
            transformOrigin: 'center', pointerEvents: 'none',
          }}
        />
      </div>

      {/* زوم */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>🔍</span>
        <input
          type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={0.01}
          value={zoom}
          onChange={e => setZoom(clamp(Number(e.target.value), MIN_ZOOM, MAX_ZOOM))}
          style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer' }}
          aria-label="زوم"
        />
        <span className="tabular" dir="ltr" style={{ fontSize: 10.5, color: 'var(--text-muted)', width: 34, textAlign: 'left' }}>
          {zoom.toFixed(1)}×
        </span>
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)', textAlign: 'center' }}>
        بکش تا جابه‌جا شود · اسکرول یا اسلایدر برای زوم
      </div>

      {/* دکمه‌ها */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={onCancel}
          style={{
            padding: '8px 16px', borderRadius: 10, border: '1px solid var(--border)',
            background: 'transparent', color: 'var(--text-muted)', fontSize: 12.5,
            cursor: 'pointer', fontFamily: 'inherit',
          }}
        >انصراف</button>
        <button
          type="button"
          onClick={confirm}
          style={{
            padding: '8px 18px', borderRadius: 10, border: 'none',
            background: '#F2A65A', color: '#241B3A', fontSize: 12.5, fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 8px rgba(242,166,90,0.4)', fontFamily: 'inherit',
          }}
        >ثبت عکس</button>
      </div>
    </div>
  )
}
