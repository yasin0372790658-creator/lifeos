// ═══════════════════════════════════════════════════════════════════════════════
// Library sync integration tests — books + covers ride the operation log.
//
// • The repair bridge (repairLibraryFromIdb) must restore rich fields
//   (cover/totalPages/pagesRead/review/genre) that the FIRST localStorage→IDB
//   migration dropped, and must never lose IDB-only rows.
// • applyCollectionChanges (the diff+record core of useSyncedState) must record
//   create/update/delete ops — the payload carries the full Book shape
//   INCLUDING the base64 cover.
// • Remote library ops must apply into the IDB table (engine apply path).
//
// Uses fake-indexeddb (same pattern as calendar dataset tests). LocalStorage is
// stubbed with a plain in-memory Map — no React renderer is needed because the
// diff+record core is extracted and testable on its own.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'

// Minimal localStorage stub (jsdom-free environment)
const lsStore = new Map<string, string>()
;(globalThis as any).localStorage = {
  getItem: (k: string) => (lsStore.has(k) ? (lsStore.get(k) as string) : null),
  setItem: (k: string, v: string) => { lsStore.set(k, String(v)) },
  removeItem: (k: string) => { lsStore.delete(k) },
  clear: () => lsStore.clear(),
}

import { db, ensureStringId, repairLibraryFromIdb } from '../db'
import { opDb, recordCreate, setDeviceId, setVersionCounter } from '../operations'
import { applyRemoteOperation } from '../engine'
import { applyCollectionChanges } from '../hooks'

function makeCover(seed: string): string {
  // Realistic-shape (not real) WebP data URL — a few KB like the real compressor produces
  return `data:image/webp;base64,${'A'.repeat(2048)}${seed}`
}

function makeBook(over: Partial<any> = {}): any {
  return {
    id: ensureStringId(Date.now() + Math.floor(Math.random() * 1e9)),
    title: 'کتاب تست', author: 'نویسنده', totalPages: 200, pagesRead: 40,
    genre: 'توسعه فردی', rating: 3, review: 'یادداشت', cover: makeCover('x'),
    status: 'reading', dateAdded: '2026-09-01', createdAt: 1, updatedAt: 1, deletedAt: null,
    ...over,
  }
}

const libraryTable = () => db.table('library') as any

async function idbRows(): Promise<any[]> {
  return db.table('library').toArray()
}

async function opsFor(entity: string): Promise<any[]> {
  return opDb.operations.where('entity').equals(entity).toArray()
}

beforeEach(async () => {
  lsStore.clear()
  await db.table('library').clear()
  await Promise.all([opDb.operations.clear(), opDb.appliedOps.clear(), opDb.tombstones.clear()])
  setDeviceId('test-device-a')
  setVersionCounter(0)
})

// ─── Repair bridge ─────────────────────────────────────────────────────────────

describe('repairLibraryFromIdb', () => {
  it('re-attaches rich fields the first migration dropped (sparse IDB + rich LS)', async () => {
    // Simulate the historical state: sparse IDB row (migration's legacy shape),
    // rich twin in localStorage (the page's old source of truth).
    const id = 'id-101'
    await db.table('library').put({
      id, title: 'عادت‌های اتمی', type: 'book', author: 'James Clear',
      status: 'reading', progress: 0, rating: 4, notes: '',
      createdAt: 1, updatedAt: 1, deletedAt: null,
      // sparse: no totalPages/pagesRead/cover/review/genre
    })
    lsStore.set('lifeos.library', JSON.stringify([makeBook({
      id, title: 'عادت‌های اتمی', author: 'James Clear',
      totalPages: 320, pagesRead: 180, cover: makeCover('rich'), review: 'نظر من', genre: 'خودیاری',
    })]))

    await repairLibraryFromIdb()

    const row = (await idbRows()).find(r => r.id === id)
    expect(row.cover).toBe(makeCover('rich'))
    expect(row.totalPages).toBe(320)
    expect(row.pagesRead).toBe(180)
    expect(row.review).toBe('نظر من')
    expect(row.genre).toBe('خودیاری')
  })

  it('restores IDB-only rows into localStorage with a Book-shaped status', async () => {
    await db.table('library').put({
      id: 'id-202', title: 'Sapiens', type: 'book', author: 'Harari',
      status: 'done', progress: 0, rating: 5, notes: 'یادداشت قدیمی',
      totalPages: 498, pagesRead: 498,
      createdAt: 1, updatedAt: 1, deletedAt: null,
    })
    lsStore.set('lifeos.library', '[]')

    await repairLibraryFromIdb()

    const ls = JSON.parse(lsStore.get('lifeos.library') || '[]')
    expect(ls).toHaveLength(1)
    expect(ls[0].id).toBe('id-202')
    expect(ls[0].status).toBe('done')        // valid BookStatus survives
    expect(ls[0].totalPages).toBe(498)
    expect(ls[0].review).toBe('یادداشت قدیمی') // review ← notes fallback
    expect(ls[0].cover).toBe('')
  })

  it('maps legacy non-book statuses to planned so the page never crashes', async () => {
    await db.table('library').put({
      id: 'id-303', title: 'X', type: 'book', author: '',
      status: 'watching', // legacy sync-era value unknown to the Library page
      progress: 0, rating: 0, notes: '',
      createdAt: 1, updatedAt: 1, deletedAt: null,
    })
    lsStore.set('lifeos.library', '[]')

    await repairLibraryFromIdb()

    const ls = JSON.parse(lsStore.get('lifeos.library') || '[]')
    expect(ls[0].status).toBe('planned')
  })

  it('is idempotent — second run is a no-op', async () => {
    const id = 'id-404'
    await db.table('library').put({ id, title: 'T', type: 'book', author: '', status: 'reading', progress: 0, rating: 0, notes: '', createdAt: 1, updatedAt: 1, deletedAt: null })
    lsStore.set('lifeos.library', JSON.stringify([{ id, title: 'T', cover: makeCover('idem') }]))
    await repairLibraryFromIdb()
    const after1 = JSON.stringify(await idbRows())
    await repairLibraryFromIdb()
    expect(JSON.stringify(await idbRows())).toBe(after1)
  })

  it('no-ops cleanly when there is no library data at all', async () => {
    lsStore.set('lifeos.library', '[]')
    await expect(repairLibraryFromIdb()).resolves.toBeUndefined()
    expect(JSON.parse(lsStore.get('lifeos.library') || '[]')).toHaveLength(0)
  })
})

// ─── applyCollectionChanges → operation log ────────────────────────────────────

describe('applyCollectionChanges(lifeos.library) — operation recording', () => {
  it('records a create op whose payload carries the base64 cover', async () => {
    const book = makeBook()
    await applyCollectionChanges(libraryTable(), 'library', [], [book], 'lifeos.library')

    const ops = await opsFor('library')
    expect(ops).toHaveLength(1)
    expect(ops[0].operation).toBe('create')
    expect(ops[0].payload.cover).toBe(book.cover)
    // Row landed in IDB too
    const row = (await idbRows()).find(r => r.id === book.id)
    expect(row?.cover).toBe(book.cover)
  })

  it('records an update op when a cover changes', async () => {
    const book = makeBook({ cover: makeCover('old') })
    await applyCollectionChanges(libraryTable(), 'library', [], [book], 'lifeos.library')

    const newCover = makeCover('new')
    const changed = { ...book, cover: newCover, updatedAt: Date.now() }
    await applyCollectionChanges(libraryTable(), 'library', [book], [changed], 'lifeos.library')

    const ops = await opsFor('library')
    const updateOp = ops.find(o => o.operation === 'update')
    expect(updateOp).toBeTruthy()
    expect(updateOp.fieldChanges.cover).toBe(newCover)
  })

  it('records a delete op and tombstone when a book is removed', async () => {
    const book = makeBook()
    await applyCollectionChanges(libraryTable(), 'library', [], [book], 'lifeos.library')
    await applyCollectionChanges(libraryTable(), 'library', [book], [], 'lifeos.library')

    const ops = await opsFor('library')
    expect(ops.some(o => o.operation === 'delete')).toBe(true)
    const tomb = await opDb.tombstones.where('entityId').equals(book.id).toArray()
    expect(tomb).toHaveLength(1)
  })

  it('does not re-record when nothing changed', async () => {
    const book = makeBook()
    await applyCollectionChanges(libraryTable(), 'library', [], [book], 'lifeos.library')
    await applyCollectionChanges(libraryTable(), 'library', [book], [{ ...book }], 'lifeos.library')
    const ops = await opsFor('library')
    expect(ops).toHaveLength(1)
  })

  it('treats legacy numeric ids and canonical ids as the SAME book (no phantom delete+create)', async () => {
    const book = makeBook({ id: 'id-777' })
    await applyCollectionChanges(libraryTable(), 'library', [], [book], 'lifeos.library')

    // The same book arrives as numeric 777 (legacy writer) with a new cover
    const legacy = { ...book, id: 777, cover: makeCover('legacy') }
    await applyCollectionChanges(libraryTable(), 'library', [book], [legacy], 'lifeos.library')

    const ops = await opsFor('library')
    expect(ops.some(o => o.operation === 'delete')).toBe(false)
    expect(ops.filter(o => o.operation === 'create')).toHaveLength(1)
    expect(ops.some(o => o.operation === 'update')).toBe(true)
    expect(await idbRows()).toHaveLength(1)
  })
})

// ─── Remote application (what device B runs) ───────────────────────────────────

describe('applyRemoteOperation — library entity', () => {
  it('applies a remote create with cover payload into the IDB table', async () => {
    const book = makeBook()
    await recordCreate('library', book.id, book)

    // Simulate the remote op arriving on a fresh device
    const [op] = await opsFor('library')
    op.deviceId = 'device-b' // pretend it came from elsewhere

    const status = await applyRemoteOperation(op)
    expect(status).toBe('applied')
    const row = (await idbRows()).find(r => r.id === book.id)
    expect(row?.cover).toBe(book.cover)
    expect(row?.totalPages).toBe(200)
  })

  it('applies a remote cover update per-field (field-level merge)', async () => {
    const book = makeBook()
    await db.table('library').put(book)

    const newCover = makeCover('remote')
    const status = await applyRemoteOperation({
      id: 'op-remote-1', deviceId: 'device-b', entity: 'library', entityId: book.id,
      operation: 'update', timestamp: Date.now() + 1000, version: 1,
      payload: null,
      fieldChanges: { cover: newCover },
    })
    expect(status).toBe('applied')
    const row = (await idbRows()).find(r => r.id === book.id)
    expect(row.cover).toBe(newCover)
    // Other fields untouched
    expect(row.title).toBe(book.title)
    expect(row.rating).toBe(book.rating)
  })
})
