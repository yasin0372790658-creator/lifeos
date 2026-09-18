// ═══════════════════════════════════════════════════════════════════════════════
// Habits v3 — صفحه‌ی عادت‌ها (بازطراحی جدول‌محور — درخواست کاربر)
//
// هر عادت = یک «جدول چله» N روزه‌ی متوالی (مربع‌های ۱ تا N، بدون تاریخ) — مثل
// تصویر مرجع. طول جدول موقع ساخت عادت پرسیده می‌شود (۲۱/۳۰/۴۰/۶۰/۱۰۰/دلخواه).
// بعد از پر شدن جدول، «چله‌ی بعدی» با مقدار بالاتر ساخته می‌شود (مسیر پلکانی).
// دابل‌کلیک روی جدول → «جدول اصلی»: سه مرحله‌ی عادت‌سازی/ملکه‌سازی/تثبیت،
// هر ردیف = یک چله‌ی N روزه.
//
// حالت پیشرفته همان موتور Goal/SubGoal را دارد؛ زیرهدف فعالش هم با همین
// جدول N روزه نمایش داده می‌شود. ثبت، استریک، داشبورد و تایمر همه از
// writeLog/tapQuality/setValue (bridge) می‌گذرند — یک منبع حقیقت.
// ═══════════════════════════════════════════════════════════════════════════════

import { useState, useMemo, useEffect } from 'react'
import { toPersianNum, toShamsi } from '../lib/shamsi'
import { PageHeader, Card } from '../lib/ui'
import {
  useHabitsV2, ensureV2Data, habitStateOfDay, tapQuality, setValue,
  loadQualityColors, effectiveDailyTarget, writeLog,
} from '../lib/habits-v2/bridge'
import type { LogSetters } from '../lib/habits-v2/bridge'
import { qualityColor, habitDailyTarget } from '../lib/habits-v2/quality'
import type { DailyLog, HabitV2, GoalV2, Stage } from '../lib/habits-v2/model'
import { STAGE_LABEL, STAGES, STAGE_HINT } from '../lib/habits-v2/model'
import {
  makeTable, tableStats, stepStats, activeStep, startOf, normalizeTable,
  nextStepTarget, startNextStep, withTableLog, DURATION_CHOICES, DEFAULT_TABLE_DAYS,
} from '../lib/habits-v2/table'
import {
  overallProgress, increaseSubGoal, repeatSubGoal,
  advanceStage, failGoal, recoverGoal, activeChain,
} from '../lib/habits-v2/engine'
import { todayKey, addDays, daysBetween } from '../lib/habits-v2/dates'
import { NextSubGoalPrompt, FailModal, RecoverModal } from '../lib/habits-v2/GoalActions'
import ShamsiDatePicker from '../components/ShamsiDatePicker'
import {
  useHabitTimerTick, getHabitTimer,
  startHabitTimer as startGlobalHabitTimer,
  pauseHabitTimer, resumeHabitTimer,
  stopHabitTimer as stopGlobalHabitTimer,
  habitTimerRemainingMs,
} from '../lib/habit-timer'

const COLORS = ['#4B3F72', '#6E9FFF', '#F2A65A', '#2E7D5B', '#B0486B', '#C07430']
const ICONS = ['🌟', '💧', '🧘', '📚', '🏋️', '✍️', '🚶', '🎯', '💡', '🧹', '🥗', '😴', '🙏', '💪', '🎵', '📱']
const MINUTES_CHOICES = [15, 25, 30, 45, 60]
const UNITS = ['صفحه', 'لیوان', 'کیلومتر', 'بار', 'درس']
const TYPE_LABEL: Record<HabitV2['type'], string> = { timer: '⏱ زمانی', counter: '# عددی', boolean: '✓ تیکی' }

type Setters = LogSetters

// ═══════════════════════════════════════════════════════════════════════════════
// Main
// ═══════════════════════════════════════════════════════════════════════════════

export default function Habits() {
  ensureV2Data()
  const { habits, setHabits, goals, setGoals, goalOf } = useHabitsV2()
  const colors = useMemo(() => loadQualityColors(), [])
  const setters: Setters = { setHabits, setGoals }

  const [showAdd, setShowAdd] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)

  // ⏱ تایمر سراسری
  const timerVersion = useHabitTimerTick()
  const timerState = useMemo(() => getHabitTimer(), [timerVersion]) // eslint-disable-line react-hooks/exhaustive-deps
  void timerVersion

  const doneToday = habits.filter(h => habitStateOfDay(h, todayKey(), goals).quality === 'complete').length

  // 📋 جدول چله برای هر عادتِ بدون جدول (پیش‌فرض ۴۰ روزه) — به‌جز عادت پیشرفته‌ای
  // که هدفِ فعال دارد (آن‌ها زیرهدف را جدولی می‌بینند). جدول‌های قدیمیِ بدون
  // start_date/stage هم همین‌جا کامل می‌شوند (normalizeTable).
  useEffect(() => {
    const hasGoal = (h: HabitV2) => h.advanced_mode && goals.some(g => String(g.id) === String(h.goal_id))
    const needsTable = (h: HabitV2) => !h.table && !hasGoal(h)
    const needsFix = (h: HabitV2) => !!h.table && h.table.steps.some(s => !s.start_date || !s.stage)
    if (!habits.some(h => needsTable(h) || needsFix(h))) return
    setHabits(hs => hs.map(h => {
      if (needsTable(h)) return { ...h, table: makeTable(DEFAULT_TABLE_DAYS, habitDailyTarget(h), h.unit) }
      if (needsFix(h)) return { ...h, table: normalizeTable(h.table!) } as unknown as HabitV2
      return h
    }))
  }, [habits, goals, setHabits])

  const editHabit = habits.find(h => String(h.id) === editId) ?? null
  const editGoal = editHabit ? goalOf(editHabit) : undefined

  const startTimer = (h: HabitV2) => startGlobalHabitTimer(h.id as unknown as number, effectiveDailyTarget(h, goals), h.title)

  return (
    <div style={{ padding: 'var(--page-pad) var(--page-pad) 48px', minHeight: '100%' }}>
      <PageHeader
        title="عادت‌ها"
        subtitle={`${toPersianNum(doneToday)} از ${toPersianNum(habits.length)} امروز کامل — هر عادت یک جدول چله؛ دابل‌کلیک روی جدول = جدول اصلی`}
        actions={
          <button
            onClick={() => setShowAdd(true)}
            style={{
              padding: '8px 16px', borderRadius: 10, border: 'none', cursor: 'pointer',
              background: 'var(--accent)', color: 'white', fontSize: 12.5, fontWeight: 700,
              fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6,
            }}
          >
            + عادت جدید
          </button>
        }
      />

      {habits.length === 0 ? (
        <Card>
          <div style={{ padding: '30px 0', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
            هنوز عادتی ندارید —{' '}
            <button
              onClick={() => setShowAdd(true)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--accent-ink)', fontSize: 13, fontWeight: 700, fontFamily: 'inherit', textDecoration: 'underline' }}
            >
              اولین عادت خود را اضافه کنید
            </button>
          </div>
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 14, alignItems: 'start' }}>
          {habits.map(h => {
            const goal = goalOf(h)
            // جدول‌دار → کارت جدول؛ به‌جز پیشرفته‌ی هدف‌دار (موتور هدف)
            return h.table && !(h.advanced_mode && goal) ? (
              <TableHabitCard
                key={String(h.id)}
                habit={h}
                colors={colors}
                setters={setters}
                timerState={timerState}
                onStartTimer={() => startTimer(h)}
                onEdit={() => setEditId(String(h.id))}
              />
            ) : (
              <AdvancedHabitCard
                key={String(h.id)}
                habit={h}
                goal={goal}
                goals={goals}
                colors={colors}
                setters={setters}
                timerState={timerState}
                onStartTimer={() => startTimer(h)}
                onEdit={() => setEditId(String(h.id))}
              />
            )
          })}
        </div>
      )}

      {/* ── مودال‌ها ── */}
      {showAdd && <AddHabitModal onClose={() => setShowAdd(false)} setters={setters} />}
      {editHabit && (
        <EditHabitModal habit={editHabit} goal={editGoal} setHabits={setHabits} setGoals={setGoals} onClose={() => setEditId(null)} />
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ChellehGrid — جدول مربع‌های ۱ تا N (مثل تصویر؛ ۱ بالا-راست)
//
// سه حالت ثبت مثل تصویر مرجع: ✓ کامل · − ناقص · × اضطراری — تپ روی مربعِ
// امروز بین حالت‌ها می‌چرخد. مربع‌های آینده قفل‌اند (🔒 نمی‌شود علفی جلو زد).
// ═══════════════════════════════════════════════════════════════════════════════

type Quality = 'complete' | 'incomplete' | 'emergency'
/** چرخه‌ی تپ: خالی → کامل → ناقص → اضطراری → خالی */
const QUALITY_CYCLE: (Quality | null)[] = [null, 'complete', 'incomplete', 'emergency']
const QUALITY_GLYPH: Record<Quality, string> = { complete: '✓', incomplete: '−', emergency: '×' }

function ChellehGrid({ duration, filled, editableUpTo, colors, onSet, cellH = 34 }: {
  duration: number
  /** شماره‌ی مربع → کیفیت ثبت‌شده (فقط مربع‌های پُر) */
  filled: Map<number, Quality>
  /** آخرین مربع قابل‌ثبت (تاریخش ≤ امروز) — مربع‌های بعدی قفل‌اند */
  editableUpTo: number
  colors: ReturnType<typeof loadQualityColors>
  /** ثبت/چرخش/پاک‌کردن یک مربع — موتور مربع‌های غیرمجاز را خودش رد می‌کند */
  onSet: (slot: number, q: Quality | null) => void
  cellH?: number
}) {
  return (
    <div style={{
      display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 5,
      direction: 'rtl', maxHeight: 260, overflowY: 'auto', padding: 2,
    }}>
      {Array.from({ length: duration }, (_, i) => i + 1).map(n => {
        const q = filled.get(n)
        const editable = n <= editableUpTo && editableUpTo > 0
        const isToday = n === editableUpTo && editableUpTo > 0
        const bg = q ? colors[q] : 'var(--bg-hover)'
        return (
          <button
            key={n}
            onClick={() => { if (editable) onSet(n, q ? QUALITY_CYCLE[(QUALITY_CYCLE.indexOf(q) + 1) % QUALITY_CYCLE.length] : 'complete') }}
            title={`روز ${toPersianNum(n)} — ${q
              ? { complete: 'کامل', incomplete: 'ناقص', emergency: 'اضطراری' }[q]
              : editable ? 'امروز — تپ: ✓/−/×' : editableUpTo > 0 ? 'جاافتاده — تپ برای ثبت' : 'قفل 🔒'}${q ? ' (ادامه‌ی تپ: تغییر حالت)' : ''}`}
            style={{
              height: cellH, borderRadius: 6, cursor: editable ? 'pointer' : 'default',
              border: isToday ? '2px solid var(--accent)' : '1px solid var(--border)',
              background: bg, color: q ? '#fff' : 'var(--text-muted)',
              fontSize: 11.5, fontWeight: q ? 800 : 500, fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              opacity: q ? 0.95 : isToday ? 1 : editable ? 0.75 : 0.35,
              transition: 'all 0.15s', padding: 0,
            }}
          >
            {q ? QUALITY_GLYPH[q] : toPersianNum(n)}
          </button>
        )
      })}
    </div>
  )
}

/** grid این چله از روی daily_logs خودش */
function filledMapOf(logs: DailyLog[], duration: number): Map<number, Quality> {
  const m = new Map<number, Quality>()
  for (const l of logs) {
    const n = Number(l.date)
    if (Number.isFinite(n) && n >= 1 && n <= duration) m.set(Math.round(n), l.quality)
  }
  return m
}

// ═══════════════════════════════════════════════════════════════════════════════
// TableHabitCard — کارت عادت جدول‌دار (غیرپیشرفته)
// ═══════════════════════════════════════════════════════════════════════════════

function TableHabitCard({ habit, colors, setters, timerState, onStartTimer, onEdit }: {
  habit: HabitV2
  colors: ReturnType<typeof loadQualityColors>
  setters: Setters
  timerState: ReturnType<typeof getHabitTimer>
  onStartTimer: () => void
  onEdit: () => void
}) {
  const today = todayKey()
  const table = habit.table!
  const step = activeStep(table)
  const st = step ? stepStats(step) : undefined
  const stats = tableStats(table, today)
  /** آخرین مربعِ قابل‌ثبت (تاریخ ≤ امروز) — ۰ = چله هنوز به امروز نرسیده */
  const editableUpTo = step
    ? Math.max(0, Math.min(step.duration_days, daysBetween(startOf(step, today), today) + 1))
    : 0
  const filled = filledMapOf(step?.daily_logs ?? [], step?.duration_days ?? table.duration_days)

  const running = habit.type === 'timer' && !!timerState && String(timerState.habitId) === String(habit.id)
  const paused = running && timerState!.pausedRemainingMs != null
  const remaining = running && !paused && timerState?.endAt != null ? Math.max(0, timerState.endAt - Date.now()) : 0
  // «امروز ثبت شد» = مربعِ امروز (آخرین مربع قابل‌ثبت) پُر است
  const stepDoneToday = editableUpTo > 0 && filled.has(editableUpTo)
  // ⏱ روزِ امروز «کامل» ثبت شده → دکمه‌ی ▶ شروع جلسه بی‌معنی است — مخفی می‌شود؛
  // با برداشتن/تغییرِ ثبتِ امروز دوباره برمی‌گردد (ناقص/اضطراری هنوز جای جلسه دارد).
  const todayComplete = editableUpTo > 0 && filled.get(editableUpTo) === 'complete'

  // ثبت یک مربع از رابط جدول — دقیق با شماره‌ی مربع. موتور (withTableLog)
  // مربع‌های آینده/خارج بازه را خودش رد می‌کند (قفل آینده).
  const setSlot = (slot: number, q: Quality | null) => {
    const target = step?.target ?? habitDailyTarget(habit)
    setters.setHabits(hs => hs.map(x => {
      if (String(x.id) !== String(habit.id)) return x
      return withTableLog(x, String(slot), q ? { actual_value: target, quality: q } : null, today) as unknown as (typeof hs)[number]
    }))
  }

  const [nextOpen, setNextOpen] = useState(false)
  const [mainOpen, setMainOpen] = useState(false)
  const [nextTarget, setNextTarget] = useState(String(nextStepTarget(table)))
  const [nextDays, setNextDays] = useState(table.duration_days)
  const [nextStage, setNextStage] = useState<Stage>(table.steps[table.steps.length - 1]?.stage ?? 'habit_forming')
  const [nextStart, setNextStart] = useState(today)
  const stepFinished = !step || (st?.done ?? 0) >= (step?.duration_days ?? 0)

  return (
    <Card style={{ padding: 14 }}>
      {/* سرصفحه — مثل تصویر: عنوان + × + تعداد روز */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 17 }}>{habit.icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            onDoubleClick={onEdit} title="دوبار کلیک: ویرایش">
            {habit.title}
          </div>
          <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
            {TYPE_LABEL[habit.type]}{table.final_target != null ? ` · هدف: ${toPersianNum(table.final_target)} ${table.unit ?? habit.unit ?? ''}` : ''}
          </div>
        </div>
        {running ? (
          <span className="tabular" style={{ fontSize: 11.5, fontWeight: 800, direction: 'ltr', color: paused ? 'var(--text-muted)' : habit.color }}>
            {fmtClock(habitTimerRemainingMs())}
          </span>
        ) : (
          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>🔥 {toPersianNum(stats.totalDone)} روز</span>
        )}
        {habit.type === 'timer' && !running && !stepFinished && !todayComplete && (
          <button onClick={onStartTimer} title="شروع جلسه‌ی جدید — هر جلسه روی مربعِ همان روز ثبت می‌شود" style={miniBtn(habit.color)}>▶</button>
        )}
        {habit.type === 'timer' && !running && !stepFinished && todayComplete && (
          <span title="امروز کامل ثبت شده — برای جلسه‌ی جدید، ثبت امروز را بردار" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>⏱</span>
        )}
        {running && (
          <>
            <button onClick={() => (paused ? resumeHabitTimer() : pauseHabitTimer())} title={paused ? 'ادامه' : 'مکث'} style={miniBtn(habit.color)}>{paused ? '▶' : '⏸'}</button>
            <button onClick={() => stopGlobalHabitTimer(true)} title="پایان و ثبت" style={miniBtn('#E05A5A')}>⏹</button>
          </>
        )}
        <button onClick={onEdit} title="ویرایش" style={miniBtn('var(--text-muted)')}>✏️</button>
      </div>

      {/* زیرصفحه — «چله‌ی n: روز x از y — z ثبت‌نشده» + نوار */}
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textAlign: 'center', marginBottom: 4 }}>
        چله‌ی {toPersianNum(stats.stepNo)}: روز {toPersianNum(editableUpTo > 0 ? editableUpTo : '—')} از {toPersianNum(stats.duration)} — {toPersianNum(Math.max(0, stats.duration - (st?.done ?? 0)))} ثبت‌نشده
        {step && <> · {toPersianNum(step.target)}{table.unit || habit.unit ? ` ${table.unit || habit.unit}` : ''} در روز{step.start_date ? ` · شروع: ${shamsiShort(step.start_date)}` : ''}</>}
      </div>
      <div style={{ height: 4, borderRadius: 99, background: 'var(--border)', overflow: 'hidden', marginBottom: 10 }}>
        <div style={{
          height: '100%', borderRadius: 99, width: `${((st?.done ?? 0) / Math.max(1, stats.duration)) * 100}%`,
          background: habit.color, transition: 'width 0.3s ease',
        }} />
      </div>

      {/* خود جدول — دابل‌کلیک = جدول اصلی */}
      <div onDoubleClick={() => setMainOpen(true)} title="دوبار کلیک: جدول اصلی">
        <ChellehGrid
          duration={step?.duration_days ?? table.duration_days}
          filled={filled}
          editableUpTo={editableUpTo}
          colors={colors}
          onSet={setSlot}
        />
      </div>

      {/* وضعیت امروز + چله‌ی بعدی */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
        <button
          onClick={() => setSlot(editableUpTo, stepDoneToday ? null : 'complete')}
          disabled={stepFinished || editableUpTo === 0}
          title={editableUpTo === 0 && !stepFinished ? 'چله هنوز به امروز نرسیده (تاریخ شروع در آینده است)' : undefined}
          style={{
            flex: 1, padding: '8px 0', borderRadius: 9, cursor: stepFinished || editableUpTo === 0 ? 'default' : 'pointer',
            border: `1.5px solid ${stepFinished || editableUpTo === 0 ? 'var(--border)' : habit.color}`,
            background: stepFinished || editableUpTo === 0 ? 'transparent' : stepDoneToday ? `${habit.color}22` : 'transparent',
            color: stepFinished || editableUpTo === 0 ? 'var(--text-muted)' : stepDoneToday ? habit.color : 'var(--text-secondary)',
            fontSize: 11.5, fontWeight: 700, fontFamily: 'inherit',
          }}
        >
          {stepFinished ? '✓ چله کامل شد' : editableUpTo === 0 ? '⏳ چله هنوز شروع نشده' : stepDoneToday ? '✓ امروز ثبت شد — برداشتن' : 'ثبت امروز'}
        </button>
        <button onClick={() => setMainOpen(true)} style={{
          padding: '8px 12px', borderRadius: 9, cursor: 'pointer',
          border: '1px solid var(--border)', background: 'transparent',
          color: 'var(--text-muted)', fontSize: 11, fontFamily: 'inherit',
        }}>📋 جدول اصلی</button>
        {stepFinished && (
          <button onClick={() => {
            if (!nextOpen) {
              const last = table.steps[table.steps.length - 1]
              setNextStage(last?.stage ?? 'habit_forming')
              const after = last ? addDays(startOf(last, today), last.duration_days) : today
              setNextStart(after < today ? today : after)
              setNextDays(table.duration_days)
              setNextTarget(String(nextStepTarget(table)))
            }
            setNextOpen(o => !o)
          }} style={{
            padding: '8px 12px', borderRadius: 9, cursor: 'pointer',
            border: '1.5px solid #2E7D5B', background: 'rgba(46,125,91,0.1)',
            color: '#2E7D5B', fontSize: 11, fontWeight: 700, fontFamily: 'inherit',
          }}>شروع چله جدید (تنظیم)</button>
        )}
      </div>

      {nextOpen && stepFinished && (
        <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: 'rgba(46,125,91,0.06)', border: '1px solid rgba(46,125,91,0.3)' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Field label="مقدار" value={Number(nextTarget) || 1} onChange={v => setNextTarget(String(v))} min={1} suffix={table.unit || habit.unit || ''} />
            <Field label="مدت" value={nextDays} onChange={setNextDays} min={1} max={365} suffix="روز" />
            {DURATION_CHOICES.filter(d => d !== nextDays).slice(0, 3).map(d => (
              <button key={d} onClick={() => setNextDays(d)} style={{
                padding: '4px 9px', borderRadius: 8, cursor: 'pointer', fontSize: 10.5, fontFamily: 'inherit',
                border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)',
              }}>{toPersianNum(d)}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
            {STAGES.map(s => (
              <button key={s} onClick={() => setNextStage(s)} style={{
                flex: 1, padding: '6px 0', borderRadius: 8, cursor: 'pointer', fontSize: 10.5, fontFamily: 'inherit',
                border: `1.5px solid ${nextStage === s ? '#2E7D5B' : 'var(--border)'}`,
                background: nextStage === s ? 'rgba(46,125,91,0.12)' : 'transparent',
                color: nextStage === s ? '#2E7D5B' : 'var(--text-muted)', fontWeight: nextStage === s ? 700 : 400,
              }}>{STAGE_LABEL[s]}</button>
            ))}
          </div>
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 4 }}>📅 تاریخ شروع</div>
            <ShamsiDatePicker value={nextStart} onChange={setNextStart} />
          </div>
          <button
            onClick={() => {
              setters.setHabits(hs => hs.map(x => String(x.id) === String(habit.id)
                ? { ...x, table: startNextStep(table, Number(nextTarget) || nextStepTarget(table), { durationDays: nextDays, stage: nextStage, startDate: nextStart }) }
                : x))
              setNextOpen(false)
            }}
            style={{ ...promptBtn('#2E7D5B', true), width: '100%', marginTop: 10 }}
          >✓ شروع چله‌ی {toPersianNum(stats.stepNo + 1)} — {STAGE_LABEL[nextStage]}</button>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>
            پیشنهاد: {toPersianNum(nextStepTarget(table))} {table.unit || habit.unit || ''} · در همین مرحله می‌مانی مگر خودت عوض کنی — ممکن است چند چله در یک مرحله باشد
          </div>
        </div>
      )}

      {mainOpen && (
        <StageTablesModal
          title={habit.title}
          icon={habit.icon}
          unit={table.unit || habit.unit || ''}
          chellehs={table.steps.map((s, i) => ({
            no: i + 1,
            stage: s.stage ?? 'habit_forming',
            target: s.target,
            duration: s.duration_days,
            logs: s.daily_logs,
            status: s.status,
            startDate: s.start_date,
          }))}
          colors={colors}
          onClose={() => setMainOpen(false)}
        />
      )}
    </Card>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// AdvancedHabitCard — حالت پیشرفته (Goal/SubGoal) با نمایش جدولی زیرهدف فعال
// ═══════════════════════════════════════════════════════════════════════════════

function AdvancedHabitCard({ habit, goal, goals, colors, setters, timerState, onStartTimer, onEdit }: {
  habit: HabitV2
  goal?: GoalV2 | undefined
  goals: GoalV2[]
  colors: ReturnType<typeof loadQualityColors>
  setters: Setters
  timerState: ReturnType<typeof getHabitTimer>
  onStartTimer: () => void
  onEdit: () => void
}) {
  const today = todayKey()
  const target = effectiveDailyTarget(habit, goals)
  const st = habitStateOfDay(habit, today, goals)
  const prog = goal ? overallProgress(goal) : 0
  const chain = goal ? activeChain(goal) : undefined
  const sub = chain?.sub
  const cColor = (q: 'complete' | 'incomplete' | 'emergency') => qualityColor(q, colors, habit)

  const running = habit.type === 'timer' && !!timerState && String(timerState.habitId) === String(habit.id)
  const paused = running && timerState!.pausedRemainingMs != null
  const patchGoal = (p: (g: GoalV2) => GoalV2) => {
    if (!goal) return
    setters.setGoals(gs => gs.map(g => String(g.id) === String(goal.id) ? p(g) : g))
  }

  // مربع‌های زیرهدف فعال — لاگ با تاریخ واقعی؛ روزهای آینده قفل‌اند
  const subFilled = new Map<number, Quality>()
  let subCurrent = 1
  if (sub) {
    for (let i = 0; i < sub.duration_days; i++) {
      const day = addDays(sub.start_date, i)
      const log = sub.daily_logs.find(l => l.date === day)
      if (log) subFilled.set(i + 1, log.quality)
      if (day <= today) subCurrent = i + 2
    }
    subCurrent = Math.min(sub.duration_days, subCurrent)
  }
  const toggleSubDay = (slot: number, wasFilled: boolean) => {
    if (!sub) return
    const day = addDays(sub.start_date, slot - 1)
    if (day > today) return
    writeLog(setters.setHabits, setters.setGoals, habit, day, wasFilled ? null : { actual_value: target, quality: 'complete' }, goals)
  }
  void toggleSubDay

  const [failOpen, setFailOpen] = useState(false)
  const [recoverOpen, setRecoverOpen] = useState(false)
  const [mainOpen, setMainOpen] = useState(false)
  const dayIn = sub ? Math.min(sub.duration_days, daysBetween(sub.start_date, today) + 1) : 0

  return (
    <Card style={{ padding: 14, borderColor: 'rgba(110,159,255,0.35)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 17 }}>{habit.icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            onDoubleClick={onEdit} title="دوبار کلیک: ویرایش">
            {habit.title}
          </div>
          <div style={{ fontSize: 9.5, color: '#6E9FFF' }}>
            🚀 پیشرفته · {goal ? STAGE_LABEL[goal.current_stage] : 'بدون هدف'}
            {goal ? ` · ${toPersianNum(Math.round(prog * 100))}٪ از ${toPersianNum(goal.final_target_value)} ${goal.unit}` : ''}
          </div>
        </div>
        {running ? (
          <span className="tabular" style={{ fontSize: 11.5, fontWeight: 800, direction: 'ltr', color: paused ? 'var(--text-muted)' : habit.color }}>
            {fmtClock(habitTimerRemainingMs())}
          </span>
        ) : (
          <span style={{ fontSize: 10, color: 'var(--text-muted)' }} title="مربع‌های ثبت‌شده‌ی زیرهدف فعال">🔥 {toPersianNum(subFilled.size)}</span>
        )}
        {habit.type === 'timer' && !running && sub && st.quality !== 'complete' && (
          <button onClick={onStartTimer} title="شروع تایمر" style={miniBtn(habit.color)}>▶</button>
        )}
        {habit.type === 'timer' && !running && sub && st.quality === 'complete' && (
          <span title="امروز ثبت شده است — برای جلسه‌ی جدید، ثبت امروز را بردار" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>⏱</span>
        )}
        {running && (
          <>
            <button onClick={() => (paused ? resumeHabitTimer() : pauseHabitTimer())} title={paused ? 'ادامه' : 'مکث'} style={miniBtn(habit.color)}>{paused ? '▶' : '⏸'}</button>
            <button onClick={() => stopGlobalHabitTimer(true)} title="پایان و ثبت" style={miniBtn('#E05A5A')}>⏹</button>
          </>
        )}
        {goal && <button onClick={() => setFailOpen(true)} title="شکست — شروع دوباره" style={miniBtn('#E05A5A')}>⚠</button>}
        {goal && <button onClick={() => setRecoverOpen(true)} title="بازیابی" style={miniBtn('#F2A65A')}>🔄</button>}
        <button onClick={onEdit} title="ویرایش" style={miniBtn('var(--text-muted)')}>✏️</button>
      </div>

      {sub ? (
        <>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textAlign: 'center', marginBottom: 4 }}>
            زیرهدف: روز {toPersianNum(dayIn)} از {toPersianNum(sub.duration_days)} — {toPersianNum(Math.max(0, sub.duration_days - subFilled.size))} ثبت‌نشده
            {' · '}{toPersianNum(sub.target_value)} {goal?.unit}{habit.unit && habit.unit !== goal?.unit ? ` (${habit.unit})` : ''} در روز
          </div>
          <div style={{ height: 4, borderRadius: 99, background: 'var(--border)', overflow: 'hidden', marginBottom: 10 }}>
            <div style={{ height: '100%', borderRadius: 99, width: `${(subFilled.size / Math.max(1, sub.duration_days)) * 100}%`, background: habit.color, transition: 'width 0.3s ease' }} />
          </div>
          <div onDoubleClick={() => setMainOpen(true)} title="دوبار کلیک: جدول اصلی">
            <ChellehGrid
              duration={sub.duration_days}
              filled={subFilled}
              editableUpTo={Math.max(0, Math.min(sub.duration_days, daysBetween(sub.start_date, today) + 1))}
              colors={{ complete: cColor('complete'), incomplete: cColor('incomplete'), emergency: cColor('emergency') }}
              onSet={(slot, q) => {
                if (!sub) return
                const day = addDays(sub.start_date, slot - 1)
                if (day > today) return
                writeLog(setters.setHabits, setters.setGoals, habit, day, q ? { actual_value: target, quality: q } : null, goals)
              }}
            />
          </div>
          {goal && <NextSubGoalPrompt goal={goal} handlers={{
            onIncrease: (tv, dd) => patchGoal(g => increaseSubGoal(g, tv, dd, today)),
            onRepeat: dd => patchGoal(g => repeatSubGoal(g, dd, today)),
            onAdvanceStage: dd => patchGoal(g => advanceStage(g, dd, today)),
            onFail: () => setFailOpen(true),
            onRecover: () => setRecoverOpen(true),
          }} />}
        </>
      ) : (
        <div style={{ padding: '18px 0', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
          هدف فعالی نیست — از بخش اهداف زیرهدف جدید بسازید
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
        <button onClick={() => setMainOpen(true)} style={{
          padding: '6px 12px', borderRadius: 9, cursor: 'pointer',
          border: '1px solid var(--border)', background: 'transparent',
          color: 'var(--text-muted)', fontSize: 11, fontFamily: 'inherit',
        }}>📋 جدول اصلی</button>
      </div>

      {goal && failOpen && (
        <FailModal goal={goal} onClose={() => setFailOpen(false)}
          onConfirm={(tv, dd, note) => { patchGoal(g => failGoal(g, tv, dd, today, note)); setFailOpen(false) }} />
      )}
      {goal && recoverOpen && (
        <RecoverModal goal={goal} onClose={() => setRecoverOpen(false)}
          onConfirm={(dd, note) => { patchGoal(g => recoverGoal(g, dd, note, today)); setRecoverOpen(false) }} />
      )}

      {mainOpen && goal && (
        <StageTablesModal
          title={habit.title}
          icon={habit.icon}
          unit={goal.unit}
          chellehs={goal.cycles.flatMap(c => c.sub_goals.map((s, i) => ({
            no: i + 1,
            stage: s.stage,
            target: s.target_value,
            duration: s.duration_days,
            logs: s.daily_logs,
            status: s.status === 'active' ? 'active' as const : 'completed' as const,
          })))}
          colors={colors}
          onClose={() => setMainOpen(false)}
        />
      )}
    </Card>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// StageTablesModal — «جدول اصلی»: سه مرحله، هر ردیف = یک چله‌ی N روزه
// ═══════════════════════════════════════════════════════════════════════════════

interface ChellehRow {
  no: number
  stage: Stage
  target: number
  duration: number
  logs: DailyLog[]
  status: 'active' | 'completed'
  startDate?: string
}

function StageTablesModal({ title, icon, unit, chellehs, colors, onClose }: {
  title: string
  icon: string
  unit: string
  chellehs: ChellehRow[]
  colors: ReturnType<typeof loadQualityColors>
  onClose: () => void
}) {
  // تب فعال — اولین مرحله‌ای که چله دارد (یا تب اول)
  const firstNonEmpty = STAGES.find(s => chellehs.some(c => c.stage === s))
  const [tab, setTab] = useState<Stage>(firstNonEmpty ?? 'habit_forming')
  const countOf = (s: Stage) => chellehs.filter(c => c.stage === s).length
  const rows = chellehs.filter(c => c.stage === tab)
  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 130, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={onClose}
    >
      <div onClick={e => e.stopPropagation()} style={{ width: 560, maxWidth: '94vw', maxHeight: '86vh', overflowY: 'auto' }}>
        <Card style={{ padding: 20 }}>
          <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 2, color: 'var(--text-primary)' }}>
            📋 جدول اصلی — {icon} {title}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 14 }}>
            هر ردیف یک چله است — تعداد چله‌ها در هر مرحله می‌تواند زیاد باشد؛ با تب‌ها جدا می‌شوند
          </div>
          {/* 🗂 تب‌های مرحله‌ای با شمارنده — چله‌ها ممکن است ده‌تا باشند */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            {STAGES.map(s => {
              const n = countOf(s)
              const active = tab === s
              return (
                <button key={s} onClick={() => setTab(s)} style={{
                  flex: 1, padding: '8px 0', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit',
                  border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  color: active ? 'var(--accent-ink)' : n === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
                  fontSize: 11.5, fontWeight: active ? 700 : 400,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}>
                  {STAGE_LABEL[s]}
                  <span style={{
                    minWidth: 18, height: 18, borderRadius: 99, padding: '0 5px',
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 9.5, fontWeight: 800,
                    background: n === 0 ? 'var(--border)' : active ? 'var(--accent)' : 'var(--bg-hover)',
                    color: n === 0 ? 'var(--text-muted)' : active ? '#fff' : 'var(--text-secondary)',
                  }}>{toPersianNum(n)}</span>
                </button>
              )
            })}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {rows.length === 0 && (
              <div style={{ padding: '22px 0', textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                این مرحله هنوز چله‌ای ندارد — با «شروع چله جدید» و انتخاب همین مرحله اضافه می‌شود
              </div>
            )}
            {rows.map(r => {
              const fm = filledMapOf(r.logs, r.duration)
              return (
                <div key={r.no} style={{ padding: '9px 11px', borderRadius: 10, background: 'var(--bg-hover)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: r.status === 'active' ? 'var(--accent-ink)' : 'var(--text-secondary)', flexShrink: 0 }}>
                      چله‌ی {toPersianNum(r.no)}{r.status === 'active' ? ' · فعال' : ' ✓'}
                    </span>
                    <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', flexShrink: 0 }}>
                      {toPersianNum(r.target)} {unit} × {toPersianNum(r.duration)} روز
                    </span>
                    {r.startDate && <span style={{ fontSize: 9.5, color: 'var(--text-muted)', marginRight: 'auto' }}>📅 {shamsiShort(r.startDate)}</span>}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2.5, direction: 'rtl' }}>
                    {Array.from({ length: r.duration }, (_, i) => i + 1).map(n => (
                      <div key={n} title={`روز ${toPersianNum(n)}${fm.has(n) ? ' — ثبت‌شده' : ''}`} style={{
                        width: 17, height: 17, borderRadius: 4, fontSize: 8.5,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: fm.has(n) ? colors[fm.get(n)!] : 'var(--border)',
                        color: fm.has(n) ? '#fff' : 'var(--text-muted)',
                        opacity: fm.has(n) ? 0.95 : 0.5,
                      }}>{fm.has(n) ? QUALITY_GLYPH[fm.get(n)!] : toPersianNum(n)}</div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            <button onClick={onClose} style={{
              padding: '8px 18px', borderRadius: 9, border: '1.5px solid var(--border)',
              background: 'transparent', color: 'var(--text-secondary)', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit',
            }}>بستن</button>
          </div>
        </Card>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// AddHabitModal — عادت جدید + «چند روز؟» (طول جدول چله)
// ═══════════════════════════════════════════════════════════════════════════════

function AddHabitModal({ onClose, setters }: {
  onClose: () => void
  setters: Setters
}) {
  const [title, setTitle] = useState('')
  const [icon, setIcon] = useState('🌟')
  const [color, setColor] = useState('#4B3F72')
  const [type, setType] = useState<HabitV2['type']>('boolean')
  const [days, setDays] = useState(DEFAULT_TABLE_DAYS)
  const [startDate, setStartDate] = useState(todayKey())
  const [advanced, setAdvanced] = useState(false)
  const [minutes, setMinutes] = useState(15)
  const [count, setCount] = useState(8)
  const [unit, setUnit] = useState('')
  const [finalTarget, setFinalTarget] = useState(60)

  const effUnit = unit.trim() || (type === 'timer' ? 'دقیقه' : 'واحد')
  const firstTarget = type === 'timer' ? Math.max(1, minutes) : type === 'counter' ? Math.max(1, count) : 1

  const add = () => {
    if (!title.trim()) return
    let goalId: string | undefined
    if (advanced) {
      goalId = `g-${Date.now()}`
      const g: GoalV2 = {
        id: goalId,
        title: `🎯 ${title.trim()} — ${toPersianNum(finalTarget)} ${effUnit}`,
        created_at: Date.now(),
        final_target_value: Math.max(0.0001, finalTarget),
        unit: effUnit,
        current_stage: 'habit_forming',
        cycles: [{
          id: `cy-${Date.now()}`,
          attempt_number: 1,
          status: 'active',
          started_at: todayKey(),
          sub_goals: [{
            id: `sg-${Date.now()}`,
            stage: 'habit_forming',
            target_value: Math.max(0.0001, Math.min(finalTarget, firstTarget)),
            duration_days: days,
            start_date: startDate,
            end_date: addDays(startDate, days - 1),
            is_recovery: false,
            status: 'active',
            daily_logs: [],
          }],
        }],
        habit_ids: [],
      }
      setters.setGoals(gs => [...gs, g as unknown as (typeof gs)[number]])
    }
    setters.setHabits(hs => [...hs, {
      id: `h-${Date.now()}`,
      title: title.trim(),
      icon,
      color,
      type,
      advanced_mode: advanced,
      target_minutes: type === 'timer' ? firstTarget : undefined,
      target_count: type === 'counter' ? firstTarget : undefined,
      unit: unit.trim() || undefined,
      // 📋 جدول چله — عادت‌های غیرپیشرفته (با تاریخ شروع انتخابی)
      table: advanced ? undefined : makeTable(days, firstTarget, unit.trim() || (type === 'timer' ? 'دقیقه' : undefined), { startDate }),
      daily_logs: [],
      created_at: Date.now(),
      goal_id: goalId,
    } as unknown as (typeof hs)[number]])
    onClose()
  }

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={onClose}
    >
      <div onClick={e => e.stopPropagation()} style={{ width: 400, maxWidth: '92vw', maxHeight: '88vh', overflowY: 'auto' }}>
        <Card style={{ padding: 22 }}>
          <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 14, color: 'var(--text-primary)' }}>عادت جدید</div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>آیکون</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {ICONS.map(ic => (
                <button key={ic} onClick={() => setIcon(ic)} style={{
                  width: 34, height: 34, borderRadius: 10,
                  background: icon === ic ? 'var(--accent-soft)' : 'var(--bg-hover)',
                  border: `1.5px solid ${icon === ic ? 'var(--accent)' : 'var(--border)'}`,
                  cursor: 'pointer', fontSize: 17,
                }}>{ic}</button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>نام عادت</div>
            <input value={title} onChange={e => setTitle(e.target.value)}
              placeholder="مثلاً: مطالعه‌ی کتاب" autoFocus
              onKeyDown={e => e.key === 'Enter' && add()}
              style={{
                width: '100%', padding: '10px 12px', borderRadius: 10, boxSizing: 'border-box',
                border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
                fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none',
              }}
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>رنگ</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {COLORS.map(c => (
                <div key={c} onClick={() => setColor(c)} style={{
                  width: 24, height: 24, borderRadius: '50%', cursor: 'pointer', background: c,
                  border: color === c ? '3px solid var(--border-strong)' : '2px solid transparent',
                }} />
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>نوع</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {(['timer', 'counter', 'boolean'] as const).map(t => (
                <button key={t} onClick={() => setType(t)} style={{
                  flex: 1, padding: '9px 0', borderRadius: 10, cursor: 'pointer',
                  border: `1.5px solid ${type === t ? 'var(--accent)' : 'var(--border)'}`,
                  background: type === t ? 'var(--accent-soft)' : 'transparent',
                  color: type === t ? 'var(--accent-ink)' : 'var(--text-muted)',
                  fontSize: 11.5, fontWeight: type === t ? 700 : 400, fontFamily: 'inherit',
                }}>{TYPE_LABEL[t]}</button>
              ))}
            </div>
          </div>

          {type === 'timer' && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>شروع روزانه (دقیقه)</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="number" min={1} max={480} value={minutes}
                  onChange={e => setMinutes(Math.min(480, Math.max(1, Number(e.target.value) || 1)))}
                  style={{ width: 74, padding: '8px 10px', borderRadius: 9, textAlign: 'center', direction: 'ltr', border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
                {MINUTES_CHOICES.map(m => (
                  <button key={m} onClick={() => setMinutes(m)} style={{
                    padding: '5px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 11, fontFamily: 'inherit',
                    border: minutes === m ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                    background: minutes === m ? 'var(--accent-soft)' : 'transparent',
                    color: minutes === m ? 'var(--accent-ink)' : 'var(--text-muted)',
                  }}>{toPersianNum(m)}</button>
                ))}
              </div>
            </div>
          )}
          {type === 'counter' && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>شروع روزانه + واحد</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                <input type="number" min={1} value={count}
                  onChange={e => setCount(Math.max(1, Number(e.target.value) || 1))}
                  style={{ width: 74, padding: '8px 10px', borderRadius: 9, textAlign: 'center', direction: 'ltr', border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
                <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="واحد: لیوان، صفحه…"
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 9, border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 12.5, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {UNITS.map(u => (
                  <button key={u} onClick={() => setUnit(u)} style={{
                    padding: '3px 10px', borderRadius: 99, cursor: 'pointer', fontSize: 10.5, fontFamily: 'inherit',
                    border: unit === u ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                    background: unit === u ? 'var(--accent-soft)' : 'transparent',
                    color: unit === u ? 'var(--accent-ink)' : 'var(--text-muted)',
                  }}>{u}</button>
                ))}
              </div>
            </div>
          )}

          {/* 📋 چند روز؟ — طول جدول چله */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>چند روز؟ (طول جدول چله)</div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="number" min={1} max={365} value={days}
                onChange={e => setDays(Math.min(365, Math.max(1, Number(e.target.value) || 1)))}
                style={{ width: 74, padding: '8px 10px', borderRadius: 9, textAlign: 'center', direction: 'ltr', border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>روز</span>
              {DURATION_CHOICES.map(d => (
                <button key={d} onClick={() => setDays(d)} style={{
                  padding: '5px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 11, fontFamily: 'inherit',
                  border: days === d ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                  background: days === d ? 'var(--accent-soft)' : 'transparent',
                  color: days === d ? 'var(--accent-ink)' : 'var(--text-muted)',
                }}>{toPersianNum(d)}</button>
              ))}
            </div>
          </div>

          {/* 📅 تاریخ شروع چله */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>تاریخ شروع چله</div>
            <ShamsiDatePicker value={startDate} onChange={setStartDate} />
            {startDate > todayKey() && (
              <div style={{ fontSize: 10, color: '#F2A65A', marginTop: 5 }}>
                شروع در آینده — جدول تا آن روز قفل است
              </div>
            )}
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={advanced} onChange={e => setAdvanced(e.target.checked)}
              style={{ width: 15, height: 15, accentColor: '#6E9FFF' }} />
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              🚀 حالت پیشرفته — هدف بلندمدت + مسیر پلکانی + شکست/بازیابی
            </span>
          </label>

          {advanced && (
            <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 10, background: 'rgba(110,159,255,0.06)', border: '1px solid rgba(110,159,255,0.25)' }}>
              <Field label="مقدار نهایی هدف" value={finalTarget} onChange={setFinalTarget} min={1} suffix={effUnit} />
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 6 }}>
                چله‌ی اول: {toPersianNum(firstTarget)} {effUnit} × {toPersianNum(days)} روز · بعدی‌ها پلکانی پرسیده می‌شوند
                (مثلاً مطالعه: ۱۰ → ۲۰ → … → {toPersianNum(finalTarget)} دقیقه).
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={onClose} style={{
              flex: 1, padding: '10px 0', borderRadius: 10,
              border: '1.5px solid var(--border)', background: 'transparent',
              color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
            }}>انصراف</button>
            <button onClick={add} disabled={!title.trim()} style={{
              flex: 1, padding: '10px 0', borderRadius: 10, border: 'none',
              background: title.trim() ? 'var(--accent)' : 'var(--border)',
              color: title.trim() ? 'white' : 'var(--text-muted)',
              fontSize: 13, fontWeight: 700, cursor: title.trim() ? 'pointer' : 'not-allowed', fontFamily: 'inherit',
            }}>افزودن</button>
          </div>
        </Card>
      </div>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// EditHabitModal — ویرایش عادت (+ مدت چله / تنظیمات هدف پیشرفته §3.3, §7, §10)
// ═══════════════════════════════════════════════════════════════════════════════

function EditHabitModal({ habit, goal, setHabits, setGoals, onClose }: {
  habit: HabitV2
  goal: GoalV2 | undefined
  setHabits: React.Dispatch<React.SetStateAction<HabitV2[]>>
  setGoals: React.Dispatch<React.SetStateAction<GoalV2[]>>
  onClose: () => void
}) {
  const [title, setTitle] = useState(habit.title)
  const [icon, setIcon] = useState(habit.icon)
  const [color, setColor] = useState(habit.color)
  const [type, setType] = useState<HabitV2['type']>(habit.type)
  const [minutes, setMinutes] = useState(habit.target_minutes ?? 15)
  const [count, setCount] = useState(habit.target_count ?? 8)
  const [unit, setUnit] = useState(habit.unit ?? '')
  const [overrides, setOverrides] = useState(habit.color_overrides ?? {})
  const [finalTarget, setFinalTarget] = useState(goal?.final_target_value ?? 60)
  const [timeline, setTimeline] = useState(goal?.estimated_timeline ?? '')
  const [stage, setStageLocal] = useState<Stage>(goal?.current_stage ?? 'habit_forming')
  // 📋 مدت چله — اگر چله‌ی فعال هنوز لاگ ندارد، همان‌جا تغییر می‌کند؛ وگرنه از چله‌ی بعد
  const [days, setDays] = useState(habit.table?.duration_days ?? DEFAULT_TABLE_DAYS)
  // 📅 تاریخ شروع چله — جابه‌جایی شروع (اگر لاگ ندارد کامل جابه‌جا می‌شود؛ وگرنه فقط نمایش)
  const [startDate, setStartDate] = useState(activeStep(habit.table!)?.start_date ?? todayKey())

  const save = () => {
    if (!title.trim()) return
    setHabits(hs => hs.map(h => {
      if (String(h.id) !== String(habit.id)) return h
      const h2 = h as unknown as HabitV2
      let table = h2.table
      if (table) {
        const act = activeStep(table)
        const canReshape = act && (act.daily_logs?.length ?? 0) === 0
        table = {
          ...table,
          duration_days: Math.min(365, Math.max(1, days)),
          steps: canReshape && act
            ? table.steps.map(s => s === act
              ? { ...s, duration_days: Math.min(365, Math.max(1, days)), start_date: startDate }
              : s)
            : table.steps,
        }
      }
      return {
        ...h2,
        title: title.trim(), icon, color,
        type,
        target_minutes: type === 'timer' ? Math.max(1, minutes) : undefined,
        target_count: type === 'counter' ? Math.max(1, count) : undefined,
        unit: unit.trim() || undefined,
        color_overrides: Object.keys(overrides).length > 0 ? overrides : undefined,
        table,
      } as unknown as (typeof hs)[number]
    }))
    if (goal) {
      setGoals(gs => gs.map(g => String(g.id) === String(goal.id) ? {
        ...g,
        final_target_value: Math.max(0.0001, finalTarget),
        estimated_timeline: timeline.trim() || undefined,
        current_stage: stage,
      } as unknown as (typeof gs)[number] : g))
    }
    onClose()
  }

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={onClose}
    >
      <div onClick={e => e.stopPropagation()} style={{ width: 400, maxWidth: '92vw', maxHeight: '88vh', overflowY: 'auto' }}>
        <Card style={{ padding: 22 }}>
          <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 14, color: 'var(--text-primary)' }}>ویرایش عادت</div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>آیکون</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {ICONS.map(ic => (
                <button key={ic} onClick={() => setIcon(ic)} style={{
                  width: 34, height: 34, borderRadius: 10,
                  background: icon === ic ? 'var(--accent-soft)' : 'var(--bg-hover)',
                  border: `1.5px solid ${icon === ic ? 'var(--accent)' : 'var(--border)'}`,
                  cursor: 'pointer', fontSize: 17,
                }}>{ic}</button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>نام عادت</div>
            <input value={title} onChange={e => setTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && save()}
              style={{ width: '100%', padding: '10px 12px', borderRadius: 10, boxSizing: 'border-box', border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>رنگ</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {COLORS.map(c => (
                <div key={c} onClick={() => setColor(c)} style={{
                  width: 24, height: 24, borderRadius: '50%', cursor: 'pointer', background: c,
                  border: color === c ? '3px solid var(--border-strong)' : '2px solid transparent',
                }} />
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>نوع</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {(['timer', 'counter', 'boolean'] as const).map(t => (
                <button key={t} onClick={() => setType(t)} style={{
                  flex: 1, padding: '8px 0', borderRadius: 10, cursor: 'pointer',
                  border: `1.5px solid ${type === t ? 'var(--accent)' : 'var(--border)'}`,
                  background: type === t ? 'var(--accent-soft)' : 'transparent',
                  color: type === t ? 'var(--accent-ink)' : 'var(--text-muted)',
                  fontSize: 11.5, fontWeight: type === t ? 700 : 400, fontFamily: 'inherit',
                }}>{TYPE_LABEL[t]}</button>
              ))}
            </div>
          </div>

          {type === 'timer' && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>هدف روزانه (دقیقه)</div>
              <input type="number" min={1} max={480} value={minutes}
                onChange={e => setMinutes(Math.min(480, Math.max(1, Number(e.target.value) || 1)))}
                style={{ width: 74, padding: '8px 10px', borderRadius: 9, textAlign: 'center', direction: 'ltr', border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
            </div>
          )}
          {type === 'counter' && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>هدف روزانه + واحد</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="number" min={1} value={count}
                  onChange={e => setCount(Math.max(1, Number(e.target.value) || 1))}
                  style={{ width: 74, padding: '8px 10px', borderRadius: 9, textAlign: 'center', direction: 'ltr', border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
                <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="واحد"
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 9, border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 12.5, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
              </div>
            </div>
          )}

          {/* 📋 مدت + تاریخ شروع چله */}
          {habit.table && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>مدت چله (روز)</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <input type="number" min={1} max={365} value={days}
                  onChange={e => setDays(Math.min(365, Math.max(1, Number(e.target.value) || 1)))}
                  style={{ width: 74, padding: '8px 10px', borderRadius: 9, textAlign: 'center', direction: 'ltr', border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
                {DURATION_CHOICES.map(d => (
                  <button key={d} onClick={() => setDays(d)} style={{
                    padding: '5px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 11, fontFamily: 'inherit',
                    border: days === d ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                    background: days === d ? 'var(--accent-soft)' : 'transparent',
                    color: days === d ? 'var(--accent-ink)' : 'var(--text-muted)',
                  }}>{toPersianNum(d)}</button>
                ))}
              </div>
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>تاریخ شروع چله</div>
                <ShamsiDatePicker value={startDate} onChange={setStartDate} />
              </div>
              {(habit.table.steps.find(s => s.status === 'active')?.daily_logs.length ?? 0) > 0 && (
                <div style={{ fontSize: 10, color: '#F2A65A', marginTop: 5 }}>
                  چله‌ی فعال لاگ دارد — تغییر مدت/شروع از چله‌ی بعدی اعمال می‌شود.
                </div>
              )}
            </div>
          )}

          {/* رنگ‌های کیفیت — override اختیاری (§10) */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
              رنگ‌های کیفیت (اختیاری — خالی = تنظیم global)
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              {(['complete', 'incomplete', 'emergency'] as const).map(q => (
                <label key={q} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--text-secondary)' }}>
                  <input
                    type="color"
                    value={overrides[q] ?? { complete: '#2E7D5B', incomplete: '#F2A65A', emergency: '#E05A5A' }[q]}
                    onChange={e => setOverrides(o => ({ ...o, [q]: e.target.value }))}
                    style={{ width: 28, height: 22, border: 'none', background: 'none', cursor: 'pointer', padding: 0 }}
                  />
                  {q === 'complete' ? 'کامل' : q === 'incomplete' ? 'ناقص' : 'اضطراری'}
                </label>
              ))}
            </div>
          </div>

          {habit.advanced_mode && goal && (
            <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 10, background: 'rgba(110,159,255,0.06)', border: '1px solid rgba(110,159,255,0.25)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#6E9FFF', marginBottom: 8 }}>🎯 هدف پیشرفته — قابل تغییر در هر لحظه</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <Field label="مقدار نهایی" value={finalTarget} onChange={setFinalTarget} min={1} suffix={goal.unit} />
                <input value={timeline} onChange={e => setTimeline(e.target.value)} placeholder="بازه‌ی تخمینی (مثلاً: ۶ ماه)"
                  style={{ flex: 1, minWidth: 120, padding: '7px 10px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 11.5, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 4 }}>
                مرحله‌ی بلوغ — از بخش اهداف هم قابل تغییر است ({STAGE_HINT[stage]})
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                {STAGES.map(s => (
                  <button key={s} onClick={() => setStageLocal(s)} style={{
                    flex: 1, padding: '6px 0', borderRadius: 8, cursor: 'pointer', fontSize: 10.5, fontFamily: 'inherit',
                    border: `1.5px solid ${stage === s ? '#6E9FFF' : 'var(--border)'}`,
                    background: stage === s ? 'rgba(110,159,255,0.12)' : 'transparent',
                    color: stage === s ? '#6E9FFF' : 'var(--text-muted)', fontWeight: stage === s ? 700 : 400,
                  }}>{STAGE_LABEL[s]}</button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => { if (window.confirm(`حذف «${habit.title}»؟ تمام سابقه پاک می‌شود.`)) { setHabits(hs => hs.filter(h => String(h.id) !== String(habit.id))); onClose() } }}
              style={{ padding: '10px 14px', borderRadius: 10, border: '1.5px solid #E05A5A', background: 'transparent', color: '#E05A5A', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>🗑 حذف</button>
            <div style={{ flex: 1 }} />
            <button onClick={onClose} style={{ padding: '10px 16px', borderRadius: 10, border: '1.5px solid var(--border)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>انصراف</button>
            <button onClick={save} disabled={!title.trim()} style={{
              padding: '10px 20px', borderRadius: 10, border: 'none',
              background: title.trim() ? 'var(--accent)' : 'var(--border)',
              color: title.trim() ? 'white' : 'var(--text-muted)',
              fontSize: 13, fontWeight: 700, cursor: title.trim() ? 'pointer' : 'not-allowed', fontFamily: 'inherit',
            }}>ذخیره</button>
          </div>
        </Card>
      </div>
    </div>
  )
}

// ─── shared style atoms ───────────────────────────────────────────────────────

function Field({ label, value, onChange, min = 1, max = 99999, suffix }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; suffix?: string
}) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--text-muted)' }}>
      {label}
      <input
        type="number" min={min} max={max} value={value}
        onChange={e => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
        style={{
          width: 64, padding: '6px 6px', borderRadius: 8, textAlign: 'center', direction: 'ltr',
          border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
          fontSize: 11.5, fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none',
        }}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  )
}

function miniBtn(color: string): React.CSSProperties {
  return {
    width: 22, height: 22, borderRadius: 6, cursor: 'pointer', flexShrink: 0,
    border: `1.5px solid ${color}`, background: 'transparent', color,
    fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'inherit',
  }
}

function promptBtn(color: string, filled = false): React.CSSProperties {
  return {
    padding: '7px 14px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
    border: `1.5px solid ${color}`, fontSize: 11.5, fontWeight: 700,
    background: filled ? color : `${color}14`, color: filled ? '#fff' : color,
    transition: 'all 0.15s',
  }
}

function fmtClock(ms: number): string {
  const s = Math.ceil(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** تاریخ کوتاه شمسی برای نمایش (مثلاً: ۲۶ شهریور) */
function shamsiShort(iso: string): string {
  const d = new Date(iso + 'T12:00:00')
  if (isNaN(d.getTime())) return iso
  const s = toShamsi(d)
  return `${toPersianNum(s.day)} ${s.monthName}`
}

// re-export برای سازگاری با فراخوانی‌های بیرونی احتمالی
export { tapQuality, setValue }
