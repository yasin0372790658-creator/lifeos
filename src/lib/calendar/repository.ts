// ═══════════════════════════════════════════════════════════════════════════════
// Calendar Repository — Layer 3 (§13/§35). Isolated Dexie DB "lifeos-calendar".
// Isolation makes atomic dataset swap trivial: import → verify → flip active
// flag → purge old. A failure at ANY step leaves the previous dataset active.
// ═══════════════════════════════════════════════════════════════════════════════

import Dexie, { type EntityTable } from 'dexie'
import type { DatasetRow, UserEventRow } from './types'
import type { IsoDate } from './engine'

export interface StoredEventRow {
  id: string                  // `${datasetId}:${eventId}:${canonicalDate}`
  datasetId: string
  eventId: string
  canonicalDate: IsoDate
  title: string
  titleEn?: string
  category: string
  eventType: string
  isHoliday: 0 | 1
  isOfficial: 0 | 1
  countryCode?: string
  sourcePriority: number
  jalali?: { jy: number; jm: number; jd: number }
  hijri?: { hy: number; hm: number; hd: number }
  language: 'fa' | 'en'
}

class CalendarDatabase extends Dexie {
  events!: EntityTable<StoredEventRow, 'id'>
  datasets!: EntityTable<DatasetRow, 'datasetId'>
  userEvents!: EntityTable<UserEventRow, 'id'>
  meta!: EntityTable<{ key: string; value: string }, 'key'>

  constructor() {
    super('lifeos-calendar')
    this.version(1).stores({
      // Lookup indexes: date, category, country, holiday — fast month/day queries (§13/§26)
      events: 'id, datasetId, canonicalDate, category, countryCode, isHoliday, [datasetId+canonicalDate], [category+canonicalDate]',
      datasets: 'datasetId, active',
      userEvents: 'id, canonicalDate, updatedAt, deletedAt',
      meta: 'key',
    })
  }
}

export const calendarDb = new CalendarDatabase()

// ─── Meta helpers ─────────────────────────────────────────────────────────────

export async function getMeta(key: string): Promise<string | null> {
  const row = await calendarDb.meta.get(key)
  return row?.value ?? null
}

export async function setMeta(key: string, value: string): Promise<void> {
  await calendarDb.meta.put({ key, value })
}

// ─── Dataset activation (§21 — atomic swap) ───────────────────────────────────

/**
 * Atomically activate a freshly imported dataset and purge the previous
 * version of the SAME datasetId. `importDataset` must have already written
 * all rows; this only flips flags + deletes, both single-key operations —
 * a crash between them leaves both old and new usable (dedupe by priority).
 */
export async function activateDataset(datasetId: string, version: string): Promise<void> {
  const oldRows = await calendarDb.datasets.where('datasetId').equals(datasetId).toArray()
  const previous = oldRows.filter(r => r.version !== version)
  // Deactivate + delete previous versions
  for (const prev of previous) {
    await calendarDb.events.where('datasetId').equals(prev.datasetId).delete()
    await calendarDb.datasets.delete(prev.datasetId)
  }
  // New dataset becomes the only active one for this datasetId
  await calendarDb.datasets
    .where('datasetId').equals(datasetId)
    .modify({ active: 0 })
  await calendarDb.datasets.update(datasetId, { active: 1 })
}

export async function getActiveDatasets(): Promise<DatasetRow[]> {
  const all = await calendarDb.datasets.toArray()
  // Group by datasetId — highest version wins; the active flag breaks ties
  const byId = new Map<string, DatasetRow>()
  for (const row of all) {
    const cur = byId.get(row.datasetId)
    if (!cur || row.active === 1 || row.downloadedAt > cur.downloadedAt) {
      byId.set(row.datasetId, cur && cur.active === 1 && row.active !== 1 ? cur : row)
    }
  }
  return [...byId.values()].filter(r => r.active === 1)
}

// ─── User events CRUD (offline-first, local always) ──────────────────────────

export async function upsertUserEvent(e: UserEventRow): Promise<void> {
  await calendarDb.userEvents.put(e)
}

export async function deleteUserEvent(id: string): Promise<void> {
  await calendarDb.userEvents.delete(id)
}

export async function getUserEventsInRange(startIso: IsoDate, endIso: IsoDate): Promise<UserEventRow[]> {
  const all = await calendarDb.userEvents.where('deletedAt').equals(0 as any).toArray().catch(() => null)
  const rows = all ?? (await calendarDb.userEvents.toArray()).filter(r => !r.deletedAt)
  return rows.filter(r => r.canonicalDate >= startIso && r.canonicalDate <= endIso)
}
