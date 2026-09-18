// ═══════════════════════════════════════════════════════════════════════════════
// LifeOS Sync Module — Public API
// ═══════════════════════════════════════════════════════════════════════════════

// Database
export { db, generateId, createEntity, updateEntity, softDelete, getAllActive, migrateFromLocalStorage, exportAllEntities, getTableForEntity, repairLibraryFromIdb } from './db'
export type { Task, Habit, Goal, JournalEntry, LibraryItem, MoodEntry, FocusSession, ReviewEntry, InboxItem, EntityName } from './db'

// Operations
export { opDb, recordCreate, recordUpdate, recordDelete, isOperationApplied, markOperationApplied, getOperationsForDevice, getOperationsSince, getAllOperations, getLatestVersion, purgeOldTombstones, getActiveTombstones, setDeviceId, setVersionCounter, getSendCursor, setSendCursor } from './operations'
export type { Operation, AppliedOperation, Tombstone, OperationType, ConflictRecordRow, MetaRow } from './operations'

// Merge / validation (pure logic)
export { validateOperation, resolveFieldWinner, detectConflict, attemptMerge, mergeCollections, KNOWN_ENTITIES } from './merge'

// Device identity (§7)
export { getOrCreateDeviceId, peekDeviceId, detectDevicePlatform } from './device-identity'

// Engine
export { syncNow, applyRemoteOperation } from './engine'
export type { SyncProvider, SyncResult, SyncStatus, SyncOrchestratorConfig, ConflictRecord } from './engine'

// Providers
export { SyncthingProvider } from './providers/syncthing'
export type { SyncthingConfig } from './providers/syncthing'

// State
export { initSync, registerProvider, runSync, startAutoSync, stopAutoSync, updateSyncPreferences, setDeviceName, resolveConflict, getSyncState, subscribeSyncState, loadSyncState, setSyncPassphrase, getSyncPassphrase, getSyncHealthMessage, updatePendingCount, initCloudRelay, getBackoffState, initSyncthingTransport, getSyncthingFolder } from './state'
export type { GlobalSyncState, DeviceInfo, SyncPreferences } from './state'

// Cloud Relay (Channel B — ابر به‌عنوان پست‌باکس عملیات‌ها)
export { CloudRelayProvider, getUploadedVersionMarker, getRelayQueueStatus } from './cloud-relay'
export type { RelayQueueStatus, CloudRelayDeps } from './cloud-relay'

// Hooks
export { useSyncedState, useSyncedDoc, uuid } from './hooks'
export { ensureStringId } from './db'
