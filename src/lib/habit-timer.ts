// ═══════════════════════════════════════════════════════════════════════════════
// Habit Timer — GLOBAL timed-habit engine (page-independent).
//
// Started from the Habits page, but it keeps running no matter where the user
// navigates — the Habits page, the Focus Timer page and the Dashboard widget
// all read from HERE (single source of truth).
//
//  • timestamp-based → immune to background throttling and page switches
//  • pause/resume with accumulated-time tracking
//  • completion fires even if no component is mounted (module-level interval)
//  • on finish: records a session into lifeos.focus (localStorage + IndexedDB
//    + op-log — same pipeline as the Focus Timer page) and auto-ticks the
//    habit when the daily target is reached
//  • persists to localStorage → survives full reload/app restart
// ═══════════════════════════════════════════════════════════════════════════════

import { useSyncExternalStore } from 'react'
import { db, ensureStringId } from './sync/db'
import { recordCreate, recordUpdate, setDeviceId } from './sync/operations'
import { getSyncState } from './sync/state'
import { playChime, sendNotification, requestNotificationPermission } from './timer-utils'
import { todayKey } from './habit-utils'
import { withLog } from './habits-v2/quality'
import { recordTableSession } from './habits-v2/table'
import { getFocusTimer, pauseFocusTimer } from './focus-timer'

/** ثبت DailyLog برای عادتِ تایمر (هم برای پایان طبیعی هم پایان دستی) */
function writeTimerLog(habitId: string | number, day: string, minutes: number): void {
  try {
    const rows = JSON.parse(localStorage.getItem('lifeos.habits') || '[]') as any[]
    const idx = rows.findIndex(h => ensureStringId(h.id) === ensureStringId(habitId))
    if (idx < 0) return
    const habit = rows[idx]
    const target = Number(habit.targetMinutes ?? habit.target_minutes ?? 15)
    const quality: 'complete' | 'incomplete' | 'emergency' = 'complete'
    const log = { date: day, actual_value: minutes, quality }
    // 📋 جدول چله: recordTableSession مربعِ درست را تعیین می‌کند (چند جلسه‌ی یک روز
    // = همان یک مربع) و اگر چله پر شد خودکار می‌بندد.
    void target
    if (habit.advanced_mode && habit.goal_id) {
      const goals = JSON.parse(localStorage.getItem('lifeos.goals') || '[]') as any[]
      const gi = goals.findIndex(g => ensureStringId(g.id) === ensureStringId(habit.goal_id))
      if (gi < 0) return
      const goal = { ...goals[gi] }
      let wrote = false
      goal.cycles = (goal.cycles ?? []).map((c: any) => {
        if (c.status !== 'active') return c
        const si = c.sub_goals.findIndex((s: any) => s.status === 'active')
        if (si < 0) return c
        const sub = { ...c.sub_goals[si] }
        sub.daily_logs = withLog(sub.daily_logs ?? [], log)
        const ns = [...c.sub_goals]; ns[si] = sub
        wrote = true
        return { ...c, sub_goals: ns }
      })
      if (!wrote) return
      goals[gi] = goal
      localStorage.setItem('lifeos.goals', JSON.stringify(goals))
      window.dispatchEvent(new CustomEvent('lifeos:synced-state:lifeos.goals', { detail: { from: 'habit-timer' } }))
      const gRow = { ...goal, id: ensureStringId(goal.id), updatedAt: Date.now(), deletedAt: null }
      db.table('goals').put(gRow).catch(() => {})
      recordUpdate('goal', gRow.id, gRow, { cycles: gRow.cycles }).catch(() => { /* ignore */ })
    } else {
      let nextHabit: Record<string, unknown> = { ...habit }
      if (nextHabit.table) {
        nextHabit = recordTableSession(nextHabit as never, day, log) as unknown as Record<string, unknown>
      } else {
        nextHabit.daily_logs = withLog(habit.daily_logs ?? [], log)
      }
      rows[idx] = nextHabit
      localStorage.setItem('lifeos.habits', JSON.stringify(rows))
      window.dispatchEvent(new CustomEvent('lifeos:synced-state:lifeos.habits', { detail: { from: 'habit-timer' } }))
      const hRow = { ...rows[idx], id: ensureStringId(rows[idx].id), updatedAt: Date.now(), deletedAt: null }
      db.table('habits').put(hRow).catch(() => {})
      recordUpdate('habit', hRow.id, hRow, { daily_logs: hRow.daily_logs }).catch(() => { /* ignore */ })
    }
  } catch { /* ignore */ }
}

export interface HabitTimerState {
  habitId: number
  habitTitle: string
  endAt: number | null           // null ⇢ paused
  pausedRemainingMs: number | null
  startedAt: number              // شروع کل جلسه
  accumulatedMs: number          // زمان انباشته قبل از segment فعلی
  segmentStartedAt: number | null // شروع segment فعلی (null ⇢ paused)
}

const KEY = 'lifeos.habits.timer.global'
const LEGACY_KEY = 'lifeos.habits.timer'

let state: HabitTimerState | null = (() => {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as HabitTimerState
      // id می‌تواند رشته باشد (idهای v2 همه رشته‌اند) — فقط null بودن مهم است
      if (s && s.habitId != null) return s
    }
  } catch { /* ignore */ }
  return null
})()
const listeners = new Set<() => void>()
let version = 0
let iv: number | null = null

// اگر تایمر فعال از قبل مانده، تیک را دوباره روشن کن — وگرنه بعد از رفرش
// هیچ‌وقت «پایان» اعلام نمی‌شود (باگ: تایمر بعد از رفرش بی‌صدا می‌میرد).
// ⚠️ باید بعد از تعریف `iv` باشد — قبلش TDZ ReferenceError می‌دهد و کل اپ
// بعد از رفرشِ تایمرِ در حال اجرا سفید می‌شود.
if (state && state.pausedRemainingMs == null) startTicking()
// پاک‌سازی نسخه‌ی قبلی (تایمر صفحه‌ای قدیمی)
try { localStorage.removeItem(LEGACY_KEY) } catch { /* ignore */ }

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

export function subscribeHabitTimer(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** هک React — هر تغییر/تیک ۲۵۰ms باعث re-render کامپوننت‌های مشترک می‌شود */
export function useHabitTimerTick(): number {
  return useSyncExternalStore(subscribeHabitTimer, () => version)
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

export function getHabitTimer(): HabitTimerState | null { return state }

export function habitTimerRemainingMs(): number {
  if (!state) return 0
  if (state.pausedRemainingMs != null) return state.pausedRemainingMs
  return Math.max(0, (state.endAt ?? 0) - Date.now())
}

export function habitTimerElapsedMs(): number {
  if (!state) return 0
  const segment = state.segmentStartedAt != null ? Date.now() - state.segmentStartedAt : 0
  return state.accumulatedMs + segment
}

/** حذف کامل جلسه بدون ثبت (پاک‌کردن تایمر خراب) */
export function discardHabitTimer(): void {
  state = null
  save()
  stopTicking()
  emit()
}

/**
 * همگام‌سازی تیک ↔ تایمر: وقتی کاربر تیکِ عادتِ زمانیِ در حال اجرا را می‌زند،
 * تایمر همان عادت بی‌صدا بسته می‌شود — بدون ثبت فوکوس و بدون نوتیفیکیشن.
 * (تیک منبع حقیقتِ ثبت روزانه است؛ تایمر فقط ابزار زمان‌سنجی است. §11)
 */
export function discardHabitTimerForHabit(habitId: string | number): void {
  if (!state) return
  if (String(state.habitId) !== String(habitId)) return
  discardHabitTimer()
}

// ─── Actions ──────────────────────────────────────────────────────────────────

export function startHabitTimer(habitId: number, minutes: number, habitTitle: string = 'تمرکز'): void {
  // تایمر دیگری فعال است؟ اول همان را ثبت کن (زمان واقعی انجام‌شده)
  if (state) recordAndFinish(true)
  // پومودوروی در حال اجرا؟ موقتاً مکث می‌شود (زمانش حفظ می‌شود) — تایمر بزرگ
  // فقط یک کار در آن لحظه نشان می‌دهد؛ پومودورو بعداً با «ادامه» برمی‌گردد
  const ft = getFocusTimer()
  if (ft && ft.pausedRemainingMs == null) pauseFocusTimer()
  requestNotificationPermission()
  state = {
    habitId,
    habitTitle,
    endAt: Date.now() + Math.max(1, minutes) * 60_000,
    pausedRemainingMs: null,
    startedAt: Date.now(),
    accumulatedMs: 0,
    segmentStartedAt: Date.now(),
  }
  save()
  startTicking()
  emit()
}

export function pauseHabitTimer(): void {
  if (!state || state.pausedRemainingMs != null) return
  const now = Date.now()
  state = {
    ...state,
    pausedRemainingMs: Math.max(0, (state.endAt ?? 0) - now),
    endAt: null,
    accumulatedMs: state.accumulatedMs + (state.segmentStartedAt ? now - state.segmentStartedAt : 0),
    segmentStartedAt: null,
  }
  save(); emit()
}

export function resumeHabitTimer(): void {
  if (!state || state.pausedRemainingMs == null) return
  // ⏱ گردکردن به بالا به کل ثانیه: باقی‌مانده‌ی کسری (مثلاً ۱۰۰ms) → ۱ ثانیه،
  // نه «۱ ثانیه باقی مانده که بلافاصله تمام می‌شود» (باگ «یک ثانیه» گزارش‌شده)
  const remainingSec = Math.ceil(Math.max(0, state.pausedRemainingMs) / 1000)
  state = {
    ...state,
    endAt: Date.now() + remainingSec * 1000,
    pausedRemainingMs: null,
    segmentStartedAt: Date.now(),
  }
  save()
  startTicking() // بعد از مکث/رفرش، interval ممکن است روشن نباشد — دوباره روشن می‌کنیم
  emit()
}

/** توقف/پایان — aborted=true یعنی زودتر از هدف (زمان واقعی ثبت می‌شود) */
export function stopHabitTimer(aborted: boolean = true): void {
  if (!state) return
  // پایان دکمه‌ی ⏹ — مثل پایان طبیعی: کل جلسه کامل ثبت می‌شود (مکث جدا داریم؛
  // اگر نیمه‌کاره خواستی، وقتت را با مکث نگه دار و بعداً ادامه بده)
  recordAndFinish(false)
}

// ─── Recording (same pipeline as the Focus Timer page) ────────────────────────

function genId(): string {
  return (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID()
    : `fh-${Date.now()}-${Math.random().toString(36).slice(2)}`
}function recordAndFinish(_aborted: boolean): void {
  const st = state
  if (!st) return
  // ❗ فوراً جلسه را می‌بندیم — قبل از هر ثبت ناهمگام. بدون این، interval 250ms
  // هنوز state را فعال می‌بیند و recordAndFinish را هر ۲۵۰ms دوباره صدا می‌زند:
  // نتیجه = صدها notification/chime پشت‌سرهم بعد از پایان تایمر (باگ اسپم).
  state = null
  save()
  stopTicking()
  emit()
  // ردیف عادت — از localStorage (فرمت canonical مثل hooks)
  let habit: any = null
  try {
    const rows = JSON.parse(localStorage.getItem('lifeos.habits') || '[]') as any[]
    habit = rows.find(h => ensureStringId(h.id) === ensureStringId(st.habitId)) ?? null
  } catch { /* ignore */ }
  void recordAndFinishAsync(st, habit)
}

async function recordAndFinishAsync(st: HabitTimerState, habit: any): Promise<void> {

  // ─── v2 fix (§9): زمان «واقعاً انجام‌شده» ثبت می‌شود، نه کل هدف ───
  // ❗ پایان/ثبت همیشه ثبت می‌کند — حتی چند ثانیه‌ای (حداقل ۱ دقیقه).
  // دکمه‌ی ⏹ «پایان و ثبت» است: کاربر انتظار دارد تیک بخورد و بخش زمان برود؛
  // بی‌اثر گذاشتن جلسه = «تیک نمی‌خورد» از دید کاربر (باگ گزارش‌شده).
  const elapsedMs = habitTimerElapsedOf(st)
  const elapsedRealMin = Math.max(1, Math.round(elapsedMs / 60_000))
  const target = Number(habit?.targetMinutes ?? habit?.target_minutes ?? 15)
  const minutes = elapsedRealMin
  const today = todayKey()
  const reached = elapsedRealMin >= Math.max(1, target)

  setDeviceId(getSyncState().deviceId)

  // ۱) ثبت جلسه در lifeos.focus — قانون: عادت زمانی در روز فقط «یک» رکورد دارد.
  //    اجرای بعدیِ همان روز، رکورد قبلی را جایگزین می‌کند (نه این‌که روی هم جمع شود)
  const rawId = genId()
  const entry = {
    id: rawId,
    minutes,
    label: habit?.title || st.habitTitle || 'تمرکز',
    dateKey: today,
    createdAt: Date.now(),
    habitId: st.habitId,
  }
  try {
    const rows = JSON.parse(localStorage.getItem('lifeos.focus') || '[]') as any[]
    // رکورد قبلی همین عادت در همین روز؟
    const prevIdx = habit
      ? rows.findIndex(r => r.habitId != null && String(r.habitId) === String(st.habitId) && r.dateKey === today)
      : -1
    if (prevIdx >= 0) {
      // جایگزینی — جدیدترین وضعیت امروز (id قبلی حفظ می‌شود تا IDB هم overwrite شود)
      entry.id = rows[prevIdx].id
      rows[prevIdx] = entry
    } else {
      rows.unshift(entry)
    }
    localStorage.setItem('lifeos.focus', JSON.stringify(rows))
    window.dispatchEvent(new CustomEvent('lifeos:synced-state:lifeos.focus', { detail: { from: 'habit-timer' } }))
  } catch { /* ignore */ }
  const focusRow = { ...entry, id: ensureStringId(rawId), createdAt: entry.createdAt, updatedAt: Date.now(), deletedAt: null }
  db.table('focus').put(focusRow).catch(() => {})
  recordCreate('focus', focusRow.id, focusRow).catch(() => { /* sync may not be initialized */ })

  // ۲) ثبت DailyLog عادت (§11 — یک منبع حقیقت): پایان تایمر = تیک خودکارِ «کامل».
  //    جلسه‌ی ثبت‌شده یعنی تعهد روزانه انجام شده — صرف‌نظر از طول جلسه؛ زمان واقعی
  //    فقط در لاگ و تاریخچه‌ی فوکوس حفظ می‌شود. تیکِ دستی بعدی از همین مسیر
  //    upsert می‌شود (withLog) — آخرین عمل معتبر است.
  writeTimerLog(st.habitId, today, elapsedRealMin)

  // ۳) بازخورد پایان — فقط یک‌بار: زنگ پایان (بدون نوتیفیکیشن — باگ اسپم قبلاً رفع شد)
  if (reached) {
    try { if (localStorage.getItem('lifeos.focus.sound') !== '0') playChime() } catch { /* ignore */ }
    void sendNotification
  }
}


function habitTimerElapsedOf(s: HabitTimerState): number {
  const segment = s.segmentStartedAt != null ? Date.now() - s.segmentStartedAt : 0
  return s.accumulatedMs + segment
}

