import { useMemo, useRef, useState } from 'react'
import { useSyncedState, ensureStringId } from '../lib/sync'
import { toPersianNum } from '../lib/shamsi'

// ─── Types ─────────────────────────────────────────────────────────────────────

type BookStatus = 'reading' | 'done' | 'planned'

interface Book {
  id: string
  title: string
  author: string
  totalPages?: number
  pagesRead?: number
  genre?: string
  rating?: number
  review?: string
  cover?: string
  status?: BookStatus
  dateAdded?: string
  dateFinished?: string
}

// Normalize old books that may lack new fields
function normalizeBook(b: Book): Book {
  return {
    ...b,
    totalPages: b.totalPages ?? 0,
    pagesRead: b.pagesRead ?? 0,
    genre: b.genre ?? '',
    rating: b.rating ?? 0,
    review: b.review ?? '',
    cover: b.cover ?? '',
    status: b.status ?? 'planned',
    dateAdded: b.dateAdded ?? '',
  }
}

const STATUS_META: Record<BookStatus, { label: string; color: string; icon: string }> = {
  reading: { label: 'در حال خواندن', color: '#6E9FFF', icon: '📖' },
  done: { label: 'خوانده‌شده', color: '#F2A65A', icon: '✅' },
  planned: { label: 'می‌خوانم', color: '#9488AC', icon: '📋' },
}

const GENRE_SUGGESTIONS = [
  'خودیاری', 'روانشناسی', 'فلسفه', 'تاریخ', 'علمی', 'اقتصادی',
  'ادبیات داستانی', 'ادبیات غیرداستانی', 'بیوگرافی', 'توسعه فردی',
  'کسب‌وکار', 'برنامه‌نویسی', 'هنر', 'سیاسی', 'مذهبی', 'ورزشی',
]

const SAMPLE_BOOKS: Book[] = [
  { id: '1', title: 'عادت‌های اتمی', author: 'James Clear', totalPages: 320, pagesRead: 180, genre: 'توسعه فردی', rating: 4, review: 'کتاب عالی درباره‌ی تغییر کوچک و سیستم‌سازی.', cover: '', status: 'reading', dateAdded: '2026-07-01' },
  { id: '2', title: 'Deep Work', author: 'Cal Newport', totalPages: 300, pagesRead: 0, genre: 'توسعه فردی', rating: 0, review: '', cover: '', status: 'planned', dateAdded: '2026-07-15' },
  { id: '3', title: 'چرا ملت‌ها شکست می‌خورند', author: 'Acemoglu & Robinson', totalPages: 544, pagesRead: 544, genre: 'اقتصادی', rating: 5, review: 'نگاه عمیق اقتصادی–سیاسی به توسعه و عقب‌ماندگی.', cover: '', status: 'done', dateAdded: '2026-04-01', dateFinished: '2026-06-15' },
  { id: '4', title: 'هنر شفاف اندیشیدن', author: 'Rolf Dobelli', totalPages: 320, pagesRead: 45, genre: 'روانشناسی', rating: 3, review: '', cover: '', status: 'reading', dateAdded: '2026-06-10' },
  { id: '5', title: 'Sapiens', author: 'Yuval Noah Harari', totalPages: 498, pagesRead: 498, genre: 'تاریخ', rating: 5, review: 'سفر انسان از غار تا فضا.', cover: '', status: 'done', dateAdded: '2026-01-10', dateFinished: '2026-03-20' },
  { id: '6', title: 'Atomic Habits (فارسی)', author: 'James Clear', totalPages: 280, pagesRead: 0, genre: 'خودیاری', rating: 0, review: '', cover: '', status: 'planned', dateAdded: '2026-08-01' },
]

// ─── Helpers ───────────────────────────────────────────────────────────────────

function compressImageToWebP(file: File, maxWidth = 200, quality = 0.6): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const reader = new FileReader()
    reader.onload = () => {
      img.onload = () => {
        const canvas = document.createElement('canvas')
        const ratio = Math.min(maxWidth / img.width, 1)
        canvas.width = img.width * ratio
        canvas.height = img.height * ratio
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/webp', quality))
      }
      img.onerror = reject
      img.src = reader.result as string
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function progressPct(pagesRead: number, totalPages: number): number {
  if (totalPages <= 0) return 0
  return Math.min(100, Math.round((pagesRead / totalPages) * 100))
}

// ─── Main Component ────────────────────────────────────────────────────────────

export default function Library() {
  // Synced collection — every add/edit/delete writes IndexedDB + the operation
  // log, so books (and their base64 covers) travel to other devices through
  // the same sync channels as tasks and habits.
  // نمونه‌های اولیه فقط روی نصب خالی نمایش داده می‌شوند (رفتار قبلی حفظ شده).
  const [books, setBooks] = useSyncedState<Book[]>(
    'lifeos.library',
    SAMPLE_BOOKS.map(b => ({ ...normalizeBook(b), id: ensureStringId(b.id) })),
  )
  const [statusFilter, setStatusFilter] = useState<BookStatus | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [editBook, setEditBook] = useState<Book | null>(null)
  const [adding, setAdding] = useState(false)
  const [viewMode, setViewMode] = useState<'list' | 'grid' | 'kanban'>(() => {
    try { return (localStorage.getItem('lifeos.library.view') as 'list' | 'grid' | 'kanban') || 'list' } catch { return 'list' }
  })
  const persistView = (v: 'list' | 'grid' | 'kanban') => { setViewMode(v); try { localStorage.setItem('lifeos.library.view', v) } catch {} }

  const updateBooks = (updater: (bs: Book[]) => Book[]) => {
    setBooks(prev => updater(prev))
  }

  const visible = useMemo(() => {
    // وضعیت مؤثر: totalPages=0 → همیشه planned
    const effStatus = (b: Book): BookStatus => (b.totalPages ?? 0) <= 0 ? 'planned' : (b.status ?? 'planned')
    let result = statusFilter === 'all' ? books : books.filter(b => effStatus(b) === statusFilter)
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase()
      result = result.filter(b =>
        b.title.toLowerCase().includes(q) ||
        (b.author ?? '').toLowerCase().includes(q) ||
        (b.genre ?? '').toLowerCase().includes(q)
      )
    }
    return result
  }, [books, statusFilter, searchQuery])

  const stats = useMemo(() => {
    const reading = books.filter(b => (b.totalPages ?? 0) > 0 && b.status === 'reading')
    const done = books.filter(b => (b.totalPages ?? 0) > 0 && b.status === 'done')
    const planned = books.filter(b => (b.totalPages ?? 0) <= 0 || b.status === 'planned')
    const totalPagesRead = books.reduce((s, b) => s + (b.pagesRead ?? 0), 0)
    const ratedBooks = books.filter(b => (b.rating ?? 0) > 0)
    const avgRating = ratedBooks.length > 0
      ? ratedBooks.reduce((s, b) => s + (b.rating ?? 0), 0) / ratedBooks.length
      : 0
    return { total: books.length, reading: reading.length, done: done.length, planned: planned.length, totalPagesRead, avgRating }
  }, [books])

  // Inline status cycle — also syncs progress bar
  const cycleStatus = (id: string) => {
    updateBooks(bs => bs.map(b => {
      if (b.id !== id) return b
      const tp = b.totalPages ?? 0
      // totalPages=0 → وضعیت همیشه planned (صفحه‌ای ثبت نشده)
      if (tp <= 0) return { ...b, status: 'planned' as BookStatus, pagesRead: 0 }
      const next: BookStatus = b.status === 'planned' ? 'reading' : b.status === 'reading' ? 'done' : 'planned'
      // Sync pagesRead with new status
      let pagesRead = b.pagesRead ?? 0
      if (next === 'done') pagesRead = tp
      else if (next === 'planned') pagesRead = 0
      else if (next === 'reading') pagesRead = Math.round(tp / 2)  // 50%
      return { ...b, status: next, pagesRead, dateFinished: next === 'done' ? new Date().toISOString().split('T')[0] : b.dateFinished }
    }))
  }

  // Inline pages update — also syncs status from progress
  const updatePages = (id: string, pages: number) => {
    updateBooks(bs => bs.map(b => {
      if (b.id !== id) return b
      const tp = b.totalPages ?? 0
      // totalPages=0 → وضعیت همیشه planned
      if (tp <= 0) return { ...b, pagesRead: 0, status: 'planned' as BookStatus }
      // اعتبارسنجی: pagesRead نباید از totalPages بیشتر باشد
      const clamped = Math.max(0, Math.min(pages, tp))
      // Derive status from progress
      let status: BookStatus
      if (clamped >= tp) status = 'done'
      else if (clamped <= 0) status = 'planned'
      else status = 'reading'
      return { ...b, pagesRead: clamped, status, dateFinished: status === 'done' ? new Date().toISOString().split('T')[0] : b.dateFinished }
    }))
  }

  // Inline rating
  const setRating = (id: string, rating: number) => {
    updateBooks(bs => bs.map(b => b.id === id ? { ...b, rating } : b))
  }

  return (
    <div style={{ padding: 'var(--page-pad) var(--page-pad) 48px', minHeight: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.03em' }}>
            📚 کتابخانه
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>
            {toPersianNum(stats.total)} کتاب · {toPersianNum(stats.done)} خوانده‌شده · {toPersianNum(stats.totalPagesRead)} صفحه خوانده‌شده
          </p>
        </div>
        <button
          onClick={() => { setAdding(true); setEditBook(null) }}
          style={{
            background: '#F2A65A', color: '#241B3A', border: 'none',
            borderRadius: 12, padding: '10px 20px', fontSize: 14, fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 8px rgba(242,166,90,0.35)',
          }}
        >
          + کتاب جدید
        </button>
      </div>
      <div className="synapse-line" style={{ height: 2.5, width: 140, borderRadius: 99, marginBottom: 16 }} />

      {/* Toolbar: search + filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="🔍 جستجو..."
          style={{
            width: 200, padding: '7px 12px', borderRadius: 9, border: '1px solid var(--border)',
            background: 'var(--bg-elevated)', fontSize: 12, color: 'var(--text-primary)',
            outline: 'none', fontFamily: 'inherit',
          }}
        />
        <div style={{ width: 1, height: 20, background: 'var(--border)' }} />
        {(['all', 'reading', 'done', 'planned'] as const).map(s => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            style={{
              padding: '5px 12px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5,
              border: `1.5px solid ${statusFilter === s ? (s === 'all' ? '#4B3F72' : STATUS_META[s].color) : 'var(--border)'}`,
              background: statusFilter === s ? (s === 'all' ? '#4B3F72' : STATUS_META[s].color) : 'transparent',
              color: statusFilter === s ? 'white' : 'var(--text-secondary)',
              transition: 'all 0.12s',
            }}
          >
            {s === 'all' ? 'همه' : `${STATUS_META[s].icon} ${STATUS_META[s].label}`}
          </button>
        ))}
        <span style={{ marginRight: 'auto', fontSize: 11, color: 'var(--text-muted)' }}>
          {toPersianNum(visible.length)} کتاب
        </span>
        <div style={{ display: 'inline-flex', gap: 0, background: 'var(--bg-hover)', padding: '3px', borderRadius: 10, border: '1px solid var(--border)' }}>
          {([
            ['list', 'لیست', 'list-icon'] as const,
            ['grid', 'کارتی', 'grid-icon'] as const,
            ['kanban', 'کانبان', 'kanban-icon'] as const,
          ]).map(([mode, label]) => (
            <button key={mode} onClick={() => persistView(mode)} style={{
              padding: '5px 12px', borderRadius: 7, border: 'none', cursor: 'pointer',
              background: viewMode === mode ? '#4B3F72' : 'transparent',
              color: viewMode === mode ? '#fff' : 'var(--text-muted)',
              fontSize: 13, fontWeight: viewMode === mode ? 700 : 400, transition: 'all 0.2s ease',
              display: 'flex', alignItems: 'center', gap: 4, letterSpacing: -0.2,
            }}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                {mode === 'list' && <><line x1="2" y1="3" x2="14" y2="3"/><line x1="2" y1="8" x2="14" y2="8"/><line x1="2" y1="13" x2="14" y2="13"/></>}
                {mode === 'grid' && <><rect x="1" y="1" width="6" height="6" rx="1.2"/><rect x="9" y="1" width="6" height="6" rx="1.2"/><rect x="1" y="9" width="6" height="6" rx="1.2"/><rect x="9" y="9" width="6" height="6" rx="1.2"/></>}
                {mode === 'kanban' && <><rect x="1" y="2" width="4" height="12" rx="1"/><rect x="6" y="5" width="4" height="9" rx="1"/><rect x="11" y="3" width="4" height="11" rx="1"/></>}
              </svg>
              <span style={{ fontSize: 11 }}>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Add modal */}
      {adding && (
        <AddModal
          onSave={data => {
            updateBooks(bs => [{ id: ensureStringId(Date.now()), ...data, dateAdded: new Date().toISOString().split('T')[0] }, ...bs])
            setAdding(false)
          }}
          onClose={() => setAdding(false)}
        />
      )}

      {/* Kanban view — drag & drop */}
      {visible.length > 0 && viewMode === 'kanban' && (
        <KanbanView books={visible} onStatusChange={(id, newStatus) => {
          updateBooks(bs => bs.map(b => {
            if (b.id !== id) return b
            const tp = b.totalPages ?? 0
            // totalPages=0 → وضعیت همیشه planned
            if (tp <= 0) return { ...b, status: 'planned' as BookStatus, pagesRead: 0 }
            let pagesRead = b.pagesRead ?? 0
            if (newStatus === 'done') pagesRead = tp
            else if (newStatus === 'planned') pagesRead = 0
            else if (newStatus === 'reading') pagesRead = Math.round(tp / 2)
            return { ...b, status: newStatus, pagesRead, dateFinished: newStatus === 'done' ? new Date().toISOString().split('T')[0] : b.dateFinished }
          }))
        }} />
      )}

      {/* Table header (list only) */}
      {viewMode === 'list' && (
        <div style={{
          display: 'grid', gridTemplateColumns: '44px 1fr 100px 80px 180px 60px',
          gap: 8, padding: '8px 12px', fontSize: 10.5, fontWeight: 700,
          color: 'var(--text-muted)', borderBottom: '2px solid var(--border)',
          alignItems: 'center', direction: 'rtl',
        }}>
          <div>جلد</div>
          <div>عنوان / نویسنده</div>
          <div>ژانر</div>
          <div>وضعیت</div>
          <div style={{ textAlign: 'center' }}>پیشرفت</div>
          <div>نمره</div>
        </div>
      )}

      {/* Empty state */}
      {visible.length === 0 && (
        <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-muted)', fontSize: 14 }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>📚</div>
          {statusFilter === 'all' && !searchQuery ? 'هنوز کتابی اضافه نکردید.' : 'کتابی پیدا نشد.'}
          <div style={{ marginTop: 10 }}>
            <button onClick={() => setAdding(true)} style={{
              padding: '7px 18px', borderRadius: 10, border: 'none',
              background: '#F2A65A', color: '#241B3A', fontSize: 12, fontWeight: 700,
              cursor: 'pointer', fontFamily: 'inherit',
            }}>+ اولین کتاب</button>
          </div>
        </div>
      )}

      {/* LIST view */}
      {visible.length > 0 && viewMode === 'list' && (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {visible.map(book => (
            <BookRow
              key={book.id}
              book={book}
              onCycleStatus={() => cycleStatus(book.id)}
              onPagesChange={p => updatePages(book.id, p)}
              onRate={r => setRating(book.id, r)}
              onDoubleClick={() => { setEditBook(book); setAdding(false) }}
            />
          ))}
        </div>
      )}

      {/* GRID view */}
      {visible.length > 0 && viewMode === 'grid' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14 }}>
          {visible.map(book => (
            <GridCard
              key={book.id}
              book={book}
              onCycleStatus={() => cycleStatus(book.id)}
              onRate={r => setRating(book.id, r)}
              onPagesChange={p => updatePages(book.id, p)}
              onDoubleClick={() => { setEditBook(book); setAdding(false) }}
            />
          ))}
        </div>
      )}

      {/* Edit modal (double-click) */}
      {editBook && (
        <EditModal
          book={editBook}
          onSave={data => {
            updateBooks(bs => bs.map(b => b.id === editBook.id ? { ...b, ...data } : b))
            setEditBook(null)
          }}
          onDelete={() => {
            updateBooks(bs => bs.filter(b => b.id !== editBook.id))
            setEditBook(null)
          }}
          onClose={() => setEditBook(null)}
        />
      )}
    </div>
  )
}

// ─── Kanban with HTML5 Drag & Drop ─────────────────────────────────────────────

function KanbanView({ books, onStatusChange }: {
  books: Book[]
  onStatusChange: (id: string, status: BookStatus) => void
}) {
  const [dragOverCol, setDragOverCol] = useState<BookStatus | null>(null)

  const handleDragStart = (e: React.DragEvent, bookId: string) => {
    e.dataTransfer.setData('text/plain', String(bookId))
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragOver = (e: React.DragEvent, status: BookStatus) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOverCol(status)
  }

  const handleDrop = (e: React.DragEvent, targetStatus: BookStatus) => {
    e.preventDefault()
    const bookId = e.dataTransfer.getData('text/plain')
    if (bookId) onStatusChange(bookId, targetStatus)
    setDragOverCol(null)
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
      {(['planned', 'reading', 'done'] as const).map(status => {
        const sm = STATUS_META[status]
        const colBooks = books.filter(b => ((b.totalPages ?? 0) <= 0 ? 'planned' : (b.status ?? 'planned')) === status)
        const isOver = dragOverCol === status
        return (
          <div key={status} onDragOver={e => handleDragOver(e, status)} onDrop={e => handleDrop(e, status)} onDragLeave={() => setDragOverCol(null)}
            style={{ background: isOver ? `${sm.color}12` : 'var(--bg-hover)', borderRadius: 14, padding: '14px 12px', minHeight: 200,
              border: isOver ? `2px dashed ${sm.color}` : '1px solid var(--border)', transition: 'all 0.15s' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: sm.color }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>{sm.label}</span>
              <span style={{ fontSize: 10, background: `${sm.color}20`, color: sm.color, borderRadius: 99, padding: '1px 6px', fontWeight: 700, marginRight: 'auto' }}>{toPersianNum(colBooks.length)}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {colBooks.map(book => (
                <div key={book.id} draggable onDragStart={e => handleDragStart(e, book.id)}
                  style={{ background: 'var(--bg-elevated)', borderRadius: 10, padding: '10px 12px',
                    border: '1px solid var(--border)', cursor: 'grab', transition: 'all 0.12s', userSelect: 'none' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = sm.color + '40'; (e.currentTarget as HTMLElement).style.cursor = 'grab' }}
                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4, lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{book.title}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>✍️ {book.author}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {book.genre && <span style={{ fontSize: 9, color: 'var(--accent-ink)', background: 'var(--accent-soft)', borderRadius: 99, padding: '1px 7px' }}>{book.genre}</span>}
                    <div style={{ display: 'flex', gap: 1, marginRight: 'auto' }}>
                      {[1, 2, 3, 4, 5].map(v => <span key={v} style={{ fontSize: 9, color: v <= (book.rating ?? 0) ? '#F2A65A' : 'var(--border)' }}>★</span>)}
                    </div>
                  </div>
                  {(book.totalPages ?? 0) > 0 && (
                    <div style={{ marginTop: 4 }}>
                      <div style={{ height: 3, background: 'var(--border)', borderRadius: 99, overflow: 'hidden' }}>
                        <div style={{ height: '100%', borderRadius: 99, width: `${progressPct((book.pagesRead ?? 0), (book.totalPages ?? 0))}%`, background: progressPct((book.pagesRead ?? 0), (book.totalPages ?? 0)) >= 100 ? '#F2A65A' : '#6E9FFF' }} />
                      </div>
                      <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 2 }}>{toPersianNum((book.pagesRead ?? 0))}/{toPersianNum((book.totalPages ?? 0))}</div>
                    </div>
                  )}
                </div>
              ))}
              {colBooks.length === 0 && <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text-muted)', fontSize: 11 }}>خالی — بکشید و رها کنید</div>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ─── Add Modal (same style as edit) ────────────────────────────────────────────

function AddModal({ onSave, onClose }: {
  onSave: (data: Omit<Book, 'id' | 'dateAdded'>) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [totalPages, setTotalPages] = useState(0)
  const [genre, setGenre] = useState('')
  const [cover, setCover] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const handleCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try { setCover(await compressImageToWebP(file, 300, 0.7)) } catch { /* ignore */ }
  }

  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 100, backdropFilter: 'blur(2px)' }} />
      <div style={{
        position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
        width: 520, maxWidth: '92vw', maxHeight: '85vh', overflow: 'auto',
        background: 'var(--bg-elevated)', borderRadius: 18, border: '1px solid var(--border)',
        boxShadow: '0 20px 60px rgba(0,0,0,0.3)', zIndex: 101, padding: '24px 28px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>📖 کتاب جدید</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--text-muted)' }}>✕</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 16 }}>
          <div>
            <div onClick={() => fileRef.current?.click()} style={{
              width: '100%', aspectRatio: '2/3', borderRadius: 10, cursor: 'pointer',
              background: cover ? `url(${cover}) center/cover` : 'var(--bg-hover)',
              border: '2px dashed var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 24, color: 'var(--text-muted)', overflow: 'hidden',
            }}>{!cover && '📷'}</div>
            <input ref={fileRef} type="file" accept="image/*" onChange={handleCover} style={{ display: 'none' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div><label style={lbl}>عنوان *</label><input autoFocus value={title} onChange={e => setTitle(e.target.value)} style={inp} /></div>
            <div><label style={lbl}>نویسنده</label><input value={author} onChange={e => setAuthor(e.target.value)} style={inp} /></div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1 }}><label style={lbl}>ژانر</label><input value={genre} onChange={e => setGenre(e.target.value)} list="genre-list-add" style={inp} /><datalist id="genre-list-add">{GENRE_SUGGESTIONS.map(g => <option key={g} value={g} />)}</datalist></div>
              <div style={{ flex: 1 }}><label style={lbl}>کل صفحات</label><input type="number" min={1} value={totalPages || ''} onChange={e => setTotalPages(parseInt(e.target.value) || 0)} style={inp} /></div>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 18, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={{ padding: '7px 14px', borderRadius: 9, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>انصراف</button>
          <button onClick={() => {
            if (!title.trim()) return
            onSave({ title: title.trim(), author: author.trim() || '—', totalPages: Math.max(1, totalPages), pagesRead: 0, genre: genre.trim(), rating: 0, review: '', cover, status: 'planned' })
          }} disabled={!title.trim()} style={{ padding: '7px 18px', borderRadius: 9, border: 'none', background: title.trim() ? '#F2A65A' : 'var(--border)', color: title.trim() ? '#241B3A' : 'var(--text-muted)', fontSize: 11, fontWeight: 700, cursor: title.trim() ? 'pointer' : 'not-allowed', fontFamily: 'inherit' }}>افزودن</button>
        </div>
      </div>
    </>
  )
}

// ─── Book Row (compact, table-like) ────────────────────────────────────────────

function BookRow({ book, onCycleStatus, onPagesChange, onRate, onDoubleClick }: {
  book: Book
  onCycleStatus: () => void
  onPagesChange: (pages: number) => void
  onRate: (rating: number) => void
  onDoubleClick: () => void
}) {
  const effSt = (book.totalPages ?? 0) <= 0 ? 'planned' : (book.status ?? 'planned')
  const sm = STATUS_META[effSt]
  const pct = progressPct(book.pagesRead ?? 0, book.totalPages ?? 0)
  const [editingPages, setEditingPages] = useState(false)
  const [tempPages, setTempPages] = useState(book.pagesRead ?? 0)

  return (
    <div
      onDoubleClick={onDoubleClick}
      style={{
        display: 'grid', gridTemplateColumns: '44px 1fr 100px 80px 180px 60px',
        gap: 8, padding: '8px 12px', alignItems: 'center',
        borderBottom: '1px solid var(--border)', direction: 'rtl',
        cursor: 'pointer', transition: 'background 0.12s',
      }}
      onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'}
      onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}
    >
      {/* Cover thumbnail */}
      <div style={{
        width: 36, height: 50, borderRadius: 6, flexShrink: 0,
        background: book.cover ? `url(${book.cover}) center/cover` : `linear-gradient(135deg, ${sm.color}18, ${sm.color}08)`,
        border: `1px solid ${sm.color}30`,
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14,
      }}>
        {!book.cover && <span style={{ opacity: 0.4 }}>📖</span>}
      </div>

      {/* Title + Author + review preview */}
      <div style={{ minWidth: 0 }}>
        <div style={{
          fontSize: 13, fontWeight: 700, color: 'var(--text-primary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          textDecoration: book.status === 'done' ? 'none' : 'none',
        }}>
          {book.title}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 1 }}>
          {book.author}
          {book.review && <span style={{ marginRight: 6, opacity: 0.5 }}>📝</span>}
        </div>
      </div>

      {/* Genre */}
      <div>
        {book.genre && (
          <span style={{
            fontSize: 9.5, fontWeight: 600, color: 'var(--accent-ink)',
            background: 'var(--accent-soft)', borderRadius: 99,
            padding: '2px 8px', whiteSpace: 'nowrap',
          }}>
            {book.genre}
          </span>
        )}
      </div>

      {/* Status (click to cycle) */}
      <div onClick={e => { e.stopPropagation(); onCycleStatus() }}
        title="کلیک: تغییر وضعیت · دوبار کلیک: ویرایش کامل"
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: 10, fontWeight: 700, cursor: 'pointer',
          color: sm.color, background: `${sm.color}12`,
          border: `1px solid ${sm.color}30`, borderRadius: 99,
          padding: '3px 8px', whiteSpace: 'nowrap', transition: 'all 0.12s',
        }}
      >
        <span style={{ width: 5, height: 5, borderRadius: '50%', background: sm.color }} />
        {sm.label}
      </div>

      {/* Progress: slider + percentage */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, width: '100%' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="range" min={0} max={(book.totalPages ?? 0) || 1} value={book.pagesRead ?? 0}
            onChange={e => onPagesChange(parseInt(e.target.value))}
            style={{
              flex: 1, height: 6, appearance: 'none', WebkitAppearance: 'none',
              background: `linear-gradient(to left, ${pct >= 100 ? '#F2A65A' : '#6E9FFF'} ${pct}%, var(--border) ${pct}%)`,
              borderRadius: 99, outline: 'none', cursor: 'pointer',
            }}
            title={`${toPersianNum(book.pagesRead ?? 0)} از ${toPersianNum(book.totalPages ?? 0)} صفحه`}
          />
          <span className="tabular" style={{
            fontSize: 10, fontWeight: 700, color: pct >= 100 ? '#C07430' : '#4B6FCC',
            minWidth: 32, textAlign: 'center',
          }}>
            {toPersianNum(pct)}%
          </span>
        </div>
        <div style={{ fontSize: 9.5, color: 'var(--text-muted)', textAlign: 'center' }}>
          {toPersianNum(book.pagesRead ?? 0)} از {toPersianNum(book.totalPages ?? 0)} صفحه
        </div>
      </div>

      {/* Rating (inline) */}
      <div style={{ display: 'flex', gap: 1 }} onClick={e => e.stopPropagation()}>
        {[1, 2, 3, 4, 5].map(v => (
          <button
            key={v}
            onClick={() => onRate((book.rating ?? 0) === v ? 0 : v)}
            style={{
              width: 18, height: 18, borderRadius: 3, border: 'none', cursor: 'pointer',
              background: 'transparent', color: v <= (book.rating ?? 0) ? '#F2A65A' : 'var(--border)',
              fontSize: 11, padding: 0, transition: 'color 0.1s',
            }}
          >★</button>
        ))}
      </div>

    </div>
  )
}

// ─── Grid Card (compact, no big cover) ──────────────────────────────────────────

function GridCard({ book, onCycleStatus, onRate, onPagesChange, onDoubleClick }: {
  book: Book
  onCycleStatus: () => void
  onRate: (r: number) => void
  onPagesChange: (p: number) => void
  onDoubleClick: () => void
}) {
  const effSt2 = (book.totalPages ?? 0) <= 0 ? 'planned' : (book.status ?? 'planned')
  const sm = STATUS_META[effSt2]
  const pct = progressPct(book.pagesRead ?? 0, book.totalPages ?? 0)
  return (
    <div
      onDoubleClick={onDoubleClick}
      style={{
        background: 'var(--bg-elevated)', borderRadius: 14, border: '1px solid var(--border)',
        overflow: 'hidden', cursor: 'pointer', transition: 'all 0.15s',
        boxShadow: 'var(--shadow-sm)',
      }}
      onMouseEnter={e => {
        ;(e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)'
        ;(e.currentTarget as HTMLElement).style.boxShadow = 'var(--shadow)'
      }}
      onMouseLeave={e => {
        ;(e.currentTarget as HTMLElement).style.transform = 'translateY(0)'
        ;(e.currentTarget as HTMLElement).style.boxShadow = 'var(--shadow-sm)'
      }}
    >
      {/* Cover — proportional aspect ratio */}
      <div style={{
        position: 'relative', overflow: 'hidden', borderRadius: '14px 14px 0 0',
        background: book.cover
          ? `url(${book.cover}) center/cover`
          : `linear-gradient(135deg, ${sm.color}20, ${sm.color}06)`,
        aspectRatio: '3/4', display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {!book.cover && <span style={{ fontSize: 32, opacity: 0.15 }}>📖</span>}
        <div style={{ position: 'absolute', top: 8, right: 8, padding: '3px 10px', borderRadius: 99, background: sm.color, color: 'white', fontSize: 9, fontWeight: 700 }}>
          {sm.icon} {sm.label}
        </div>
      </div>
      <div style={{ padding: '12px 14px' }}>
        {/* Title + author */}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 3, lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {book.title}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 8 }}>
          ✍️ {book.author}
        </div>
        {/* Status + genre row */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span onClick={e => { e.stopPropagation(); onCycleStatus() }} style={{
            fontSize: 9.5, fontWeight: 700, color: sm.color, background: `${sm.color}12`,
            border: `1px solid ${sm.color}30`, borderRadius: 99, padding: '2px 8px', cursor: 'pointer',
          }}>{sm.icon} {sm.label}</span>
          {book.genre && <span style={{ fontSize: 9, color: 'var(--accent-ink)', background: 'var(--accent-soft)', borderRadius: 99, padding: '2px 7px' }}>{book.genre}</span>}
        </div>
        {/* Progress */}
        <div onClick={e => e.stopPropagation()}>
          <input
            type="range" min={0} max={(book.totalPages ?? 0) || 1} value={book.pagesRead ?? 0}
            onChange={e => onPagesChange(parseInt(e.target.value))}
            style={{
              width: '100%', height: 5, appearance: 'none', WebkitAppearance: 'none',
              background: `linear-gradient(to left, ${pct >= 100 ? '#F2A65A' : '#6E9FFF'} ${pct}%, var(--border) ${pct}%)`,
              borderRadius: 99, outline: 'none', cursor: 'pointer',
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--text-muted)', marginTop: 2 }}>
            <span>{toPersianNum(book.pagesRead ?? 0)}/{toPersianNum(book.totalPages ?? 0)}</span>
            <span className="tabular" style={{ fontWeight: 700, color: pct >= 100 ? '#C07430' : '#4B6FCC' }}>{toPersianNum(pct)}%</span>
          </div>
        </div>
        {/* Rating */}
        <div style={{ display: 'flex', gap: 1, marginTop: 6 }} onClick={e => e.stopPropagation()}>
          {[1, 2, 3, 4, 5].map(v => (
            <button key={v} onClick={() => onRate((book.rating ?? 0) === v ? 0 : v)} style={{
              width: 16, height: 16, borderRadius: 3, border: 'none', cursor: 'pointer',
              background: 'transparent', color: v <= (book.rating ?? 0) ? '#F2A65A' : 'var(--border)',
              fontSize: 10, padding: 0,
            }}>★</button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ─── Edit Modal (double-click) ─────────────────────────────────────────────────

function EditModal({ book, onSave, onDelete, onClose }: {
  book: Book
  onSave: (data: Partial<Book>) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author)
  const [totalPages, setTotalPages] = useState(book.totalPages ?? 0)
  const [pagesRead, setPagesRead] = useState(book.pagesRead ?? 0)
  const [genre, setGenre] = useState(book.genre ?? '')
  const [rating, setRating] = useState(book.rating ?? 0)
  const [review, setReview] = useState(book.review ?? '')
  const [cover, setCover] = useState(book.cover ?? '')
  const [status, setStatus] = useState<BookStatus>(book.status ?? 'planned')
  const [pageError, setPageError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const handleCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try { setCover(await compressImageToWebP(file, 300, 0.7)) } catch { /* ignore */ }
  }

  return (
    <>
      {/* Backdrop */}
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 100, backdropFilter: 'blur(2px)' }} />
      {/* Modal */}
      <div style={{
        position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
        width: 520, maxWidth: '92vw', maxHeight: '85vh', overflow: 'auto',
        background: 'var(--bg-elevated)', borderRadius: 18, border: '1px solid var(--border)',
        boxShadow: '0 20px 60px rgba(0,0,0,0.3)', zIndex: 101, padding: '24px 28px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>✏️ ویرایش کتاب</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--text-muted)' }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 16 }}>
          {/* Cover */}
          <div>
            <div
              onClick={() => fileRef.current?.click()}
              style={{
                width: '100%', aspectRatio: '2/3', borderRadius: 10, cursor: 'pointer',
                background: cover ? `url(${cover}) center/cover` : 'var(--bg-hover)',
                border: '2px dashed var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 24, color: 'var(--text-muted)', overflow: 'hidden',
              }}
            >
              {!cover && '📷'}
            </div>
            <input ref={fileRef} type="file" accept="image/*" onChange={handleCover} style={{ display: 'none' }} />
            {cover && (
              <button onClick={() => setCover('')} style={{ marginTop: 4, width: '100%', padding: '3px 0', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', fontSize: 10, cursor: 'pointer', fontFamily: 'inherit' }}>
                ✕ حذف جلد
              </button>
            )}
          </div>

          {/* Fields */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <label style={lbl}>عنوان *</label>
              <input value={title} onChange={e => setTitle(e.target.value)} style={inp} />
            </div>
            <div>
              <label style={lbl}>نویسنده</label>
              <input value={author} onChange={e => setAuthor(e.target.value)} style={inp} />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <label style={lbl}>ژانر</label>
                <input value={genre} onChange={e => setGenre(e.target.value)} list="genre-list2" style={inp} />
                <datalist id="genre-list2">
                  {GENRE_SUGGESTIONS.map(g => <option key={g} value={g} />)}
                </datalist>
              </div>
              <div style={{ flex: 1 }}>
                <label style={lbl}>وضعیت{(totalPages ?? 0) <= 0 ? ' (خودکار: می‌خوانم — ابتدا تعداد صفحات را وارد کنید)' : ''}</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  {(['planned', 'reading', 'done'] as const).map(s => {
                    const disabled = (totalPages ?? 0) <= 0
                    return (
                      <button key={s} onClick={() => !disabled && setStatus(s)} style={{
                        flex: 1, padding: '6px 0', borderRadius: 7, border: `1.5px solid ${status === s ? STATUS_META[s].color : 'var(--border)'}`,
                        background: status === s ? STATUS_META[s].color : 'transparent',
                        color: status === s ? 'white' : 'var(--text-muted)', fontSize: 10, fontWeight: 600,
                        cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                        opacity: disabled ? 0.4 : 1,
                      }}>{STATUS_META[s].icon} {STATUS_META[s].label}</button>
                    )
                  })}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <label style={lbl}>کل صفحات</label>
                <input type="number" min={1} value={totalPages || ''} onChange={e => setTotalPages(parseInt(e.target.value) || 0)} style={inp} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={lbl}>صفحات خوانده‌شده</label>
                <input type="number" min={0} max={totalPages || undefined} value={pagesRead || ''} onChange={e => {
                  const val = parseInt(e.target.value) || 0
                  // فقط عدد را clamp کن — error فقط موقع ذخیره نشان داده شود
                  setPagesRead(totalPages > 0 ? Math.min(val, totalPages) : val)
                }} style={inp} />
              </div>
            </div>
            {pageError && <div style={{ fontSize: 10, color: '#E05A5A', marginTop: 6, fontWeight: 600, padding: '4px 8px', background: 'rgba(224,90,90,0.08)', borderRadius: 6, border: '1px solid rgba(224,90,90,0.2)' }}>⚠️ {pageError}</div>}
            {totalPages > 0 && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)', marginBottom: 2 }}>
                  <span>{toPersianNum(pagesRead)} از {toPersianNum(totalPages)}</span>
                  <span>{toPersianNum(progressPct(pagesRead, totalPages))}%</span>
                </div>
                <div style={{ height: 4, background: 'var(--border)', borderRadius: 99, overflow: 'hidden' }}>
                  <div style={{ height: '100%', borderRadius: 99, width: `${progressPct(pagesRead, totalPages)}%`, background: progressPct(pagesRead, totalPages) >= 100 ? '#F2A65A' : '#6E9FFF' }} />
                </div>
              </div>
            )}
            <div>
              <label style={lbl}>نمره</label>
              <div style={{ display: 'flex', gap: 3 }}>
                {[1, 2, 3, 4, 5].map(v => (
                  <button key={v} onClick={() => setRating(rating === v ? 0 : v)} style={{
                    width: 28, height: 28, borderRadius: 6, border: 'none', cursor: 'pointer',
                    background: v <= rating ? '#F2A65A' : 'var(--bg-hover)',
                    color: v <= rating ? 'white' : 'var(--text-muted)', fontSize: 13, fontWeight: 700,
                  }}>★</button>
                ))}
              </div>
            </div>
            <div>
              <label style={lbl}>خلاصه / یادداشت</label>
              <textarea value={review} onChange={e => setReview(e.target.value)} rows={3} style={{ ...inp, resize: 'vertical', minHeight: 60, lineHeight: 1.7 }} />
            </div>
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 8, marginTop: 18, justifyContent: 'flex-end' }}>
          <button onClick={onDelete} style={{ padding: '7px 14px', borderRadius: 9, border: '1px solid #E57373', background: 'transparent', color: '#E57373', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
            🗑️ حذف
          </button>
          <button onClick={onClose} style={{ padding: '7px 14px', borderRadius: 9, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>
            انصراف
          </button>
          <button onClick={() => {
            // اعتبارسنجی: pagesRead نباید از totalPages بیشتر باشد
            if (totalPages > 0 && pagesRead > totalPages) {
              setPageError(`تعداد صفحات خوانده‌شده (${pagesRead}) از کل صفحات (${totalPages}) بیشتر است!`)
              return
            }
            setPageError('')
            // totalPages=0 → وضعیت همیشه planned
            const finalStatus = totalPages <= 0 ? 'planned' : status
            const finalPagesRead = totalPages <= 0 ? 0 : pagesRead
            onSave({ title, author, totalPages, pagesRead: finalPagesRead, genre, rating, review, cover, status: finalStatus, dateFinished: finalStatus === 'done' ? (book.dateFinished ?? new Date().toISOString().split('T')[0]) : undefined })
          }}
            disabled={!title.trim()}
            style={{ padding: '7px 18px', borderRadius: 9, border: 'none', background: title.trim() ? '#F2A65A' : 'var(--border)', color: title.trim() ? '#241B3A' : 'var(--text-muted)', fontSize: 11, fontWeight: 700, cursor: title.trim() ? 'pointer' : 'not-allowed', fontFamily: 'inherit' }}>
            ذخیره
          </button>
        </div>
      </div>
    </>
  )
}

// ─── Style constants ───────────────────────────────────────────────────────────



const lbl: React.CSSProperties = {
  display: 'block', fontSize: 10.5, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 3,
}

const inp: React.CSSProperties = {
  width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)',
  background: 'var(--bg-hover)', fontSize: 12, color: 'var(--text-primary)',
  outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
}
