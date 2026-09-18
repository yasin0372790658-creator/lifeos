// ═══════════════════════════════════════════════════════════════════════════════
// Focus Timer — GLOBAL pomodoro engine (page-independent).
//
// Started from the Focus Timer page, but it keeps running no matter where the
// user navigates — the Focus Timer page, Sidebar mini-chip and any other view
// all read from HERE (single source of truth).
//
//  • timestamp-based → immune to background throttling and page switches
//  • pause/resume with remaining-time tracking
//  • completion fires even if no component is mounted (module-level interval)
//  • on finish: records a real session into lifeos.focus (localStorage + IDB
//    + op-log — same pipeline as the habit timer) + chime/notification
//  • persists to localStorage → survives full reload/app restart
//
// Mirrors lib/habit-timer.ts structurally so the two engines stay consistent.
// ═══════════════════════════════════════════════════════════════════════════════

import { useSyncExternalStore } from 'react'
import { db, ensureStringId } from './sync/db'
import { recordCreate, setDeviceId } from './sync/operations'
import { getSyncState } from './sync/state'
import { playChime, sendNotification, requestNotificationPermission } from './timer-utils'
import { todayKey } from './habit-utils'
export type FocusMode = 'focus' | 'short' | 'long'

export interface FocusTimerState {
  mode: FocusMode
  label: string                    // «این تمرکز برای چیست؟»
  durationMin: number              // طول کل جلسه (دقیقه)
  endAt: number | null             // null ⇢ paused
  pausedRemainingMs: number | null
  startedAt: number
}

const KEY = 'lifeos.focus.timer.global'

let state: FocusTimerState | null = (() => {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as FocusTimerState
      if (s && s.mode && typeof s.endAt === 'number' || (s && s.pausedRemainingMs != null)) return s
    }
  } catch { /* ignore */ }
  return null
})()
// پاک‌سازی نسخه‌های قدیمی نیست — فقط یادداشت: راه‌اندازی تیک بعد از تعریف iv
// انجام می‌شود (پایین) تا ReferenceError (TDZ) رخ ندهد.

const listeners = new Set<() => void>()
let version = 0
let iv: number | null = null
// اگر تایمر فعال مانده، تیک را دوباره روشن کن — وگرنه بعد از رفرش هیچ‌وقت
// «پایان» اعلام نمی‌شود (همان باگ تایمر عادت بعد از رفرش).
if (state && state.pausedRemainingMs == null) startTicking()

function save(): void {
  try {
    if (state) localStorage.setItem(KEY, JSON.stringify(state))
    else localStorage.removeItem(KEY)
  } catch { /* ignore */ }
}

function emit(): void {
  version++
  listeners.forEach(l => { try { l() } catch { /* ignore */ } })
}

export function subscribeFocusTimer(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** هک React — هر تغییر/تیک ۲۵۰ms باعث re-render کامپوننت‌های مشترک می‌شود */
export function useFocusTimerTick(): number {
  return useSyncExternalStore(subscribeFocusTimer, () => version)
}

function startTicking(): void {
  if (iv != null) return
  iv = window.setInterval(() => {
    if (!state || state.pausedRemainingMs != null) return
    if (Date.now() >= (state.endAt ?? 0)) {
      recordAndFinish(false) // پایان طبیعی — حتی بدون کامپوننت mount‌شده
    } else {
      emit()
    }
  }, 250)
}

function stopTicking(): void {
  if (iv != null) { window.clearInterval(iv); iv = null }
}

export function getFocusTimer(): FocusTimerState | null { return state }

export function focusTimerRemainingMs(): number {
  if (!state) return 0
  if (state.pausedRemainingMs != null) return state.pausedRemainingMs
  return Math.max(0, (state.endAt ?? 0) - Date.now())
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export function startFocusTimer(mode: FocusMode, minutes: number, label: string): void {
  // جلسه‌ی در حال اجرا؟ همان لحظه ثبت می‌شود (زمان واقعی) و تایمر جدید شروع می‌شود
  if (state) recordAndFinish(true)
  requestNotificationPermission()
  state = {
    mode,
    label: label.trim() || (mode === 'focus' ? 'تمرکز' : mode === 'short' ? 'استراحت کوتاه' : 'استراحت بلند'),
    durationMin: Math.max(1, minutes),
    endAt: Date.now() + Math.max(1, minutes) * 60_000,
    pausedRemainingMs: null,
    startedAt: Date.now(),
  }
  save()
  startTicking()
  emit()
}

export function pauseFocusTimer(): void {
  if (!state || state.pausedRemainingMs != null) return
  state = {
    ...state,
    pausedRemainingMs: Math.max(0, (state.endAt ?? 0) - Date.now()),
    endAt: null,
  }
  save(); emit()
}

export function resumeFocusTimer(): void {
  if (!state || state.pausedRemainingMs == null) return
  // ⏱ گردکردن به بالا به کل ثانیه — همان قاعده‌ی تایمر عادت (باگ «یک ثانیه»)
  const remainingSec = Math.ceil(Math.max(0, state.pausedRemainingMs) / 1000)
  state = {
    ...state,
    endAt: Date.now() + remainingSec * 1000,
    pausedRemainingMs: null,
  }
  save()
  startTicking()
  emit()
}

export function stopFocusTimer(): void {
  if (!state) return
  recordAndFinish(true) // پایان دستی — زمان واقعی انجام‌شده ثبت می‌شود
}

/** حذف کامل جلسه بدون ثبت (پاک‌کردن تایمر خراب) */
export function discardFocusTimer(): void {
  state = null
  save()
  stopTicking()
  emit()
}

// ─── Recording (same pipeline as the habit timer) ─────────────────────────────

function genId(): string {
  return (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID()
    : `fs-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function recordAndFinish(_aborted: boolean): void {
  const st = state
  if (!st) return
  // ❗ فوراً جلسه را می‌بندیم — قبل از هر ثبت ناهمگام (پیشگیری از اسپم ۲۵۰ms)
  state = null
  save()
  stopTicking()
  emit()
  void recordAndFinishAsync(st)
}

async function recordAndFinishAsync(st: FocusTimerState): Promise<void> {
  // زمان واقعی انجام‌شده = کل مدت − باقی‌مانده (چه در حال اجرا چه مکث).
  // ⚠️ جلسه‌ی در حال اجرا «کل مدت» نیست — توقفِ دستیِ یک تایمر ۵ دقیقه‌ای بعد
  // از ۱۰ ثانیه باید ۱ دقیقه ثبت کند، نه ۵ دقیقه (باگ گزارش‌شده).
  const remaining = st.pausedRemainingMs ?? Math.max(0, (st.endAt ?? 0) - Date.now())
  const elapsedMin = Math.max(1, Math.round((st.durationMin * 60_000 - remaining) / 60_000))
  const reached = remaining <= 0
  const today = todayKey()

  setDeviceId(getSyncState().deviceId)

  const entry = {
    id: genId(),
    minutes: elapsedMin,
    label: st.label,
    dateKey: today,
    createdAt: Date.now(),
  }
  try {
    const rows = JSON.parse(localStorage.getItem('lifeos.focus') || '[]') as any[]
    rows.unshift(entry)
    localStorage.setItem('lifeos.focus', JSON.stringify(rows))
    window.dispatchEvent(new CustomEvent('lifeos:synced-state:lifeos.focus', { detail: { from: 'focus-timer' } }))
  } catch { /* ignore */ }
  const focusRow = { ...entry, id: ensureStringId(entry.id), createdAt: entry.createdAt, updatedAt: Date.now(), deletedAt: null }
  db.table('focus').put(focusRow).catch(() => {})
  recordCreate('focus', focusRow.id, focusRow).catch(() => { /* sync may not be initialized */ })

  // بازخورد پایان — زنگ + نوتیفیکیشن (پومودورو برخلاف تایمر عادت، همیشه خبر می‌دهد)
  try {
    if (localStorage.getItem('lifeos.focus.sound') !== '0') playChime()
  } catch { /* ignore */ }
  sendNotification(
    'LifeOS',
    st.mode === 'focus'
      ? 'جلسه‌ی تمرکز تمام شد — وقت استراحت است ☕'
      : 'استراحت تمام شد — برگرد سراغ تمرکز 🎯',
  )
  void reached
}
