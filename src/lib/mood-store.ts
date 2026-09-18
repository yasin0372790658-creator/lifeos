// ═══════════════════════════════════════════════════════════════════════════════
// mood-store — منبع واحد داده‌ی «حس‌وحال» برای همه‌ی بخش‌ها
//
// قبلاً دو مسیر مستقل وجود داشت:
//   • صفحه‌ی ژورنال → db.mood (IndexedDB) + آینه‌ی lifeos.mood
//   • ویجت داشبورد  → useState локالی (هرگز ذخیره نمی‌شد!)
// حالا هر دو از همین استور مشترک می‌خوانند و می‌نویسند:
//   • نوشتن → IndexedDB (db.mood) + آینه‌ی lifeos.mood (موتور سطح/سینک)
//     + op-log (recordCreate/recordUpdate/recordDelete) + broadcast زنده
//   • خواندن → هوک useMoodDays با همگام‌شدن لحظه‌ای بین همه‌ی نمونه‌ها
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react'
import { db, ensureStringId } from './sync/db'
import { recordCreate, recordUpdate, recordDelete } from './sync/operations'

export interface MoodEntry {
  id: string
  date: string            // 'YYYY-MM-DD' — کلید منطقی روز
  mood: number            // 1..10
  energy: number          // 1..10
  note: string
  audio?: string          // data-URL — فقط IndexedDB، در آینه نمی‌آید
  createdAt?: number | string
  updatedAt?: number | string
  deletedAt?: number | string | null
}

/** شکل قدیمی lifeos.mood — مپِ تاریخ → رکورد */
type LegacyMoodMap = Record<string, { mood?: number; energy?: number; note?: string; date?: string; id?: string | number }>

export const LEGACY_MOOD_KEY = 'lifeos.mood'
const EVENT_NAME = 'lifeos:mood-updated'

/**
 * رویداد پچِ فیلد-سطح — وقتی یک نمونه فقط mood/energy را عوض می‌کند (ویجت داشبورد
 * یا کلیک روی میله‌ی صفحه‌ی ژورنال)، شنونده‌ها با patchedDates تصمیم می‌گیرند فقط
 * همان فیلدها را روی فرم باز بگیرند و متنِ در حال ویرایش (note) را خراب نکنند.
 */
export interface MoodUpdatedDetail { from?: string; patchedDates?: string[] }

function loadLegacyMap(): LegacyMoodMap {
  try { return JSON.parse(localStorage.getItem(LEGACY_MOOD_KEY) ?? '{}') as LegacyMoodMap } catch { return {} }
}

export const isoTodayMood = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ─── عملیات مستقیم (غیرهوک) — برای جاهایی که هوک ندارند ──────────────────────

/** خواندن همه‌ی رکوردهای فعال (بدون حذف‌شده‌ها)، مرتب بر اساس تاریخ */
export async function loadAllMoodEntries(): Promise<MoodEntry[]> {
  const rows = (await db.table('mood').toArray()).filter(r => !r.deletedAt) as MoodEntry[]
  return rows.sort((a, b) => a.date.localeCompare(b.date))
}

/** نوشتن/به‌روزرسانی یک روز — IndexedDB + آینه + op-log + broadcast */
export async function upsertMoodEntry(e: MoodEntry, opts: { prev?: MoodEntry | null; broadcastId?: string } = {}): Promise<void> {
  const rec: MoodEntry = { ...e, updatedAt: Date.now() }
  await db.table('mood').put(rec as unknown as Record<string, unknown>)
  // آینه‌ی lifeos.mood — موتور سطح (XP) و بخش‌های دیگر از همین کلید می‌خوانند
  try {
    const map = loadLegacyMap()
    map[rec.date] = { ...map[rec.date], date: rec.date, mood: rec.mood, energy: rec.energy, note: rec.note }
    localStorage.setItem(LEGACY_MOOD_KEY, JSON.stringify(map))
  } catch { /* ignore */ }
  const isUpdate = !!opts.prev
  if (isUpdate && opts.prev) {
    const changes: Record<string, unknown> = {}
    for (const k of ['date', 'mood', 'energy', 'note', 'audio'] as const) {
      if (JSON.stringify(opts.prev[k]) !== JSON.stringify(rec[k])) changes[k] = rec[k]
    }
    if (Object.keys(changes).length > 0) {
      try { await recordUpdate('mood', rec.id, rec as unknown as Record<string, unknown>, changes) } catch { /* sync off */ }
    }
  } else {
    try { await recordCreate('mood', rec.id, rec as unknown as Record<string, unknown>) } catch { /* sync off */ }
  }
  try { window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { from: opts.broadcastId } })) } catch { /* ignore */ }
}

// ─── هوک مشترک — چند نمونه از آن همیشه همگام‌اند ──────────────────────────────

const instanceId = `mood-${Math.random().toString(36).slice(2)}-${Date.now()}`

export function useMoodDays(): {
  entries: MoodEntry[]
  ready: boolean
  upsert: (e: MoodEntry) => Promise<void>
  remove: (id: string) => Promise<void>
} {
  const [entries, setEntries] = useState<MoodEntry[]>([])
  const [ready, setReady] = useState(false)
  const stateRef = useRef<MoodEntry[]>([])
  const loadedRef = useRef(false)

  // بارگذاری اولیه از IndexedDB + مهاجرت یک‌باره‌ی مپ قدیمی
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        let rows = (await db.table('mood').toArray()).filter(r => !r.deletedAt) as MoodEntry[]
        if (rows.length === 0) {
          const legacy = loadLegacyMap()
          const legacyDates = Object.keys(legacy).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
          if (legacyDates.length > 0) {
            rows = legacyDates.map(date => ({
              id: ensureStringId(legacy[date].id ?? `mood-${date}`),
              date,
              mood: legacy[date].mood ?? 5,
              energy: legacy[date].energy ?? 5,
              note: legacy[date].note ?? '',
              createdAt: Date.now(),
              updatedAt: Date.now(),
            }))
            for (const r of rows) {
              try {
                await db.table('mood').put(r as unknown as Record<string, unknown>)
                try { await recordCreate('mood', r.id, r as unknown as Record<string, unknown>) } catch { /* sync off */ }
              } catch { /* ignore */ }
            }
          }
        }
        if (!alive) return
        rows.sort((a, b) => a.date.localeCompare(b.date))
        stateRef.current = rows
        setEntries(rows)
        loadedRef.current = true
      } catch (err) {
        console.error('[mood] load failed:', err)
      } finally {
        if (alive) setReady(true)
      }
    })()
    return () => { alive = false }
  }, [])

  // همگام‌سازی زنده: نوشتن هر نمونه‌ی دیگر (ویجت ↔ صفحه) → بازخوانی فوری
  useEffect(() => {
    const onExternal = async () => {
      if (!loadedRef.current) return
      try {
        const rows = await loadAllMoodEntries()
        stateRef.current = rows
        setEntries(rows)
      } catch { /* ignore */ }
    }
    window.addEventListener(EVENT_NAME, onExternal as EventListener)
    // تب دیگر (localStorage mirror تغییر می‌کند)
    const onStorage = (e: StorageEvent) => { if (e.key === LEGACY_MOOD_KEY) void onExternal() }
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(EVENT_NAME, onExternal as EventListener)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const upsert = async (e: MoodEntry) => {
    const prev = stateRef.current.find(x => x.id === e.id) ?? null
    const at = stateRef.current.findIndex(x => x.id === e.id)
    const next = at >= 0
      ? stateRef.current.map(x => (x.id === e.id ? { ...e, updatedAt: Date.now() } : x))
      : [...stateRef.current, e].sort((a, b) => a.date.localeCompare(b.date))
    stateRef.current = next
    setEntries(next)
    await upsertMoodEntry(e, { prev, broadcastId: instanceId })
    // پچ فیلد-سطح را اعلام کن — فرم ژورنال می‌تواند بدون از دست دادن متنِ در حال ویرایش، همگام شود
    try {
      window.dispatchEvent(new CustomEvent<MoodUpdatedDetail>(EVENT_NAME, {
        detail: { from: instanceId, patchedDates: [e.date] },
      }))
    } catch { /* ignore */ }
  }

  const remove = async (id: string) => {
    const victim = stateRef.current.find(x => x.id === id)
    const next = stateRef.current.filter(x => x.id !== id)
    stateRef.current = next
    setEntries(next)
    try {
      await db.table('mood').delete(id)
      if (victim) {
        try {
          const map = loadLegacyMap()
          delete map[victim.date]
          localStorage.setItem(LEGACY_MOOD_KEY, JSON.stringify(map))
        } catch { /* ignore */ }
      }
      try { await recordDelete('mood', id) } catch { /* sync off */ }
    } catch (err) { console.error('[mood] delete failed:', err) }
    try { window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { from: instanceId } })) } catch { /* ignore */ }
  }

  return { entries, ready, upsert, remove }
}
