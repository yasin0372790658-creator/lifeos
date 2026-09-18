// ═══════════════════════════════════════════════════════════════════════════════
// Merge engine tests — the critical synchronization scenarios (§90-93).
// Pure logic only: no IndexedDB, no network, no timers.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  validateOperation,
  resolveFieldWinner,
  detectConflict,
  attemptMerge,
  mergeCollections,
  type OperationLike,
} from '../merge'

function makeOp(partial: Partial<OperationLike>): OperationLike {
  return {
    id: 'op-1',
    deviceId: 'windows-aaaaaaaaaaaa',
    entity: 'task',
    entityId: 'task-1',
    operation: 'update',
    timestamp: 1000,
    version: 1,
    payload: { id: 'task-1', title: 'Test' },
    fieldChanges: { title: 'Test' },
    ...partial,
  }
}

// ─── validateOperation (§87) ──────────────────────────────────────────────────

describe('validateOperation', () => {
  it('accepts a well-formed create operation', () => {
    const op = makeOp({ operation: 'create', payload: { id: 'task-1' }, fieldChanges: null })
    expect(validateOperation(op)).toBe(true)
  })

  it('accepts a well-formed update operation', () => {
    expect(validateOperation(makeOp({}))).toBe(true)
  })

  it('rejects missing / oversized operationId', () => {
    expect(validateOperation(makeOp({ id: '' }))).toBe(false)
    expect(validateOperation(makeOp({ id: 'x'.repeat(200) }))).toBe(false)
    expect(validateOperation(makeOp({ id: undefined as any }))).toBe(false)
  })

  it('rejects unknown entity types', () => {
    expect(validateOperation(makeOp({ entity: 'evil' as any }))).toBe(false)
  })

  it('rejects unknown operation types', () => {
    expect(validateOperation(makeOp({ operation: 'drop' as any }))).toBe(false)
  })

  it('rejects non-finite timestamps and versions', () => {
    expect(validateOperation(makeOp({ timestamp: NaN }))).toBe(false)
    expect(validateOperation(makeOp({ timestamp: Infinity }))).toBe(false)
    expect(validateOperation(makeOp({ version: NaN }))).toBe(false)
  })

  it('rejects create without payload', () => {
    expect(validateOperation(makeOp({ operation: 'create', payload: null }))).toBe(false)
  })

  it('rejects array payloads and non-objects', () => {
    expect(validateOperation(makeOp({ payload: [1, 2] as any }))).toBe(false)
    expect(validateOperation(null)).toBe(false)
    expect(validateOperation('op')).toBe(false)
  })
})

// ─── resolveFieldWinner (§36/§37/§41 — deterministic, no clock reliance) ──────

describe('resolveFieldWinner', () => {
  it('strictly newer remote timestamp wins', () => {
    expect(resolveFieldWinner(1000, 'windows-a', 2000, 'windows-b')).toBe('remote')
  })

  it('older remote loses to newer local', () => {
    expect(resolveFieldWinner(3000, 'windows-a', 2000, 'windows-b')).toBe('local')
  })

  it('exact timestamp tie → lexicographically larger deviceId wins (deterministic)', () => {
    expect(resolveFieldWinner(1000, 'windows-a', 1000, 'windows-b')).toBe('remote')
    expect(resolveFieldWinner(1000, 'windows-b', 1000, 'windows-a')).toBe('local')
  })

  it('tie-break is symmetric: both devices agree on the same winner', () => {
    // Device A evaluates (local=A, remote=B) and Device B evaluates
    // (local=B, remote=A). Both must converge: the value from B wins on
    // BOTH devices — nobody can apply conflicting results.
    const winnerOnA = resolveFieldWinner(1000, 'windows-a', 1000, 'windows-b')
    const winnerOnB = resolveFieldWinner(1000, 'windows-b', 1000, 'windows-a')
    // On A: remote (B) wins. On B: local (B) wins. Same final value either way.
    expect(winnerOnA).toBe('remote')
    expect(winnerOnB).toBe('local')
  })
})

// ─── detectConflict (§37) ─────────────────────────────────────────────────────

describe('detectConflict', () => {
  it('flags same-field updates from different devices', () => {
    const local = makeOp({ fieldChanges: { title: 'A' } })
    const remote = makeOp({ id: 'op-2', deviceId: 'android-bbbbbbbbbbbb', fieldChanges: { title: 'B' } })
    expect(detectConflict(local, remote)).toBe(true)
  })

  it('does NOT flag non-overlapping field updates (auto-merge territory)', () => {
    const local = makeOp({ fieldChanges: { title: 'A' } })
    const remote = makeOp({ id: 'op-2', deviceId: 'android-bbbbbbbbbbbb', fieldChanges: { done: true } })
    expect(detectConflict(local, remote)).toBe(false)
  })

  it('ignores same-device operations', () => {
    const local = makeOp({ fieldChanges: { title: 'A' } })
    const remote = makeOp({ id: 'op-2', deviceId: 'windows-aaaaaaaaaaaa', fieldChanges: { title: 'B' } })
    expect(detectConflict(local, remote)).toBe(false)
  })

  it('flags create vs delete on the same entity', () => {
    const local = makeOp({ operation: 'create' })
    const remote = makeOp({ id: 'op-2', deviceId: 'android-bbbbbbbbbbbb', operation: 'delete', payload: null, fieldChanges: null })
    expect(detectConflict(local, remote)).toBe(true)
  })

  it('two deletes agree — no conflict', () => {
    const local = makeOp({ operation: 'delete', payload: null, fieldChanges: null })
    const remote = makeOp({ id: 'op-2', deviceId: 'android-bbbbbbbbbbbb', operation: 'delete', payload: null, fieldChanges: null })
    expect(detectConflict(local, remote)).toBe(false)
  })

  it('different entities never conflict', () => {
    const local = makeOp({ entityId: 'task-1' })
    const remote = makeOp({ id: 'op-2', deviceId: 'android-bbbbbbbbbbbb', entityId: 'task-2' })
    expect(detectConflict(local, remote)).toBe(false)
  })
})

// ─── attemptMerge (§36) ───────────────────────────────────────────────────────

describe('attemptMerge', () => {
  it('merges non-overlapping field updates automatically', () => {
    const local = makeOp({
      payload: { id: 'task-1', title: 'Buy Milk' },
      fieldChanges: { title: 'Buy Milk' },
    })
    const remote = makeOp({
      id: 'op-2',
      deviceId: 'android-bbbbbbbbbbbb',
      payload: { id: 'task-1', done: true },
      fieldChanges: { done: true },
    })
    expect(attemptMerge(local, remote)).toEqual({ id: 'task-1', title: 'Buy Milk', done: true })
  })

  it('returns null when the same field is touched (needs resolution)', () => {
    const local = makeOp({ fieldChanges: { title: 'A' } })
    const remote = makeOp({ id: 'op-2', deviceId: 'android-bbbbbbbbbbbb', fieldChanges: { title: 'B' } })
    expect(attemptMerge(local, remote)).toBeNull()
  })

  it('returns null for non-update operations', () => {
    const local = makeOp({ operation: 'create' })
    const remote = makeOp({ id: 'op-2', deviceId: 'android-bbbbbbbbbbbb', operation: 'create' })
    expect(attemptMerge(local, remote)).toBeNull()
  })
})

// ─── mergeCollections (§34 — CRITICAL TEST 1, logic level) ────────────────────

describe('mergeCollections', () => {
  it('two devices creating different tasks offline → BOTH survive', () => {
    const deviceA = [{ id: 'a-1', title: 'Task A' }]
    const deviceB = [{ id: 'b-1', title: 'Task B' }]
    const merged = mergeCollections(deviceA, deviceB)
    expect(merged).toHaveLength(2)
    expect(merged.map(t => t.title).sort()).toEqual(['Task A', 'Task B'])
  })

  it('identical records from both devices are not duplicated', () => {
    const deviceA = [{ id: 'a-1', title: 'Task A' }]
    const deviceB = [{ id: 'a-1', title: 'Task A' }]
    expect(mergeCollections(deviceA, deviceB)).toHaveLength(1)
  })
})
