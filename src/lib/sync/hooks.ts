// ═══════════════════════════════════════════════════════════════════════════════
// Synced Hooks — Bridge between React state and IndexedDB + Operation Log.
// These hooks replace usePersistedState to ensure all data flows through
// the sync engine instead of being trapped in localStorage.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState, useCallback } from 'react'
import Dexie from 'dexie'
import { db, ensureStringId, type EntityName } from './db'
import { recordCreate, recordUpdate, recordDelete, setDeviceId } from './operations'
import { getSyncState } from './state'

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Generate a UUID string, compatible with all entity types */
export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

// ─── Synced Persisted State Hook ─────────────────────────────────────────────

type AnyTable = Dexie.Table<any, string>

/**
 * useSyncedState — drop-in replacement for usePersistedState that:
 * 1. Reads initial state from IndexedDB (with localStorage fallback)
 * 2. Writes changes to both IndexedDB and localStorage
 * 3. Records operations in the operation log for sync
 *
 * Entity mapping:
 *   'lifeos.tasks'    → db.tasks
 *   'lifeos.habits'   → db.habits
 *   'lifeos.goals'    → db.goals
 *   'lifeos.journal'  → db.journal
 *   'lifeos.library'  → db.library
 *   'lifeos.mood'     → db.mood
 *   'lifeos.focus'    → db.focus
 *   'lifeos.review'   → db.review
 *   'lifeos.inbox'    → db.inbox
 */
const ENTITY_KEY_MAP: Record<string, EntityName> = {
  'lifeos.tasks': 'task',
  'lifeos.habits': 'habit',
  'lifeos.goals': 'goal',
  'lifeos.journal': 'journal',
  'lifeos.library': 'library',
  'lifeos.mood': 'mood',
  'lifeos.focus': 'focus',
  'lifeos.review': 'review',
  'lifeos.inbox': 'inbox',
}

function getTableForKey(key: string): AnyTable | null {
  const entity = ENTITY_KEY_MAP[key]
  if (!entity) return null
  const map: Record<EntityName, AnyTable> = {
    task: db.table('tasks'),
    habit: db.table('habits'),
    goal: db.table('goals'),
    journal: db.table('journal'),
    library: db.table('library'),
    mood: db.table('mood'),
    focus: db.table('focus'),
    review: db.table('review'),
    profile: db.table('profile'),
    inbox: db.table('inbox'),
    recurring: db.table('recurring'),
  }
  return map[entity]
}

function getEntityForKey(key: string): EntityName | null {
  return ENTITY_KEY_MAP[key] || null
}

/**
 * A sync-capable version of items that ensures string IDs and timestamps.
 */
function normalizeItem(item: any, entityName: EntityName): any {
  return {
    ...item,
    id: ensureStringId(item.id),
    createdAt: item.createdAt || Date.now(),
    updatedAt: item.updatedAt || Date.now(),
    deletedAt: item.deletedAt || null,
  }
}

/**
 * applyCollectionChanges — the diff+record core of useSyncedState, extracted so
 * it can be exercised (and unit-tested) without a React renderer.
 *
 * Given the previous and next states of a synced collection, it:
 *   1. writes new/changed items to IndexedDB (normalized ids/timestamps)
 *   2. records create/update operations (with field-level deltas) in the
 *      operation log so other devices receive the change
 *   3. records delete operations + removes rows for items that disappeared
 */
export async function applyCollectionChanges(
  table: AnyTable,
  entityName: EntityName,
  prev: Array<{ id: any }>,
  next: Array<{ id: any }>,
  label: string = 'collection',
): Promise<void> {
  // Map keys use the CANONICAL id — mixed formats (numeric vs 'id-…')
  // must produce an UPDATE, never a phantom delete+create
  const prevStateMap = new Map(prev.map((item: any) => [ensureStringId(item.id), item]))
  const nextStateMap = new Map(next.map((item: any) => [ensureStringId(item.id), item]))
  const deviceId = getSyncState().deviceId
  setDeviceId(deviceId)

  // Finds creates, updates, and deletes
  try {
    // New items (in next but not in prev)
    for (const [cid, item] of nextStateMap) {
      if (!prevStateMap.has(cid)) {
        const normalized = { ...normalizeItem(item, entityName), id: cid }
        await table.put(normalized)
        try { await recordCreate(entityName, normalized.id, normalized) } catch { /* sync may not be initialized yet */ }
      }
    }

    // Updated items (in both, but different)
    for (const [cid, nextItem] of nextStateMap) {
      const prevItem = prevStateMap.get(cid)
      if (prevItem && JSON.stringify(prevItem) !== JSON.stringify(nextItem)) {
        const normalized = { ...normalizeItem(nextItem, entityName), id: cid }
        await table.put(normalized)
        // Compute field changes
        const fieldChanges: Record<string, unknown> = {}
        for (const field of Object.keys(nextItem)) {
          if (JSON.stringify((prevItem as any)[field]) !== JSON.stringify((nextItem as any)[field])) {
            fieldChanges[field] = (nextItem as any)[field]
          }
        }
        try { await recordUpdate(entityName, normalized.id, normalized, fieldChanges) } catch { /* ignore */ }
      }
    }

    // Deleted items (in prev but not in next)
    for (const [cid, item] of prevStateMap) {
      if (!nextStateMap.has(cid)) {
        try { await recordDelete(entityName, cid) } catch { /* ignore */ }
        // Soft delete in IndexedDB (canonical id AND any legacy-format row)
        try { await table.delete(cid) } catch { /* ignore */ }
        try { await table.delete(String((item as any).id)) } catch { /* ignore */ }
      }
    }
  } catch (err) {
    console.error(`[SyncedState] Failed to sync ${label}:`, err)
  }
}

/**
 * Synced version of usePersistedState.
 * Reads from IndexedDB first, falls back to localStorage.
 * Writes to both.
 *
 * LIVE CROSS-INSTANCE SYNC: multiple components can mount the same key
 * (e.g. the Dashboard habits widget + the Habits page). Every write
 * broadcasts a window event; other instances of the SAME key re-read
 * localStorage instantly — so the widget and the page always agree.
 */
const stateEvent = (key: string) => `lifeos:synced-state:${key}`

export function useSyncedState<T extends { id: any }[]>(
  key: string,
  initial: T,
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const table = getTableForKey(key)
  const entityName = getEntityForKey(key)
  const instanceIdRef = useRef(`inst-${Math.random().toString(36).slice(2)}-${Date.now()}`)
  const [state, setState] = useState<T>(() => {
    // Initial state will be loaded from IndexedDB async
    // For now, use localStorage or initial
    try {
      const raw = localStorage.getItem(key)
      if (raw != null) {
        const parsed = JSON.parse(raw) as any[]
        // Deduplicate ONLY by canonical normalized ID — records with the same
        // title are legitimate (two tasks can share a name).
        // SMART DEDUPE: when two rows collapse to one canonical id (e.g. the
        // legacy '1719…' vs canonical 'id-1719…' pair), keep the RICHER row —
        // more history fields wins; ties go to the later updatedAt.
        const byId = new Map<string, any>()
        for (const item of parsed) {
          const nid = ensureStringId(item.id)
          const prev = byId.get(nid)
          if (!prev) { byId.set(nid, item); continue }
          const pHist = Object.keys(prev.history ?? {}).length
          const nHist = Object.keys(item.history ?? {}).length
          const winner =
            nHist !== pHist ? (nHist > pHist ? item : prev)
            : ((item.updatedAt ?? 0) >= (prev.updatedAt ?? 0) ? item : prev)
          byId.set(nid, { ...winner, id: nid })
        }
        const deduped = [...byId.values()]
        // Write back clean data to localStorage
        if (deduped.length < parsed.length) {
          try { localStorage.setItem(key, JSON.stringify(deduped)) } catch {}
        }
        return deduped as T
      }
    } catch { /* ignore */ }
    return initial
  })

  const loaded = useRef(false)
  const prevStateRef = useRef<T>(state)

  // ── Live cross-instance sync (same tab) ─────────────────────────────────────
  // When another hook instance with the same key writes, re-read localStorage.
  // (The writer skips its own event via the instance id.)
  useEffect(() => {
    const onExternal = (e: Event) => {
      const detail = (e as CustomEvent).detail as { from?: string }
      if (detail?.from === instanceIdRef.current) return
      try {
        const raw = localStorage.getItem(key)
        if (raw == null) return
        const parsed = JSON.parse(raw) as any[]
        setState(prev => {
          // Ignore identical content — avoids render loops
          if (JSON.stringify(prev) === JSON.stringify(parsed)) return prev
          prevStateRef.current = parsed as T
          return parsed as T
        })
      } catch { /* ignore */ }
    }
    window.addEventListener(stateEvent(key), onExternal)
    return () => window.removeEventListener(stateEvent(key), onExternal)
  }, [key])

  // Load from IndexedDB on mount (async, overrides localStorage)
  useEffect(() => {
    if (!table || !entityName) return
    ;(async () => {
      try {
        const all = await table.toArray()
        // Deduplicate ONLY by canonical normalized ID — never by title.
        // SMART DEDUPE (self-healing): rows that collapse to one canonical id
        // (legacy '1719…' vs canonical 'id-1719…') are merged — the richer row
        // (more history / newer updatedAt) survives, the loser is deleted.
        const byId = new Map<string, any>()
        const duplicates: any[] = []
        for (const e of all) {
          if (e.deletedAt) continue
          const nid = ensureStringId(e.id)
          const prev = byId.get(nid)
          if (!prev) { byId.set(nid, e); continue }
          const pHist = Object.keys(prev.history ?? {}).length
          const nHist = Object.keys(e.history ?? {}).length
          let winner: any
          if (nHist !== pHist) winner = nHist > pHist ? e : prev
          else winner = (e.updatedAt ?? 0) >= (prev.updatedAt ?? 0) ? e : prev
          const loser = winner === e ? prev : e
          byId.set(nid, winner)
          duplicates.push(loser)
        }
        const active = [...byId.values()]
        // Remove duplicate rows from IndexedDB permanently
        if (duplicates.length > 0) {
          for (const dup of duplicates) {
            try { await table.delete(dup.id) } catch {}
          }
        }
        if (active.length === 0) {
          // Check if there's localStorage data to migrate
          const raw = localStorage.getItem(key)
          if (raw) {
            const items = JSON.parse(raw) as any[]
            if (items.length > 0) {
              // Migrate items to IndexedDB
              for (const item of items) {
                const normalized = normalizeItem(item, entityName)
                await table.put(normalized)
                // Record creation operation
                try {
                  await recordCreate(entityName, normalized.id, normalized)
                } catch { /* sync may not be initialized yet */ }
              }
              // Deduplicate by normalized ID before migration
              const idSeen = new Set<string>()
              const uniqueItems = items.filter((item: any) => {
                const nid = ensureStringId(item.id)
                if (idSeen.has(nid)) return false
                idSeen.add(nid)
                return true
              })
              const normalizedItems = uniqueItems.map((item: any) => normalizeItem(item, entityName)) as T
              setState(normalizedItems)
              loaded.current = true
              prevStateRef.current = normalizedItems
              return
            }
          }
          // Empty IndexedDB — use initial
          // Load is COMPLETE with a genuinely empty state: enable IDB writes so
          // the FIRST-ever record of this collection reaches IndexedDB + op log
          loaded.current = true
        } else {
          // Normalize: ensure done matches history[today] for habits
          const normalized = key === 'lifeos.habits' ? (active as any[]).map((h: any) => {
            const today = new Date().toISOString().split('T')[0]
            const histDone = (h.history ?? {})[today] ?? false
            return { ...h, done: histDone, history: h.history ?? {} }
          }) as T : active as T
          setState(normalized)
          loaded.current = true
          prevStateRef.current = normalized
        }
      } catch (err) {
        console.error(`[SyncedState] Failed to load ${key} from IndexedDB:`, err)
      }
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Persist changes to both IndexedDB and localStorage
  // ❗ تابع updater هرگز داخل setState اجرا نمی‌شود — React ممکن است updater
  // را در فاز رندر صدا بزند و اثرجانبی داخل آن (نوشتن LS + dispatch ایونت)
  // به setState در فاز رندر برای نمونه‌های دیگر همان کلید می‌انجامد
  // («Cannot update a component while rendering»). محاسبه از ref و setState
  // با مقدار آماده = همه‌ی اثرها خارج از رندر، همیشه.
  const setSyncedState: React.Dispatch<React.SetStateAction<T>> = useCallback((updater) => {
    const prev = prevStateRef.current
    const next = typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater
    prevStateRef.current = next
    setState(next)

    // Write to localStorage (backward compat)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch { /* ignore */ }

    // Broadcast to other hook instances with the same key (same tab)
    try {
      window.dispatchEvent(new CustomEvent(stateEvent(key), { detail: { from: instanceIdRef.current } }))
    } catch { /* ignore */ }

    // Write to IndexedDB + record operations
    if (table && entityName && loaded.current) {
      void applyCollectionChanges(table, entityName, prev as Array<{ id: any }>, next as Array<{ id: any }>, key)
    }
  }, [key, table, entityName])

  return [state, setSyncedState]
}

/**
 * Simple synced state for non-collection data (settings, profile, etc.)
 * These are stored in a dedicated IndexedDB table as a single document.
 */
export function useSyncedDoc<T>(
  key: string,
  initial: T,
): [T, (patch: Partial<T> | ((prev: T) => T)) => void] {
  const [state, setState] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      if (raw != null) return JSON.parse(raw) as T
    } catch { /* ignore */ }
    return initial
  })

  // Persist to localStorage on change
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state))
    } catch { /* ignore */ }
  }, [key, state])

  const update = useCallback((patch: Partial<T> | ((prev: T) => T)) => {
    setState(prev => {
      const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch }
      return next
    })
  }, [])

  return [state, update]
}
