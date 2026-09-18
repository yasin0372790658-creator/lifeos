import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { collectDeletedIds, mirrorOwnedCollection, pullOwnedCollection } from './sync/mirror'
import { putProfileRow, getProfileRow, PROFILE_ROW_ID } from './sync/db'
import { recordUpdate } from './sync/operations'
import { getSyncState, subscribeSyncState } from './sync/state'

// ─── Types ─────────────────────────────────────────────────────────────────────

export type ModuleKey =
  | 'habits'
  | 'library'
  | 'timer'
  | 'mood'

export type ThemeMode = 'light' | 'dark' | 'auto'
export type FontKey = 'Vazirmatn' | 'Estedad' | 'Shabnam'
export type CalendarKey = 'shamsi' | 'gregorian'
export type TimeFormatKey = '24h' | '12h'
export type WeekStartKey = 'saturday' | 'sunday' | 'monday'
export type TerminologyMode = 'generic' | 'original'

export interface InboxItem {
  id: number
  text: string
  type: 'task' | 'note' | 'link' | 'voice' | 'file' | 'book'
  createdAt: number
}

export type Priority = 'high' | 'med' | 'low'

export interface Task {
  id: number
  title: string
  done: boolean
  priority: Priority
  project: string
  due: string
  energy: 1 | 2 | 3
  status: 'todo' | 'doing' | 'done'
  notes?: string   // توضیحات اختیاری
  goalId?: number  // هدف مرتبط (اختیاری)
  dueDate?: string // تاریخ دقیق ISO: YYYY-MM-DD (اختیاری)
  time?: string    // ساعت انجام: HH:MM (اختیاری)
  tags?: string[]  // تگ‌ها (اختیاری)
  reminders?: string[] // یادآوری‌ها — ISO datetime (تا ۲ عدد)
  templateId?: number // اگر ناشی از یک تسک تکرارشونده است — id قالب
  occurrence?: string // تاریخ ISO نمونه‌ی تکرار (همان روزِ وقوع)
}

export const defaultTasks: Task[] = []

// ---------- تسک‌های تکرارشونده ----------

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly' | 'yearly'

/** پیکربندی تکرار — قالب ذخیره می‌شود و نمونه‌هایش در لیست کارها مادی می‌شوند */
export interface Recurrence {
  freq: RecurrenceFreq
  interval: number        // هر N واحد (هر ۲ هفته، هر ۳ ماه، …)
  weekDays: number[]      // هفتگی: 0=شنبه … 6=جمعه
  monthDay?: number       // ماهانه: روزِ ماه (۱..۳۱، به روز آخر ماه بسته می‌شود)
  month?: number          // سالانه: ماه (۱..۱۲)
  endDate?: string        // پایان تکرار — ISO (اختیاری)
}

export interface RecurringTemplate {
  id: number
  title: string
  priority: Priority
  project: string
  energy: 1 | 2 | 3
  time?: string
  tags?: string[]
  notes?: string
  goalId?: number
  reminders?: string[]
  recurrence: Recurrence
  createdAt: number
  lastGenerated?: string // آخرین روزی که نمونه‌هایش مادی شده‌اند — ادامه‌ی تولید از اینجا
}

export interface PersonalDate {
  id: string
  title: string
  date: string // ISO date YYYY-MM-DD
  type: 'birthday' | 'anniversary' | 'reminder' | 'exam' | 'event' | 'other'
  icon: string
  color: string
  note: string
  recurrence: 'none' | 'yearly' | 'monthly'
  createdAt: number
  updatedAt: number
}

export interface Profile {
  name: string
  characterName: string
  interests: string[]
  gender: 'male' | 'female' | ''
  calendar: CalendarKey
  weekStart: WeekStartKey
  onboarded: boolean
  // For future license activation — saved locally, never sent anywhere
  supportEmail: string
  // ── حساب کاربری (پروفایل) — از طریق سیستم sync بین دستگاه‌ها جابه‌جا می‌شود ──
  /** نام کاربری کوتاه (با @) — نمایشی، مثل @ali */
  username: string
  /** عکس پروفایل — data-URL فشرده‌ی WebP (~چند ده KB) */
  avatar: string
  /** شغل / عنوان کاری */
  job: string
  /** خلاصه‌ای از خودم — بیو کوتاه */
  bio: string
  /** تاریخ تولد — ISO میلادی (YYYY-MM-DD)؛ ذخیره‌سازی مشترک با بقیه‌ی اپ */
  birthday: string
  /** محل زندگی */
  location: string
  /** وب‌سایت / لینک شخصی */
  website: string
}

export interface Settings {
  theme: ThemeMode
  font: FontKey
  accent: string
  density: 'cozy' | 'compact'
  calendar: CalendarKey
  timeFormat: TimeFormatKey // نمایش زمان: ۲۴ساعته یا ۱۲ساعته (AM/PM) — فقط نمایش؛ ذخیره همیشه ۲۴ساعته است
  tasksCalendarType: 'shamsi' | 'gregorian' | 'qamari' // نوع تقویم نمای تقویمی بخش کارها
  weekStart: WeekStartKey
  reminderTone: 'formal' | 'character'
  modules: Record<ModuleKey, boolean>
  habitTerminology: TerminologyMode
  // سایدبار جمع‌شده (فقط آیکون‌ها) — نمایشی است، در تنظیمات هم قابل تغییر
  sidebarCollapsed: boolean
}

// ─── Defaults ──────────────────────────────────────────────────────────────────

export const defaultModules: Record<ModuleKey, boolean> = {
  habits: false,
  library: false,
  timer: false,
  mood: false,
}

export const defaultSettings: Settings = {
  theme: 'light',
  font: 'Vazirmatn',
  accent: '#4B3F72',
  density: 'cozy',
  calendar: 'shamsi',
  timeFormat: '24h',
  tasksCalendarType: 'shamsi',
  weekStart: 'saturday',
  reminderTone: 'character',
  modules: { ...defaultModules },
  habitTerminology: 'generic',
  sidebarCollapsed: false,
}

const defaultProfile: Profile = {
  name: '',
  characterName: '',
  interests: [],
  gender: '',
  calendar: 'shamsi',
  weekStart: 'saturday',
  onboarded: false,
  supportEmail: '',
  username: '',
  avatar: '',
  job: '',
  bio: '',
  birthday: '',
  location: '',
  website: '',
}

export const MODULE_LABELS: Record<ModuleKey, { label: string; desc: string; icon: string }> = {
  habits: { label: 'عادت‌ها', desc: 'سه نوع عادت + حالت دوره‌ای', icon: '🔄' },

  library: { label: 'کتابخانه', desc: 'کتاب‌های خوانده‌شده و در حال خواندن', icon: '📚' },
  timer: { label: 'تایمر فوکوس', desc: 'پومودورو و جلسه‌ی تمرکز', icon: '⏱️' },
  mood: { label: 'ژورنال‌نویسی', desc: 'ژورنال روزانه — خلق‌وخو، انرژی، متن و صوت هر روز', icon: '📖' },
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as T
    if (Array.isArray(fallback)) return parsed
    if (parsed && typeof parsed === 'object') {
      return { ...(fallback as object), ...(parsed as object) } as T
    }
    return fallback
  } catch {
    return fallback
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!m) return `rgba(75,63,114,${alpha})`
  const r = parseInt(m[1], 16)
  const g = parseInt(m[2], 16)
  const b = parseInt(m[3], 16)
  return `rgba(${r},${g},${b},${alpha})`
}

// ─── Context ───────────────────────────────────────────────────────────────────

interface Store {
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => void
  setModule: (key: ModuleKey, on: boolean) => void
  profile: Profile
  setProfile: (p: Profile) => void
  dark: boolean
  inbox: InboxItem[]
  addToInbox: (text: string, type?: InboxItem['type']) => void
  removeFromInbox: (id: number) => void
  clearInbox: () => void
  tasks: Task[]
  setTasks: (updater: (ts: Task[]) => Task[]) => void
  addTask: (t: Task) => void
  recurring: RecurringTemplate[]
  setRecurring: (updater: (rs: RecurringTemplate[]) => RecurringTemplate[]) => void
  addRecurring: (t: RecurringTemplate) => void
  removeRecurring: (id: number) => void
  personalDates: PersonalDate[]
  addPersonalDate: (pd: PersonalDate) => void
  updatePersonalDate: (id: string, patch: Partial<PersonalDate>) => void
  removePersonalDate: (id: string) => void
}

const Ctx = createContext<Store | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(() => load('lifeos.settings', defaultSettings))
  const [profile, setProfile] = useState<Profile>(() => {
    const p = load<Profile>('lifeos.profile', defaultProfile)
    // مهاجرت نرم — نصب‌های قدیمی‌تر کلیدهای جدید را ندارند
    return { ...defaultProfile, ...p }
  })
  const [inbox, setInbox] = useState<InboxItem[]>(() => load<InboxItem[]>('lifeos.inbox', []))
  const [tasks, setTasksState] = useState<Task[]>(() => load<Task[]>('lifeos.tasks', defaultTasks))
  const [personalDates, setPersonalDates] = useState<PersonalDate[]>(() => load<PersonalDate[]>('lifeos.personalDates', []))

  // ── Mirror tasks/inbox/recurring into IndexedDB + op log (debounced) ──
  // این سه مجموعه در لایه‌ی UI «localStorage-owned» هستند؛ آینه آن‌ها را به IDB
  // و گزارش عملیات می‌برد تا بکاپ/رله/Syncthing همان داده‌ی UI را ببینند.
  // حذف‌ها: در لحظه‌ی هر ویرایش، شناسه‌های حذف‌شده از وضعیتِ «قبلی» گرفته و در
  // صف flush می‌شوند — تا حالا حذفِ تسک/ورودی هرگز به دستگاه‌های دیگر منتقل
  // نمی‌شد. (تسک/ورودی/الگوهای تکراری: هر سه deletion-aware شدند.)
  // ورودیِ ریموت: pullOwnedCollection بعد از هر سیکل sync، تغییرات اعمال‌شده‌ی
  // دستگاه دیگر را به localStorage برمی‌گرداند تا UI آن‌ها را نشان دهد.
  const [recurring, setRecurringState] = useState<RecurringTemplate[]>(() => load<RecurringTemplate[]>('lifeos.recurring', []))
  const prevOwnedRef = useRef<{ tasks: Task[]; inbox: InboxItem[]; recurring: RecurringTemplate[] }>({
    tasks: [], inbox: [], recurring: [],
  })
  const deletedQueueRef = useRef<{ task: string[]; inbox: string[]; recurring: string[] }>({
    task: [], inbox: [], recurring: [],
  })
  const captureDeletes = (kind: 'task' | 'inbox' | 'recurring', prev: any[], next: any[]) => {
    const ids = collectDeletedIds(prev, next)
    if (ids.length > 0) deletedQueueRef.current[kind].push(...ids)
  }

  useEffect(() => { localStorage.setItem('lifeos.settings', JSON.stringify(settings)) }, [settings])

  // ── Profile sync — حساب کاربری هم مثل بقیه‌ی داده‌ها بین دستگاه‌ها سفر می‌کند ──
  // خروجی: هر ویرایش → localStorage + ردیف IDB (id='me') + یک update op.
  // ورودی: بعد از هر سیکل sync، ردیف ریموتِ جدیدتر اعمال می‌شود (پایین، pull).
  const lastProfileSyncRef = useRef<string | null>(null)
  const lastProfileWriteAtRef = useRef(0)
  useEffect(() => {
    localStorage.setItem('lifeos.profile', JSON.stringify(profile))
    const snap = JSON.stringify(profile)
    const prev = lastProfileSyncRef.current
    lastProfileSyncRef.current = snap
    const row = { ...profile, updatedAt: Date.now(), deletedAt: null }
    if (prev === null) {
      // اولین نصب/مونت: فقط ردیف IDB را بساز (op ثبت نشود — ویرایش کاربر نیست)
      putProfileRow(row).catch(() => {})
      return
    }
    if (snap === prev) return
    lastProfileWriteAtRef.current = Date.now()
    putProfileRow(row).catch(() => {})
    recordUpdate('profile', PROFILE_ROW_ID, row, { ...profile }).catch(() => {})
  }, [profile])

  useEffect(() => { localStorage.setItem('lifeos.inbox', JSON.stringify(inbox)) }, [inbox])
  useEffect(() => { localStorage.setItem('lifeos.tasks', JSON.stringify(tasks)) }, [tasks])
  useEffect(() => { localStorage.setItem('lifeos.personalDates', JSON.stringify(personalDates)) }, [personalDates])
  useEffect(() => { localStorage.setItem('lifeos.recurring', JSON.stringify(recurring)) }, [recurring])

  // Capture deletions at edit time (prev state is exact here — no stale closure).
  // suppressCapture: after a remote-pull reload the prev→next diff is NOT a user
  // deletion — it's the remote soft-delete being reflected in the UI. Without
  // this guard we would record a second (echo) delete op for every remote removal.
  const suppressCaptureRef = useRef(false)
  useEffect(() => {
    if (suppressCaptureRef.current) {
      suppressCaptureRef.current = false
    } else {
      captureDeletes('task', prevOwnedRef.current.tasks, tasks)
      captureDeletes('inbox', prevOwnedRef.current.inbox, inbox)
      captureDeletes('recurring', prevOwnedRef.current.recurring, recurring)
    }
    prevOwnedRef.current = { tasks, inbox, recurring }
  }, [tasks, inbox, recurring])

  useEffect(() => {
    const t = setTimeout(() => {
      const q = deletedQueueRef.current
      // capture → clear → flush (mirrorOwnedCollection records delete ops itself)
      const dels = { task: q.task, inbox: q.inbox, recurring: q.recurring }
      q.task = []; q.inbox = []; q.recurring = []
      mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: tasks, deletedIds: dels.task }).catch(() => {})
      mirrorOwnedCollection({ entity: 'inbox', tableName: 'inbox', items: inbox, deletedIds: dels.inbox }).catch(() => {})
      mirrorOwnedCollection({ entity: 'recurring', tableName: 'recurring', items: recurring, deletedIds: dels.recurring }).catch(() => {})
    }, 400)
    return () => clearTimeout(t)
  }, [tasks, inbox, recurring])

  // ── Inbound: remote-applied rows → localStorage → UI ──
  // subscribeSyncState fires after every sync cycle; the pull is debounced and
  // a version guard prevents echoing remote rows back out as new local edits.
  useEffect(() => {
    let cancelled = false
    let lastPull = 0
    const pullTimers: ReturnType<typeof setTimeout>[] = []
    const pull = () => {
      const now = Date.now()
      if (now - lastPull < 1500) return
      lastPull = now
      const t = setTimeout(async () => {
        if (cancelled) return
        try {
          const s1 = await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')
          const s2 = await pullOwnedCollection('inbox', 'inbox', 'lifeos.inbox')
          const s3 = await pullOwnedCollection('recurring', 'recurring', 'lifeos.recurring')
          // Profile: ردیف ریموتِ جدیدتر → UI (محافظ echo: فقط اگر جدیدتر از
          // آخرین نوشتنِ محلی باشد و محتوایش با چیزی که خودمان نوشته‌ایم فرق کند)
          try {
            const row = await getProfileRow()
            if (row && !row.deletedAt) {
              const { id, entity, createdAt, updatedAt, deletedAt, ...rest } = row
              const remoteSnap = JSON.stringify(rest)
              if (remoteSnap !== lastProfileSyncRef.current && (updatedAt ?? 0) > lastProfileWriteAtRef.current) {
                lastProfileSyncRef.current = remoteSnap
                setProfile(rest as Profile)
              }
            }
          } catch { /* profile pull is best-effort */ }
          const changed = (s1.added + s1.updated + s1.removed + s2.added + s2.updated + s2.removed + s3.added + s3.updated + s3.removed) > 0
          if (changed) {
            // Reload the UI store from localStorage — this is what makes remote
            // changes visible without a page reload. The resulting state effect
            // must not be captured as user deletions (suppress once).
            suppressCaptureRef.current = true
            setTasksState(load<Task[]>('lifeos.tasks', []))
            setInbox(load<InboxItem[]>('lifeos.inbox', []))
            setRecurringState(load<RecurringTemplate[]>('lifeos.recurring', []))
          }
        } catch { /* pull is best-effort */ }
      }, 300)
      pullTimers.push(t)
    }
    const unsub = subscribeSyncState(() => { if (getSyncState().syncStatus === 'synced') pull() })
    // Pull after cloud-backup restore too (restore writes IDB directly)
    window.addEventListener('lifeos:restored', pull)
    return () => { cancelled = true; unsub(); window.removeEventListener('lifeos:restored', pull); pullTimers.forEach(t => clearTimeout(t)) }
  }, [])

  // حالت «خودکار»: گوش دادن زنده به تم سیستم‌عامل — قبلاً فقط موقع تغییر
  // تنظیمات چک می‌شد و تغییر تم ویندوز را نمی‌دید (باگ حالت خودکار).
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener?.('change', fn)
    return () => mq.removeEventListener?.('change', fn)
  }, [])

  const dark = useMemo(() => {
    if (settings.theme === 'dark') return true
    if (settings.theme === 'light') return false
    return systemDark
  }, [settings.theme, systemDark])

  const value: Store = {
    settings,
    updateSettings: patch => setSettings(s => ({ ...s, ...patch })),
    setModule: (key, on) =>
      setSettings(s => ({ ...s, modules: { ...s.modules, [key]: on } })),
    profile,
    setProfile,
    dark,
    inbox,
    addToInbox: (text, type = 'task') =>
      setInbox(items => [{ id: Date.now(), text, type, createdAt: Date.now() }, ...items]),
    removeFromInbox: id => setInbox(items => items.filter(i => i.id !== id)),
    clearInbox: () => setInbox([]),
    tasks,
    setTasks: updater => setTasksState(ts => updater(ts)),
    addTask: t => setTasksState(ts => [...ts, t]),
    recurring,
    setRecurring: updater => setRecurringState(rs => updater(rs)),
    addRecurring: t => setRecurringState(rs => [...rs, t]),
    removeRecurring: id => setRecurringState(rs => rs.filter(r => r.id !== id)),
    personalDates,
    addPersonalDate: pd => setPersonalDates(pds => [...pds, pd]),
    updatePersonalDate: (id, patch) => setPersonalDates(pds => pds.map(pd => pd.id === id ? { ...pd, ...patch, updatedAt: Date.now() } : pd)),
    removePersonalDate: id => setPersonalDates(pds => pds.filter(pd => pd.id !== id)),
  }

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp(): Store {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp must be used inside AppProvider')
  return v
}
