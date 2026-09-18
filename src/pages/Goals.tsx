// ═══════════════════════════════════════════════════════════════════════════════
// Goals v2 — بخش اهداف (§7)
//
// اهداف مستقل‌اند ولی وقتی به عادت پیشرفته وصل‌اند، همه‌چیز دوطرفه دیده می‌شود:
// زیرهدف‌ها، نوار کلی، مرحله‌ی بلوغ، شکست/بازیابی — همان داده، نمای دیگر.
// ═══════════════════════════════════════════════════════════════════════════════

import { useState, useMemo } from 'react'
import { toPersianNum } from '../lib/shamsi'
import { PageHeader, Card, SectionLabel } from '../lib/ui'
import { useHabitsV2, ensureV2Data, habitStateOfDay, loadQualityColors, setValue, tapQuality } from '../lib/habits-v2/bridge'
import type { LogSetters } from '../lib/habits-v2/bridge'
import { qualityColor, habitDailyTarget } from '../lib/habits-v2/quality'
import type { GoalV2, HabitV2, Stage } from '../lib/habits-v2/model'
import { STAGE_LABEL, STAGE_HINT } from '../lib/habits-v2/model'
import {
  activeSubGoal, activeCycle, overallProgress, increaseSubGoal, repeatSubGoal,
  advanceStage, failGoal, recoverGoal, setStage as engineSetStage, subGoalReachedFinal,
} from '../lib/habits-v2/engine'
import { todayKey, addDays, daysBetween } from '../lib/habits-v2/dates'
import { CycleTap, nextTapHint } from '../components/CycleTap'
import { NextSubGoalPrompt, FailModal, RecoverModal } from '../lib/habits-v2/GoalActions'

const AREAS = ['یادگیری', 'سلامت', 'مطالعه', 'مالی', 'روابط', 'عادت‌ها']
const AREA_COLORS: Record<string, string> = {
  یادگیری: '#6E9FFF', سلامت: '#F2A65A', مطالعه: '#4B3F72', مالی: '#7BA88A', روابط: '#E86A4F', عادت‌ها: '#B0486B',
}

export default function Goals() {
  ensureV2Data()
  const { habits, goals, setGoals, setHabits } = useHabitsV2()
  const colors = useMemo(() => loadQualityColors(), [])
  const setters: LogSetters = { setHabits, setGoals }

  const [activeArea, setActiveArea] = useState('همه')
  const [showAdd, setShowAdd] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newArea, setNewArea] = useState('یادگیری')
  const [newFinal, setNewFinal] = useState(60)
  const [newUnit, setNewUnit] = useState('')
  const [newTimeline, setNewTimeline] = useState('')
  const [failFor, setFailFor] = useState<string | null>(null)
  const [recoverFor, setRecoverFor] = useState<string | null>(null)

  const today = todayKey()

  const addGoal = () => {
    if (!newTitle.trim()) return
    const g: GoalV2 = {
      id: `g-${Date.now()}`,
      title: newTitle.trim(),
      created_at: Date.now(),
      final_target_value: Math.max(0.0001, newFinal),
      unit: newUnit.trim() || 'واحد',
      estimated_timeline: newTimeline.trim() || undefined,
      current_stage: 'habit_forming',
      cycles: [{
        id: `cy-${Date.now()}`,
        attempt_number: 1,
        status: 'active',
        started_at: today,
        sub_goals: [],
      }],
      habit_ids: [],
      area: newArea,
      areaColor: AREA_COLORS[newArea] ?? '#4B3F72',
    }
    setGoals(gs => [...gs, g as unknown as (typeof gs)[number]])
    setNewTitle(''); setNewUnit(''); setNewTimeline(''); setNewFinal(60)
    setShowAdd(false)
  }

  const deleteGoal = (goalId: string) => {
    const goal = goals.find(g => String(g.id) === goalId) as GoalV2 | undefined
    if (!goal) return
    const linkedCount = (habits as unknown as HabitV2[]).filter(h => String(h.goal_id) === String(goalId)).length
    const msg = linkedCount > 0
      ? `حذف هدف «${goal.title}»؟\n\n${toPersianNum(linkedCount)} عادت متصل حفظ می‌شود و به عادت معمولی تبدیل می‌شود (سابقه‌ی ثبت‌شده‌ی آن‌ها باقی می‌ماند).`
      : `حذف هدف «${goal.title}»؟ تمام سابقه‌ی آن پاک می‌شود.`
    if (!window.confirm(msg)) return
    setGoals(gs => gs.filter(g => String(g.id) !== String(goalId)))
    // عادت‌های متصل حذف نمی‌شوند — عادت معمولی می‌شوند (goal_id و advanced_mode پاک می‌شود؛
    // تاریخچه‌ی ثبت‌شده روی خود عادت (mirror) باقی می‌ماند)
    setHabits(hs => hs.map(h => String((h as unknown as HabitV2).goal_id) === String(goalId)
      ? { ...(h as unknown as HabitV2), goal_id: undefined, advanced_mode: false } as unknown as (typeof hs)[number]
      : h))
  }

  const visible = goals
    .filter(g => activeArea === 'همه' || (g as GoalV2).area === activeArea || !(g as GoalV2).area)
    .map(g => g as GoalV2)

  const patchGoal = (goalId: string, patch: (g: GoalV2) => GoalV2) => {
    setGoals(gs => gs.map(g => String(g.id) === goalId ? patch(g as GoalV2) as unknown as (typeof gs)[number] : g))
  }

  return (
    <div style={{ padding: '32px 36px 40px', minHeight: '100%' }}>
      <PageHeader
        title="اهداف"
        subtitle={`${toPersianNum(goals.length)} هدف · رشد تدریجی: عادت‌سازی ← ملکه‌سازی ← تثبیت`}
        actions={
          <button
            onClick={() => setShowAdd(true)}
            style={{
              padding: '8px 16px', borderRadius: 10, border: 'none',
              background: 'var(--accent)', color: 'white', fontSize: 12.5, fontWeight: 700,
              cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            + هدف جدید
          </button>
        }
      />

      {/* Area filter */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 20, flexWrap: 'wrap' }}>
        {['همه', ...AREAS].map(area => (
          <button
            key={area}
            onClick={() => setActiveArea(area)}
            style={{
              padding: '6px 14px', borderRadius: 99, border: '1.5px solid',
              borderColor: activeArea === area ? '#4B3F72' : 'var(--border)',
              background: activeArea === area ? '#4B3F72' : 'transparent',
              color: activeArea === area ? 'white' : 'var(--text-secondary)',
              fontSize: 12, fontWeight: activeArea === area ? 600 : 400,
              cursor: 'pointer', transition: 'all 0.15s',
            }}
          >
            {area}
          </button>
        ))}
      </div>

      {/* Goals list */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {visible.length === 0 && (
          <Card style={{ textAlign: 'center', padding: '36px 0', color: 'var(--text-muted)', fontSize: 13 }}>
            هنوز هدفی ندارید — یک هدف بسازید و عادت‌های پیشرفته‌اش را در بخش عادت‌ها اضافه کنید
          </Card>
        )}
        {visible.map(goal => (
          <GoalCard
            key={String(goal.id)}
            goal={goal}
            habits={habits as unknown as HabitV2[]}
            colors={colors}
            setters={{ setHabits, setGoals }}
            onFail={() => setFailFor(String(goal.id))}
            onRecover={() => setRecoverFor(String(goal.id))}
            onDelete={() => deleteGoal(String(goal.id))}
            patch={p => patchGoal(String(goal.id), p)}
          />
        ))}
      </div>

      {/* ── Add goal modal ── */}
      {showAdd && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(36,27,58,0.55)', backdropFilter: 'blur(6px)' }}
          onClick={e => { if (e.target === e.currentTarget) setShowAdd(false) }}
        >
          <div className="fade-up" style={{ width: 430, maxWidth: '92vw', background: 'var(--bg-elevated)', borderRadius: 20, padding: '22px', border: '1px solid var(--border)', boxShadow: '0 24px 64px rgba(0,0,0,0.3)' }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 16 }}>🎯 هدف جدید</div>

            <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>عنوان هدف</label>
            <input
              autoFocus
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addGoal(); if (e.key === 'Escape') setShowAdd(false) }}
              placeholder="مثلاً: یادگیری پایتون"
              style={{ width: '100%', boxSizing: 'border-box', background: 'var(--bg-hover)', border: '1.5px solid var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 13.5, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>حیطه</label>
                <select
                  value={newArea}
                  onChange={e => setNewArea(e.target.value)}
                  style={{ width: '100%', background: 'var(--bg-hover)', border: '1.5px solid var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
                >
                  {AREAS.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>مقدار نهایی</label>
                <input
                  type="number" min={1}
                  value={newFinal}
                  onChange={e => setNewFinal(Math.max(1, Number(e.target.value) || 1))}
                  style={{ width: '100%', boxSizing: 'border-box', background: 'var(--bg-hover)', border: '1.5px solid var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none', direction: 'ltr' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>واحد (اختیاری)</label>
                <input
                  value={newUnit}
                  onChange={e => setNewUnit(e.target.value)}
                  placeholder="دقیقه، صفحه…"
                  style={{ width: '100%', boxSizing: 'border-box', background: 'var(--bg-hover)', border: '1.5px solid var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginBottom: 5 }}>بازه‌ی تخمینی (اختیاری)</label>
                <input
                  value={newTimeline}
                  onChange={e => setNewTimeline(e.target.value)}
                  placeholder="مثلاً: ۶ ماه، ۱ سال"
                  style={{ width: '100%', boxSizing: 'border-box', background: 'var(--bg-hover)', border: '1.5px solid var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 18, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowAdd(false)}
                style={{ padding: '9px 18px', borderRadius: 10, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}
              >انصراف</button>
              <button
                onClick={addGoal}
                style={{ padding: '9px 20px', borderRadius: 10, border: 'none', background: '#F2A65A', color: '#241B3A', fontSize: 12.5, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', boxShadow: '0 2px 8px rgba(242,166,90,0.4)' }}
              >✓ افزودن هدف</button>
            </div>
          </div>
        </div>
      )}

      {/* Fail/Recover modals — همان مودال‌های مشترک با بخش عادت‌ها */}
      {failFor && goals.find(g => String(g.id) === failFor) && (
        <FailModal
          goal={goals.find(g => String(g.id) === failFor) as GoalV2}
          onClose={() => setFailFor(null)}
          onConfirm={(tv, dd, note) => { patchGoal(failFor, g => failGoal(g, tv, dd, today, note)); setFailFor(null) }}
        />
      )}
      {recoverFor && goals.find(g => String(g.id) === recoverFor) && (
        <RecoverModal
          goal={goals.find(g => String(g.id) === recoverFor) as GoalV2}
          onClose={() => setRecoverFor(null)}
          onConfirm={(dd, note) => { patchGoal(recoverFor, g => recoverGoal(g, dd, note, today)); setRecoverFor(null) }}
        />
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// GoalCard — یک هدف با نوار کلی، مرحله، زیرهدف‌ها و عادت‌های متصل
// ═══════════════════════════════════════════════════════════════════════════════

function GoalCard({ goal, habits, colors, setters, onFail, onRecover, onDelete, patch }: {
  goal: GoalV2
  habits: HabitV2[]
  colors: ReturnType<typeof loadQualityColors>
  setters: LogSetters
  onFail: () => void
  onRecover: () => void
  onDelete: () => void
  patch: (p: (g: GoalV2) => GoalV2) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [editMode, setEditMode] = useState(false)
  const [title, setTitle] = useState(goal.title)
  const [finalTarget, setFinalTarget] = useState(goal.final_target_value)
  const [unit, setUnit] = useState(goal.unit)
  const [timeline, setTimeline] = useState(goal.estimated_timeline ?? '')

  const sub = activeSubGoal(goal)
  const cycle = activeCycle(goal)
  const prog = overallProgress(goal)
  const linkedHabits = habits.filter(h => String(h.goal_id) === String(goal.id))
  const today = todayKey()
  const accent = goal.areaColor ?? '#4B3F72'

  const saveEdit = () => {
    patch(g => ({
      ...g,
      title: title.trim() || g.title,
      final_target_value: Math.max(0.0001, finalTarget),
      unit: unit.trim() || g.unit,
      estimated_timeline: timeline.trim() || undefined,
    }))
    setEditMode(false)
  }

  return (
    <div style={{ background: 'var(--bg-elevated)', borderRadius: 18, border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)', overflow: 'hidden', transition: 'all 0.2s' }}>
      {/* Header */}
      <div
        style={{ padding: '18px 24px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 16 }}
        onClick={() => setExpanded(e => !e)}
      >
        {/* Radial progress — نوار کلی §3.3 */}
        <div style={{ position: 'relative', flexShrink: 0, width: 56, height: 56 }}>
          <svg width="56" height="56" viewBox="0 0 56 56" style={{ transform: 'rotate(-90deg)' }}>
            <circle cx="28" cy="28" r="22" fill="none" stroke="var(--border)" strokeWidth="4" />
            <circle
              cx="28" cy="28" r="22" fill="none"
              stroke={accent}
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={`${2 * Math.PI * 22}`}
              strokeDashoffset={`${2 * Math.PI * 22 * (1 - prog)}`}
              style={{ transition: 'stroke-dashoffset 0.7s ease' }}
            />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, color: accent }}>
            {toPersianNum(Math.round(prog * 100))}٪
          </div>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{goal.title}</span>
            {goal.area && (
              <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 99, background: `${accent}18`, color: accent, fontWeight: 700 }}>
                {goal.area}
              </span>
            )}
            <StageChip stage={goal.current_stage} onSet={s => patch(g => engineSetStage(g, s))} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              🎯 نهایی: {toPersianNum(goal.final_target_value)} {goal.unit}
              {goal.estimated_timeline ? ` · ⏳ ${goal.estimated_timeline}` : ''}
            </span>
            {sub && (
              <span style={{ fontSize: 11.5, color: '#6E9FFF', fontWeight: 600 }}>
                زیرهدف فعال: {toPersianNum(sub.target_value)} × {toPersianNum(sub.duration_days)} روز
              </span>
            )}
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              تلاش {toPersianNum(cycle?.attempt_number ?? 1)} · {toPersianNum(goal.cycles.length)} cycle
            </span>
          </div>
        </div>

        <span style={{ fontSize: 18, color: 'var(--text-muted)', transition: 'transform 0.2s', transform: expanded ? 'rotate(90deg)' : 'rotate(0)', display: 'block' }}>
          ›
        </span>
      </div>

      {/* Expanded */}
      {expanded && (
        <div style={{ borderTop: '1px solid var(--border)', padding: '16px 24px', background: 'var(--bg-hover)' }}>
          {/* ویرایش سریع هدف (§3.3 — در هر لحظه) */}
          {editMode ? (
            <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-elevated)', border: '1px solid rgba(110,159,255,0.3)' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input value={title} onChange={e => setTitle(e.target.value)} placeholder="عنوان"
                  style={{ flex: 1, minWidth: 140, padding: '7px 10px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 12, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
                <input type="number" min={1} value={finalTarget} onChange={e => setFinalTarget(Math.max(1, Number(e.target.value) || 1))} title="مقدار نهایی"
                  style={{ width: 80, padding: '7px 8px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 12, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none', direction: 'ltr' }} />
                <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="واحد"
                  style={{ width: 80, padding: '7px 10px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 12, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
                <input value={timeline} onChange={e => setTimeline(e.target.value)} placeholder="بازه‌ی تخمینی"
                  style={{ width: 110, padding: '7px 10px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg-elevated)', fontSize: 12, color: 'var(--text-primary)', fontFamily: 'inherit', outline: 'none' }} />
                <button onClick={saveEdit} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: '#2E7D5B', color: '#fff', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>✓ ذخیره</button>
                <button onClick={() => setEditMode(false)} style={{ padding: '7px 12px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit' }}>انصراف</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
              <button onClick={() => setEditMode(true)} style={gBtn('var(--text-muted)')}>✏️ ویرایش هدف</button>
              <button onClick={onFail} style={gBtn('#E05A5A')}>⚠️ شکست</button>
              <button onClick={onRecover} disabled={!sub} style={{ ...gBtn('#F2A65A'), opacity: sub ? 1 : 0.4, cursor: sub ? 'pointer' : 'not-allowed' }}>🔄 بازیابی</button>
              <button onClick={onDelete} style={{ ...gBtn('#E05A5A'), marginInlineStart: 'auto' }}>🗑 حذف هدف</button>
            </div>
          )}

          {/* پرسش زیرهدف بعدی */}
          <NextSubGoalPrompt
            goal={goal}
            handlers={{
              onIncrease: (tv, dd) => patch(g => increaseSubGoal(g, tv, dd, today)),
              onRepeat: dd => patch(g => repeatSubGoal(g, dd, today)),
              onAdvanceStage: dd => patch(g => advanceStage(g, dd, today)),
              onFail: () => onFail(),
              onRecover: () => onRecover(),
            }}
          />

          {/* زنجیره‌ی زیرهدف‌های cycle فعال */}
          {cycle && cycle.sub_goals.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8, fontWeight: 700 }}>
                زنجیره‌ی زیرهدف‌ها ({toPersianNum(cycle.sub_goals.length)})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {[...cycle.sub_goals].reverse().map(s => (
                  <SubGoalRow key={s.id} sub={s} goal={goal} habits={linkedHabits} colors={colors} setters={setters} />
                ))}
              </div>
            </div>
          )}
          {(!cycle || cycle.sub_goals.length === 0) && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '10px 0 14px', lineHeight: 1.9 }}>
              این هدف هنوز عادت پیشرفته‌ای ندارد. در بخش «عادت‌ها» یک عادت با
              <b> حالت پیشرفته </b> بسازید تا زیرهدف‌هایش اینجا دیده شوند (§7).
            </div>
          )}

          {/* عادت‌های متصل */}
          {linkedHabits.length > 0 && (
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8, fontWeight: 700 }}>
                🔗 عادت‌های این هدف
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {linkedHabits.map(h => {
                  // لاگ عادت‌های متصل همین‌جا در goal زندگی می‌کند — goals=[goal]
                  const st = habitStateOfDay(h, today, [goal])
                  const target = habitDailyTarget(h)
                  return (
                    <div key={String(h.id)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                      <span style={{ fontSize: 15 }}>{h.icon}</span>
                      <span style={{ flex: 1, fontSize: 12.5, color: 'var(--text-primary)' }}>{h.title}</span>
                      {h.type !== 'boolean' && h.type !== 'timer' && (
                        <span className="tabular" style={{ fontSize: 10.5, color: 'var(--text-muted)', direction: 'ltr' }}>
                          {toPersianNum(Math.round(st.value * 10) / 10)}/{toPersianNum(target)}
                        </span>
                      )}
                      <div onClick={e => e.stopPropagation()}>
                        <CycleTap
                          state={st.quality}
                          colors={{ complete: qualityColor('complete', colors, h), incomplete: qualityColor('incomplete', colors, h), emergency: qualityColor('emergency', colors, h) }}
                          title={nextTapHint(st.quality, target, h.unit)}
                          onCycle={next => tapQuality(setters, h, today, next, [goal])}
                          onExact={v => setValue(setters, h, today, v ?? 0, undefined, [goal])}
                          exactUnit={h.unit || (h.type === 'timer' ? 'دقیقه' : '')}
                          exactCurrent={st.value}
                          simple={!h.advanced_mode}
                          size={22}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Stage chip — تغییر مرحله از هر دو بخش (§7) ───────────────────────────────

function StageChip({ stage, onSet }: { stage: Stage; onSet: (s: Stage) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} onClick={e => e.stopPropagation()}>
      <button
        onClick={() => setOpen(o => !o)}
        title={STAGE_HINT[stage] + ' — کلیک: تغییر مرحله'}
        style={{
          fontSize: 9.5, fontWeight: 700, padding: '2px 9px', borderRadius: 99, cursor: 'pointer',
          border: 'none', fontFamily: 'inherit',
          background: stage === 'habit_forming' ? 'rgba(110,159,255,0.14)' : stage === 'mastery' ? 'rgba(46,125,91,0.14)' : 'rgba(192,116,48,0.14)',
          color: stage === 'habit_forming' ? '#6E9FFF' : stage === 'mastery' ? '#2E7D5B' : '#C07430',
        }}
      >
        {STAGE_LABEL[stage]} ▾
      </button>
      {open && (
        <span style={{
          position: 'absolute', top: '100%', marginInlineStart: 0, marginTop: 4, zIndex: 40,
          background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 10,
          boxShadow: 'var(--shadow)', padding: 6, display: 'flex', flexDirection: 'column', gap: 3, minWidth: 130,
        }}>
          {(['habit_forming', 'mastery', 'consolidation'] as const).map(s => (
            <button
              key={s}
              onClick={() => { onSet(s); setOpen(false) }}
              style={{
                textAlign: 'right', padding: '6px 10px', borderRadius: 7, cursor: 'pointer',
                border: 'none', fontSize: 11, fontFamily: 'inherit',
                background: s === stage ? 'var(--accent-soft)' : 'transparent',
                color: s === stage ? 'var(--accent-ink)' : 'var(--text-secondary)',
                fontWeight: s === stage ? 700 : 400,
              }}
            >
              {STAGE_LABEL[s]}{s === stage ? ' ✓' : ''}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

// ─── SubGoalRow — یک زیرهدف با مربع‌های روز ───────────────────────────────────

function SubGoalRow({ sub, goal, habits, colors, setters }: {
  sub: GoalV2['cycles'][number]['sub_goals'][number]
  goal: GoalV2
  habits: HabitV2[]
  colors: ReturnType<typeof loadQualityColors>
  setters: LogSetters
}) {
  const today = todayKey()
  const habit = habits[0] // ثبت مقدار از طریق اولین عادت متصل (مسیر writeLog)
  const dayIn = Math.min(sub.duration_days, daysBetween(sub.start_date, today) + 1)
  const isFutureDay = (d: string) => d > today
  return (
    <div style={{ padding: '9px 12px', borderRadius: 10, background: 'var(--bg-elevated)', border: `1px solid ${sub.status === 'active' ? 'rgba(110,159,255,0.4)' : 'var(--border)'}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <span style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: sub.status === 'active' ? 700 : 400 }}>
          {sub.is_recovery ? '🔄' : '▪'} {toPersianNum(sub.target_value)} {goal.unit} × {toPersianNum(sub.duration_days)} روز
          {' · '}{STAGE_LABEL[sub.stage]}
          {sub.status === 'active' ? ` · روز ${toPersianNum(dayIn)}` : sub.status === 'completed' ? ' · ✓ کامل' : ' · نیمه‌کاره'}
        </span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {toPersianNum(sub.start_date)} → {toPersianNum(sub.end_date)}
        </span>
      </div>
      {sub.is_recovery && sub.recovery_note && (
        <div style={{ fontSize: 10, color: '#F2A65A', marginTop: 3 }}>«{sub.recovery_note}»</div>
      )}
      {/* مربع‌های روز */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 6, direction: 'ltr' }}>
        {Array.from({ length: sub.duration_days }, (_, i) => addDays(sub.start_date, i)).map(day => {
          const log = sub.daily_logs.find(l => l.date === day)
          const clickable = !!habit && !isFutureDay(day) && sub.status === 'active'
          return (
            <button
              key={day}
              disabled={!clickable}
              title={`${day}${log ? ` — ${toPersianNum(log.actual_value)}` : ''}${!clickable ? ' (غیرفعال)' : ' — کلیک: ثبت چرخشی'}`}
              onClick={() => {
                if (!habit || !clickable) return
                const next = log
                  ? (log.quality === 'complete' ? 'incomplete' : log.quality === 'incomplete' ? 'emergency' : 'empty' as const)
                  : 'complete' as const
                tapQuality(setters, habit, day, next, [goal])
              }}
              style={{
                width: 14, height: 14, borderRadius: 4, cursor: clickable ? 'pointer' : 'default',
                background: log ? qualityColor(log.quality, colors, habit) : 'var(--border)',
                opacity: isFutureDay(day) ? 0.3 : log ? 0.95 : 0.6,
                outline: day === today ? '2px solid #F2A65A' : 'none', outlineOffset: -1,
                border: 'none', padding: 0,
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

function gBtn(color: string): React.CSSProperties {
  return {
    padding: '6px 12px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
    border: `1px solid ${color}`, background: 'transparent', color,
    fontSize: 11, fontWeight: 600, transition: 'all 0.15s',
  }
}
