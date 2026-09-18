import { useState, useEffect, useCallback, useMemo, useRef, type RefObject } from 'react'
import { GridLayout, useContainerWidth, useResponsiveLayout, verticalCompactor } from 'react-grid-layout'
import { absoluteStrategy } from 'react-grid-layout/core'
import type { Layout, LayoutItem, ResponsiveLayouts } from 'react-grid-layout'
import { useLang, dirOf } from '../lib/i18n'
import { toShamsi, toPersianNum } from '../lib/shamsi'
import QuickCapture from '../components/QuickCapture'
import TaskDialog, { type NewTaskData } from '../components/TaskDialog'
import TaskQuickAdd from '../components/TaskQuickAdd'
import ChartBuilder, { ChartCard, type ChartConfig } from '../components/ChartBuilder'
import { load, useApp, type RecurringTemplate } from '../lib/store'
import { seedTemplate, dailyCheck, type DailyCheckResult } from '../lib/recurrence'
import { isoOf } from '../lib/calendar/engine'
import { dueLabelFromISO } from '../lib/task-utils'
import { isoOfDate } from '../components/DashboardWidgets'
import { useSyncedState } from '../lib/sync/hooks'
import { useMoodDays } from '../lib/mood-store'
import { habitStateOfDay, tapQuality } from '../lib/habits-v2/bridge'
import type { HabitV2, GoalV2 } from '../lib/habits-v2/model'
import { todayKey, computeStreak, habitDayDone, progressiveDayInfo } from '../lib/habit-utils'
import type { Page } from '../App'
import type { MiniChartType } from '../components/ChartTypeMenu'
import ScalingWidget from '../components/ScalingWidget'
import {
  DASHBOARD_WIDGETS,
  getDefaultLayouts,
  DEFAULT_WIDGET_ORDER,
} from '../components/dashboard/dashboardLayout'
import {
  loadLayouts,
  saveLayouts,
  loadHidden,
  resetLayoutStore,
} from '../components/dashboard/dashboardLayoutStore'

// ═══════════════════════════════════════════════════════════════════════════════
// Dashboard — react-grid-layout v2 powered, fully customizable workspace.
// Uses useContainerWidth + useResponsiveLayout + GridLayout.
// ═══════════════════════════════════════════════════════════════════════════════

const CHARTS_KEY = 'lifeos.dashboard.charts'
const WEEK_TYPE_KEY = 'lifeos.dashboard.weekType'
const STORAGE_KEY = 'lifeos.dashboard.rgl.layout'

interface Props {
  onNavigate: (page: Page) => void
}

export default function Dashboard({ onNavigate }: Props) {
  const defaultLayouts = useMemo(() => getDefaultLayouts(), [])

  // ── Persisted state ──
  const [charts, setCharts] = useState<ChartConfig[]>(() => load<ChartConfig[]>(CHARTS_KEY, []))
  const [weekType, setWeekType] = useState<MiniChartType>(() => load<MiniChartType>(WEEK_TYPE_KEY, 'area'))

  // ── Load hidden from persisted data ──
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      return loadHidden(raw)
    } catch { return [] }
  })

  // ── Real data from store/sync ──
  const { tasks: storeTasks, setTasks: setStoreTasks, recurring, setRecurring, personalDates, addTask, addRecurring } = useApp()
  const [habits, setHabits] = useSyncedState<any[]>('lifeos.habits', [])
  // جلسات تمرکز — برای همگام بودن ویجت با پاک‌شدن جلسه هنگام برداشتن تیک عادت زمانی
  const [focusSessionsWidget, setFocusSessionsWidget] = useSyncedState<any[]>('lifeos.focus', [])
  // v2 — اهداف برای مسیر writeLog مشترک (لاگ عادت‌های پیشرفته روی زیرهدف فعال می‌نشیند)
  const [goalsV2, setGoalsV2] = useSyncedState<any[]>('lifeos.goals', [])

  // Use store tasks as the source of truth
  const tasks = storeTasks
  const [showCapture, setShowCapture] = useState(false)
  // ── افزودن تسک از خود داشبورد — مودال کوچک + گریز به مودال کامل ──
  // روزِ مقصد هر دو = روزِ انتخاب‌شده‌ی تقویم داشبورد
  const [showQuickAdd, setShowQuickAdd] = useState(false)
  const [showFullAdd, setShowFullAdd] = useState(false)
  const [showCharts, setShowCharts] = useState(false)
  const [selectedDate, setSelectedDate] = useState(new Date())
  // ── حس‌وحال — از استور مشترک ژورنال (db.mood) ──
  // قبلاً useState محلی بود و هرگز ذخیره نمی‌شد؛ حالا همان داده‌ی بخش ژورنال است:
  // کلیک در ویجت = ثبت در رکوردِ همان روزِ انتخاب‌شده‌ی تقویم داشبورد.
  const { entries: moodEntries, ready: moodReady, upsert: upsertMood } = useMoodDays()
  const selectedDayMoodISO = useMemo(
    () => `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`,
    [selectedDate],
  )
  const selectedMoodEntry = useMemo(
    () => moodEntries.find(e => e.date === selectedDayMoodISO) ?? null,
    [moodEntries, selectedDayMoodISO],
  )
  const mood = selectedMoodEntry?.mood ?? (moodReady ? 0 : 5)
  const energy = selectedMoodEntry?.energy ?? (moodReady ? 0 : 5)

  /** ثبت فوری در استور مشترک — همان لحظه در صفحه‌ی ژورنال هم دیده می‌شود */
  const persistMood = (patch: { mood?: number; energy?: number }) => {
    if (!selectedDayMoodISO) return
    const base = selectedMoodEntry ?? {
      id: `mood-${selectedDayMoodISO}`,
      date: selectedDayMoodISO,
      mood: 5,
      energy: 5,
      note: '',
      createdAt: Date.now(),
    }
    void upsertMood({ ...base, ...patch, updatedAt: Date.now() })
  }
  const [editMode, setEditMode] = useState(false)
  // Trash-can: track when a widget is being dragged in edit mode
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [overTrash, setOverTrash] = useState(false)
  // سطل زباله فقط بعد از ۲ ثانیه نگه‌داشتن ویجت ظاهر می‌شود
  const [trashReady, setTrashReady] = useState(false)
  const trashRef = useRef<HTMLDivElement>(null)

  // ── Persist non-layout data ──
  useEffect(() => { localStorage.setItem(CHARTS_KEY, JSON.stringify(charts)) }, [charts])
  useEffect(() => { localStorage.setItem(WEEK_TYPE_KEY, JSON.stringify(weekType)) }, [weekType])

  // ── Container width ──
  // measureBeforeMount: تا عرض «واقعی» اندازه‌گیری نشود GridLayout اصلاً mount
  // نمی‌شود — وگرنه یک رندر با عرض فرضی ۱۲۰۰ (breakpoint lg) انجام و چیدمان
  // کهنه‌ی همان breakpoint روی breakpoint واقعی (مثلاً xxs) ذخیره می‌شد —
  // دقیقاً همان باگ «مرتب‌سازی ذخیره نمی‌شود و برمی‌گردد».
  const { width, containerRef, mounted } = useContainerWidth({ initialWidth: 1200, measureBeforeMount: true })
  // وقتی داشبورد مخفی می‌شود (تب دیگر) عرض لحظه‌ای صفر می‌شود — آخرین عرض
  // مثبت را نگه می‌داریم تا breakpoint عوض نشود و هیچ بازچیدمان/ذخیره‌ای
  // در پس‌زمینه اتفاق نیفتد؛ با برگشتن، همه‌چیز دقیقاً سر جایش است.
  const lastWidthRef = useRef(1200)
  if (width > 0) lastWidthRef.current = width
  const gridWidth = width > 0 ? width : lastWidthRef.current

  // ── Hydration guard: prevent onLayoutChange from overwriting persisted layout on mount ──
  const hydrationRef = useRef(true)

  // ── Load persisted layouts ──
  // ⚠️ چارت‌های شخصی (chart:<id>) باید در همان layoutsِ اولیه باشند تا GridLayout
  // آن‌ها را first-class بشناسد — وگرنه synchronizeLayoutWithChildren با w:1,h:1
  // در پایین گرید می‌گذاردشان و در ذخیره هم جا می‌مانند.
  const initialLayouts = useMemo(() => {
    const base = loadLayouts(defaultLayouts)
    const persisted = load<ChartConfig[]>(CHARTS_KEY, [])
    const out: typeof base = {}
    for (const bp of Object.keys(base) as (keyof typeof base)[]) {
      const items = [...(base[bp] ?? [])]
      for (const c of persisted) {
        const id = `chart:${c.id}`
        if (!items.some(it => it.i === id)) {
          items.push({ i: id, x: 0, y: items.reduce((m, it) => Math.max(m, it.y + it.h), 0), w: 6, h: 4, minW: 3, minH: 3 })
        }
      }
      out[bp] = items
    }
    return out
  }, [defaultLayouts])

  // ── Responsive layout hook ──
  const {
    layout: currentLayout,
    breakpoint,
    cols,
    layouts: allLayouts,
    setLayouts,
  } = useResponsiveLayout({
    width: gridWidth,
    layouts: initialLayouts,
    onLayoutChange: (layout, layouts) => {
      setLayouts(layouts)
      // Skip saving during initial hydration to prevent race condition
      if (!hydrationRef.current) {
        saveLayouts(layouts, hidden)
      }
    },
  })

  // ── Mark hydration complete after first layout is settled ──
  // کلاس rgl-hydrating (غیرفعال‌کردن ترنزیشن‌ها) هم همین‌جا برداشته می‌شود —
  // قبلاً تا ابد می‌ماند و ترنزیشن‌های گرید را همیشه خاموش نگه می‌داشت.
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    // Use rAF to ensure the first layout render has completed
    const id = requestAnimationFrame(() => {
      hydrationRef.current = false
      setHydrated(true)
    })
    return () => cancelAnimationFrame(id)
  }, [])

  // مناسبت‌ها مستقیماً داخل CalendarWidget بارگذاری می‌شوند (آفلاین-اول،
  // برای «ماهِ نمایش‌داده‌شده» — نه فقط ماهِ روزِ انتخاب‌شده)

  // ── Derived data ──
  const today = new Date()
  const isViewingToday = selectedDate.toDateString() === today.toDateString()
  const doneTasks = tasks.filter(t => t.done).length
  const todayShamsi = toShamsi(today)

  // ویجت عادت‌ها — v2: وضعیت از daily_logs/زیرهدف فعال محاسبه می‌شود.
  // (writeLog مشترک بین ویجت و صفحه‌ی عادت‌ها — تغییرات دوطرفه و زنده است)
  const setNumericFromWidget = (_id: number, _v: number) => {
    void _id; void _v // کنترل عددی مستقیماً در ویجت با setValue v2 انجام می‌شود
  }

  const habitsForWidget = useMemo(() => {
    return (habits as any[]).map(h => ({ ...h, done: !!h.done }))
  }, [habits])
  const bestHabitStreak = habitsForWidget.length > 0 ? Math.max(0, ...habitsForWidget.map(h => h.streak)) : 0

  // ── Actions ──
  const toggleTask = (id: number) => setStoreTasks(ts => ts.map(t => t.id === id ? { ...t, done: !t.done } : t))

  // ── افزودن تسک از خود داشبورد (بدون رفتن به صفحه‌ی کارها) ──
  // روزِ پیش‌فرض مودال = روزِ انتخاب‌شده‌ی تقویم داشبورد — یعنی حتی وقتی روی
  // روز دیگری از تقویم هستی، تسک همان‌جا ساخته می‌شود.
  const isoOfDate = (d: Date): string => isoOf(d.getFullYear(), d.getMonth() + 1, d.getDate())
  const selectedDayISO = isoOfDate(selectedDate)
  const handleTaskDialogSave = (data: NewTaskData) => {
    // تسک تکرارشونده — همان مسیر صفحه‌ی کارها: قالب + نمونه‌های اولیه
    if (data.recurring) {
      const tpl: RecurringTemplate = {
        id: Date.now(),
        title: data.title,
        priority: data.priority,
        project: 'عمومی',
        energy: 1,
        time: data.time,
        tags: data.tags,
        notes: data.notes,
        goalId: data.goalId,
        reminders: data.reminders,
        recurrence: data.recurring,
        createdAt: Date.now(),
      }
      addRecurring(tpl)
      const instances = seedTemplate(tpl)
      if (instances.length) {
        setStoreTasks(ts => {
          const have = new Set(ts.filter(x => x.templateId != null && x.occurrence).map(x => `${x.templateId}:${x.occurrence}`))
          const fresh = instances.filter(x => !have.has(`${x.templateId}:${x.occurrence}`))
          return fresh.length ? [...ts, ...fresh] : ts
        })
      }
      return
    }
    // تسک عادی — همان شکلی که صفحه‌ی کارها می‌سازد
    addTask({
      id: Date.now(), title: data.title, done: false,
      priority: data.priority, project: 'عمومی', due: data.due,
      energy: 1, status: 'todo',
      notes: data.notes, goalId: data.goalId, dueDate: data.dueDate,
      time: data.time, tags: data.tags, reminders: data.reminders,
    })
  }

  // ── بررسی روزانه‌ی تسک‌های تکرارشونده — همان مدلِ صفحه‌ی کارها ──
  // داشبورد همیشه mount می‌ماند، پس اینجا جای درستی برای نگه‌داشتن تیک نیمه‌شب است.
  const runDailyCheckDash = () => {
    let res: DailyCheckResult = { toAdd: [], toRemove: [], lastGeneratedByTemplate: {} }
    setStoreTasks(ts => {
      res = dailyCheck(recurring, ts)
      if (res.toAdd.length === 0 && res.toRemove.length === 0) return ts
      let next = ts
      if (res.toRemove.length) next = next.filter(t => !res.toRemove.includes(t.id))
      const have = new Set(next.filter(x => x.templateId != null && x.occurrence).map(x => `${x.templateId}:${x.occurrence}`))
      const fresh = res.toAdd.filter(x => !have.has(`${x.templateId}:${x.occurrence}`))
      return fresh.length ? [...next, ...fresh] : next
    })
    // فقط وقتی مقداری واقعاً عوض می‌شود آرایه‌ی جدید برگردان — در غیر این صورت
    // همان رفرنس قبلی، تا effect به [recurring] دوباره اجرا نشود (حلقه‌ی رندر).
    setRecurring(rs => {
      let changed = false
      const next = rs.map(r => {
        const lg = res.lastGeneratedByTemplate[r.id]
        if (lg != null && r.lastGenerated !== lg) { changed = true; return { ...r, lastGenerated: lg } }
        return r
      })
      return changed ? next : rs
    })
  }
  useEffect(() => { runDailyCheckDash() }, [recurring])

  // تیک نیمه‌شب — اپ باز است و روز عوض شد → نمونه‌ی روزِ جدید
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const now = new Date()
      const next = new Date(now)
      next.setHours(24, 0, 0, 0)
      timer = setTimeout(() => { runDailyCheckDash(); schedule() }, next.getTime() - now.getTime() + 1000)
    }
    schedule()
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recurring])

  // افزودن سریع — فقط عنوان/یادداشت/ساعت؛ تاریخ = روزِ انتخاب‌شده، بقیه پیش‌فرض
  const handleQuickAddSave = (q: { title: string; notes?: string; time?: string }) => {
    addTask({
      id: Date.now(), title: q.title, done: false,
      priority: 'med', project: 'عمومی', due: dueLabelFromISO(selectedDayISO),
      energy: 1, status: 'todo',
      notes: q.notes, dueDate: selectedDayISO, time: q.time,
    })
  }
  // v2 — تیک ویجت = تپ چرخشی کامل/خالی از مسیر مشترک writeLog
  const toggleHabit = (id: number) => {
    const h = (habits as any[]).find(x => String(x.id) === String(id))
    if (!h) return
    const setters = { setHabits: setHabits as unknown as React.Dispatch<React.SetStateAction<HabitV2[]>>, setGoals: setGoalsV2 as unknown as React.Dispatch<React.SetStateAction<GoalV2[]>> }
    const st = habitStateOfDay(h as unknown as HabitV2, todayKey(), goalsV2)
    tapQuality(setters, h as unknown as HabitV2, todayKey(), st.quality === 'complete' ? 'empty' : 'complete', goalsV2)
  }

  const resetDashLayout = useCallback(() => {
    const fresh = resetLayoutStore(defaultLayouts)
    setLayouts(fresh)
    setHidden([])
    saveLayouts(fresh, [])
  }, [defaultLayouts, setLayouts])

  const toggleHide = useCallback((id: string) => {
    setHidden(h => {
      const next = h.includes(id) ? h.filter(x => x !== id) : [...h, id]
      saveLayouts(allLayouts, next)
      return next
    })
  }, [allLayouts])

  // ── Trash-can drag detection via document events ──
  // ویجت باید ۲ ثانیه گرفته شود تا سطل زباله ظاهر شود — بعد رها کردن روی
  // سطل، ویجت مخفی می‌شود (از حذف تصادفی جلوگیری می‌کند).
  // نکته: وضعیت درگ در ref نگه داشته می‌شود چون با تغییر trashReady اثر
  // دوباره ثبت می‌شود و متغیر داخل بستار از دست می‌رود.
  const draggingIdRef = useRef<string | null>(null)
  const trashReadyRef = useRef(false)
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!editMode) return

    const clearHold = () => {
      if (holdTimerRef.current) { clearTimeout(holdTimerRef.current); holdTimerRef.current = null }
    }

    const isOverTrash = (e: MouseEvent) => {
      if (!trashRef.current) return false
      const r = trashRef.current.getBoundingClientRect()
      return e.clientX >= r.left - 24 && e.clientX <= r.right + 24
        && e.clientY >= r.top - 24 && e.clientY <= r.bottom + 24
    }

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      // Ignore clicks on interactive elements
      if (target.closest('button, input, select, textarea, a, [role="button"]')) return
      const holder = target.closest('[data-widget-id]') as HTMLElement | null
      if (!holder) return
      draggingIdRef.current = holder.getAttribute('data-widget-id')
      setDraggingId(draggingIdRef.current)
      // بعد از ۲ ثانیه نگه‌داشتن، سطل ظاهر می‌شود
      clearHold()
      holdTimerRef.current = setTimeout(() => {
        trashReadyRef.current = true
        setTrashReady(true)
      }, 2000)
    }

    const onMouseMove = (e: MouseEvent) => {
      if (!draggingIdRef.current || !trashReadyRef.current) return
      setOverTrash(isOverTrash(e))
    }

    const onMouseUp = (e: MouseEvent) => {
      if (draggingIdRef.current && trashReadyRef.current && isOverTrash(e)) {
        toggleHide(draggingIdRef.current)
      }
      draggingIdRef.current = null
      trashReadyRef.current = false
      clearHold()
      setDraggingId(null)
      setOverTrash(false)
      setTrashReady(false)
    }

    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
      clearHold()
    }
  }, [editMode, toggleHide])

  // ── Visible widget IDs — ویجت‌های ثابت + چارت‌های شخصی (هر چارت = یک ویجت) ──
  const chartWidgetIds = useMemo(() => charts.map(c => `chart:${c.id}`), [charts])
  const visibleIds = useMemo(
    () => [...DEFAULT_WIDGET_ORDER.filter(id => !hidden.includes(id)), ...chartWidgetIds.filter(id => !hidden.includes(id))],
    [hidden, chartWidgetIds],
  )

  // ── Filter layout to only visible items ──
  const filteredLayout = useMemo(() => {
    return currentLayout.filter(item => visibleIds.includes(item.i))
  }, [currentLayout, visibleIds])

  // ── حداقل ارتفاع داینامیک تسک‌ها/عادت‌ها ──
  // دست‌کم ۳ آیتم کامل در ویجت دیده شود؛ اگر آیتم کمتری ثبت شده باشد
  // ویجت می‌تواند کوچک‌تر شود؛ بیشتر از ۳ تا → اسکرول داخلی مینیمال.
  const layoutWithDynamicMins = useMemo(() => {
    const minHFor = (id: string, base?: number): number | undefined => {
      const byCount = (n: number, full: number) => (n >= 3 ? full : n > 0 ? 4 : 3)
      if (id === 'tasks') return byCount(tasks.length, 5)
      if (id === 'habits') return byCount(habits.length, 6)
      return base
    }

    return filteredLayout.map(it => {
      const minH = minHFor(it.i, it.minH)
      return minH ? { ...it, minH, h: Math.max(it.h, minH) } : it
    })
  }, [filteredLayout, tasks.length, habits.length])

  // ── زبان ──
  const lang = useLang()

  // ── Render widget content ──
  const renderWidgetContent = useCallback((id: string) => {
    // چارت شخصی — id شکل «chart:<configId>» دارد
    if (id.startsWith('chart:')) {
      const cid = Number(id.slice(6))
      const cfg = charts.find(c => c.id === cid)
      if (!cfg) return null
      return (
        <ChartCard chart={cfg}
          onRemove={() => {
            setCharts(xs => xs.filter(x => x.id !== cid))
            setHidden(h => h.filter(x => x !== id))
          }}
          onChangeType={t => setCharts(xs => xs.map(x => x.id === cid ? { ...x, type: t } : x))}
        />
      )
    }
    switch (id) {
      case 'clock':  return <ClockWidget habitStreak={bestHabitStreak} />
      case 'stats':  return <StatsWidget doneTasks={doneTasks} taskTotal={tasks.length} habitStreak={bestHabitStreak} activeGoals={0} goalProgress={0} dailyScore={doneTasks > 0 ? Math.min(10, Math.round((doneTasks / Math.max(tasks.length, 1)) * 10)) : 0} />
      case 'quote':  return <QuoteWidget />
      case 'tasks':  return <TasksWidget tasks={tasks} onToggle={toggleTask} onNavigate={onNavigate} onCapture={() => setShowCapture(true)} isViewingToday={isViewingToday} viewDateISO={selectedDayISO} onAddTask={() => setShowQuickAdd(true)} />
      case 'mood':   return <MoodWidget mood={mood} energy={energy} onMoodChange={v => persistMood({ mood: v })} onEnergyChange={v => persistMood({ energy: v })} />
      case 'cal':    return <CalendarWidget selectedDate={selectedDate} onSelectDate={setSelectedDate} personalDates={personalDates} />
      case 'habits': return <HabitsWidget habits={habitsForWidget} onToggle={toggleHabit} onSetNumeric={setNumericFromWidget} onNavigate={onNavigate} viewDateISO={selectedDayISO} isToday={isViewingToday} />
      case 'week':   return <WeekWidget weekType={weekType} onWeekTypeChange={setWeekType} />
      case 'rhythm': return <RhythmWidget />
      default: return null
    }
  }, [doneTasks, tasks, toggleTask, onNavigate, isViewingToday, mood, energy, selectedDate, habitsForWidget, toggleHabit, weekType, selectedDayISO, charts, setCharts])

  // ── چارت تازه‌ساخت → فوراً به همه‌ی breakpoints اضافه شود ──
  // (برای درج first-class در گرید — توضیح بالای initialLayouts)
  const knownChartIdsRef = useRef<Set<string>>(new Set(charts.map(c => `chart:${c.id}`)))
  useEffect(() => {
    const fresh = charts.map(c => `chart:${c.id}`).filter(id => !knownChartIdsRef.current.has(id))
    if (fresh.length === 0) return
    fresh.forEach(id => knownChartIdsRef.current.add(id))
    {
      const out: Record<string, LayoutItem[]> = {}
      for (const bp of Object.keys(allLayouts)) out[bp] = [...(allLayouts[bp] ?? [])]
      let changed = false
      for (const bp of Object.keys(out)) {
        const items = [...(out[bp] ?? [])]
        for (const id of fresh) {
          if (!items.some(it => it.i === id)) {
            items.push({ i: id, x: 0, y: items.reduce((m, it) => Math.max(m, it.y + (it.h ?? 1)), 0), w: 6, h: 4, minW: 3, minH: 3 })
            changed = true
          }
        }
        if (changed) out[bp] = items
      }
      if (changed) setLayouts(out as ResponsiveLayouts)
    }
  }, [charts, setLayouts])
  // حذف چارت → آیتمش از همه‌ی breakpoints پاک شود
  useEffect(() => {
    const ids = new Set(charts.map(c => `chart:${c.id}`))
    {
      const out: Record<string, LayoutItem[]> = {}
      for (const bp of Object.keys(allLayouts)) out[bp] = [...(allLayouts[bp] ?? [])]
      let changed = false
      for (const bp of Object.keys(out)) {
        const list = out[bp] ?? []
        const filtered = list.filter(it => !it.i.startsWith('chart:') || ids.has(it.i))
        if (filtered.length !== list.length) { out[bp] = filtered; changed = true }
      }
      if (changed) setLayouts(out as ResponsiveLayouts)
    }
  }, [charts, setLayouts])

  return (
    <div style={{ padding: '28px 36px 48px', minHeight: '100%', position: 'relative' }}>
      <QuickCapture open={showCapture} onClose={() => setShowCapture(false)} />
      <TaskQuickAdd
        open={showQuickAdd}
        dayISO={selectedDayISO}
        onClose={() => setShowQuickAdd(false)}
        onSave={handleQuickAddSave}
        onOpenFull={() => { setShowQuickAdd(false); setShowFullAdd(true) }}
      />
      <TaskDialog
        open={showFullAdd}
        onClose={() => setShowFullAdd(false)}
        onSave={handleTaskDialogSave}
        defaultDueDate={selectedDayISO}
      />
      <ChartBuilder open={showCharts} onClose={() => setShowCharts(false)} onAdd={c => setCharts(xs => [...xs, c])} />

      {/* ── Header ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 22 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.03em' }}>
            {isViewingToday ? 'سلام، روز خوبی داشته باشی ✨' : `مرور ${toPersianNum(toShamsi(selectedDate).day)} ${toShamsi(selectedDate).monthName}`}
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>
            {todayShamsi.dayName}، {toPersianNum(todayShamsi.day)} {todayShamsi.monthName} {toPersianNum(todayShamsi.year)}
          </p>
          <div className="synapse-line" style={{ height: 2.5, width: 160, marginTop: 10, borderRadius: 99 }} />
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center' }}>
          {/* قفل/باز کردن چیدمان — انیمیشن قفل (Uiverse by mobinkakei) */}
          <LockToggle locked={!editMode} onToggle={() => setEditMode(e => !e)} />
          <button onClick={() => setShowCharts(true)} style={{
            background: 'var(--bg-elevated)', color: 'var(--accent-ink)', border: '1.5px solid var(--border)',
            borderRadius: 12, padding: '10px 16px', fontSize: 13, fontWeight: 700,
            cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'inherit',
          }}>📊 افزودن چارت</button>

        </div>
      </div>

      {/* ── Edit banner ── */}
      {editMode && (
        <div style={{
          marginBottom: 16, padding: '10px 16px', borderRadius: 12,
          background: 'rgba(75,63,114,0.14)', border: '1.5px dashed var(--accent)',
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>🧩 حالت ویرایش</span>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>ویجت را بکش تا جابه‌جا شود · بکش روی سطل زباله تا پنهان شود · از گوشه resize کن</span>
          <button onClick={resetDashLayout} style={{
            marginRight: 'auto', fontSize: 11.5, color: 'var(--text-muted)',
            background: 'transparent', border: '1px solid var(--border)',
            borderRadius: 9, padding: '5px 12px', cursor: 'pointer', fontFamily: 'inherit',
          }}>↺ بازنشانی چیدمان</button>
        </div>
      )}

      {/* ── بازگرداندن ویجت‌های حذف‌شده ── */}
      {editMode && hidden.length > 0 && (
        <div style={{
          marginBottom: 16, padding: '8px 14px', borderRadius: 12,
          background: 'var(--bg-elevated)', border: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
        }}>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginLeft: 4 }}>ویجت‌های حذف‌شده:</span>
          {hidden.map(id => {
            const isChart = id.startsWith('chart:')
            const meta = DASHBOARD_WIDGETS[id]
            if (!meta && !isChart) return null
            const cfg = isChart ? charts.find(c => c.id === Number(id.slice(6))) : null
            if (isChart && !cfg) return null
            return (
              <button
                key={id}
                onClick={() => toggleHide(id)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                  fontSize: 11.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                  color: 'var(--accent-ink)', background: 'var(--accent-soft)',
                  border: '1px solid var(--border)', borderRadius: 99,
                  padding: '3px 10px',
                }}
              >+ {isChart ? `📊 ${cfg!.title}` : `${meta!.icon} ${meta!.label}`}</button>
            )
          })}
        </div>
      )}

      {/* ── react-grid-layout grid ── */}
      <div ref={containerRef} className={`${editMode ? 'dashboard-edit-mode' : ''} ${hydrated ? '' : 'rgl-hydrating'}`}>
        {mounted && (
          <GridLayout
            width={gridWidth}
            layout={layoutWithDynamicMins}
            positionStrategy={absoluteStrategy}
            gridConfig={{
              cols,
              rowHeight: 30,
              margin: [16, 16] as [number, number],
              containerPadding: null,
              maxRows: Infinity,
            }}
            dragConfig={{
              enabled: editMode,
              cancel: 'button, input, select, textarea, a, [role="button"]',
              bounded: false,
              threshold: 5,
            }}
            resizeConfig={{
              enabled: editMode,
              handles: ['se', 'sw', 'ne', 'nw', 's', 'w', 'e', 'n'],
            }}
            compactor={verticalCompactor}
            className="dashboard-grid-layout"
            onLayoutChange={(layout) => {
              // چارت‌های شخصی: گرید اگر آیتمی را ندیده باشد، با w:1,h:1 پایین گرید
              // می‌گذاردش — این مقدارِ بی‌ارزش است. برای چارت‌ها مقدار ذخیره‌شده‌ی
              // قبلی (allLayouts) معتبرتر است؛ فقط اگر واقعاً درگ/ریسایز شده باشد
              // (w/h/x/y واقعی) جایگزین می‌کنیم.
              const prevBp = allLayouts[breakpoint] ?? []
              const merged = layout.map(l => {
                if (!l.i.startsWith('chart:')) return l
                if (l.w === 1 && l.h === 1) {
                  const prev = prevBp.find(p => p.i === l.i)
                  if (prev) return { ...prev }
                }
                return l
              })
              // چارت‌هایی که گرید اصلاً ندیده هم حفظ شوند
              const ids = new Set(merged.map(l => l.i))
              const kept = prevBp.filter(it => it.i.startsWith('chart:') && !ids.has(it.i))
              const finalLayout = kept.length > 0 ? [...merged, ...kept] : merged
              const updated = { ...allLayouts, [breakpoint]: finalLayout }
              setLayouts(updated)
              if (!hydrationRef.current) {
                saveLayouts(updated, hidden)
              }
            }}
            // ── ذخیره‌ی مستقیم بعد از درگ/ریسایز ──
            // onLayoutChange در برخی حالت‌ها (مثلاً اگر درگ فعال مانده باشد)
            // شلیک نمی‌شود و چیدمان ذخیره نمی‌شد — این دو تضمین می‌کنند که
            // هر جابه‌جایی/تغییر اندازه‌ای بلافاصله ذخیره می‌شود.
            onDragStop={(layout) => {
              const updated = { ...allLayouts, [breakpoint]: layout }
              setLayouts(updated)
              saveLayouts(updated, hidden)
            }}
            onResizeStop={(layout) => {
              const updated = { ...allLayouts, [breakpoint]: layout }
              setLayouts(updated)
              saveLayouts(updated, hidden)
            }}
          >
            {visibleIds.map(id => {
              const isChart = id.startsWith('chart:')
              const meta = DASHBOARD_WIDGETS[id]
              if (!meta && !isChart) return null
              // اندازه‌ی مرجع (طراحی پیش‌فرض) برای مقیاس‌پذیری محتوای ویجت
              // چارت شخصی: مرجع = ویجت هفته (عریض/کوتاه)
              const defL = isChart
                ? (DASHBOARD_WIDGETS.week.defaultLayout[breakpoint] ?? DASHBOARD_WIDGETS.week.defaultLayout.lg) as { w: number; h: number }
                : (meta!.defaultLayout[breakpoint] ?? meta!.defaultLayout.lg) as { w: number; h: number }
              const colW = (gridWidth - (cols - 1) * 16) / cols
              const baseW = defL.w * colW + (defL.w - 1) * 16
              const baseH = defL.h * 30 + (defL.h - 1) * 16
              // سقف زوم هر ویجت: جمله‌ی انگیزشی کم — تسک/عادت/چارت اصلاً بزرگ نشوند
              // (تا سه آیتم با اندازه‌ی ثابت دیده شود؛ بیشتر → اسکرول داخلی)
              const zoomCap = id === 'quote' ? 1.1 : id === 'tasks' || id === 'habits' || isChart ? 1 : undefined
              // ساعت: مقیاس فقط از ارتفاع — کشیدن چپ/راست ساعت را بزرگ نمی‌کند
              return (
                <div key={id} data-widget-id={id} className="rgl-widget-wrapper">
                  <ScalingWidget baseW={baseW} baseH={baseH} dir={dirOf(lang)} maxZoom={zoomCap} fitBy={id === 'clock' ? 'height' : 'both'}>
                    {renderWidgetContent(id)}
                  </ScalingWidget>
                </div>
              )
            })}
          </GridLayout>
        )}
      </div>

      {/* ── Trash can: بعد از ۲ ثانیه گرفتن ویجت ظاهر می‌شود ── */}
      {editMode && draggingId && trashReady && (
        <div
          ref={trashRef}
          style={{
            position: 'fixed', bottom: 24, left: '50%',
            zIndex: 50,
            width: 64,
            height: 64,
            borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: overTrash ? 'rgba(244,67,54,0.25)' : 'rgba(75,63,114,0.18)',
            border: `2px solid ${overTrash ? '#F44336' : 'rgba(75,63,114,0.3)'}`,
            boxShadow: overTrash ? '0 0 24px rgba(244,67,54,0.4)' : '0 4px 16px rgba(0,0,0,0.15)',
            transition: 'all 0.2s ease',
            animation: 'fade-up 0.25s ease',
            transform: `translateX(-50%) scale(${overTrash ? 1.15 : 1})`,
          }}
        >
          <span style={{ fontSize: overTrash ? 28 : 22, transition: 'font-size 0.15s' }}>🗑️</span>
        </div>
      )}
      {/* راهنمای سطل زباله */}
      {editMode && draggingId && !trashReady && (
        <div style={{
          position: 'fixed', bottom: 34, left: '50%', transform: 'translateX(-50%)',
          zIndex: 50, padding: '6px 14px', borderRadius: 99,
          background: 'rgba(36,27,58,0.85)', color: 'rgba(255,255,255,0.85)',
          fontSize: 11.5, fontWeight: 600, pointerEvents: 'none',
        }}>
          ⏳ برای حذف، ۲ ثانیه دیگر نگه دارید…
        </div>
      )}

    </div>
  )
}

// ── Re-export widgets for type resolution ──
import {
  ClockWidget, StatsWidget, QuoteWidget, TasksWidget,
  MoodWidget, CalendarWidget, HabitsWidget, WeekWidget, RhythmWidget,
} from '../components/DashboardWidgets'

// ── LockToggle — قفل/باز کردن حالت ویرایش داشبورد ──
// بر اساس طرح Uiverse.io by mobinkakei — دکمه‌ی گرد با انیمیشن قفل:
// قرمز = قفل (نمایش عادی)، سبز = باز (ویرایش فعال)
function LockToggle({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  return (
    <div className="btn-lock-wrap" title={locked ? 'باز کردن چیدمان — ویرایش ویجت‌ها' : 'قفل کردن چیدمان'}>
      <input
        id="dashLockInput"
        type="checkbox"
        className="inp-lock"
        checked={!locked}
        onChange={onToggle}
      />
      <label htmlFor="dashLockInput" className={`btn-lock ${locked ? '' : 'unlocked'}`}>
        <svg width="26" height="34" viewBox="0 0 28 40">
          <path className="bling" d="M4 16 L4 12 A10 10 0 0 1 24 12 L24 16" />
          <rect className="lockbody" x="2" y="16" width="24" height="18" rx="4" />
          <circle className="keyhole" cx="14" cy="24" r="2.6" />
          <line className="keyline" x1="14" y1="26" x2="14" y2="30" />
        </svg>
      </label>
    </div>
  )
}
