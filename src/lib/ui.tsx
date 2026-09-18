import type { CSSProperties, ReactNode } from 'react'

// ─── Page header with the signature synapse underline ─────────────────────────

export function PageHeader({
  title,
  subtitle,
  lineWidth = 120,
  actions,
  marginBottom = 18,
}: {
  title: string
  subtitle?: ReactNode
  lineWidth?: number
  actions?: ReactNode
  marginBottom?: number
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
      <div>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.03em' }}>
          {title}
        </h1>
        {subtitle && <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>{subtitle}</p>}
        <div className="synapse-line" style={{ height: 2.5, width: lineWidth, borderRadius: 99, marginTop: 10, marginBottom }} />
      </div>
      {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{actions}</div>}
    </div>
  )
}

// ─── Card ──────────────────────────────────────────────────────────────────────

export function Card({
  children,
  style,
  today,
  onClick,
}: {
  children: ReactNode
  style?: CSSProperties
  today?: boolean
  onClick?: () => void
}) {
  return (
    <div
      onClick={onClick}
      className={today ? 'today-card' : ''}
      style={{
        background: 'var(--bg-elevated)',
        borderRadius: 18,
        padding: '18px 22px',
        boxShadow: 'var(--shadow)',
        border: today ? undefined : '1px solid var(--border)',
        cursor: onClick ? 'pointer' : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

// ─── Section label with optional action ───────────────────────────────────────

export function SectionLabel({
  children,
  action,
  onAction,
}: {
  children: ReactNode
  action?: string
  onAction?: () => void
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 13 }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{children}</span>
      {action && (
        <button
          onClick={onAction}
          style={{ fontSize: 11, color: '#6E9FFF', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}
        >
          {action}
        </button>
      )}
    </div>
  )
}

// ─── Toggle switch ─────────────────────────────────────────────────────────────

export function Toggle({
  on,
  onChange,
  size = 'md',
}: {
  on: boolean
  onChange: (v: boolean) => void
  size?: 'sm' | 'md'
}) {
  const w = size === 'sm' ? 34 : 40
  const h = size === 'sm' ? 19 : 22
  const knob = size === 'sm' ? 13 : 16
  return (
    <button
      onClick={e => { e.stopPropagation(); onChange(!on) }}
      aria-pressed={on}
      style={{
        width: w, height: h, borderRadius: 99, border: 'none', cursor: 'pointer',
        background: on ? 'var(--accent)' : 'var(--border)',
        position: 'relative', transition: 'background 0.2s', flexShrink: 0,
      }}
    >
      <div style={{
        position: 'absolute', top: (h - knob) / 2, left: on ? w - knob - 3 : 3,
        width: knob, height: knob, borderRadius: '50%', background: 'white',
        transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
      }} />
    </button>
  )
}

// ─── Chip ──────────────────────────────────────────────────────────────────────

export function Chip({
  active,
  onClick,
  children,
  color = '#4B3F72',
}: {
  active?: boolean
  onClick?: () => void
  children: ReactNode
  color?: string
}) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '5px 13px', borderRadius: 99, border: '1.5px solid',
        borderColor: active ? color : 'var(--border)',
        background: active ? color : 'transparent',
        color: active ? '#fff' : 'var(--text-secondary)',
        fontSize: 12, fontWeight: active ? 600 : 400, cursor: onClick ? 'pointer' : 'default',
        transition: 'all 0.15s', fontFamily: 'inherit',
      }}
    >
      {children}
    </button>
  )
}

// ─── Empty state ───────────────────────────────────────────────────────────────

export function EmptyState({ icon, title, desc }: { icon: string; title: string; desc?: string }) {
  return (
    <div style={{
      textAlign: 'center', padding: '36px 20px',
      background: 'var(--bg-elevated)', borderRadius: 18, border: '1px solid var(--border)',
    }}>
      <div style={{ fontSize: 38, marginBottom: 10 }}>{icon}</div>
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 5 }}>{title}</div>
      {desc && <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 }}>{desc}</div>}
    </div>
  )
}

// ─── Primary + secondary buttons ───────────────────────────────────────────────

export function PrimaryButton({
  children, onClick, style, disabled = false,
}: { children: ReactNode; onClick?: () => void; style?: CSSProperties; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        background: disabled ? 'var(--bg-hover)' : '#F2A65A', color: disabled ? 'var(--text-muted)' : '#241B3A', border: 'none',
        borderRadius: 12, padding: '10px 20px', fontSize: 14, fontWeight: 700,
        cursor: disabled ? 'not-allowed' : 'pointer', boxShadow: disabled ? 'none' : '0 2px 10px rgba(242,166,90,0.4)',
        transition: 'transform 0.1s, box-shadow 0.1s', fontFamily: 'inherit',
        ...style,
      }}
      onMouseEnter={e => {
        (e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)'
        ;(e.currentTarget as HTMLElement).style.boxShadow = '0 4px 16px rgba(242,166,90,0.5)'
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.transform = 'translateY(0)'
        ;(e.currentTarget as HTMLElement).style.boxShadow = '0 2px 10px rgba(242,166,90,0.4)'
      }}
    >
      {children}
    </button>
  )
}

export function GhostButton({
  children, onClick, style, disabled = false,
}: { children: ReactNode; onClick?: () => void; style?: CSSProperties; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        background: 'transparent', color: disabled ? 'var(--text-muted)' : 'var(--text-secondary)',
        border: '1px solid var(--border)', borderRadius: 10,
        padding: '8px 14px', fontSize: 12.5, cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
        opacity: disabled ? 0.6 : 1, transition: 'border-color 0.15s',
        ...style,
      }}
      onMouseEnter={e => ((e.currentTarget as HTMLElement).style.borderColor = 'var(--border-strong)')}
      onMouseLeave={e => ((e.currentTarget as HTMLElement).style.borderColor = 'var(--border)')}
    >
      {children}
    </button>
  )
}

// ─── Stat card ─────────────────────────────────────────────────────────────────

export function StatCard({
  icon, label, value, unit, accent = 'var(--accent-ink)',
}: { icon: string; label: string; value: string; unit?: string; accent?: string }) {
  return (
    <div style={{
      background: 'var(--bg-elevated)', borderRadius: 16,
      padding: '16px 18px', boxShadow: 'var(--shadow-sm)', border: '1px solid var(--border)',
      display: 'flex', alignItems: 'center', gap: 13,
    }}>
      <div style={{
        width: 42, height: 42, borderRadius: 12, flexShrink: 0,
        background: `${accent}18`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19,
      }}>
        {icon}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 3 }}>{label}</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span className="tabular" style={{ fontSize: 20, fontWeight: 800, color: accent, letterSpacing: '-0.02em' }}>
            {value}
          </span>
          {unit && <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{unit}</span>}
        </div>
      </div>
    </div>
  )
}

// ─── Progress bar ──────────────────────────────────────────────────────────────

export function ProgressBar({
  pct, color = 'var(--accent)', height = 5,
}: { pct: number; color?: string; height?: number }) {
  return (
    <div style={{ height, background: 'var(--border)', borderRadius: 99, overflow: 'hidden' }}>
      <div style={{
        height: '100%', borderRadius: 99, width: `${Math.min(100, Math.max(0, pct))}%`,
        background: `linear-gradient(to left, ${color}, ${color}80)`,
        transition: 'width 0.5s ease',
      }} />
    </div>
  )
}

// ─── Rating stars (interactive) ────────────────────────────────────────────────

export function Stars({ value, onChange, size = 16 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  return (
    <div style={{ display: 'flex', gap: 2 }} dir="ltr">
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          onClick={e => { e.stopPropagation(); onChange?.(n) }}
          style={{
            background: 'none', border: 'none', cursor: onChange ? 'pointer' : 'default',
            fontSize: size, lineHeight: 1, padding: 0,
            color: n <= value ? '#F2A65A' : 'var(--border-strong)',
            transition: 'color 0.1s, transform 0.1s',
            filter: n <= value ? 'drop-shadow(0 0 3px rgba(242,166,90,0.4))' : 'none',
          }}
        >
          ★
        </button>
      ))}
    </div>
  )
}

// ─── Tag pill ──────────────────────────────────────────────────────────────────

export function Tag({ children, color = '#6E9FFF' }: { children: ReactNode; color?: string }) {
  return (
    <span style={{
      fontSize: 9.5, padding: '2px 8px', borderRadius: 99,
      background: `${color}18`, color, fontWeight: 700, whiteSpace: 'nowrap',
    }}>
      {children}
    </span>
  )
}
