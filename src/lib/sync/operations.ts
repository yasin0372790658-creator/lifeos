// ═══════════════════════════════════════════════════════════════════════════════
// Operation Log — Immutable change log for sync.
// Every local mutation creates an operation here BEFORE touching the main DB.
// Operations are immutable: once written, never modified.
// ═══════════════════════════════════════════════════════════════════════════════

import Dexie, { type EntityTable } from 'dexie'
import type { EntityName } from './db'

// ─── Operation Types ──────────────────────────────────────────────────────────

export type OperationType = 'create' | 'update' | 'delete'

export interface Operation {
  id: string              // operationId — unique, immutable
  deviceId: string        // which device created this
  entity: EntityName      // what entity type
  entityId: string        // which entity instance
  operation: OperationType
  timestamp: number       // UTC ms, immutable
  version: number         // monotonic version counter
  payload: Record<string, unknown> | null  // full entity snapshot (create/update) or null (delete)
  fieldChanges: Record<string, unknown> | null  // delta for update operations
}

/**
 * Applied Operations tracking — prevents duplicate application.
 * If operationId already exists here, it was already applied.
 */
export interface AppliedOperation {
  operationId: string     // FK to Operation.id
  deviceId: string
  appliedAt: number       // UTC ms
}

/**
 * Tombstone — explicitly tracks deleted entities for offline devices.
 * Retention policy: tombstones older than 90 days can be purged.
 */
export interface Tombstone {
  entityId: string
  entity: EntityName
  deletedAt: number       // UTC ms
  deletedBy: string       // deviceId
}

/**
 * Conflict history row — the LOSING value is preserved here so no user data
 * is ever silently destroyed (master spec §37/§62).
 */
export interface ConflictRecordRow {
  seq?: number            // auto-increment
  entity: EntityName
  entityId: string
  field: string
  localValue: unknown     // value that was on this device
  remoteValue: unknown    // incoming value
  winner: 'local' | 'remote'
  localDeviceId: string
  remoteDeviceId: string
  timestamp: number
}

/** Key/value meta rows: stable device identity + sync bookkeeping */
export interface MetaRow {
  key: string
  value: string
}

// ─── Operation Log Database ───────────────────────────────────────────────────

class OperationDatabase extends Dexie {
  operations!: EntityTable<Operation, 'id'>
  appliedOps!: EntityTable<AppliedOperation, 'operationId'>
  tombstones!: EntityTable<Tombstone, 'entityId'>
  conflicts!: Dexie.Table<ConflictRecordRow, number>
  meta!: Dexie.Table<MetaRow, string>

  constructor() {
    super('lifeos-ops')
    this.version(1).stores({
      operations: 'id, deviceId, entity, entityId, operation, timestamp, version',
      appliedOps: 'operationId, deviceId, appliedAt',
      tombstones: 'entityId, entity, deletedAt, deletedBy',
    })
    // v2: conflict history (§62) + device-identity meta — additive, no data migration
    this.version(2).stores({
      operations: 'id, deviceId, entity, entityId, operation, timestamp, version',
      appliedOps: 'operationId, deviceId, appliedAt',
      tombstones: 'entityId, entity, deletedAt, deletedBy',
      conflicts: '++seq, entity, entityId, timestamp',
      meta: 'key',
    })
  }
}

export const opDb = new OperationDatabase()

// ─── Helpers ──────────────────────────────────────────────────────────────────

function generateId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

// ─── Core Operations ──────────────────────────────────────────────────────────

let _deviceId = ''
export function setDeviceId(id: string) { _deviceId = id }
export function getDeviceId(): string { return _deviceId }

let _versionCounter = 0
export function setVersionCounter(v: number) { _versionCounter = v }

/**
 * Record a create operation. Must be called BEFORE adding to the main DB.
 */
export async function recordCreate(
  entity: EntityName,
  entityId: string,
  payload: Record<string, unknown>,
): Promise<Operation> {
  const op: Operation = {
    id: generateId(),
    deviceId: _deviceId,
    entity,
    entityId,
    operation: 'create',
    timestamp: Date.now(),
    version: ++_versionCounter,
    payload,
    fieldChanges: null,
  }
  await opDb.operations.add(op)
  return op
}

/**
 * Record an update operation with field-level delta.
 */
export async function recordUpdate(
  entity: EntityName,
  entityId: string,
  payload: Record<string, unknown>,
  fieldChanges: Record<string, unknown>,
): Promise<Operation> {
  const op: Operation = {
    id: generateId(),
    deviceId: _deviceId,
    entity,
    entityId,
    operation: 'update',
    timestamp: Date.now(),
    version: ++_versionCounter,
    payload,
    fieldChanges,
  }
  await opDb.operations.add(op)
  return op
}

/**
 * Record a delete operation (creates a tombstone).
 */
export async function recordDelete(
  entity: EntityName,
  entityId: string,
): Promise<Operation> {
  const op: Operation = {
    id: generateId(),
    deviceId: _deviceId,
    entity,
    entityId,
    operation: 'delete',
    timestamp: Date.now(),
    version: ++_versionCounter,
    payload: null,
    fieldChanges: null,
  }
  await opDb.operations.add(op)

  // Also create a tombstone
  await opDb.tombstones.put({
    entityId,
    entity,
    deletedAt: op.timestamp,
    deletedBy: _deviceId,
  })

  return op
}

/**
 * Check if an operation was already applied (idempotency).
 */
export async function isOperationApplied(operationId: string): Promise<boolean> {
  const count = await opDb.appliedOps.where('operationId').equals(operationId).count()
  return count > 0
}

/**
 * Mark an operation as applied (for idempotency tracking).
 */
export async function markOperationApplied(operationId: string, deviceId: string): Promise<void> {
  await opDb.appliedOps.put({
    operationId,
    deviceId,
    appliedAt: Date.now(),
  })
}

/**
 * Get operations for a specific device (for sending to other devices).
 */
export async function getOperationsForDevice(deviceId: string): Promise<Operation[]> {
  return opDb.operations.where('deviceId').equals(deviceId).sortBy('version')
}

/**
 * Get operations newer than a given version (for catching up).
 */
export async function getOperationsSince(version: number): Promise<Operation[]> {
  return opDb.operations.where('version').above(version).sortBy('version')
}

/**
 * Get all operations (for sending full log to a new device).
 */
export async function getAllOperations(): Promise<Operation[]> {
  return opDb.operations.orderBy('version').toArray()
}

// ─── Per-provider send cursors ────────────────────────────────────────────────
// Prevents re-sending the ENTIRE local op log to every provider on every sync
// cycle (previously the cost grew unbounded with the log size).

const SEND_CURSOR_KEY = 'lifeos.sync.sendCursors'
const sendCursors: Record<string, number> = (() => {
  try { return JSON.parse(localStorage.getItem(SEND_CURSOR_KEY) || '{}') } catch { return {} }
})()

export function getSendCursor(providerId: string): number {
  return sendCursors[providerId] ?? 0
}

export function setSendCursor(providerId: string, version: number): void {
  sendCursors[providerId] = version
  try { localStorage.setItem(SEND_CURSOR_KEY, JSON.stringify(sendCursors)) } catch { /* ignore */ }
}

/**
 * Get the latest version number.
 */
export async function getLatestVersion(): Promise<number> {
  const last = await opDb.operations.orderBy('version').last()
  return last?.version ?? 0
}

/**
 * Purge tombstones older than retention period (default 90 days).
 */
export async function purgeOldTombstones(retentionMs: number = 90 * 24 * 60 * 60 * 1000): Promise<number> {
  const cutoff = Date.now() - retentionMs
  const old = await opDb.tombstones.where('deletedAt').below(cutoff).toArray()
  await opDb.tombstones.bulkDelete(old.map(t => t.entityId))
  return old.length
}

/**
 * Get all active tombstones (entities deleted on any device).
 */
export async function getActiveTombstones(): Promise<Tombstone[]> {
  return opDb.tombstones.toArray()
}
