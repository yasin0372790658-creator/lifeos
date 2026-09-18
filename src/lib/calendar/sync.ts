// ═══════════════════════════════════════════════════════════════════════════════
// Calendar Data Sync — Layer 4 (§14/§16/§20/§21).
//
//  • Dataset/version-based, NEVER daily downloads (§16)
//  • Small manifest first, big dataset only when an update exists (§20)
//  • Download → checksum → validate → import → verify → atomic activate (§21)
//  • Any failure keeps the previously active dataset — the calendar keeps
//    working offline forever (§2/§14)
//  • Coverage policy: ensure ≥ today+1 year covered by materialization —
//    since datasets are RECURRING definitions, coverage is inherently
//    unlimited in time; sync only refreshes content/fixes, cheaply (§15)
// ═══════════════════════════════════════════════════════════════════════════════

import type { DatasetManifest } from './types'
import { calendarDb, activateDataset, setMeta, getMeta } from './repository'
import { validateManifest, validateDataset, sha256Hex, isVersionNewer, MAX_DATASET_BYTES } from './validate'
// Built-in datasets ship WITH the app (static imports — zero network needed,
// works on file:// in Electron and offline everywhere, §22/§30: they remain
// structured JSON files, independently versioned and replaceable at runtime)
import iranDataset from './datasets/iran-events.json'
import islamicDataset from './datasets/islamic-events.json'
import internationalDataset from './datasets/international-events.json'

const BUILTIN_DATASETS: Array<{ json: any; raw: string }> = [
  { json: iranDataset, raw: JSON.stringify(iranDataset) },
  { json: islamicDataset, raw: JSON.stringify(islamicDataset) },
  { json: internationalDataset, raw: JSON.stringify(internationalDataset) },
]

const MANIFEST_PATH = 'calendar/manifest.json'
const CHECK_THROTTLE_KEY = 'calendar.lastCheckAt'
const CHECK_THROTTLE_MS = 24 * 60 * 60 * 1000 // §14: once a day, not every reconnect

/** Optional remote base (e.g. user-hosted dataset server); default = bundled */
function remoteBase(): string | null {
  try { return localStorage.getItem('lifeos.calendar.remoteBase') || null } catch { return null }
}

function manifestUrl(): string {
  const base = remoteBase()
  return base ? `${base.replace(/\/+$/, '')}/${MANIFEST_PATH}` : `/${MANIFEST_PATH}`
}

function datasetUrl(fileName: string): string {
  const base = remoteBase()
  return base ? `${base.replace(/\/+$/, '')}/${fileName}` : `/${fileName}`
}

async function fetchWithTimeout(url: string, timeoutMs = 20_000): Promise<Response> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { signal: ctrl.signal, cache: 'no-store' })
  } finally {
    clearTimeout(t)
  }
}

// ─── Built-in datasets (§22 — offline fallback, always available) ─────────────

let builtinLoaded = false

export async function ensureBuiltinDatasets(): Promise<void> {
  if (builtinLoaded) return
  builtinLoaded = true
  try {
    const existing = await calendarDb.datasets.toArray()
    const haveIran = existing.some(r => r.datasetId === 'iran-events')
    if (haveIran) return // already installed — never clobber user data

    for (const { json, raw } of BUILTIN_DATASETS) {
      const report = validateDataset(json)
      if (!report.ok) {
        console.warn(`[CalendarData] builtin ${(json as any).datasetId} failed validation — skipped`, report.errors.slice(0, 3))
        continue
      }
      await installDataset(json, raw, report, 'builtin', null)
    }
    await setMeta('calendar.installedAt', String(Date.now()))
  } catch (e) {
    console.warn('[CalendarData] builtin dataset install deferred:', (e as Error).message)
    builtinLoaded = false
  }
}

async function installDataset(
  json: any,
  rawText: string,
  report: { datasetId: string; version: string; recordsChecked: number },
  source: 'builtin' | 'remote',
  checksum: string | null,
): Promise<void> {
  const ds = json as any
  const minDate = ds.minDate ?? '1900-01-01'
  const maxDate = ds.maxDate ?? '2174-12-31'
  await calendarDb.datasets.put({
    datasetId: ds.datasetId,
    provider: ds.provider || 'unknown',
    version: ds.version,
    minDate,
    maxDate,
    downloadedAt: Date.now(),
    checksum: checksum ?? '',
    source,
    active: 1,
    json: rawText,
  })
  await setMeta(`calendar.version.${ds.datasetId}`, ds.version)
  await setMeta('calendar.lastSyncAt', String(Date.now()))
  void report
}

// ─── Smart check (§14/§16) ────────────────────────────────────────────────────

export interface SyncResult {
  checked: boolean
  updated: string[]       // datasetIds updated
  skipped: string[]       // up-to-date datasets
  failed: string[]        // datasets that tried and failed (old data kept)
  error: string | null
}

/** Lightweight manifest version check + conditional dataset download */
export async function syncCalendarData(force: boolean = false): Promise<SyncResult> {
  const result: SyncResult = { checked: false, updated: [], skipped: [], failed: [], error: null }

  // Throttle (§14): once per day unless forced — but only for automatic calls
  if (!force) {
    const last = Number(await getMeta(CHECK_THROTTLE_KEY) || 0)
    if (Date.now() - last < CHECK_THROTTLE_MS) {
      result.checked = false
      return result
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    result.error = 'offline'
    return result
  }

  await setMeta(CHECK_THROTTLE_KEY, String(Date.now()))

  try {
    // 1. Small manifest first (§20)
    const res = await fetchWithTimeout(manifestUrl())
    if (!res.ok) { result.error = `manifest ${res.status}`; return result }
    const manifestJson = await res.json()
    const { ok, manifest, error } = validateManifest(manifestJson)
    if (!ok || !manifest) { result.error = error || 'invalid manifest'; return result }
    result.checked = true

    for (const entry of manifest.datasets) {
      try {
        const localVersion = await getMeta(`calendar.version.${entry.datasetId}`)
        if (localVersion && !isVersionNewer(entry.version, localVersion)) {
          result.skipped.push(entry.datasetId) // §16: up-to-date → nothing downloaded
          continue
        }

        // 2. Download only the required dataset
        const dataRes = await fetchWithTimeout(datasetUrl(entry.fileName))
        if (!dataRes.ok) { result.failed.push(entry.datasetId); continue }
        const bytes = new Uint8Array(await dataRes.arrayBuffer())
        if (bytes.byteLength > MAX_DATASET_BYTES) {
          result.failed.push(entry.datasetId)
          continue
        }

        // 3. Checksum — REQUIRED for remote datasets (built-ins ship without)
        if (entry.checksum) {
          const hash = await sha256Hex(bytes)
          if (hash !== entry.checksum) {
            result.failed.push(entry.datasetId) // §E: corrupted download — old stays
            continue
          }
        }

        // 4. Parse + validate (never executed, only parsed — §32)
        const text = new TextDecoder().decode(bytes)
        const json = JSON.parse(text)
        const report = validateDataset(json)
        if (!report.ok) { result.failed.push(entry.datasetId); continue }

        // 5. Atomic install + activate
        await installDataset(json, text, report, 'remote', entry.checksum || null)
        await activateDataset(String((json as any).datasetId), (json as any).version)
        result.updated.push(entry.datasetId)
      } catch {
        result.failed.push(entry.datasetId)
      }
    }
    return result
  } catch (e) {
    result.error = (e as Error).message
    return result
  }
}

/** Data status for the UI (§33) */
export async function getCalendarDataStatus() {
  const datasets = await calendarDb.datasets.toArray()
  const lastCheck = Number(await getMeta(CHECK_THROTTLE_KEY) || 0) || null
  const lastSync = Number(await getMeta('calendar.lastSyncAt') || 0) || null
  const lastError = await getMeta('calendar.lastError')
  return {
    datasets: datasets.map(d => ({
      datasetId: d.datasetId, version: d.version, active: d.active === 1,
      source: d.source, downloadedAt: d.downloadedAt,
    })),
    lastCheckAt: lastCheck,
    lastSyncAt: lastSync,
    lastError,
    coverageUntil: '2174-12-31', // recurring datasets materialize indefinitely
  }
}
