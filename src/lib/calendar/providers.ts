// ═══════════════════════════════════════════════════════════════════════════════
// Event Providers — Layer 2 (§7). Each provider materializes its dataset
// recurrences into concrete CalendarEvents for a Gregorian window, using the
// ENGINE for all conversions (single canonical path, §4/§18).
//
// Recurrence semantics:
//   fixedJalali {m,d}   → same Jalali month/day every Jalali year
//   fixedHijri  {m,d}   → same Hijri month/day every Hijri year (Umm al-Qura)
//   fixedGregorian {m,d}→ same Gregorian month/day every Gregorian year
//   exactDate           → one-off concrete event
//
// Source priority (§19): when two datasets produce the same (date,title),
// the provider with the SMALLER priority number wins and the conflict is
// logged — never silently random.
// ═══════════════════════════════════════════════════════════════════════════════

import type { CalendarDataset, DatasetEvent, CalendarEvent, ICalendarEventProvider } from './types'
import {
  type IsoDate,
  gregorianToJalali, gregorianToHijri, jalaliToIsoCached, hijriToIso,
} from './engine'
import { getActiveDatasets, calendarDb } from './repository'

export const PRIORITY_CONFLICT_LOG: string[] = []

// ─── Materialization core ─────────────────────────────────────────────────────

interface MaterializeContext {
  startIso: IsoDate
  endIso: IsoDate
  /** Gregorian years covered by the window */
  gregorianYears: number[]
}

function yearsCovered(startIso: IsoDate, endIso: IsoDate): number[] {
  const ys: number[] = []
  for (let y = Number(startIso.slice(0, 4)); y <= Number(endIso.slice(0, 4)); y++) ys.push(y)
  return ys
}

/** Build a concrete event from a dataset record + resolved canonical date */
function materialize(ds: CalendarDataset, rec: DatasetEvent, iso: IsoDate): CalendarEvent | null {
  const j = gregorianToJalali(iso)
  const h = gregorianToHijri(iso)
  return {
    id: `${ds.datasetId}:${rec.id}:${iso}`,
    title: rec.title,
    titleEn: rec.titleEn,
    canonicalDate: iso,
    calendarType: rec.fixedJalali ? 'jalali' : rec.fixedHijri ? 'hijri' : 'gregorian',
    eventType: rec.eventType,
    category: rec.category,
    countryCode: rec.countryCode || ds.countryCode,
    isHoliday: !!rec.isHoliday,
    isOfficial: !!rec.isOfficial,
    source: ds.datasetId,
    sourcePriority: ds.priority,
    jalali: { jy: j.jy, jm: j.jm, jd: j.jd },
    hijri: { hy: h.hy, hm: h.hm, hd: h.hd },
    language: ds.language,
  }
}

/** Materialize one dataset into the window */
export function materializeDataset(ds: CalendarDataset, ctx: MaterializeContext): CalendarEvent[] {
  const out: CalendarEvent[] = []
  for (const rec of ds.events) {
    if (rec.exactDate) {
      if (rec.exactDate >= ctx.startIso && rec.exactDate <= ctx.endIso) {
        const ev = materialize(ds, rec, rec.exactDate)
        if (ev) out.push(ev)
      }
      continue
    }
    if (rec.fixedGregorian) {
      const { m, d } = rec.fixedGregorian
      for (const gy of ctx.gregorianYears) {
        const iso = `${gy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        // Range check still needed (year boundary windows)
        if (iso >= ctx.startIso && iso <= ctx.endIso) {
          const ev = materialize(ds, rec, iso)
          if (ev) out.push(ev)
        }
      }
      continue
    }
    if (rec.fixedJalali) {
      const { m, d } = rec.fixedJalali
      // Probe Jalali years intersecting the window (start year -1 … +1 for safety)
      const jStart = gregorianToJalali(ctx.startIso).jy
      const jEnd = gregorianToJalali(ctx.endIso).jy
      for (let jy = jStart - 1; jy <= jEnd + 1; jy++) {
        const iso = jalaliToIsoCached(jy, m, d)
        if (iso >= ctx.startIso && iso <= ctx.endIso) {
          const ev = materialize(ds, rec, iso)
          if (ev) out.push(ev)
        }
      }
      continue
    }
    if (rec.fixedHijri) {
      const { m, d } = rec.fixedHijri
      const hStart = gregorianToHijri(ctx.startIso).hy
      const hEnd = gregorianToHijri(ctx.endIso).hy
      for (let hy = hStart - 1; hy <= hEnd + 1; hy++) {
        const iso = hijriToIso(hy, m, d)
        if (iso >= ctx.startIso && iso <= ctx.endIso) {
          const ev = materialize(ds, rec, iso)
          if (ev) out.push(ev)
        }
      }
      continue
    }
  }
  return out
}

/** Merge events from multiple datasets with deterministic priority resolution (§19) */
export function mergeWithPriority(all: CalendarEvent[]): CalendarEvent[] {
  // Group by (date, normalized title)
  const groups = new Map<string, CalendarEvent[]>()
  for (const ev of all) {
    const key = `${ev.canonicalDate}|${normalizeTitle(ev.title)}`
    const list = groups.get(key)
    if (list) list.push(ev)
    else groups.set(key, [ev])
  }
  const result: CalendarEvent[] = []
  for (const [, list] of groups) {
    if (list.length === 1) { result.push(list[0]); continue }
    const sorted = [...list].sort((a, b) => a.sourcePriority - b.sourcePriority)
    const winner = sorted[0]
    const losers = sorted.slice(1).filter(l => l.source !== winner.source)
    if (losers.length > 0) {
      PRIORITY_CONFLICT_LOG.push(
        `[CalendarData] source conflict on ${winner.canonicalDate}: '${winner.title}' → ${winner.source} (p${winner.sourcePriority}) over ${losers.map(l => `${l.source}(p${l.sourcePriority})`).join(', ')}`,
      )
    }
    result.push(winner)
  }
  return result
}

/** Normalize Persian/Arabic text for dedupe + search (ی/ي، ک/ك، نیم‌فاصله…) */
export function normalizeTitle(t: string): string {
  return t
    .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

// ─── Builtin dataset provider (reads active datasets from repository) ────────

export class DatasetProvider implements ICalendarEventProvider {
  readonly id: string
  readonly categories = ['iranian', 'islamic', 'international', 'publicHoliday', 'cultural', 'historical', 'observance'] as const

  constructor(id: string = 'datasets') { this.id = id }

  private cache: { key: string; events: CalendarEvent[] } | null = null

  async getEventsForRange(startIso: IsoDate, endIso: IsoDate): Promise<CalendarEvent[]> {
    const key = `${startIso}..${endIso}:${await datasetVersionsKey()}`
    if (this.cache?.key === key) return this.cache.events

    const datasets = await getActiveDatasets()
    const ctx: MaterializeContext = { startIso, endIso, gregorianYears: yearsCovered(startIso, endIso) }
    const all: CalendarEvent[] = []
    for (const row of datasets) {
      try {
        const ds = JSON.parse(row.json) as CalendarDataset
        all.push(...materializeDataset(ds, ctx))
      } catch { /* corrupted dataset row — skip, never break the calendar */ }
    }
    const events = mergeWithPriority(all).sort((a, b) => a.canonicalDate.localeCompare(b.canonicalDate))
    this.cache = { key, events }
    return events
  }
}

/** Compact fingerprint of active dataset versions — cache-busting key */
async function datasetVersionsKey(): Promise<string> {
  const rows = await getActiveDatasets()
  return rows.map(r => `${r.datasetId}@${r.version}`).join(',')
}

// ─── User events provider (local-first, works fully offline) ─────────────────

export class UserEventProvider implements ICalendarEventProvider {
  readonly id = 'user-events'
  readonly categories = ['user'] as const

  async getEventsForRange(startIso: IsoDate, endIso: IsoDate): Promise<CalendarEvent[]> {
    const rows = await calendarDb.userEvents.toArray()
    const out: CalendarEvent[] = []
    const gStart = Number(startIso.slice(0, 4))
    const gEnd = Number(endIso.slice(0, 4))
    for (const r of rows) {
      if (r.deletedAt) continue
      const dates: IsoDate[] = []
      if (r.recurrence === 'yearly') {
        const md = r.canonicalDate.slice(5) // "MM-DD"
        for (let gy = gStart; gy <= gEnd; gy++) dates.push(`${gy}-${md}`)
      } else if (r.canonicalDate >= startIso && r.canonicalDate <= endIso) {
        dates.push(r.canonicalDate)
      }
      for (const iso of dates) {
        if (iso < startIso || iso > endIso) continue
        const j = gregorianToJalali(iso)
        const h = gregorianToHijri(iso)
        out.push({
          id: `user:${r.id}:${iso}`,
          title: r.title,
          description: r.description,
          canonicalDate: iso,
          calendarType: 'user',
          eventType: 'UserEvent',
          category: 'user',
          isHoliday: false,
          isOfficial: false,
          source: 'user',
          sourcePriority: 1, // user events always win over datasets (§19 — intentionally)
          jalali: j,
          hijri: h,
          language: 'fa',
        })
      }
    }
    return out.sort((a, b) => a.canonicalDate.localeCompare(b.canonicalDate))
  }
}
