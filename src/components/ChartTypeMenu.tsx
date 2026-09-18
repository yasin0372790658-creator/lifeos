import { useEffect, useRef, useState } from 'react'

// ─── Reusable chart-type switcher ─────────────────────────────────────────────
// A tiny option button on any small chart. Clicking it opens a small popover
// with the chart types so every chart in the app can switch representation
// without a bulky inline toolbar.

export type MiniChartType = 'line' | 'bar' | 'heatmap' | 'pie' | 'area'

export interface MiniTypeDef {
  id: MiniChartType
  label: string
  icon: string
}

export const MINI_TYPES: MiniTypeDef[] = [
  { id: 'line', label: 'خطی', icon: '📈' },
  { id: 'bar', label: 'میله‌ای', icon: '📊' },
  { id: 'heatmap', label: 'هیت‌مپ', icon: '🔥' },
  { id: 'pie', label: 'دایره‌ای', icon: '🍩' },
]

export function ChartTypeMenu({
  value,
  onChange,
  align = 'left',
  types = MINI_TYPES,
}: {
  value: MiniChartType
  onChange: (t: MiniChartType) => void
  align?: 'left' | 'right'
  types?: MiniTypeDef[]
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const current = types.find(t => t.id === value) ?? types[0]

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        title="تغییر نوع نمودار"
        style={{
          width: 26, height: 26, borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
          background: open ? 'var(--bg-hover)' : 'transparent',
          border: '1px solid var(--border)', color: 'var(--text-muted)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 13, lineHeight: 1, transition: 'all 0.15s',
          flexShrink: 0,
        }}
      >
        {current.icon}
      </button>
      {open && (
        <div className="fade-up" style={{
          position: 'absolute', top: 30,
          right: align === 'right' ? 0 : undefined,
          left: align === 'left' ? 0 : undefined,
          zIndex: 60, minWidth: 148,
          background: 'var(--bg-elevated)', border: '1px solid var(--border)',
          borderRadius: 12, padding: 5, boxShadow: '0 12px 32px rgba(0,0,0,0.28)',
        }}>
          {types.map(t => (
            <button
              key={t.id}
              onClick={e => { e.stopPropagation(); onChange(t.id); setOpen(false) }}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                padding: '7px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                background: value === t.id ? 'var(--bg-hover)' : 'transparent',
                color: value === t.id ? 'var(--accent-ink)' : 'var(--text-secondary)',
                fontSize: 12, fontWeight: value === t.id ? 700 : 400, fontFamily: 'inherit',
                textAlign: 'right',
              }}
            >
              <span style={{ fontSize: 13 }}>{t.icon}</span>
              <span style={{ flex: 1 }}>{t.label}</span>
              {value === t.id && <span style={{ color: 'var(--accent-ink)', fontSize: 11 }}>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
