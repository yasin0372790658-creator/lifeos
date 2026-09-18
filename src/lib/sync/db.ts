// ═══════════════════════════════════════════════════════════════════════════════
// LifeOS Database — IndexedDB via Dexie.js
// Local Source of Truth. All entity data lives here.
// ═══════════════════════════════════════════════════════════════════════════════

import Dexie from 'dexie'

// ─── Entity Types ─────────────────────────────────────────────────────────────

export interface Task {
  id: string; title: string; done: boolean; priority: 'high' | 'med' | 'low'
  project: string; due: string; energy: 1 | 2 | 3; status: 'todo' | 'doing' | 'done'
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface Habit {
  id: string; title: string; done: boolean; icon: string; target: string
  streak: number; value: number
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface Goal {
  id: string; title: string; progress: number; done: boolean
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface JournalEntry {
  id: string; content: string; tags: string[]
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface LibraryItem {
  id: string; title: string; type: 'book' | 'film' | 'series' | 'article'
  author: string; status: 'reading' | 'watching' | 'done' | 'wishlist'
  progress: number; rating: number; notes: string
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface MoodEntry {
  id: string; date: string; mood: number; energy: number; note: string
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface FocusSession {
  id: string; duration: number; type: 'pomodoro' | 'deep' | 'break'
  completed: boolean
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface ReviewEntry {
  id: string; period: 'weekly' | 'monthly'; content: string
  weekStart?: string; monthStart?: string
  createdAt: number; updatedAt: number; deletedAt: number | null
}

export interface InboxItem {
  id: string; text: string; type: 'task' | 'note' | 'link' | 'voice' | 'file'
  createdAt: number; deletedAt: number | null
}

export type EntityName = 'task' | 'habit' | 'goal' | 'journal' | 'library' | 'mood' | 'focus' | 'review' | 'inbox' | 'recurring' | 'profile'// ─── Database ─────────────────────────────────────────────────────────────────

const db = new Dexie('lifeos')
db.version(1).stores({
  tasks:    'id, done, project, due, deletedAt, updatedAt',
  habits:   'id, done, deletedAt, updatedAt',
  goals:    'id, done, deletedAt, updatedAt',
  journal:  'id, deletedAt, updatedAt',
  library:  'id, type, status, deletedAt, updatedAt',
  mood:     'id, date, deletedAt, updatedAt',
  focus:    'id, type, completed, deletedAt, updatedAt',
  review:   'id, period, deletedAt, updatedAt',
  inbox:    'id, type, deletedAt, createdAt',
})
// v2 — additive: الگوهای تسک‌های تکراری هم وارد چرخه‌ی sync می‌شوند
// (بخش کارها: تسک‌های تکراری تا امروز فقط در localStorage بودند)
db.version(2).stores({
  tasks:     'id, done, project, due, deletedAt, updatedAt',
  habits:    'id, done, deletedAt, updatedAt',
  goals:     'id, done, deletedAt, updatedAt',
  journal:   'id, deletedAt, updatedAt',
  library:   'id, type, status, deletedAt, updatedAt',
  mood:      'id, date, deletedAt, updatedAt',
  focus:     'id, type, completed, deletedAt, updatedAt',
  review:    'id, period, deletedAt, updatedAt',
  inbox:     'id, type, deletedAt, createdAt',
  recurring: 'id, deletedAt, updatedAt',
})
// v3 — additive: پروفایل کاربر (آواتار، شغل، بیو، تولد و…) هم وارد چرخه‌ی sync می‌شود
// (یک ردیف با شناسه‌ی ثابت 'me' — نه مجموعه)
db.version(3).stores({
  tasks:     'id, done, project, due, deletedAt, updatedAt',
  habits:    'id, done, deletedAt, updatedAt',
  goals:     'id, done, deletedAt, updatedAt',
  journal:   'id, deletedAt, updatedAt',
  library:   'id, type, status, deletedAt, updatedAt',
  mood:      'id, date, deletedAt, updatedAt',
  focus:     'id, type, completed, deletedAt, updatedAt',
  review:    'id, period, deletedAt, updatedAt',
  inbox:     'id, type, deletedAt, createdAt',
  recurring: 'id, deletedAt, updatedAt',
  profile:   'id, deletedAt, updatedAt',
})

export { db }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function now() { return Date.now() }

export function generateId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/**
 * Canonical ID normalization — THE single source of truth for entity ids.
 * BUG FIX: localStorage→IDB migration used bare `id.toString()` while
 * useSyncedState used `id-<n>` → the SAME habit existed under two different
 * primary keys (duplicate rows: one stale, one live). Every writer must go
 * through this function so numeric ids always map to ONE canonical key.
 */
export function ensureStringId(id: any): string {
  if (id == null || id === '') return generateId()
  const s = String(id)
  if (/^id-\d+$/.test(s)) return s          // already canonical — idempotent
  if (/^\d+$/.test(s)) return `id-${s}`     // numeric (or numeric-string) → canonical prefix
  if (s.length >= 10) return s              // already a proper string id (uuid / prefixed)
  return `id-${s}`                          // short string → prefix it
}

export function nowMs() { return Date.now() }

// ─── Generic CRUD ─────────────────────────────────────────────────────────────

type AnyTable = Dexie.Table<any, string>

export async function createEntity(table: AnyTable, data: Record<string, any>): Promise<any> {
  const entity = { ...data, id: data.id || generateId(), createdAt: now(), updatedAt: now(), deletedAt: null }
  await table.add(entity)
  return entity
}

export async function updateEntity(table: AnyTable, id: string, patch: Record<string, any>): Promise<void> {
  await table.update(id, { ...patch, updatedAt: now() })
}

export async function softDelete(table: AnyTable, id: string): Promise<void> {
  await table.update(id, { deletedAt: now(), updatedAt: now() })
}

export async function getAllActive(table: AnyTable): Promise<any[]> {
  const all = await table.toArray()
  return all.filter((e: any) => !e.deletedAt)
}

// ─── Entity → Table mapping ──────────────────────────────────────────────────

export function getTableForEntity(entity: EntityName): AnyTable {
  const map: Record<EntityName, AnyTable> = {
    task: db.table('tasks'),
    habit: db.table('habits'),
    goal: db.table('goals'),
    journal: db.table('journal'),
    library: db.table('library'),
    mood: db.table('mood'),
    focus: db.table('focus'),
    review: db.table('review'),
    inbox: db.table('inbox'),
    recurring: db.table('recurring'),
    profile: db.table('profile'),
  }
  return map[entity]
}

// ─── Profile (single row, id='me') ────────────────────────────────────────────

/** شناسه‌ی ثابت ردیف پروفایل — هر دستگاه یک ردیف از خودش دارد */
export const PROFILE_ROW_ID = 'me'

/** خواندن ردیف پروفایل از IDB (اگر نباشد null) */
export async function getProfileRow(): Promise<any | null> {
  try { return await db.table('profile').get(PROFILE_ROW_ID) ?? null } catch { return null }
}

/** نوشتن ردیف پروفایل در IDB */
export async function putProfileRow(data: Record<string, any>): Promise<void> {
  await db.table('profile').put({ ...data, id: PROFILE_ROW_ID })
}

// ─── Migration from localStorage ──────────────────────────────────────────────

export async function migrateFromLocalStorage(): Promise<number> {
  const MIGRATION_KEY = 'lifeos.db.migrated'
  if (localStorage.getItem(MIGRATION_KEY)) return 0

  let count = 0

  // Tasks
  try {
    const raw = localStorage.getItem('lifeos.tasks')
    if (raw) {
      const items = JSON.parse(raw) as any[]
      for (const t of items) {
        await db.table('tasks').put({
          id: ensureStringId(t.id),
          title: t.title || '', done: t.done || false,
          priority: t.priority || 'low', project: t.project || '',
          due: t.due || '', energy: t.energy || 1,
          status: t.status || 'todo',
          createdAt: t.createdAt || now(), updatedAt: t.updatedAt || now(),
          deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  // Inbox
  try {
    const raw = localStorage.getItem('lifeos.inbox')
    if (raw) {
      const items = JSON.parse(raw) as any[]
      for (const item of items) {
        await db.table('inbox').put({
          id: ensureStringId(item.id),
          text: item.text || '', type: item.type || 'task',
          createdAt: item.createdAt || now(), deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  // Habits
  try {
    const raw = localStorage.getItem('lifeos.habits')
    if (raw) {
      const items = JSON.parse(raw) as any[]
      for (const h of items) {
        await db.table('habits').put({
          id: ensureStringId(h.id),
          title: h.title || '', done: h.done || false,
          icon: h.icon || '✨', target: h.target || '',
          streak: h.streak || 0, value: h.value || 0,
          createdAt: h.createdAt || now(), updatedAt: h.updatedAt || now(),
          deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  // Goals
  try {
    const raw = localStorage.getItem('lifeos.goals')
    if (raw) {
      const items = JSON.parse(raw) as any[]
      for (const g of items) {
        await db.table('goals').put({
          id: ensureStringId(g.id),
          title: g.title || '', progress: g.progress || 0,
          done: g.done || false,
          createdAt: g.createdAt || now(), updatedAt: g.updatedAt || now(),
          deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  // Journal — preserve the FULL note shape (title/folder/tags/versions/date)
  // so notes migrated to IndexedDB render identically to their localStorage form
  try {
    const raw = localStorage.getItem('lifeos.journal')
    if (raw) {
      const items = JSON.parse(raw) as any[]
      for (const j of items) {
        await db.table('journal').put({
          ...j,
          id: ensureStringId(j.id),
          content: j.content || '',
          tags: j.tags || [],
          versions: j.versions || [],
          folder: j.folder || '',
          date: j.date || '',
          createdAt: j.createdAt || now(), updatedAt: j.updatedAt || now(),
          deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  // Library — preserve the FULL book shape (totalPages/pagesRead/cover/review/genre/…)
  // so rich rows (incl. base64 covers) reach IndexedDB and can sync between devices.
  try {
    const raw = localStorage.getItem('lifeos.library')
    if (raw) {
      const items = JSON.parse(raw) as any[]
      for (const l of items) {
        await db.table('library').put({
          ...l,
          id: ensureStringId(l.id),
          title: l.title || '', type: l.type || 'book',
          author: l.author || '', status: l.status || 'wishlist',
          progress: l.progress || 0, rating: l.rating || 0,
          notes: l.notes || '',
          createdAt: l.createdAt || now(), updatedAt: l.updatedAt || now(),
          deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  // Recurring templates (بخش کارها) — native shape preserved; bookkeeping added
  try {
    const raw = localStorage.getItem('lifeos.recurring')
    if (raw) {
      const items = JSON.parse(raw) as any[]
      for (const r of items) {
        await db.table('recurring').put({
          ...r,
          id: ensureStringId(r.id),
          createdAt: r.createdAt || now(),
          updatedAt: r.updatedAt || r.createdAt || now(),
          deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  // Mood — lifeos.mood is an OBJECT MAP keyed by ISO date ({ '2026-08-31': {...} });
  // convert each value into a stable row. (Legacy array shape is also accepted.)
  try {
    const raw = localStorage.getItem('lifeos.mood')
    if (raw) {
      const parsed = JSON.parse(raw) as any
      const entries: any[] = Array.isArray(parsed)
        ? parsed
        : Object.entries(parsed || {}).map(([date, v]: [string, any]) => ({ date, ...v }))
      for (const m of entries) {
        const date = m.date || ''
        if (!date) continue
        await db.table('mood').put({
          id: m.id?.toString() || `mood-${date}`,
          date, mood: m.mood ?? 5, energy: m.energy ?? 5,
          note: m.note || '',
          createdAt: m.createdAt || now(), updatedAt: m.updatedAt || now(),
          deletedAt: null,
        })
        count++
      }
    }
  } catch { /* ignore */ }

  localStorage.setItem(MIGRATION_KEY, '1')
  return count
}

// ─── Library repair (داده‌های غنی کتاب‌ها) ────────────────────────────────────

/** localStorage key the Library page (now synced) reads from */
const LIBRARY_LS_KEY = 'lifeos.library'
const LIBRARY_REPAIR_KEY = 'lifeos.library.repaired.v1'

/**
 * Library repair — data-safety bridge for the Library→sync migration.
 *
 * History: the FIRST localStorage→IndexedDB migration (migrateFromLocalStorage)
 * ran before the Library page stored totalPages/pagesRead/cover/review/genre,
 * so existing installs have SPARSE rows in IndexedDB while localStorage still
 * holds the rich Book objects (with the base64 covers). The Library page now
 * hydrates from IndexedDB — without this repair, covers and page counts would
 * visually vanish.
 *
 * Runs once per install, before the Library page mounts:
 *   1. IDB row missing rich fields + a richer localStorage twin exists →
 *      copy the fields into IDB (no new sync op — not a user edit; every
 *      device runs the same repair from its own local data).
 *   2. IDB has rows localStorage lost (e.g. cleared LS / restored backup) →
 *      restore them into localStorage so the page shows AND syncs them.
 */
export async function repairLibraryFromIdb(): Promise<void> {
  if (localStorage.getItem(LIBRARY_REPAIR_KEY)) return
  try {
    const rows = await db.table('library').toArray()
    if (rows.length === 0) {
      localStorage.setItem(LIBRARY_REPAIR_KEY, '1')
      return
    }

    let lsArr: any[] = []
    try { lsArr = JSON.parse(localStorage.getItem(LIBRARY_LS_KEY) || '[]') as any[] } catch { lsArr = [] }

    const lsById = new Map<string, any>()
    for (const b of lsArr) lsById.set(ensureStringId(b.id), b)

    // 1) Enrich sparse IDB rows from their richer localStorage twins
    const RICH_FIELDS = ['totalPages', 'pagesRead', 'cover', 'review', 'genre', 'dateAdded', 'dateFinished', 'summary'] as const
    let enriched = false
    for (const row of rows) {
      const cid = ensureStringId(row.id)
      const twin = lsById.get(cid)
      if (!twin) continue
      const patch: Record<string, any> = {}
      for (const f of RICH_FIELDS) {
        if (row[f] === undefined && twin[f] !== undefined) patch[f] = twin[f]
      }
      if (Object.keys(patch).length > 0) {
        await db.table('library').update(cid, patch)
        enriched = true
      }
    }

    // 2) Restore IDB-only rows into localStorage (normalized to Book shape)
    const lsCids = new Set(lsArr.map((b: any) => ensureStringId(b.id)))
    const restored: any[] = []
    for (const row of rows) {
      if (row.deletedAt) continue
      const cid = ensureStringId(row.id)
      if (lsCids.has(cid)) continue
      restored.push({
        ...row,
        // Library page's Book.status is 'reading'|'done'|'planned' — map legacy
        // sync-era statuses so STATUS_META lookups can never crash the page.
        status: row.status === 'reading' || row.status === 'done' ? row.status : 'planned',
        totalPages: row.totalPages ?? 0,
        pagesRead: row.pagesRead ?? 0,
        cover: row.cover ?? '',
        review: row.review ?? row.notes ?? '',
        genre: row.genre ?? '',
        dateAdded: row.dateAdded ?? '',
      })
    }
    if (restored.length > 0) {
      localStorage.setItem(LIBRARY_LS_KEY, JSON.stringify([...lsArr, ...restored]))
    }

    localStorage.setItem(LIBRARY_REPAIR_KEY, '1')
    if (enriched || restored.length > 0) {
      console.info('[Sync] library repaired', { enriched, restored: restored.length })
    }
  } catch (e) {
    // Never break startup over a repair — the app still works from localStorage.
    console.warn('[Sync] library repair skipped:', e)
    try { localStorage.setItem(LIBRARY_REPAIR_KEY, '1') } catch { /* ignore */ }
  }
}

// ─── Deduplication (رفع رکوردهای تکراری) ────────────────────────────────────

/**
 * DEPRECATED — content-based dedupe (same title/text) was REMOVED because it
 * permanently deleted legitimate records (two tasks may share a title).
 * Dexie's primary key already prevents same-ID duplicates, so there is
 * nothing left to dedupe. Kept as a no-op for API compatibility.
 */
export async function dedupeEntities(): Promise<number> {
  return 0
}

// ─── Bulk export ──────────────────────────────────────────────────────────────

export async function exportAllEntities(): Promise<Record<EntityName, any[]>> {
  return {
    task:      (await db.table('tasks').toArray()).map(e => ({ ...e, entity: 'task' })),
    habit:     (await db.table('habits').toArray()).map(e => ({ ...e, entity: 'habit' })),
    goal:      (await db.table('goals').toArray()).map(e => ({ ...e, entity: 'goal' })),
    journal:   (await db.table('journal').toArray()).map(e => ({ ...e, entity: 'journal' })),
    library:   (await db.table('library').toArray()).map(e => ({ ...e, entity: 'library' })),
    mood:      (await db.table('mood').toArray()).map(e => ({ ...e, entity: 'mood' })),
    focus:     (await db.table('focus').toArray()).map(e => ({ ...e, entity: 'focus' })),
    review:    (await db.table('review').toArray()).map(e => ({ ...e, entity: 'review' })),
    inbox:     (await db.table('inbox').toArray()).map(e => ({ ...e, entity: 'inbox' })),
    recurring: (await db.table('recurring').toArray()).map(e => ({ ...e, entity: 'recurring' })),
    profile:   (await db.table('profile').toArray()).map(e => ({ ...e, entity: 'profile' })),
  }
}

