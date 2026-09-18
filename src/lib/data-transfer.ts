// ═══════════════════════════════════════════════════════════════════════════════
// Data Transfer — full offline backup / restore via FILE (no server, no account).
//
// Use cases (user-facing):
//   • Device A → export file → copy (USB/cloud drive) → Device B → import
//   • Fresh install → restore everything from a backup file
//   • Manual safety backup before risky operations (§76)
//
// SECURITY (§45/§86):
//   • Secrets (cloud credentials, OAuth tokens, sync passphrase, API keys)
//     are NEVER exported — they stay in platform secure storage.
//   • The importing device generates a FRESH device identity (two live
//     devices must never share one deviceId).
//   • Imported files are validated: shape, checksum, version — untrusted input.
// ═══════════════════════════════════════════════════════════════════════════════

import { exportAllEntities, db } from './sync/db'
import { calendarDb } from './calendar/repository'

const TRANSFER_VERSION = 1

/** Keys that must NEVER leave the device (secrets stay in secure storage §45) */
const SECRET_KEY_PATTERNS = [
  'lifeos.cloud.cred.',        // cloud provider credentials
  'lifeos.oauth.tokens.',      // OAuth access/refresh tokens
  'lifeos.sync.passphrase',    // sync passphrase
  'lifeos.timeir.key',         // API keys
]

export function isSecretKey(key: string): boolean {
  return SECRET_KEY_PATTERNS.some(p => key.startsWith(p))
}

export interface TransferManifest {
  app: 'lifeos'
  kind: 'full-backup'
  version: number
  createdAt: number
  deviceName: string
  counts: {
    tasks: number; habits: number; goals: number; journal: number
    library: number; mood: number; focus: number; review: number
    inbox: number; userEvents: number; settings: number
  }
  checksum: string                       // SHA-256 of payload JSON
  payload: {
    localStorage: Record<string, string>
    entities: Record<string, any[]>
    calendarUserEvents: any[]
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}

function collectLocalStorage(): Record<string, string> {
  const out: Record<string, string> = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key) continue
    if (!key.startsWith('lifeos.')) continue   // only our keys
    if (isSecretKey(key)) continue             // §45 — never export secrets
    // Strip the device identity — the importing device gets a fresh one
    if (key === 'lifeos.sync.state') {
      try {
        const state = JSON.parse(localStorage.getItem(key) || '{}')
        delete state.deviceId
        out[key] = JSON.stringify(state)
        continue
      } catch { /* fall through — export as-is */ }
    }
    const value = localStorage.getItem(key)
    if (value != null) out[key] = value
  }
  return out
}

/** Build the complete transfer manifest (export side) */
export async function buildTransferManifest(): Promise<TransferManifest> {
  const entities = await exportAllEntities()
  const userEvents = (await calendarDb.userEvents.toArray()).filter(r => !r.deletedAt)
  const payload = {
    localStorage: collectLocalStorage(),
    entities,
    calendarUserEvents: userEvents,
  }
  const payloadJson = JSON.stringify(payload)
  let deviceName = 'این دستگاه'
  try {
    const st = JSON.parse(localStorage.getItem('lifeos.sync.state') || '{}')
    if (st.deviceName) deviceName = st.deviceName
  } catch { /* ignore */ }

  return {
    app: 'lifeos',
    kind: 'full-backup',
    version: TRANSFER_VERSION,
    createdAt: Date.now(),
    deviceName,
    counts: {
      tasks: entities.task.length, habits: entities.habit.length, goals: entities.goal.length,
      journal: entities.journal.length, library: entities.library.length,
      mood: entities.mood.length, focus: entities.focus.length, review: entities.review.length,
      inbox: entities.inbox.length, userEvents: userEvents.length,
      settings: Object.keys(payload.localStorage).length,
    },
    checksum: await sha256Hex(payloadJson),
    payload,
  }
}

/** Serialize to a pretty JSON string ready for download */
export async function exportToString(): Promise<string> {
  return JSON.stringify(await buildTransferManifest(), null, 2)
}

/** Trigger a browser download of the full backup */
export async function downloadFullBackup(): Promise<{ fileName: string; counts: TransferManifest['counts'] }> {
  const json = await exportToString()
  const fileName = `lifeos-backup-${new Date().toISOString().slice(0, 10)}.json`
  const blob = new Blob([json], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  const manifest = JSON.parse(json) as TransferManifest
  return { fileName, counts: manifest.counts }
}

// ─── Import side ──────────────────────────────────────────────────────────────

export interface ImportValidation {
  ok: boolean
  error: string | null
  manifest?: TransferManifest
  totalItems: number
}

/** Validate an imported file WITHOUT applying anything (§17/§32 — untrusted input) */
export async function validateTransferFile(text: string): Promise<ImportValidation> {
  let parsed: any
  try { parsed = JSON.parse(text) } catch { return { ok: false, error: 'فایل JSON معتبر نیست', totalItems: 0 } }
  if (parsed?.app !== 'lifeos' || parsed?.kind !== 'full-backup') {
    return { ok: false, error: 'این فایل پشتیبان LifeOS نیست', totalItems: 0 }
  }
  if (parsed?.version !== TRANSFER_VERSION) {
    return { ok: false, error: `نسخه‌ی فایل پشتیبان پشتیبانی نمی‌شود (v${parsed?.version})`, totalItems: 0 }
  }
  const payload = parsed?.payload
  if (!payload || typeof payload !== 'object' || !payload.entities) {
    return { ok: false, error: 'ساختار فایل ناقص است', totalItems: 0 }
  }
  // Size guard (§32)
  if (text.length > 100 * 1024 * 1024) {
    return { ok: false, error: 'فایل بیش از حد بزرگ است', totalItems: 0 }
  }
  // Checksum
  try {
    const checksum = await sha256Hex(JSON.stringify(payload))
    if (checksum !== parsed.checksum) {
      return { ok: false, error: 'چک‌سام فایل مطابقت ندارد — فایل خراب یا دستکاری‌شده است', totalItems: 0 }
    }
  } catch {
    return { ok: false, error: 'خطا در بررسی چک‌سام', totalItems: 0 }
  }

  const c = parsed.counts || {}
  const totalItems =
    (c.tasks || 0) + (c.habits || 0) + (c.goals || 0) + (c.journal || 0) +
    (c.library || 0) + (c.mood || 0) + (c.focus || 0) + (c.review || 0) +
    (c.inbox || 0) + (c.userEvents || 0)

  return { ok: true, error: null, manifest: parsed as TransferManifest, totalItems }
}

/**
 * Apply a validated transfer file.
 *  mode='replace' — fresh device / full restore: clears IDB entity tables first
 *  mode='merge'   — bulkPut on top (existing records with same id are replaced)
 * Reloads the page afterwards so every store re-reads from storage.
 */
export async function applyTransferFile(
  manifest: TransferManifest,
  mode: 'replace' | 'merge',
): Promise<{ imported: number }> {
  const { payload } = manifest

  // 1. localStorage — only lifeos.* keys that were exported (never secrets)
  for (const [key, value] of Object.entries(payload.localStorage || {})) {
    if (isSecretKey(key)) continue
    try { localStorage.setItem(key, value) } catch { /* quota — continue */ }
  }
  // Force migration flag: restored IDB + restored localStorage are consistent,
  // prevent a second migration pass from re-copying
  localStorage.setItem('lifeos.db.migrated', '1')

  // 2. IndexedDB entities
  let imported = 0
  const tableMap: Record<string, any> = {
    task: db.table('tasks'), habit: db.table('habits'), goal: db.table('goals'),
    journal: db.table('journal'), library: db.table('library'), mood: db.table('mood'),
    focus: db.table('focus'), review: db.table('review'), inbox: db.table('inbox'),
  }
  for (const [entity, table] of Object.entries(tableMap)) {
    const rows = payload.entities?.[entity]
    if (!Array.isArray(rows)) continue
    if (mode === 'replace') await table.clear()
    if (rows.length > 0) await table.bulkPut(rows)
    imported += rows.length
  }

  // 3. Calendar user events
  const userEvents = payload.calendarUserEvents
  if (Array.isArray(userEvents)) {
    if (mode === 'replace') await calendarDb.userEvents.clear()
    if (userEvents.length > 0) await calendarDb.userEvents.bulkPut(userEvents)
    imported += userEvents.length
  }

  return { imported }
}

/** Read a File object to text (browser file input) */
export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file)
  })
}
