// ═══════════════════════════════════════════════════════════════════════════════
// Calendar Service — the ONLY facade the UI should use (§35).
//   UI → CalendarService → Engine + Providers → Repository → (background) Sync
// 100% offline-capable. Sync runs silently in the background when online.
// ═══════════════════════════════════════════════════════════════════════════════

import type { CalendarEvent, EventCategory, CalendarDataStatus, UserEventRow } from './types'
import {
  type IsoDate, type CalendarDate,
  toCalendarDate, gregorianToJalali, gregorianToHijri, jalaliToIsoCached, hijriToIso,
} from './engine'
import { DatasetProvider, UserEventProvider, normalizeTitle } from './providers'
import { calendarDb, upsertUserEvent, deleteUserEvent, getActiveDatasets } from './repository'
import { ensureBuiltinDatasets, syncCalendarData, getCalendarDataStatus } from './sync'
import { generateId } from '../sync/db'

const datasetProvider = new DatasetProvider()
const userProvider = new UserEventProvider()

let initialized = false
let initPromise: Promise<void> | null = null

/** Idempotent init — installs builtin datasets on first run (§22), then syncs in background */
export async function initCalendarService(): Promise<void> {
  if (initialized) return
  if (!initPromise) {
    initPromise = (async () => {
      await ensureBuiltinDatasets()
      initialized = true
      // Smart background sync (§14) — never blocks, never required
      syncCalendarData().catch(() => {})
    })()
  }
  return initPromise
}

// ─── Day / month queries ──────────────────────────────────────────────────────

export interface DayInfo extends CalendarDate {
  events: CalendarEvent[]
  isHoliday: boolean
  holidayTitles: string[]
}

/** All three calendars + events + holiday status for ONE canonical date */
export async function getDayInfo(iso: IsoDate, filters?: CategoryFilters): Promise<DayInfo> {
  const [events, base] = await Promise.all([
    getEventsForRange(iso, iso, filters),
    Promise.resolve(toCalendarDate(iso)),
  ])
  const holidayTitles = events.filter(e => e.isHoliday).map(e => e.title)
  return {
    ...base,
    events,
    isHoliday: holidayTitles.length > 0,
    holidayTitles,
  }
}

export interface CategoryFilters {
  categories?: Record<EventCategory, boolean> | null
  countryCode?: string | null
}

function applyFilters(events: CalendarEvent[], filters?: CategoryFilters): CalendarEvent[] {
  if (!filters) return events
  let out = events
  if (filters.categories) {
    out = out.filter(e => filters.categories![e.category] !== false)
  }
  if (filters.countryCode) {
    // Events without a country are global; events WITH a country must match
    out = out.filter(e => !e.countryCode || e.countryCode === filters.countryCode)
  }
  return out
}

/** Events for an inclusive Gregorian range (offline — no network) */
export async function getEventsForRange(startIso: IsoDate, endIso: IsoDate, filters?: CategoryFilters): Promise<CalendarEvent[]> {
  await initCalendarService()
  const [dsEvents, userEvents] = await Promise.all([
    datasetProvider.getEventsForRange(startIso, endIso),
    userProvider.getEventsForRange(startIso, endIso),
  ])
  return applyFilters([...userEvents, ...dsEvents], filters)
}

export interface MonthEventsResult {
  jy: number
  jm: number
  monthLength: number
  events: CalendarEvent[]
  holidaysByDay: Map<number, string[]> // jalali day → titles
}

/** Month view data for the Jalali calendar (fast — caches materialization internally) */
export async function getJalaliMonthEvents(jy: number, jm: number, filters?: CategoryFilters): Promise<MonthEventsResult> {
  const startIso = jalaliToIsoCached(jy, jm, 1)
  const lastDay = jalaliMonthLengthSafe(jy, jm)
  const endIso = jalaliToIsoCached(jy, jm, lastDay)
  const events = await getEventsForRange(startIso, endIso, filters)
  const holidaysByDay = new Map<number, string[]>()
  for (const ev of events) {
    if (!ev.isHoliday || !ev.jalali || ev.jalali.jy !== jy || ev.jalali.jm !== jm) continue
    const list = holidaysByDay.get(ev.jalali.jd) || []
    list.push(ev.title)
    holidaysByDay.set(ev.jalali.jd, list)
  }
  return { jy, jm, monthLength: lastDay, events, holidaysByDay }
}

function jalaliMonthLengthSafe(jy: number, jm: number): number {
  // via engine: length = days between day1 and next-month day1
  const a = jalaliToIsoCached(jy, jm, 1)
  const njm = jm === 12 ? 1 : jm + 1
  const njy = jm === 12 ? jy + 1 : jy
  const b = jalaliToIsoCached(njy, njm, 1)
  const pa = { gy: +a.slice(0, 4), gm: +a.slice(5, 7), gd: +a.slice(8, 10) }
  const pb = { gy: +b.slice(0, 4), gm: +b.slice(5, 7), gd: +b.slice(8, 10) }
  const ta = Date.UTC(pa.gy, pa.gm - 1, pa.gd, 12)
  const tb = Date.UTC(pb.gy, pb.gm - 1, pb.gd, 12)
  return Math.round((tb - ta) / 86_400_000)
}

// ─── Search (§23 — fully offline) ─────────────────────────────────────────────

export async function searchEvents(query: string, limit: number = 50): Promise<Array<{ event: CalendarEvent; date: IsoDate }>> {
  await initCalendarService()
  const q = normalizeTitle(query)
  if (q.length < 2) return []

  // Search the recurring definitions (covers ALL years) + user events
  const rows = await getActiveDatasets()
  const results: Array<{ event: CalendarEvent; date: IsoDate }> = []
  const todayIso = new Date().toISOString().slice(0, 10)

  for (const row of rows) {
    try {
      const ds = JSON.parse(row.json) as import('./types').CalendarDataset
      for (const rec of ds.events) {
        const hay = normalizeTitle(`${rec.title} ${rec.titleEn || ''}`)
        if (!hay.includes(q)) continue
        const date = firstOccurrenceFrom(rec, todayIso)
        if (date) {
          results.push({
            event: {
              id: `${ds.datasetId}:${rec.id}`,
              title: rec.title,
              titleEn: rec.titleEn,
              canonicalDate: date,
              calendarType: rec.fixedJalali ? 'jalali' : rec.fixedHijri ? 'hijri' : 'gregorian',
              eventType: rec.eventType,
              category: rec.category,
              countryCode: rec.countryCode || ds.countryCode,
              isHoliday: !!rec.isHoliday,
              isOfficial: !!rec.isOfficial,
              source: ds.datasetId,
              sourcePriority: ds.priority,
              jalali: gregorianToJalali(date),
              hijri: undefined,
              language: ds.language,
            },
            date,
          })
        }
        if (results.length >= limit) return results
      }
    } catch { /* skip corrupt */ }
  }

  // User events search
  const userRows = await calendarDb.userEvents.toArray()
  for (const r of userRows) {
    if (r.deletedAt) continue
    if (normalizeTitle(r.title).includes(q)) {
      const j = gregorianToJalali(r.canonicalDate)
      results.push({
        event: {
          id: `user:${r.id}`, title: r.title, description: r.description,
          canonicalDate: r.canonicalDate, calendarType: 'user',
          eventType: 'UserEvent', category: 'user',
          isHoliday: false, isOfficial: false,
          source: 'user', sourcePriority: 1, jalali: j, language: 'fa',
        },
        date: r.canonicalDate,
      })
    }
  }
  return results.slice(0, limit)
}

/** Next occurrence (from a reference date) of a recurring definition */
function firstOccurrenceFrom(rec: import('./types').DatasetEvent, afterIso: IsoDate): IsoDate | null {
  try {
    if (rec.exactDate) return rec.exactDate
    if (rec.fixedGregorian) {
      const gy = Number(afterIso.slice(0, 4))
      const c1 = `${gy}-${String(rec.fixedGregorian.m).padStart(2, '0')}-${String(rec.fixedGregorian.d).padStart(2, '0')}`
      return c1 >= afterIso ? c1 : `${gy + 1}-${String(rec.fixedGregorian.m).padStart(2, '0')}-${String(rec.fixedGregorian.d).padStart(2, '0')}`
    }
    if (rec.fixedJalali) {
      const jy = gregorianToJalali(afterIso).jy
      const c1 = jalaliToIsoCached(jy, rec.fixedJalali.m, rec.fixedJalali.d)
      return c1 >= afterIso ? c1 : jalaliToIsoCached(jy + 1, rec.fixedJalali.m, rec.fixedJalali.d)
    }
    if (rec.fixedHijri) {
      const hy = gregorianToHijri(afterIso).hy
      const c1 = hijriToIso(hy, rec.fixedHijri.m, rec.fixedHijri.d)
      return c1 >= afterIso ? c1 : hijriToIso(hy + 1, rec.fixedHijri.m, rec.fixedHijri.d)
    }
  } catch { /* ignore */ }
  return null
}

// ─── User events CRUD ─────────────────────────────────────────────────────────

export async function addUserEvent(input: { title: string; canonicalDate: IsoDate; description?: string; recurrence?: 'none' | 'yearly'; color?: string }): Promise<UserEventRow> {
  const row: UserEventRow = {
    id: generateId(),
    title: input.title,
    description: input.description,
    canonicalDate: input.canonicalDate,
    recurrence: input.recurrence || 'none',
    color: input.color,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: null,
  }
  await upsertUserEvent(row)
  return row
}

export async function updateUserEvent(id: string, patch: Partial<UserEventRow>): Promise<void> {
  const row = await calendarDb.userEvents.get(id)
  if (!row) return
  await upsertUserEvent({ ...row, ...patch, id, updatedAt: Date.now() })
}

export async function removeUserEvent(id: string): Promise<void> {
  await deleteUserEvent(id)
}

// ─── Data status / sync controls (§33) ────────────────────────────────────────

export async function getCalendarStatus(): Promise<CalendarDataStatus> {
  return getCalendarDataStatus()
}

export async function checkCalendarUpdates(force: boolean = false) {
  return syncCalendarData(force)
}
