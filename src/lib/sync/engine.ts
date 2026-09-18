// ═══════════════════════════════════════════════════════════════════════════════
// Sync Engine — Core orchestrator for all sync operations.
// Adapters (Syncthing, Cloud) implement SyncProvider interface.
// This file handles: receive → validate → merge → apply → mark applied.
// ═══════════════════════════════════════════════════════════════════════════════

import { db, getTableForEntity, type EntityName } from './db'
import {
  opDb, type Operation, type Tombstone,
  isOperationApplied, markOperationApplied,
  getLatestVersion, setVersionCounter,
  setDeviceId, getSendCursor, setSendCursor,
} from './operations'
import { validateOperation, resolveFieldWinner } from './merge'

// ─── Sync Provider Interface ──────────────────────────────────────────────────

export type SyncStatus = 'idle' | 'connecting' | 'syncing' | 'synced' | 'error' | 'offline'

export interface SyncResult {
  sent: number
  received: number
  conflicts: ConflictRecord[]
  errors: string[]
}

export interface SyncProvider {
  readonly id: string
  readonly name: string
  connect(): Promise<void>
  disconnect(): Promise<void>
  sendOps(ops: Operation[]): Promise<void>
  receiveOps(sinceVersion: number): Promise<Operation[]>
  receiveTombstones(): Promise<Tombstone[]>
  sendTombstones(tombstones: Tombstone[]): Promise<void>
  getStatus(): SyncStatus
}

// ─── Conflict Resolution ──────────────────────────────────────────────────────

export interface ConflictRecord {
  entity: EntityName
  entityId: string
  localVersion: Operation | null
  remoteVersion: Operation | null
  resolution: 'local' | 'remote' | 'merged' | 'pending'
  resolvedAt?: number
}

/**
 * Conflict/merge helpers live in merge.ts (pure, unit-testable).
 * Re-exported here for backwards compatibility.
 */
export { detectConflict, attemptMerge } from './merge'

/**
 * Apply a remote operation to the local database.
 * Handles create, update, delete, and idempotency.
 * Malformed operations are REJECTED, never applied (§87).
 */
export async function applyRemoteOperation(op: Operation): Promise<'applied' | 'skipped' | 'conflict' | 'rejected'> {
  // 0. Schema validation — reject malformed/corrupt remote objects (§87)
  if (!validateOperation(op)) {
    console.warn('[SyncEngine] Rejected malformed operation', { id: (op as any)?.id })
    return 'rejected'
  }

  // 1. Idempotency check
  if (await isOperationApplied(op.id)) return 'skipped'

  // 2. Get the table for this entity
  const table = getTableForEntity(op.entity)

  // 3. Apply based on operation type
  try {
    if (op.operation === 'create') {
      // Check if entity already exists locally
      const existing = await table.get(op.entityId)
      if (existing && !existing.deletedAt) {
        // Entity exists and isn't deleted — keep the older creation,
        // decided deterministically (createdAt, then deviceId — not wall clock alone)
        if (existing.createdAt) {
          const existingNewer = (existing.createdAt ?? 0) > (op.payload?.createdAt as number ?? 0)
          const tieBrokenRemote = (existing.createdAt ?? 0) === (op.payload?.createdAt as number ?? 0)
            && op.deviceId > getDeviceIdOf(existing)
          if (existingNewer || tieBrokenRemote) {
            await table.put({ ...(op.payload as any), id: op.entityId })
          }
          await markOperationApplied(op.id, op.deviceId)
          return 'skipped'
        }
      }
      // Apply the create
      await table.put(op.payload as any)
    }
    else if (op.operation === 'update') {
      const existing = await table.get(op.entityId)
      if (!existing) {
        // Entity doesn't exist locally — create it from the payload
        await table.put(op.payload as any)
      } else if (existing.deletedAt) {
        // Entity was deleted locally — skip update on deleted entity
        await markOperationApplied(op.id, op.deviceId)
        return 'skipped'
      } else {
        // Apply field changes — deterministic per-field winner (§36/§37/§41):
        // strictly-newer timestamp wins; exact ties are broken by deviceId
        // comparison so ALL devices converge on the same result regardless
        // of when they run the sync.
        const updates: Record<string, unknown> = {}
        const conflicts: Array<{ field: string; localValue: unknown; remoteValue: unknown; winner: 'local' | 'remote' }> = []
        const fieldChanges = op.fieldChanges || {}
        const localDeviceId = getDeviceIdOf(existing)
        for (const [field, remoteValue] of Object.entries(fieldChanges)) {
          const localValue = (existing as any)[field]
          if (JSON.stringify(localValue) === JSON.stringify(remoteValue)) continue
          const winner = resolveFieldWinner(
            existing.updatedAt || 0, localDeviceId,
            op.timestamp || 0, op.deviceId,
          )
          if (winner === 'remote') {
            updates[field] = remoteValue
          }
          // Record the LOSING value in conflict history — never silently
          // destroy a user's edit (§37/§62)
          conflicts.push({
            field,
            localValue,
            remoteValue,
            winner,
          })
        }
        if (Object.keys(updates).length > 0) {
          await table.update(op.entityId, { ...updates, updatedAt: op.timestamp })
        }
        if (conflicts.length > 0) {
          try {
            await opDb.conflicts.bulkAdd(conflicts.map(c => ({
              entity: op.entity,
              entityId: op.entityId,
              field: c.field,
              localValue: c.localValue,
              remoteValue: c.remoteValue,
              winner: c.winner,
              localDeviceId,
              remoteDeviceId: op.deviceId,
              timestamp: op.timestamp,
            })))
          } catch { /* history is best-effort — never block sync */ }
        }
      }
    }
    else if (op.operation === 'delete') {
      // Apply tombstone — soft delete
      const existing = await table.get(op.entityId)
      if (existing) {
        await table.update(op.entityId, { deletedAt: op.timestamp, updatedAt: op.timestamp })
      }
      // Also add tombstone record
      await opDb.tombstones.put({
        entityId: op.entityId,
        entity: op.entity,
        deletedAt: op.timestamp,
        deletedBy: op.deviceId,
      })
    }

    // 4. Mark as applied (idempotency)
    await markOperationApplied(op.id, op.deviceId)
    return 'applied'
  } catch (err) {
    console.error(`Failed to apply operation ${op.id}:`, err)
    return 'conflict'
  }
}

function getDeviceIdOf(row: any): string {
  // Rows don't carry an origin deviceId today; empty string loses every
  // tie-break which is the conservative (keep-local) behavior.
  return typeof row?.__originDeviceId === 'string' ? row.__originDeviceId : ''
}

// ─── Sync Orchestrator ────────────────────────────────────────────────────────

export interface SyncOrchestratorConfig {
  deviceId: string
  deviceName: string
  providers: SyncProvider[]
  onStatusChange?: (status: SyncStatus) => void
  onConflict?: (conflict: ConflictRecord) => void
}

/**
 * Main sync function — called periodically or on-demand.
 * Sends local operations to all providers, receives remote operations,
 * applies them with conflict detection.
 */
export async function syncNow(
  config: SyncOrchestratorConfig,
): Promise<SyncResult> {
  const result: SyncResult = { sent: 0, received: 0, conflicts: [], errors: [] }

  setDeviceId(config.deviceId)

  // Initialize version counter from local ops
  const localVersion = await getLatestVersion()
  setVersionCounter(localVersion)

  for (const provider of config.providers) {
    try {
      config.onStatusChange?.('syncing')
      await provider.connect()

      // 1. Send only operations this provider hasn't acked yet
      //    (per-provider cursor — no unbounded re-send every cycle)
      const since = getSendCursor(provider.id)
      const localOps = await opDb.operations
        .where('deviceId')
        .equals(config.deviceId)
        .and(op => op.version > since)
        .toArray()

      if (localOps.length > 0) {
        await provider.sendOps(localOps)
        result.sent += localOps.length
        setSendCursor(provider.id, localOps[localOps.length - 1].version)
      }

      // 2. Receive remote operations
      const remoteOps = await provider.receiveOps(localVersion)
      result.received += remoteOps.length

      // 3. Apply each remote operation
      for (const op of remoteOps) {
        const status = await applyRemoteOperation(op)
        if (status === 'conflict') {
          result.conflicts.push({
            entity: op.entity,
            entityId: op.entityId,
            localVersion: null,
            remoteVersion: op,
            resolution: 'pending',
          })
          config.onConflict?.(result.conflicts[result.conflicts.length - 1])
        }
      }

      // 4. Receive and apply tombstones
      const remoteTombstones = await provider.receiveTombstones()
      for (const ts of remoteTombstones) {
        const table = getTableForEntity(ts.entity)
        const existing = await table.get(ts.entityId)
        if (existing && !existing.deletedAt) {
          await table.update(ts.entityId, { deletedAt: ts.deletedAt, updatedAt: ts.deletedAt })
        }
        await opDb.tombstones.put(ts)
      }

      // 5. Send our tombstones
      const localTombstones = await opDb.tombstones.toArray()
      await provider.sendTombstones(localTombstones)

      config.onStatusChange?.('synced')
    } catch (err: any) {
      result.errors.push(`${provider.name}: ${err.message}`)
      config.onStatusChange?.('error')
    }
  }

  return result
}
