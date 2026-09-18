// ═══════════════════════════════════════════════════════════════════════════════
// calendarEvents — COMPATIBILITY FACADE.
//
// The real engine now lives in ./calendar/ (4-layer offline-first architecture):
//   engine.ts     → triple-calendar conversions (canonical Gregorian)
//   providers.ts  → dataset materialization (Iran / Islamic / International / User)
//   repository.ts → Dexie "lifeos-calendar" storage
//   sync.ts       → manifest-based dataset updates (atomic, validated)
//   service.ts    → the facade UIs should migrate to
//
// This file keeps the OLD API (getMonthEvents / ensureYearSynced /
// silentDiffCheck / CalEvent / MonthEvents / onCalendarEventsUpdated) so the
// existing Dashboard calendar widget and Tasks views keep working unchanged
// while running on the new engine underneath.
// ═══════════════════════════════════════════════════════════════════════════════

import { jalaliToIsoCached, gregorianToJalali } from './calendar/engine'
import { getJalaliMonthEvents, initCalendarService, getEventsForRange } from './calendar/service'

export interface CalEvent {
  jy: number
  jm: number
  jd: number
  title: string
  holiday: boolean
  source: 'timeir' | 'builtin' | string
}

export interface MonthEvents {
  events: CalEvent[]
  source: 'timeir' | 'builtin' | 'cache-timeir' | 'cache-builtin' | 'offline'
  fetchedAt: number
}

// ─── time.ir تنظیمات (legacy — دیگر برای موتور لازم نیست ولی API حفظ شده) ─────

const API_KEY_STORAGE = 'lifeos.timeir.key.enc'
const API_KEY_LEGACY = 'lifeos.timeir.key'
const PROXY_STORAGE = 'lifeos.timeir.proxy'

export async function getTimeIrApiKey(): Promise<string> {
  try {
    const enc = localStorage.getItem(API_KEY_STORAGE)
    if (enc) {
      const { secureDecrypt } = await import('./electron-bridge')
      return await secureDecrypt(enc)
    }
    return localStorage.getItem(API_KEY_LEGACY) ?? ''
  } catch { return '' }
}
export async function setTimeIrApiKey(key: string) {
  try {
    if (key) {
      const { secureEncrypt } = await import('./electron-bridge')
      localStorage.setItem(API_KEY_STORAGE, await secureEncrypt(key))
    } else {
      localStorage.removeItem(API_KEY_STORAGE)
    }
  } catch { /* ignore */ }
}

export function getTimeIrProxy(): string {
  try { return localStorage.getItem(PROXY_STORAGE) ?? 'http://localhost:3000' } catch { return 'http://localhost:3000' }
}
export function setTimeIrProxy(url: string) {
  try {
    const clean = url.trim().replace(/\/+$/, '')
    if (clean && !/^https?:\/\//i.test(clean)) return
    clean ? localStorage.setItem(PROXY_STORAGE, clean) : localStorage.removeItem(PROXY_STORAGE)
  } catch { /* ignore */ }
}

/** تست اتصال پروکسی قدیمی — نگه‌داری‌شده برای سازگاری، دیگر توسط موتور استفاده نمی‌شود */
export async function testProxyConnection(): Promise<{ ok: boolean; count?: number; error?: string }> {
  try {
    const { safeFetch } = await import('./electron-bridge')
    const base = getTimeIrProxy()
    const res = await safeFetch(`${base}/events/month?year=2026&month=01`, { headers: { Accept: 'application/json' } })
    if (!res.ok) return { ok: false, error: 'سرور در دسترس نیست' }
    return { ok: true }
  } catch {
    return { ok: false, error: 'سرور در دسترس نیست — آدرس را چک کنید' }
  }
}

// ─── Events updated notifier (keeps the old widget refresh contract) ─────────

const UPDATED_EVENT = 'lifeos-calendar-events-updated'
export function onCalendarEventsUpdated(cb: () => void): () => void {
  window.addEventListener(UPDATED_EVENT, cb)
  return () => window.removeEventListener(UPDATED_EVENT, cb)
}
function notifyUpdated() {
  window.dispatchEvent(new Event(UPDATED_EVENT))
}

// ─── Main API — same shape as before, new engine underneath ──────────────────

export async function getMonthEvents(jy: number, jm: number): Promise<MonthEvents> {
  await initCalendarService()
  const result = await getJalaliMonthEvents(jy, jm)
  const events: CalEvent[] = result.events.map(ev => ({
    jy: ev.jalali?.jy ?? jy,
    jm: ev.jalali?.jm ?? jm,
    jd: ev.jalali?.jd ?? 1,
    title: ev.title,
    holiday: ev.isHoliday,
    source: ev.source === 'user' ? 'builtin' : ev.source,
  }))
  return { events, source: 'builtin', fetchedAt: Date.now() }
}

/** همگام‌سالانه — در معماری جدید datasetها بازه‌ای/تکرارشونده‌اند؛ این فقط
 *  مقداردهی اولیه + sync هوشمند پس‌زمینه را تضمین می‌کند (آفلاین امن). */
export async function ensureYearSynced(): Promise<void> {
  await initCalendarService()
}

/** چک بی‌صدا — حالا فقط version-check سبک با throttle روزانه (§16) */
export async function silentDiffCheck(): Promise<void> {
  await initCalendarService()
  const { syncCalendarData } = await import('./calendar/sync')
  syncCalendarData().then(r => {
    if (r.updated.length > 0) notifyUpdated()
  }).catch(() => {})
}

/** رویدادهای یک روز مشخص شمسی (API جدید برای UIها) */
export async function getJalaliDayEvents(jy: number, jm: number, jd: number): Promise<CalEvent[]> {
  const iso = jalaliToIsoCached(jy, jm, jd)
  const events = await getEventsForRange(iso, iso)
  return events.map(ev => ({
    jy: ev.jalali?.jy ?? jy,
    jm: ev.jalali?.jm ?? jm,
    jd: ev.jalali?.jd ?? jd,
    title: ev.title,
    holiday: ev.isHoliday,
    source: ev.source === 'user' ? 'builtin' : ev.source,
  }))
}

/** تاریخ امروز به شمسی — از موتور کانونی */
export { gregorianToJalali as todayJalaliParts }
