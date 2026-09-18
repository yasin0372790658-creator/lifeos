// ═══════════════════════════════════════════════════════════════════════════════
// Sync State Manager — Global state for the sync system.
// Coordinates providers, device identity, and auto-sync.
// ═══════════════════════════════════════════════════════════════════════════════

import { syncNow, type SyncProvider, type SyncResult, type SyncStatus } from './engine'
import { setDeviceId, setVersionCounter, getLatestVersion, opDb } from './operations'
import { CloudRelayProvider, getUploadedVersionMarker } from './cloud-relay'
import { SyncthingProvider } from './providers/syncthing'
import { createConnectedPrimaryProvider } from '../cloud/factory'
import { secureEncrypt, secureDecrypt } from '../electron-bridge'
import { getOrCreateDeviceId, detectDevicePlatform, adoptExistingDeviceId } from './device-identity'

const STATE_KEY = 'lifeos.sync.state'
const PASSPHRASE_KEY = 'lifeos.sync.passphrase.enc'

export interface DeviceInfo {
  id: string
  name: string
  lastSeen: number
  online: boolean
}

export interface SyncPreferences {
  autoSync: boolean
  syncIntervalMs: number        // default 60_000 (1 minute)
  wifiOnly: boolean
  syncWhileCharging: boolean
  cloudBackupEnabled: boolean
  cloudBackupIntervalMs: number // default 3_600_000 (1 hour)
  cloudSyncEnabled: boolean     // رله‌ی ابری: ابر به‌عنوان پست‌باکس عملیات‌ها (master spec §38)
  syncthingEnabled: boolean     // کانال مستقیم دستگاه‌به‌دستگاه
}

export interface GlobalSyncState {
  deviceId: string
  deviceName: string
  preferences: SyncPreferences
  devices: DeviceInfo[]
  lastSyncAt: number | null
  lastBackupAt: number | null
  syncStatus: SyncStatus
  lastResult: SyncResult | null
  conflicts: Array<{
    entity: string
    entityId: string
    resolution: 'local' | 'remote' | 'merged' | 'pending'
    timestamp: number
  }>
  history: Array<{
    time: number
    action: string
    sent: number
    received: number
    conflicts: number
    ok: boolean
  }>
  pendingOps: number      // تعداد عملیات‌های در انتظار همگام‌سازی (PendingSyncQueue)
  relayError: string | null
}

function genId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

const defaultState: GlobalSyncState = {
  deviceId: genId(),
  deviceName: 'این دستگاه',
  preferences: {
    autoSync: true,
    syncIntervalMs: 60_000,
    wifiOnly: false,
    syncWhileCharging: false,
    cloudBackupEnabled: false,
    cloudBackupIntervalMs: 3_600_000,
    cloudSyncEnabled: false,
    syncthingEnabled: false, // فقط با رضایت صریح کاربر فعال می‌شود (§31)
  },
  devices: [],
  lastSyncAt: null,
  lastBackupAt: null,
  syncStatus: 'idle',
  lastResult: null,
  conflicts: [],
  history: [],
  pendingOps: 0,
  relayError: null,
}

// ─── State persistence ────────────────────────────────────────────────────────

export function loadSyncState(): GlobalSyncState {
  try {
    const raw = localStorage.getItem(STATE_KEY)
    if (raw) return { ...defaultState, ...JSON.parse(raw) }
  } catch { /* ignore */ }
  return { ...defaultState }
}

export function saveSyncState(state: GlobalSyncState): void {
  localStorage.setItem(STATE_KEY, JSON.stringify(state))
}

// ─── Sync Manager ─────────────────────────────────────────────────────────────

let _state: GlobalSyncState = loadSyncState()
let _providers: SyncProvider[] = []
let _intervalId: number | null = null
let _listeners: Array<(state: GlobalSyncState) => void> = []

export function getSyncState(): GlobalSyncState { return _state }

export function subscribeSyncState(listener: (state: GlobalSyncState) => void): () => void {
  _listeners.push(listener)
  return () => { _listeners = _listeners.filter(l => l !== listener) }
}

function notify() {
  saveSyncState(_state)
  _listeners.forEach(l => l(_state))
}

/** Initialize the sync system */
export async function initSync(): Promise<void> {
  // ── Stable device identity (§7) ──
  // Keep any previously persisted deviceId (existing op log references it);
  // otherwise adopt a fresh platform-prefixed identity that also survives
  // localStorage clears (persisted in the ops DB meta table).
  const identityId = await getOrCreateDeviceId()
  if (_state.deviceId && _state.deviceId !== identityId) {
    // Existing install — keep the old ID as canonical and persist it durably
    setDeviceId(_state.deviceId)
    await import('./device-identity').then(m => m.adoptExistingDeviceId(_state.deviceId))
  } else {
    _state.deviceId = identityId
    setDeviceId(identityId)
  }
  if (!_state.deviceName || _state.deviceName === 'این دستگاه') {
    _state.deviceName = detectDevicePlatform().label
    saveSyncState(_state)
  }
  // Self-registration in the devices list (§66)
  registerSelfDevice()

  // Initialize version counter
  const version = await getLatestVersion()
  setVersionCounter(version)

  // Cloud relay channel (اختیاری — فقط اگر کاربر فعالش کرده باشد)
  await initCloudRelay()

  // Syncthing channel (Channel A — فقط در دسکتاپ و فقط اگر کاربر فعالش کرده)
  initSyncthingTransport()

  // Update pending-queue count (آفلاین هم کار می‌کند — فقط شمارش محلی است)
  updatePendingCount().catch(console.error)

  // Start auto-sync if enabled
  if (_state.preferences.autoSync) {
    startAutoSync()
  }

  // Auto-sync triggers (§30): network restored + app resume — بدون polling تهاجمی
  initSyncTriggers()
}

// ─── Device list (§66 — trusted devices) ─────────────────────────────────────

function registerSelfDevice(): void {
  const platform = detectDevicePlatform()
  const now = Date.now()
  const self = { id: _state.deviceId, name: _state.deviceName, platform: platform.key, lastSeen: now, online: true }
  const others = _state.devices.filter(d => d.id !== _state.deviceId)
  _state.devices = [self, ...others].slice(0, 20)
  notify()
}

// ─── Cloud Relay (Channel B — master spec §5-10, 38) ─────────────────────────

let _relayProvider: CloudRelayProvider | null = null

/** رمز همگام‌سازی — جدا از Credential ابری، با secure storage رمزنگاری می‌شود */
export async function setSyncPassphrase(passphrase: string): Promise<void> {
  if (passphrase) {
    localStorage.setItem(PASSPHRASE_KEY, await secureEncrypt(passphrase))
  } else {
    localStorage.removeItem(PASSPHRASE_KEY)
  }
  await initCloudRelay()
}

export async function getSyncPassphrase(): Promise<string> {
  try {
    const enc = localStorage.getItem(PASSPHRASE_KEY)
    if (!enc) return ''
    return await secureDecrypt(enc)
  } catch { return '' }
}

/**
 * کانال رله‌ی ابری را در صورت فعال‌بودن ثبت می‌کند.
 * اگر ابری در دسترس نباشد، هیچ اتفاقی نمی‌افتد — اپ کاملاً عادی کار می‌کند.
 */
export async function initCloudRelay(): Promise<void> {
  // حذف رله‌ی قبلی (در صورت تغییر تنظیمات)
  if (_relayProvider) {
    _providers = _providers.filter(p => p.id !== 'cloud-relay')
    _relayProvider = null
  }

  if (!_state.preferences.cloudSyncEnabled) {
    _state.relayError = null
    notify()
    return
  }

  const passphrase = await getSyncPassphrase()
  if (!passphrase) return // رمز هنوز تنظیم نشده — بی‌صدا منتظر می‌مانیم

  const relay = new CloudRelayProvider({
    getCloudProvider: () => createConnectedPrimaryProvider(),
    getPassphrase: () => passphrase,
    deviceId: _state.deviceId,
  })
  _relayProvider = relay
  _providers.push(relay)
}

/** شمارش عملیات‌های در انتظار (صف پایدار — master spec §12) */

// ─── Syncthing Transport (Channel A — §10/§11) ───────────────────────────────

let _syncthingProvider: SyncthingProvider | null = null

/** پوشه‌ای که Syncthing باید بین دستگاه‌ها share کند (فقط دسکتاپ) */
export async function getSyncthingFolder(): Promise<string | null> {
  if (typeof window === 'undefined' || !window.electronAPI) return null
  try {
    const dataPath = await window.electronAPI.getDataPath()
    return dataPath.replace(/[\\/]+$/, '') + '/syncthing'
  } catch { return null }
}

/**
 * کانال مستقیم دستگاه‌به‌دستگاه را در صورت فعال‌بودن ثبت می‌کند.
 * اگر کاربر آن را فعال نکرده باشد، هیچ‌چیز ثبت نمی‌شود و sync ابری مستقل کار می‌کند.
 */
export function initSyncthingTransport(): void {
  if (_syncthingProvider) {
    _providers = _providers.filter(p => p.id !== 'syncthing')
    _syncthingProvider = null
  }
  if (!_state.preferences.syncthingEnabled) return
  if (typeof window === 'undefined' || !window.electronAPI) return // فقط دسکتاپ

  const deviceId = _state.deviceId
  ;(async () => {
    const dataPath = await window.electronAPI!.getDataPath()
    const folderPath = dataPath.replace(/[\\/]+$/, '') + '/syncthing'
    _syncthingProvider = new SyncthingProvider({ folderPath, deviceId })
    _providers.push(_syncthingProvider)
  })().catch(console.error)
}

/** شمارش عملیات‌های در انتظار (صف پایدار — master spec §12) */
export async function updatePendingCount(): Promise<void> {
  try {
    const marker = getUploadedVersionMarker()
    const count = await opDb.operations
      .where('deviceId').equals(_state.deviceId)
      .and(op => op.version > marker)
      .count()
    _state.pendingOps = count
    notify()
  } catch { /* ignore */ }
}

/** پیام سلامت قابل‌فهم برای UI (master spec §58) — بدون خطای فنی */
export function getSyncHealthMessage(): string {
  if (_state.syncStatus === 'syncing') return 'در حال همگام‌سازی…'
  if (_state.relayError) return 'اتصال ابری مشکل دارد — تغییرات محلی شما امن و در صف است'
  if (_state.pendingOps > 0) return `${_state.pendingOps} تغییر در انتظار همگام‌سازی`
  if (_state.conflicts.some(c => c.resolution === 'pending')) return 'یک تداخل نیاز به تصمیم شما دارد'
  if (_state.lastSyncAt) return 'همه‌چیز همگام است ✓'
  return 'همگام‌سازی هنوز اجرا نشده'
}

/** Register a sync provider */
export function registerProvider(provider: SyncProvider): void {
  _providers.push(provider)
}

/** Run sync now.
 *  force=true bypasses the failure backoff (explicit user action).
 *  Auto-sync cycles respect exponential backoff and offline state. */
export async function runSync(force: boolean = false): Promise<SyncResult> {
  if (!force) {
    // Offline (§72) — skip silently; queued changes are durable
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      _state.syncStatus = 'offline'
      notify()
      return { sent: 0, received: 0, conflicts: [], errors: ['offline'] }
    }
    // Exponential backoff after provider failures (§33)
    if (Date.now() < _nextAttemptAt) {
      return { sent: 0, received: 0, conflicts: [], errors: ['backoff'] }
    }
  }

  _state.syncStatus = 'syncing'
  notify()

  const result = await syncNow({
    deviceId: _state.deviceId,
    deviceName: _state.deviceName,
    providers: _providers,
    onStatusChange: (status) => {
      _state.syncStatus = status
      notify()
    },
    onConflict: (conflict) => {
      _state.conflicts.push({
        entity: conflict.entity,
        entityId: conflict.entityId,
        resolution: conflict.resolution,
        timestamp: Date.now(),
      })
      notify()
    },
  })

  _state.lastSyncAt = Date.now()
  _state.lastResult = result
  if (_relayProvider) _state.relayError = _relayProvider.getLastError()

  // Backoff bookkeeping (§33 — 5s, 15s, 30s, 1m, 2m, 5m, 10m)
  if (result.errors.length > 0) {
    _consecutiveFailures = Math.min(_consecutiveFailures + 1, BACKOFF_STEPS_MS.length)
    _nextAttemptAt = Date.now() + BACKOFF_STEPS_MS[_consecutiveFailures - 1]
  } else {
    _consecutiveFailures = 0
    _nextAttemptAt = 0
  }

  updatePendingCount().catch(console.error)
  _state.history.unshift({
    time: Date.now(),
    action: 'sync',
    sent: result.sent,
    received: result.received,
    conflicts: result.conflicts.length,
    ok: result.errors.length === 0,
  })
  _state.history = _state.history.slice(0, 50)  // keep last 50

  notify()
  return result
}

/** Start automatic sync at configured interval */
export function startAutoSync(): void {
  if (_intervalId !== null) return
  _intervalId = window.setInterval(() => {
    if (_state.preferences.autoSync && _state.syncStatus !== 'syncing') {
      runSync().catch(console.error)
    }
  }, _state.preferences.syncIntervalMs)
}

/** Stop automatic sync */
export function stopAutoSync(): void {
  if (_intervalId !== null) {
    clearInterval(_intervalId)
    _intervalId = null
  }
}

// ─── Failure backoff (§33) ────────────────────────────────────────────────────

const BACKOFF_STEPS_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000]
let _consecutiveFailures = 0
let _nextAttemptAt = 0

export function getBackoffState(): { failures: number; nextAttemptAt: number } {
  return { failures: _consecutiveFailures, nextAttemptAt: _nextAttemptAt }
}

// ─── Sync triggers (§30) — startup done in initSync; here: network + resume ──

let _triggersInstalled = false

function initSyncTriggers(): void {
  if (_triggersInstalled || typeof window === 'undefined') return
  _triggersInstalled = true

  // شبکه برگشت (§30/§96) — تغییرات صف‌شده به‌صورت خودکار همگام می‌شوند
  window.addEventListener('online', () => {
    if (_state.preferences.autoSync) runSync().catch(console.error)
  })

  // بازگشت به اپ/تب (resume) — حداکثر هر ۶۰ ثانیه یک‌بار
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (!_state.preferences.autoSync) return
    const last = _state.lastSyncAt ?? 0
    if (Date.now() - last > 60_000) {
      runSync().catch(console.error)
    }
  })
}

/** Update sync preferences */
export function updateSyncPreferences(patch: Partial<SyncPreferences>): void {
  _state.preferences = { ..._state.preferences, ...patch }
  notify()

  if (patch.cloudSyncEnabled !== undefined) {
    initCloudRelay().catch(console.error)
  }
  if (patch.syncthingEnabled !== undefined) {
    initSyncthingTransport()
  }
  if (_state.preferences.autoSync) {
    startAutoSync()
  } else {
    stopAutoSync()
  }
}

/** Update device name */
export function setDeviceName(name: string): void {
  _state.deviceName = name
  notify()
}

/** Resolve a conflict */
export function resolveConflict(entityId: string, resolution: 'local' | 'remote' | 'merged'): void {
  _state.conflicts = _state.conflicts.map(c =>
    c.entityId === entityId ? { ...c, resolution } : c,
  )
  notify()
}
