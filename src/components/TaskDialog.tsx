// ═══════════════════════════════════════════════════════════════════════════════
// TaskDialog — مودال «تسک جدید» با عنوان، توضیحات، تاریخ، اولویت و اتصال به هدف
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react'
import { load, type Priority, type Recurrence, type RecurrenceFreq } from '../lib/store'
import { todayISO, addDaysISO, dueLabelFromISO } from '../lib/task-utils'
import { WEEKDAY_NAMES_SHORT, WEEKDAY_NAMES_FA } from '../lib/recurrence'
import ShamsiDatePicker from './ShamsiDatePicker'
import DateTimePicker from './DateTimePicker'
import TimeField from './time/TimeField'
import { useTimeFormat } from '../lib/time/useTimeFormat'

export interface NewTaskData {
  title: string
  notes?: string
  dueDate?: string   // ISO YYYY-MM-DD
  due: string        // برچسب: امروز / فردا / این هفته / ...
  priority: Priority
  goalId?: number
  time?: string          // HH:MM
  tags?: string[]
  reminders?: string[]   // ISO datetime — حداکثر ۲
  recurring?: Recurrence // اگر ست باشد، تسک تکرارشونده ساخته می‌شود
}

/** پیش‌پر کردن مودال — برای ویرایش یک تسک تکرارشونده */
export interface TaskDialogInitial {
  title: string
  notes?: string
  priority: Priority
  project: string
  energy: 1 | 2 | 3
  time?: string
  tags?: string[]
  reminders?: string[]
  goalId?: number
  recurring?: Recurrence
  recurringTemplateId: number
}

interface GoalLite { id: number; title: string }

const FREQ_LABELS: Record<RecurrenceFreq, string> = {
  daily: 'روزانه', weekly: 'هفتگی', monthly: 'ماهانه', yearly: 'سالانه',
}
const WEEKDAY_LABELS: Record<number, string> = {
  0: 'شنبه', 1: 'یکشنبه', 2: 'دوشنبه', 3: 'سه‌شنبه', 4: 'چهارشنبه', 5: 'پنجشنبه', 6: 'جمعه',
}

const PRIORITIES: { id: Priority; label: string; color: string }[] = [
  { id: 'high', label: 'بالا', color: '#F2A65A' },
  { id: 'med', label: 'متوسط', color: '#6E9FFF' },
  { id: 'low', label: 'پایین', color: '#9a90b8' },
]



const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-hover)',
  border: '1.5px solid var(--border)', borderRadius: 10,
  padding: '9px 12px', fontSize: 13, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
  transition: 'border-color 0.15s',
}

export default function TaskDialog({ open, onClose, onSave, initial, onDeleteRecurring, defaultDueDate }: {
  open: boolean
  onClose: () => void
  onSave: (data: NewTaskData) => void
  initial?: TaskDialogInitial | null
  onDeleteRecurring?: (templateId: number) => void
  /** تاریخ پیش‌فرض (ISO) — مثلاً روزِ انتخاب‌شده‌ی داشبورد؛ «بدون تاریخ» همچنان آزاد است */
  defaultDueDate?: string
}) {
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [dueDate, setDueDate] = useState<string>(todayISO())
  const [hasDate, setHasDate] = useState(true)
  const [priority, setPriority] = useState<Priority>('med')
  const [goalId, setGoalId] = useState<string>('')
  const [goals, setGoals] = useState<GoalLite[]>([])
  // ── فیلدهای جدید: زمان، تگ، یادآوری ──
  const [time, setTime] = useState('')
  const [tagsRaw, setTagsRaw] = useState('')
  const [rem1, setRem1] = useState('')
  const [rem2, setRem2] = useState('')
  // ── تکرارشونده ──
  const [recurringOn, setRecurringOn] = useState(false)
  const [recFreq, setRecFreq] = useState<RecurrenceFreq>('weekly')
  const [recInterval, setRecInterval] = useState('1')
  const [recWeekDays, setRecWeekDays] = useState<number[]>([0])
  const [recMonthDay, setRecMonthDay] = useState(String(new Date().getDate()))
  const [recMonth, setRecMonth] = useState(String(new Date().getMonth() + 1))
  const [recEndDate, setRecEndDate] = useState('')

  const isEdit = initial?.recurringTemplateId != null
  const { format: timeFmt, accent: timeAccent } = useTimeFormat()

  // گارد پیش‌پر کردن: فقط وقتی مودال باز می‌شود یا قالب عوض شود اعمال شود —
  // نه در هر رندرِ والد (والد ممکن است هر بار آبجکت initial جدید بسازد و
  // بدون این گارد، تایپ کاربر وسط کار پاک می‌شد).
  const appliedKeyRef = useRef('')

  // لیست اهداف برای اتصال
  useEffect(() => {
    if (!open) return
    try { setGoals(load<GoalLite[]>('lifeos.goals', [])) } catch { setGoals([]) }
  }, [open])

  // پیش‌پر کردن از حالت ویرایش یا ریست برای حالت جدید
  useEffect(() => {
    if (!open) { appliedKeyRef.current = ''; return }
    const key = initial ? `tpl:${initial.recurringTemplateId}` : 'new'
    if (key === appliedKeyRef.current) return // همین حالت قبلاً اعمال شده — دست نزن
    appliedKeyRef.current = key
    if (initial) {
      setTitle(initial.title); setNotes(initial.notes ?? '')
      setDueDate(todayISO()); setHasDate(false)
      setPriority(initial.priority); setGoalId(initial.goalId != null ? String(initial.goalId) : '')
      setTime(initial.time ?? ''); setTagsRaw((initial.tags ?? []).join('، '))
      setRem1(initial.reminders?.[0] ?? ''); setRem2(initial.reminders?.[1] ?? '')
      if (initial.recurring) {
        setRecurringOn(true)
        setRecFreq(initial.recurring.freq)
        setRecInterval(String(initial.recurring.interval || 1))
        setRecWeekDays(initial.recurring.weekDays?.length ? initial.recurring.weekDays : [0])
        setRecMonthDay(String(initial.recurring.monthDay ?? new Date().getDate()))
        setRecMonth(String(initial.recurring.month ?? new Date().getMonth() + 1))
        setRecEndDate(initial.recurring.endDate ?? '')
      } else {
        setRecurringOn(false)
      }
    } else {
      setTitle(''); setNotes(''); setDueDate(defaultDueDate ?? todayISO()); setHasDate(true)
      setPriority('med'); setGoalId(''); setTime(''); setTagsRaw(''); setRem1(''); setRem2('')
      setRecurringOn(false); setRecFreq('weekly'); setRecInterval('1')
      setRecWeekDays([0]); setRecMonthDay(String(new Date().getDate()))
      setRecMonth(String(new Date().getMonth() + 1)); setRecEndDate('')
    }
  }, [open, initial])

  if (!open) return null

  const toggleWeekDay = (d: number) =>
    setRecWeekDays(ds => (ds.includes(d) ? ds.filter(x => x !== d) : [...ds, d].sort()))

  const buildRecurrence = (): Recurrence | undefined => {
    if (!recurringOn) return undefined
    const interval = Math.max(1, Number(recInterval) || 1)
    if (recFreq === 'weekly' && recWeekDays.length === 0) return undefined // حداقل یک روز باید انتخاب شود
    return {
      freq: recFreq,
      interval,
      weekDays: recFreq === 'weekly' ? recWeekDays : [],
      monthDay: recFreq === 'monthly' || recFreq === 'yearly' ? Math.max(1, Number(recMonthDay) || 1) : undefined,
      month: recFreq === 'yearly' ? Math.max(1, Math.min(12, Number(recMonth) || 1)) : undefined,
      endDate: recEndDate || undefined,
    }
  }

  const submit = () => {
    if (!title.trim()) return
    const tags = tagsRaw.split(/[,،\s]+/).map(t => t.trim()).filter(Boolean)
    const reminders = [rem1, rem2].filter(Boolean)
    const recurring = buildRecurrence()
    if (recurringOn && !recurring && recFreq === 'weekly') return // روزی انتخاب نشده
    onSave({
      title: title.trim(),
      notes: notes.trim() || undefined,
      dueDate: hasDate ? dueDate : undefined,
      due: hasDate ? dueLabelFromISO(dueDate) : 'بعداً',
      priority,
      goalId: goalId ? Number(goalId) : undefined,
      time: time || undefined,
      tags: tags.length ? tags : undefined,
      reminders: reminders.length ? reminders : undefined,
      recurring,
    })
    onClose()
  }

  // اگر روزِ پیش‌فرض جزو سه چیپ استاندارد نباشد (مثلاً روزِ انتخاب‌شده‌ی داشبورد)،
  // خودش هم به‌عنوان چیپ اول می‌آید تا با یک کلیک قابل انتخاب باشد.
  const quickDates: { label: string; iso: string }[] = [
    ...(defaultDueDate && ![todayISO(), addDaysISO(1), addDaysISO(7)].includes(defaultDueDate)
      ? [{ label: dueLabelFromISO(defaultDueDate), iso: defaultDueDate }]
      : []),
    { label: 'امروز', iso: todayISO() },
    { label: 'فردا', iso: addDaysISO(1) },
    { label: 'یک هفته بعد', iso: addDaysISO(7) },
  ]

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        background: 'rgba(36,27,58,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      onKeyDown={e => { if (e.key === 'Escape') onClose() }}
    >
      <div className="fade-up" style={{
        background: 'var(--bg-elevated)', borderRadius: 20, padding: '22px 24px',
        width: 520, maxWidth: '94vw', maxHeight: '90vh', overflowY: 'auto',
        boxShadow: '0 24px 64px rgba(0,0,0,0.3)', border: '1px solid var(--border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
            {isEdit ? '🔁 ویرایش تسک تکرارشونده' : '➕ تسک جدید'}
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 18 }}>×</button>
        </div>

        {/* عنوان */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>عنوان *</div>
          <input
            autoFocus
            value={title}
            onChange={e => setTitle(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') submit() }}
            placeholder="چه کاری باید انجام بشه؟"
            style={inputStyle}
            onFocus={e => (e.target.style.borderColor = '#6E9FFF')}
            onBlur={e => (e.target.style.borderColor = 'var(--border)')}
          />
        </div>

        {/* توضیحات */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>توضیحات</div>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="اگر جزئیاتی دارد بنویس..."
            rows={3}
            style={{ ...inputStyle, resize: 'none', lineHeight: 1.7 }}
            onFocus={e => (e.target.style.borderColor = '#6E9FFF')}
            onBlur={e => (e.target.style.borderColor = 'var(--border)')}
          />
        </div>

        {/* تاریخ */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>📅 تاریخ</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-muted)', cursor: 'pointer' }}>
              <input type="checkbox" checked={hasDate} onChange={e => setHasDate(e.target.checked)} />
              بدون تاریخ
            </label>
          </div>
          {hasDate && (
            <>
              <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                {quickDates.map(q => (
                  <button
                    key={q.label}
                    onClick={() => setDueDate(q.iso)}
                    style={{
                      padding: '4px 12px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit',
                      fontSize: 11, fontWeight: 600,
                      border: `1.5px solid ${dueDate === q.iso ? '#4B3F72' : 'var(--border)'}`,
                      background: dueDate === q.iso ? '#4B3F72' : 'transparent',
                      color: dueDate === q.iso ? 'white' : 'var(--text-muted)',
                    }}
                  >{q.label}</button>
                ))}
              </div>
              <ShamsiDatePicker value={dueDate} onChange={setDueDate} />
            </>
          )}
        </div>

        {/* ساعت انجام */}
        <div style={{ marginBottom: 12 }}>
          <TimeField
            label="🕐 ساعت انجام"
            value={time}
            onChange={setTime}
            format={timeFmt}
            accent={timeAccent}
            width={220}
            relativeOptions={false}
          />
        </div>

        {/* تگ‌ها */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>🏷️ تگ‌ها</div>
          <input
            value={tagsRaw}
            onChange={e => setTagsRaw(e.target.value)}
            placeholder="با کاما جدا کن — مثلاً: کار، فوری، خانه"
            style={inputStyle}
            onFocus={e => (e.target.style.borderColor = '#6E9FFF')}
            onBlur={e => (e.target.style.borderColor = 'var(--border)')}
          />
        </div>

        {/* یادآوری‌ها — تا ۲ عدد */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>🔔 یادآوری‌ها (حداکثر ۲)</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <DateTimePicker
              value={rem1}
              onChange={setRem1}
              clearable={rem2 !== ''}
              onClear={() => {
                // پاک‌کردن اولی: دومی به‌جای آن می‌آید (سفارش حفظ می‌شود)
                setRem1(rem2); setRem2('')
              }}
            />
            {rem1 !== '' && (
              <DateTimePicker
                value={rem2}
                onChange={setRem2}
                clearable
                onClear={() => setRem2('')}
              />
            )}
            {rem1 === '' && (
              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                برای افزودن یادآوری، روی فیلد بالا کلیک کن — تقویم شمسی و میلادی هر دو در دسترس است.
              </div>
            )}
            <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>سر هر یادآوری، توست داخل اپ (و نوتیفیکیشن اگر اجازه داده باشی) می‌آید.</div>
          </div>
        </div>

        {/* ── تکرارشونده ── */}
        <div style={{ marginBottom: 18, border: '1px solid var(--border)', borderRadius: 12, padding: '12px 14px', background: 'var(--bg-hover/50)' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', cursor: 'pointer', marginBottom: recurringOn ? 12 : 0 }}>
            <input
              type="checkbox"
              checked={recurringOn}
              onChange={e => setRecurringOn(e.target.checked)}
              style={{ accentColor: '#4B3F72', width: 16, height: 16, cursor: 'pointer' }}
            />
            🔁 تکرارشونده — خودکار ساخته شود
          </label>

          {recurringOn && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* نوع تکرار + فاصله */}
              <div style={{ display: 'flex', gap: 8 }}>
                <select value={recFreq} onChange={e => setRecFreq(e.target.value as RecurrenceFreq)} style={{ ...inputStyle, cursor: 'pointer', flex: 1, width: 'auto' }}>
                  {(Object.keys(FREQ_LABELS) as RecurrenceFreq[]).map(f => (
                    <option key={f} value={f}>{FREQ_LABELS[f]}</option>
                  ))}
                </select>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>هر</span>
                  <input
                    type="number" min={1} value={recInterval}
                    onChange={e => setRecInterval(e.target.value)}
                    style={{ ...inputStyle, width: 56, textAlign: 'center' }}
                  />
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {{ daily: 'روز', weekly: 'هفته', monthly: 'ماه', yearly: 'سال' }[recFreq]}
                  </span>
                </div>
              </div>

              {/* هفتگی: انتخاب روزها */}
              {recFreq === 'weekly' && (
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5 }}>
                    روزهای هفته (چندتایی انتخاب کن):
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {WEEKDAY_NAMES_SHORT.map((short, i) => {
                      const on = recWeekDays.includes(i)
                      return (
                        <button
                          key={i}
                          onClick={() => toggleWeekDay(i)}
                          title={WEEKDAY_LABELS[i]}
                          style={{
                            minWidth: 36, padding: '6px 8px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
                            fontSize: 11.5, fontWeight: 700,
                            border: `1.5px solid ${on ? '#4B3F72' : 'var(--border)'}`,
                            background: on ? '#4B3F72' : 'transparent',
                            color: on ? 'white' : 'var(--text-muted)',
                          }}
                        >{short}</button>
                      )
                    })}
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <button
                      onClick={() => setRecWeekDays([0, 1, 2, 3, 4, 5, 6])}
                      style={{ border: 'none', background: 'transparent', color: '#6E9FFF', fontSize: 10.5, cursor: 'pointer', fontFamily: 'inherit' }}
                    >همه‌ی روزها</button>
                    <button
                      onClick={() => setRecWeekDays([0, 2, 4])}
                      style={{ border: 'none', background: 'transparent', color: '#6E9FFF', fontSize: 10.5, cursor: 'pointer', fontFamily: 'inherit' }}
                    >شنبه، دوشنبه، چهارشنبه</button>
                  </div>
                </div>
              )}

              {/* ماهانه: روز ماه — سالانه: ماه و روز */}
              {(recFreq === 'monthly' || recFreq === 'yearly') && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {recFreq === 'yearly' && (
                    <select value={recMonth} onChange={e => setRecMonth(e.target.value)} style={{ ...inputStyle, cursor: 'pointer', width: 'auto', flex: 1 }}>
                      {['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'].map((m, i) => (
                        <option key={m} value={String(i + 1)}>{m}</option>
                      ))}
                    </select>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>روز</span>
                    <input
                      type="number" min={1} max={31} value={recMonthDay}
                      onChange={e => setRecMonthDay(e.target.value)}
                      style={{ ...inputStyle, width: 64, textAlign: 'center' }}
                    />
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>هر ماه</span>
                  </div>
                </div>
              )}

              {/* پایان اختیاری */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>پایان (اختیاری):</span>
                <ShamsiDatePicker value={recEndDate} onChange={setRecEndDate} />
              </div>

              <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.7 }}>
                نمونه‌ی هر تکرار به‌صورت یک تسک جدا ساخته می‌شود؛ انجام‌دادن یکی روی بقیه اثر ندارد.
              </div>
            </div>
          )}
        </div>

        {/* اولویت */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>اولویت</div>
          <div style={{ display: 'flex', gap: 6 }}>
            {PRIORITIES.map(p => (
              <button
                key={p.id}
                onClick={() => setPriority(p.id)}
                style={{
                  flex: 1, padding: '7px 0', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 12, fontWeight: 600,
                  border: `1.5px solid ${priority === p.id ? p.color : 'var(--border)'}`,
                  background: priority === p.id ? `${p.color}22` : 'transparent',
                  color: priority === p.id ? p.color : 'var(--text-muted)',
                }}
              >{p.label}</button>
            ))}
          </div>
        </div>

        {/* اتصال به هدف */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>🎯 اتصال به هدف</div>
          <select
            value={goalId}
            onChange={e => setGoalId(e.target.value)}
            style={{ ...inputStyle, cursor: 'pointer' }}
          >
            <option value="">— بدون هدف —</option>
            {goals.map(g => (
              <option key={g.id} value={String(g.id)}>{g.title}</option>
            ))}
          </select>
        </div>

        {/* دکمه‌ها */}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
          {isEdit && onDeleteRecurring && (
            <button
              onClick={() => { onDeleteRecurring(initial!.recurringTemplateId); onClose() }}
              style={{
                padding: '9px 16px', borderRadius: 10, border: '1px solid rgba(224,90,90,0.4)',
                background: 'rgba(224,90,90,0.08)', color: '#E05A5A', fontSize: 12.5,
                cursor: 'pointer', fontFamily: 'inherit', marginRight: 'auto',
              }}
            >🗑 حذف کل تکرارها</button>
          )}
          <button
            onClick={onClose}
            style={{
              padding: '9px 18px', borderRadius: 10, border: '1px solid var(--border)',
              background: 'transparent', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >انصراف</button>
          <button
            onClick={submit}
            disabled={!title.trim()}
            style={{
              padding: '9px 22px', borderRadius: 10, border: 'none',
              background: title.trim() ? '#F2A65A' : 'var(--border)',
              color: title.trim() ? '#241B3A' : 'var(--text-muted)', fontSize: 13,
              fontWeight: 700, cursor: title.trim() ? 'pointer' : 'default', fontFamily: 'inherit',
              boxShadow: title.trim() ? '0 2px 8px rgba(242,166,90,0.35)' : 'none',
            }}
          >{isEdit ? 'ذخیره‌ی تغییرات' : 'افزودن تسک'}</button>
        </div>
      </div>
    </div>
  )
}
