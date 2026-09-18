// ═══════════════════════════════════════════════════════════════════════════════
// clockSettings — تنظیمات ویجت ساعت (منبع واحد حقیقت)
//
// • هم صفحه‌ی تنظیمات و هم خود ویجت از همین ماژول می‌خوانند/می‌نویسند —
//   با useSyncExternalStore تغییرات بین هر دو فوراً همگام می‌شود.
// • ذخیره: lifeos.clock.settings در localStorage.
// • مهاجرت: کلیدهای دوره‌ی صحنه/هوا (scene, weather, quality, animation,
//   showTemperature) هنگام خواندن دور ریخته می‌شوند — پس‌زمینه‌ی انیمیشنی حذف
//   شده و فقط گزینه‌های خودِ ساعت باقی می‌مانند.
// ═══════════════════════════════════════════════════════════════════════════════

import { useSyncExternalStore } from 'react'
import type { ClockStyleId } from './clockStyles'
import { CLOCK_STYLES } from './clockStyles'

export interface ClockSettings {
  theme: 'digital' | 'analog'
  /** پس‌زمینه‌ی ویجت — پنج سبک آماده (clockStyles.ts) */
  clockStyle: ClockStyleId
  showSeconds: boolean
  showDate: boolean
  /** نوار پیشرفت سال — هر تقویم جداگانه روشن/خاموش */
  showShamsiBar: boolean
  showGregorianBar: boolean
  /** فرمت نمایش ساعت — system یعنی پیروی از تنظیم سراسری اپ */
  timeFormat: 'system' | '12h' | '24h'
}

export const defaultClockSettings: ClockSettings = {
  theme: 'digital',
  clockStyle: 'classic',
  showSeconds: true,
  showDate: true,
  showShamsiBar: true,
  showGregorianBar: true,
  timeFormat: 'system',
}

const KEY = 'lifeos.clock.settings'

/** کلیدهای شناخته‌شده — هر چیز دیگر (کلیدهای دوره‌ی صحنه/هوا) دور ریخته می‌شود */
const KNOWN_KEYS = new Set(Object.keys(defaultClockSettings))

let cached: ClockSettings | null = null
const listeners = new Set<() => void>()

function sanitize(raw: Record<string, unknown> | null): ClockSettings {
  const out: ClockSettings = { ...defaultClockSettings }
  if (!raw) return out
  for (const k of KNOWN_KEYS) {
    if (k in raw) (out as unknown as Record<string, unknown>)[k] = raw[k]
  }
  // اعتبارسنجی مقادیر enum — مقدار نامعتبر = پیش‌فرض
  if (out.theme !== 'analog' && out.theme !== 'digital') out.theme = 'digital'
  if (out.timeFormat !== '12h' && out.timeFormat !== '24h') out.timeFormat = 'system'
  if (!(out.clockStyle in CLOCK_STYLES)) out.clockStyle = 'classic'
  return out
}

export function getClockSettings(): ClockSettings {
  if (cached) return cached
  let next: ClockSettings
  try {
    const raw = localStorage.getItem(KEY)
    next = raw ? sanitize(JSON.parse(raw)) : { ...defaultClockSettings }
  } catch {
    next = { ...defaultClockSettings }
  }
  cached = next
  return next
}

export function setClockSettings(patch: Partial<ClockSettings>) {
  const next = { ...getClockSettings(), ...patch }
  cached = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* ignore */ }
  listeners.forEach(l => { try { l() } catch { /* ignore */ } })
}

export function subscribeClockSettings(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Hook — هر تغییر تنظیمات از هر جایی (تنظیمات/ویجت) re-render می‌کند */
export function useClockSettings(): [ClockSettings, (p: Partial<ClockSettings>) => void] {
  const s = useSyncExternalStore(subscribeClockSettings, getClockSettings)
  return [s, setClockSettings]
}
