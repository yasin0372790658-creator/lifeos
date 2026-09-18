import { useEffect, useState } from 'react'
import { useApp, type ModuleKey } from '../lib/store'
import ProfileModal from './ProfileModal'
import type { Page } from '../App'
import { useHabitTimerTick, getHabitTimer, habitTimerRemainingMs, habitTimerElapsedMs } from '../lib/habit-timer'
import { useFocusTimerTick, getFocusTimer, focusTimerRemainingMs, type FocusMode } from '../lib/focus-timer'
import { toPersianNum } from '../lib/shamsi'
import { computeTotalXp, levelProgress } from '../lib/level'
import { getSyncState, subscribeSyncState, type GlobalSyncState } from '../lib/sync'

interface Props {
  activePage: Page
  onNavigate: (page: Page) => void
  inboxCount: number
  onCapture: () => void
  modules: Record<ModuleKey, boolean>
}

const MODE_LABEL_OF: Record<FocusMode, string> = { focus: 'تمرکز', short: 'استراحت کوتاه', long: 'استراحت بلند' }

// ─── Timing tokens (matching the app's animation feel) ─────────────────────────
const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)'

const XP_ICONS = '⭐🌙☀️🔥💎'

// Modules that get their own sidebar tab when enabled — merged into the main nav
const moduleNav: { id: Page; label: string; icon: React.ReactNode; module: ModuleKey }[] = [
  {
    id: 'library',
    label: 'کتابخانه',
    module: 'library',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
      </svg>
    ),
  },

  {
    id: 'timer',
    label: 'تایمر فوکوس',
    module: 'timer',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2.5 2.5" />
        <path d="M9 2h6" />
      </svg>
    ),
  },

  {
    id: 'mood',
    label: 'ژورنال‌نویسی',
    module: 'mood',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 4v10.5a2.5 2.5 0 01-5 0V4a1 1 0 012 0v10a0.5 0.5 0 001 0V4a1 1 0 012 0z" />
        <path d="M17 15a5 5 0 01-10 0" />
        <path d="M12 20v2" />
      </svg>
    ),
  },

]

const nav: { id: Page; label: string; icon: React.ReactNode; module?: ModuleKey }[] = [
  {
    id: 'dashboard',
    label: 'داشبورد',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'tasks',
    label: 'کارها',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
      </svg>
    ),
  },
  {
    id: 'inbox',
    label: 'ورودی',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
        <path d="M5.45 5.11L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.45-6.89A2 2 0 0016.76 4H7.24a2 2 0 00-1.79 1.11z" />
      </svg>
    ),
  },
  {
    id: 'habits',
    label: 'عادت‌ها',
    module: 'habits',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22C6.477 22 2 17.523 2 12S6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z" />
        <path d="M12 6v6l4 2" />
      </svg>
    ),
  },
  {
    id: 'goals',
    label: 'اهداف',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    ),
  },


]

// ─── The collapse/expand toggle icon ───────────────────────────────────────────
// A chevron pair that flips to point left (RTL collapse) or right (RTL expand).
function CollapseIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={{
        transform: collapsed ? 'rotate(0deg)' : 'rotate(180deg)',
        transition: `transform 0.3s ${EASE}`,
      }}
    >
      {/* RTL: collapsed → show chevron-left (نشان می‌دهد با کلیک باز می‌شود) */}
      <path d="M13 6l-6 6 6 6" />
      <path d="M19 6l-6 6 6 6" opacity="0.35" />
    </svg>
  )
}

export default function Sidebar({ activePage, onNavigate, inboxCount, onCapture, modules }: Props) {
  const { profile, settings, updateSettings } = useApp()
  const [profileOpen, setProfileOpen] = useState(false)
  const collapsed = settings.sidebarCollapsed === true

  // Recompute XP live: any work (task done, habit, journal note…) writes to
  // localStorage, so a lightweight tick keeps the level rising in real time.
  const [, force] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => force(x => x + 1), 3000)
    const onStorage = () => force(x => x + 1)
    window.addEventListener('storage', onStorage)
    return () => { window.clearInterval(t); window.removeEventListener('storage', onStorage) }
  }, [])
  const totalXp = computeTotalXp()
  const lvl = levelProgress(totalXp)
  const name = (profile?.name && profile.name.trim()) || 'کاربر'
  const initial = name.trim().charAt(0) || 'ک'

  // Sync state for the status indicator
  const [syncState, setSyncState] = useState<GlobalSyncState>(getSyncState)
  useEffect(() => {
    const unsub = subscribeSyncState(setSyncState)
    return unsub
  }, [])

  // حلقه‌ی کوچک تایمر عادت زمانی — در همه‌ی صفحات
  useHabitTimerTick()
  const habitTimer = getHabitTimer()
  const timerPausedFlag = !!habitTimer && habitTimer.pausedRemainingMs != null
  const remainingMs = habitTimer ? habitTimerRemainingMs() : 0
  const elapsedMs = habitTimer ? habitTimerElapsedMs() : 0
  const timerTotalMs = habitTimer ? remainingMs + elapsedMs : 0
  const timerPct = timerTotalMs > 0 ? remainingMs / timerTotalMs : 0
  const htSec = Math.ceil(remainingMs / 1000)
  const htMm = String(Math.floor(htSec / 60)).padStart(2, '0')
  const htSs = String(htSec % 60).padStart(2, '0')
  const habitTimerActive = !!habitTimer

  // حلقه‌ی کوچک پومودورو (تایمر فوکوس) — موتور سراسری، در همه‌ی صفحات
  const focusVersion = useFocusTimerTick()
  void focusVersion
  const ft = getFocusTimer()
  const ftPaused = !!ft && ft.pausedRemainingMs != null
  const ftRemainingMs = ft ? focusTimerRemainingMs() : 0
  const ftTotalMs = ft ? ft.durationMin * 60_000 : 0
  const ftPct = ftTotalMs > 0 ? ftRemainingMs / ftTotalMs : 0
  const ftSec = Math.ceil(ftRemainingMs / 1000)
  const ftMm = String(Math.floor(ftSec / 60)).padStart(2, '0')
  const ftSs = String(ftSec % 60).padStart(2, '0')
  const FT_COLOR: Record<FocusMode, string> = { focus: 'var(--accent)', short: 'var(--synapse-blue)', long: 'var(--spark-amber)' }

  const visibleCore = nav.filter(n => !n.module || modules[n.module])
  const enabledModules = moduleNav.filter(m => modules[m.module])
  const inboxBadge = inboxCount > 0 ? (inboxCount > 99 ? '99+' : String(inboxCount)) : undefined

  const toggleCollapsed = () => updateSettings({ sidebarCollapsed: !collapsed })

  // Width animates between full (210) and icon rail (64)
  const width = collapsed ? 64 : 210

  return (
    <aside
      style={{
        width,
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        background: 'var(--bg-sidebar)',
        backdropFilter: 'blur(24px)',
        WebkitBackdropFilter: 'blur(24px)',
        borderLeft: '1px solid var(--border)',
        position: 'relative',
        zIndex: 10,
        overflow: 'hidden',
        // انیمیشن جمع‌شدن: عرض + محتوای داخلی هم‌زمان و نرم
        transition: `width 0.3s ${EASE}`,
      }}
    >
      {/* Logo */}
      <div
        style={{
          padding: '24px 20px 18px',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          gap: 10,
          transition: `padding 0.3s ${EASE}`,
          minHeight: 96,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden' }}>
          <div style={{
            width: 36, height: 36, borderRadius: 10,
            background: 'linear-gradient(135deg, #4B3F72 0%, #6E9FFF 100%)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 18, flexShrink: 0,
            boxShadow: '0 2px 8px rgba(75,63,114,0.35)',
          }}>
            🧠
          </div>
          <div style={{
            opacity: collapsed ? 0 : 1,
            transform: collapsed ? 'translateX(12px)' : 'translateX(0)',
            // visibility با تأخیر: متن اول محو می‌شود، بعد از دسترس خارج —
            // و در باز شدن فوراً در دسترس، در حالی که fade-in اجرا می‌شود
            visibility: collapsed ? 'hidden' : 'visible',
            transition: `opacity 0.25s ${EASE}, transform 0.3s ${EASE}, visibility 0s ${collapsed ? '0.25s' : '0s'}`,
            whiteSpace: 'nowrap',
          }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--accent-ink)', letterSpacing: '-0.03em' }}>
              لایف‌اوس
            </div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>لایف‌اوس</div>
          </div>
        </div>

        {/* Collapse / expand toggle */}
        <button
          onClick={toggleCollapsed}
          title={collapsed ? 'باز کردن منو' : 'جمع کردن منو'}
          aria-expanded={!collapsed}
          style={{
            width: 28, height: 28, borderRadius: 8, flexShrink: 0,
            border: 'none', cursor: 'pointer',
            background: 'transparent', color: 'var(--text-muted)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'background 0.15s, color 0.15s',
            fontFamily: 'inherit',
          }}
          onMouseEnter={e => {
            ;(e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'
            ;(e.currentTarget as HTMLElement).style.color = 'var(--text-primary)'
          }}
          onMouseLeave={e => {
            ;(e.currentTarget as HTMLElement).style.background = 'transparent'
            ;(e.currentTarget as HTMLElement).style.color = 'var(--text-muted)'
          }}
        >
          <CollapseIcon collapsed={collapsed} />
        </button>
      </div>

      {/* Quick capture — full button, or icon-only in rail mode */}
      <div
        style={{
          padding: collapsed ? '14px 10px 8px' : '0 20px',
          marginTop: collapsed ? 0 : 14,
          display: 'flex',
          justifyContent: 'center',
          transition: `padding 0.3s ${EASE}, margin 0.3s ${EASE}`,
        }}
      >
        <button
          onClick={onCapture}
          title={collapsed ? 'ثبت سریع — Ctrl K' : undefined}
          style={{
            width: collapsed ? 40 : '100%',
            height: collapsed ? 40 : undefined,
            padding: collapsed ? 0 : '9px 12px',
            marginTop: collapsed ? 0 : 14,
            background: '#F2A65A', color: '#241B3A', border: 'none',
            borderRadius: collapsed ? 12 : 11, cursor: 'pointer',
            fontSize: 13, fontWeight: 700,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
            boxShadow: '0 2px 8px rgba(242,166,90,0.35)',
            transition: `transform 0.1s, box-shadow 0.1s, width 0.3s ${EASE}, border-radius 0.3s ${EASE}`,
            fontFamily: 'inherit',
            overflow: 'hidden',
            flexShrink: 0,
          }}
          onMouseEnter={e => {
            ;(e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)'
            ;(e.currentTarget as HTMLElement).style.boxShadow = '0 4px 14px rgba(242,166,90,0.45)'
          }}
          onMouseLeave={e => {
            ;(e.currentTarget as HTMLElement).style.transform = 'translateY(0)'
            ;(e.currentTarget as HTMLElement).style.boxShadow = '0 2px 8px rgba(242,166,90,0.35)'
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none" style={{ flexShrink: 0 }}>
            <path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H13L13 2z" />
          </svg>
          {/* متن «ثبت سریع» + میان‌بر — فقط در حالت باز */}
          {!collapsed && (
            <>
              <span style={{ whiteSpace: 'nowrap' }}>ثبت سریع</span>
              <span style={{ fontSize: 9, opacity: 0.65, fontWeight: 400 }}>Ctrl K</span>
            </>
          )}
        </button>
      </div>

      {/* Navigation — core, then enabled modules, then «تنظیمات» last */}
      <nav style={{ flex: 1, padding: '10px 10px', display: 'flex', flexDirection: 'column', gap: 2, overflowY: 'auto', overflowX: 'hidden' }}>
        {visibleCore.map(item => (
          <NavItem
            key={item.id}
            label={item.label}
            icon={item.icon}
            isActive={activePage === item.id}
            badge={item.id === 'inbox' ? inboxBadge : undefined}
            collapsed={collapsed}
            onClick={() => onNavigate(item.id)}
          />
        ))}

        {/* Enabled module tabs — same style as the other nav items */}
        {enabledModules.map(m => (
          <NavItem
            key={m.id}
            label={m.label}
            icon={m.icon}
            isActive={activePage === m.id}
            collapsed={collapsed}
            onClick={() => onNavigate(m.id)}
          />
        ))}

        <NavItem
          label="تنظیمات"
          icon={
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
            </svg>
          }
          isActive={activePage === 'settings'}
          collapsed={collapsed}
          onClick={() => onNavigate('settings')}
        />
      </nav>

      {/* Footer */}
      <div style={{
        padding: collapsed ? '10px 8px 16px' : '10px 10px 16px',
        borderTop: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: collapsed ? 'center' : 'stretch',
        gap: 2,
        transition: `padding 0.3s ${EASE}`,
      }}>
        {/* حلقه‌ی کوچک پومودورو فعال — با ترک صفحه زنده می‌ماند */}
        {ft && (
          <button
            onClick={() => onNavigate('timer')}
            title={collapsed ? `⏱ ${MODE_LABEL_OF[ft.mode]} — کلیک: بخش تایمر` : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: collapsed ? '8px 0' : '8px 12px',
              borderRadius: 12, cursor: 'pointer',
              background: 'rgba(75,63,114,0.08)', border: `1px solid ${FT_COLOR[ft.mode]}55`,
              fontFamily: 'inherit', width: '100%', marginBottom: 4,
              justifyContent: 'center',
            }}
          >
            <TimerRing
              size={26}
              pct={Math.min(1, Math.max(0, ftPct))}
              color={ftPaused ? 'var(--text-muted)' : FT_COLOR[ft.mode]}
              glyph={ftPaused ? '⏸' : '🎯'}
            />
            {!collapsed && (
              <span style={{ flex: 1, minWidth: 0, textAlign: 'start' }}>
                <span className="tabular" style={{
                  fontSize: 12, fontWeight: 800, direction: 'ltr', display: 'block',
                  color: ftPaused ? 'var(--text-muted)' : FT_COLOR[ft.mode], fontVariantNumeric: 'tabular-nums', lineHeight: 1.2,
                }}>
                  {ftMm}:{ftSs}
                </span>
                <span style={{
                  fontSize: 9.5, color: 'var(--text-muted)', display: 'block',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {ft.label || MODE_LABEL_OF[ft.mode]}
                </span>
              </span>
            )}
          </button>
        )}
        {/* حلقه‌ی کوچک تایمر فعال (عادت زمانی) — در همه‌ی صفحات دیده می‌شود */}
        {habitTimerActive && (
          <button
            onClick={() => onNavigate('timer')}
            title={collapsed ? `⏱ ${habitTimer!.habitTitle} — کلیک: بخش تایمر` : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: collapsed ? '8px 0' : '8px 12px',
              borderRadius: 12, cursor: 'pointer',
              background: 'rgba(110,159,255,0.1)', border: '1px solid rgba(110,159,255,0.35)',
              fontFamily: 'inherit', width: '100%', marginBottom: 4,
              justifyContent: 'center',
            }}
          >
            <TimerRing
              size={26}
              pct={Math.min(1, Math.max(0, timerPct))}
              color={timerPausedFlag ? 'var(--text-muted)' : 'var(--synapse-blue)'}
              glyph={timerPausedFlag ? '⏸' : '⏱'}
            />
            {!collapsed && (
              <span style={{ flex: 1, minWidth: 0, textAlign: 'start' }}>
                <span className="tabular" style={{
                  fontSize: 12, fontWeight: 800, direction: 'ltr', display: 'block',
                  color: timerPausedFlag ? 'var(--text-muted)' : 'var(--synapse-blue)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.2,
                }}>
                  {htMm}:{htSs}
                </span>
                <span style={{
                  fontSize: 9.5, color: 'var(--text-muted)', display: 'block',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {habitTimer!.habitTitle}
                </span>
              </span>
            )}
          </button>
        )}
        {/* User profile — کلیک: پنجره‌ی حساب کاربری (آواتار/بیو/تولد و…) */}
        <div
          onClick={() => setProfileOpen(true)}
          title={collapsed
            ? `${name} · سطح ${toPersianNum(lvl.current)} — کلیک: حساب کاربری`
            : `${name} — کلیک: حساب کاربری`}
          style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: collapsed ? '9px 0' : '9px 12px',
            borderRadius: 12,
            background: 'var(--bg-hover)',
            cursor: 'pointer',
            justifyContent: collapsed ? 'center' : 'flex-start',
            overflow: 'hidden',
            transition: 'box-shadow 0.15s',
          }}
          onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 0 0 1.5px var(--border)' }}
          onMouseLeave={e => { e.currentTarget.style.boxShadow = 'none' }}
        >
          <div style={{
            width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
            background: profile?.avatar
              ? `center/cover url(${profile.avatar})`
              : 'linear-gradient(135deg, #4B3F72, #6E9FFF)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'white', fontSize: 13, fontWeight: 700,
          }}>
            {!profile?.avatar && initial}
          </div>
          {!collapsed && (
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {name}
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ color: '#F2A65A' }}>⭐</span> سطح {toPersianNum(lvl.current)}
                <span style={{ marginLeft: 4, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <span style={{
                    width: 6, height: 6, borderRadius: '50%', flexShrink: 0,
                    background: syncState.syncStatus === 'synced' ? '#4CAF50'
                      : syncState.syncStatus === 'syncing' ? '#FF9800'
                      : syncState.syncStatus === 'error' ? '#F44336' : '#9E9E9E',
                  }} />
                  <span style={{ fontSize: 9 }}>
                    {syncState.syncStatus === 'synced' ? 'همگام' :
                     syncState.syncStatus === 'syncing' ? '↻' :
                     syncState.syncStatus === 'error' ? 'خطا' : '○'}
                  </span>
                </span>
              </div>
              <div style={{ marginTop: 3, height: 3, borderRadius: 99, background: 'var(--border)', overflow: 'hidden' }}>
                <div style={{ height: '100%', borderRadius: 99, background: 'linear-gradient(90deg, #F2A65A, #6E9FFF)', width: `${lvl.pct}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </aside>
  )
}

// Small circular progress ring shared by the timer chips
function TimerRing({ size, pct, color, glyph }: { size: number; pct: number; color: string; glyph: string }) {
  const r = (size - 5) / 2
  const c = 2 * Math.PI * r
  return (
    <span style={{ position: 'relative', width: size, height: size, flexShrink: 0, display: 'inline-flex' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth="3" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={color} strokeWidth="3" strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <span style={{
        position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 7, color: 'var(--text-secondary)',
      }}>
        {glyph}
      </span>
    </span>
  )
}

const btnBase: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '9px 12px',
  borderRadius: 12,
  border: 'none',
  cursor: 'pointer',
  background: 'transparent',
  width: '100%',
  textAlign: 'right',
  transition: 'background 0.15s',
}

function NavItem({ label, icon, isActive, badge, collapsed, onClick }: {
  label: string
  icon: React.ReactNode
  isActive: boolean
  badge?: string
  collapsed: boolean
  onClick: () => void
}) {
  void btnBase
  return (
    <button
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: collapsed ? '10px 0' : '10px 12px',
        borderRadius: 12,
        border: 'none',
        cursor: 'pointer',
        background: isActive ? 'var(--bg-active)' : 'transparent',
        color: isActive ? 'var(--accent-ink)' : 'var(--text-secondary)',
        fontFamily: 'inherit',
        fontSize: 14,
        fontWeight: isActive ? 600 : 400,
        textAlign: 'right',
        width: '100%',
        justifyContent: collapsed ? 'center' : 'flex-start',
        transition: 'all 0.15s ease',
      }}
      onMouseEnter={e => {
        if (!isActive) (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'
      }}
      onMouseLeave={e => {
        if (!isActive) (e.currentTarget as HTMLElement).style.background = 'transparent'
      }}
    >
      {/* Synapse active indicator */}
      {isActive && (
        <div style={{
          position: 'absolute',
          left: 0,
          top: '20%',
          bottom: '20%',
          width: 3,
          borderRadius: 99,
          background: 'linear-gradient(to bottom, #6E9FFF, #F2A65A)',
        }} />
      )}
      <span style={{
        width: 20, display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
        color: isActive ? 'var(--accent-ink)' : 'var(--text-muted)',
      }}>
        {icon}
      </span>
      {!collapsed && <span style={{ whiteSpace: 'nowrap' }}>{label}</span>}
      {badge && (
        <span style={{
          position: collapsed ? 'absolute' : 'static',
          top: collapsed ? 6 : undefined,
          left: collapsed ? '50%' : undefined,
          transform: collapsed ? 'translateX(-50%) translateY(0)' : undefined,
          marginRight: collapsed ? 0 : 'auto',
          minWidth: 18, height: 18, borderRadius: 99,
          background: '#F2A65A', color: '#241B3A', fontSize: 10, fontWeight: 800,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px',
          boxShadow: '0 1px 4px rgba(242,166,90,0.4)',
        }}>
          {badge}
        </span>
      )}
    </button>
  )
}
