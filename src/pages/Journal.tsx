import { useMemo, useState } from 'react'
import { PageHeader, Card, Tag, GhostButton } from '../lib/ui'
import { toShamsi, toPersianNum } from '../lib/shamsi'
import { useApp } from '../lib/store'
import { useSyncedState } from '../lib/sync/hooks'

type FolderKey = 'daily' | 'projects' | 'areas' | 'resources' | 'archive'

interface NoteVersion { at: string; content: string }

interface Note {
  id: number
  title: string
  content: string
  folder: FolderKey
  tags: string[]
  date: string // ISO
  versions: NoteVersion[]
}

const folderMeta: Record<FolderKey, { label: string; icon: string; color: string }> = {
  daily: { label: 'روزنوشت', icon: '📓', color: '#F2A65A' },
  projects: { label: 'پروژه‌ها', icon: '🚀', color: '#6E9FFF' },
  areas: { label: 'حوزه‌ها', icon: '🧭', color: 'var(--accent-ink)' },
  resources: { label: 'منابع', icon: '📚', color: '#6E9FFF' },
  archive: { label: 'بایگانی', icon: '🗃️', color: '#9488AC' },
}

const initNotes: Note[] = [
  {
    id: 1, title: 'روزنوشت — امروز', folder: 'daily',
    content: 'امروز صبح ۳۰ دقیقه مطالعه کردم و یادداشت جدیدم درباره‌ی «عادت‌سازی» را نوشتم. ظهر جلسه‌ی پروژه بود و تصمیم گرفتیم ماژول ژورنال را اول بسازیم.\n\nنکته‌ی مهم: [[عادت‌سازی]] با چله‌ی ۴۰ روزه خیلی خوب کار می‌کند. فردا باید [[برنامه‌ریزی هفته]] را هم انجام بدهم.',
    tags: ['روز', 'خلق‌وخو: خوب'], date: '2026-08-17', versions: [
      { at: 'امروز ۰۹:۱۵', content: 'نسخه اول — بعد از صبحانه نوشته شد.' },
      { at: 'امروز ۱۳:۴۰', content: 'یادداشت عادت‌سازی اضافه شد.' },
    ],
  },
  {
    id: 2, title: 'عادت‌سازی', folder: 'resources',
    content: 'عادت‌سازی یعنی ساختن یک رفتار با تکرار آگاهانه. سیستم دوره‌ای (چله) سه فاز دارد: عادت‌سازی (۴۰ روز)، پایدارسازی (یک سال) و نگهداری مادام‌العمر.\n\nسهم پایه = حداقل مقدار روزانه. شکست در فاز اول یعنی بازگشت به روز اول، ولی در فازهای بعدی فقط یک دوره‌ی فشرده‌ی بازیابی لازم است.',
    tags: ['عادت', 'رشد فردی'], date: '2026-08-15', versions: [
      { at: '۱۵ مرداد', content: 'نسخه اول.' },
    ],
  },
  {
    id: 3, title: 'برنامه‌ریزی هفته', folder: 'projects',
    content: 'اهداف این هفته:\n- تمام‌کردن پروتوتایپ ژورنال ✅\n- شروع خواندن کتاب «عادت‌های اتمی»\n- ۳ جلسه تمرین ورزشی\n\nمرتبط: [[عادت‌سازی]]',
    tags: ['هفته', 'برنامه'], date: '2026-08-16', versions: [
      { at: 'شنبه', content: 'نسخه اول.' },
    ],
  },
  {
    id: 4, title: 'کتاب‌هایی که می‌خواهم بخوانم', folder: 'resources',
    content: '۱. عادت‌های اتمی — James Clear\n۲. هنر شفاف اندیشیدن\n۳. Deep Work — Cal Newport\n\nاز [[کتابخانه]] قابل دسترس است.',
    tags: ['کتاب', 'لیست'], date: '2026-08-10', versions: [
      { at: '۲۰ مرداد', content: 'نسخه اول.' },
    ],
  },
  {
    id: 5, title: 'یادداشت جلسه — پروژه لایف‌اوس', folder: 'projects',
    content: 'تصمیمات:\n- اولویت: ماژول ژورنال و کتابخانه\n- آفلاین‌فرست بودن اجباری است\n- فایل مارک‌داون برای هر یادداشت\n- نسخه‌ها در SQLite محلی ذخیره شوند\n\nبعدی: [[برنامه‌ریزی هفته]]',
    tags: ['جلسه', 'پروژه'], date: '2026-08-12', versions: [
      { at: '۲۲ مرداد', content: 'نسخه اول.' },
      { at: '۲۳ مرداد', content: 'نتیجه‌ی جلسه دوم اضافه شد.' },
    ],
  },
  {
    id: 6, title: 'ایده‌های محتوایی', folder: 'areas',
    content: 'درباره‌ی «笔记系统» بنویسم:\n- چه فرقی با یادداشت ساده دارد؟\n- چرا بک‌لینک مهم است؟\n- پیوند با [[عادت‌سازی]]',
    tags: ['نوشتن', 'ایده'], date: '2026-08-08', versions: [],
  },
]

export default function Journal() {
  const { profile } = useApp()
  const [notes, setNotes] = useSyncedState<Note[]>('lifeos.journal', initNotes)
  const [selectedId, setSelectedId] = useState<number>(1)
  const [activeFolder, setActiveFolder] = useState<FolderKey | 'all'>('all')
  const [search, setSearch] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [showCalendar, setShowCalendar] = useState(true)

  const selected = notes.find(n => n.id === selectedId) ?? notes[0]

  const folders = useMemo(() => {
    const counts = new Map<FolderKey, number>()
    notes.forEach(n => counts.set(n.folder, (counts.get(n.folder) ?? 0) + 1))
    return counts
  }, [notes])

  const visibleNotes = useMemo(() => notes.filter(n =>
    (activeFolder === 'all' || n.folder === activeFolder) &&
    (search === '' || n.title.includes(search) || n.content.includes(search) || n.tags.some(t => t.includes(search)))
  ), [notes, activeFolder, search])

  // Backlinks: notes whose content mentions this note's title via [[...]]
  const backlinks = useMemo(() =>
    notes.filter(n => n.id !== selected.id && n.content.includes(`[[${selected.title}]]`)),
  [notes, selected])

  const updateContent = (content: string) => {
    setNotes(ns => ns.map(n => n.id === selected.id ? { ...n, content } : n))
  }

  const addNote = () => {
    const id = Date.now()
    setNotes(ns => [{ id, title: 'یادداشت جدید', content: '', folder: activeFolder === 'all' ? 'daily' : activeFolder, tags: [], date: new Date().toISOString().slice(0, 10), versions: [] }, ...ns])
    setSelectedId(id)
  }

  const daysWithNotes = useMemo(() => {
    const s = new Set(notes.map(n => n.date))
    return s
  }, [notes])

  return (
    <div style={{ padding: 'var(--page-pad) var(--page-pad) 48px', minHeight: '100%' }}>
      <PageHeader
        title="ژورنال"
        subtitle={`${profile.name} عزیز، ${toPersianNum(notes.length)} یادداشت لینک‌شده`}
        actions={
          <>
            <GhostButton onClick={() => setShowCalendar(c => !c)}>📅 {showCalendar ? 'بستن تقویم' : 'تقویم'}</GhostButton>
            <GhostButton onClick={addNote}>+ یادداشت جدید</GhostButton>
          </>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr 250px', gap: 16, alignItems: 'start' }}>
        {/* ── PARA sidebar ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Card style={{ padding: '12px 10px' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', padding: '2px 10px 8px' }}>PARA</div>
            {([['all', 'همه'] as const, ...(Object.keys(folderMeta) as FolderKey[]).map(k => [k, folderMeta[k].label] as const)]).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setActiveFolder(key)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 8,
                  padding: '7px 10px', borderRadius: 9, border: 'none', cursor: 'pointer',
                  background: activeFolder === key ? 'var(--bg-active)' : 'transparent',
                  color: activeFolder === key ? 'var(--accent-ink)' : 'var(--text-secondary)',
                  fontSize: 12.5, fontWeight: activeFolder === key ? 700 : 400,
                  fontFamily: 'inherit', textAlign: 'right',
                }}
              >
                <span>{key === 'all' ? '🗂️' : folderMeta[key].icon}</span>
                <span style={{ flex: 1 }}>{key === 'all' ? 'همه' : label}</span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  {toPersianNum(key === 'all' ? notes.length : (folders.get(key) ?? 0))}
                </span>
              </button>
            ))}
          </Card>

          {/* Calendar marks */}
          {showCalendar && (
            <Card style={{ padding: '14px' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>
                روزهای دارای یادداشت
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3 }}>
                {['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map(d => (
                  <div key={d} style={{ textAlign: 'center', fontSize: 8.5, color: 'var(--text-muted)' }}>{d}</div>
                ))}
                {Array.from({ length: 35 }, (_, i) => {
                  const day = i + 1
                  const iso = `2026-08-${String(Math.min(day, 30)).padStart(2, '0')}`
                  const has = daysWithNotes.has(iso)
                  return (
                    <div key={i} style={{
                      aspectRatio: '1', borderRadius: 6, fontSize: 9,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: has ? 'rgba(242,166,90,0.25)' : 'transparent',
                      color: has ? '#C07430' : 'var(--text-muted)',
                      fontWeight: has ? 700 : 400,
                      border: has ? '1px solid rgba(242,166,90,0.4)' : 'none',
                    }}>
                      {toPersianNum(day)}
                    </div>
                  )
                })}
              </div>
              <div style={{ fontSize: 9.5, color: 'var(--text-muted)', marginTop: 8, lineHeight: 1.6 }}>
                روزهای نارنجی یادداشت دارند — کلیک روی هر روز در تقویم داشبورد هم همین‌جا می‌آید.
              </div>
            </Card>
          )}
        </div>

        {/* ── Note list + editor ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="🔍 جستجو در یادداشت‌ها (تگ، متن، عنوان)..."
            style={{
              width: '100%', padding: '10px 14px', borderRadius: 12,
              border: '1px solid var(--border)', background: 'var(--bg-elevated)',
              fontSize: 13, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit',
              boxShadow: 'var(--shadow-sm)',
            }}
          />

          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {visibleNotes.map(n => (
              <button
                key={n.id}
                onClick={() => setSelectedId(n.id)}
                style={{
                  flexShrink: 0, padding: '7px 14px', borderRadius: 11,
                  border: selectedId === n.id ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                  background: selectedId === n.id ? 'var(--bg-active)' : 'var(--bg-elevated)',
                  color: 'var(--text-primary)', fontSize: 12, cursor: 'pointer',
                  fontFamily: 'inherit', fontWeight: selectedId === n.id ? 700 : 400,
                  maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}
              >
                {folderMeta[n.folder].icon} {n.title}
              </button>
            ))}
            {visibleNotes.length === 0 && (
              <span style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 4px' }}>
                چیزی پیدا نشد.
              </span>
            )}
          </div>

          <Card style={{ padding: '20px 22px' }}>
            {/* Title */}
            <input
              value={selected.title}
              onChange={e => setNotes(ns => ns.map(n => n.id === selected.id ? { ...n, title: e.target.value } : n))}
              style={{
                width: '100%', border: 'none', outline: 'none', background: 'transparent',
                fontSize: 17, fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'inherit',
                padding: 0, marginBottom: 8,
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              <Tag color={folderMeta[selected.folder].color}>{folderMeta[selected.folder].icon} {folderMeta[selected.folder].label}</Tag>
              {selected.tags.map(t => <Tag key={t}>{t}</Tag>)}
              <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 'auto' }}>
                آخرین ویرایش: {selected.date}
              </span>
            </div>

            {/* Editor */}
            <textarea
              value={selected.content}
              onChange={e => updateContent(e.target.value)}
              rows={12}
              placeholder="اینجا بنویس... برای لینک‌دادن به یادداشت دیگر از [[عنوان]] استفاده کن"
              style={{
                width: '100%', resize: 'vertical', background: 'var(--bg-hover)',
                border: '1.5px solid var(--border)', borderRadius: 12,
                padding: '14px', fontSize: 13.5, color: 'var(--text-primary)',
                fontFamily: 'inherit', lineHeight: 2, outline: 'none',
              }}
            />
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>
              فرمت لینک: <span className="kbd">[[عنوان یادداشت]]</span> — بک‌لینک‌ها خودکار ساخته می‌شوند
            </div>
          </Card>
        </div>

        {/* ── Meta column: backlinks + versions ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Card style={{ padding: '16px' }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>
              🔗 بک‌لینک‌ها ({toPersianNum(backlinks.length)})
            </div>
            {backlinks.length === 0 ? (
              <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
                هنوز یادداشت دیگری به این یکی لینک نشده. با [[{selected.title}]] پیوندش بده.
              </div>
            ) : (
              backlinks.map(n => (
                <button
                  key={n.id}
                  onClick={() => setSelectedId(n.id)}
                  style={{
                    display: 'block', width: '100%', textAlign: 'right', padding: '8px 10px',
                    borderRadius: 9, border: '1px solid var(--border)', background: 'var(--bg-hover)',
                    cursor: 'pointer', marginBottom: 6, fontFamily: 'inherit',
                  }}
                >
                  <div style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 600 }}>{n.title}</div>
                  <div style={{ fontSize: 9.5, color: 'var(--text-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {n.content.replace(/\[\[.*?\]\]/g, '').slice(0, 60)}
                  </div>
                </button>
              ))
            )}
          </Card>

          <Card style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>🕘 تاریخچه‌ی نسخه‌ها</span>
              <GhostButton onClick={() => setShowHistory(h => !h)} style={{ padding: '4px 10px', fontSize: 10.5 }}>
                {showHistory ? 'بستن' : 'نمایش'}
              </GhostButton>
            </div>
            {showHistory && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {selected.versions.length === 0 ? (
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>نسخه‌ای ثبت نشده — با هر ویرایش، نسخه‌ی قبلی اینجا ذخیره می‌شود.</div>
                ) : selected.versions.map((v, i) => (
                  <div key={i} style={{ padding: '8px 10px', borderRadius: 9, background: 'var(--bg-hover)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 10, color: '#6E9FFF', fontWeight: 700, marginBottom: 3 }}>{v.at}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{v.content}</div>
                    <button style={{ marginTop: 5, fontSize: 10, color: '#F2A65A', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
                      ↺ بازگشت به این نسخه
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Timeline */}
          <Card style={{ padding: '16px' }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>🧭 تایم‌لاین زندگی</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.8 }}>
              {toShamsi(new Date()).monthName} {toPersianNum(1405)} — {toPersianNum(notes.length)} یادداشت · گراف دانش با {toPersianNum(3)} پیوند
            </div>
            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
              <div style={{ height: 3, flex: 1, borderRadius: 99, background: 'linear-gradient(to left, #6E9FFF, #F2A65A)' }} />                <span style={{ fontSize: 14 }}>📓</span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
