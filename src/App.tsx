import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { RechartsThemeProvider, lightTheme, darkTheme } from 'recharts'
import { AppProvider, useApp, hexToRgba } from './lib/store'
import Sidebar from './components/Sidebar'
import QuickCapture from './components/QuickCapture'
import ReminderToasts from './components/ReminderToasts'
import Onboarding from './components/Onboarding'
import Dashboard from './pages/Dashboard'
import Tasks from './pages/Tasks'
import Habits from './pages/Habits'
import Goals from './pages/Goals'
import Inbox from './pages/Inbox'
import Journal from './pages/Journal'
import Library from './pages/Library'
import FocusTimer from './pages/FocusTimer'
import MoodEnergy from './pages/MoodEnergy'
import Settings from './pages/Settings'
import { initSync } from './lib/sync'
import ErrorBoundary from './components/ErrorBoundary'
import { migrateFromLocalStorage, repairLibraryFromIdb } from './lib/sync/db'
import { ensureYearSynced, silentDiffCheck } from './lib/calendarEvents'
import { startReminderEngine, type ReminderPayload } from './lib/reminders'

export type Page =
  | 'dashboard' | 'tasks' | 'habits' | 'goals'
  | 'inbox' | 'journal' | 'library' | 'timer'
  | 'mood' | 'settings'

const FONT_FAMILIES: Record<string, string> = {
  Vazirmatn: "'Vazirmatn', system-ui, sans-serif",
  Estedad: "'Estedad', 'Vazirmatn', system-ui, sans-serif",
  Shabnam: "'Shabnam', 'Vazirmatn', system-ui, sans-serif",
  // مقدار قدیمی ذخیره‌شده — به وزیرمتن برمی‌گردد
  IRANSans: "'Vazirmatn', system-ui, sans-serif",
}

function Shell() {
  const { dark, settings, profile, inbox } = useApp()
  const [page, setPage] = useState<Page>('dashboard')
  const [captureOpen, setCaptureOpen] = useState(false)

  // Global quick capture shortcut (Ctrl/Cmd+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCaptureOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // تعویض نرم تم: کلاسِ .dark را به‌صورت دستی و هم‌زمان با فعال‌سازی .theme-anim
  // عوض می‌کنیم تا ترنزیشن روی تک‌تک المان‌ها (متن، پس‌زمینه، قاب‌ها) به‌جای
  // متغیرِ ارث‌برده یکجا و هماهنگ اجرا شود — بدون این ترفند، متن و قاب‌ها
  // نسبت به پس‌زمینه با تأخیر عوض می‌شدند.
  const rootRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const app = rootRef.current
    if (!app) return
    app.classList.add('theme-anim')
    app.classList.toggle('dark', dark)
    // هم‌گام با <html> (اسکریپت ضدفلش در index.html هم همین‌جا را تنظیم می‌کند)
    document.documentElement.classList.toggle('dark', dark)
    const t = setTimeout(() => app.classList.remove('theme-anim'), 500)
    return () => { clearTimeout(t); app.classList.remove('theme-anim') }
  }, [dark, settings.density])

  // Initialize sync system + migrate localStorage → IndexedDB on first run
  useEffect(() => {
    migrateFromLocalStorage().catch(console.error)
    // ترمیم یک‌باره‌ی کتابخانه: فیلدهای غنی (جلد/صفحات/…) که مهاجرتِ اولیه‌ی
    // localStorage→IDB از دست داده بود به ردیف‌های IDB برمی‌گردند (§data-safety)
    repairLibraryFromIdb().catch(console.error)
    // initSync فقط اگر autoSync روشن باشد خودش startAutoSync را صدا می‌زند
    // (تنها منبع حقیقت: preferences.autoSync در lifeos.sync.state)
    initSync().catch(console.error)
    // همگام‌سالانه‌ی مناسبت‌ها (شمسی + میلادی + قمری) — کاملاً بی‌صدا در پس‌زمینه؛
    // خواندن همیشه آفلاین-اول از ذخیره‌ی محلی است و این فقط بروزرسانی است.
    ensureYearSynced().catch(console.error)
    silentDiffCheck().catch(console.error)
    // موتور یادآوری کارها — کاملاً محلی/آفلاین
    startReminderEngine()
  }, [])

  if (!profile.onboarded) return <Onboarding />

  const rootStyle: CSSProperties = {
    display: 'flex',
    height: '100vh',
    overflow: 'hidden',
    background: 'var(--bg)',
    color: 'var(--text-primary)',
    fontFamily: FONT_FAMILIES[settings.font] ?? FONT_FAMILIES.Vazirmatn,
    '--accent': settings.accent,
    '--accent-soft': hexToRgba(settings.accent, 0.12),
  } as CSSProperties

  return (
    <div
      ref={rootRef}
      className={`theme-root density-${settings.density}`}
      style={rootStyle}
    >
      {/* تم نمودارهای Recharts را به تم خود اپ وصل می‌کند — بدون این، گرید نمودارها
          همیشه رنگ ثابت پیش‌فرض است و به تاگل تم اپ گوش نمی‌دهد */}
      <RechartsThemeProvider value={dark ? darkTheme : lightTheme}>
      <Sidebar
        activePage={page}
        onNavigate={setPage}
        inboxCount={inbox.length}
        onCapture={() => setCaptureOpen(true)}
        modules={settings.modules}
      />
      <main style={{ flex: 1, overflowY: 'auto', height: '100vh', minWidth: 0, position: 'relative' }}>
        {/* داشبورد همیشه mount می‌ماند — با رفتن به تب‌های دیگر فقط مخفی می‌شود
            تا نه پرش نیم‌ثانیه‌ایِ بازسازی داشته باشد نه چیدمانش دست‌خوش شود.
            (display:none عرض را صفر می‌کند؛ Dashboard خودش آخرین عرض را نگه
            می‌دارد تا هیچ چیز بازچیدمانی نشود) */}
        <div style={{ display: page === 'dashboard' ? 'block' : 'none' }}>
          <ErrorBoundary>
            <Dashboard onNavigate={setPage} />
          </ErrorBoundary>
        </div>
        {page !== 'dashboard' && (
          <ErrorBoundary key={page}>
            {page === 'tasks' && <Tasks />}
            {page === 'habits' && <Habits />}
            {page === 'goals' && <Goals />}
            {page === 'inbox' && <Inbox />}
            {page === 'journal' && <Journal />}
            {page === 'library' && <Library />}
            {page === 'timer' && <FocusTimer />}
            {page === 'mood' && <MoodEnergy />}
            {page === 'settings' && <Settings />}
          </ErrorBoundary>
        )}
      </main>
      <QuickCapture open={captureOpen} onClose={() => setCaptureOpen(false)} />
      <ReminderToasts />
      </RechartsThemeProvider>
    </div>
  )
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}
