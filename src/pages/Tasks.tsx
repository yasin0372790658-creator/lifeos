import { useEffect, useState } from 'react'
import { toPersianNum, toShamsi, shamsiMonthDays, shamsiMonthStartWeekDay, toHijri, hijriMonthDays, hijriMonthStartWeekDay, hijriToGregorianDate, gregorianMonthDays, gregorianMonthStartWeekDay, GREGORIAN_MONTH_NAMES } from '../lib/shamsi'
import { toGregorian } from 'jalaali-js'
import { useApp, type Task, type Priority, type RecurringTemplate } from '../lib/store'
import TaskDialog, { type NewTaskData, type TaskDialogInitial } from '../components/TaskDialog'
import { load } from '../lib/store'
import { dailyCheck, applyTemplateChange, seedTemplate, type DailyCheckResult } from '../lib/recurrence'
import { formatTaskTime } from '../lib/time/format-time'
import { useTimeFormat } from '../lib/time/useTimeFormat'

type ViewMode = 'list' | 'kanban'

const priorityColor: Record<Priority, { dot: string; bg: string; text: string }> = {
  high: { dot: '#F2A65A', bg: 'rgba(242,166,90,0.12)', text: '#C07430' },
  med: { dot: '#6E9FFF', bg: 'rgba(110,159,255,0.12)', text: '#4B6FCC' },
  low: { dot: '#9488AC', bg: 'rgba(148,136,172,0.1)', text: 'var(--tasks-todo-text)' },
}

const kanbanCols = [
  { id: 'todo' as const, label: 'انجام نشده', color: 'var(--tasks-todo-text)' },
  { id: 'doing' as const, label: 'در حال انجام', color: '#6E9FFF' },
  { id: 'done' as const, label: 'انجام شده', color: '#F2A65A' },
]

// ─── فیلترها (سبک Notion) — ترکیب چند فیلتر با AND ────────────────────────────

const TASK_FILTERS: { id: string; label: string; group: string; test: (t: Task) => boolean }[] = [
  { id: 'todo', label: 'انجام نشده', group: 'وضعیت', test: t => (t.status ?? 'todo') === 'todo' && !t.done },
  { id: 'doing', label: 'در حال انجام', group: 'وضعیت', test: t => t.status === 'doing' },
  { id: 'done', label: 'انجام شده', group: 'وضعیت', test: t => t.status === 'done' || t.done },
  { id: 'hasTime', label: 'زمان‌دار', group: 'زمان', test: t => !!t.time },
  { id: 'noTime', label: 'بدون زمان', group: 'زمان', test: t => !t.time },
  { id: 'hasDate', label: 'تاریخ‌دار', group: 'تاریخ', test: t => !!t.dueDate },
  { id: 'noDate', label: 'بدون تاریخ', group: 'تاریخ', test: t => !t.dueDate },
  { id: 'hasNotes', label: 'یادداشت‌دار', group: 'محتوا', test: t => !!t.notes?.trim() },
  { id: 'hasTags', label: 'تگ‌دار', group: 'محتوا', test: t => (t.tags?.length ?? 0) > 0 },
  { id: 'hasReminder', label: 'یادآوری‌دار', group: 'محتوا', test: t => (t.reminders?.length ?? 0) > 0 },
  { id: 'hasGoal', label: 'متصل به هدف', group: 'محتوا', test: t => t.goalId != null },
  { id: 'recurring', label: '🔁 تکرارشونده', group: 'محتوا', test: t => t.templateId != null },
]

const FILTER_GROUPS = [...new Set(TASK_FILTERS.map(f => f.group))]

// ─── View Switcher ─────────────────────────────────────────────────────────────

const views: { id: ViewMode; icon: string; label: string }[] = [
  { id: 'list', icon: '≡', label: 'لیست' },
  { id: 'kanban', icon: '⊞', label: 'کانبان' },
]

// ─── Sub-components ───────────────────────────────────────────────────────────

// عنوان اهداف برای نمایش اتصال تسک به هدف (خواندنی — بدون بازنویسی)
let goalCache: { id: number; title: string }[] = []

const STATUS_META = {
  todo: { label: 'انجام نشده', color: 'var(--tasks-todo-text)', next: 'doing' as const },
  doing: { label: 'در حال انجام', color: '#6E9FFF', next: 'done' as const },
  done: { label: 'انجام شده', color: '#F2A65A', next: 'todo' as const },
}

function TaskRow({ task, onToggle, onCycleStatus, onEditRecurring, onDelete }: {
  task: Task
  onToggle: (id: number) => void
  onCycleStatus?: (id: number) => void
  onEditRecurring?: (t: Task) => void
  onDelete?: (id: number) => void
}) {
  const pc = priorityColor[task.priority]
  const { format: timeFmt } = useTimeFormat()
  const goalTitle = task.goalId
    ? (goalCache.find(g => g.id === task.goalId)?.title ?? null)
    : null
  const st = STATUS_META[task.status ?? 'todo']
  const [notesOpen, setNotesOpen] = useState(false)
  return (
    <div
      style={{
        borderRadius: 12, marginBottom: 4,
        background: 'var(--bg-elevated)', border: '1px solid var(--border)',
        opacity: task.done ? 0.55 : 1, boxShadow: 'var(--shadow-sm)',
        transition: 'all 0.15s', overflow: 'hidden',
      }}
    >
      {/* ── ردیف اصلی — چیدمان جدولی: نام | زمان | تگ | هدف | فلش | وضعیت | ... ── */}
      <div
        onClick={() => onToggle(task.id)}
        style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '11px 16px', cursor: 'pointer', transition: 'all 0.15s',
        }}
        onMouseEnter={e => { if (!task.done) (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-strong)' }}
        onMouseLeave={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
      >
        <div style={{ width: 7, height: 7, borderRadius: '50%', background: pc.dot, flexShrink: 0, boxShadow: `0 0 5px ${pc.dot}80` }} />
        <div style={{
          width: 20, height: 20, borderRadius: 6, flexShrink: 0,
          border: task.done ? 'none' : `2px solid ${pc.dot}55`,
          background: task.done ? '#F2A65A' : 'transparent',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.2s',
        }}>
          {task.done && <span style={{ color: 'white', fontSize: 10, fontWeight: 700 }}>✓</span>}
        </div>
        {/* نام — ستون اصلی */}
        <div
          title={task.title}
          style={{
            flex: '1 1 auto', minWidth: 0, fontSize: 13, color: 'var(--text-primary)',
            textDecoration: task.done ? 'line-through' : 'none',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            display: 'flex', alignItems: 'center', gap: 6,
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{task.title}</span>
          {task.templateId != null && (
            <span title="تسک تکرارشونده" style={{ fontSize: 10.5, flexShrink: 0 }}>🔁</span>
          )}
        </div>
        {/* زمان — ستون ثابت */}
        <div style={{ width: 74, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 4 }}>
          {task.time && (
            <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--synapse-blue)', background: 'rgba(110,159,255,0.1)', borderRadius: 99, padding: '1px 8px' }}>
              🕐 {formatTaskTime(task.time, timeFmt)}
            </span>
          )}
          {(task.reminders?.length ?? 0) > 0 && <span title={`${toPersianNum(task.reminders!.length)} یادآوری`} style={{ fontSize: 11 }}>🔔</span>}
        </div>
        {/* تگ‌ها — ستون ثابت */}
        <div style={{ width: 110, flexShrink: 0, display: 'flex', gap: 4, overflow: 'hidden' }}>
          {(task.tags ?? []).slice(0, 2).map(tag => (
            <span key={tag} style={{
              fontSize: 9.5, fontWeight: 600, color: 'var(--accent-ink)',
              background: 'var(--accent-soft)', borderRadius: 99,
              padding: '1px 8px', whiteSpace: 'nowrap',
            }}>#{tag}</span>
          ))}
        </div>
        {/* هدف — ستون ثابت */}
        <div style={{ width: 90, flexShrink: 0, overflow: 'hidden' }}>
          {goalTitle && (
            <span style={{
              display: 'inline-block', fontSize: 10, fontWeight: 600, color: '#6E9FFF',
              background: 'rgba(110,159,255,0.1)', borderRadius: 99,
              padding: '1px 8px', maxWidth: '100%', overflow: 'hidden',
              textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>🎯 {goalTitle}</span>
          )}
        </div>
        {/* فلش یادداشت — ستون ثابت برای هم‌ترازی جدولی */}
        <div style={{ width: 24, flexShrink: 0, display: 'flex', justifyContent: 'center' }}>
          {task.notes && (
            <button
              onClick={e => { e.stopPropagation(); setNotesOpen(o => !o) }}
              title={notesOpen ? 'بستن یادداشت' : 'دیدن یادداشت'}
              style={{
                width: 22, height: 22, cursor: 'pointer',
                background: notesOpen ? 'rgba(110,159,255,0.15)' : 'transparent',
                border: '1px solid var(--border)', borderRadius: 6,
                color: 'var(--text-muted)', fontSize: 10,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'transform 0.15s', transform: notesOpen ? 'rotate(90deg)' : 'none',
              }}
            >▶</button>
          )}
        </div>
        {/* چرخه‌ی وضعیت — ستون ثابت برای هم‌ترازی جدولی */}
        <div style={{ width: 96, flexShrink: 0, display: 'flex', justifyContent: 'center' }}>
          {onCycleStatus && (
            <button
              onClick={e => { e.stopPropagation(); onCycleStatus(task.id) }}
              title={`وضعیت: ${st.label} — کلیک: ${STATUS_META[st.next].label}`}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                fontSize: 10, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer',
                color: st.color, background: `${st.color}15`,
                border: `1px solid ${st.color}40`, borderRadius: 99, padding: '3px 10px',
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: st.color }} />
              {st.label}
            </button>
          )}
        </div>
        {/* ویرایش تکرارشونده + حذف */}
        <div style={{ width: 44, flexShrink: 0, display: 'flex', gap: 2, justifyContent: 'center' }}>
          {onEditRecurring && task.templateId != null && (
            <button
              onClick={e => { e.stopPropagation(); onEditRecurring(task) }}
              title="ویرایش تکرارشونده"
              style={{
                width: 20, height: 22, cursor: 'pointer', background: 'transparent',
                border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-muted)', fontSize: 10,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >✎</button>
          )}
          {onDelete && (
            <button
              onClick={e => { e.stopPropagation(); onDelete(task.id) }}
              title={task.templateId != null ? 'حذف این نمونه (نه کل تکرار)' : 'حذف تسک'}
              style={{
                width: 20, height: 22, cursor: 'pointer', background: 'transparent',
                border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-muted)', fontSize: 10,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >🗑</button>
          )}
        </div>
        <div style={{ width: 26, flexShrink: 0, display: 'flex', gap: 2 }}>
          {[1, 2, 3].map(d => (
            <div key={d} style={{ width: 5, height: 5, borderRadius: '50%', background: d <= task.energy ? '#6E9FFF' : 'var(--border)' }} />
          ))}
        </div>
        <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 99, background: pc.bg, color: pc.text, fontWeight: 600, flexShrink: 0, width: 62, textAlign: 'center', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
          {task.project}
        </span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0, width: 44, textAlign: 'left' }}>{task.due}</span>
      </div>
      {/* ── یادداشت — فقط با فلش باز می‌شود ── */}
      {notesOpen && task.notes && (
        <div style={{
          margin: '0 16px 11px', padding: '8px 12px',
          background: 'var(--bg-hover)', borderRadius: 9,
          fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.8,
          whiteSpace: 'pre-wrap', borderTop: '2px solid rgba(110,159,255,0.25)',
        }}>
          📝 {task.notes}
        </div>
      )}
    </div>
  )
}

function KanbanView({ tasks, onToggle, onMoveStatus }: {
  tasks: Task[]
  onToggle: (id: number) => void
  onMoveStatus: (id: number, status: 'todo' | 'doing' | 'done') => void
}) {
  // درگ‌انددراپ کارت‌ها بین ستون‌ها
  const [dragId, setDragId] = useState<number | null>(null)
  const [dragOverCol, setDragOverCol] = useState<string | null>(null)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
      {kanbanCols.map(col => {
        const colTasks = tasks.filter(t => (t.status ?? 'todo') === col.id)
        const isOver = dragOverCol === col.id && dragId != null
        return (
          <div
            key={col.id}
            onDragOver={e => { e.preventDefault(); setDragOverCol(col.id) }}
            onDragLeave={() => setDragOverCol(c => (c === col.id ? null : c))}
            onDrop={e => {
              e.preventDefault()
              if (dragId != null) onMoveStatus(dragId, col.id)
              setDragId(null)
              setDragOverCol(null)
            }}
            style={{
              background: isOver ? 'rgba(110,159,255,0.08)' : 'var(--bg-hover)', borderRadius: 14,
              padding: '14px 12px', minHeight: 300,
              border: isOver ? '2px dashed #6E9FFF' : '1px solid var(--border)',
              transition: 'all 0.15s',
            }}
          >
            {/* Column header */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12,
            }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: col.color }} />
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>{col.label}</span>
              <span style={{
                fontSize: 10, background: `${col.color}20`, color: col.color,
                borderRadius: 99, padding: '1px 6px', fontWeight: 700, marginRight: 'auto',
              }}>
                {toPersianNum(colTasks.length)}
              </span>
            </div>

            {/* Cards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {colTasks.map(task => {
                const pc = priorityColor[task.priority]
                return (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={e => {
                      setDragId(task.id)
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', String(task.id))
                    }}
                    onDragEnd={() => { setDragId(null); setDragOverCol(null) }}
                    style={{
                      background: 'var(--bg-elevated)', borderRadius: 10,
                      padding: '11px 12px', border: dragId === task.id ? '1px solid #6E9FFF' : '1px solid var(--border)',
                      boxShadow: 'var(--shadow-sm)', cursor: 'grab',
                      opacity: dragId === task.id ? 0.5 : 1,
                      transition: 'transform 0.15s, box-shadow 0.15s, opacity 0.15s',
                    }}
                    onMouseEnter={e => {
                      (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)'
                      ;(e.currentTarget as HTMLElement).style.boxShadow = 'var(--shadow)'
                    }}
                    onMouseLeave={e => {
                      (e.currentTarget as HTMLElement).style.transform = 'translateY(0)'
                      ;(e.currentTarget as HTMLElement).style.boxShadow = 'var(--shadow-sm)'
                    }}
                  >
                    <div style={{ fontSize: 12, color: 'var(--text-primary)', marginBottom: 8, lineHeight: 1.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span title="بکشید و در ستون دیگر رها کنید" style={{ color: 'var(--text-muted)', fontSize: 10, flexShrink: 0 }}>⠿</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{task.title}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 9, padding: '2px 6px', borderRadius: 99, background: pc.bg, color: pc.text }}>
                        {task.project}
                      </span>
                      <div style={{ display: 'flex', gap: 2, marginRight: 'auto' }}>
                        {[1, 2, 3].map(d => (
                          <div key={d} style={{ width: 4, height: 4, borderRadius: '50%', background: d <= task.energy ? '#6E9FFF' : 'var(--border)' }} />
                        ))}
                      </div>
                    </div>
                    {/* Move buttons */}
                    <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                      {kanbanCols.filter(c => c.id !== col.id).map(c => (
                        <button
                          key={c.id}
                          onClick={e => { e.stopPropagation(); onMoveStatus(task.id, c.id) }}
                          style={{
                            flex: 1, padding: '3px 0', fontSize: 9, border: 'none', borderRadius: 5,
                            background: `${c.color}15`, color: c.color, cursor: 'pointer',
                            fontFamily: 'Vazirmatn',
                          }}
                        >
                          → {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
              {colTasks.length === 0 && (
                <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: 12 }}>
                  {col.id === 'done' ? '🎉 هنوز نه' : 'خالی'}
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ═════════════════════════════════════════════════════════════════════════
// نمای تقویمی کارها — تقویم شمسی با انتخاب چندروزه
// روی هر روز کلیک کنی انتخاب/لغو انتخاب می‌شود؛ کارهای روزهای انتخابی
// پایین تقویم دسته‌به‌دسته نشان داده می‌شوند.
// ═════════════════════════════════════════════════════════════════════════

const FA_WEEK_DAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']

function isoOf(y: number, m: number, d: number): string {
  const g = toGregorian(y, m, d)
  return `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`
}

// ─── پنل تقویم کارها — همیشه در سمت چپ، در همه‌ی نماها ─────────────────────────
// مینیمال: فقط روزها. انتخاب روز، کارهای نمای فعلی (لیست/جدول/کانبان) را فیلتر می‌کند.
// کلیک ساده = فقط همان روز · Ctrl+کلیک = افزودن/حذف روز · Shift+کلیک = بازه‌ی بین دو روز
type TasksCalType = 'shamsi' | 'gregorian' | 'qamari'

function TasksCalendarPanel({ tasks, selected, onDayClick, onClear, activeRange, onQuickRange }: {
  tasks: Task[]
  selected: string[]
  onDayClick: (iso: string, e: React.MouseEvent) => void
  onClear: () => void
  activeRange: 'today' | 'week' | null
  onQuickRange: (r: 'today' | 'week') => void
}) {
  const { settings } = useApp()
  const calType: TasksCalType = (settings as { tasksCalendarType?: TasksCalType }).tasksCalendarType ?? 'shamsi'
  const today = new Date()
  const todayJ = toShamsi(today)
  const todayISOStr = isoOf(todayJ.year, todayJ.month, todayJ.day)

  // وضعیت نما — بر اساس نوع تقویم
  const initial = (() => {
    if (calType === 'gregorian') return { y: today.getFullYear(), m: today.getMonth() + 1 }
    if (calType === 'qamari') { const h = toHijri(today); return { y: h.hy, m: h.hm } }
    return { y: todayJ.year, m: todayJ.month }
  })()
  const [view, setView] = useState(initial)
  // اگر نوع تقویم عوض شد، نما به ماه جاری همان تقویم می‌رود
  const [lastType, setLastType] = useState(calType)
  if (calType !== lastType) {
    setLastType(calType)
    setView(initial)
  }

  // هندسه‌ی ماه جاری در هر سه تقویم
  const totalDays = calType === 'gregorian' ? gregorianMonthDays(view.y, view.m)
    : calType === 'qamari' ? hijriMonthDays(view.y, view.m)
    : shamsiMonthDays(view.y, view.m)
  const startCol = calType === 'gregorian' ? gregorianMonthStartWeekDay(view.y, view.m)
    : calType === 'qamari' ? hijriMonthStartWeekDay(view.y, view.m)
    : shamsiMonthStartWeekDay(view.y, view.m)

  // تبدیل (سال، ماه، روز) در تقویم فعال → تاریخ ISO میلادی
  const dayToISO = (d: number): string => {
    if (calType === 'shamsi') return isoOf(view.y, view.m, d)
    let g
    if (calType === 'qamari') g = hijriToGregorianDate(view.y, view.m, d)
    else g = new Date(view.y, view.m - 1, d)
    return `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}`
  }

  const cells: (number | null)[] = [
    ...Array(startCol).fill(null),
    ...Array.from({ length: totalDays }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  // تعداد کار هر روز — از همان dueDate مشترک با کل برنامه
  const countByDay = new Map<string, number>()
  for (const t of tasks) {
    if (!t.dueDate) continue
    countByDay.set(t.dueDate, (countByDay.get(t.dueDate) ?? 0) + 1)
  }

  const prevMonth = () => setView(v => (v.m === 1 ? { y: v.y - 1, m: 12 } : { ...v, m: v.m - 1 }))
  const nextMonth = () => setView(v => (v.m === 12 ? { y: v.y + 1, m: 1 } : { ...v, m: v.m + 1 }))
  const goToday = () => setView(initial)

  return (
    <div style={{
      background: 'var(--bg-elevated)', borderRadius: 16,
      border: '1px solid var(--border)', padding: '12px 14px',
      boxShadow: 'var(--shadow-sm)', position: 'sticky', top: 16,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <button onClick={prevMonth} style={calNavBtn} aria-label="ماه قبل">›</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {selected.length > 0 && (
            <button
              onClick={onClear}
              title="پاک‌کردن انتخاب"
              style={{ ...calNavBtn, width: 26, height: 26, fontSize: 12, color: '#C07430', borderColor: 'rgba(242,166,90,0.4)' }}
            >✕</button>
          )}
          <button onClick={goToday} style={{ ...calNavBtn, width: 'auto', padding: '0 10px', fontSize: 10 }}>امروز</button>
        </div>
        <button onClick={nextMonth} style={calNavBtn} aria-label="ماه بعد">‹</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, marginBottom: 4, direction: 'rtl' }}>
        {FA_WEEK_DAYS.map(d => (
          <div key={d} style={{ textAlign: 'center', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>{d}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, direction: 'rtl' }}>
        {cells.map((d, i) => {
          if (!d) return <div key={i} />
          const iso = dayToISO(d)
          const isSel = selected.includes(iso)
          const isToday = iso === todayISOStr
          const count = countByDay.get(iso) ?? 0
          return (
            <button
              key={i}
              onClick={e => onDayClick(iso, e)}
              title={isSel ? 'حذف از انتخاب' : 'انتخاب روز'}
              style={{
                minHeight: 38, borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
                border: isSel ? '2px solid #4B3F72' : isToday ? '1.5px solid #F2A65A' : '1px solid var(--border)',
                background: isSel ? '#4B3F72' : isToday ? 'rgba(242,166,90,0.08)' : 'transparent',
                color: isSel ? 'white' : 'var(--text-primary)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                gap: 1, position: 'relative', transition: 'all 0.12s',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: isToday || isSel ? 800 : 500 }}>{toPersianNum(d)}</span>
              {count > 0 && (
                <span style={{
                  fontSize: 8.5, fontWeight: 800,
                  background: isSel ? '#F2A65A' : 'rgba(242,166,90,0.2)',
                  color: isSel ? '#241B3A' : 'var(--text-secondary)',
                  borderRadius: 99, padding: '0 5px',
                }}>{toPersianNum(count)}</span>
              )}
            </button>
          )
        })}
      </div>
      {/* دکمه‌های سریع — متصل به انتخاب تقویم */}
      <div style={{ marginTop: 10, display: 'flex', gap: 3, background: 'var(--bg-hover)', padding: '3px', borderRadius: 10 }}>
        {([
          { id: 'today' as const, label: 'امروز' },
          { id: 'week' as const, label: 'این هفته' },
        ]).map(r => (
          <button
            key={r.id}
            onClick={() => onQuickRange(r.id)}
            style={{
              flex: 1, padding: '5px 0', borderRadius: 8, border: 'none', cursor: 'pointer',
              fontSize: 11.5, fontFamily: 'inherit',
              fontWeight: activeRange === r.id ? 700 : 400,
              background: activeRange === r.id ? 'var(--bg-elevated)' : 'transparent',
              color: activeRange === r.id ? '#4B3F72' : 'var(--text-muted)',
              boxShadow: activeRange === r.id ? 'var(--shadow-sm)' : 'none',
              transition: 'all 0.15s',
            }}
          >
            {r.label}
          </button>
        ))}
      </div>
    </div>
  )
}
const calNavBtn: React.CSSProperties = {
  width: 30, height: 30, borderRadius: 8, border: '1px solid var(--border)',
  background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer',
  fontSize: 15, display: 'flex', alignItems: 'center', justifyContent: 'center',
  fontFamily: 'Vazirmatn',
}


// ─── Main Component ────────────────────────────────────────────────────────────

export default function Tasks() {
  const { tasks, setTasks, recurring, setRecurring, addRecurring, removeRecurring } = useApp()
  try { goalCache = load<{ id: number; title: string }[]>('lifeos.goals', []) } catch { goalCache = [] }

  // ── بررسی روزانه‌ی تسک‌های تکرارشونده (مدل «همان روز») ──
  // هیچ نمونه‌ای برای آینده ساخته نمی‌شود؛ هر روز فقط نمونه‌ی همان روز. اگر اپ
  // روزها باز نشده بود، روزهای گم‌شده تا سقف جبران می‌شوند. اجرا: لود اپ،
  // تغییر قالب‌ها، و عبور از نیمه‌شب در حین باز بودن اپ.
  const runDailyCheck = () => {
    let res: DailyCheckResult = { toAdd: [], toRemove: [], lastGeneratedByTemplate: {} }
    setTasks(ts => {
      res = dailyCheck(recurring, ts)
      if (res.toAdd.length === 0 && res.toRemove.length === 0) return ts
      let next = ts
      if (res.toRemove.length) next = next.filter(t => !res.toRemove.includes(t.id))
      const have = new Set(next.filter(x => x.templateId != null && x.occurrence).map(x => `${x.templateId}:${x.occurrence}`))
      const fresh = res.toAdd.filter(x => !have.has(`${x.templateId}:${x.occurrence}`))
      return fresh.length ? [...next, ...fresh] : next
    })
    // فقط وقتی مقداری واقعاً عوض می‌شود آرایه‌ی جدید برگردان — در غیر این صورت
    // همان رفرنس قبلی، تا effect به [recurring] دوباره اجرا نشود (حلقه‌ی رندر).
    setRecurring(rs => {
      let changed = false
      const next = rs.map(r => {
        const lg = res.lastGeneratedByTemplate[r.id]
        if (lg != null && r.lastGenerated !== lg) { changed = true; return { ...r, lastGenerated: lg } }
        return r
      })
      return changed ? next : rs
    })
  }
  useEffect(() => { runDailyCheck() }, [recurring]) // لود + تغییر قالب‌ها

  // عبور از نیمه‌شب در حین باز بودن اپ → نمونه‌ی روز جدید ساخته شود
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const now = new Date()
      const next = new Date(now)
      next.setHours(24, 0, 0, 0) // نیمه‌شبِ بعدی
      timer = setTimeout(() => { runDailyCheck(); schedule() }, next.getTime() - now.getTime() + 1000)
    }
    schedule()
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recurring])

  // ویرایش یک قالب تکرارشونده
  const [editingTemplate, setEditingTemplate] = useState<RecurringTemplate | null>(null)

  const openRecurringEdit = (task: Task) => {
    if (task.templateId == null) return
    const tpl = recurring.find(r => r.id === task.templateId)
    if (tpl) setEditingTemplate(tpl)
  }

  const saveRecurringEdit = (data: NewTaskData, tplId: number) => {
    const existing = recurring.find(r => r.id === tplId)
    if (!existing || !data.recurring) return
    const updated: RecurringTemplate = {
      ...existing,
      title: data.title, notes: data.notes, priority: data.priority,
      time: data.time, tags: data.tags, reminders: data.reminders,
      goalId: data.goalId, recurrence: data.recurring,
    }
    setRecurring(rs => rs.map(r => (r.id === tplId ? updated : r)))
    // مدل روزانه: ویرایش قالب فقط نمونه‌های آینده را هرس می‌کند (اگر میراث مدل
    // قدیم مانده باشند) و در صورت وقوعِ امروز، نمونه‌ی امروز را می‌سازد/به‌روز می‌کند.
    const { toAdd, toRemove, toUpdate, lastGenerated } = applyTemplateChange(updated, tasks)
    setTasks(ts => {
      let next = ts
      if (toRemove.length) next = next.filter(t => !toRemove.includes(t.id))
      if (toUpdate.length) {
        const upd = new Map(toUpdate.map(t => [t.id, t]))
        next = next.map(t => (upd.has(t.id) ? upd.get(t.id)! : t))
      }
      if (toAdd.length) {
        const have = new Set(next.filter(x => x.templateId != null && x.occurrence).map(x => `${x.templateId}:${x.occurrence}`))
        next = [...next, ...toAdd.filter(x => !have.has(`${x.templateId}:${x.occurrence}`))]
      }
      return next
    })
    if (lastGenerated != null) {
      setRecurring(rs => rs.map(r => (r.id === tplId ? { ...r, lastGenerated } : r)))
    }
    setEditingTemplate(null)
  }

  const deleteRecurringSeries = (tplId: number) => {
    // مدل روزانه: فقط قالب حذف می‌شود — نمونه‌های قبلاًساخته (تاریخچه و امروز)
    // می‌مانند؛ چون قالب دیگر وجود ندارد، هیچ نمونه‌ی جدیدی هم تولید نمی‌شود.
    removeRecurring(tplId)
    setEditingTemplate(null)
  }

  const deleteTask = (id: number) => {
    setTasks(ts => ts.filter(t => t.id !== id))
  }

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try { return (localStorage.getItem('lifeos.tasks.view') as ViewMode) || 'list' } catch { return 'list' }
  })
  const persistView = (v: ViewMode) => { setViewMode(v); try { localStorage.setItem('lifeos.tasks.view', v) } catch {} }
  const [filter, setFilter] = useState<Priority | 'all'>('all')
  const [showAdd, setShowAdd] = useState(false)

  const todayISOStr = (() => {
    const n = new Date()
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
  })()

  // ── انتخاب روزهای تقویم — فیلتر همه‌ی نماها ──
  // کلیک ساده = فقط همان روز · Ctrl/⌘+کلیک = افزودن/حذف روز · Shift+کلیک = بازه از لنگر تا روز
  const [selectedDays, setSelectedDays] = useState<string[]>([todayISOStr])
  const [anchorDay, setAnchorDay] = useState<string | null>(todayISOStr)
  const [quickRange, setQuickRange] = useState<'today' | 'week' | null>('today')

  // روزهای شنبه تا جمعه‌ی هفته‌ی جاری
  const weekISO = () => {
    const now = new Date()
    const sinceSat = (now.getDay() + 1) % 7
    const sat = new Date(now)
    sat.setDate(now.getDate() - sinceSat)
    const out: string[] = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(sat)
      d.setDate(sat.getDate() + i)
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
    }
    return out
  }

  const applyQuickRange = (r: 'today' | 'week') => {
    const days = r === 'today' ? [todayISOStr] : weekISO()
    setSelectedDays(days)
    setAnchorDay(days[0])
    setQuickRange(r)
  }

  const handleDayClick = (iso: string, e: React.MouseEvent) => {
    setQuickRange(null) // انتخاب دستی — هایلایت دکمه‌های سریع خاموش می‌شود
    if (e.shiftKey && anchorDay) {
      const [a, b] = [anchorDay, iso].sort()
      const out: string[] = []
      const cur = new Date(a + 'T00:00:00')
      const end = new Date(b + 'T00:00:00')
      while (cur <= end && out.length < 400) {
        out.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`)
        cur.setDate(cur.getDate() + 1)
      }
      setSelectedDays(out)
    } else if (e.ctrlKey || e.metaKey) {
      setSelectedDays(sel => (sel.includes(iso) ? sel.filter(s => s !== iso) : [...sel, iso]))
      setAnchorDay(iso)
    } else {
      // کلیک ساده: اگر فقط همین روز انتخاب بود → پاک‌کردن (نمایش همه)
      setSelectedDays(sel => (sel.length === 1 && sel[0] === iso ? [] : [iso]))
      setAnchorDay(iso)
    }
  }

  const clearSelection = () => { setSelectedDays([]); setAnchorDay(null); setQuickRange(null) }

  // ── فیلترهای سبک Notion ──
  const [activeFilters, setActiveFilters] = useState<string[]>([])
  const [filterOpen, setFilterOpen] = useState(false)
  const toggleFilter = (id: string) =>
    setActiveFilters(fs => (fs.includes(id) ? fs.filter(f => f !== id) : [...fs, id]))
  const resetAll = () => { setActiveFilters([]); clearSelection() }

  const visible = tasks.filter(t => filter === 'all' || t.priority === filter)
  // فیلتر روزهای انتخاب‌شده‌ی تقویم — روی نمای فعال اعمال می‌شود
  const dayFiltered = selectedDays.length === 0
    ? visible
    : visible.filter(t => t.dueDate && selectedDays.includes(t.dueDate))
  // فیلترهای فعال — ترکیب با AND روی نتیجه‌ی روزها
  const filtered = activeFilters.length === 0
    ? dayFiltered
    : dayFiltered.filter(t => activeFilters.every(id => TASK_FILTERS.find(f => f.id === id)?.test(t) ?? true))
  // شمارنده‌ها همیشه از «نمای فعال» محاسبه می‌شوند — همگام با لیست
  // (باگ قبلی: هدر از visible می‌شمرد ولی لیست filtered را نشان می‌داد)
  const done = filtered.filter(t => t.done).length

  const toggle = (id: number) =>
    setTasks(ts => ts.map(t =>
      t.id === id ? { ...t, done: !t.done, status: !t.done ? 'done' : 'todo' } : t
    ))

  // چرخه‌ی وضعیت: انجام نشده → در حال انجام → انجام شده → انجام نشده
  const cycleStatus = (id: number) =>
    setTasks(ts => ts.map(t => {
      if (t.id !== id) return t
      const order = ['todo', 'doing', 'done'] as const
      const next = order[(order.indexOf(t.status ?? 'todo') + 1) % 3]
      return { ...t, status: next, done: next === 'done' }
    }))

  const moveStatus = (id: number, status: 'todo' | 'doing' | 'done') =>
    setTasks(ts => ts.map(t =>
      t.id === id ? { ...t, status, done: status === 'done' } : t
    ))

  const newTaskInitial: TaskDialogInitial | null = editingTemplate
    ? {
        title: editingTemplate.title,
        notes: editingTemplate.notes,
        priority: editingTemplate.priority,
        project: editingTemplate.project,
        energy: editingTemplate.energy,
        time: editingTemplate.time,
        tags: editingTemplate.tags,
        reminders: editingTemplate.reminders,
        goalId: editingTemplate.goalId,
        recurring: editingTemplate.recurrence,
        recurringTemplateId: editingTemplate.id,
      }
    : null

  const handleSaveTask = (data: NewTaskData) => {
    // ویرایش یک تسک تکرارشونده
    if (editingTemplate) {
      saveRecurringEdit(data, editingTemplate.id)
      return
    }
    // ساخت تسک تکرارشونده — قالب + نمونه‌های اولیه
    if (data.recurring) {
      const tpl: RecurringTemplate = {
        id: Date.now(),
        title: data.title,
        priority: data.priority,
        project: 'عمومی',
        energy: 1,
        time: data.time,
        tags: data.tags,
        notes: data.notes,
        goalId: data.goalId,
        reminders: data.reminders,
        recurrence: data.recurring,
        createdAt: Date.now(),
      }
      addRecurring(tpl)
      const instances = seedTemplate(tpl)
      if (instances.length) {
        setTasks(ts => {
          const have = new Set(ts.filter(x => x.templateId != null && x.occurrence).map(x => `${x.templateId}:${x.occurrence}`))
          const fresh = instances.filter(x => !have.has(`${x.templateId}:${x.occurrence}`))
          return fresh.length ? [...ts, ...fresh] : ts
        })
      }
      return
    }
    // تسک عادی
    setTasks(ts => [...ts, {
      id: Date.now(), title: data.title, done: false,
      priority: data.priority, project: 'عمومی', due: data.due,
      energy: 1, status: 'todo',
      notes: data.notes, goalId: data.goalId, dueDate: data.dueDate,
      time: data.time, tags: data.tags, reminders: data.reminders,
    }])
  }

  return (
    <div style={{ padding: '32px 36px 40px', minHeight: '100%' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.03em' }}>
            کارها و تسک‌ها
          </h1>
          <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>
            {toPersianNum(done)} از {toPersianNum(filtered.length)} تسک انجام شده
            {selectedDays.length > 0 && (
              <span style={{ fontSize: 11, color: '#6E9FFF' }}>
                {' '}· فیلتر روز: {toPersianNum(selectedDays.length)} روز انتخاب شده
              </span>
            )}
            {activeFilters.length > 0 && (
              <span style={{ fontSize: 11, color: 'var(--accent-ink)' }}>
                {' '}· {toPersianNum(activeFilters.length)} فیلتر فعال
              </span>
            )}
          </p>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          style={{
            background: '#F2A65A', color: '#241B3A', border: 'none',
            borderRadius: 12, padding: '10px 20px', fontSize: 14, fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 8px rgba(242,166,90,0.35)',
            transition: 'transform 0.1s',
          }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.transform = 'translateY(-1px)'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.transform = 'translateY(0)'}
        >
          + تسک جدید
        </button>
      </div>
      <div className="synapse-line" style={{ height: 2.5, width: 140, borderRadius: 99, marginBottom: 20 }} />

      {/* Toolbar: View Switcher */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginBottom: 18 }}>
        {/* View mode switcher */}
        <div style={{
          display: 'inline-flex', gap: 0, background: 'var(--bg-hover)',
          padding: '3px', borderRadius: 10, border: '1px solid var(--border)',
        }}>
          {views.map(v => (
            <button
              key={v.id}
              onClick={() => persistView(v.id)}
              title={v.label}
              style={{
                padding: '5px 12px', borderRadius: 7, border: 'none', cursor: 'pointer',
                background: viewMode === v.id ? '#4B3F72' : 'transparent',
                color: viewMode === v.id ? '#fff' : 'var(--text-muted)',
                fontSize: 13, fontWeight: viewMode === v.id ? 700 : 400, transition: 'all 0.2s ease',
                display: 'flex', alignItems: 'center', gap: 4, letterSpacing: -0.2,
              }}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                {v.id === 'list' && <><line x1="2" y1="3" x2="14" y2="3"/><line x1="2" y1="8" x2="14" y2="8"/><line x1="2" y1="13" x2="14" y2="13"/></>}
                {v.id === 'kanban' && <><rect x="1" y="2" width="4" height="12" rx="1"/><rect x="6" y="5" width="4" height="9" rx="1"/><rect x="11" y="3" width="4" height="11" rx="1"/></>}
              </svg>
              <span style={{ fontSize: 11 }}>{v.label}</span>
            </button>
          ))}
          {/* Filter badge */}
          <div style={{ width: 1, background: 'var(--border)', margin: '3px 4px' }} />
          <select
            value={filter}
            onChange={e => setFilter(e.target.value as Priority | 'all')}
            style={{
              background: 'transparent', border: 'none', color: 'var(--text-muted)',
              fontSize: 11, cursor: 'pointer', fontFamily: 'Vazirmatn',
              outline: 'none', padding: '0 4px',
            }}
          >
            <option value="all">همه</option>
            <option value="high">اولویت بالا</option>
            <option value="med">اولویت متوسط</option>
            <option value="low">اولویت پایین</option>
          </select>
        </div>
      </div>

      {/* ── نوار فیلتر (سبک Notion) ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        {/* همه — پاک‌کردن فیلترها و انتخاب روزها */}
        <button
          onClick={resetAll}
          style={{
            padding: '5px 14px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5,
            border: activeFilters.length === 0 && selectedDays.length === 0 ? '1.5px solid #4B3F72' : '1px solid var(--border)',
            background: activeFilters.length === 0 && selectedDays.length === 0 ? 'rgba(75,63,114,0.1)' : 'transparent',
            color: activeFilters.length === 0 && selectedDays.length === 0 ? '#4B3F72' : 'var(--text-muted)',
            fontWeight: activeFilters.length === 0 && selectedDays.length === 0 ? 700 : 400,
            transition: 'all 0.15s',
          }}
        >همه</button>

        {/* دکمه‌ی فیلتر */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={() => setFilterOpen(o => !o)}
            style={{
              padding: '5px 14px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5,
              border: filterOpen || activeFilters.length > 0 ? '1.5px solid #6E9FFF' : '1px solid var(--border)',
              background: filterOpen || activeFilters.length > 0 ? 'rgba(110,159,255,0.1)' : 'transparent',
              color: filterOpen || activeFilters.length > 0 ? '#4B6FCC' : 'var(--text-muted)',
              display: 'flex', alignItems: 'center', gap: 5, transition: 'all 0.15s',
            }}
          >
            ⚙︎ فیلتر {activeFilters.length > 0 && <span style={{ background: '#6E9FFF', color: 'white', borderRadius: 99, padding: '0 6px', fontSize: 10, fontWeight: 700 }}>{toPersianNum(activeFilters.length)}</span>}
          </button>

          {/* پاپ‌آور فیلترها */}
          {filterOpen && (
            <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 29 }} onClick={() => setFilterOpen(false)} />
              <div style={{
                position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 30, minWidth: 250,
                background: 'var(--bg-elevated)', borderRadius: 14, border: '1px solid var(--border)',
                boxShadow: 'var(--shadow)', padding: '12px 14px',
              }}>
                {FILTER_GROUPS.map(g => (
                  <div key={g} style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5 }}>{g}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {TASK_FILTERS.filter(f => f.group === g).map(f => {
                        const on = activeFilters.includes(f.id)
                        return (
                          <button
                            key={f.id}
                            onClick={() => toggleFilter(f.id)}
                            style={{
                              display: 'flex', alignItems: 'center', gap: 5,
                              padding: '4px 10px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11,
                              border: on ? '1px solid #4B3F72' : '1px solid var(--border)',
                              background: on ? 'rgba(75,63,114,0.12)' : 'transparent',
                              color: on ? '#4B3F72' : 'var(--text-muted)',
                              fontWeight: on ? 700 : 400, transition: 'all 0.12s',
                            }}
                          >
                            <span style={{
                              width: 12, height: 12, borderRadius: 3.5, fontSize: 8, lineHeight: '12px',
                              border: on ? 'none' : '1.5px solid var(--border-strong)',
                              background: on ? '#4B3F72' : 'transparent', color: 'white', textAlign: 'center', flexShrink: 0,
                            }}>{on ? '✓' : ''}</span>
                            {f.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* چیپ فیلترهای فعال */}
        {activeFilters.map(id => {
          const f = TASK_FILTERS.find(x => x.id === id)
          if (!f) return null
          return (
            <button
              key={id}
              onClick={() => toggleFilter(id)}
              title="حذف فیلتر"
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '5px 12px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11,
                border: '1px solid var(--border-strong)', background: 'var(--accent-soft)', color: 'var(--accent-ink)', fontWeight: 600,
              }}
            >
              {f.label} <span style={{ fontSize: 10 }}>✕</span>
            </button>
          )
        })}
        {activeFilters.length > 1 && (
          <button
            onClick={() => setActiveFilters([])}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 10.5, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            پاک‌کردن فیلترها
          </button>
        )}
      </div>

      {/* ── چیدمان اصلی: تقویم همیشه سمت چپ + نمای فعال ── */}
      <div style={{ display: 'flex', flexDirection: 'row-reverse', gap: 16, alignItems: 'flex-start' }}>
        <div style={{ width: 280, flexShrink: 0 }}>
          <TasksCalendarPanel tasks={visible} selected={selectedDays} onDayClick={handleDayClick} onClear={clearSelection} activeRange={quickRange} onQuickRange={applyQuickRange} />
          {/* آمار روز — زیر تقویم، جمع‌وجور */}
          <div style={{ background: 'var(--bg-elevated)', borderRadius: 14, border: '1px solid var(--border)', padding: '10px 12px', boxShadow: 'var(--shadow-sm)', marginTop: 12 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>آمار روز</div>
            {[
              { label: 'انجام شده', value: `${toPersianNum(done)} از ${toPersianNum(filtered.length)}`, color: '#F2A65A' },
              { label: 'باقی‌مانده', value: toPersianNum(filtered.length - done), color: '#6E9FFF' },
              { label: 'یادآوری‌دار', value: toPersianNum(filtered.filter(t => (t.reminders?.length ?? 0) > 0).length), color: 'var(--accent-ink)' },
            ].map(s => (
              <div key={s.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{s.label}</span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: s.color }}>{s.value}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
      {/* View: List */}      {viewMode === 'list' && (
        <div>
            {filtered.filter(t => !t.done).map(task => (
              <TaskRow key={task.id} task={task} onToggle={toggle} onCycleStatus={cycleStatus} onEditRecurring={openRecurringEdit} onDelete={deleteTask} />
            ))}

            {filtered.filter(t => t.done).length > 0 && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '12px 0 6px' }}>
                  <div style={{ height: 1, flex: 1, background: 'var(--border)' }} />
                  <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                    ✓ انجام شده ({toPersianNum(filtered.filter(t => t.done).length)})
                  </span>
                  <div style={{ height: 1, flex: 1, background: 'var(--border)' }} />
                </div>
                {filtered.filter(t => t.done).map(task => (
                  <TaskRow key={task.id} task={task} onToggle={toggle} onCycleStatus={cycleStatus} onEditRecurring={openRecurringEdit} onDelete={deleteTask} />
                ))}
              </>
            )}

            {filtered.length === 0 && (
              <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-muted)', fontSize: 14 }}>
                <div style={{ fontSize: 40, marginBottom: 12 }}>🎉</div>
                همه تسک‌ها انجام شدن!
              </div>
            )}
          </div>
      )}

      {/* View: Kanban */}
      {viewMode === 'kanban' && (
        <KanbanView tasks={filtered} onToggle={toggle} onMoveStatus={moveStatus} />
      )}

        </div>
      </div>

      {/* مودال تسک جدید / ویرایش تکرارشونده */}
      <TaskDialog
        open={showAdd || editingTemplate != null}
        onClose={() => { setShowAdd(false); setEditingTemplate(null) }}
        onSave={handleSaveTask}
        initial={editingTemplate ? newTaskInitial : null}
        onDeleteRecurring={editingTemplate ? deleteRecurringSeries : undefined}
      />
    </div>
  )
}
