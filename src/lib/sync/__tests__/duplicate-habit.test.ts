// ═══════════════════════════════════════════════════════════════════════════════
// Regression test — THE duplicate-habit bug.
// Root cause: two ID formats for the same record ('1719…' vs 'id-1719…')
// produced two IndexedDB rows → habit appeared twice with different states.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import { ensureStringId } from '../db'

describe('ensureStringId — canonical id normalization (duplicate-habit bug fix)', () => {
  it('maps numeric id and its string form to the SAME canonical id', () => {
    expect(ensureStringId(1719123456789)).toBe(ensureStringId('1719123456789'))
  })

  it('numeric ids get the id- prefix deterministically', () => {
    expect(ensureStringId(1719123456789)).toBe('id-1719123456789')
    expect(ensureStringId('1719123456789')).toBe('id-1719123456789')
    expect(ensureStringId('id-1719123456789')).toBe('id-1719123456789')
  })

  it('uuid / proper string ids pass through unchanged', () => {
    const uuid = '550e8400-e29b-41d4-a716-446655440000'
    expect(ensureStringId(uuid)).toBe(uuid)
  })

  it('empty/null ids generate fresh ids (never collide)', () => {
    const a = ensureStringId(null)
    const b = ensureStringId('')
    expect(a).toBeTruthy()
    expect(b).toBeTruthy()
    expect(a).not.toBe(b)
  })

  it('the migration-vs-hook id pair collapses to one row key', () => {
    // db.ts migration wrote id: h.id.toString()  → '1719123456789'
    // hooks.ts wrote  id: ensureStringId(h.id)   → 'id-1719123456789'
    // After the fix BOTH paths produce the canonical 'id-1719123456789'.
    const migrationId = ensureStringId('1719123456789')   // old migration (now normalized)
    const hookId = ensureStringId(1719123456789)          // hook path
    expect(migrationId).toBe(hookId)
  })
})

describe('smart dedupe simulation (self-healing merge)', () => {
  it('keeps the row with MORE history when two ids collapse', () => {
    // Simulate the exact user-visible bug:
    // row A (legacy id, no tick) + row B (canonical id, ticked today)
    const rows = [
      { id: '1719123456789', title: 'آب', history: {}, updatedAt: 100 },
      { id: 'id-1719123456789', title: 'آب', history: { '2026-09-01': true }, updatedAt: 200 },
    ]
    const byId = new Map<string, any>()
    for (const item of rows) {
      const nid = ensureStringId(item.id)
      const prev = byId.get(nid)
      if (!prev) { byId.set(nid, item); continue }
      const pHist = Object.keys(prev.history ?? {}).length
      const nHist = Object.keys(item.history ?? {}).length
      const winner = nHist !== pHist ? (nHist > pHist ? item : prev)
        : ((item.updatedAt ?? 0) >= (prev.updatedAt ?? 0) ? item : prev)
      byId.set(nid, { ...winner, id: nid })
    }
    const deduped = [...byId.values()]
    expect(deduped).toHaveLength(1)                       // ONE habit, not two
    expect(deduped[0].history['2026-09-01']).toBe(true)   // the TICKED version survived
  })

  it('falls back to newer updatedAt when history counts are equal', () => {
    const rows = [
      { id: 5, title: 'ورزش', history: { a: true }, updatedAt: 100 },
      { id: 'id-5', title: 'ورزش', history: { a: true }, updatedAt: 300 },
    ]
    const byId = new Map<string, any>()
    for (const item of rows) {
      const nid = ensureStringId(item.id)
      const prev = byId.get(nid)
      if (!prev) { byId.set(nid, item); continue }
      const pHist = Object.keys(prev.history ?? {}).length
      const nHist = Object.keys(item.history ?? {}).length
      const winner = nHist !== pHist ? (nHist > pHist ? item : prev)
        : ((item.updatedAt ?? 0) >= (prev.updatedAt ?? 0) ? item : prev)
      byId.set(nid, { ...winner, id: nid })
    }
    expect([...byId.values()]).toHaveLength(1)
    expect([...byId.values()][0].updatedAt).toBe(300)
  })
})
