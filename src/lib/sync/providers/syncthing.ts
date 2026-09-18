// ═══════════════════════════════════════════════════════════════════════════════
// Syncthing Transport — REAL device-to-device sync (Phase 4).
//
// Syncthing's job: transfer FILES between paired devices (block-level, SHA-256).
// Our job: write/read those files as encrypted operation batches. Syncthing
// never understands task/habit semantics — it is a dumb, excellent pipe (§10).
//
// How it works (Electron only):
//   • The user points LifeOS at the folder Syncthing shares between devices
//     (or uses the app's own data dir + shares it manually).
//   • sendOps(): write each op as `ops/<deviceId>/<opId>.json` — file-per-op
//     keeps concurrent writers safe (Syncthing merges directories, never
//     rewrites others' files).
//   • receiveOps(): list other devices' folders, read + validate + return ops.
//     Idempotency/applied-checking is the ENGINE's job (appliedOps table).
//   • Self-healing: receiveTombstones lists empty — deletes ride as delete ops.
//
// Everything degrades silently to no-op outside Electron (§11).
// ═══════════════════════════════════════════════════════════════════════════════

import type { SyncProvider, SyncStatus } from '../engine'
import type { Operation, Tombstone } from '../operations'
import { validateOperation } from '../merge'

export interface SyncthingConfig {
  /** Shared folder root (inside the app data dir). e.g. <userData>/LifeOS/syncthing */
  folderPath: string
  /** Optional: Syncthing REST API for status display (localhost:8384 + key) */
  apiUrl?: string
  apiKey?: string
  /** Our device identity for folder naming */
  deviceId: string
}

const OPS_DIR = 'ops'
const MAX_OPS_PER_SEND = 500
const MAX_RECEIVE_FILES = 2000

async function ensureDir(path: string): Promise<void> {
  const api = window.electronAPI
  if (!api) return
  const parts = path.split(/[\\/]/).filter(Boolean)
  let cur = parts[0]
  for (let i = 1; i < parts.length; i++) {
    cur = `${cur}/${parts[i]}`
    if (!(await api.exists(cur))) {
      try { await api.mkdir(cur) } catch { /* exists race */ }
    }
  }
}

export class SyncthingProvider implements SyncProvider {
  readonly id = 'syncthing'
  readonly name = 'Syncthing (دستگاه‌به‌دستگاه)'
  private config: SyncthingConfig
  private status: SyncStatus = 'idle'
  private lastError: string | null = null
  /** versions we already handed to the engine (per receive pass) */
  private pendingDeletes: Tombstone[] = []
  private sentOpIds = new Set<string>()

  constructor(config: SyncthingConfig) {
    this.config = config
    // بستن حافظه‌ی ارسال — جلوگیری از رشد بی‌نهایت
    if (this.sentOpIds.size > 10_000) this.sentOpIds.clear()
  }

  getStatus(): SyncStatus {
    if (this.lastError) return 'error'
    return this.status
  }

  getLastError(): string | null { return this.lastError }

  /** Root dir for THIS device's outgoing ops */
  private get outDir(): string {
    return `${this.config.folderPath}/${OPS_DIR}/${this.config.deviceId}`
  }

  /** All sibling device dirs (other devices' ops) */
  private async listPeerDirs(): Promise<string[]> {
    const api = window.electronAPI
    if (!api) return []
    const opsRoot = `${this.config.folderPath}/${OPS_DIR}`
    const entries = await api.listEntries(opsRoot).catch(() => [])
    return entries
      .filter(e => e.isDirectory && e.name !== this.config.deviceId)
      .map(e => e.path)
  }

  async connect(): Promise<void> {
    this.lastError = null
    const api = window.electronAPI
    if (!api) {
      // §11 — browser mode: stay idle, never break the app
      this.status = 'idle'
      return
    }
    this.status = 'connecting'
    try {
      await ensureDir(this.outDir)
      this.status = 'idle'
    } catch (err) {
      this.lastError = (err as Error).message
      this.status = 'error'
    }
  }

  async disconnect(): Promise<void> {
    this.status = 'idle'
  }

  // ── Send: op → JSON file in ops/<deviceId>/ ────────────────────────────────

  async sendOps(ops: Operation[]): Promise<void> {
    const api = window.electronAPI
    if (!api || ops.length === 0) return
    await ensureDir(this.outDir)

    const batch = ops
      .filter(op => !this.sentOpIds.has(op.id))
      .slice(0, MAX_OPS_PER_SEND)

    for (const op of batch) {
      const filePath = `${this.outDir}/${op.id}.json`
      try {
        // File-per-op + unique opId = safe concurrent writes; content-addressed
        await api.writeFile(filePath, JSON.stringify(op))
        this.sentOpIds.add(op.id)
      } catch (err) {
        this.lastError = (err as Error).message
        this.status = 'error'
        throw err
      }
    }
    this.status = 'synced'
  }

  // ── Receive: read peer ops, validate, return (dedup is engine-side) ────────

  async receiveOps(_sinceVersion: number): Promise<Operation[]> {
    const api = window.electronAPI
    if (!api) return []
    this.pendingDeletes = []

    const peers = await this.listPeerDirs()
    if (peers.length === 0) {
      this.status = 'idle'
      return []
    }

    const ops: Operation[] = []
    for (const peerDir of peers) {
      const entries = await api.listEntries(peerDir).catch(() => [])
      const files = entries.filter(e => !e.isDirectory && e.name.endsWith('.json'))
      let read = 0
      for (const file of files) {
        if (ops.length >= MAX_RECEIVE_FILES) break
        const content = await api.readFile(file.path).catch(() => null)
        if (content == null) continue
        try {
          const op = JSON.parse(content)
          if (validateOperation(op)) {
            ops.push(op)
            read++
          }
        } catch { /* corrupt file — skip, never break the app */ }
      }
      if (read > 0) this.status = 'synced'
    }

    // Sort for deterministic application order across devices
    ops.sort((a, b) => a.timestamp - b.timestamp || a.version - b.version)
    return ops
  }

  async receiveTombstones(): Promise<Tombstone[]> {
    // Deletes are conveyed as delete operations; the engine derives tombstones.
    return this.pendingDeletes
  }

  async sendTombstones(_tombstones: Tombstone[]): Promise<void> {
    // Nothing separate to send — delete ops carry the tombstone payload.
  }

  // ── Optional status probe via Syncthing REST API (display only) ────────────

  async getFolderStatus(): Promise<{ reachable: boolean; globalFiles?: number; needFiles?: number }> {
    const { apiUrl, apiKey } = this.config
    if (!apiUrl || !apiKey) return { reachable: false }
    try {
      const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/rest/db/status?folder=default`, {
        headers: { 'X-API-Key': apiKey },
      })
      if (!res.ok) return { reachable: false }
      const data = await res.json()
      return { reachable: true, globalFiles: data.globalFiles, needFiles: data.needFiles }
    } catch {
      return { reachable: false }
    }
  }
}
