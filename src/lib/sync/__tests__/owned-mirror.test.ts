// ═══════════════════════════════════════════════════════════════════════════════
// Deletion-aware mirror + inbound pull tests (tasks/inbox/recurring channels)
//
// • mirrorOwnedCollection: user deletions → delete ops + IDB removal; remote
//   deletions are NOT resurrected by a stale localStorage copy; local edits
//   newer than the remote deletion still win.
// • collectDeletedIds: canonical-id diff between prev and next states.
// • pullOwnedCollection: remote soft-deletes removed from localStorage; remote
//   creates appended; remote edits (newer updatedAt) replace local copies.
//
// Uses fake-indexeddb; localStorage is a plain in-memory Map.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'

const lsStore = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (lsStore.has(k) ? (lsStore.get(k) as string) : null),
  setItem: (k: string, v: string) => { lsStore.set(k, String(v)) },
  removeItem: (k: string) => { lsStore.delete(k) },
  clear: () => lsStore.clear(),
}

import { db, ensureStringId } from '../db'
import { opDb, setDeviceId, setVersionCounter } from '../operations'
import { mirrorOwnedCollection, collectDeletedIds, pullOwnedCollection } from '../mirror'
import { applyRemoteOperation } from '../engine'

const tasksTable = () => db.table('tasks') as any

function task(over: Partial<any> = {}): any {
  return {
    id: `id-${Math.floor(Math.random() * 1e9)}`,
    title: 'تسک تست', done: false, priority: 'med', project: 'عمومی',
    due: 'امروز', energy: 1, status: 'todo',
    createdAt: 1, updatedAt: 1, deletedAt: null,
    ...over,
  }
}

async function opsFor(entity: string): Promise<any[]> {
  return opDb.operations.where('entity').equals(entity).toArray()
}

beforeEach(async () => {
  lsStore.clear()
  await db.table('tasks').clear()
  await db.table('recurring').clear()
  await Promise.all([opDb.operations.clear(), opDb.appliedOps.clear(), opDb.tombstones.clear()])
  setDeviceId('test-device-a')
  setVersionCounter(0)
})

// ─── collectDeletedIds ─────────────────────────────────────────────────────────

describe('collectDeletedIds', () => {
  it('finds canonical ids removed between prev and next', () => {
    const a = task({ id: 'id-1' }), b = task({ id: 'id-2' }), c = task({ id: 'id-3' })
    const removed = collectDeletedIds([a, b, c], [a, c])
    expect(removed).toEqual(['id-2'])
  })

  it('treats numeric legacy ids as their canonical form', () => {
    const prev = [task({ id: 42 })]
    const next = [task({ id: 'id-43' })]
    const removed = collectDeletedIds([...prev, ...next], next)
    expect(removed).toEqual(['id-42'])
  })

  it('returns empty when nothing was removed', () => {
    const xs = [task(), task()]
    expect(collectDeletedIds(xs, [...xs])).toEqual([])
  })
})

// ─── mirrorOwnedCollection — outbound, deletion-aware ──────────────────────────

describe('mirrorOwnedCollection', () => {
  it('records delete ops + removes IDB rows for user deletions', async () => {
    const t1 = task({ id: 'id-1' }), t2 = task({ id: 'id-2' })
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t1, t2] })
    expect(await opsFor('task')).toHaveLength(2)

    // User deletes t2 in the UI
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t1], deletedIds: ['id-2'] })

    const ops = await opsFor('task')
    expect(ops.some(o => o.operation === 'delete' && o.entityId === 'id-2')).toBe(true)
    expect(await tasksTable().get('id-2')).toBeUndefined()
    expect(await tasksTable().get('id-1')).toBeTruthy()
  })

  it('does NOT resurrect a remote-deleted row from a stale local copy', async () => {
    const t = task({ id: 'id-9', updatedAt: 100 })
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t] })

    // Remote device soft-deletes the row in IDB (what the engine does on a
    // remote delete op) — local localStorage still holds the task.
    await tasksTable().update('id-9', { deletedAt: 500, updatedAt: 500 })

    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t] })

    const row = await tasksTable().get('id-9')
    expect(row.deletedAt).toBe(500) // deletion survived the mirror pass
  })

  it('lets a NEWER local edit beat a remote deletion (row-level LWW)', async () => {
    const t = task({ id: 'id-10', title: 'نسخه‌ی قدیمی', updatedAt: 100 })
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t] })
    await tasksTable().update('id-10', { deletedAt: 500, updatedAt: 500 })

    const edited = { ...t, title: 'ویرایش جدیدتر', updatedAt: 900 }
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [edited] })

    const row = await tasksTable().get('id-10')
    expect(row.deletedAt).toBeNull()
    expect(row.title).toBe('ویرایش جدیدتر')
  })

  it('echo-safety: identical re-mirror records no new ops', async () => {
    const t = task({ id: 'id-11' })
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t] })
    const opsAfter1 = (await opsFor('task')).length
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [{ ...t }] })
    expect((await opsFor('task')).length).toBe(opsAfter1)
  })

  it('mirrors recurring templates as first-class entities', async () => {
    const r = { id: 'id-77', title: 'ورزش روزانه', recurrence: { type: 'daily' }, createdAt: 1, updatedAt: 1 }
    await mirrorOwnedCollection({ entity: 'recurring', tableName: 'recurring', items: [r] })

    const ops = await opsFor('recurring')
    expect(ops).toHaveLength(1)
    expect(ops[0].operation).toBe('create')
    expect(await db.table('recurring').get('id-77')).toBeTruthy()
  })
})

// ─── pullOwnedCollection — inbound to the UI ───────────────────────────────────

describe('pullOwnedCollection', () => {
  it('removes soft-deleted (remote-deleted) rows from localStorage', async () => {
    const t = task({ id: 'id-20' })
    lsStore.set('lifeos.tasks', JSON.stringify([t]))
    await tasksTable().put({ ...t, deletedAt: 700, updatedAt: 700 })

    const summary = await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')
    expect(summary.removed).toBe(1)
    expect(JSON.parse(lsStore.get('lifeos.tasks') || '[]')).toHaveLength(0)
  })

  it('appends remote-created rows the UI has never seen', async () => {
    lsStore.set('lifeos.tasks', '[]')
    const remote = task({ id: 'id-30', title: 'از دستگاه دیگر' })
    await tasksTable().put(remote)

    const summary = await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')
    expect(summary.added).toBe(1)
    const ls = JSON.parse(lsStore.get('lifeos.tasks') || '[]')
    expect(ls).toHaveLength(1)
    expect(ls[0].title).toBe('از دستگاه دیگر')
    expect(ls[0].id).toBe('id-30')
  })

  it('replaces local copies with newer remote edits (timestamps travel)', async () => {
    const t = task({ id: 'id-40', title: 'محلی', updatedAt: 100 })
    lsStore.set('lifeos.tasks', JSON.stringify([t]))
    await tasksTable().put({ ...t, title: 'ریموتِ جدیدتر', updatedAt: 800 })

    const summary = await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')
    expect(summary.updated).toBe(1)
    const ls = JSON.parse(lsStore.get('lifeos.tasks') || '[]')
    expect(ls[0].title).toBe('ریموتِ جدیدتر')
    expect(ls[0].updatedAt).toBe(800) // timestamp travels → no echo ops
  })

  it('does not downgrade newer local edits with older remote rows', async () => {
    const t = task({ id: 'id-50', title: 'محلیِ جدیدتر', updatedAt: 900 })
    lsStore.set('lifeos.tasks', JSON.stringify([t]))
    await tasksTable().put({ ...t, title: 'ریموتِ قدیمی', updatedAt: 100 })

    const summary = await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')
    expect(summary.updated).toBe(0)
    expect(JSON.parse(lsStore.get('lifeos.tasks') || '[]')[0].title).toBe('محلیِ جدیدتر')
  })
})

// ─── Cross-device round trip: mirror out → (sync) → pull in ────────────────────

describe('round trip — device A mirrors, device B pulls', () => {
  it('a task deleted on A disappears from B after sync', async () => {
    // Device A: two tasks mirrored out
    const t1 = task({ id: 'id-60' }), t2 = task({ id: 'id-61' })
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t1, t2] })

    // Device B: syncs in — pulls both rows into its localStorage
    lsStore.set('lifeos.tasks', JSON.stringify([t1, t2]))
    await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')

    // Device A deletes t2 — outbound mirror records the delete op and drops
    // the IDB row on A
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t1], deletedIds: ['id-61'] })

    // The delete op travels; device B's ENGINE applies it (soft-delete + tombstone)
    const delOp = (await opsFor('task')).find(o => o.operation === 'delete' && o.entityId === 'id-61')
    expect(delOp).toBeTruthy()
    expect(await applyRemoteOperation({ ...delOp, deviceId: 'device-a' })).toBe('applied')

    // Device B's pull now reflects the deletion in its UI state
    const summary = await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')
    expect(summary.removed).toBe(1)
    const ls = JSON.parse(lsStore.get('lifeos.tasks') || '[]')
    expect(ls.map((x: any) => x.id)).toEqual(['id-60'])
  })

  it('a task created on A appears in B after sync (create + pull)', async () => {
    lsStore.set('lifeos.tasks', '[]')
    const t = task({ id: 'id-70', title: 'ساخته‌شده در A' })
    await mirrorOwnedCollection({ entity: 'task', tableName: 'tasks', items: [t] })

    const createOp = (await opsFor('task')).find(o => o.operation === 'create')
    // On a real second device this returns 'applied'; on this shared-DB
    // simulation the engine takes its already-exists branch ('skipped') — but
    // either way the row must be present in IDB afterwards. The meaningful
    // assertion is the end state B's UI sees.
    await applyRemoteOperation({ ...createOp, deviceId: 'device-a' })
    expect(await tasksTable().get('id-70')).toBeTruthy()

    const summary = await pullOwnedCollection('task', 'tasks', 'lifeos.tasks')
    expect(summary.added).toBe(1)
    expect(JSON.parse(lsStore.get('lifeos.tasks') || '[]')[0].title).toBe('ساخته‌شده در A')
  })
})
