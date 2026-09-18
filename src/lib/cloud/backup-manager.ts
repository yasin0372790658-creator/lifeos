// ═══════════════════════════════════════════════════════════════════════════════
// Backup Manager — Serialize → Compress → Encrypt → Upload
// Restore Manager → Download → Decrypt → Validate → Restore
// ═══════════════════════════════════════════════════════════════════════════════

import { exportAllEntities } from '../sync/db'
import { getAllOperations, getLatestVersion } from '../sync/operations'
import type { CloudStorageProvider } from './providers'
import { loadCredential, updateCredentialSyncTime } from './credentials'
import { withRetry, translateCloudError } from './retry'

const BACKUP_FOLDER = 'Personal Life OS'
const SNAPSHOT_FOLDER = `${BACKUP_FOLDER}/snapshots`
const MANIFEST_FOLDER = `${BACKUP_FOLDER}/manifests`

// ─── Backup Manifest ──────────────────────────────────────────────────────────

export interface BackupManifest {
  backupId: string
  createdAt: number
  appVersion: string
  schemaVersion: number
  deviceId: string
  dataVersion: number
  files: { name: string; sha256: string; size: number }[]
  totalSize: number
}

// ─── Crypto Helpers ───────────────────────────────────────────────────────────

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
  const bin = atob(b64)
  return Uint8Array.from(bin, c => c.charCodeAt(0))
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

// ─── Backup Progress ──────────────────────────────────────────────────────────

export interface BackupProgress {
  phase: 'collect' | 'serialize' | 'encrypt' | 'upload' | 'done' | 'error'
  message: string
  percent: number
}

// ─── Backup Manager ───────────────────────────────────────────────────────────

export class BackupManager {
  private provider: CloudStorageProvider
  private deviceId: string
  private deviceName: string

  constructor(provider: CloudStorageProvider, deviceId: string, deviceName: string) {
    this.provider = provider
    this.deviceId = deviceId
    this.deviceName = deviceName
  }

  /**
   * Create a full encrypted backup and upload to cloud.
   */
  async backup(
    password: string,
    onProgress?: (p: BackupProgress) => void,
  ): Promise<BackupManifest> {
    const backupId = `backup-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

    // 1. Collect
    onProgress?.({ phase: 'collect', message: 'جمع‌آوری داده‌ها…', percent: 10 })
    const entities = await exportAllEntities()
    const operations = await getAllOperations()
    const version = await getLatestVersion()

    // 2. Serialize
    onProgress?.({ phase: 'serialize', message: 'آماده‌سازی فایل‌ها…', percent: 30 })
    const payload = {
      backupId,
      deviceId: this.deviceId,
      deviceName: this.deviceName,
      createdAt: Date.now(),
      appVersion: '1.0.0',
      schemaVersion: 1,
      entities,
      operations,
      dataVersion: version,
    }
    const json = JSON.stringify(payload)
    const jsonBytes = new TextEncoder().encode(json)

    // 3. Encrypt
    onProgress?.({ phase: 'encrypt', message: 'رمزنگاری…', percent: 50 })
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const key = await deriveKey(password, salt)
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, jsonBytes)

    // Build envelope
    const envelope = JSON.stringify({
      salt: toB64(salt.buffer as ArrayBuffer),
      iv: toB64(iv.buffer as ArrayBuffer),
      data: toB64(encrypted),
      version: 1,
    })
    const envelopeBytes = new TextEncoder().encode(envelope)
    const sha256 = await sha256Hex(envelopeBytes.buffer as ArrayBuffer)

    // 4. Upload (با retry خودکار برای خطاهای موقتی — spec §49)
    onProgress?.({ phase: 'upload', message: 'آپلود به ابر…', percent: 70 })

    // Ensure backup folder exists
    await this.provider.createBackupFolder()

    // Upload encrypted backup
    const fileName = `${backupId}.enc`
    await withRetry(() => this.provider.uploadFile(`${SNAPSHOT_FOLDER}/`, fileName, envelopeBytes.buffer as ArrayBuffer, 'application/octet-stream'))

    // 5. Create and upload manifest
    const manifest: BackupManifest = {
      backupId,
      createdAt: Date.now(),
      appVersion: '1.0.0',
      schemaVersion: 1,
      deviceId: this.deviceId,
      dataVersion: version,
      files: [{ name: fileName, sha256, size: envelopeBytes.byteLength }],
      totalSize: envelopeBytes.byteLength,
    }

    const manifestJson = JSON.stringify(manifest, null, 2)
    const manifestBytes = new TextEncoder().encode(manifestJson)
    await withRetry(() => this.provider.uploadFile(`${MANIFEST_FOLDER}/`, `${backupId}.json`, manifestBytes.buffer as ArrayBuffer, 'application/json'))

    // ذخیره‌ی وضعیت آخرین پشتیبان برای نمایش در UI (spec §69)
    try {
      localStorage.setItem('lifeos.cloud.lastBackup', JSON.stringify({
        at: Date.now(),
        backupId,
        size: envelopeBytes.byteLength,
        providerId: this.provider.metadata.id,
      }))
    } catch { /* ignore */ }

    onProgress?.({ phase: 'done', message: 'پشتیبان با موفقیت آپلود شد ✓', percent: 100 })
    return manifest
  }

  /**
   * حذف پشتیبان‌های قدیمی طبق سیاست نگهداری کاربر (spec §37).
   * فقط پس از پشتیبان موفق صدا زده می‌شود و پیش‌فرض امن است («همه نگه‌داشته شوند»).
   */
  async applyRetention(keep: number | 'all'): Promise<number> {
    if (keep === 'all') return 0
    const manifests = await this.listBackups()
    const toDelete = manifests.slice(keep) // مرتب‌شده از جدید به قدیم
    let removed = 0
    for (const m of toDelete) {
      try {
        await this.provider.deleteFile(`${MANIFEST_FOLDER}/${m.backupId}.json`)
        for (const f of m.files) {
          await this.provider.deleteFile(`${SNAPSHOT_FOLDER}/${f.name}`)
        }
        removed++
      } catch { /* ادامه با بقیه */ }
    }
    return removed
  }

  /**
   * List available backups from cloud.
   */
  async listBackups(): Promise<BackupManifest[]> {
    try {
      const files = await this.provider.listFiles(`${MANIFEST_FOLDER}/`)
      const manifests: BackupManifest[] = []

      for (const file of files) {
        try {
          const data = await this.provider.downloadFile(file.id)
          const text = new TextDecoder().decode(data)
          manifests.push(JSON.parse(text))
        } catch { /* skip corrupted */ }
      }

      return manifests.sort((a, b) => b.createdAt - a.createdAt)
    } catch {
      return []
    }
  }

  /**
   * Restore from a backup.
   */
  async restore(
    backupId: string,
    password: string,
    onProgress?: (p: BackupProgress) => void,
  ): Promise<{ success: boolean; entityCount: number }> {
    try {
      // 1. Download manifest
      onProgress?.({ phase: 'collect', message: 'دانلود پشتیبان…', percent: 10 })
      const manifestFile = await this.provider.listFiles(`${MANIFEST_FOLDER}/`)
        .then(files => files.find(f => f.name === `${backupId}.json`))
      if (!manifestFile) throw new Error('Manifest not found')

      const manifestData = await this.provider.downloadFile(manifestFile.id)
      const manifest = JSON.parse(new TextDecoder().decode(manifestData)) as BackupManifest

      // 2. Download encrypted backup
      onProgress?.({ phase: 'serialize', message: 'دانلود فایل رمزنگاری‌شده…', percent: 30 })
      const encFileName = manifest.files[0]?.name
      if (!encFileName) throw new Error('No backup file in manifest')

      const encFile = await this.provider.listFiles(`${SNAPSHOT_FOLDER}/`)
        .then(files => files.find(f => f.name === encFileName))
      if (!encFile) throw new Error('Encrypted backup not found')

      const encData = await this.provider.downloadFile(encFile.id)

      // 3. Verify integrity
      onProgress?.({ phase: 'serialize', message: 'بررسی سلامت فایل…', percent: 40 })
      const hash = await sha256Hex(encData)
      if (manifest.files[0]?.sha256 && hash !== manifest.files[0].sha256) {
        throw new Error('Integrity check failed — backup may be corrupted')
      }

      // 4. Decrypt
      onProgress?.({ phase: 'encrypt', message: 'رمزنگاری معکوس…', percent: 50 })
      const envelope = JSON.parse(new TextDecoder().decode(encData))
      const salt = fromB64(envelope.salt)
      const iv = fromB64(envelope.iv)
      const key = await deriveKey(password, salt)
      const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toBuf(iv) }, key, toBuf(fromB64(envelope.data)),
      )

      // 5. بکاپ اضطراری محلی قبل از اعمال (spec §45)
      // اگر Restore شکست بخورد، داده‌ی فعلی قابل بازیابی است
      onProgress?.({ phase: 'upload', message: 'تهیه‌ی بکاپ اضطراری محلی…', percent: 60 })
      await createEmergencyLocalBackup()

      // 6. Parse and restore
      onProgress?.({ phase: 'upload', message: 'اعمال داده‌ها…', percent: 70 })
      const payload = JSON.parse(new TextDecoder().decode(decrypted))

      // Import entities into IndexedDB
      const { db } = await import('../sync/db')
      const entityMap: Record<string, any> = {
        task: db.table('tasks'), habit: db.table('habits'), goal: db.table('goals'),
        journal: db.table('journal'), library: db.table('library'), mood: db.table('mood'),
        focus: db.table('focus'), review: db.table('review'), inbox: db.table('inbox'),
        recurring: db.table('recurring'), profile: db.table('profile'),
      }

      // Record operations for restored rows so the restore propagates to other
      // devices through the sync engine (ops are only recorded for actual changes)
      const { recordCreate, recordUpdate, setDeviceId } = await import('../sync/operations')
      const { getSyncState } = await import('../sync/state')
      setDeviceId(getSyncState().deviceId)

      let count = 0
      for (const [entityName, table] of Object.entries(entityMap)) {
        const items = payload.entities?.[entityName] || []
        for (const item of items) {
          const { entity, ...data } = item
          const prev = await table.get(String(data.id)).catch(() => null)
          await table.put(data)
          if (!data.deletedAt) {
            const changed = !prev || JSON.stringify(prev) !== JSON.stringify(data)
            if (changed) {
              try {
                if (prev) await recordUpdate(entityName as any, String(data.id), data, { ...data })
                else await recordCreate(entityName as any, String(data.id), data)
              } catch { /* sync may not be initialized */ }
            }
          }
          count++
        }
      }

      // Restore mirrored collections into the localStorage-backed UI store
      // (tasks/inbox UI reads localStorage; without this a restore would be
      // invisible until the mirror overwrote the restored rows)
      try {
        const storeShape = (rows: any[]) => rows.filter(r => !r.deletedAt).map(r => {
          const { entity, createdAt, updatedAt, deletedAt, ...rest } = r
          if (typeof rest.id === 'string' && /^\d+$/.test(rest.id)) rest.id = Number(rest.id)
          return rest
        })
        const curTasks = JSON.parse(localStorage.getItem('lifeos.tasks') || '[]')
        if (curTasks.length === 0) {
          const restored = storeShape(payload.entities?.task || [])
          if (restored.length > 0) localStorage.setItem('lifeos.tasks', JSON.stringify(restored))
        }
        const curInbox = JSON.parse(localStorage.getItem('lifeos.inbox') || '[]')
        if (curInbox.length === 0) {
          const restored = storeShape(payload.entities?.inbox || [])
          if (restored.length > 0) localStorage.setItem('lifeos.inbox', JSON.stringify(restored))
        }
      } catch { /* ignore */ }

      // Notify the UI store to pull restored rows into localStorage-owned
      // collections too (tasks/inbox with existing content are skipped above)
      try { window.dispatchEvent(new Event('lifeos:restored')) } catch { /* ignore */ }

      onProgress?.({ phase: 'done', message: `بازیابی ${count} آیتم با موفقیت انجام شد ✓`, percent: 100 })
      return { success: true, entityCount: count }
    } catch (e) {
      onProgress?.({ phase: 'error', message: translateCloudError(e), percent: 0 })
      return { success: false, entityCount: 0 }
    }
  }
}

// ─── بکاپ اضطراری محلی (spec §45) ────────────────────────────────────────────

/**
 * داده‌ی فعلی را قبل از Restore به‌صورت فایل JSON دانلود می‌کند تا در صورت
 * شکست Restore، داده‌ی قبلی قابل بازیابی باشد. هیچ داده‌ای به سرور نمی‌رود.
 */
export async function createEmergencyLocalBackup(): Promise<void> {
  const entities = await exportAllEntities()
  const blob = new Blob(
    [JSON.stringify({ createdAt: Date.now(), kind: 'lifeos-emergency', entities }, null, 2)],
    { type: 'application/json' },
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `lifeos-emergency-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
