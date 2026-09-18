// ═══════════════════════════════════════════════════════════════════════════════
// insights — داده‌ی خالص ویجت «ثبات و ریتم» داشبورد
//
// از الگوی week-analysis پیروی می‌کند: ورودی = تسک‌ها + عادت‌ها (و اهداف v2)،
// خروجی = ساختارهای آماده‌ی رندر:
//   • InsightDay[]            — درصد تکمیل هر روزِ N روز اخیر (هیت‌مپ ۹۰ روزه)
//   • weekdayAverages         — میانگین تکمیل به تفکیک روز هفته (چارت قطبی)
//   • weekdayDistributions    — توزیع درصد تکمیل هر روز هفته (ریدج‌لاین)
// درصد تکمیل هر روز = میانگینِ (تسک‌های انجام‌شده/کل) و (عادت‌های کامل/کل)
// — همان قاعده‌ی dayCompletionPct در week-analysis.
// ═══════════════════════════════════════════════════════════════════════════════

import type { Task } from './store'
import type { HabitV2, GoalV2 } from './habits-v2/model'
import { habitStateOfDay } from './habits-v2/bridge'

export interface InsightDay {
  iso: string
  jsDay: number            // getDay(): 0=یکشنبه … 6=شنبه
  pct: number              // 0..100 — درصد تکمیل روز
  tasksDone: number
  tasksTotal: number
  habitsDone: number
  habitsTotal: number
  isToday: boolean
}

const isoOf = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** درصد تکمیل روز از جفت (انجام‌شده/کل) تسک و عادت — میانگین وزنی مثل week-analysis */
function completionPct(t: { done: number; total: number }, h: { done: number; total: number }): number {
  const tp = t.total > 0 ? (t.done / t.total) * 100 : 0
  const hp = h.total > 0 ? (h.done / h.total) * 100 : 0
  if (t.total > 0 && h.total > 0) return Math.round((tp + hp) / 2)
  if (t.total > 0) return Math.round(tp)
  return Math.round(hp)
}

/** N روز اخیر (شامل امروز) — قدیمی‌ترین اول */
export function lastNDays(n: number): Date[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - (n - 1 - i))
    return d
  })
}

export function buildInsightDays(opts: {
  tasks: Task[]
  habits: HabitV2[]
  goals?: GoalV2[]
  days?: number
}): InsightDay[] {
  const n = Math.max(7, Math.min(365, opts.days ?? 90))
  const dates = lastNDays(n)
  const todayIso = isoOf(new Date())

  const tasksByDate = new Map<string, { done: number; total: number }>()
  for (const t of opts.tasks) {
    if (!t.dueDate) continue
    const agg = tasksByDate.get(t.dueDate) ?? { done: 0, total: 0 }
    agg.total++
    if (t.done || t.status === 'done') agg.done++
    tasksByDate.set(t.dueDate, agg)
  }

  return dates.map(d => {
    const iso = isoOf(d)
    const t = tasksByDate.get(iso) ?? { done: 0, total: 0 }
    let habitsDone = 0
    for (const h of opts.habits) {
      if (habitStateOfDay(h, iso, opts.goals).quality === 'complete') habitsDone++
    }
    const h = { done: habitsDone, total: opts.habits.length }
    return {
      iso,
      jsDay: d.getDay(),
      pct: completionPct(t, h),
      tasksDone: t.done,
      tasksTotal: t.total,
      habitsDone,
      habitsTotal: opts.habits.length,
      isToday: iso === todayIso,
    }
  })
}

export interface WeekdayAggregate {
  jsDay: number
  label: string        // حرف اول — ش، ی، …
  full: string         // نام کامل
  avg: number          // میانگین درصد تکمیل (0..100)
  days: number         // تعداد روزهای نمونه
  values: number[]     // نمونه‌های خام (برای ریدج‌لاین)
}

/** ترتیب هفته‌ی ایرانی: شنبه … جمعه */
const WEEK_ORDER: { jsDay: number; label: string; full: string }[] = [
  { jsDay: 6, label: 'ش', full: 'شنبه' },
  { jsDay: 0, label: 'ی', full: 'یکشنبه' },
  { jsDay: 1, label: 'د', full: 'دوشنبه' },
  { jsDay: 2, label: 'س', full: 'سه‌شنبه' },
  { jsDay: 3, label: 'چ', full: 'چهارشنبه' },
  { jsDay: 4, label: 'پ', full: 'پنجشنبه' },
  { jsDay: 5, label: 'ج', full: 'جمعه' },
]

/** گروه‌بندی روزها بر اساس روز هفته + میانگین و نمونه‌ها */
export function weekdayAggregates(days: InsightDay[]): WeekdayAggregate[] {
  return WEEK_ORDER.map(({ jsDay, label, full }) => {
    const values = days.filter(d => d.jsDay === jsDay).map(d => d.pct)
    const avg = values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0
    return { jsDay, label, full, avg, days: values.length, values }
  })
}

/**
 * تخمین چگالی هسته‌ای (KDE) — همان الگوریتم سبک بدون کتابخانه.
 * ورودی: نمونه‌ها + نقاط ارزیابی + پهنای باند.
 */
export function kde(samples: number[], points: number[], bandwidth: number): number[] {
  if (samples.length === 0 || bandwidth <= 0) return points.map(() => 0)
  return points.map(x => {
    let sum = 0
    for (const s of samples) {
      const u = (x - s) / bandwidth
      sum += Math.exp(-0.5 * u * u)
    }
    return sum / (samples.length * bandwidth * Math.sqrt(2 * Math.PI))
  })
}

/** درون‌یابی خطی بین دو رنگ RGB — برای مقیاس رنگی ریدج‌لاین */
export function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * Math.max(0, Math.min(1, t))))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}
