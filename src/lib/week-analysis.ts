// ═══════════════════════════════════════════════════════════════════════════════
// week-analysis — داده‌ی واقعی «هفته‌ی گذشته» برای ویجت داشبورد
//
// برای هر روزِ هفته (طبق تنظیم «شروع هفته»):
//   • tasks: تسک‌های انجام‌شده / تسک‌های آن روز (بر پایه‌ی dueDate)
//   • habits: عادت‌های کامل‌شده / کل عادت‌ها (v2 daily_logs)
//   • mood/energy: از استور مشترک ژورنال (0 = بدون ثبت)
// برچسب روزها با حرف اول نام روز فارسی — ترتیب از روز شروع هفته.
// ═══════════════════════════════════════════════════════════════════════════════

import type { Task } from './store'
import type { MoodEntry } from './mood-store'
import type { HabitV2, GoalV2 } from './habits-v2/model'
import { habitStateOfDay } from './habits-v2/bridge'
import type { WeekStartKey } from './store'

export interface WeekDayStat {
  iso: string
  label: string          // حرف اول نام روز (ش، ی، …)
  fullDayName: string    // نام کامل روز هفته (شنبه، …)
  tasksDone: number
  tasksTotal: number     // تسک‌های due در آن روز
  habitsDone: number
  habitsTotal: number
  mood: number           // 0..10 — 0 = بدون ثبت
  energy: number         // 0..10 — 0 = بدون ثبت
  hasData: boolean       // آیا هیچ داده‌ای (تسک/عادت/حس‌وحال) دارد؟
  isToday: boolean
}

/** JS getDay(): 0=یکشنبه … 6=شنبه */
const JS_DAY = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'] as const

/** شنبه=6، دوشنبه=1، یکشنبه=0 (مقادیر getDay) */
const WEEK_START_JS_DAY: Record<WeekStartKey, number> = {
  saturday: 6,
  sunday: 0,
  monday: 1,
}

const isoOfDate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** هفته‌ی جاری (شامل امروز) — ۷ روز از روز شروع هفته */
export function currentWeekDays(weekStart: WeekStartKey): Date[] {
  const today = new Date()
  const startOffset = WEEK_START_JS_DAY[weekStart]
  const start = new Date(today)
  start.setDate(today.getDate() - ((today.getDay() - startOffset + 7) % 7))
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    return d
  })
}

/** آخرین ۷ روز (مستقل از شروع هفته) — برای حالت «هفته‌ی گذشته‌ی متحرک» */
export function last7Days(): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - (6 - i))
    return d
  })
}

export function buildWeekStats(opts: {
  weekStart: WeekStartKey
  mode: 'calendar' | 'rolling'
  tasks: Task[]
  habits: HabitV2[]
  goals?: GoalV2[]
  moodEntries: MoodEntry[]
}): WeekDayStat[] {
  const days = opts.mode === 'calendar' ? currentWeekDays(opts.weekStart) : last7Days()
  const todayIso = isoOfDate(new Date())
  const moodByDate = new Map(opts.moodEntries.map(e => [e.date, e]))

  // تسک‌های dated — گروه‌بندی بر اساس dueDate
  const tasksByDate = new Map<string, { done: number; total: number }>()
  for (const t of opts.tasks) {
    if (!t.dueDate) continue
    const agg = tasksByDate.get(t.dueDate) ?? { done: 0, total: 0 }
    agg.total++
    if (t.done || t.status === 'done') agg.done++
    tasksByDate.set(t.dueDate, agg)
  }

  return days.map(d => {
    const iso = isoOfDate(d)
    const jsDay = d.getDay()
    const t = tasksByDate.get(iso) ?? { done: 0, total: 0 }
    let habitsDone = 0
    for (const h of opts.habits) {
      if (habitStateOfDay(h, iso, opts.goals).quality === 'complete') habitsDone++
    }
    const m = moodByDate.get(iso)
    return {
      iso,
      label: JS_DAY[jsDay].slice(0, 1),
      fullDayName: JS_DAY[jsDay],
      tasksDone: t.done,
      tasksTotal: t.total,
      habitsDone,
      habitsTotal: opts.habits.length,
      mood: m?.mood ?? 0,
      energy: m?.energy ?? 0,
      hasData: t.total > 0 || opts.habits.length > 0 || !!m,
      isToday: iso === todayIso,
    }
  })
}

/** درصد انجام یک روز برای رتبه‌بندی (۰..۱۰۰) */
export function dayCompletionPct(d: WeekDayStat): number {
  const taskPct = d.tasksTotal > 0 ? (d.tasksDone / d.tasksTotal) * 100 : 0
  const habitPct = d.habitsTotal > 0 ? (d.habitsDone / d.habitsTotal) * 100 : 0
  // میانگین وزنی — اگر هر دو موجود باشند، میانگین؛ وگرنه هر کدام که هست
  if (d.tasksTotal > 0 && d.habitsTotal > 0) return Math.round((taskPct + habitPct) / 2)
  if (d.tasksTotal > 0) return Math.round(taskPct)
  return Math.round(habitPct)
}
