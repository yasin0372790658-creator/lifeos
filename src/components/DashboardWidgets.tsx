// ═══════════════════════════════════════════════════════════════════════════════
// DashboardWidgets — each widget is an independent, self-contained component.
// They receive only the minimal props they need; state lives in Dashboard.tsx.
// ═══════════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useRef, useMemo } from 'react'
import { AreaChart, Area, LineChart, Line, BarChart, Bar, Cell, XAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { toGregorian } from 'jalaali-js'
import { toShamsi, shamsiMonthDays, shamsiMonthStartWeekDay, toPersianNum } from '../lib/shamsi'
import { ChartTypeMenu, type MiniChartType } from './ChartTypeMenu'
import type { CalEvent, MonthEvents } from '../lib/calendarEvents'
import { getMonthEvents, onCalendarEventsUpdated } from '../lib/calendarEvents'
import type { Page } from '../App'
import { useLang, tr, num, alignOf, EN_GREG_MONTHS, EN_WEEK_DAYS_SHORT, enWeekdayName, enShamsiMonthName } from '../lib/i18n'
import { todayKey } from '../lib/habit-utils'
import {
  useHabitTimerTick, getHabitTimer, habitTimerRemainingMs,
  startHabitTimer as startHabitTimerGlobal, pauseHabitTimer, resumeHabitTimer, stopHabitTimer as stopHabitTimerGlobal,
  discardHabitTimerForHabit,
} from '../lib/habit-timer'
import { useHabitsV2, habitStateOfDay, loadQualityColors, setValue, tapQuality } from '../lib/habits-v2/bridge'
import { useApp } from '../lib/store'
import { buildWeekStats, dayCompletionPct } from '../lib/week-analysis'
import type { HabitV2, GoalV2 } from '../lib/habits-v2/model'
import { habitDailyTarget, qualityColor } from '../lib/habits-v2/quality'
import { CycleTap, nextTapHint } from './CycleTap'
import { formatTaskTime } from '../lib/time/format-time'
import { useTimeFormat } from '../lib/time/useTimeFormat'
import { to12Hour, meridiemLabel } from '../lib/time/time-core'
import { useMoodDays, type MoodEntry } from '../lib/mood-store'
import { buildInsightDays, weekdayAggregates, kde, mixRgb } from '../lib/insights'

// ─── Shared sub-components ────────────────────────────────────────────────────

export function Card({ children, today = false, style = {} }: {
  children: React.ReactNode
  today?: boolean
  style?: React.CSSProperties
}) {
  return (
    <div
      className={today ? 'today-card' : ''}
      style={{
        background: 'var(--bg-elevated)',
        borderRadius: 18,
        padding: '18px 22px',
        boxShadow: 'var(--shadow)',
        border: today ? undefined : '1px solid var(--border)',
        height: '100%',
        boxSizing: 'border-box',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

export function SectionLabel({ children, action, onAction }: {
  children: React.ReactNode
  action?: string
  onAction?: () => void
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 13 }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{children}</span>
      {action && (
        <button
          onClick={onAction}
          style={{ fontSize: 11, color: '#6E9FFF', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'Vazirmatn' }}
        >
          {action}
        </button>
      )}
    </div>
  )
}

// ─── Static data ──────────────────────────────────────────────────────────────

/**
 * ۷ روز اخیر از رکوردهای واقعی حس‌وحال (استور مشترک ژورنال).
 * روزهای بدون ثبت → ۰ (چارت نشان می‌دهد که ثبتی نبوده، نه عدد ساختگی).
 * ترتیب: قدیمی‌ترین → امروز؛ برچسب روز = حرف اول نام روز (ش ی د س چ پ ج).
 */
function last7DaysMood(entries: MoodEntry[]): { day: string; iso: string; mood: number; energy: number; hasData: boolean }[] {
  const WD = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']
  const byDate = new Map(entries.map(e => [e.date, e]))
  const out: { day: string; iso: string; mood: number; energy: number; hasData: boolean }[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const e = byDate.get(iso)
    out.push({
      day: WD[d.getDay()].slice(0, 1),
      iso,
      mood: e?.mood ?? 0,
      energy: e?.energy ?? 0,
      hasData: !!e,
    })
  }
  return out
}

/** ایموجی نمایشی سطح خلق — همان مقیاس صفحه‌ی ژورنال */
const moodEmoji = (v: number) => v <= 3 ? '😞' : v <= 5 ? '😐' : v <= 7 ? '🙂' : '😄'

const WEEK_FULL_NAMES = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه']
const WEEK_NOTES = [
  'برنامه‌ریزی هفته و مرور اهداف',
  'جلسه‌ها و پاسخ به ایمیل‌های معوق',
  'تمرین بدنی و مطالعه‌ی عمیق',
  'استراحت و شارژ دوباره',
  'کار عمیق روی پروژه‌ی اصلی',
  'کارهای اداری و پیگیری‌ها',
  'وقت خانواده و مرور هفتگی',
]

export const initTasks: { id: number; title: string; done: boolean; priority: 'high' | 'med' | 'low'; project: string }[] = []

export const initHabits: { id: number; title: string; done: boolean; icon: string; target: string }[] = []

const motivationalQuotes = [
  'هر روز کوچک شروع کن، هر روز بزرگ‌تر از دیروز باش.',
  'تسک‌هایت نشانه‌ی زندگی‌ات هستند — با دقت انتخاب کن.',
  'عادت‌های کوچک، تفاوت‌های بزرگ می‌سازند.',
  'امروز کجایی مهم نیست؛ مهم این است که جهت درستی داری.',
]

const motivationalQuotesEn = [
  'Start small every day, and grow bigger than yesterday.',
  'Your tasks are the marks of your life — choose them with care.',
  'Tiny habits build massive differences.',
  'Where you are today does not matter; what matters is your direction.',
]

const priorityColors = {
  high: { bg: 'rgba(242,166,90,0.13)', text: '#C07430' },
  med: { bg: 'rgba(110,159,255,0.12)', text: '#5080CC' },
  low: { bg: 'rgba(148,136,172,0.12)', text: '#7A7096' },
}

const WEEK_DAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']
const GREG_MONTHS = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر']

const navBtnStyle: React.CSSProperties = {
  background: 'none', border: 'none', cursor: 'pointer',
  fontSize: 18, color: 'var(--text-muted)', lineHeight: 1,
  padding: '0 4px',
}

// ─── Clock Widget — تنظیمات از صفحه‌ی تنظیمات («ویجت ساعت») ────────────────
//
// • رزولوشن: «فقط ارتفاع» ملاک مقیاس است (fitBy='height') — کشیدن چپ/راست فقط
//   فضای افقی می‌دهد (نوارها کش می‌آیند) و ساعت/تاریخ بزرگ نمی‌شوند؛ با کشیدن
//   بالا/پایین همه‌چیز متناسب بزرگ می‌شود. هیچ جزئی بیرون نمی‌زند.
// • همه‌ی گزینه‌ها (تم/ثانیه/تاریخ/نوار سال/فرمت ۱۲-۲۴ساعته) در
//   تنظیمات → بخش «ویجت ساعت» — منبع واحد: clockSettings.ts

import { useClockSettings } from './clock/clockSettings'
import { clockStyleOf } from './clock/clockStyles'

export function ClockWidget({ habitStreak = 0 }: { habitStreak?: number } = {}) {
  const [now, setNow] = useState(() => new Date())
  const lang = useLang()
  const [cfg] = useClockSettings()
  const { format: appFormat } = useTimeFormat()

  useEffect(() => {
    // تیک ۲۵۰ms — برای چشمکِ دو نقطه و ثانیه کافی است
    const id = setInterval(() => setNow(new Date()), 250)
    return () => clearInterval(id)
  }, [])

  const shamsi = toShamsi(now)
  const use12 = (cfg.timeFormat === 'system' ? appFormat : cfg.timeFormat) === '12h'
  const h = String(use12 ? to12Hour(now.getHours()) : now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  const s = String(now.getSeconds()).padStart(2, '0')
  const meridiem = use12 ? meridiemLabel(now.getHours(), lang === 'fa') : null
  const showAnyBar = cfg.showShamsiBar || cfg.showGregorianBar
  const analog = cfg.theme === 'analog'
  const style = clockStyleOf(cfg.clockStyle)

  return (
    <div style={{      borderRadius: 18,
      // در حالت آنالوگ صفحه‌ی ساعت قهرمان است — پدینگ کمتر تا جا برای دایره بماند
      padding: analog ? '10px 18px' : '18px 24px',
      boxShadow: style.shadow ?? '0 4px 20px rgba(75,63,114,0.35)',
      color: 'white',
      display: 'flex',
      flexDirection: 'column',
      minHeight: 0,
      position: 'relative',
      overflow: 'hidden',
      height: '100%',
      boxSizing: 'border-box',
      // پس‌زمینه‌ی انتخابی کاربر — pure CSS، بدون تصویر و بدون انیمیشن
      background: style.base,
    }}>
      {/* لایه‌های تزئینی سبک انتخابی — ثابت، زیر محتوا، بی‌اثر روی چیدمان */}
      {(style.layers ?? []).map((layer, i) => (
        <div key={i} style={layer} aria-hidden="true" />
      ))}
      {/* ستون محتوا — flex:1 نه height:100%: در ارتفاع کم دقیقاً «کفِ» ویجت
          پر می‌شود نه بیرون‌زدگی */}
      <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, justifyContent: 'space-between' }}>

      {analog ? (
        // صفحه‌ی آنالوگ — قهرمان چیدمان: فضای عمودیِ آزاد مال اوست، اما هیچ‌وقت
        // از جعبه بیرون نمی‌زند (maxHeight: 100%)
        <div style={{ flex: '1 1 auto', minHeight: 0, maxHeight: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', width: '100%', overflow: 'hidden' }}>
          <AnalogClock now={now} showSeconds={cfg.showSeconds} />
        </div>
      ) : (
        // دیجیتال — ساعت قهرمان است: ردیف زمان فضای آزاد را می‌گیرد. خروجی
        // امن: در ارتفاع کم، فونت با container request کوچک می‌شود تا کل ردیف
        // («HH:MM:SS») هرگز عرضِ ویجت را نشکند و از کادر بیرون نزند.
        <div style={{
          flex: '1 1 auto', minHeight: 0, display: 'flex',
          alignItems: 'center', justifyContent: 'flex-end', gap: 10,
          overflow: 'hidden', containerType: 'inline-size',
        }}>
          <div dir="ltr" className="tabular sky-time" style={{
            fontSize: 'clamp(30px, 17cqi, 64px)', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.04em',
            display: 'flex', alignItems: 'baseline', gap: 3, justifyContent: 'flex-end',
            whiteSpace: 'nowrap', flexShrink: 1, minWidth: 0,
          }}>
            <span>{h}</span>
            <span className="sky-time-colon" style={{ opacity: parseInt(s) % 2 === 0 ? 1 : 0.4, transition: 'opacity 0.3s', fontSize: '0.85em' }}>:</span>
            <span>{m}</span>
            {cfg.showSeconds && (
              <>
                <span style={{ opacity: 0.45, fontSize: '0.85em' }}>:</span>
                <span style={{ fontSize: '0.55em', opacity: 0.45, marginLeft: 5 }}>{s}</span>
              </>
            )}
            {meridiem && (
              <span style={{
                fontSize: '0.3em', fontWeight: 700, opacity: 0.75, marginLeft: 8,
                letterSpacing: 0, whiteSpace: 'nowrap',
              }}>{meridiem}</span>
            )}
          </div>
        </div>
      )}

      {cfg.showDate && (
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, opacity: 0.9, marginBottom: 2 }}>
            {lang === 'fa'
              ? `${shamsi.dayName}، ${toPersianNum(shamsi.day)} ${shamsi.monthName} ${toPersianNum(shamsi.year)}`
              : `${enWeekdayName(now)}, ${shamsi.day} ${enShamsiMonthName(shamsi.month)} ${shamsi.year}`}
          </div>
          {/* استریک — فقط وقتی واقعاً استریک وجود دارد */}
          {habitStreak > 0 && (
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: 'rgba(242,166,90,0.2)', borderRadius: 99,
              padding: '2px 10px', fontSize: 11,
            }}>
              <span style={{ color: '#F2A65A' }}>🔥</span>
              <span style={{ opacity: 0.9 }}>{lang === 'fa'
                ? `استریک ${toPersianNum(habitStreak)} روزه`
                : `${habitStreak}-day streak`}</span>
            </div>
          )}
        </div>
      )}

      {/* نوار سال — هر تقویم جداگانه روشن/خاموش */}
      {showAnyBar && (
        <YearProgressStrip
          now={now}
          compact
          showShamsi={lang === 'fa' ? cfg.showShamsiBar : cfg.showGregorianBar}
          showGregorian={lang === 'fa' ? cfg.showGregorianBar : cfg.showShamsiBar}
        />
      )}
      </div>
    </div>
  )
}

function AnalogClock({ now, showSeconds }: { now: Date; showSeconds: boolean }) {
  const hDeg = (now.getHours() % 12) * 30 + now.getMinutes() * 0.5
  const mDeg = now.getMinutes() * 6 + now.getSeconds() * 0.1
  const sDeg = now.getSeconds() * 6
  const C = 60
  // صفحه با viewBox + preserveAspectRatio: در هر جعبه‌ای بزرگ‌ترین دایره‌ای که
  // جا می‌شود رسم می‌شود (قبلاً width/height ثابتِ ۱۲۰ توسط flex کویین له می‌شد
  // و ساعت ۱۱ پیکسلی دیده می‌شد!)
  return (
    // هندسه‌ی قطعی: SVG خودش را به «کوچک‌ترین بعدِ والد» محدود می‌کند (aspect square)
    // والد هم دقیقاً به اندازه‌ی فضای آزاد ستون است — نه بیشتر.
    <div style={{ flex: '1 1 0%', minHeight: 0, height: '100%', maxHeight: '100%', margin: '0 auto', aspectRatio: '1 / 1', maxWidth: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg
        viewBox={`0 0 ${C * 2} ${C * 2}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
      {/* صفحه */}
      <circle cx={C} cy={C} r={C - 3} fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.35)" strokeWidth={2} />
      {/* تیک‌های ساعت */}
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i * 30 - 90) * Math.PI / 180
        const x1 = C + Math.cos(a) * (C - 10), y1 = C + Math.sin(a) * (C - 10)
        const x2 = C + Math.cos(a) * (C - 4), y2 = C + Math.sin(a) * (C - 4)
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(255,255,255,0.55)" strokeWidth={i % 3 === 0 ? 2.4 : 1.2} strokeLinecap="round" />
      })}
      {/* عقربه‌ها */}
      <line x1={C} y1={C} x2={C + Math.cos((hDeg - 90) * Math.PI / 180) * (C * 0.5)} y2={C + Math.sin((hDeg - 90) * Math.PI / 180) * (C * 0.5)} stroke="white" strokeWidth={4} strokeLinecap="round" />
      <line x1={C} y1={C} x2={C + Math.cos((mDeg - 90) * Math.PI / 180) * (C * 0.74)} y2={C + Math.sin((mDeg - 90) * Math.PI / 180) * (C * 0.74)} stroke="white" strokeWidth={2.6} strokeLinecap="round" />
      {showSeconds && (
        <line x1={C} y1={C} x2={C + Math.cos((sDeg - 90) * Math.PI / 180) * (C * 0.8)} y2={C + Math.sin((sDeg - 90) * Math.PI / 180) * (C * 0.8)} stroke="#F2A65A" strokeWidth={1.4} strokeLinecap="round" />
      )}
      <circle cx={C} cy={C} r={3.2} fill="#F2A65A" />
      </svg>
    </div>
  )
}

// ─── سال امروز — پیشرفت سال بر پایه‌ی تقویم فعال (§5.x) ────────────────────────

/** محاسبه‌ی پیشرفت سال برای هر دو تقویم (شمسی و میلادی) */
function yearProgressOf(now: Date): {
  shamsi: { pct: number; dayOfYear: number; daysInYear: number; year: number }
  gregorian: { pct: number; dayOfYear: number; daysInYear: number; year: number }
} {
  const s = toShamsi(now)
  const sIsLeap = [3, 7, 11, 15, 19, 22, 26, 30].includes(s.year % 33)
  const sDays = sIsLeap ? 366 : 365
  // روزِ سال — فرمول استاندارد جلالی: ۶ ماه اول ۳۱روزه، ۵ ماه بعد ۳۰روزه، اسفند ۲۹/۲۹
  const sDoy = s.month <= 6 ? (s.month - 1) * 31 + s.day : 186 + (s.month - 7) * 30 + s.day
  const gDoy = Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()) / 86_400_000) + 1
  const gDays = (now.getFullYear() % 4 === 0 && (now.getFullYear() % 100 !== 0 || now.getFullYear() % 400 === 0)) ? 366 : 365
  return {
    shamsi: { pct: Math.round((sDoy / sDays) * 1000) / 10, dayOfYear: sDoy, daysInYear: sDays, year: s.year },
    gregorian: { pct: Math.round((gDoy / gDays) * 1000) / 10, dayOfYear: gDoy, daysInYear: gDays, year: now.getFullYear() },
  }
}

/** نوار پیشرفت «سال امروز» — هر تقویم جداگانه روشن/خاموش */
export function YearProgressStrip({ now = new Date(), compact = false, showShamsi = true, showGregorian = true }: {
  now?: Date; compact?: boolean; showShamsi?: boolean; showGregorian?: boolean
}) {
  const lang = useLang()
  const p = yearProgressOf(now)
  const fa = lang === 'fa'
  return (
    <div style={{ marginTop: compact ? 10 : 0 }}>
      {/* نوار اول — شمسی */}
      {showShamsi && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
            <span style={{ fontSize: 10.5, opacity: 0.75 }}>
              {fa ? `📅 سال ${toPersianNum(p.shamsi.year)}` : `📅 Shamsi ${p.shamsi.year}`}
            </span>
            <span className="tabular" style={{ fontSize: 10.5, opacity: 0.9, direction: 'ltr' }}>
              {fa
                ? `روز ${toPersianNum(p.shamsi.dayOfYear)} از ${toPersianNum(p.shamsi.daysInYear)} — ${toPersianNum(p.shamsi.pct)}٪`
                : `day ${p.shamsi.dayOfYear}/${p.shamsi.daysInYear} — ${p.shamsi.pct}%`}
            </span>
          </div>
          <div style={{ height: 4, borderRadius: 99, background: 'rgba(255,255,255,0.18)', overflow: 'hidden', direction: 'ltr' }}>
            <div style={{
              height: '100%', borderRadius: 99,
              width: `${p.shamsi.pct}%`,
              background: 'linear-gradient(to right, #F2A65A, #8FD3FF)',
              transition: 'width 1s ease',
            }} />
          </div>
        </>
      )}
      {/* نوار دوم — میلادی */}
      {showGregorian && (
        <div style={{ marginTop: showShamsi ? 6 : 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 3 }}>
            <span style={{ fontSize: 9.5, opacity: 0.65 }}>
              {fa ? `میلادی ${toPersianNum(p.gregorian.year)}` : `Gregorian ${p.gregorian.year}`}
            </span>
            <span className="tabular" style={{ fontSize: 9.5, opacity: 0.75, direction: 'ltr' }}>
              {fa
                ? `روز ${toPersianNum(p.gregorian.dayOfYear)} — ${toPersianNum(p.gregorian.pct)}٪`
                : `day ${p.gregorian.dayOfYear} — ${p.gregorian.pct}%`}
            </span>
          </div>
          <div style={{ height: 3, borderRadius: 99, background: 'rgba(255,255,255,0.12)', overflow: 'hidden', direction: 'ltr' }}>
            <div style={{ height: '100%', width: `${p.gregorian.pct}%`, background: 'rgba(255,255,255,0.45)' }} />
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Gradient Stat Ring (حلقه‌ی گرادیانی با شمارش انیمیشنی) ─────────────────────

function GradientRing({ value, label, from, to, size = 92 }: {
  value: number; label: string; from: string; to: string; size?: number
}) {
  const lang = useLang()
  const R = 40, VB = 92
  const CIRC = 2 * Math.PI * R
  const gid = useMemo(() => `gr-${Math.random().toString(36).slice(2, 8)}`, [])
  const [shown, setShown] = useState(0)
  const shownRef = useRef(0)
  useEffect(() => {
    // انیمیشن شمارش + پر شدن حلقه — با هر تغییر مقدار از مقدار فعلی
    let raf = 0
    const t0 = performance.now()
    const dur = 1100
    const from0 = shownRef.current
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur)
      const eased = 1 - Math.pow(1 - p, 3)
      const nv = Math.round(from0 + (value - from0) * eased)
      setShown(nv)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  shownRef.current = shown
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7, flex: 1, minWidth: 96 }}>
      <svg width={size} height={size} viewBox={`0 0 ${VB} ${VB}`} style={{ transform: 'rotate(-90deg)' }} role="img" aria-label={label}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={from} />
            <stop offset="1" stopColor={to} />
          </linearGradient>
        </defs>
        <circle cx={VB / 2} cy={VB / 2} r={R} fill="none" stroke="var(--border)" strokeWidth={7} />
        <circle
          cx={VB / 2} cy={VB / 2} r={R} fill="none" stroke={`url(#${gid})`} strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={CIRC}
          strokeDashoffset={CIRC * (1 - Math.max(0, Math.min(100, shown)) / 100)}
        />
      </svg>
      {/* عدد روی حلقه — چون svg چرخیده، بیرون آن نمایش داده می‌شود */}
      <div style={{
        marginTop: -size / 2 - 12, marginBottom: size / 2 - 26,
        fontSize: 17, fontWeight: 800, color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums',
      }}>
        {num(lang, shown)}٪
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 500, textAlign: 'center' }}>{label}</div>
    </div>
  )
}

// ─── Stats Widget ─────────────────────────────────────────────────────────────

export function StatsWidget({ doneTasks, taskTotal, habitStreak = 0, activeGoals = 0, goalProgress = 0, dailyScore = 0 }: {
  doneTasks: number; taskTotal: number;
  habitStreak?: number; activeGoals?: number; goalProgress?: number; dailyScore?: number;
}) {
  const lang = useLang()
  const taskScore = taskTotal > 0 ? Math.round((doneTasks / taskTotal) * 100) : 0
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, height: '100%', boxSizing: 'border-box' }}>
      {/* ردیف حلقه‌های گرادیانی — پیشرفت‌های واقعی امروز (الهام از gradient-stat-ring) */}
      <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'space-around', flexWrap: 'wrap' }}>
        <GradientRing value={taskScore} label={tr(lang, 'تکمیل تسک امروز', "Today's task completion")} from="#F2A65A" to="#8FD3FF" />
        <GradientRing value={dailyScore > 0 ? dailyScore * 10 : 0} label={tr(lang, 'امتیاز روز', 'Daily score')} from="#34D399" to="#22D3EE" />
        <GradientRing value={goalProgress} label={tr(lang, 'پیشرفت اهداف', 'Goal progress')} from="#A78BFA" to="#EC4899" />
      </div>
      {[
        { label: 'امتیاز امروز', value: dailyScore > 0 ? toPersianNum(dailyScore) : '—', unit: dailyScore > 0 ? '/۱۰' : '', accent: 'var(--accent-ink)' },
        { label: 'تسک‌های امروز', value: `${toPersianNum(doneTasks)}/${toPersianNum(taskTotal)}`, unit: '', accent: 'var(--spark-amber)', progress: taskScore },
        { label: 'استریک عادت', value: habitStreak > 0 ? toPersianNum(habitStreak) : '—', unit: habitStreak > 0 ? 'روز 🔥' : '', accent: 'var(--synapse-blue)' },
        { label: 'اهداف فعال', value: activeGoals > 0 ? toPersianNum(activeGoals) : '—', unit: activeGoals > 0 ? `| ${toPersianNum(goalProgress)}٪` : '', accent: 'var(--accent-ink)' },
      ].map(stat => (
        <div key={stat.label} style={{
          background: 'var(--bg-elevated)',
          borderRadius: 14, padding: '14px 16px',
          boxShadow: 'var(--shadow-sm)', border: '1px solid var(--border)',
          display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
        }}>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 5, fontWeight: 500 }}>
            {stat.label}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span className="tabular" style={{ fontSize: 24, fontWeight: 800, color: stat.accent, letterSpacing: '-0.02em' }}>
              {stat.value}
            </span>
            {stat.unit && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{stat.unit}</span>}
          </div>
          {'progress' in stat && typeof stat.progress === 'number' && (
            <div style={{ height: 3, background: 'var(--border)', borderRadius: 99, marginTop: 8, overflow: 'hidden' }}>
              <div style={{
                height: '100%', borderRadius: 99, width: `${stat.progress}%`,
                background: 'linear-gradient(to left, var(--spark-amber), var(--accent))',
                transition: 'width 0.5s ease',
              }} />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Consistency & Rhythm — هیت‌مپ ۹۰ روزه + قطبی + ریدج‌لاین ───────────────────

const RHYTHM_VIEWS = [
  { id: 'heatmap' as const, label: 'ثبات ۹۰ روزه', icon: '🔥' },
  { id: 'polar' as const, label: 'ریتم هفته', icon: '🌸' },
  { id: 'ridge' as const, label: 'پراکندگی', icon: '⛰️' },
]

export function RhythmWidget() {
  const lang = useLang()
  const { tasks } = useApp()
  const habitsCtx = useHabitsV2()
  const [view, setView] = useState<'heatmap' | 'polar' | 'ridge'>('heatmap')
  const [hover, setHover] = useState<import('../lib/insights').InsightDay | null>(null)
  const insightDays = useMemo(() => buildInsightDays({
    tasks,
    habits: habitsCtx.habits as unknown as HabitV2[],
    goals: habitsCtx.goals as unknown as GoalV2[],
    days: 90,
  }), [tasks, habitsCtx.habits, habitsCtx.goals])
  const weekdays = useMemo(() => weekdayAggregates(insightDays), [insightDays])
  const overallAvg = insightDays.length > 0
    ? Math.round(insightDays.reduce((a, d) => a + d.pct, 0) / insightDays.length)
    : 0
  const activeDays = insightDays.filter(d => d.pct > 0).length

  return (
    <Card style={{ padding: '16px 18px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>🎯 {tr(lang, 'ثبات و ریتم', 'Consistency & rhythm')}</span>
        <div style={{ display: 'flex', gap: 3, background: 'var(--bg-hover)', padding: '3px', borderRadius: 9 }}>
          {RHYTHM_VIEWS.map(v => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              style={{
                padding: '3px 10px', borderRadius: 7, border: 'none', cursor: 'pointer',
                fontSize: 10, fontFamily: 'inherit',
                background: view === v.id ? 'var(--bg-elevated)' : 'transparent',
                color: view === v.id ? 'var(--accent-ink)' : 'var(--text-muted)',
                fontWeight: view === v.id ? 700 : 400,
                boxShadow: view === v.id ? 'var(--shadow-sm)' : 'none',
              }}
            >{v.icon} {tr(lang, v.label, v.id === 'heatmap' ? '90-day heat' : v.id === 'polar' ? 'Week rhythm' : 'Spread')}</button>
          ))}
        </div>
      </div>
      {/* خلاصه‌ی بالا */}
      <div style={{ display: 'flex', gap: 14, marginBottom: 12, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {tr(lang, 'میانگین', 'Avg')}:{' '}
          <b style={{ color: overallAvg >= 60 ? '#2E7D5B' : overallAvg >= 30 ? '#C07430' : 'var(--text-primary)' }}>{num(lang, overallAvg)}٪</b>
        </span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {tr(lang, 'روزهای فعال', 'Active days')}: <b style={{ color: 'var(--text-primary)' }}>{num(lang, activeDays)}</b>/{num(lang, insightDays.length)}
        </span>
      </div>

      {view === 'heatmap' && <ConsistencyHeatmap days={insightDays} onHover={setHover} />}
      {view === 'polar' && <WeekdayPolar weekdays={weekdays} />}
      {view === 'ridge' && <WeekdayRidge weekdays={weekdays} />}

      {/* tooltip هیت‌مپ */}
      {view === 'heatmap' && hover && (
        <div style={{
          marginTop: 10, padding: '8px 12px', borderRadius: 9, fontSize: 11,
          background: 'var(--bg-hover)', border: '1px solid var(--border)',
          color: 'var(--text-secondary)', display: 'flex', gap: 10, flexWrap: 'wrap',
        }}>
          <b style={{ color: 'var(--text-primary)' }}>{hover.iso}</b>
          <span>📋 {num(lang, hover.tasksDone)}/{num(lang, hover.tasksTotal)}</span>
          <span>🔄 {num(lang, hover.habitsDone)}/{num(lang, hover.habitsTotal)}</span>
          <b style={{ color: '#6E9FFF' }}>{num(lang, hover.pct)}٪</b>
        </div>
      )}
      {view === 'polar' && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8, lineHeight: 1.7 }}>
          🌸 {tr(lang, 'هر گلبرگ یک روز هفته — شعاع = میانگین تکمیل. قوی‌ترین روز به‌صورت برجسته نشان داده می‌شود.', 'Each petal is a weekday — radius = average completion. Strongest day is highlighted.')}
        </div>
      )}
      {view === 'ridge' && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 8, lineHeight: 1.7 }}>
          ⛰️ {tr(lang, 'هر کوه توزیع عملکرد آن روز هفته در ۹۰ روز اخیر است — کوه پهن یعنی نوسان بیشتر.', 'Each ridge is that weekday\'s completion distribution over the last 90 days — a wider mountain means more variance.')}
        </div>
      )}
    </Card>
  )
}

/** هیت‌مپ ثبات — ۱۳ هفته × ۷ روز (سبک GitHub) */
function ConsistencyHeatmap({ days, onHover }: {
  days: import('../lib/insights').InsightDay[]
  onHover: (d: import('../lib/insights').InsightDay | null) => void
}) {
  const lang = useLang()
  if (days.length === 0) return null
  // ستون‌بندی هفتگی: هر ستون = یک هفته (شنبه‌محور ایرانی: ۶=شنبه آغاز ستون)
  const first = days[0]
  const offset = (first.jsDay + 1) % 7 // شنبه=0 … جمعه=6
  const columns: (import('../lib/insights').InsightDay | null)[][] = []
  let col: (import('../lib/insights').InsightDay | null)[] = Array.from({ length: offset }, () => null)
  for (const d of days) {
    col.push(d)
    if (col.length === 7) { columns.push(col); col = [] }
  }
  if (col.length > 0) { while (col.length < 7) col.push(null); columns.push(col) }

  const maxPct = Math.max(1, ...days.map(d => d.pct))
  const cellColor = (pct: number): string => {
    if (pct <= 0) return 'var(--bg-hover)'
    const t = pct / maxPct
    if (t > 0.75) return '#2E7D5B'
    if (t > 0.5) return '#4C9F77'
    if (t > 0.25) return '#7FBF9B'
    return '#B9DCC8'
  }
  const dayLabels = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']

  return (
    <div>
      <div style={{ display: 'flex', gap: 4, overflowX: 'auto', padding: 2 }}>
        {/* برچسب روزها */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
          {dayLabels.map(l => (
            <div key={l} style={{ width: 14, height: 15, fontSize: 8.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{l}</div>
          ))}
        </div>
        {columns.map((week, ci) => (
          <div key={ci} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {week.map((d, ri) => d ? (
              <div
                key={ri}
                onMouseEnter={() => onHover(d)}
                onMouseLeave={() => onHover(null)}
                style={{
                  width: 15, height: 15, borderRadius: 3.5, cursor: 'pointer',
                  background: cellColor(d.pct),
                  outline: d.isToday ? '2px solid var(--spark-amber)' : 'none',
                  outlineOffset: 0.5,
                  transition: 'transform 0.12s',
                }}
                onMouseOver={e => { (e.currentTarget as HTMLDivElement).style.transform = 'scale(1.25)' }}
                onMouseOut={e => { (e.currentTarget as HTMLDivElement).style.transform = 'scale(1)' }}
              />
            ) : (
              <div key={ri} style={{ width: 15, height: 15, borderRadius: 3.5, background: 'transparent' }} />
            ))}
          </div>
        ))}
      </div>
      {/* مقیاس رنگ */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: 9.5, color: 'var(--text-muted)' }}>
        <span>{tr(lang, 'کم', 'Less')}</span>
        {[0, 0.25, 0.5, 0.75, 1].map(t => (
          <div key={t} style={{ width: 11, height: 11, borderRadius: 3, background: t === 0 ? 'var(--bg-hover)' : cellColor(t * maxPct) }} />
        ))}
        <span>{tr(lang, 'بیشتر', 'More')}</span>
      </div>
    </div>
  )
}

/** چارت قطبی — میانگین تکمیل هر روز هفته (گلبرگ‌ها) */
function WeekdayPolar({ weekdays }: {
  weekdays: ReturnType<typeof weekdayAggregates>
}) {
  const lang = useLang()
  const [hover, setHover] = useState<number | null>(null)
  const CX = 105, CY = 105, RMAX = 92
  const maxAvg = Math.max(1, ...weekdays.map(w => w.avg))
  const bestIdx = weekdays.reduce((bi, w, i) => (w.avg > weekdays[bi].avg ? i : bi), 0)
  const pt = (frac: number, r: number): [number, number] => {
    const a = frac * Math.PI * 2 - Math.PI / 2
    return [CX + r * Math.cos(a), CY + r * Math.sin(a)]
  }
  const n = weekdays.length
  const colors = ['#6E9FFF', '#22C55E', '#F59E0B', '#EC4899', '#0EA5E9', '#14B8A6', '#A855F7']
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
      <svg width={210} height={210} viewBox="0 0 210 210" role="img" aria-label={tr(lang, 'ریتم هفته', 'Week rhythm')}>
        {[0.33, 0.66, 1].map(f => (
          <circle key={f} cx={CX} cy={CY} r={RMAX * f} fill="none" stroke="var(--border)" strokeWidth={1} opacity={0.6} />
        ))}
        {weekdays.map((w, i) => {
          const r = Math.max(4, (w.avg / maxAvg) * RMAX)
          const p0 = pt(i / n, r), p1 = pt((i + 1) / n, r)
          const large = 0
          const d = `M ${CX},${CY} L ${p0[0].toFixed(2)},${p0[1].toFixed(2)} A ${r.toFixed(2)},${r.toFixed(2)} 0 ${large} 1 ${p1[0].toFixed(2)},${p1[1].toFixed(2)} Z`
          return (
            <path
              key={w.jsDay}
              d={d}
              fill={colors[i % colors.length]}
              opacity={hover == null ? 0.82 : hover === i ? 1 : 0.3}
              stroke={i === bestIdx ? 'var(--text-primary)' : 'none'}
              strokeWidth={i === bestIdx ? 1.5 : 0}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              style={{ cursor: 'pointer', transition: 'opacity 0.15s' }}
            >
              <title>{`${w.full}: ${num(lang, w.avg)}٪ — ${num(lang, w.days)} ${tr(lang, 'روز', 'days')}`}</title>
            </path>
          )
        })}
        {/* برچسب روزها دور دایره */}
        {weekdays.map((w, i) => {
          const [x, y] = pt((i + 0.5) / n, RMAX + 11)
          return (
            <text key={w.jsDay} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fontSize={9.5} fill="var(--text-muted)" fontWeight={600}>
              {w.label}
            </text>
          )
        })}
      </svg>
      <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minWidth: 130, margin: 0, padding: 0 }}>
        {weekdays.map((w, i) => (
          <li
            key={w.jsDay}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            style={{
              display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, cursor: 'default',
              color: hover === i ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontWeight: hover === i ? 800 : i === bestIdx ? 700 : 400,
            }}
          >
            <span style={{ width: 9, height: 9, borderRadius: 3, background: colors[i % colors.length], flexShrink: 0 }} />
            <span style={{ flex: 1 }}>{w.full}{i === bestIdx ? ' ⭐' : ''}</span>
            <b style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)' }}>{num(lang, w.avg)}٪</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** ریدج‌لاین — توزیع درصد تکمیل هر روز هفته (چند کوه روی‌هم) */
function WeekdayRidge({ weekdays }: {
  weekdays: ReturnType<typeof weekdayAggregates>
}) {
  const lang = useLang()
  const W = 620, H = 300
  const PAD_L = 50, PAD_R = 14, PAD_T = 8, PAD_B = 26
  const innerW = W - PAD_L - PAD_R
  const rowH = (H - PAD_T - PAD_B) / weekdays.length
  const overlap = 2.0
  const xMin = 0, xMax = 100
  const xPos = (v: number) => PAD_L + ((v - xMin) / (xMax - xMin)) * innerW
  const points: number[] = []
  for (let v = xMin; v <= xMax; v += 2) points.push(v)
  // رنگ از آبی (کم‌انرژی) تا نارنجی (پرکار)
  const colorFor = (i: number): string => {
    const t = i / (weekdays.length - 1 || 1)
    return mixRgb([84, 128, 255], [255, 148, 82], t)
  }
  // نمونه‌ی «کوه»: اگر داده نیست، توزیع صاف پایین
  return (
    <div dir="ltr" style={{ overflow: 'hidden' }}>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr(lang, 'پراکندگی روزها', 'Weekday spread')} style={{ display: 'block' }}>
        {/* محور x */}
        {[0, 25, 50, 75, 100].map(v => (
          <text key={v} x={xPos(v)} y={H - 8} textAnchor="middle" fontSize={9} fill="var(--text-muted)">{num(lang, v)}٪</text>
        ))}
        {weekdays.map((w, i) => {
          const baseline = PAD_T + rowH * (i + 1)
          const samples = w.values.length > 0 ? w.values : [0]
          const bw = Math.max(6, Math.min(18, Math.max(4, w.values.length > 0 ? 12 : 24)))
          const density = kde(samples, points, bw)
          const maxD = Math.max(...density, 1e-9)
          const rowRise = rowH * overlap
          const topPts = points.map((v, idx) => `${xPos(v).toFixed(1)},${(baseline - (density[idx] / maxD) * rowRise).toFixed(1)}`)
          const dPath = `M ${xPos(xMin)},${baseline} L ${topPts.join(' L ')} L ${xPos(xMax)},${baseline} Z`
          const color = colorFor(i)
          return (
            <g key={w.jsDay}>
              <line x1={PAD_L} y1={baseline} x2={W - PAD_R} y2={baseline} stroke="var(--border)" strokeWidth={1} />
              <path d={dPath} fill={color} fillOpacity={0.72} stroke={color} strokeWidth={1.2} style={{ cursor: 'pointer' }}>
                <title>{`${w.full} — ${num(lang, w.avg)}٪ ${tr(lang, 'میانگین', 'avg')} · ${num(lang, w.days)} ${tr(lang, 'روز', 'days')}`}</title>
              </path>
              <text x={PAD_L - 8} y={baseline - 2} textAnchor="end" fontSize={10} fontWeight={700} fill="var(--text-secondary)">
                {w.label}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

// ─── Quote Widget ─────────────────────────────────────────────────────────────

export function QuoteWidget() {
  const lang = useLang()
  const quotes = lang === 'fa' ? motivationalQuotes : motivationalQuotesEn
  const q = quotes[new Date().getDay() % quotes.length]
  return (
    <Card style={{ padding: '14px 18px' }}>
      <div
        dir={lang === 'fa' ? 'rtl' : 'ltr'}
        style={{
          flex: 1, minHeight: 0, boxSizing: 'border-box',
          display: 'flex', alignItems: 'center',
          textAlign: alignOf(lang),
          overflow: 'hidden',
        }}
      >
        {/* فقط خود جمله — بدون برچسب؛ در هر اندازه‌ای داخل کادر می‌ماند */}
        <div style={{
          width: '100%', minWidth: 0,
          fontSize: 13, color: 'var(--text-secondary)',
          lineHeight: 1.7, fontStyle: 'italic', fontWeight: 500,
          overflow: 'hidden',
          display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical',
          overflowWrap: 'break-word', wordBreak: 'break-word',
        }}>
          {q}
        </div>
      </div>
    </Card>
  )
}

// ─── Tasks Widget ─────────────────────────────────────────────────────────────

interface TasksWidgetProps {
  tasks: { id: number; title: string; done: boolean; priority: 'high' | 'med' | 'low'; project: string; time?: string; tags?: string[]; notes?: string; dueDate?: string }[]
  onToggle: (id: number) => void
  onNavigate: (page: Page) => void
  onCapture: () => void
  isViewingToday: boolean
  /** ISO روزِ نمایش‌داده‌شده — تسک‌های همان روز فیلتر می‌شوند */
  viewDateISO: string
  /** بازکردن مودال «تسک جدید» از خودِ ویجت — روزِ پیش‌فرض را داشبورد ست می‌کند */
  onAddTask?: () => void
}

/** ISO تاریخ یک Date — بدون timezone drift */
export function isoOfDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ── انتخاب ستون‌های نمایشی ویجت کارها (ذخیره‌شده) ──
const TASK_FIELDS_KEY = 'lifeos.widget.tasks.fields'
type TaskField = 'time' | 'tags' | 'notes' | 'project'
const TASK_FIELD_LABELS: Record<TaskField, string> = {
  time: '🕐 زمان', tags: '🏷️ تگ', notes: '📝 یادداشت', project: '📁 دسته',
}

function loadTaskFields(): Record<TaskField, boolean> {
  try { return { time: true, tags: false, notes: false, project: false, ...JSON.parse(localStorage.getItem(TASK_FIELDS_KEY) || '{}') } } catch { return { time: true, tags: false, notes: false, project: false } }
}

export function TasksWidget({ tasks, onToggle, onNavigate, onCapture, isViewingToday, viewDateISO, onAddTask }: TasksWidgetProps) {
  const lang = useLang()
  const { format: timeFmt } = useTimeFormat()
  const [fields, setFields] = useState(loadTaskFields)
  const [cfgOpen, setCfgOpen] = useState(false)

  // ── فقط تسک‌های «همان روزِ نمایش‌داده‌شده» ──
  // تطبیق با dueDate دقیق. تسک‌های بدون تاریخ (مثل «فردا» یا «این هفته» که فقط
  // برچسب دارند) اینجا جایی ندارند — برای مرتب‌کردن‌شان، صفحه‌ی کارها هست.
  const dayTasks = tasks.filter(t => t.dueDate === viewDateISO)
  const doneCount = dayTasks.filter(t => t.done).length
  const dayHasDate = viewDateISO === isoOfDate(new Date())
  const toggleField = (f: TaskField) => {
    const next = { ...fields, [f]: !fields[f] }
    setFields(next)
    try { localStorage.setItem(TASK_FIELDS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  return (
    <Card today>
      <div style={{ position: 'relative' }}>
        <SectionLabel>
          📋 {tr(lang, isViewingToday ? 'تسک‌های امروز' : 'تسک‌های آن روز', isViewingToday ? "Today's tasks" : "That day's tasks")}
          {dayTasks.length > 0 && (
            <span className="tabular" style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)', marginInlineStart: 6 }}>
              {doneCount === dayTasks.length ? '✓ ' : ''}{num(lang, doneCount)}/{num(lang, dayTasks.length)}
            </span>
          )}
        </SectionLabel>
        {/* ⚙ انتخاب ستون‌های نمایشی */}
        <button
          onClick={() => setCfgOpen(o => !o)}
          title={tr(lang, 'انتخاب ستون‌های نمایشی', 'Choose visible fields')}
          style={{
            position: 'absolute', top: -2, left: 0,
            background: 'none', border: 'none', cursor: 'pointer',
            fontSize: 13, opacity: 0.55, padding: '2px 4px',
          }}
        >⚙</button>
        {cfgOpen && (
          <div style={{
            position: 'absolute', top: 22, left: 0, zIndex: 30,
            background: 'var(--bg-elevated)', border: '1px solid var(--border)',
            borderRadius: 12, padding: '8px 10px', boxShadow: 'var(--shadow)',
            display: 'flex', flexDirection: 'column', gap: 4, minWidth: 130,
          }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 2 }}>
              {tr(lang, 'ستون‌های نمایشی:', 'Visible fields:')}
            </div>
            {(Object.keys(TASK_FIELD_LABELS) as TaskField[]).map(f => (
              <label key={f} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input type="checkbox" checked={fields[f]} onChange={() => toggleField(f)} />
                {TASK_FIELD_LABELS[f]}
              </label>
            ))}
          </div>
        )}
      </div>
      {/* لیست اسکرول‌شو — فقط تسک‌های همان روز */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minHeight: 0, overflowY: 'auto', scrollbarWidth: 'thin' }}>
        {dayTasks.length === 0 && (
          <div style={{ padding: '16px 12px', textAlign: 'center' }}>
            <div style={{ fontSize: 24, marginBottom: 6 }}>📋</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
              {dayHasDate ? (
                <div>
                  {tr(lang, 'هنوز تسکی برای این روز نیست', 'No tasks for this day yet')}
                  <br />
                  {tr(lang, 'با دکمه‌ی پایین اضافه‌اش کن', 'Add one with the button below')}
                </div>
              ) : (
                <div>
                  {tr(lang, 'هنوز تسکی با تاریخِ دقیق نیست', 'No tasks with an exact date yet')}
                  <br />
                  {tr(lang, 'تسک‌های بدون تاریخ فقط در صفحه‌ی کارها دیده می‌شوند', 'Undated tasks live in the tasks page')}
                </div>
              )}
            </div>
          </div>
        )}
        {dayTasks.map(task => {
          const pColor = priorityColors[task.priority]
          return (
            <div
              key={task.id}
              onClick={() => onToggle(task.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '9px 10px', borderRadius: 10, cursor: 'pointer',
                background: task.done ? 'var(--bg-hover)' : 'transparent',
                opacity: task.done ? 0.6 : 1, transition: 'all 0.15s',
              }}
              onMouseEnter={e => { if (!task.done) (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)' }}
              onMouseLeave={e => { if (!task.done) (e.currentTarget as HTMLElement).style.background = 'transparent' }}
            >
              <div style={{
                width: 19, height: 19, borderRadius: 6, flexShrink: 0,
                border: task.done ? 'none' : '2px solid var(--border-strong)',
                background: task.done ? 'var(--spark-amber)' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.2s',
              }}>
                {task.done && <span style={{ color: 'white', fontSize: 10, fontWeight: 700 }}>✓</span>}
              </div>
              <span style={{
                flex: 1, fontSize: 13, color: 'var(--text-primary)',
                textDecoration: task.done ? 'line-through' : 'none',
                textAlign: alignOf(lang) as any,
              }}>
                {task.title}
              </span>
              {/* ستون‌های نمایشی — کاربر از ⚙ انتخاب می‌کند (پیش‌فرض: فقط زمان) */}
              {fields.time && task.time && (
                <span style={{ fontSize: 10, fontWeight: 700, color: '#6E9FFF', background: 'rgba(110,159,255,0.1)', borderRadius: 99, padding: '2px 7px', flexShrink: 0 }}>
                  🕐 {num(lang, formatTaskTime(task.time, timeFmt))}
                </span>
              )}
              {fields.tags && (task.tags?.length ?? 0) > 0 && (
                <span style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--accent-ink)', background: 'var(--accent-soft)', borderRadius: 99, padding: '2px 7px', flexShrink: 0 }}>
                  #{task.tags![0]}{(task.tags!.length > 1 ? ` +${num(lang, task.tags!.length - 1)}` : '')}
                </span>
              )}
              {fields.notes && task.notes && (
                <span title={task.notes} style={{ fontSize: 11, flexShrink: 0 }}>📝</span>
              )}
              {fields.project && (
                <span style={{
                  fontSize: 10, padding: '2px 7px', borderRadius: 99,
                  background: pColor.bg, color: pColor.text, fontWeight: 500, flexShrink: 0,
                }}>
                  {task.project}
                </span>
              )}
            </div>
          )          })}
      </div>

      {/* ── افزودن تسک از خودِ داشبورد — بدون رفتن به صفحه‌ی کارها ──
          برچسب ثابت می‌ماند؛ روزِ مقصد همان روزِ انتخاب‌شده‌ی تقویم است */}
      {onAddTask && (
        <button
          onClick={onAddTask}
          title={tr(lang, 'افزودن تسک — برای روزِ انتخاب‌شده در تقویم', 'Add a task — for the day selected in the calendar')}
          style={{
            marginTop: 8, flexShrink: 0, width: '100%',
            padding: '8px 0', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit',
            border: '1.5px dashed rgba(242,166,90,0.55)', background: 'rgba(242,166,90,0.06)',
            color: '#C07430', fontSize: 12, fontWeight: 700,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            transition: 'all 0.15s',
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'rgba(242,166,90,0.14)' }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'rgba(242,166,90,0.06)' }}
        >
          <span style={{ fontSize: 14, lineHeight: 1 }}>＋</span>
          {tr(lang, 'افزودن تسک', 'Add task')}
        </button>
      )}
    </Card>
  )
}

// ─── Mood Widget ──────────────────────────────────────────────────────────────

interface MoodWidgetProps {
  mood: number
  energy: number
  onMoodChange: (v: number) => void
  onEnergyChange: (v: number) => void
}export function MoodWidget({ mood, energy, onMoodChange, onEnergyChange }: MoodWidgetProps) {
  const lang = useLang()
  return (
    <Card style={{ padding: '10px 16px' }}>
      {/* ── سازوکار واکنش‌پذیر (مثل چارت «هفته‌ی گذشته») ──
          چارت هفته سرِ جایش می‌ماند چون محتوایش هر جعبه‌ای را «پر می‌کند».
          همین‌جا هم: ارتفاع اضافه بین دو بخش تقسیم و میله‌ها تا سقف ۴۰px
          کشیده می‌شوند؛ در ارتفاع کم هم فقط میله‌ها جمع می‌شوند (تا کف ۱۸px)،
          نه بریدن و نه بیرون‌زدگی — در ۴ ردیف گرید دقیقاً کامل جا می‌شود. */}
      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6, flexShrink: 0 }}>
        🌡️ {tr(lang, 'حس‌وحال امروز', 'Mood & Energy')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, justifyContent: 'space-evenly', gap: 6 }}>

        {[
          { label: tr(lang, 'خلق‌وخو', 'Mood'), value: mood, setter: onMoodChange, color: 'var(--accent-ink)', icon: '😊' },
          { label: tr(lang, 'انرژی', 'Energy'), value: energy, setter: onEnergyChange, color: 'var(--spark-amber)', icon: '⚡' },
        ].map(item => (
          <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: '1 1 0', minHeight: 0, justifyContent: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                {item.icon} {item.label}
              </span>
              <span style={{ fontSize: 14 }}>{moodEmoji(item.value)}</span>
            </div>
            {/* ردیف میله‌ها — کشسان: کف ۱۸px، سقف ۴۰px؛ اضافه/کمِ ارتفاع را همین می‌گیرد */}
            <div style={{ display: 'flex', gap: 3, alignItems: 'stretch', flex: '1 1 auto', minHeight: 18, maxHeight: 40 }}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                <div
                  key={n}
                  onClick={() => item.setter(n)}
                  title={`${item.label}: ${num(lang, n)}/${lang === 'fa' ? '۱۰' : '10'}`}
                  style={{
                    flex: 1, alignSelf: 'stretch', borderRadius: 5, cursor: 'pointer',
                    background: n <= item.value
                      ? `color-mix(in srgb, ${item.color} ${Math.round(45 + (n / 10) * 55)}%, transparent)`
                      : 'var(--border)',
                    transition: 'all 0.15s',
                    transform: n === item.value ? 'scaleY(1.12)' : 'scaleY(1)',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--text-muted)', flexShrink: 0 }}>
              <span>{tr(lang, 'کم', 'Low')}</span>
              <span className="tabular" style={{ fontWeight: 700, color: item.color }}>
                {num(lang, item.value)}/{lang === 'fa' ? '۱۰' : '10'}
              </span>
              <span>{tr(lang, 'زیاد', 'High')}</span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

// ─── Calendar Widget ──────────────────────────────────────────────────────────

interface CalendarWidgetProps {
  selectedDate: Date
  onSelectDate: (d: Date) => void
}

export function CalendarWidget({ selectedDate, onSelectDate, personalDates = [] }: CalendarWidgetProps & { personalDates?: { id: string; date: string; icon: string; title: string; type: string }[] }) {
  const [viewDate, setViewDate] = useState(new Date())
  const [mode, setMode] = useState<'shamsi' | 'gregorian'>('shamsi')
  const [selectedDayDetail, setSelectedDayDetail] = useState<number | null>(null)

  // ── سوییچ شمسی/میلادی → نمای ماه مستقیماً از «روز انتخاب‌شده» ساخته می‌شود ──
  // قبلاً ماهِ نمای فعلی دست‌نخورده می‌ماند و فقط «برچسب‌ها» عوض می‌شد؛ نتیجه:
  // با وجود انتخاب بودن امروز، تقویم ماه دیگری را نشان می‌داد و کاربر گم می‌شد.
  // حالا معادله‌ی تبدیل همیشه از خودِ selectedDate محاسبه می‌شود:
  //   شمسی → ماه شمسیِ همان روز | میلادی → ماه میلادیِ همان روز
  const switchMode = (next: 'shamsi' | 'gregorian') => {
    setMode(next)
    setViewDate(new Date(selectedDate))
    setSelectedDayDetail(null)
  }
  const lang = useLang()
  const today = new Date()
  const todayShamsi = toShamsi(today)
  const viewShamsi = toShamsi(viewDate)

  // ── مناسبت‌های ماهِ «نمایش‌داده‌شده» — مستقل از روز انتخاب‌شده ──
  // با جابه‌جایی بین ماه‌ها فوراً از ذخیره‌ی سالانه می‌آیند (آفلاین-اول)؛
  // اگر همگام‌سازی پس‌زمینه داده‌ی تازه بیاورد، خودکار رندر می‌شود.
  const [monthEventsData, setMonthEventsData] = useState<MonthEvents>({ events: [], source: 'offline', fetchedAt: 0 })
  useEffect(() => {
    let cancelled = false
    const load = () => {
      getMonthEvents(viewShamsi.year, viewShamsi.month).then(me => {
        if (!cancelled) setMonthEventsData(me)
      }).catch(() => { /* keep previous */ })
    }
    load()
    const unsubscribe = onCalendarEventsUpdated(load)
    return () => { cancelled = true; unsubscribe() }
  }, [viewShamsi.year, viewShamsi.month])

  const year = viewShamsi.year
  const month = viewShamsi.month
  const totalDays = shamsiMonthDays(year, month)
  const startWeekDay = shamsiMonthStartWeekDay(year, month)

  const gYear = viewDate.getFullYear()
  const gMonth = viewDate.getMonth()

  // نقشه‌ی مناسبت‌ها — کلید بر اساس حالت فعال:
  //   شمسی → کلید = روز شمسی | میلادی → کلید = روز میلادیِ «دقیق» همان مناسبت
  // (قبلاً در حالت میلادی هم روزِ شمسی به‌عنوان کلید به‌کار می‌رفت و مناسبت‌ها
  //  روی روزهای اشتباه می‌نشستند)
  const monthEvents: Map<number, CalEvent[]> = (() => {
    const map = new Map<number, CalEvent[]>()
    const push = (day: number, ev: CalEvent) => {
      const arr = map.get(day) ?? []
      arr.push(ev)
      map.set(day, arr)
    }
    for (const ev of monthEventsData.events ?? []) {
      if (ev.jy !== viewShamsi.year || ev.jm !== viewShamsi.month) continue
      if (mode === 'shamsi') {
        push(ev.jd, ev)
      } else {
        const g = toGregorian(ev.jy, ev.jm, ev.jd)
        if (g.gy === gYear && g.gm - 1 === gMonth) push(g.gd, ev)
      }
    }
    return map
  })()
  const eventsSource = monthEventsData.source

  const gTotalDays = new Date(gYear, gMonth + 1, 0).getDate()
  const gStartWeekDay = (new Date(gYear, gMonth, 1).getDay() + 1) % 7

  const cells: (number | null)[] = mode === 'shamsi'
    ? [
        ...Array(startWeekDay).fill(null),
        ...Array.from({ length: totalDays }, (_, i) => i + 1),
      ]
    : [
        ...Array(gStartWeekDay).fill(null),
        ...Array.from({ length: gTotalDays }, (_, i) => i + 1),
      ]
  while (cells.length % 7 !== 0) cells.push(null)

  const selShamsi = toShamsi(selectedDate)
  const isToday = (d: number) =>
    mode === 'shamsi'
      ? d === todayShamsi.day && month === todayShamsi.month && year === todayShamsi.year
      : d === today.getDate() && gMonth === today.getMonth() && gYear === today.getFullYear()
  const isSelected = (d: number) =>
    mode === 'shamsi'
      ? d === selShamsi.day && month === selShamsi.month && year === selShamsi.year
      : d === selectedDate.getDate() && gMonth === selectedDate.getMonth() && gYear === selectedDate.getFullYear()
  // «امروز انتخاب است؟» — مستقل از تقویم فعال، با مقایسه‌ی دقیق تاریخ میلادی
  // (قبلاً روز شمسیِ امروز با موقعیت فعلی مقایسه می‌شد و در حالت میلادی
  //  نتیجه‌ی اشتباه می‌داد — نوار «بازگشت به امروز» برای خودِ امروز هم ظاهر می‌شد)
  const isViewingToday = () =>
    selectedDate.getFullYear() === today.getFullYear()
    && selectedDate.getMonth() === today.getMonth()
    && selectedDate.getDate() === today.getDate()

  const prevMonth = () => {
    const d = new Date(viewDate)
    d.setMonth(d.getMonth() - 1)
    setViewDate(d)
  }
  // رفتن به ماه‌های آینده آزاد است (فقط برای مشاهده) — محدود به ۲۴ ماه بعد
  const canGoNext = (() => {
    const d = new Date(viewDate)
    d.setMonth(d.getMonth() + 1)
    const limit = new Date(today)
    limit.setMonth(limit.getMonth() + 24)
    return d <= limit
  })()
  const nextMonth = () => {
    if (!canGoNext) return
    const d = new Date(viewDate)
    d.setMonth(d.getMonth() + 1)
    setViewDate(d)
  }

  // انتخاب روز با تبدیل دقیق شمسی→میلادی (بدون خطای تقریبی روزهای ماه‌های ۳۱/۲۹روزه)
  const handleSelectDay = (day: number) => {
    if (mode === 'shamsi') {
      const g = toGregorian(year, month, day)
      onSelectDate(new Date(g.gy, g.gm - 1, g.gd))
    } else {
      onSelectDate(new Date(gYear, gMonth, day))
    }
  }

  return (
    <Card style={{ padding: '16px 18px' }}>
      <SectionLabel>📅 {tr(lang, 'تقویم', 'Calendar')}</SectionLabel>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {/* ── نوار برجسته‌ی «امروز» — همیشه پیدا و قابل‌کلیک ── */}
        <button
          onClick={() => { setViewDate(new Date()); onSelectDate(today); setSelectedDayDetail(null) }}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, width: '100%',
            padding: '9px 12px', marginBottom: 10,
            borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit',
            background: 'linear-gradient(135deg, rgba(242,166,90,0.16), rgba(75,63,114,0.16))',
            border: '1.5px solid rgba(242,166,90,0.45)',
            boxShadow: '0 2px 10px rgba(242,166,90,0.12)',
            textAlign: alignOf(lang) as any,
          }}
        >
          <span style={{
            width: 30, height: 30, borderRadius: 9, flexShrink: 0,
            background: 'linear-gradient(135deg, #F2A65A, #C07430)',
            color: 'white', fontSize: 14, fontWeight: 800,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>{num(lang, todayShamsi.day)}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 12.5, fontWeight: 800, color: 'var(--text-primary)' }}>
              {tr(lang, 'امروز', 'Today')} · {lang === 'fa'
                ? `${todayShamsi.dayName} ${num(lang, todayShamsi.day)} ${todayShamsi.monthName} ${num(lang, todayShamsi.year)}`
                : `${enWeekdayName(today)}، ${todayShamsi.day} ${enShamsiMonthName(todayShamsi.month)} ${todayShamsi.year}`}
            </span>
            <span style={{ display: 'block', fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
              {tr(lang, 'برای رفتن به امروز بزنید', 'Tap to jump to today')}
            </span>
          </span>
        </button>

        {/* Shamsi / Gregorian toggle */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 10 }}>
          {([['shamsi', tr(lang, 'شمسی', 'Solar')], ['gregorian', tr(lang, 'میلادی', 'Gregorian')]] as const).map(([id, label]) => (
            <button
              key={id}
              onClick={() => switchMode(id)}
              style={{
                padding: '3px 12px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
                fontSize: 10.5, fontWeight: 600, border: '1.5px solid',
                borderColor: mode === id ? 'var(--accent)' : 'var(--border)',
                background: mode === id ? 'var(--accent)' : 'transparent',
                color: mode === id ? 'white' : 'var(--text-muted)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Month header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <button onClick={prevMonth} style={navBtnStyle}>›</button>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
            {mode === 'shamsi'
              ? (lang === 'fa'
                ? `${viewShamsi.monthName} ${num(lang, year)}`
                : `${enShamsiMonthName(month)} ${year}`)
              : (lang === 'fa'
                ? `${GREG_MONTHS[gMonth]} ${num(lang, gYear)}`
                : `${EN_GREG_MONTHS[gMonth]} ${gYear}`)}
          </span>
          <button
            onClick={nextMonth}
            style={{ ...navBtnStyle, opacity: canGoNext ? 1 : 0.3, cursor: canGoNext ? 'pointer' : 'default' }}
          >‹</button>
        </div>

        {/* Week day headers */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, marginBottom: 5 }}>
          {(lang === 'fa' ? WEEK_DAYS : EN_WEEK_DAYS_SHORT).map((d, di) => (
            <div key={di} style={{ textAlign: 'center', fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 700 }}>
              {d}
            </div>
          ))}
        </div>

        {/* Day cells — اعداد بزرگ و کلیک راحت */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gridTemplateRows: `repeat(${cells.length / 7}, minmax(30px, 1fr))`, gap: 3, flex: 1, minHeight: 0 }}>
          {cells.map((day, i) => {
            if (!day) return <div key={i} />
            const isT = isToday(day)
            const isSel = isSelected(day)
            // گذشته/آینده با مقایسه‌ی دقیق تاریخ (نه محاسبه‌ی تقریبی روزهای ماه)
            const cellDate = mode === 'shamsi'
              ? (() => { const g = toGregorian(year, month, day); return new Date(g.gy, g.gm - 1, g.gd) })()
              : new Date(gYear, gMonth, day)
            const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate())
            const isPast = !isT && cellDate < todayMid

            // Check for personal dates on this day
            const dayEvents = personalDates.filter(pd => {
              if (!pd.date) return false
              const pdDate = new Date(pd.date)
              if (mode === 'shamsi') {
                const pdShamsi = toShamsi(pdDate)
                return pdShamsi.day === day && pdShamsi.month === month && pdShamsi.year === year
              }
              return pdDate.getDate() === day && pdDate.getMonth() === gMonth && pdDate.getFullYear() === gYear
            })
            const hasEvents = dayEvents.length > 0
            const dayCalEvents = monthEvents.get(day) ?? []
            const isHoliday = dayCalEvents.some(ev => ev.holiday)
            const isDetailOpen = selectedDayDetail === day

            return (
              <button
                key={i}
                onClick={() => { handleSelectDay(day); setSelectedDayDetail(isDetailOpen ? null : day) }}
                style={{
                  width: '100%',
                  minHeight: 30,
                  borderRadius: 8,
                  border: isT ? '1.5px solid var(--spark-amber)' : isDetailOpen ? '1.5px solid var(--synapse-blue)' : '1px solid transparent',
                  cursor: 'pointer',
                  fontSize: 13,
                  background: isSel
                    ? 'linear-gradient(135deg, var(--synapse-blue), var(--spark-amber))'
                    : isT
                    ? 'rgba(242,166,90,0.18)'
                    : isDetailOpen
                    ? 'var(--bg-hover)'
                    : 'transparent',
                  color: isSel ? 'white' : isHoliday ? '#e05252' : isT ? 'var(--spark-amber)' : isPast ? 'var(--text-primary)' : 'var(--text-muted)',
                  fontWeight: isSel || isT ? 800 : isHoliday ? 700 : 500,
                  opacity: 1,
                  transition: 'all 0.1s',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: 1, position: 'relative',
                  boxShadow: isT ? '0 2px 8px rgba(242,166,90,0.25)' : 'none',
                }}
                // هاور و بازگردانی دقیق رنگ — دیگر رنگ کلیک‌قبلی خراب نمی‌ماند
                onMouseEnter={e => {
                  if (!isSel) (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'
                }}
                onMouseLeave={e => {
                  ;(e.currentTarget as HTMLElement).style.background = isSel
                    ? 'linear-gradient(135deg, var(--synapse-blue), var(--spark-amber))'
                    : isT
                    ? 'rgba(242,166,90,0.18)'
                    : isDetailOpen
                    ? 'var(--bg-hover)'
                    : 'transparent'
                }}
              >
                <span>{num(lang, day)}</span>
                {(hasEvents || dayCalEvents.length > 0) && !isSel && (
                  <div style={{ display: 'flex', gap: 1 }}>
                    {dayCalEvents.slice(0, 2).map((ev, ei) => (
                      <span key={ei} style={{
                        width: 4, height: 4, borderRadius: '50%', lineHeight: 1,
                        background: ev.holiday ? '#e05252' : 'var(--spark-amber)',
                      }} />
                    ))}
                    {hasEvents && dayEvents.slice(0, 2).map((ev, ei) => (
                      <span key={`p${ei}`} style={{ fontSize: 8, lineHeight: 1 }}>{ev.icon}</span>
                    ))}
                  </div>
                )}
              </button>
            )
          })}
        </div>

        {/* Day Details Panel — فقط رویدادهای شخصیِ روز؛ مناسبت‌های عمومی
            در نوار «مناسبت‌های این ماه» پایین ویجت دیده می‌شوند */}
        {selectedDayDetail != null && (() => {
          const dayEvents = personalDates.filter(pd => {
            if (!pd.date) return false
            const pdDate = new Date(pd.date)
            if (mode === 'shamsi') {
              const pdShamsi = toShamsi(pdDate)
              return pdShamsi.day === selectedDayDetail && pdShamsi.month === month && pdShamsi.year === year
            }
            return pdDate.getDate() === selectedDayDetail && pdDate.getMonth() === gMonth && pdDate.getFullYear() === gYear
          })
          if (dayEvents.length === 0) return null
          return (
            <div style={{
              marginTop: 8, padding: '8px 10px', borderRadius: 10,
              background: 'rgba(110,159,255,0.08)', border: '1px solid rgba(110,159,255,0.18)',
            }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
                {tr(lang, 'رویدادهای', 'Events of')} {num(lang, selectedDayDetail)} {lang === 'fa' ? viewShamsi.monthName : enShamsiMonthName(month)}
              </div>
              {dayEvents.map(ev => (
                <div key={ev.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0' }}>
                  <span style={{ fontSize: 13 }}>{ev.icon}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{ev.title}</span>
                </div>
              ))}
            </div>
          )
        })()}

        {/* انتخابِ روزِ دیگر از تقویم — برگشت به امروز از نوار «امروز» بالای ویجت */}

        {/* ── نوار مناسبت‌های ماه — کم‌ارتفاع، بدون افزایش سایز ویجت ── */}
        {(() => {
          const all = [...monthEvents.entries()]
            .flatMap(([d, evs]) => evs.map(ev => ({ d, ...ev })))
            .sort((a, b) => a.d - b.d)
          if (all.length === 0) return null
          return (
            <div style={{
              marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--border)',
              minHeight: 0, flexShrink: 1, overflow: 'hidden',
            }}>
              <div style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 3 }}>
                📌 {tr(lang, 'مناسبت‌های این ماه', 'This month\'s occasions')}
              </div>
              <div style={{ maxHeight: 42, overflowY: 'auto', scrollbarWidth: 'thin' }}>
                {all.slice(0, 24).map((ev, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'baseline', gap: 5, padding: '1px 0' }}>
                    <span style={{
                      fontSize: 9.5, fontWeight: 800, flexShrink: 0, minWidth: 16,
                      color: ev.holiday ? '#e05252' : '#6E9FFF',
                      textAlign: 'center',
                    }}>{num(lang, ev.d)}</span>
                    <span style={{
                      fontSize: 10, lineHeight: 1.5,
                      color: ev.holiday ? '#e05252' : 'var(--text-secondary)',
                      fontWeight: ev.holiday ? 600 : 400,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>{ev.title}</span>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}

        {/* منبع داده‌ی مناسبت‌ها — یک خط خیلی جمع‌وجور */}
        <div style={{
          marginTop: 5, display: 'flex', alignItems: 'center', gap: 4,
          fontSize: 9, color: 'var(--text-muted)', flexShrink: 0,
        }}>
          <span style={{
            width: 5, height: 5, borderRadius: '50%', flexShrink: 0,
            background: eventsSource === 'timeir' ? '#4CAF7D' : eventsSource.startsWith('cache') ? '#F2A65A' : '#9a90b8',
          }} />
          {{
            timeir: 'مناسبت‌ها از time.ir (به‌روز)',
            'cache-timeir': 'مناسبت‌ها از آخرین دریافت time.ir',
            'cache-builtin': 'مناسبت‌ها — داده‌ی ذخیره‌شده',
            builtin: 'مناسبت‌های آفلاین (قمری ≈ تقریبی)',
            offline: 'مناسبت‌های آفلاین (قمری ≈ تقریبی)',
          }[eventsSource] ?? 'مناسبت‌های محلی'}
        </div>
      </div>
    </Card>
  )
}

/** نام روز شمسی از ISO — برای سرصفحه‌ی «عادت‌های روزِ منتخب» */
function shamsiDayNameOf(iso: string): string {
  try {
    const d = new Date(iso + 'T12:00:00')
    return toShamsi(d).dayName || iso
  } catch { return iso }
}

// ─── Habits Widget ────────────────────────────────────────────────────────────

interface HabitsWidgetProps {
  habits: {
    id: number; title: string; done: boolean; icon: string; streak?: number
    kind?: 'simple' | 'timed' | 'numeric' | 'progressive'
    targetMinutes?: number; targetValue?: number; unit?: string; color?: string
    progressive?: import('../lib/habit-utils').ProgressiveConfig
    history?: Record<string, boolean | number>
  }[]
  onToggle: (id: number) => void
  onSetNumeric: (id: number, v: number) => void
  onNavigate: (page: Page) => void
  /** روزِ انتخاب‌شده‌ی تقویم داشبورد — تیک/تپ روی همین روز ثبت می‌شود */
  viewDateISO?: string
  isToday?: boolean
}

export function HabitsWidget({ habits, onToggle, onSetNumeric, onNavigate, viewDateISO, isToday = true }: HabitsWidgetProps) {
  void onSetNumeric
  const lang = useLang()
  // ── روزِ هدف = روزِ انتخاب‌شده‌ی تقویم داشبورد ──
  // مثل ویجت تسک‌ها: انتخاب هر روز از تقویم → عادت‌های همان روز دیده و تیک می‌خورد.
  // همه‌ی نوشتن‌ها از مسیر مشترک writeLog v2 انجام می‌شود — صفحه‌ی عادت‌ها هم زنده به‌روز می‌شود.
  const viewDayStr = viewDateISO || todayKey()
  const doneCount = habits.reduce((n, h) => {
    const v2h = h as unknown as import('../lib/habits-v2/model').HabitV2
    if (v2h.daily_logs || v2h.advanced_mode) {
      // مثل صفحه‌ی عادت‌ها: هدف v2 (زیرهدف فعال هدف پیشرفته یا چله‌ی جدول) — بدون goals هم دقیق
      return n + (habitStateOfDay(v2h, viewDayStr, undefined).quality === 'complete' ? 1 : 0)
    }
    return n + ((isToday ? h.done : !!h.history?.[viewDayStr]) ? 1 : 0)
  }, 0)
  // عادت زمانی در حال اجرا — استور سراسری (در همه‌ی صفحات ادامه می‌یابد)
  useHabitTimerTick()
  const timerState = getHabitTimer()
  const remainingMs = habitTimerRemainingMs()
  const colors = loadQualityColors()
  // عادت‌های v2 با مسیر writeLog مشترک — ویجت مثل صفحه‌ی عادت‌ها لاگ می‌نویسد
  const { setHabits: v2SetHabits, setGoals: v2SetGoals, goals: v2Goals } = useHabitsV2()
  const v2Setters = { setHabits: v2SetHabits as unknown as React.Dispatch<React.SetStateAction<import('../lib/habits-v2/model').HabitV2[]>>, setGoals: v2SetGoals as unknown as React.Dispatch<React.SetStateAction<import('../lib/habits-v2/model').GoalV2[]>> }
  // تایمر همیشه روی «امروز» ثبت می‌کند — فقط در نمای امروز فعال است
  const todayKeyStr = todayKey()
  const effectiveDay = isToday ? todayKeyStr : viewDayStr

  const habitMinutesToday = (habitId: any): number => {
    try {
      return (JSON.parse(localStorage.getItem('lifeos.focus') || '[]') as any[])
        .filter(s => s.habitId != null && String(s.habitId) === String(habitId) && s.dateKey === todayKeyStr)
        .reduce((n, s) => n + (s.minutes || 0), 0)
    } catch { return 0 }
  }

  // 📊 پیشرفت واقعی امروز برای نوار پایین ویجت — کامل=۱، ناقص=۰.۵، اضطراری=۰.۲۵ (§5)
  // عادت پیشرفته هم با همین وزن‌ها می‌شمارد؛ جلسه‌ی زنده‌ی تایمر هم لحظه‌ای اضافه می‌شود.
  // (بدون useMemo — هر تیک ۲۵۰ms تایمر دوباره حساب می‌شود تا نوار زنده بماند)
  const dayProgress = (() => {
    const rows = habits as unknown as import('../lib/habits-v2/model').HabitV2[]
    if (rows.length === 0) return 0
    const total = rows.reduce((sum, rh) => {
      const isV2h = !!(rh.daily_logs || rh.advanced_mode)
      const stq = isV2h ? habitStateOfDay(rh, effectiveDay, v2Goals) : null
      const q = stq ? stq.quality : ((rh as any).done ? 'complete' : 'empty') as 'complete' | 'empty'
      const tgt = Math.max(1e-9, habitDailyTarget(rh))
      const wUnits = q === 'complete' ? 1 : q === 'incomplete' ? 0.5 : q === 'emergency' ? 0.25 : 0
      let liveMin = 0
      if (isV2h && stq && q !== 'complete' && rh.type === 'timer' && timerState
        && String(timerState.habitId) === String(rh.id) && timerState.pausedRemainingMs == null) {
        liveMin = Math.max(0, tgt - Math.max(0, (timerState.endAt ?? 0) - Date.now()) / 60_000)
      }
      return sum + Math.min(1, (wUnits + liveMin / tgt))
    }, 0)
    return total / rows.length
  })()

  return (
    <Card>
      <SectionLabel>
        🔄 {isToday
          ? tr(lang, 'عادت‌های امروز', "Today's habits")
          : tr(lang, `عادت‌های ${shamsiDayNameOf(viewDayStr)}`, `Habits — ${viewDayStr}`)}
      </SectionLabel>
      {/* لیست اسکرول‌شو — با هر تعداد عادت، در همان ویجت دیده می‌شود */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: 1, minHeight: 0, overflowY: 'auto', scrollbarWidth: 'thin' }}>
        {habits.length === 0 && (
          <div style={{ padding: '16px 12px', textAlign: 'center' }}>
            <div style={{ fontSize: 24, marginBottom: 6 }}>🔄</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
              {tr(lang, 'هنوز عادتی ثبت نشده', 'No habits yet')}<br />{tr(lang, 'از بخش عادت‌ها شروع کنید', 'Start from the habits page')}
            </div>
          </div>
        )}
        {habits.map(h => {
          const isTimed = h.kind === 'timed'
          const isNumericLike = h.kind === 'numeric' || h.kind === 'progressive'
          const timerRunning = !!timerState && String(timerState.habitId) === String(h.id)
          const timerPaused = timerRunning && timerState!.pausedRemainingMs != null
          // v2 — وضعیت از daily_logs / زیرهدف فعال (همه‌ی انواع)
          const v2h = h as unknown as import('../lib/habits-v2/model').HabitV2
          const isV2 = !!(v2h.daily_logs || v2h.advanced_mode)
          const v2st = isV2 ? habitStateOfDay(v2h, effectiveDay, v2Goals) : null
          const v2Target = isV2 && v2h ? habitDailyTarget(v2h) : 0
          // v2 زمانی: دقیقه‌های امروز از DailyLog (نه از focus sessions)
          const isV2Timed = isV2 && v2h.type === 'timer'
          void habitMinutesToday // شمارنده‌ی دقیقه حذف شد — وضعیت با نوار/تیک دیده می‌شود
          const target = (isV2 && v2h.type === 'timer' ? (v2h.target_minutes ?? 15) : (h.targetMinutes || 15))
          const numVal = typeof h.history?.[effectiveDay] === 'number' ? (h.history[effectiveDay] as number) : 0
          const numTarget = Math.max(1, h.targetValue || 1)
          // ⏱ زمان باقی‌مانده‌ی «همین عادت» — نه تایمر سراسری دیگر (باگ دو ردیف با هم بودن)
          const remainingForThisHabit = timerRunning && !timerPaused && timerState?.endAt != null
            ? Math.max(0, timerState.endAt - Date.now())
            : (timerRunning ? (timerState?.pausedRemainingMs ?? 0) : 0)
          const htSec = Math.ceil(remainingForThisHabit / 1000)
          const htMm = String(Math.floor(htSec / 60)).padStart(2, '0')
          const htSs = String(htSec % 60).padStart(2, '0')
          // ✅ یک نبار واحد (همگام): پیشرفت جلسه‌ی زنده (حتی در مکث) روی نوار
          // مقدار سوار می‌شود؛ بعد از پایان چون DailyLog ثبت شده، نوار می‌ماند
          const sessionFrac = timerRunning
            ? Math.min(1, Math.max(0, ((v2Target || target) * 60_000 - remainingForThisHabit) / Math.max(60_000, (v2Target || target) * 60_000)))
            : 0
          const liveTimerFrac = sessionFrac
          const rowDone = isV2 && v2st ? v2st.quality === 'complete' : h.done
          return (
          <div
            key={h.id}
            onClick={() => {
              // v2 تیکی: تپ روی خود ردیف = تیک «انجام شد» (حالت ساده)
              if (isV2 && v2h.type === 'boolean') {
                tapQuality(v2Setters, v2h, effectiveDay, v2st!.quality === 'complete' ? 'empty' : 'complete', v2Goals)
                return
              }
              if (!isTimed && !isNumericLike) onToggle(h.id)
            }}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 10px', borderRadius: 10, cursor: isTimed || isNumericLike ? 'default' : 'pointer',
              background: rowDone ? 'rgba(242,166,90,0.07)' : 'var(--bg-hover)',
              border: rowDone ? '1px solid rgba(242,166,90,0.18)' : '1px solid transparent',
              transition: 'all 0.2s',
            }}
          >
            <span style={{ fontSize: 17, flexShrink: 0 }}>{h.icon}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontSize: 12, fontWeight: 500, color: 'var(--text-primary)',
                textDecoration: rowDone ? 'line-through' : 'none', opacity: rowDone ? 0.65 : 1,
                textAlign: alignOf(lang) as any,
              }}>
                {h.title}
                {/* ⏱ عادت زمانی v2: شمارنده‌ی ۱/۱۰ حذف — تایمر یک‌باره پر می‌شود؛ وضعیت با نوار و تیک دیده می‌شود */}
                {isV2 && v2h.type === 'counter' && (
                  <span style={{ fontSize: 9.5, color: h.color || '#6E9FFF', marginInlineStart: 5 }}>
                    # {num(lang, v2st!.value)}/{num(lang, v2Target)} {h.unit || ''}
                  </span>
                )}
              </div>
              {/* ✅ نوار برای «همه‌ی» عادت‌های v2 — پیشرفته هم — همگام با صفحه‌ی عادت‌ها:
                  روز کامل = نوار کامل با رنگ کامل (حتی اگر مقدار ثبت‌شده کمتر از هدف باشد) */}
              {isV2 && (
                <div style={{ height: 4, borderRadius: 99, background: 'var(--border)', overflow: 'hidden', direction: 'ltr', marginTop: 4 }}>
                  <div style={{
                    height: '100%', borderRadius: 99,
                    width: v2st!.quality === 'complete'
                      ? '100%'
                      : `${Math.min(1, (v2st!.value / Math.max(1e-9, v2Target)) + liveTimerFrac) * 100}%`,
                    background: timerRunning && !timerPaused ? '#6E9FFF' : v2st!.quality === 'complete' ? qualityColor('complete', colors, v2h) : (h.color || '#6E9FFF'),
                    transition: 'width 0.25s linear',
                  }} />
                </div>
              )}
            </div>
            {/* ⬅️ ترتیب کنترل‌ها مثل صفحه‌ی عادت‌ها: کنترل تایمر/عددی اول (سمت راست)،
                تیک/تپ آخرین کنترل = دقیقاً سمت چپ ردیف — هر دو ویجت یک شکل می‌شوند */}
            {/* v2 — کنترل عددی (±) مستقیم از ویجت */}
            {isV2 && v2h.type === 'counter' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                <button
                  onClick={e => { e.stopPropagation(); setValue(v2Setters, v2h, effectiveDay, Math.max(0, v2st!.value - 1), undefined, v2Goals) }}
                  title="−۱"
                  style={{
                    width: 20, height: 20, borderRadius: 6, cursor: 'pointer', flexShrink: 0,
                    border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-muted)', fontSize: 9,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >−</button>
                <button
                  onClick={e => { e.stopPropagation(); setValue(v2Setters, v2h, effectiveDay, v2st!.value + 1, undefined, v2Goals) }}
                  title="+۱"
                  style={{
                    width: 20, height: 20, borderRadius: 6, cursor: 'pointer', flexShrink: 0,
                    border: `1px solid ${h.color || '#6E9FFF'}`, background: 'transparent', color: h.color || '#6E9FFF', fontSize: 9,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >+</button>
              </div>
            )}
            {/* کنترل عادت زمانی — بعد از تیک (شروع/مکث/پایان) — v2 هم */}
            {/* بعد از تکمیل روز (کامل)، تایمر مخفی می‌شود؛ با برداشتن تیک برمی‌گردد */}
            {/* تایمر همیشه روی امروز لاگ می‌کند — فقط در نمای امروز نمایش داده می‌شود */}
            {isToday && (isTimed || isV2Timed) && timerRunning && rowDone !== true && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                <span className="tabular" style={{ fontSize: 11.5, fontWeight: 800, direction: 'ltr', color: timerPaused ? 'var(--text-muted)' : 'var(--synapse-blue)', fontVariantNumeric: 'tabular-nums' }}>
                  {htMm}:{htSs}
                </span>
                <button
                  onClick={e => { e.stopPropagation(); timerPaused ? resumeHabitTimer() : pauseHabitTimer() }}
                  title={timerPaused ? 'ادامه' : 'مکث'}
                  style={{
                    width: 22, height: 22, borderRadius: 6, cursor: 'pointer', flexShrink: 0,
                    border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-muted)', fontSize: 8,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {timerPaused ? '▶' : '⏸'}
                </button>
                <button
                  onClick={e => { e.stopPropagation(); stopHabitTimerGlobal(true) }}
                  title="پایان و ثبت"
                  style={{
                    width: 22, height: 22, borderRadius: 6, cursor: 'pointer', flexShrink: 0,
                    border: '1px solid #E05A5A', background: 'transparent', color: '#E05A5A', fontSize: 8,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  ⏹
                </button>
              </div>
            )}
            {isToday && (isTimed || isV2Timed) && !timerRunning && rowDone !== true && (
              <button
                onClick={e => { e.stopPropagation(); startHabitTimerGlobal(h.id, v2Target || target, h.title) }}
                title={`شروع تایمر ${target} دقیقه‌ای`}
                style={{
                  padding: '3px 10px', borderRadius: 99, cursor: 'pointer', flexShrink: 0,
                  border: '1.5px solid #6E9FFF', background: 'rgba(110,159,255,0.1)',
                  color: '#6E9FFF', fontSize: 10.5, fontWeight: 700, fontFamily: 'inherit',
                }}
              >
                ▶ {num(lang, target)}′
              </button>
            )}
            {/* v2 — تپ چرخشی کیفیت برای همه‌ی انواع (§8) — آخرین کنترل = دقیقاً سمت چپ */}
            {isV2 && (
              <div style={{ flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                <CycleTap
                  state={v2st!.quality}
                  colors={{
                    complete: qualityColor('complete', colors, v2h),
                    incomplete: qualityColor('incomplete', colors, v2h),
                    emergency: qualityColor('emergency', colors, v2h),
                  }}
                  size={22}
                  title={nextTapHint(v2st!.quality, v2Target, v2h.unit)}
                  // همگام‌سازی تیک ↔ تایمر: تیک زدن روی عادتِ زمانیِ در حال اجرا،
                  // تایمر همان عادت را بی‌صدا می‌بندد (بدون ثبت دوم و بدون نوتیف)
                  onCycle={next => {
                    if (v2h.type === 'timer' && timerRunning) discardHabitTimerForHabit(v2h.id)
                    tapQuality(v2Setters, v2h, effectiveDay, next, v2Goals)
                  }}
                  onExact={v => { if (v2h.type === 'timer' && timerRunning) discardHabitTimerForHabit(v2h.id); setValue(v2Setters, v2h, effectiveDay, v ?? 0, undefined, v2Goals) }}
                  exactUnit={v2h.unit || (v2h.type === 'timer' ? 'دقیقه' : '')}
                  exactCurrent={v2st!.value}
                  simple={!v2h.advanced_mode}
                />
              </div>
            )}
            {!isTimed && !isNumericLike && !isV2 && (
            <div style={{
              width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
              background: h.done ? (h.color || '#F2A65A') : 'var(--border)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 10, color: 'white', fontWeight: 700,
              boxShadow: h.done ? `0 2px 6px ${(h.color || '#F2A65A')}66` : 'none',
              transition: 'all 0.2s',
            }}>
              {h.done ? '✓' : ''}
            </div>
            )}
          </div>
          )
        })}
      </div>
      {/* نوار پایین — پیشرفت واقعی روز (کامل=۱، ناقص=۰.۵، اضطراری=۰.۲۵) + جلسه‌ی زنده‌ی تایمر */}
      <div style={{
        marginTop: 10, display: 'flex', alignItems: 'center', gap: 8,
        padding: '7px 10px', borderRadius: 9, background: 'var(--bg-hover)',
      }}>
        <div style={{ height: 5, flex: 1, borderRadius: 99, background: 'var(--border)', overflow: 'hidden' }}>
          <div style={{
            height: '100%', borderRadius: 99,
            width: `${dayProgress * 100}%`,
            background: 'linear-gradient(to left, var(--spark-amber), var(--accent))',
            transition: 'width 0.5s ease',
          }} />
        </div>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--spark-amber)', flexShrink: 0 }}>
          {num(lang, doneCount)}/{num(lang, habits.length)}
        </span>
      </div>
    </Card>
  )
}

// ─── Week Chart Widget ────────────────────────────────────────────────────────

interface WeekWidgetProps {
  weekType: MiniChartType
  onWeekTypeChange: (t: MiniChartType) => void
}

export function WeekWidget({ weekType, onWeekTypeChange }: WeekWidgetProps) {
  const [weekDay, setWeekDay] = useState<number | null>(null)
  const lang = useLang()
  const { settings } = useApp()
  const weekStart = settings.weekStart ?? 'saturday'
  // ── داده‌ی واقعی: تسک‌ها + عادت‌ها + حس‌وحال (استور مشترک ژورنال) ──
  // قبلاً آرایه‌ی ثابت weekMoodData (داده‌ی ساختگی) بود.
  const { tasks: storeTasks } = useApp()
  const habitsCtx = useHabitsV2()
  const { entries: moodEntries } = useMoodDays()
  const [weekMode, setWeekMode] = useState<'calendar' | 'rolling'>('calendar')
  const weekStats = useMemo(() => buildWeekStats({
    weekStart,
    mode: weekMode,
    tasks: storeTasks,
    habits: habitsCtx.habits as unknown as HabitV2[],
    goals: habitsCtx.goals as unknown as GoalV2[],
    moodEntries,
  }), [storeTasks, habitsCtx.habits, habitsCtx.goals, moodEntries, weekStart, weekMode])
  const weekData = useMemo(() => weekStats.map(d => ({
    day: d.label,
    mood: d.mood,
    energy: d.energy,
    tasks: d.tasksDone,
    habits: d.habitsDone,
  })), [weekStats])
  const activeDay = weekDay != null ? weekStats[weekDay] ?? null : null

  const tooltipStyle = {
    background: 'var(--bg-elevated)', border: '1px solid var(--border)',
    borderRadius: 8, fontSize: 11, fontFamily: 'Vazirmatn',
  }

  return (
    <Card style={{ padding: '16px 18px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 13 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>📈 {tr(lang, 'هفته‌ی گذشته', 'Last week')}</span>
        <ChartTypeMenu
          value={weekType}
          onChange={onWeekTypeChange}
          types={[
            { id: 'area', label: 'ناحیه‌ای', icon: '📈' },
            { id: 'line', label: 'خطی', icon: '📉' },
            { id: 'bar', label: 'میله‌ای', icon: '📊' },
            { id: 'heatmap', label: 'هیت‌مپ', icon: '🔥' },
          ]}
        />
      </div>
      {/* mode toggle — هفته‌ی تقویمی یا ۷ روز متحرک */}
      <div style={{ display: 'flex', gap: 3, background: 'var(--bg-hover)', padding: '3px', borderRadius: 9, marginBottom: 8, width: 'fit-content' }}>
        {([
          { id: 'calendar' as const, label: tr(lang, 'این هفته', 'This week') },
          { id: 'rolling' as const, label: tr(lang, '۷ روز اخیر', 'Last 7 days') },
        ]).map(m => (
          <button
            key={m.id}
            onClick={() => setWeekMode(m.id)}
            style={{
              padding: '3px 10px', borderRadius: 7, border: 'none', cursor: 'pointer',
              fontSize: 10, fontFamily: 'inherit',
              background: weekMode === m.id ? 'var(--bg-elevated)' : 'transparent',
              color: weekMode === m.id ? 'var(--accent-ink)' : 'var(--text-muted)',
              fontWeight: weekMode === m.id ? 700 : 400,
              boxShadow: weekMode === m.id ? 'var(--shadow-sm)' : 'none',
            }}
          >{m.label}</button>
        ))}
      </div>
      <div
        dir="ltr"
        onClick={e => {
          const r = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - r.left
          const W = r.width
          const per = (W + 36) / weekData.length
          let idx = Math.floor((x + 32) / per)
          if (idx < 0) idx = 0
          if (idx >= weekData.length) idx = weekData.length - 1
          setWeekDay(i => (i === idx ? null : idx))
        }}
        style={{ cursor: 'pointer' }}
      >
        {weekType === 'bar' ? (
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={weekData} margin={{ top: 5, right: 4, bottom: 0, left: -32 }}>
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--text-muted)', fontFamily: 'Vazirmatn' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown, name: unknown) => {
                const l = name === 'tasks' ? tr(lang, 'تسک انجام‌شده', 'Tasks done')
                  : name === 'habits' ? tr(lang, 'عادت کامل', 'Habits done')
                  : name === 'mood' ? tr(lang, 'خلق‌وخو', 'Mood')
                  : tr(lang, 'انرژی', 'Energy')
                return [num(lang, v as number), l] as [string, string]
              }} />
              <Bar dataKey="tasks" radius={[4, 4, 0, 0]} maxBarSize={14}>
                {weekData.map((_, i) => <Cell key={i} fill="#6E9FFF" fillOpacity={0.85} />)}
              </Bar>
              <Bar dataKey="habits" radius={[4, 4, 0, 0]} maxBarSize={14}>
                {weekData.map((_, i) => <Cell key={i} fill="#2E7D5B" fillOpacity={0.85} />)}
              </Bar>
              <Bar dataKey="mood" radius={[4, 4, 0, 0]} maxBarSize={14}>
                {weekData.map((_, i) => <Cell key={i} fill="var(--accent-ink)" fillOpacity={0.8} />)}
              </Bar>
              <Bar dataKey="energy" radius={[4, 4, 0, 0]} maxBarSize={14}>
                {weekData.map((_, i) => <Cell key={i} fill="var(--spark-amber)" fillOpacity={0.8} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : weekType === 'line' ? (
          <ResponsiveContainer width="100%" height={120}>
            <LineChart data={weekData} margin={{ top: 5, right: 4, bottom: 0, left: -32 }}>
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--text-muted)', fontFamily: 'Vazirmatn' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown, name: unknown) => {
                const l = name === 'tasks' ? tr(lang, 'تسک انجام‌شده', 'Tasks done')
                  : name === 'habits' ? tr(lang, 'عادت کامل', 'Habits done')
                  : name === 'mood' ? tr(lang, 'خلق‌وخو', 'Mood')
                  : tr(lang, 'انرژی', 'Energy')
                return [num(lang, v as number), l] as [string, string]
              }} />
              <Line type="monotone" dataKey="tasks" stroke="#6E9FFF" strokeWidth={2} dot={{ r: 2.5, fill: '#6E9FFF' }} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="habits" stroke="#2E7D5B" strokeWidth={2} dot={{ r: 2.5, fill: '#2E7D5B' }} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="mood" stroke="var(--accent-ink)" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 2.5, fill: 'var(--accent-ink)' }} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="energy" stroke="var(--spark-amber)" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 2.5, fill: 'var(--spark-amber)' }} activeDot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        ) : weekType === 'heatmap' ? (
          <div style={{ height: 120, display: 'flex', alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', gap: 4 }}>
                {weekStats.map((d, dayIdx) => {
                  const active = weekDay === dayIdx
                  const pct = dayCompletionPct(d)
                  return (
                    <div key={dayIdx} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {[
                        { v: pct, c: '#6E9FFF', l: tr(lang, 'انجام', 'Completion') },
                        { v: d.mood, c: 'var(--spark-amber)', l: tr(lang, 'حس', 'Mood') },
                      ].map(x => (
                        <div
                          key={x.l}
                          title={`${x.l}: ${toPersianNum(x.v)}`}
                          onClick={() => setWeekDay(i => (i === dayIdx ? null : i))}
                          style={{
                            height: 40, borderRadius: 6, cursor: 'pointer',
                            background: `linear-gradient(135deg, color-mix(in srgb, ${x.c} ${Math.round(25 + x.v * 2.2)}%, transparent), color-mix(in srgb, ${x.c} ${Math.round(40 + x.v * 2)}%, transparent))`,
                            opacity: active ? 1 : 0.55 + x.v / 40,
                            outline: active ? `1.5px solid ${x.c}` : (d.isToday ? '1.5px dashed var(--spark-amber)' : 'none'),
                            outlineOffset: 1, transition: 'opacity 0.15s',
                          }}
                        />
                      ))}
                    </div>
                  )
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--text-muted)', marginTop: 4 }}>
                {weekData.map(d => <span key={d.day}>{d.day}</span>)}
              </div>
            </div>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={120}>
            <AreaChart data={weekData} margin={{ top: 5, right: 4, bottom: 0, left: -32 }}>
              <defs>
                <linearGradient id="moodG" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--accent-ink)" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="var(--accent-ink)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="enG" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--spark-amber)" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="var(--spark-amber)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--text-muted)', fontFamily: 'Vazirmatn' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown, name: unknown) => {
                const l = name === 'tasks' ? tr(lang, 'تسک انجام‌شده', 'Tasks done')
                  : name === 'habits' ? tr(lang, 'عادت کامل', 'Habits done')
                  : name === 'mood' ? tr(lang, 'خلق‌وخو', 'Mood')
                  : tr(lang, 'انرژی', 'Energy')
                return [num(lang, v as number), l] as [string, string]
              }} />
              <Area type="monotone" dataKey="tasks" stroke="#6E9FFF" strokeWidth={2} fill="url(#moodG)" dot={false} activeDot={{ r: 3, fill: '#6E9FFF' }} />
              <Area type="monotone" dataKey="habits" stroke="#2E7D5B" strokeWidth={2} fill="url(#moodG)" dot={false} activeDot={{ r: 3, fill: '#2E7D5B' }} />
              <Area type="monotone" dataKey="mood" stroke="var(--accent-ink)" strokeWidth={2} fill="url(#moodG)" dot={false} activeDot={{ r: 3, fill: 'var(--accent-ink)' }} />
              <Area type="monotone" dataKey="energy" stroke="var(--spark-amber)" strokeWidth={2} fill="url(#enG)" dot={false} activeDot={{ r: 3, fill: 'var(--spark-amber)' }} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
      {/* راهنما */}
      <div style={{ display: 'flex', gap: 12, marginTop: 4, flexWrap: 'wrap' }}>
        {[
          { c: '#6E9FFF', l: tr(lang, 'تسک', 'Tasks') },
          { c: '#2E7D5B', l: tr(lang, 'عادت', 'Habits') },
          { c: 'var(--accent-ink)', l: tr(lang, 'خلق‌وخو', 'Mood') },
          { c: 'var(--spark-amber)', l: tr(lang, 'انرژی', 'Energy') },
        ].map(x => (
          <div key={x.l} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <div style={{ width: 7, height: 7, borderRadius: '50%', background: x.c }} />
            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{x.l}</span>
          </div>
        ))}
      </div>
      {activeDay && weekDay != null && (
        <div style={{
          marginTop: 12, padding: '11px 13px', borderRadius: 11,
          background: 'linear-gradient(120deg, rgba(75,63,114,0.14), rgba(242,166,90,0.1))',
          border: '1px solid rgba(75,63,114,0.25)',
          animation: 'pop-in 0.25s ease both',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--text-primary)' }}>
              {activeDay.fullDayName}{activeDay.isToday ? tr(lang, ' — امروز', ' — Today') : ''}
            </span>
            <button
              onClick={() => setWeekDay(null)}
              style={{ marginRight: 'auto', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, fontFamily: 'inherit' }}
            >
              ✕
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, background: 'rgba(110,159,255,0.14)', borderRadius: 99, padding: '3px 10px', color: '#4B6FCC', fontWeight: 700 }}>
              📋 {tr(lang, 'تسک', 'Tasks')}: {toPersianNum(activeDay.tasksDone)}/{toPersianNum(activeDay.tasksTotal)}
            </span>
            <span style={{ fontSize: 11, background: 'rgba(46,125,91,0.14)', borderRadius: 99, padding: '3px 10px', color: '#2E7D5B', fontWeight: 700 }}>
              🔄 {tr(lang, 'عادت', 'Habits')}: {toPersianNum(activeDay.habitsDone)}/{toPersianNum(activeDay.habitsTotal)}
            </span>
            <span style={{ fontSize: 11, background: 'var(--accent-soft)', borderRadius: 99, padding: '3px 10px', color: 'var(--accent-ink)', fontWeight: 700 }}>
              {moodEmoji(activeDay.mood)} {toPersianNum(activeDay.mood)}/۱۰
            </span>
            <span style={{ fontSize: 11, background: 'rgba(242,166,90,0.15)', borderRadius: 99, padding: '3px 10px', color: '#C07430', fontWeight: 700 }}>
              ⚡ {toPersianNum(activeDay.energy)}/۱۰
            </span>
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 8, lineHeight: 1.8 }}>
            {dayCompletionPct(activeDay) >= 80
              ? '🎉 ' + tr(lang, 'روزی پربار — ادامه بده!', 'A productive day — keep going!')
              : dayCompletionPct(activeDay) >= 40
                ? '💪 ' + tr(lang, 'پیشرفت خوب بود', 'Decent progress')
                : dayCompletionPct(activeDay) > 0
                  ? '🌱 ' + tr(lang, 'شروع شده ولی جا دارد', 'Started, room to grow')
                  : '🌊 ' + tr(lang, 'روزی آرام', 'A quiet day')}
          </div>
        </div>
      )}
    </Card>
  )
}

