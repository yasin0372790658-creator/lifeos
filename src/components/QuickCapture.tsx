import { useState, useEffect } from 'react'
import { useApp } from '../lib/store'
import { useSyncedState, ensureStringId } from '../lib/sync'
import { todayISO } from '../lib/task-utils'

const TYPES = [
  { id: 'task' as const, label: '✅ تسک', hint: 'عنوان تسک را بنویس...' },
  { id: 'book' as const, label: '📚 کتاب', hint: 'عنوان کتاب را بنویس...' },
  { id: 'note' as const, label: '📝 یادداشت', hint: 'هر چیزی که به ذهنت رسید...' },
  { id: 'link' as const, label: '🔗 لینک', hint: 'لینک را اینجا بچسبان...' },
  { id: 'voice' as const, label: '🎙️ صدا', hint: 'متن را بنویس یا دکمه‌ی ضبط را بزن...' },
]

export default function QuickCapture({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { addToInbox, addTask } = useApp()
  const [text, setText] = useState('')
  const [type, setType] = useState<(typeof TYPES)[number]['id']>('task')
  const [recording, setRecording] = useState(false)
  const [alsoTask, setAlsoTask] = useState(true)
  const [bookAuthor, setBookAuthor] = useState('')
  // کتاب‌ها از همین مسیر وارد مجموعه‌ی همگام‌شده می‌شوند تا مثل صفحه‌ی کتابخانه
  // درIndexedDB و گزارش عملیات ثبت شوند و بین دستگاه‌ها همگام بمانند.
  const [, setBooks] = useSyncedState<any[]>('lifeos.library', [])

  useEffect(() => {
    if (!open) return
    setText('')
    setType('task')
    setRecording(false)
    setAlsoTask(true)
  }, [open])

  if (!open) return null

  const submit = () => {
    if (!text.trim()) return
    // تسک‌ها مستقیماً وارد «کارها» می‌شوند
    if (type === 'task' && alsoTask) {
      addTask({
        id: Date.now(), title: text.trim(), done: false,
        priority: 'med', project: 'عمومی', due: 'امروز',
        dueDate: todayISO(),
        energy: 1, status: 'todo',
      })
    }
    // کتاب‌ها مستقیماً وارد «کتابخانه» می‌شوند — از طریق مجموعه‌ی همگام‌شده
    if (type === 'book') {
      setBooks(prev => [{
        id: ensureStringId(Date.now()), title: text.trim(), author: bookAuthor || 'ناشناس',
        totalPages: 0, pagesRead: 0, status: 'planned',
        rating: 0, genre: '', cover: '', summary: '',
        dateAdded: new Date().toISOString().split('T')[0],
        dateFinished: null,
      }, ...prev])
    }
    if (type !== 'book') addToInbox(text.trim(), type)
    setText('')
    setBookAuthor('')
    onClose()
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        background: 'rgba(36,27,58,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="fade-up" style={{
        background: 'var(--bg-elevated)', borderRadius: 20, padding: '24px',
        width: 480, maxWidth: '92vw', boxShadow: '0 24px 64px rgba(0,0,0,0.3)',
        border: '1px solid var(--border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
            ⚡ ثبت سریع <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>— اول بگیر، بعد مرتب کن</span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 18 }}>×</button>
        </div>

        {/* Type tabs */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
          {TYPES.map(t => (
            <button
              key={t.id}
              onClick={() => setType(t.id)}
              style={{
                padding: '5px 12px', borderRadius: 8, border: 'none', cursor: 'pointer',
                fontSize: 12, fontFamily: 'inherit',
                background: type === t.id ? 'var(--accent)' : 'var(--bg-hover)',
                color: type === t.id ? 'white' : 'var(--text-secondary)',
                fontWeight: type === t.id ? 700 : 400,
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <textarea
          autoFocus
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') onClose()
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit()
          }}
          placeholder={TYPES.find(t => t.id === type)?.hint}
          rows={3}
          style={{
            width: '100%', resize: 'none', background: 'var(--bg-hover)',
            border: '1.5px solid var(--border)', borderRadius: 12,
            padding: '12px 14px', fontSize: 14, color: 'var(--text-primary)',
            fontFamily: 'inherit', outline: 'none', lineHeight: 1.7,
            transition: 'border-color 0.15s',
          }}
          onFocus={e => (e.target.style.borderColor = '#6E9FFF')}
          onBlur={e => (e.target.style.borderColor = 'var(--border)')}
        />

        {/* Extra controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
          <button
            onClick={() => setRecording(r => !r)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '6px 12px', borderRadius: 99, border: '1.5px solid',
              borderColor: recording ? '#E05A5A' : 'var(--border)',
              background: recording ? 'rgba(224,90,90,0.12)' : 'transparent',
              color: recording ? '#E05A5A' : 'var(--text-muted)',
              fontSize: 11, cursor: 'pointer', fontFamily: 'inherit',
              animation: recording ? 'pulse-glow 1s ease-in-out infinite' : 'none',
            }}
          >
            {recording ? '● در حال ضبط... (برای پایان بزن)' : '🎙️ ضبط صدا'}
          </button>
          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            فایل/عکس را می‌توانید همین‌جا بکشید و رها کنید
          </span>
        </div>

          {/* برای کتاب: فیلد نویسنده */}
          {type === 'book' && (
            <input
              autoFocus
              value={bookAuthor}
              onChange={e => setBookAuthor(e.target.value)}
              placeholder="نام نویسنده..."
              style={{
                width: '100%', marginTop: 10, background: 'var(--bg-hover)',
                border: '1.5px solid var(--border)', borderRadius: 10,
                padding: '8px 12px', fontSize: 13, color: 'var(--text-primary)',
                fontFamily: 'inherit', outline: 'none',
              }}
              onKeyDown={e => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit()
              }}
            />
          )}

          {/* برای تسک: انتخاب اینکه مستقیم در «کارها» ثبت شود */}
          {type === 'task' && (
            <label style={{
              display: 'flex', alignItems: 'center', gap: 6, marginTop: 10,
              fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer', userSelect: 'none',
            }}>
              <input
                type="checkbox"
                checked={alsoTask}
                onChange={e => setAlsoTask(e.target.checked)}
                style={{ accentColor: '#F2A65A', width: 15, height: 15, cursor: 'pointer' }}
              />
              ✅ مستقیماً به «تسک‌های امروز» اضافه شود
            </label>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <button
            onClick={onClose}
            style={{
              padding: '9px 18px', borderRadius: 10, border: '1px solid var(--border)',
              background: 'transparent', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer',
            }}
          >
            انصراف
          </button>
          <button
            onClick={submit}
            style={{
              padding: '9px 20px', borderRadius: 10, border: 'none',
              background: '#F2A65A', color: '#241B3A', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', boxShadow: '0 2px 8px rgba(242,166,90,0.4)',
            }}
          >
            {type === 'task' && alsoTask ? 'ثبت تسک' : type === 'book' ? 'افزودن به کتابخانه' : 'ثبت در صندوق ورودی'}
          </button>
        </div>

        <div style={{ marginTop: 10, fontSize: 10, color: 'var(--text-muted)', textAlign: 'center' }}>
          Esc برای بستن · <span className="kbd">Ctrl</span> + <span className="kbd">Enter</span> برای ثبت سریع
        </div>
      </div>
    </div>
  )
}
