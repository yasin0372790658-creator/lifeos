import { useEffect, useRef, useState, useMemo } from 'react'
import { PageHeader, Card, PrimaryButton, GhostButton, StatCard } from '../lib/ui'
import { toPersianNum } from '../lib/shamsi'
import { BarChart, Bar, LineChart, Line, PieChart, Pie, XAxis, ResponsiveContainer, Cell } from 'recharts'
import { ChartTypeMenu, type MiniChartType } from '../components/ChartTypeMenu'
import { todayKey, lastNDayKeys } from '../lib/habit-utils'
import { useSyncedState } from '../lib/sync/hooks'
import { requestNotificationPermission } from '../lib/timer-utils'
import { dateToHHMM, formatTaskTime } from '../lib/time/format-time'
import { useTimeFormat } from '../lib/time/useTimeFormat'
import {
  useHabitTimerTick, getHabitTimer, habitTimerRemainingMs, habitTimerElapsedMs,
  pauseHabitTimer, resumeHabitTimer, stopHabitTimer as stopGlobalHabitTimer,
} from '../lib/habit-timer'
import {
  useFocusTimerTick, getFocusTimer, focusTimerRemainingMs,
  startFocusTimer, pauseFocusTimer, resumeFocusTimer, stopFocusTimer, discardFocusTimer,
  type FocusMode,
} from '../lib/focus-timer'

// ═══════════════════════════════════════════════════════════════════════════════
// Focus Timer — نمای صفحه روی «موتور سراسری» پومودورو (lib/focus-timer).
//
// تایمر دیگر state کامپوننت نیست: با ترک صفحه زنده می‌ماند، بعد از رفرش
// ادامه پیدا می‌کند و حتی بدون صفحه‌ی mount‌شده ثبت می‌شود (مثل تایمر عادت).
// آمار و لیست تمرکزها از lifeos.focus خوانده می‌شود (تک منبع حقیقت).
// ═══════════════════════════════════════════════════════════════════════════════

const MODE_LABEL: Record<FocusMode, string> = { focus: 'تمرکز', short: 'استراحت کوتاه', long: 'استراحت بلند' }
const MODE_COLOR: Record<FocusMode, string> = { focus: 'var(--accent)', short: 'var(--synapse-blue)', long: 'var(--spark-amber)' }
const DEFAULT_DURATIONS: Record<FocusMode, number> = { focus: 25, short: 5, long: 15 }
const DEFAULT_PRESETS: Record<FocusMode, number[]> = { focus: [15, 25, 50, 90], short: [3, 5, 10], long: [15, 20, 30] }
const MIN_MINUTES = 1
const MAX_MINUTES = 180
const MAX_PRESETS = 4 // فقط پراستفاده‌ها — بقیه را می‌توان دستی وارد کرد

// ─── Persisted helpers ────────────────────────────────────────────────────────

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch { return fallback }
}
function saveJSON(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
}

interface FocusSession {
  id: string
  minutes: number
  label: string          // «برای چه چیزی؟» یا عنوان عادت
  dateKey: string        // 'YYYY-MM-DD'
  createdAt: number
  habitId?: any          // وقتی از عادت زمانی آمده باشد
}

const DUR_KEY = 'lifeos.focus.durations'
const PRESETS_KEY = 'lifeos.focus.presets'
const SOUND_KEY = 'lifeos.focus.sound'

function loadDurations(): Record<FocusMode, number> {
  const saved = loadJSON<Partial<Record<FocusMode, number>>>(DUR_KEY, {})
  return {
    focus: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Number(saved.focus) || DEFAULT_DURATIONS.focus)),
    short: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Number(saved.short) || DEFAULT_DURATIONS.short)),
    long: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Number(saved.long) || DEFAULT_DURATIONS.long)),
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function FocusTimer() {
  const { format: timeFmt } = useTimeFormat()
  const [mode, setMode] = useState<FocusMode>('focus')
  const [durations, setDurations] = useState<Record<FocusMode, number>>(loadDurations)
  const [presets, setPresets] = useState<Record<FocusMode, number[]>>(() => {
    const saved = loadJSON<Partial<Record<FocusMode, number[]>>>(PRESETS_KEY, {})
    return {
      focus: (saved.focus?.length ? saved.focus : DEFAULT_PRESETS.focus).filter(n => n >= MIN_MINUTES && n <= MAX_MINUTES),
      short: (saved.short?.length ? saved.short : DEFAULT_PRESETS.short).filter(n => n >= MIN_MINUTES && n <= MAX_MINUTES),
      long: (saved.long?.length ? saved.long : DEFAULT_PRESETS.long).filter(n => n >= MIN_MINUTES && n <= MAX_MINUTES),
    }
  })
  const [sessions, setSessions] = useSyncedState<any[]>('lifeos.focus', [])
  const [sessionLabel, setSessionLabel] = useState('')
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem(SOUND_KEY) !== '0')
  const [weekType, setWeekType] = useState<MiniChartType>('bar')

  // ── موتور سراسری پومودورو — تایمر دیگر با ترک صفحه نمی‌میرد ──
  const focusVersion = useFocusTimerTick()
  void focusVersion
  const ft = getFocusTimer()
  const sessionActive = !!ft && ft.mode === mode            // جلسه‌ی همین حالت در جریان است
  const sessionRunning = sessionActive && ft!.pausedRemainingMs == null
  const sessionPaused = sessionActive && ft!.pausedRemainingMs != null
  const total = durations[mode] * 60
  const totalMs = Math.max(1, (ft && sessionActive ? ft.durationMin : durations[mode]) * 60_000)
  const remainingMs = sessionActive ? focusTimerRemainingMs() : total * 1000
  const secondsLeft = Math.ceil(remainingMs / 1000)
  const pct = totalMs > 0 ? Math.min(1, 1 - remainingMs / totalMs) : 0

  // بازخورد «✓ تمام شد» — وقتی جلسه‌ی همین حالت بسته می‌شود (ثبت خودکار موتور)
  const [justFinished, setJustFinished] = useState(false)
  const prevActiveRef = useRef(false)
  useEffect(() => {
    const nowActive = sessionActive
    if (prevActiveRef.current && !nowActive) setJustFinished(true)
    prevActiveRef.current = nowActive
  }, [sessionActive])

  // عادت زمانیِ در حال اجرا — استور سراسری: تایمر بزرگ وسط، خودِ عادت را نشان می‌دهد
  useHabitTimerTick()
  const habitTimer = getHabitTimer()
  const showHabitOnMain = !!habitTimer // تایمر بزرگ = تایمر عادت
  const habitTimerPausedNow = !!habitTimer && habitTimer.pausedRemainingMs != null

  const today = todayKey()
  const sessionsList = sessions as any[]

  // آمار امروز — مشتق از لیست تمرکزها (تک منبع حقیقت؛ جلسه‌های
  // عادت‌های زمانی و پومودورو هر دو خودکار اینجا حساب می‌شوند)
  const todayStat = useMemo(() => {
    const rows = sessionsList.filter(s => s.dateKey === today)
    return {
      sessions: rows.length,
      minutes: rows.reduce((n, s) => n + (s.minutes || 0), 0),
    }
  }, [sessionsList, today])
  const todaySessions = useMemo(() =>
    sessionsList.filter(s => s.dateKey === today).sort((a, b) => b.createdAt - a.createdAt),
  [sessionsList, today])

  // ── Tab title while running (عادت زمانی اولویت دارد) ──
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0')
  const ss = String(secondsLeft % 60).padStart(2, '0')
  useEffect(() => {
    if (showHabitOnMain) return // تایمر عادت عنوان خودش را ست می‌کند
    if (ft) document.title = `${String(Math.floor(focusTimerRemainingMs() / 60000)).padStart(2, '0')}:${String(Math.ceil((focusTimerRemainingMs() % 60000) / 1000)).padStart(2, '0')} — ${MODE_LABEL[ft.mode]} · LifeOS`
    else document.title = 'لایف‌اوس — مدیریت زندگی'
    return () => { document.title = 'لایف‌اوس — مدیریت زندگی' }
  }, [showHabitOnMain, ft, focusVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  // عنوان تب برای عادت زمانی
  const htSec = habitTimer ? Math.ceil(habitTimerRemainingMs() / 1000) : 0
  const htMm = String(Math.floor(htSec / 60)).padStart(2, '0')
  const htSs = String(htSec % 60).padStart(2, '0')
  useEffect(() => {
    if (!habitTimer) return
    document.title = `${htMm}:${htSs} — ${habitTimer.habitTitle} · LifeOS`
    return () => { document.title = 'لایف‌اوس — مدیریت زندگی' }
  }, [habitTimer, htMm, htSs])

  const toggleRun = () => {
    setJustFinished(false)
    if (sessionActive) {
      // ⏸ توقف / ▶ ادامه — روی موتور (زمان حفظ می‌شود)
      if (sessionPaused) resumeFocusTimer()
      else pauseFocusTimer()
      return
    }
    // ▶ شروع — موتور سراسری
    requestNotificationPermission()
    startFocusTimer(mode, durations[mode], sessionLabel)
    setSessionLabel('')
  }

  const switchMode = (m: FocusMode) => {
    setJustFinished(false)
    setMode(m)
  }

  const reset = () => {
    // جلسه‌ی در جریان؟ بی‌صدا دور ریخته می‌شود (بدون ثبت) — «ریست» یعنی ریست
    if (sessionActive) discardFocusTimer()
    setJustFinished(false)
  }

  const finishNow = () => {
    // ⏹ پایان و ثبت — زمان واقعی انجام‌شده در lifeos.focus ثبت می‌شود
    if (sessionActive) stopFocusTimer()
    setJustFinished(true)
  }

  const applyDuration = (minutes: number) => {
    if (sessionActive) return // وسط جلسه عوض نمی‌شود
    const safe = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes))
    setDurations(prev => {
      const next = { ...prev, [mode]: safe }
      saveJSON(DUR_KEY, next)
      return next
    })
    setJustFinished(false)
  }

  const addPreset = (minutes: number) => {
    const safe = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes))
    setPresets(prev => {
      const list = prev[mode] ?? []
      // تازه‌ترین جلو + سقف ۴ پراستفاده — بقیه را می‌توان همیشه دستی وارد کرد
      const nextList = [safe, ...list.filter(n => n !== safe)].slice(0, MAX_PRESETS)
      const next = { ...prev, [mode]: nextList }
      saveJSON(PRESETS_KEY, next)
      return next
    })
    applyDuration(safe)
  }

  const removePreset = (minutes: number) => {
    setPresets(prev => {
      const next = { ...prev, [mode]: (prev[mode] ?? []).filter(n => n !== minutes) }
      saveJSON(PRESETS_KEY, next)
      return next
    })
  }

  const resetPresets = () => {
    setPresets(prev => {
      const next = { ...prev, [mode]: [...DEFAULT_PRESETS[mode]] }
      saveJSON(PRESETS_KEY, next)
      return next
    })
  }

  const toggleSound = () => {
    setSoundOn(s => {
      const next = !s
      try { localStorage.setItem(SOUND_KEY, next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
  }

  // ── Week chart — REAL data from the session log, last 7 days
  const weekData = useMemo(() => {
    const initials = ['ی', 'د', 'س', 'چ', 'پ', 'ج', 'ش'] // getDay: 0=Sun … 6=Sat
    return lastNDayKeys(7).map(k => {
      const day = new Date(k + 'T12:00:00').getDay()
      const minutes = sessionsList
        .filter(s => s.dateKey === k)
        .reduce((n, s) => n + (s.minutes || 0), 0)
      return { day: initials[day], min: minutes, key: k }
    })
  }, [sessionsList])
  const weekBest = weekData.reduce((best, d) => (d.min > best.min ? d : best), weekData[0])
  const weekAvg = Math.round(weekData.reduce((s, d) => s + d.min, 0) / 7)
  const bestLabel = weekBest.min > 0
    ? `${weekBest.day} (${toPersianNum(weekBest.min)} دقیقه) 🔥`
    : 'هنوز جلسه‌ای ثبت نشده'

  const R = 92
  const CIRC = 2 * Math.PI * R
  const customInput = useRef<HTMLInputElement>(null)

  return (
    <div style={{ padding: 'var(--page-pad) var(--page-pad) 48px', minHeight: '100%' }}>
      <PageHeader
        title="تایمر فوکوس"
        subtitle="جلسه‌های تمرکزت را ثبت کن — با زمان دلخواه و ذخیره‌ی خودکار"
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <GhostButton onClick={toggleSound}>
              <span title={soundOn ? 'صدا روشن است' : 'صدا خاموش است'} style={{ display: 'inline-block' }}>
                {soundOn ? '🔔' : '🔕'}
              </span>
            </GhostButton>
            <GhostButton onClick={reset}>↺ ریست</GhostButton>
          </div>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 18, alignItems: 'start' }}>
        {/* Timer — وقتی عادت زمانی فعال است، تایمر بزرگ خودِ عادت را نشان می‌دهد */}
        <Card style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '30px' }}>
          {showHabitOnMain && habitTimer ? (
            /* ── حالت عادت زمانی: تایمر بزرگ اصلی عادت را اجرا می‌کند ── */
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18 }}>
                <span style={{
                  fontSize: 11, fontWeight: 700, color: '#6E9FFF',
                  background: 'rgba(110,159,255,0.1)', borderRadius: 99, padding: '3px 12px',
                }}>
                  ⏱ عادت زمانی{habitTimerPausedNow ? ' — متوقف' : ''}
                </span>
              </div>
              <div style={{ position: 'relative', width: 240, height: 240 }}>
                <svg width="240" height="240" viewBox="0 0 200 200" style={{ transform: 'rotate(-90deg)' }}>
                  <circle cx="100" cy="100" r={R} fill="none" stroke="var(--border)" strokeWidth="10" />
                  <circle
                    cx="100" cy="100" r={R} fill="none"
                    stroke={habitTimerPausedNow ? 'var(--text-muted)' : 'var(--synapse-blue)'} strokeWidth="10" strokeLinecap="round"
                    strokeDasharray={CIRC}
                    strokeDashoffset={CIRC * Math.min(1, 1 - htSec / Math.max(1, Math.ceil((habitTimerElapsedMs() + htSec * 1000) / 1000)))}
                    style={{ transition: 'stroke-dashoffset 0.3s linear' }}
                  />
                </svg>
                <div style={{
                  position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
                  alignItems: 'center', justifyContent: 'center', padding: '0 20px',
                }}>
                  <div className="tabular" style={{ fontSize: 46, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.03em', direction: 'ltr' }}>
                    {htMm}:{htSs}
                  </div>
                  <div style={{
                    fontSize: 12.5, fontWeight: 700, marginTop: 6, color: habitTimerPausedNow ? 'var(--text-muted)' : 'var(--synapse-blue)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%', textAlign: 'center',
                  }} title={habitTimer.habitTitle}>
                    {habitTimer.habitTitle}
                  </div>
                  {habitTimerPausedNow && (
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 4 }}>مکث شده — ادامه بده</div>
                  )}
                </div>
              </div>
              {/* کنترل‌ها */}
              <div style={{ display: 'flex', gap: 10, marginTop: 26 }}>
                <PrimaryButton
                  onClick={() => (habitTimerPausedNow ? resumeHabitTimer() : pauseHabitTimer())}
                  style={{ padding: '12px 34px', fontSize: 14.5 }}
                >
                  {habitTimerPausedNow ? '▶ ادامه' : '⏸ مکث'}
                </PrimaryButton>
                <GhostButton onClick={() => stopGlobalHabitTimer(true)} style={{ padding: '12px 18px' }}>
                  ⏹ پایان و ثبت
                </GhostButton>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 14 }}>
                با پایان یا ثبت، جلسه در تاریخچه‌ی تمرکزها می‌آید و عادت تیک می‌خورد
              </div>
            </>
          ) : (
          /* ── حالت عادی: پومودورو روی موتور سراسری ── */
          <>
          {/* Mode selector */}
          <div style={{ display: 'flex', gap: 4, background: 'var(--bg-hover)', padding: '4px', borderRadius: 12, marginBottom: 18 }}>
            {([['focus', '🎯 تمرکز'], ['short', '☕ کوتاه'], ['long', '🌴 بلند']] as const).map(([m, label]) => (
              <button
                key={m}
                onClick={() => switchMode(m)}
                style={{
                  padding: '7px 18px', borderRadius: 9, border: 'none', cursor: 'pointer',
                  fontSize: 13, fontWeight: mode === m ? 700 : 400, fontFamily: 'inherit',
                  background: mode === m ? 'var(--bg-elevated)' : 'transparent',
                  color: mode === m ? MODE_COLOR[m] : 'var(--text-muted)',
                  boxShadow: mode === m ? 'var(--shadow-sm)' : 'none',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* جلسه‌ی در جریان در حالت دیگری؟ نشان بده — با ترک صفحه زنده می‌ماند */}
          {ft && !sessionActive && (
            <div style={{
              fontSize: 11, fontWeight: 700, color: MODE_COLOR[ft.mode],
              background: `${MODE_COLOR[ft.mode]}18`, borderRadius: 99, padding: '3px 12px', marginBottom: 10,
            }}>
              ⏱ {MODE_LABEL[ft.mode]} در جریان است ({String(Math.floor(focusTimerRemainingMs() / 60000)).padStart(2, '0')}:
              {String(Math.ceil((focusTimerRemainingMs() % 60000) / 1000)).padStart(2, '0')}) — در همه‌ی صفحات ادامه دارد
            </div>
          )}

          {/* Presets + custom duration */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 8 }}>
            {(presets[mode] ?? []).map(min => {
              const active = durations[mode] === min
              return (
                <span key={min} style={{ display: 'inline-flex', alignItems: 'center' }}>
                  <button
                    onClick={() => applyDuration(min)}
                    disabled={sessionActive}
                    title={`تنظیم ${MODE_LABEL[mode]} روی ${min} دقیقه`}
                    style={{
                      padding: '4px 10px 4px 6px', borderRadius: 99, cursor: sessionActive ? 'not-allowed' : 'pointer',
                      fontSize: 11.5, fontFamily: 'inherit', fontWeight: active ? 700 : 400,
                      border: active ? `1.5px solid ${MODE_COLOR[mode]}` : '1px solid var(--border)',
                      background: active ? `${MODE_COLOR[mode]}18` : 'transparent',
                      color: active ? MODE_COLOR[mode] : 'var(--text-secondary)',
                      opacity: sessionActive ? 0.5 : 1, transition: 'all 0.15s',
                    }}
                  >
                    {toPersianNum(min)} دقیقه
                    <span
                      role="button"
                      onClick={e => { e.stopPropagation(); removePreset(min) }}
                      title="حذف این پیش‌فرض"
                      style={{
                        marginRight: 4, fontSize: 10, color: 'var(--text-muted)', cursor: 'pointer',
                        display: 'inline-block', padding: '0 2px',
                      }}
                    >
                      ×
                    </span>
                  </button>
                </span>
              )
            })}
            <button
              onClick={resetPresets}
              title="بازگشت پیش‌فرض‌های اولیه"
              style={{
                background: 'none', border: 'none', cursor: 'pointer', fontSize: 10,
                color: 'var(--text-muted)', padding: '2px 4px', fontFamily: 'inherit',
              }}
            >
              ↺
            </button>
          </div>

          {/* Custom time input */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center', marginBottom: 10 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>زمان دلخواه:</span>
            <input
              ref={customInput}
              type="number" min={MIN_MINUTES} max={MAX_MINUTES}
              placeholder={`${durations[mode]}`}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  const v = Number((e.target as HTMLInputElement).value)
                  if (v >= MIN_MINUTES) addPreset(Math.round(v))
                  ;(e.target as HTMLInputElement).value = ''
                }
              }}
              style={{
                width: 74, padding: '6px 10px', borderRadius: 9,
                border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
                fontSize: 12.5, color: 'var(--text-primary)', fontFamily: 'inherit',
                outline: 'none', textAlign: 'center', direction: 'ltr',
              }}
            />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>دقیقه</span>
            <button
              onClick={() => {
                const v = Number(customInput.current?.value)
                if (v >= MIN_MINUTES) addPreset(Math.round(v))
                if (customInput.current) customInput.current.value = ''
              }}
              disabled={sessionActive}
              style={{
                padding: '6px 14px', borderRadius: 9, cursor: sessionActive ? 'not-allowed' : 'pointer',
                border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
                fontSize: 11.5, color: 'var(--text-secondary)', fontFamily: 'inherit',
                opacity: sessionActive ? 0.5 : 1,
              }}
              title="اعمال و ذخیره به‌عنوان پراستفاده"
            >
              ✓ ثبت
            </button>
          </div>

          {/* این تمرکز برای چیست؟ */}
          {mode === 'focus' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16, width: '100%', maxWidth: 420 }}>
              <input
                value={sessionLabel}
                onChange={e => setSessionLabel(e.target.value)}
                placeholder="این تمرکز برای چیست؟ (مثلاً: مطالعه فیزیک)"
                maxLength={80}
                style={{
                  flex: 1, padding: '7px 12px', borderRadius: 9,
                  border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
                  fontSize: 12, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none',
                }}
              />
            </div>
          )}

          {/* Circular timer */}
          <div style={{ position: 'relative', width: 240, height: 240 }}>
            <svg width="240" height="240" viewBox="0 0 200 200" style={{ transform: 'rotate(-90deg)' }}>
              <circle cx="100" cy="100" r={R} fill="none" stroke="var(--border)" strokeWidth="10" />
              <circle
                cx="100" cy="100" r={R} fill="none"
                stroke={sessionActive ? MODE_COLOR[mode] : 'var(--border)'} strokeWidth="10" strokeLinecap="round"
                strokeDasharray={CIRC}
                strokeDashoffset={CIRC * (sessionActive ? pct : 0)}
                style={{ transition: 'stroke-dashoffset 0.3s linear' }}
              />
            </svg>
            <div style={{
              position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center',
            }}>
              <div className="tabular" style={{ fontSize: 46, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.03em', direction: 'ltr' }}>
                {mm}:{ss}
              </div>
              <div style={{ fontSize: 13, color: MODE_COLOR[mode], fontWeight: 700, marginTop: 6 }}>
                {MODE_LABEL[mode]}{sessionPaused ? ' — متوقف' : ''}
              </div>
              {justFinished && !sessionActive && (
                <div style={{ fontSize: 11, color: '#4CAF50', fontWeight: 700, marginTop: 6 }}>
                  ✓ تمام شد
                </div>
              )}
            </div>
          </div>

          {/* Controls */}
          <div style={{ display: 'flex', gap: 10, marginTop: 26 }}>
            <PrimaryButton onClick={toggleRun} style={{ padding: '12px 38px', fontSize: 15 }}>
              {sessionRunning ? '⏸ توقف' : sessionPaused ? '▶ ادامه' : '▶ شروع'}
            </PrimaryButton>
            <GhostButton onClick={finishNow} disabled={!sessionActive} style={{ padding: '12px 18px', opacity: sessionActive ? 1 : 0.4 }}>
              ⏹ پایان و ثبت
            </GhostButton>
          </div>

          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 14 }}>
            امروز: {toPersianNum(todayStat.sessions)} جلسه · {toPersianNum(todayStat.minutes)} دقیقه تمرکز
            {sessionActive && ' · تایمر با ترک صفحه ادامه دارد ✓'}
          </div>
          </>
          )}
        </Card>

        {/* Side stats */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <StatCard icon="⏱️" label="جلسات امروز" value={toPersianNum(todayStat.sessions)} unit="جلسه" accent="var(--accent)" />
          <StatCard icon="🕐" label="دقیقه‌ی تمرکز" value={toPersianNum(todayStat.minutes)} unit="دقیقه" accent="#6E9FFF" />

          <Card style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>فوکوس ۷ روز اخیر</div>
              <ChartTypeMenu value={weekType} onChange={setWeekType} />
            </div>
            <div dir="ltr">
              {weekType === 'bar' && (
                <ResponsiveContainer width="100%" height={120}>
                  <BarChart data={weekData} margin={{ top: 4, right: 2, bottom: 0, left: -34 }}>
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--text-muted)', fontFamily: 'Vazirmatn' }} axisLine={false} tickLine={false} />
                    <Bar dataKey="min" radius={[4, 4, 0, 0]} maxBarSize={22}>
                      {weekData.map((d, i) => (
                        <Cell key={i} fill={i === weekData.length - 1 ? 'var(--spark-amber)' : 'var(--accent)'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
              {weekType === 'line' && (
                <ResponsiveContainer width="100%" height={120}>
                  <LineChart data={weekData} margin={{ top: 4, right: 2, bottom: 0, left: -34 }}>
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--text-muted)', fontFamily: 'Vazirmatn' }} axisLine={false} tickLine={false} />
                    <Line type="monotone" dataKey="min" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3, fill: 'var(--accent)' }} activeDot={{ r: 4.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
              {weekType === 'heatmap' && (
                <div style={{ height: 120, display: 'flex', alignItems: 'center' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {weekData.map((d, i) => {
                        const max = Math.max(1, ...weekData.map(x => x.min))
                        const p = d.min / max
                        return (
                          <div
                            key={i}
                            title={`${d.key}: ${d.min} دقیقه`}
                            style={{
                              flex: 1, height: 80, borderRadius: 6,
                              background: `linear-gradient(135deg, #4B3F72${Math.round(30 + p * 170).toString(16).padStart(2, '0')}, #F2A65A${Math.round(25 + p * 170).toString(16).padStart(2, '0')})`,
                              opacity: 0.5 + p * 0.5, cursor: 'pointer', transition: 'transform 0.15s',
                            }}
                            onMouseEnter={e => (e.currentTarget as HTMLElement).style.transform = 'scaleY(1.06)'}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.transform = 'scaleY(1)'}
                          />
                        )
                      })}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--text-muted)', marginTop: 4 }}>
                      {weekData.map(d => <span key={d.key}>{d.day}</span>)}
                    </div>
                  </div>
                </div>
              )}
              {weekType === 'pie' && (
                <ResponsiveContainer width="100%" height={120}>
                  <PieChart>
                    <Pie
                      data={weekData.map(d => ({ name: d.day, value: d.min }))}
                      dataKey="value" nameKey="name" innerRadius={30} outerRadius={48} paddingAngle={3} stroke="none"
                    >
                      {weekData.map((_, i) => (
                        <Cell key={i} fill={i === weekData.length - 1 ? 'var(--spark-amber)' : ['var(--accent)', 'var(--synapse-blue)', 'var(--text-muted)'][i % 3]} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
              <span>میانگین: {toPersianNum(weekAvg)} دقیقه/روز</span>
              <span>بهترین: {bestLabel}</span>
            </div>
          </Card>

          {/* ── لیست تمرکزهای امروز (واقعی، از lifeos.focus) ── */}
          <Card style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>📝 تمرکزهای امروز</span>
              {todaySessions.length > 0 && (
                <button
                  onClick={() => {
                    if (window.confirm('تمام تمرکزهای امروز از لیست پاک شوند؟')) {
                      setSessions(prev => prev.filter(s => s.dateKey !== today))
                    }
                  }}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    fontSize: 10.5, color: 'var(--text-muted)', fontFamily: 'inherit',
                  }}
                >
                  پاک‌کردن امروز
                </button>
              )}
            </div>
            {todaySessions.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.8, padding: '6px 2px' }}>
                هنوز تمرکزی ثبت نشده — یک جلسه تمام کن تا اینجا لیست شود.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {todaySessions.map(s => (
                  <div
                    key={s.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '8px 12px', borderRadius: 10,
                      background: 'var(--bg-hover)', border: '1px solid var(--border)',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>{s.habitId != null ? '⏱' : '🎯'}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{
                        fontSize: 12, fontWeight: 600, color: 'var(--text-primary)',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }} title={s.label}>
                        {s.label}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        {formatTaskTime(dateToHHMM(new Date(s.createdAt)), timeFmt)}
                      </div>
                    </div>
                    <span style={{
                      fontSize: 10.5, fontWeight: 700, color: 'var(--accent-ink)',
                      background: 'rgba(75,63,114,0.1)', borderRadius: 99,
                      padding: '2px 9px', flexShrink: 0,
                    }}>
                      {toPersianNum(s.minutes)} دقیقه
                    </span>
                    <button
                      onClick={() => {
                        if (window.confirm(`حذف «${s.label}» از لیست؟`)) {
                          setSessions(prev => prev.filter(x => x.id !== s.id))
                        }
                      }}
                      style={{
                        background: 'none', border: 'none', cursor: 'pointer',
                        fontSize: 13, color: 'var(--text-muted)', padding: 4, flexShrink: 0,
                      }}
                      title="حذف از لیست"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div style={{
            background: 'linear-gradient(135deg, rgba(242,166,90,0.14), rgba(75,63,114,0.1))',
            border: '1px solid rgba(242,166,90,0.3)', borderRadius: 16, padding: '14px 16px',
            fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.8,
          }}>
            💡 <b>نکته:</b> تایمر با ترک صفحه یا بستن برنامه ادامه پیدا می‌کند و حتی بدون این صفحه ثبت می‌شود.
            وقتی جلسه تمام شود صدا و نوتیفیکیشن دریافت می‌کنی.
          </div>
        </div>
      </div>
    </div>
  )
}
