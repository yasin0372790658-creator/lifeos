// ═══════════════════════════════════════════════════════════════════════════════
// reminders — موتور یادآوری محلی کارها (کاملاً آفلاین)
//
// هر ۳۰ ثانیه تسک‌ها را از localStorage می‌خواند؛ اگر وقت یادآوریِ رسیده باشد:
//   ۱) توست داخل اپ نشان می‌دهد (رویداد lifeos-reminder)
//   ۲) اگر اجازه‌ی Notification داده شده باشد، نوتیفیکیشن سیستم هم می‌آید
// یادآوری‌های نشان‌داده‌شده در localStorage ثبت می‌شوند تا دوباره تکرار نشوند.
// ═══════════════════════════════════════════════════════════════════════════════

const FIRED_KEY = 'lifeos.reminders.fired'
const CHECK_INTERVAL = 30 * 1000
// یادآوری‌های خیلی عقب‌افتاده (بیش از این) نادیده گرفته می‌شوند — نه اسپم
const STALE_WINDOW = 24 * 60 * 60 * 1000

export interface ReminderPayload {
  taskId: number
  title: string
  reminderISO: string
  notes?: string
}

/** درخواست اجازه‌ی نوتیفیکیشن سیستم — از UI کاربر صدا زده می‌شود */
export function requestNotifyPermission(): void {
  try { void Notification?.requestPermission() } catch { /* ignore */ }
}

function loadFired(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(FIRED_KEY) || '{}') } catch { return {} }
}

function saveFired(f: Record<string, number>) {
  try { localStorage.setItem(FIRED_KEY, JSON.stringify(f)) } catch { /* ignore */ }
}

function fire(payload: ReminderPayload) {
  // توست داخل اپ
  try { window.dispatchEvent(new CustomEvent('lifeos-reminder', { detail: payload })) } catch { /* ignore */ }
  // نوتیفیکیشن سیستم (اگر اجازه هست)
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('🔔 یادآوری کار', { body: payload.title, tag: payload.reminderISO })
    }
  } catch { /* ignore */ }
}

let timer: number | null = null

/** شروع موتور یادآوری — یک‌بار در App صدا زده می‌شود */
export function startReminderEngine(): void {
  if (timer !== null || typeof window === 'undefined') return
  const check = () => {
    let tasks: { id: number; title: string; notes?: string; done: boolean; status?: string; reminders?: string[] }[] = []
    try { tasks = JSON.parse(localStorage.getItem('lifeos.tasks') || '[]') } catch { return }
    const fired = loadFired()
    let changed = false
    const now = Date.now()
    for (const t of tasks) {
      if (t.done || t.status === 'done') continue
      for (const r of t.reminders ?? []) {
        const due = new Date(r).getTime()
        if (Number.isNaN(due)) continue
        if (due > now) continue // هنوز نرسیده
        if (now - due > STALE_WINDOW) continue // خیلی عقب افتاده
        const key = `${t.id}|${r}`
        if (fired[key]) continue
        fired[key] = now
        changed = true
        fire({ taskId: t.id, title: t.title, reminderISO: r, notes: t.notes })
      }
    }
    // پاک‌سازی کلیدهای قدیمی (بیش از ۷ روز) تا فایل سنگین نشود
    for (const k of Object.keys(fired)) {
      if (now - fired[k] > 7 * 24 * 60 * 60 * 1000) { delete fired[k]; changed = true }
    }
    if (changed) saveFired(fired)
  }
  check()
  timer = window.setInterval(check, CHECK_INTERVAL)
  // وقتی تب دوباره فعال می‌شود فوراً چک کن
  window.addEventListener('focus', check)
}
