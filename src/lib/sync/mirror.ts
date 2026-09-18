// ═══════════════════════════════════════════════════════════════════════════════
// Mirror — keeps IndexedDB (and therefore backups + the cloud relay) in step
// with store-owned collections that live in localStorage (tasks, inbox,
// recurring templates).
//
// mirrorCollection (legacy): upsert-only — rows are created/updated, never
// deleted from IDB (safe against resurrecting remote-created rows).
// mirrorOwnedCollection (current): deletion-aware — user removals tombstone the
// IDB row + record a delete op, while remote deletions are never resurrected
// by a stale localStorage copy. pullOwnedCollection completes the loop by
// merging remote-applied IDB rows back into localStorage for the UI.
// ═══════════════════════════════════════════════════════════════════════════════

import { db, ensureStringId } from './db'
import type { EntityName } from './db'
import { recordCreate, recordUpdate, recordDelete, setDeviceId, opDb } from './operations'
import { getSyncState } from './state'

export interface MirrorOptions {
  entity: EntityName
  tableName: string
  items: any[]
  idOf: (item: any) => string
}

/** Content fingerprint that ignores bookkeeping timestamps */
function fingerprint(item: any): string {
  const { createdAt: _c, updatedAt: _u, ...rest } = item
  return JSON.stringify(rest)
}

export async function mirrorCollection(opts: MirrorOptions): Promise<void> {
  const { entity, tableName, items, idOf } = opts
  setDeviceId(getSyncState().deviceId)
  const table = db.table(tableName)

  // Normalize next state — canonical ids (numeric → 'id-<n>') so mirror rows
  // can never diverge from rows written by useSyncedState
  const next = new Map<string, any>()
  for (const item of items) {
    const id = ensureStringId(idOf(item))
    if (!id) continue
    next.set(id, {
      ...item,
      id,
      createdAt: item.createdAt || Date.now(),
      updatedAt: item.updatedAt || Date.now(),
      deletedAt: null,
    })
  }

  const prevRows = await table.toArray()
  const prevMap = new Map<string, any>()
  for (const row of prevRows) prevMap.set(ensureStringId(row.id), row)

  for (const [id, item] of next) {
    const prev = prevMap.get(id)
    if (!prev) {
      await table.put(item)
      try { await recordCreate(entity, id, item) } catch { /* sync may not be initialized */ }
      continue
    }
    if (prev.deletedAt) {
      // RESURRECTION GUARD — a remote device deleted this row (soft-delete or
      // tombstone in IDB). Do not let the localStorage-owned copy bring it back
      // unless the local edit happened AFTER the remote deletion.
      const deletedAt = prev.deletedAt
      if ((deletedAt ?? 0) >= (item.updatedAt ?? 0)) continue
    }
    if (fingerprint(prev) !== fingerprint(item)) {
      const merged = {
        ...item,
        createdAt: prev.createdAt || item.createdAt,
        updatedAt: Date.now(),
      }
      const fieldChanges: Record<string, unknown> = {}
      for (const k of Object.keys(merged)) {
        if (JSON.stringify((prev as any)[k]) !== JSON.stringify((merged as any)[k])) {
          fieldChanges[k] = (merged as any)[k]
        }
      }
      await table.put(merged)
      try { await recordUpdate(entity, id, merged, fieldChanges) } catch { /* ignore */ }
    }
  }
}

// ─── Deletion propagation for localStorage-owned collections ─────────────────

/**
 * Canonical ids removed by a user edit (present in prev, absent in next).
 * Pure — no I/O — so callers may compute it inside a state updater and flush
 * the recording later (React render-phase safety).
 */
export function collectDeletedIds(prev: any[], next: any[]): string[] {
  const nextIds = new Set(next.map(x => ensureStringId(x?.id)))
  const ids: string[] = []
  for (const item of prev) {
    const cid = ensureStringId(item?.id)
    if (!nextIds.has(cid)) ids.push(cid)
  }
  return ids
}

/**
 * Record delete operations + tombstones for ids the user removed from a
 * localStorage-owned collection (tasks, inbox). Without this, deletions on
 * those collections never traveled to other devices.
 */
export async function recordDeletions(entity: EntityName, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  setDeviceId(getSyncState().deviceId)
  for (const cid of ids) {
    try { await recordDelete(entity, cid) } catch { /* sync may not be initialized */ }
  }
}

/**
 * mirrorOwnedCollection — outbound mirror for localStorage-owned collections
 * (tasks, inbox, recurring) that is AWARE of remote deletions.
 *
 * Unlike the upsert-only mirrorCollection, this one:
 *   • soft-deletes IDB rows the user removed from the UI (delete op recorded)
 *   • skips resurrecting rows a remote device has deleted (unless the local
 *     edit happened after the remote deletion — last-writer-wins per row)
 *
 * `deletedIds` are computed by the CALLER at edit time (React render-phase
 * safety: prev state is captured in a ref at edit time, not at flush time).
 */
export async function mirrorOwnedCollection(opts: {
  entity: EntityName
  tableName: string
  items: any[]
  deletedIds?: string[]
}): Promise<void> {
  const { entity, tableName, items, deletedIds } = opts
  setDeviceId(getSyncState().deviceId)
  const table = db.table(tableName)

  // 1) User deletions → tombstone + soft-delete in IDB
  if (deletedIds && deletedIds.length > 0) {
    for (const cid of deletedIds) {
      try { await recordDelete(entity, cid) } catch { /* ignore */ }
      try { await table.delete(cid) } catch { /* ignore */ }
    }
  }

  // 2) Upserts — skip rows the remote has deleted unless locally edited later
  const prevRows = await table.toArray()
  const prevMap = new Map<string, any>()
  for (const row of prevRows) prevMap.set(ensureStringId(row.id), row)

  const next = new Map<string, any>()
  for (const item of items) {
    const id = ensureStringId(item?.id)
    if (!id) continue
    next.set(id, {
      ...item,
      id,
      createdAt: item.createdAt || Date.now(),
      updatedAt: item.updatedAt || Date.now(),
      deletedAt: null,
    })
  }

  for (const [id, item] of next) {
    const prev = prevMap.get(id)
    if (!prev) {
      await table.put(item)
      try { await recordCreate(entity, id, item) } catch { /* ignore */ }
      continue
    }
    if (prev.deletedAt) {
      // A remote deletion landed in IDB — do not resurrect from the local copy
      // unless this local edit is NEWER than the deletion (deterministic:
      // ties keep the deletion).
      if ((prev.deletedAt ?? 0) >= (item.updatedAt ?? 0)) continue
    }
    if (fingerprint(prev) !== fingerprint(item)) {
      const merged = {
        ...item,
        createdAt: prev.createdAt || item.createdAt,
        updatedAt: Date.now(),
      }
      const fieldChanges: Record<string, unknown> = {}
      for (const k of Object.keys(merged)) {
        if (JSON.stringify((prev as any)[k]) !== JSON.stringify((merged as any)[k])) {
          fieldChanges[k] = (merged as any)[k]
        }
      }
      await table.put(merged)
      try { await recordUpdate(entity, id, merged, fieldChanges) } catch { /* ignore */ }
    }
  }
}

// ─── Pull remote changes into the UI (localStorage-owned collections) ────────

export interface PullSummary { added: number; updated: number; removed: number }

/**
 * pullOwnedCollection — the INBOUND half of the mirror.
 *
 * The mirror is outbound-only by design (localStorage → IDB + ops), which
 * meant remote-applied rows never appeared in the UI for tasks/inbox.
 * After a sync cycle this merges IndexedDB state back into localStorage:
 *   • soft-deleted rows (remote deletions) → removed from localStorage
 *   • rows unknown to localStorage (remote creates) → appended
 *   • rows with a NEWER updatedAt in IDB (remote edits) → replace the local copy
 *     (row timestamps travel with it so the outbound mirror sees identical
 *     content and does not echo the change back as a new operation)
 */
export async function pullOwnedCollection(
  entity: EntityName,
  tableName: string,
  lsKey: string,
): Promise<PullSummary> {
  const table = db.table(tableName)
  const rows = await table.toArray()

  let ls: any[] = []
  try { ls = JSON.parse(localStorage.getItem(lsKey) || '[]') as any[] } catch { ls = [] }

  const nextById = new Map<string, any>()
  for (const x of ls) nextById.set(ensureStringId(x.id), x)

  let added = 0, updated = 0, removed = 0
  for (const row of rows) {
    const cid = ensureStringId(row.id)
    const cur = nextById.get(cid)
    if (row.deletedAt) {
      if (cur) { nextById.delete(cid); removed++ }
      continue
    }
    const active = { ...row }
    delete active.deletedAt
    if (!cur) {
      nextById.set(cid, active)
      added++
    } else if ((row.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
      nextById.set(cid, active)
      updated++
    }
  }

  // Tombstones — a deletion can outrun its own row: when the sender's mirror
  // hard-deleted the row, the engine apply here leaves only a tombstone. The
  // UI copy must still go. A local edit NEWER than the deletion survives
  // (last-writer-wins; the outbound mirror will record the overriding update).
  try {
    const stones = await opDb.tombstones.where('entity').equals(entity).toArray()
    for (const t of stones) {
      const cid = ensureStringId(t.entityId)
      const cur = nextById.get(cid)
      if (cur && (t.deletedAt ?? 0) >= (cur.updatedAt ?? 0)) {
        nextById.delete(cid)
        removed++
      }
    }
  } catch { /* tombstone scan is best-effort */ }

  if (added > 0 || updated > 0 || removed > 0) {
    localStorage.setItem(lsKey, JSON.stringify([...nextById.values()]))
    try { window.dispatchEvent(new Event(`lifeos:sync-pulled:${lsKey}`)) } catch { /* ignore */ }
  }
  return { added, updated, removed }
}
