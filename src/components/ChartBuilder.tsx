// ═══════════════════════════════════════════════════════════════════════════════
// ChartBuilder v2 — چارت‌ساز آزاد با داده‌ی واقعی
//
// سه درخواست کاربر اینجا یکجا:
//  ۱) چارت‌های جدید (قطبی/ریدج‌لاین/حلقه‌ای) در همین «افزودن چارت» در دسترس‌اند
//  ۲) بازه‌های زمانی: هفته / ماه / ۳ ماه / سال — منابع: تسک، عادت، حس‌وحال،
//     فوکوس و **کتابخانه** (کتاب‌های خوانده‌شده در بازه)
//  ۳) چارت‌های ساخته‌شده ویجت واقعی داشبورد می‌شوند (رندر از Dashboard.tsx
//     داخل GridLayout — نه بخش جدا «چارت‌های من»)
//
// این فایل فقط سازنده‌ی مودال را export می‌کند؛ رندر چارتِ هر config تابع
// buildChartData است که Dashboard.tsx هم برای ویجت گرید صدا می‌زند.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import { toPersianNum } from '../lib/shamsi'
import { useApp } from '../lib/store'
import { useSyncedState } from '../lib/sync'
import { useHabitsV2 } from '../lib/habits-v2/bridge'
import type { HabitV2, GoalV2 } from '../lib/habits-v2/model'
import { habitStateOfDay } from '../lib/habits-v2/bridge'
import { useMoodDays } from '../lib/mood-store'
import { buildInsightDays, weekdayAggregates, kde, mixRgb } from '../lib/insights'
import { currentWeekDays, last7Days } from '../lib/week-analysis'
import type { WeekStartKey } from '../lib/store'
import { toShamsi } from '../lib/shamsi'

// ─── Types ─────────────────────────────────────────────────────────────────────

export type ChartSource = 'tasks' | 'habits' | 'mood' | 'focus' | 'library'
export type ChartType = 'line' | 'bar' | 'pie' | 'polar' | 'ridge' | 'rings'
export type ChartStyleId = 'indigo' | 'amber' | 'blue' | 'gradient'
export type ChartRange = 'week' | 'month' | 'quarter' | 'year'

export interface ChartConfig {
  id: number
  title: string
  source: ChartSource
  type: ChartType
  style: ChartStyleId
  range: ChartRange
}

export const RANGE_META: Record<ChartRange, { label: string; icon: string; days: number }> = {
  week: { label: 'هفته', icon: '📅', days: 7 },
  month: { label: 'ماه', icon: '🗓️', days: 30 },
  quarter: { label: '۳ ماه', icon: '📊', days: 90 },
  year: { label: 'سال', icon: '📆', days: 365 },
}

const SOURCE_META: Record<ChartSource, { label: string; icon: string }> = {
  tasks: { label: 'تسک‌ها', icon: '📋' },
  habits: { label: 'عادت‌ها', icon: '🔄' },
  mood: { label: 'حس‌وحال', icon: '🌡️' },
  focus: { label: 'تمرکز', icon: '⏱️' },
  library: { label: 'کتابخانه', icon: '📚' },
}

const TYPE_META: Record<ChartType, { label: string; icon: string }> = {
  line: { label: 'خطی', icon: '📈' },
  bar: { label: 'میله‌ای', icon: '📊' },
  pie: { label: 'دایره‌ای', icon: '🍩' },
  polar: { label: 'قطبی (ریتم هفته)', icon: '🌸' },
  ridge: { label: 'ریدج‌لاین (پراکندگی)', icon: '⛰️' },
  rings: { label: 'حلقه‌ای (حلقه‌ها)', icon: '🎯' },
}

const STYLES: { id: ChartStyleId; label: string; main: string; second: string; grad: string; width: number }[] = [
  { id: 'indigo', label: 'کلاسیک', main: '#6E9FFF', second: '#9488AC', grad: 'linear-gradient(90deg,#6E9FFF,#9488AC)', width: 2 },
  { id: 'amber', label: 'گرم', main: '#F2A65A', second: '#C07430', grad: 'linear-gradient(90deg,#F2A65A,#E86A4F)', width: 2.5 },
  { id: 'blue', label: 'آبی', main: '#22D3EE', second: '#6E9FFF', grad: 'linear-gradient(90deg,#22D3EE,#6E9FFF)', width: 3 },
  { id: 'gradient', label: 'گرادیانی', main: '#6E9FFF', second: '#F2A65A', grad: 'linear-gradient(90deg,#6E9FFF,#F2A65A)', width: 2.5 },
]

const tooltipStyle = {
  background: 'var(--bg-elevated)', border: '1px solid var(--border)',
  borderRadius: 8, fontSize: 11, fontFamily: 'inherit',
} as const

const isoOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const JS_DAY = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'] as const

// ─── Real data pipeline ────────────────────────────────────────────────────────

export interface ChartSeriesPoint {
  label: string
  value: number
  value2?: number      // خط دوم (مثلاً انرژی)
  iso?: string         // تاریخ واقعی — برای tooltip
}

export interface ChartDataResult {
  points: ChartSeriesPoint[]
  slices?: { name: string; value: number }[]
  rings?: { label: string; pct: number; from: string; to: string }[]
  weekdays?: { label: string; full: string; avg: number; values: number[] }[]
  unit?: string
}

function dayLabelShamsi(iso: string, span: number): string {
  const d = new Date(iso + 'T12:00:00')
  const s = toShamsi(d)
  if (span <= 7) return s.dayName.slice(0, 1)
  if (span <= 31) return toPersianNum(s.day)
  if (span <= 92) return `${toPersianNum(s.day)}/${toPersianNum(s.month)}`
  return s.monthName.slice(0, 3)
}

/** داده‌ی واقعی هر چارت بر اساس منبع + بازه + نوع */
export function buildChartData(opts: {
  source: ChartSource
  range: ChartRange
  type: ChartType
  tasks: any[]
  habits: HabitV2[]
  goals?: GoalV2[]
  moodEntries: { date: string; mood: number; energy: number }[]
  focus: any[]
  books: any[]
  weekStart: WeekStartKey
}): ChartDataResult {
  const days = RANGE_META[opts.range].days
  const span = days

  // ── روزهای بازه ──
  const dates: Date[] = []
  if (opts.range === 'week') {
    // هفته‌ی تقویمی طبق تنظیمات
    dates.push(...currentWeekDays(opts.weekStart))
  } else {
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      dates.push(d)
    }
  }

  const insights = buildInsightDays({ tasks: opts.tasks, habits: opts.habits, goals: opts.goals, days: Math.min(365, span) })

  const result: ChartDataResult = { points: [] }

  // ── منبع: تسک‌ها ──
  if (opts.source === 'tasks') {
    const byDate = new Map<string, { done: number; total: number }>()
    for (const t of opts.tasks) {
      if (!t.dueDate) continue
      const agg = byDate.get(t.dueDate) ?? { done: 0, total: 0 }
      agg.total++
      if (t.done || t.status === 'done') agg.done++
      byDate.set(t.dueDate, agg)
    }
    if (opts.type === 'pie' || opts.type === 'rings') {
      // سهم پروژه‌ها یا اولویت‌ها در بازه
      const cutoff = isoOf(new Date(Date.now() - span * 86_400_000))
      const byProject = new Map<string, number>()
      for (const t of opts.tasks) {
        if (!t.done && t.status !== 'done') continue
        if (t.dueDate && t.dueDate < cutoff) continue
        const k = t.project || 'عمومی'
        byProject.set(k, (byProject.get(k) ?? 0) + 1)
      }
      result.slices = [...byProject.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 6)
      if (opts.type === 'rings') {
        const totalDone = opts.tasks.filter(t => t.done || t.status === 'done').length
        const total = opts.tasks.length
        result.rings = [
          { label: 'تکمیل کل', pct: total > 0 ? Math.round((totalDone / total) * 100) : 0, from: '#F2A65A', to: '#8FD3FF' },
          { label: 'امروز', pct: byDate.get(isoOf(new Date()))?.total ? Math.round((byDate.get(isoOf(new Date()))!.done / byDate.get(isoOf(new Date()))!.total) * 100) : 0, from: '#34D399', to: '#22D3EE' },
        ]
      }
      return result
    }
    result.points = dates.map(d => {
      const iso = isoOf(d)
      const t = byDate.get(iso) ?? { done: 0, total: 0 }
      return {
        label: dayLabelShamsi(iso, span),
        value: t.done,
        value2: t.total > 0 ? Math.round((t.done / t.total) * 100) : 0,
        iso,
      }
    })
    result.unit = 'تسک'
    return result
  }

  // ── منبع: عادت‌ها ──
  if (opts.source === 'habits') {
    if (opts.type === 'polar' || opts.type === 'ridge') {
      const wd = weekdayAggregates(insights)
      result.weekdays = wd.map(w => ({ label: w.label, full: w.full, avg: w.avg, values: w.values }))
      return result
    }
    if (opts.type === 'pie') {
      // pie = تعداد روزهای تکمیل هر عادت در بازه
      result.slices = opts.habits.slice(0, 8).map(h => {
        let done = 0
        for (const d of dates) {
          const iso = isoOf(d)
          if (habitStateOfDay(h, iso, opts.goals).quality === 'complete') done++
        }
        return { name: h.title, value: done }
      })
      return result
    }
    if (opts.type === 'rings') {
      // حلقه‌ها: درصد تکمیل هر عادت در بازه (حداکثر ۴)
      result.rings = opts.habits.slice(0, 4).map((h, i) => {
        let done = 0
        for (const d of dates) {
          const iso = isoOf(d)
          if (habitStateOfDay(h, iso, opts.goals).quality === 'complete') done++
        }
        const grads: [string, string][] = [['#F2A65A', '#8FD3FF'], ['#34D399', '#22D3EE'], ['#A78BFA', '#EC4899'], ['#6E9FFF', '#22D3EE']]
        return { label: h.title, pct: Math.round((done / Math.max(1, dates.length)) * 100), from: grads[i % 4][0], to: grads[i % 4][1] }
      })
      return result
    }
    // line/bar: تعداد عادت‌های کامل روزانه
    result.points = dates.map(d => {
      const iso = isoOf(d)
      let done = 0
      for (const h of opts.habits) {
        if (habitStateOfDay(h, iso, opts.goals).quality === 'complete') done++
      }
      return {
        label: dayLabelShamsi(iso, span),
        value: done,
        value2: opts.habits.length > 0 ? Math.round((done / opts.habits.length) * 100) : 0,
        iso,
      }
    })
    result.unit = 'عادت'
    return result
  }

  // ── منبع: حس‌وحال ──
  if (opts.source === 'mood') {
    const byDate = new Map(opts.moodEntries.map(e => [e.date, e]))
    if (opts.type === 'pie') {
      let good = 0, mid = 0, low = 0
      for (const d of dates) {
        const e = byDate.get(isoOf(d))
        if (!e) continue
        if (e.mood >= 7) good++
        else if (e.mood >= 4) mid++
        else low++
      }
      result.slices = [
        { name: 'خوب 😊', value: good },
        { name: 'متوسط 😐', value: mid },
        { name: 'کم 😞', value: low },
      ]
      return result
    }
    result.points = dates.map(d => {
      const iso = isoOf(d)
      const e = byDate.get(iso)
      return { label: dayLabelShamsi(iso, span), value: e?.mood ?? 0, value2: e?.energy ?? 0, iso }
    })
    result.unit = '/۱۰'
    return result
  }

  // ── منبع: تمرکز ──
  if (opts.source === 'focus') {
    const byDate = new Map<string, number>()
    const byLabel = new Map<string, number>()
    for (const f of opts.focus) {
      const dk: string = f.dateKey ?? f.date ?? ''
      if (!dk) continue
      byDate.set(dk, (byDate.get(dk) ?? 0) + (f.minutes ?? 0))
      const cutoff = isoOf(new Date(Date.now() - span * 86_400_000))
      if (dk >= cutoff) byLabel.set(f.label || 'تمرکز', (byLabel.get(f.label || 'تمرکز') ?? 0) + (f.minutes ?? 0))
    }
    if (opts.type === 'pie') {
      result.slices = [...byLabel.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 6)
      return result
    }
    if (opts.type === 'rings') {
      const totalMin = [...byDate.entries()].filter(([dk]) => dk >= isoOf(new Date(Date.now() - span * 86_400_000))).reduce((s, [, m]) => s + m, 0)
      result.rings = [
        { label: 'مجموع (دقیقه)', pct: Math.min(100, Math.round(totalMin / 60 / Math.max(1, span) * 10)), from: '#34D399', to: '#22D3EE' },
        { label: 'امروز', pct: Math.min(100, Math.round((byDate.get(isoOf(new Date())) ?? 0) / 60 * 10)), from: '#F2A65A', to: '#8FD3FF' },
      ]
      return result
    }
    result.points = dates.map(d => {
      const iso = isoOf(d)
      return { label: dayLabelShamsi(iso, span), value: byDate.get(iso) ?? 0, iso }
    })
    result.unit = 'دقیقه'
    return result
  }

  // ── منبع: کتابخانه ──
  if (opts.source === 'library') {
    const cutoff = isoOf(new Date(Date.now() - span * 86_400_000))
    const finished = opts.books.filter(b => b.status === 'done' && b.dateFinished && b.dateFinished >= cutoff)
    const added = opts.books.filter(b => b.dateAdded && b.dateAdded >= cutoff)
    const byGenre = new Map<string, number>()
    for (const b of opts.books) {
      if (b.status !== 'done') continue
      const g = b.genre || 'بدون دسته'
      byGenre.set(g, (byGenre.get(g) ?? 0) + 1)
    }
    if (opts.type === 'pie') {
      result.slices = [...byGenre.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 6)
      return result
    }
    if (opts.type === 'rings') {
      result.rings = [
        { label: 'خوانده‌شده در بازه', pct: Math.min(100, finished.length * 20), from: '#F2A65A', to: '#8FD3FF' },
        { label: 'افزوده‌شده', pct: Math.min(100, added.length * 20), from: '#34D399', to: '#22D3EE' },
        { label: 'پیشرفت خواندن', pct: opts.books.length > 0 ? Math.round(opts.books.reduce((s, b) => s + Math.min(1, (b.pagesRead ?? 0) / Math.max(1, b.totalPages ?? 1)), 0) / opts.books.filter(b => (b.totalPages ?? 0) > 0).length * 100) : 0, from: '#A78BFA', to: '#EC4899' },
      ]
      return result
    }
    if (opts.type === 'polar' || opts.type === 'ridge') {
      // توزیع روزِ اتمام کتاب‌ها بر اساس روز هفته
      const wd = weekdayAggregates(
        dates.map(d => {
          const iso = isoOf(d)
          const count = finished.filter(b => b.dateFinished === iso).length
          return { iso, jsDay: d.getDay(), pct: Math.min(100, count * 34), tasksDone: count, tasksTotal: 0, habitsDone: 0, habitsTotal: 0, isToday: false }
        }),
      )
      result.weekdays = wd.map(w => ({ label: w.label, full: w.full, avg: w.avg, values: w.values }))
      return result
    }
    // line/bar: کتاب‌های تمام‌شده در هر روز بازه (صفحه‌ها جمع روزانه هم)
    result.points = dates.map(d => {
      const iso = isoOf(d)
      const fin = finished.filter(b => b.dateFinished === iso).length
      return { label: dayLabelShamsi(iso, span), value: fin, iso }
    })
    result.unit = 'کتاب'
    return result
  }

  return result
}

/** Pie خودساخته با اندازه‌ی اندازه‌گیری‌شده (جای ResponsiveContainer) */
function PieChartSelf({ slices, style, active, setActive, n }: {
  slices: { name: string; value: number }[]
  style: { id: ChartStyleId; main: string; second: string; width: number }
  active: number | null
  setActive: (i: number | null) => void
  n: (v: number) => string
}) {
  const box = useMeasuredSize(320, 160)
  return (
    <div ref={box.ref} style={{ height: 160, flexShrink: 0 }}>
      <PieChart width={box.w} height={box.h}>
        <Pie data={slices} dataKey="value" nameKey="name" innerRadius={38} outerRadius={64} paddingAngle={3} stroke="none"
          onClick={(_, i) => setActive(active === i ? null : i)}>
          {slices.map((_, i) => (
            <Cell key={i} fill={[style.main, style.second, '#9488AC', '#22C55E', '#F59E0B', '#EC4899'][i % 6]} />
          ))}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown, nm: unknown) => [`${n(Number(v))}`, String(nm)] as [string, string]} />
      </PieChart>
    </div>
  )
}

// ─── اندازه‌ی واقعی container — جای ResponsiveContainer ────────────────────────
// ResponsiveContainer recharts v3 داخل ScalingWidget (CSS zoom + mount دیرهنگام
// react-grid-layout) در اولین رندر 0×0 می‌گیرد و دیگر آپدیت نمی‌شود. این هوک
// کوچک عرض/ارتفاع واقعی والد را با ResizeObserver می‌گیرد و مقدار عددی می‌دهد.
function useMeasuredSize(fallbackW = 320, fallbackH = 150): { ref: React.RefObject<HTMLDivElement | null>, w: number, h: number } {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight
      if (w > 0 && h > 0) setSize(p => (p.w !== w || p.h !== h ? { w, h } : p))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, w: size.w || fallbackW, h: size.h || fallbackH }
}

// ─── Chart renderer (widget) ───────────────────────────────────────────────────

export function ChartCard({ chart, onRemove, onChangeType }: {
  chart: ChartConfig
  onRemove?: () => void
  onChangeType?: (t: ChartType) => void
}) {
  const style = STYLES.find(s => s.id === chart.style) ?? STYLES[0]
  const lang = 'fa'
  const n = (v: number): string => toPersianNum(v)
  const { tasks } = useApp()
  const habitsCtx = useHabitsV2()
  const { entries: moodEntries } = useMoodDays()
  const [focus] = useSyncedState<any[]>('lifeos.focus', [])
  const [books] = useSyncedState<any[]>('lifeos.library', [])
  const { settings } = useApp()
  const weekStart = (settings?.weekStart ?? 'saturday') as WeekStartKey

  const data = useMemo(() => buildChartData({
    source: chart.source,
    range: chart.range,
    type: chart.type,
    tasks,
    habits: habitsCtx.habits as unknown as HabitV2[],
    goals: habitsCtx.goals as unknown as GoalV2[],
    moodEntries,
    focus,
    books,
    weekStart,
  }), [chart.source, chart.range, chart.type, tasks, habitsCtx.habits, habitsCtx.goals, moodEntries, focus, books, weekStart])

  const [active, setActive] = useState<number | null>(null)

  const sourceMeta = SOURCE_META[chart.source]
  const typeMeta = TYPE_META[chart.type]

  return (
    <div style={{
      background: 'var(--bg-elevated)', borderRadius: 16, padding: '14px 16px',
      border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)',
      display: 'flex', flexDirection: 'column', gap: 8, position: 'relative',
      height: '100%', boxSizing: 'border-box', overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{chart.title}</span>
        <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
          {sourceMeta.icon} {typeMeta.label} · {RANGE_META[chart.range].icon} {RANGE_META[chart.range].label}
        </span>
        <div style={{ marginRight: 'auto', display: 'flex', gap: 4 }}>
          {onChangeType && (
            <select
              value={chart.type}
              onChange={e => onChangeType(e.target.value as ChartType)}
              style={{
                background: 'var(--bg-hover)', border: '1px solid var(--border)', borderRadius: 8,
                color: 'var(--text-muted)', fontSize: 10, fontFamily: 'inherit', padding: '3px 6px', cursor: 'pointer',
              }}
            >
              {(Object.keys(TYPE_META) as ChartType[]).map(t => (
                <option key={t} value={t}>{TYPE_META[t].icon} {TYPE_META[t].label}</option>
              ))}
            </select>
          )}
          {onRemove && (
            <button
              onClick={onRemove}
              title="حذف چارت"
              style={{ background: 'var(--bg-hover)', border: 'none', borderRadius: 8, width: 26, height: 26, cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, fontFamily: 'inherit' }}
            >
              ×
            </button>
          )}
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 130, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <ChartBody chart={chart} data={data} style={style} active={active} setActive={setActive} n={n} />
      </div>

      {/* جزئیات نقطه‌ی کلیک‌شده */}
      {active != null && data.points[active] && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
          padding: '7px 11px', borderRadius: 10,
          background: `linear-gradient(120deg, ${style.main}1f, ${style.second}14)`,
          border: `1px solid ${style.main}33`,
          animation: 'pop-in 0.25s ease both', fontSize: 11,
        }}>
          <span style={{ fontWeight: 800, color: 'var(--text-primary)' }}>{data.points[active].label}</span>
          <span style={{ color: 'var(--text-muted)' }}>
            {data.unit ?? ''}: {n(data.points[active].value)}{data.unit === '/۱۰' ? '' : ''}{data.points[active].value2 != null && chart.source !== 'focus' && chart.source !== 'library' ? ` · ${n(data.points[active].value2!)}٪` : ''}
          </span>
          {data.points[active].iso && <span style={{ color: 'var(--text-muted)', fontSize: 9.5 }}>{data.points[active].iso}</span>}
          <button onClick={() => setActive(null)} style={{ marginRight: 'auto', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 12, fontFamily: 'inherit' }}>✕</button>
        </div>
      )}
    </div>
  )
}

function ChartBody({ chart, data, style, active, setActive, n }: {
  chart: ChartConfig
  data: ChartDataResult
  style: { id: ChartStyleId; main: string; second: string; width: number }
  active: number | null
  setActive: (i: number | null) => void
  n: (v: number) => string
}) {
  const span = RANGE_META[chart.range].days

  // ── حلقه‌ای (رینگ‌ها) ──
  if (chart.type === 'rings' && data.rings) {
    return (
      <div style={{ display: 'flex', gap: 10, justifyContent: 'space-around', alignItems: 'center', height: '100%', flexWrap: 'wrap' }}>
        {data.rings.map((r, i) => {
          const R = 34, CIRC = 2 * Math.PI * R
          const gid = `ring-${chart.id}-${i}`
          return (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, minWidth: 84 }}>
              <svg width={84} height={84} viewBox="0 0 84 84" style={{ transform: 'rotate(-90deg)' }}>
                <defs>
                  <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor={r.from} /><stop offset="1" stopColor={r.to} />
                  </linearGradient>
                </defs>
                <circle cx={42} cy={42} r={R} fill="none" stroke="var(--border)" strokeWidth={7} />
                <circle cx={42} cy={42} r={R} fill="none" stroke={`url(#${gid})`} strokeWidth={7} strokeLinecap="round"
                  strokeDasharray={CIRC} strokeDashoffset={CIRC * (1 - Math.max(0, Math.min(100, r.pct)) / 100)} />
              </svg>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-primary)', marginTop: -60, marginBottom: 34 }}>{n(r.pct)}٪</div>
              <div style={{ fontSize: 9.5, color: 'var(--text-muted)', textAlign: 'center' }}>{r.label}</div>
            </div>
          )
        })}
      </div>
    )
  }

  // ── قطبی ──
  if (chart.type === 'polar' && data.weekdays) {
    const CX = 100, CY = 100, RMAX = 88
    const maxAvg = Math.max(1, ...data.weekdays.map(w => w.avg))
    const colors = [style.main, style.second, '#22C55E', '#EC4899', '#0EA5E9', '#14B8A6', '#A855F7']
    const pt = (frac: number, r: number): [number, number] => {
      const a = frac * Math.PI * 2 - Math.PI / 2
      return [CX + r * Math.cos(a), CY + r * Math.sin(a)]
    }
    const len = data.weekdays.length
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, height: '100%', justifyContent: 'center', flexWrap: 'wrap' }}>
        <svg width={200} height={200} viewBox="0 0 200 200">
          {[0.33, 0.66, 1].map(f => (
            <circle key={f} cx={CX} cy={CY} r={RMAX * f} fill="none" stroke="var(--border)" strokeWidth={1} opacity={0.6} />
          ))}
          {data.weekdays.map((w, i) => {
            const r = Math.max(4, (w.avg / maxAvg) * RMAX)
            const p0 = pt(i / len, r), p1 = pt((i + 1) / len, r)
            const d = `M ${CX},${CY} L ${p0[0].toFixed(2)},${p0[1].toFixed(2)} A ${r.toFixed(2)},${r.toFixed(2)} 0 0 1 ${p1[0].toFixed(2)},${p1[1].toFixed(2)} Z`
            return (
              <path key={i} d={d} fill={colors[i % colors.length]} opacity={0.82} style={{ cursor: 'pointer' }}>
                <title>{`${w.full}: ${n(w.avg)}٪`}</title>
              </path>
            )
          })}
          {data.weekdays.map((w, i) => {
            const [x, y] = pt((i + 0.5) / len, RMAX + 10)
            return <text key={i} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fontSize={9.5} fill="var(--text-muted)" fontWeight={600}>{w.label}</text>
          })}
        </svg>
      </div>
    )
  }

  // ── ریدج‌لاین ──
  if (chart.type === 'ridge' && data.weekdays) {
    const W = 560, H = 240
    const PAD_L = 40, PAD_R = 10, PAD_T = 6, PAD_B = 22
    const innerW = W - PAD_L - PAD_R
    const rowH = (H - PAD_T - PAD_B) / data.weekdays.length
    const overlap = 2.0
    const xPos = (v: number) => PAD_L + (v / 100) * innerW
    const points: number[] = []
    for (let v = 0; v <= 100; v += 2) points.push(v)
    return (
      <div dir="ltr" style={{ height: '100%', display: 'flex', alignItems: 'center' }}>
        <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block' }}>
          {[0, 25, 50, 75, 100].map(v => (
            <text key={v} x={xPos(v)} y={H - 6} textAnchor="middle" fontSize={9} fill="var(--text-muted)">{n(v)}٪</text>
          ))}
          {data.weekdays.map((w, i) => {
            const baseline = PAD_T + rowH * (i + 1)
            const samples = w.values.length > 0 ? w.values : [0]
            const density = kde(samples, points, 12)
            const maxD = Math.max(...density, 1e-9)
            const rowRise = rowH * overlap
            const topPts = points.map((v, idx) => `${xPos(v).toFixed(1)},${(baseline - (density[idx] / maxD) * rowRise).toFixed(1)}`)
            const dPath = `M ${xPos(0)},${baseline} L ${topPts.join(' L ')} L ${xPos(100)},${baseline} Z`
            const color = mixRgb([84, 128, 255], [255, 148, 82], data.weekdays && data.weekdays.length > 1 ? i / (data.weekdays.length - 1) : 0)
            return (
              <g key={i}>
                <line x1={PAD_L} y1={baseline} x2={W - PAD_R} y2={baseline} stroke="var(--border)" strokeWidth={1} />
                <path d={dPath} fill={color} fillOpacity={0.72} stroke={color} strokeWidth={1.2}>
                  <title>{`${w.full} — ${n(w.avg)}٪ میانگین`}</title>
                </path>
                <text x={PAD_L - 6} y={baseline - 2} textAnchor="end" fontSize={9.5} fontWeight={700} fill="var(--text-secondary)">{w.label}</text>
              </g>
            )
          })}
        </svg>
      </div>
    )
  }

  // ── دایره‌ای ──
  if (chart.type === 'pie' && data.slices) {
    return <PieChartSelf slices={data.slices} style={style} active={active} setActive={setActive} n={n} />
  }

  // ── خطی / میله‌ای ──
  // ⚠️ به‌جای ResponsiveContainer، اندازه را خودمان می‌گیریم (توضیح بالای هوک)
  const height = span > 92 ? 200 : span > 31 ? 170 : 140
  const box = useMeasuredSize(320, height)
  return (
    <div
      ref={box.ref}
      dir="ltr"
      style={{ height, flexShrink: 0 }}
      onClick={e => {
        const r = e.currentTarget.getBoundingClientRect()
        const per = r.width / Math.max(1, data.points.length)
        let idx = Math.floor((e.clientX - r.left) / per)
        if (idx < 0) idx = 0
        if (idx >= data.points.length) idx = data.points.length - 1
        setActive(active === idx ? null : idx)
      }}
    >
      {box.w > 0 && (
        chart.type === 'bar' ? (
          <BarChart width={box.w} height={box.h} data={data.points} margin={{ top: 6, right: 8, bottom: 0, left: -26 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" strokeOpacity={0.4} vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 8.5, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} interval={span > 92 ? 30 : span > 31 ? 6 : 0} />
            <YAxis tick={{ fontSize: 9, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${n(Number(v))} ${data.unit ?? ''}`, '']} />
            <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={span <= 7 ? 26 : 12} fill={style.main} fillOpacity={0.85} />
          </BarChart>
        ) : (
          <LineChart width={box.w} height={box.h} data={data.points} margin={{ top: 6, right: 8, bottom: 0, left: -26 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" strokeOpacity={0.4} />
            <XAxis dataKey="label" tick={{ fontSize: 8.5, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} interval={span > 92 ? 30 : span > 31 ? 6 : 0} />
            <YAxis tick={{ fontSize: 9, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown, nm: unknown) => [`${n(Number(v))}${data.unit === '/۱۰' ? '/۱۰' : ''}`, nm === 'value' ? (data.unit ?? '') : (nm === 'value2' ? 'درصد' : String(nm))] as [string, string]} />
            <Line type="monotone" dataKey="value" stroke={style.main} strokeWidth={style.width} dot={span <= 31 ? { r: 2, fill: style.main } : false} activeDot={{ r: 4 }} />
            {chart.source === 'mood' && <Line type="monotone" dataKey="value2" stroke={style.second} strokeWidth={style.width - 0.5} strokeDasharray="4 3" dot={false} activeDot={{ r: 3.5 }} />}
          </LineChart>
        )
      )}
    </div>
  )
}

// ─── Builder modal ─────────────────────────────────────────────────────────────

export default function ChartBuilder({ open, onClose, onAdd }: {
  open: boolean
  onClose: () => void
  onAdd: (chart: ChartConfig) => void
}) {
  const [source, setSource] = useState<ChartSource>('tasks')
  const [type, setType] = useState<ChartType>('line')
  const [range, setRange] = useState<ChartRange>('week')
  const [styleId, setStyleId] = useState<ChartStyleId>('indigo')
  const [title, setTitle] = useState('')
  const [titleTouched, setTitleTouched] = useState(false)

  if (!open) return null

  const draft: ChartConfig = {
    id: Date.now(),
    title: title.trim() || `${SOURCE_META[source].label} — ${RANGE_META[range].label}`,
    source, type, style: styleId, range,
  }

  const add = () => {
    onAdd(draft)
    setTitleTouched(false)
    onClose()
  }

  const swatch = STYLES.find(s => s.id === styleId)!
  void swatch

  const sectionTitle = (step: string, text: string) => (
    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>{step}. {text}</div>
  )
  const chip = (selected: boolean) => ({
    padding: '7px 14px', borderRadius: 10, border: '1.5px solid',
    borderColor: selected ? 'var(--accent)' : 'var(--border)',
    background: selected ? 'var(--accent)' : 'transparent',
    color: selected ? '#fff' : 'var(--text-secondary)',
    fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
  })

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 220,
        background: 'rgba(36,27,58,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="fade-up" style={{
        background: 'var(--bg-elevated)', borderRadius: 20, padding: '22px',
        width: 660, maxWidth: '94vw', maxHeight: '92vh', overflowY: 'auto',
        boxShadow: '0 24px 64px rgba(0,0,0,0.3)', border: '1px solid var(--border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
            📊 افزودن چارت <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>— با داده‌ی واقعی</span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 18 }}>×</button>
        </div>

        {/* ۱. منبع */}
        <div style={{ marginBottom: 14 }}>
          {sectionTitle('۱', 'منبع داده')}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(Object.keys(SOURCE_META) as ChartSource[]).map(s => (
              <button key={s} onClick={() => setSource(s)} style={chip(source === s)}>
                {SOURCE_META[s].icon} {SOURCE_META[s].label}
              </button>
            ))}
          </div>
        </div>

        {/* ۲. بازه */}
        <div style={{ marginBottom: 14 }}>
          {sectionTitle('۲', 'بازه‌ی زمانی')}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(Object.keys(RANGE_META) as ChartRange[]).map(r => (
              <button key={r} onClick={() => setRange(r)} style={chip(range === r)}>
                {RANGE_META[r].icon} {RANGE_META[r].label}
              </button>
            ))}
          </div>
        </div>

        {/* ۳. نوع */}
        <div style={{ marginBottom: 14 }}>
          {sectionTitle('۳', 'نوع نمودار')}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(Object.keys(TYPE_META) as ChartType[]).map(t => (
              <button key={t} onClick={() => setType(t)} style={chip(type === t)}>
                {TYPE_META[t].icon} {TYPE_META[t].label}
              </button>
            ))}
          </div>
        </div>

        {/* ۴. سبک */}
        <div style={{ marginBottom: 14 }}>
          {sectionTitle('۴', 'سبک بصری')}
          <div style={{ display: 'flex', gap: 8 }}>
            {STYLES.map(s => (
              <button
                key={s.id}
                onClick={() => setStyleId(s.id)}
                style={{
                  flex: 1, padding: '8px 6px', borderRadius: 10, border: '1.5px solid',
                  borderColor: styleId === s.id ? 'var(--accent)' : 'var(--border)',
                  background: 'var(--bg-hover)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, fontFamily: 'inherit',
                }}
              >
                <div style={{ width: '70%', height: 5, borderRadius: 99, background: s.grad }} />
                <span style={{ fontSize: 10, color: styleId === s.id ? 'var(--accent-ink)' : 'var(--text-secondary)', fontWeight: styleId === s.id ? 700 : 400 }}>{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ۵. عنوان */}
        <div style={{ marginBottom: 14 }}>
          {sectionTitle('۵', 'عنوان')}
          <input
            value={title}
            onChange={e => { setTitle(e.target.value); setTitleTouched(true) }}
            placeholder={`${SOURCE_META[source].label} — ${RANGE_META[range].label}`}
            style={{
              width: '100%', padding: '9px 13px', borderRadius: 10,
              border: '1.5px solid var(--border)', background: 'var(--bg-hover)',
              fontSize: 13, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit',
            }}
          />
        </div>

        {/* پیش‌نمایش */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>پیش‌نمایش زنده (داده‌ی واقعی)</div>
          <div style={{ border: '1px dashed var(--border)', borderRadius: 14, padding: 10, background: 'var(--bg-hover)' }}>
            <ChartCard chart={draft} />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            onClick={onClose}
            style={{
              padding: '9px 18px', borderRadius: 10, border: '1px solid var(--border)',
              background: 'transparent', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer',
            }}
          >
            انصراف
          </button>
          <button
            onClick={add}
            style={{
              padding: '9px 22px', borderRadius: 10, border: 'none',
              background: 'var(--spark-amber)', color: '#241B3A', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', boxShadow: '0 2px 8px rgba(242,166,90,0.4)',
            }}
          >
            + افزودن به داشبورد
          </button>
        </div>

        <div style={{ marginTop: 10, fontSize: 10, color: 'var(--text-muted)', textAlign: 'center' }}>
          چارت مثل ویجت‌های دیگر در گرید داشبورد می‌نشیند — قابل جابه‌جایی، تغییر اندازه و مخفی‌کردن.
        </div>
      </div>
    </div>
  )
}
