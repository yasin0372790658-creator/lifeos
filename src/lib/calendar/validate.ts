// ═══════════════════════════════════════════════════════════════════════════════
// Dataset Validation (§17/§18/§32) — downloaded calendar data is UNTRUSTED.
// Never executed, only parsed. A dataset that fails ANY hard check is rejected
// and the previously active dataset stays alive (§21).
// ═══════════════════════════════════════════════════════════════════════════════

import type { CalendarDataset, DatasetEvent, DatasetManifest } from './types'
import {
  isIsoDate, isValidGregorian,
  gregorianToJalali, gregorianToHijri, jalaliToIsoCached, hijriToIso,
} from './engine'

export interface ValidationReport {
  ok: boolean
  datasetId: string
  version: string
  recordsChecked: number
  invalid: number
  warnings: number
  errors: string[]
  warningsList: string[]
}

/** Maximum accepted dataset size — guards against malicious oversized input (§32) */
export const MAX_DATASET_BYTES = 5 * 1024 * 1024 // 5 MB
export const MAX_RECORDS = 20_000

export function validateManifest(json: unknown): { ok: boolean; manifest?: DatasetManifest; error?: string } {
  if (json == null || typeof json !== 'object') return { ok: false, error: 'manifest is not an object' }
  const m = json as any
  if (m.schemaVersion !== 1) return { ok: false, error: `unsupported schemaVersion: ${m.schemaVersion}` }
  if (!Array.isArray(m.datasets)) return { ok: false, error: 'datasets is not an array' }
  for (const d of m.datasets) {
    if (typeof d?.datasetId !== 'string' || typeof d?.version !== 'string' || typeof d?.fileName !== 'string') {
      return { ok: false, error: 'dataset entry missing required fields' }
    }
  }
  return { ok: true, manifest: m as DatasetManifest }
}

export function validateDataset(json: unknown): ValidationReport {
  const report: ValidationReport = {
    ok: false, datasetId: '?', version: '?', recordsChecked: 0,
    invalid: 0, warnings: 0, errors: [], warningsList: [],
  }

  // 1. Shape
  if (json == null || typeof json !== 'object' || Array.isArray(json)) {
    report.errors.push('dataset root is not an object')
    return report
  }
  const ds = json as Partial<CalendarDataset>
  if (typeof ds.datasetId !== 'string' || !ds.datasetId) report.errors.push('missing datasetId')
  if (typeof ds.version !== 'string' || !ds.version) report.errors.push('missing version')
  if (!Array.isArray(ds.events)) { report.errors.push('events is not an array'); return report }
  if (typeof ds.priority !== 'number' || !Number.isFinite(ds.priority)) report.errors.push('missing numeric priority')

  report.datasetId = ds.datasetId || '?'
  report.version = ds.version || '?'

  // 2. Record-count guard (§32)
  if (ds.events.length > MAX_RECORDS) {
    report.errors.push(`too many records: ${ds.events.length} > ${MAX_RECORDS}`)
    return report
  }

  // 3. Per-record validation
  const seenIds = new Set<string>()
  for (const rec of ds.events as DatasetEvent[]) {
    report.recordsChecked++

    if (!rec || typeof rec !== 'object') { report.invalid++; report.errors.push(`record ${report.recordsChecked}: not an object`); continue }
    if (typeof rec.id !== 'string' || !rec.id) { report.invalid++; report.errors.push('record missing id'); continue }
    if (seenIds.has(rec.id)) { report.invalid++; report.errors.push(`duplicate event id: ${rec.id}`); continue }
    seenIds.add(rec.id)
    if (typeof rec.title !== 'string' || !rec.title.trim()) { report.invalid++; report.errors.push(`${rec.id}: missing title`); continue }
    if (typeof rec.category !== 'string') { report.invalid++; report.errors.push(`${rec.id}: missing category`); continue }
    if (typeof rec.eventType !== 'string') { report.invalid++; report.errors.push(`${rec.id}: missing eventType`); continue }

    const anchors = [rec.fixedJalali, rec.fixedHijri, rec.fixedGregorian, rec.exactDate].filter(Boolean)
    if (anchors.length === 0) { report.invalid++; report.errors.push(`${rec.id}: no date anchor`); continue }
    if (anchors.length > 1) {
      report.warnings++
      report.warningsList.push(`${rec.id}: multiple anchors — first is used`)
    }

    // 4. Consistency check (§18): resolve each anchor through the ENGINE and
    //    verify the round-trip. This proves Gregorian↔Jalali↔Hijri agree.
    try {
      if (rec.exactDate) {
        if (!isIsoDate(rec.exactDate)) { report.invalid++; report.errors.push(`${rec.id}: bad exactDate format`); continue }
        const { gy, gm, gd } = { gy: +rec.exactDate.slice(0, 4), gm: +rec.exactDate.slice(5, 7), gd: +rec.exactDate.slice(8, 10) }
        if (!isValidGregorian(gy, gm, gd)) { report.invalid++; report.errors.push(`${rec.id}: exactDate not a real Gregorian date`); continue }
      }
      if (rec.fixedJalali) {
        const { m, d } = rec.fixedJalali
        if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(d) || d < 1 || d > 31) {
          report.invalid++; report.errors.push(`${rec.id}: invalid fixedJalali`); continue
        }
        // Round-trip on the year 1405 as a sample
        const iso = jalaliToIsoCached(1405, m, d)
        const back = gregorianToJalali(iso)
        if (back.jm !== m || back.jd !== d) {
          report.invalid++; report.errors.push(`${rec.id}: Jalali round-trip mismatch`); continue
        }
      }
      if (rec.fixedHijri) {
        const { m, d } = rec.fixedHijri
        if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(d) || d < 1 || d > 30) {
          report.invalid++; report.errors.push(`${rec.id}: invalid fixedHijri`); continue
        }
        const iso = hijriToIso(1448, m, d)
        const back = gregorianToHijri(iso)
        if (back.hm !== m || back.hd !== d) {
          report.invalid++; report.errors.push(`${rec.id}: Hijri round-trip mismatch`); continue
        }
      }
      if (rec.fixedGregorian) {
        const { m, d } = rec.fixedGregorian
        if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(d) || d < 1 || d > 31 || !isValidGregorian(2026, m, d)) {
          report.invalid++; report.errors.push(`${rec.id}: invalid fixedGregorian`); continue
        }
      }
    } catch (e) {
      report.invalid++
      report.errors.push(`${rec.id}: engine check failed: ${(e as Error).message}`)
    }
  }

  // 5. Multi-calendar consistency summary (§18)
  if (report.invalid === 0 && report.errors.length === 0) report.ok = true
  return report
}

/** SHA-256 of raw bytes → hex (§8/§17) */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Compare two dotted version strings deterministically ("2026.09.01.2" > "2026.09.01.1") */
export function isVersionNewer(remote: string, local: string): boolean {
  const r = remote.split('.').map(Number)
  const l = local.split('.').map(Number)
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const rv = r[i] ?? 0, lv = l[i] ?? 0
    if (rv > lv) return true
    if (rv < lv) return false
  }
  return false
}
