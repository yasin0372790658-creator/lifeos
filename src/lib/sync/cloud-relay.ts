// ═══════════════════════════════════════════════════════════════════════════════
// Cloud Relay Provider — Cloud as a PERSISTENT MAILBOX for sync operations.
// (Master spec §38: "Cloud as Delayed Transport")
//
// Channel A (Syncthing)  = direct device-to-device.
// Channel B (this file)  = for devices never online at the same time:
//   Device A: local write → operation log → encrypt → upload to USER'S cloud
//   Device B: later online → download → verify hash → decrypt → apply (idempotent)
//
// The cloud NEVER sees plaintext: every batch is encrypted client-side with
// AES-GCM; the key is derived (PBKDF2) from the user's sync passphrase.
// Cross-channel dedup is automatic: the engine's AppliedOperationIds table
// skips operations already applied via Syncthing (master spec §36-37).
// ═══════════════════════════════════════════════════════════════════════════════

import type { SyncProvider, SyncStatus } from './engine'
import type { Operation, Tombstone } from './operations'
import type { CloudStorageProvider } from '../cloud/providers'

const RELAY_FOLDER = 'Personal Life OS/sync/operations'
const PROCESSED_KEY = 'lifeos.cloud.relay.processed'
const UPLOADED_KEY = 'lifeos.cloud.relay.uploadedVersion'
const MAX_PROCESSED = 1000

// ─── Crypto (same scheme as backup-manager) ───────────────────────────────────

async function deriveKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder()
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  const saltBuf = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBuf, iterations: 310_000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

function toB64(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
}
function fromB64(b64: string): Uint8Array {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0))
}
function toBuf(u8: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(u8.byteLength)
  new Uint8Array(buf).set(u8)
  return buf
}
async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}

// ─── Envelope ─────────────────────────────────────────────────────────────────

interface RelayEnvelope {
  v: 1
  deviceId: string
  createdAt: number
  sha256: string
  salt: string
  iv: string
  data: string // base64 AES-GCM({ ops, tombstones })
}

interface RelayPayload {
  ops: Operation[]
  tombstones: Tombstone[]
}

// ─── Processed-batch tracking (persisted — survives restart/crash) ────────────

function getProcessed(): string[] {
  try { return JSON.parse(localStorage.getItem(PROCESSED_KEY) || '[]') } catch { return [] }
}
function markProcessed(paths: string[]) {
  const set = new Set(getProcessed())
  for (const p of paths) set.add(p)
  const arr = [...set].slice(-MAX_PROCESSED)
  localStorage.setItem(PROCESSED_KEY, JSON.stringify(arr))
}
function getUploadedVersion(): number {
  return Number(localStorage.getItem(UPLOADED_KEY) || '0')
}
/** آخرین نسخه‌ای که با موفقیت از کانال ابری عبور کرده (برای صف PendingSyncQueue) */
export function getUploadedVersionMarker(): number {
  return getUploadedVersion()
}
function setUploadedVersion(v: number) {
  localStorage.setItem(UPLOADED_KEY, String(v))
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export interface CloudRelayDeps {
  /** Returns a CONNECTED cloud provider, or null if none configured/offline */
  getCloudProvider: () => Promise<CloudStorageProvider | null>
  /** Sync passphrase (user-chosen; NOT the cloud credential) */
  getPassphrase: () => string
  deviceId: string
}

export class CloudRelayProvider implements SyncProvider {
  readonly id = 'cloud-relay'
  readonly name = 'Cloud Relay'
  private deps: CloudRelayDeps
  private status: SyncStatus = 'idle'
  private lastError: string | null = null
  /** Tombstones from the last receiveOps — engine fetches them separately */
  private pendingTombstones: Tombstone[] = []

  constructor(deps: CloudRelayDeps) {
    this.deps = deps
  }

  getStatus(): SyncStatus {
    if (this.lastError) return 'error'
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline'
    return this.status
  }

  getLastError(): string | null { return this.lastError }

  async connect(): Promise<void> {
    this.lastError = null
    const provider = await this.deps.getCloudProvider()
    if (!provider) throw new Error('هیچ فضای ابری متصل‌شده‌ای وجود ندارد')
    this.status = 'connecting'
  }

  async disconnect(): Promise<void> {
    this.status = 'idle'
  }

  // ── Send: local ops → encrypt → upload ──────────────────────────────────────

  async sendOps(ops: Operation[]): Promise<void> {
    const provider = await this.deps.getCloudProvider()
    if (!provider) throw new Error('فضای ابری در دسترس نیست')
    const passphrase = this.deps.getPassphrase()
    if (!passphrase) throw new Error('رمز همگام‌سازی تنظیم نشده است')

    // Only upload ops not yet uploaded through this channel (pending queue §12)
    const marker = getUploadedVersion()
    const pending = ops.filter(op => op.version > marker)
    if (pending.length === 0) return

    const tombstones: Tombstone[] = pending
      .filter(op => op.operation === 'delete')
      .map(op => ({
        entityId: op.entityId,
        entity: op.entity,
        deletedAt: op.timestamp,
        deletedBy: op.deviceId,
      }))

    // Encrypt BEFORE anything leaves the device (§23/56)
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await deriveKey(passphrase, salt)
    const payload: RelayPayload = { ops: pending, tombstones }
    const plaintext = new TextEncoder().encode(JSON.stringify(payload))
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)

    const envelope: RelayEnvelope = {
      v: 1,
      deviceId: this.deps.deviceId,
      createdAt: Date.now(),
      sha256: await sha256Hex(encrypted),
      salt: toB64(salt.buffer as ArrayBuffer),
      iv: toB64(iv.buffer as ArrayBuffer),
      data: toB64(encrypted),
    }

    const bytes = new TextEncoder().encode(JSON.stringify(envelope))
    const fileName = `batch-${Date.now()}-${pending[0].version}-${pending[pending.length - 1].version}.enc`
    const path = `${RELAY_FOLDER}/${this.deps.deviceId}/${fileName}`

    try {
      await provider.uploadFile(`${RELAY_FOLDER}/${this.deps.deviceId}/`, fileName, bytes.buffer as ArrayBuffer)
      // Marker only advances after a SUCCESSFUL upload — network loss keeps ops pending (§53)
      setUploadedVersion(pending[pending.length - 1].version)
      this.status = 'synced'
    } catch (err) {
      this.lastError = (err as Error).message
      this.status = 'error'
      throw err
    }
  }

  // ── Receive: download → verify → decrypt → hand to engine ──────────────────

  async receiveOps(_sinceVersion: number): Promise<Operation[]> {
    const provider = await this.deps.getCloudProvider()
    if (!provider) throw new Error('فضای ابری در دسترس نیست')
    const passphrase = this.deps.getPassphrase()
    if (!passphrase) return []

    const processed = new Set(getProcessed())
    const ops: Operation[] = []
    const newProcessed: string[] = []
    this.pendingTombstones = []

    try {
      // Each device uploads to its own subfolder — list all of them
      const deviceFolders = await provider.listFolders(`${RELAY_FOLDER}/`)
      const folders = deviceFolders.length > 0
        ? deviceFolders
        // Some providers can't list folders — fall back to flat listing
        : [{ id: RELAY_FOLDER, name: '', path: `${RELAY_FOLDER}/`, parentId: null }]

      for (const folder of folders) {
        if (folder.name === this.deps.deviceId) continue // skip our own batches
        let files
        try {
          files = await provider.listFiles(folder.path)
        } catch { continue }
        for (const file of files) {
          if (!file.name.endsWith('.enc') || processed.has(file.path) || processed.has(file.id)) continue
          try {
            const data = await provider.downloadFile(file.id)
            // 1. Verify integrity BEFORE decrypt (§51)
            const hash = await sha256Hex(data)
            const envelope = JSON.parse(new TextDecoder().decode(data)) as RelayEnvelope
            if (envelope.sha256 && envelope.sha256 !== hash) {
              console.warn(`[CloudRelay] Integrity check failed for ${file.name} — skipped`)
              continue
            }
            // 2. Decrypt
            const key = await deriveKey(passphrase, fromB64(envelope.salt))
            const decrypted = await crypto.subtle.decrypt(
              { name: 'AES-GCM', iv: toBuf(fromB64(envelope.iv)) },
              key, toBuf(fromB64(envelope.data)),
            )
            const payload = JSON.parse(new TextDecoder().decode(decrypted)) as RelayPayload
            ops.push(...payload.ops)
            this.pendingTombstones.push(...(payload.tombstones ?? []))
            newProcessed.push(file.path, file.id)
          } catch (err) {
            // Wrong passphrase / corrupted batch — do NOT mark processed so we can retry later
            console.warn(`[CloudRelay] Failed to process ${file.name}:`, (err as Error).message)
            if ((err as Error).name === 'OperationError') {
              this.lastError = 'رمز همگام‌سازی با محتوای ابری مطابقت ندارد'
            }
          }
        }
      }
    } catch (err) {
      this.lastError = (err as Error).message
      this.status = 'error'
      throw err
    }

    markProcessed(newProcessed)
    this.status = ops.length > 0 ? 'synced' : this.status
    return ops
  }

  async receiveTombstones(): Promise<Tombstone[]> {
    const t = this.pendingTombstones
    this.pendingTombstones = []
    return t
  }

  async sendTombstones(_tombstones: Tombstone[]): Promise<void> {
    // Tombstones ride inside the encrypted operation batches (delete ops) —
    // nothing separate to send. Explicit deletes are never inferred (§30).
  }
}

// ─── Queue status (PendingSyncQueue — master spec §12) ────────────────────────

export interface RelayQueueStatus {
  /** عملیات‌های محلی که هنوز از کانال ابری عبور نکرده‌اند */
  pending: number
  uploadedVersion: number
  lastError: string | null
}

export async function getRelayQueueStatus(getLocalOpCount: (sinceVersion: number) => Promise<number>): Promise<RelayQueueStatus> {
  const uploadedVersion = getUploadedVersion()
  const pending = await getLocalOpCount(uploadedVersion)
  return { pending, uploadedVersion, lastError: null }
}
