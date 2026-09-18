import { useState } from 'react'
import { useApp, type InboxItem } from '../lib/store'
import { todayISO } from '../lib/task-utils'
import { PageHeader, Card, EmptyState, GhostButton, PrimaryButton } from '../lib/ui'
import { toShamsi, toPersianNum } from '../lib/shamsi'
import { dateToHHMM, formatTaskTime } from '../lib/time/format-time'
import { useTimeFormat } from '../lib/time/useTimeFormat'

const typeMeta: Record<InboxItem['type'], { icon: string; label: string; color: string }> = {
  task: { icon: '✅', label: 'تسک', color: '#F2A65A' },
  note: { icon: '📝', label: 'یادداشت', color: '#6E9FFF' },
  link: { icon: '🔗', label: 'لینک', color: 'var(--accent-ink)' },
  voice: { icon: '🎙️', label: 'صدا', color: '#6E9FFF' },
  file: { icon: '📎', label: 'فایل', color: 'var(--accent-ink)' },
  book: { icon: '📚', label: 'کتاب', color: '#F2A65A' },
}

const destinations = [
  { id: 'task', label: '📋 تبدیل به تسک' },
  { id: 'note', label: '📝 یادداشت' },
  { id: 'journal', label: '📓 ژورنال' },
  { id: 'library', label: '📚 کتابخانه' },
  { id: 'habit', label: '🔄 عادت' },
] as const

type DestId = (typeof destinations)[number]['id']

export default function Inbox() {
  const { inbox, removeFromInbox, clearInbox } = useApp()
  const [filter, setFilter] = useState<'all' | InboxItem['type']>('all')

  const visible = inbox.filter(i => filter === 'all' || i.type === filter)
  const pending = inbox.length

  return (
    <div style={{ padding: 'var(--page-pad) var(--page-pad) 48px', minHeight: '100%' }}>
      <PageHeader
        title="صندوق ورودی"
        subtitle={`${toPersianNum(inbox.length)} مورد ثبت‌شده · ${toPersianNum(pending)} در انتظار دسته‌بندی`}
        actions={
          inbox.length > 0 ? (
            <GhostButton onClick={clearInbox}>🗑 پاک‌کردن همه</GhostButton>
          ) : undefined
        }
      />

      {/* Filters */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 18, flexWrap: 'wrap', alignItems: 'center' }}>
        {([['all', 'همه'], ['task', '✅ تسک'], ['note', '📝 یادداشت'], ['link', '🔗 لینک'], ['voice', '🎙️ صدا']] as const).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFilter(id)}
            style={{
              padding: '6px 14px', borderRadius: 99, border: '1.5px solid',
              borderColor: filter === id ? '#4B3F72' : 'var(--border)',
              background: filter === id ? '#4B3F72' : 'transparent',
              color: filter === id ? 'white' : 'var(--text-secondary)',
              fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            {label}
          </button>
        ))}
        <span style={{ marginRight: 'auto', fontSize: 11, color: 'var(--text-muted)' }}>
          این‌جا فقط چیزهایی است که هنوز مرتب نکرده‌اید
        </span>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon="📥"
          title="صندوق ورودی خالی است"
          desc="هر وقت چیزی به ذهنت رسید، از دکمه‌ی «ثبت سریع» یا میان‌بر Ctrl+K استفاده کن. بعداً همین‌جا مرتبش می‌کنی."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visible.map(item => (
            <InboxRow key={item.id} item={item} onDelete={() => removeFromInbox(item.id)} />
          ))}
        </div>
      )}
    </div>
  )
}

function InboxRow({ item, onDelete }: { item: InboxItem; onDelete: () => void }) {
  const { addTask } = useApp()
  const meta = typeMeta[item.type]
  const d = new Date(item.createdAt)
  const shamsi = toShamsi(d)
  const { format: timeFmt } = useTimeFormat()
  const time = formatTaskTime(dateToHHMM(d), timeFmt)
  const [dest, setDest] = useState<DestId>('task')
  const [moved, setMoved] = useState(false)

  const transfer = () => {
    if (dest === 'task') {
      // Create a real task in the shared store, then remove the inbox item
      addTask({
        id: Date.now(),
        title: item.text,
        done: false,
        priority: 'med',
        project: 'صندوق ورودی',
        due: 'امروز',
        dueDate: todayISO(),
        energy: 1,
        status: 'todo',
      })
      onDelete()
    } else {
      // note/link/voice → mark processed and remove from the inbox
      onDelete()
    }
    setMoved(true)
  }

  return (
    <Card style={{ padding: '14px 18px', opacity: moved ? 0.55 : 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div style={{
          width: 40, height: 40, borderRadius: 11, flexShrink: 0,
          background: `${meta.color}16`, border: `1.5px solid ${meta.color}30`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17,
        }}>
          {meta.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.6, wordBreak: 'break-word' }}>
            {item.text}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
            {meta.label} · {toPersianNum(shamsi.day)} {shamsi.monthName} · {toPersianNum(time)}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {moved ? (
            <span style={{ fontSize: 12, color: 'var(--accent-ink)', fontWeight: 700 }}>✓ انتقال یافت</span>
          ) : (
            <>
              <select
                value={dest}
                onChange={e => setDest(e.target.value as DestId)}
                style={{
                  background: 'var(--bg-hover)', border: '1px solid var(--border)',
                  borderRadius: 9, padding: '7px 10px', fontSize: 11.5,
                  color: 'var(--text-secondary)', cursor: 'pointer', fontFamily: 'inherit', outline: 'none',
                }}
              >
                {destinations.map(d => (
                  <option key={d.id} value={d.id}>{d.label}</option>
                ))}
              </select>
              <PrimaryButton onClick={transfer} style={{ padding: '8px 14px', fontSize: 12 }}>انتقال</PrimaryButton>
              <button
                onClick={onDelete}
                title="حذف"
                style={{
                  background: 'transparent', border: '1px solid var(--border)',
                  borderRadius: 9, width: 32, height: 32, cursor: 'pointer',
                  color: 'var(--text-muted)', fontSize: 14,
                }}
              >
                🗑
              </button>
            </>
          )}
        </div>
      </div>
    </Card>
  )
}
