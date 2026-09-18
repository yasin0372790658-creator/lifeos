// ═══════════════════════════════════════════════════════════════════════════════
// Merge Logic — PURE functions, no I/O, no Dexie.
// Separated from engine.ts so it can be unit-tested without IndexedDB.
//
// Merge policy (master spec §34-42):
//  • NO global last-write-wins — entities are merged per-field
//  • Concurrent creates on two devices → BOTH survive
//  • Same-field conflict → deterministic winner, loser value is preserved
//    in conflict history (never silently destroyed)
//  • Determinism does not depend on wall-clock alone: ties are broken by
//    deviceId comparison (logical-clock style, §41)
// ═══════════════════════════════════════════════════════════════════════════════

import type { EntityName } from './db'

/** Operation type union (kept local so merge.ts stays free of Dexie imports) */
export type OperationType = 'create' | 'update' | 'delete'

// ─── Operation validation (§87 — reject malformed remote objects) ─────────────

export const KNOWN_ENTITIES: readonly EntityName[] = [
  'task', 'habit', 'goal', 'journal', 'library', 'mood', 'focus', 'review', 'inbox', 'recurring', 'profile',
] as const

const KNOWN_OPERATION_TYPES: readonly OperationType[] = ['create', 'update', 'delete'] as const

export function validateOperation(op: unknown): op is OperationLike {
  if (op == null || typeof op !== 'object') return false
  const o = op as Record<string, unknown>
  if (typeof o.id !== 'string' || o.id.length === 0 || o.id.length > 128) return false
  if (typeof o.deviceId !== 'string' || o.deviceId.length === 0 || o.deviceId.length > 128) return false
  if (typeof o.entityId !== 'string' || o.entityId.length === 0 || o.entityId.length > 256) return false
  if (!KNOWN_ENTITIES.includes(o.entity as EntityName)) return false
  if (!KNOWN_OPERATION_TYPES.includes(o.operation as OperationType)) return false
  if (typeof o.timestamp !== 'number' || !Number.isFinite(o.timestamp)) return false
  if (typeof o.version !== 'number' || !Number.isFinite(o.version)) return false
  if (o.payload !== null && (typeof o.payload !== 'object' || Array.isArray(o.payload))) return false
  if (o.fieldChanges !== null && (typeof o.fieldChanges !== 'object' || Array.isArray(o.fieldChanges))) return false
  // update/delete without payload snapshot is tolerated (payload is optional for update),
  // but create must carry a payload
  if (o.operation === 'create' && (o.payload == null || typeof o.payload !== 'object')) return false
  return true
}

// ─── Operation shape (structural, decoupled from the Dexie table type) ────────

export interface OperationLike {
  id: string
  deviceId: string
  entity: EntityName
  entityId: string
  operation: OperationType
  timestamp: number
  version: number
  payload: Record<string, unknown> | null
  fieldChanges: Record<string, unknown> | null
}

// ─── Deterministic field-level winner (§36/§37/§41) ───────────────────────────

export type FieldWinner = 'remote' | 'local'

/**
 * Decide whether a remote field change should overwrite the local value.
 * Rule:
 *  1. strictly newer timestamp wins
 *  2. on exact timestamp tie → the lexicographically larger deviceId wins
 *     (deterministic on all devices, independent of evaluation order)
 */
export function resolveFieldWinner(
  localUpdatedAt: number,
  localDeviceId: string,
  remoteUpdatedAt: number,
  remoteDeviceId: string,
): FieldWinner {
  if (remoteUpdatedAt > localUpdatedAt) return 'remote'
  if (remoteUpdatedAt < localUpdatedAt) return 'local'
  return String(remoteDeviceId) > String(localDeviceId) ? 'remote' : 'local'
}

// ─── Conflict detection (moved from engine.ts — unchanged semantics) ──────────

export function detectConflict(local: OperationLike, remote: OperationLike): boolean {
  if (local.entity !== remote.entity || local.entityId !== remote.entityId) return false
  if (local.deviceId === remote.deviceId) return false

  if (local.operation === 'update' && remote.operation === 'update') {
    const localFields = Object.keys(local.fieldChanges || {})
    const remoteFields = Object.keys(remote.fieldChanges || {})
    return localFields.some(f => remoteFields.includes(f))
  }

  if (local.operation !== remote.operation) return true

  if (local.operation === 'delete' && remote.operation === 'delete') return false

  return false
}

export function attemptMerge(
  local: OperationLike,
  remote: OperationLike,
): Record<string, unknown> | null {
  if (local.operation !== 'update' || remote.operation !== 'update') return null

  const localFields = Object.keys(local.fieldChanges || {})
  const remoteFields = Object.keys(remote.fieldChanges || {})

  const hasOverlap = localFields.some(f => remoteFields.includes(f))
  if (!hasOverlap) {
    return { ...(local.payload || {}), ...(remote.payload || {}) }
  }

  return null
}

// ─── Collection merge policy (§38) ────────────────────────────────────────────
// Entities are collections of independent records: two devices may each create
// records offline and BOTH must survive. This is guaranteed structurally by
// applying per-record operations (never array replacement). Helper below is
// the reference semantic used in tests.

export function mergeCollections<T extends { id: string }>(
  local: T[],
  remote: T[],
): T[] {
  const map = new Map<string, T>()
  for (const item of local) map.set(item.id, item)
  for (const item of remote) map.set(item.id, item)
  return [...map.values()]
}
