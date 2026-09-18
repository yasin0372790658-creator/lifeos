// ═══════════════════════════════════════════════════════════════════════════════
// HabitTable (چله) tests — مدل تاریخ‌محور: تاریخ شروع + قفل آینده + گذار صریح
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  makeTable, activeStep, stepStats, todaySlot, currentCellDay, isSlotEditable,
  slotDate, normalizeTable, withTableLog, recordTableSession, recordTableTap,
  nextStepTarget, startNextStep, tableStats, nextStageOf,
} from '../table'
import { todayKey } from '../../habits-v2/dates'
import type { HabitV2 } from '../model'

const TODAY = '2026-09-16' // سه‌شنبه

function habitWith(table = makeTable(40, 10, 'دقیقه', { startDate: TODAY })): HabitV2 {
  return {
    id: 'h-1', title: 'مطالعه', icon: '📚', color: '#4B3F72',
    type: 'timer', advanced_mode: false,
    target_minutes: 10, unit: 'دقیقه',
    table, daily_logs: [], created_at: 0,
  }
}

describe('makeTable — تاریخ شروع', () => {
  it('جدول با یک چله‌ی فعال و start_date ساخته می‌شود', () => {
    const t = makeTable(40, 10, 'دقیقه', { startDate: TODAY })
    expect(t.duration_days).toBe(40)
    expect(t.current_step).toBe(1)
    expect(t.steps).toHaveLength(1)
    expect(t.steps[0]).toMatchObject({ target: 10, duration_days: 40, done_days: 0, status: 'active', start_date: TODAY, stage: 'habit_forming' })
  })

  it('بدون تاریخ شروع → امروز', () => {
    // todayKey واقعی — فقط شکل تاریخ را چک می‌کنیم (بدون hardcode که با گذر روز بشکند)
    expect(makeTable(40, 10).steps[0].start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(makeTable(40, 10).steps[0].start_date).toBe(todayKey())
  })

  it('طول خارج از بازه clamp می‌شود', () => {
    expect(makeTable(0, 5).duration_days).toBe(1)
    expect(makeTable(9999, 5).duration_days).toBe(365)
    expect(makeTable(38.6, 5).duration_days).toBe(39)
  })
})

describe('نگاشت تاریخ ↔ مربع + قفل آینده', () => {
  it('مربع n = start_date + (n−1) روز', () => {
    const s = makeTable(40, 10, undefined, { startDate: TODAY }).steps[0]
    expect(slotDate(s, 1, TODAY)).toBe(TODAY)
    expect(slotDate(s, 2, TODAY)).toBe('2026-09-17')
    expect(slotDate(s, 40, TODAY)).toBe('2026-10-25')
  })

  it('امروز → مربع درست؛ قبل از شروع → ۰', () => {
    const s = makeTable(40, 10, undefined, { startDate: TODAY }).steps[0]
    expect(todaySlot(s, TODAY)).toBe(1)
    expect(todaySlot(s, '2026-09-20')).toBe(5)
    expect(todaySlot(s, '2026-09-10')).toBe(0) // قبل از شروع
    expect(todaySlot(s, '2026-11-01')).toBe(0) // بعد از پایان
  })

  it('🔒 مربع‌های آینده قابل ثبت نیستند', () => {
    const s = makeTable(40, 10, undefined, { startDate: TODAY }).steps[0]
    expect(isSlotEditable(s, 1, TODAY)).toBe(true) // امروز
    expect(isSlotEditable(s, 2, TODAY)).toBe(false) // فردا
    expect(isSlotEditable(s, 40, TODAY)).toBe(false)
  })

  it('🔒 باTableLog مربع آینده را رد می‌کند (همان reference برمی‌گردد)', () => {
    const h = habitWith()
    const out = withTableLog(h, '5', { actual_value: 10, quality: 'complete' }, TODAY)
    expect(out).toBe(h) // بی‌اثر
    expect(out.table!.steps[0].daily_logs).toHaveLength(0)
  })

  it('مربع جاری = مربع امروز', () => {
    const t = makeTable(40, 10, undefined, { startDate: TODAY })
    expect(currentCellDay(t, TODAY)).toBe(1)
    // ده روز بعد
    expect(currentCellDay(t, '2026-09-26')).toBe(11)
  })
})

describe('withTableLog — نوشتن مربع', () => {
  it('لاگ داخل daily_logs چله‌ی فعال نوشته می‌شود و done_days تازه می‌شود', () => {
    let h = habitWith()
    h = withTableLog(h, '1', { actual_value: 10, quality: 'complete' }, TODAY)
    expect(h.table!.steps[0].daily_logs).toHaveLength(1)
    expect(h.table!.steps[0].done_days).toBe(1)
    h = withTableLog(h, '2', { actual_value: 10, quality: 'complete' }, '2026-09-17')
    expect(h.table!.steps[0].done_days).toBe(2)
  })

  it('پاک‌کردن مربع، done_days را کم می‌کند', () => {
    let h = habitWith()
    h = withTableLog(h, '1', { actual_value: 10, quality: 'complete' }, TODAY)
    h = withTableLog(h, '2', { actual_value: 10, quality: 'complete' }, '2026-09-17')
    h = withTableLog(h, '2', null, '2026-09-17')
    expect(h.table!.steps[0].done_days).toBe(1)
  })

  it('پر شدن آخرین مربع → چله خودکار completed می‌شود (مرحله دست نمی‌خورد)', () => {
    let h = habitWith(makeTable(3, 10, undefined, { startDate: TODAY }))
    h = withTableLog(h, '1', { actual_value: 10, quality: 'complete' }, TODAY)
    h = withTableLog(h, '2', { actual_value: 10, quality: 'complete' }, '2026-09-17')
    expect(activeStep(h.table!)?.status).toBe('active')
    h = withTableLog(h, '3', { actual_value: 10, quality: 'complete' }, '2026-09-18')
    expect(activeStep(h.table!)).toBeUndefined()
    expect(h.table!.steps[0].status).toBe('completed')
    expect(h.table!.steps[0].done_days).toBe(3)
  })

  it('سه حالت کیفیت (✓/−/×) ذخیره می‌شود', () => {
    let h = habitWith(makeTable(5, 10, undefined, { startDate: TODAY }))
    h = withTableLog(h, '1', { actual_value: 10, quality: 'complete' }, TODAY)
    h = withTableLog(h, '2', { actual_value: 5, quality: 'incomplete' }, '2026-09-17')
    h = withTableLog(h, '3', { actual_value: 2, quality: 'emergency' }, '2026-09-18')
    const logs = h.table!.steps[0].daily_logs
    expect(logs.map(l => l.quality)).toEqual(['complete', 'incomplete', 'emergency'])
  })
})

describe('recordTableSession / recordTableTap — ثبت از تایمر/داشبورد', () => {
  it('دو جلسه در یک روز = یک مربع (تاریخ‌محور)', () => {
    let h = habitWith()
    h = recordTableSession(h, TODAY, { date: 'x', actual_value: 10, quality: 'complete' })
    h = recordTableSession(h, TODAY, { date: 'x', actual_value: 15, quality: 'complete' })
    const step = activeStep(h.table!)!
    expect(step.daily_logs).toHaveLength(1) // همان مربع ۱ overwrite شد
    expect(step.daily_logs[0].actual_value).toBe(15)

    h = recordTableSession(h, '2026-09-17', { date: 'x', actual_value: 10, quality: 'complete' })
    expect(activeStep(h.table!)!.daily_logs).toHaveLength(2)
    expect(activeStep(h.table!)!.daily_logs[1].date).toBe('2')
  })

  it('🔒 ثبت تایمر/تپ قبل از تاریخ شروع بی‌اثر است', () => {
    const h = habitWith(makeTable(40, 10, undefined, { startDate: '2026-09-20' }))
    expect(recordTableSession(h, TODAY, { date: 'x', actual_value: 10, quality: 'complete' })).toBe(h)
    expect(recordTableTap(h, TODAY, { actual_value: 10, quality: 'complete' })).toBe(h)
  })

  it('🔒 ثبت تایمر/تپ بعد از پایان چله بی‌اثر است', () => {
    const h = habitWith(makeTable(3, 10, undefined, { startDate: '2026-09-01' }))
    expect(recordTableTap(h, TODAY, { actual_value: 10, quality: 'complete' })).toBe(h)
  })
})

describe('normalizeTable — مهاجرت داده‌ی قدیمی', () => {
  it('استپ بدون start_date با حفظ تداوم کامل می‌شود', () => {
    const t = makeTable(40, 10, undefined, { startDate: TODAY })
    // شبیه‌سازی داده‌ی قدیمی
    const legacy = { ...t, steps: [{ ...t.steps[0], start_date: undefined as unknown as string }] }
    legacy.steps[0].daily_logs = [
      { date: '1', actual_value: 10, quality: 'complete' },
      { date: '2', actual_value: 10, quality: 'complete' },
      { date: '3', actual_value: 10, quality: 'complete' },
    ]
    const fixed = normalizeTable(legacy, TODAY)
    // آخرین مربع پرشده ۳ → شروع = امروز − ۲ روز → مربع امروز = ۳
    expect(fixed.steps[0].start_date).toBe('2026-09-14')
    expect(todaySlot(fixed.steps[0], TODAY)).toBe(3)
  })

  it('استپ لاگ‌دار قدیمی مربع امروز را حفظ می‌کند (قفل آینده سالم می‌ماند)', () => {
    const t = makeTable(40, 10, undefined, { startDate: TODAY })
    const legacy = { ...t, steps: [{ ...t.steps[0], start_date: undefined as unknown as string }] }
    const fixed = normalizeTable(legacy, TODAY)
    expect(todaySlot(fixed.steps[0], TODAY)).toBe(1)
  })
})

describe('چله‌ی بعدی — چند چله در یک مرحله + گذار صریح', () => {
  it('پیشنهاد بعدی = فعلی + گام، با سقف هدف نهایی', () => {
    const t = makeTable(40, 10, 'دقیقه', { finalTarget: 60, stepSize: 10 })
    expect(nextStepTarget(t)).toBe(20)
    t.steps[0].target = 55
    expect(nextStepTarget(t)).toBe(60) // سقف
  })

  it('بدون stepSize → گام = مقدار فعلی (دوبرابر شدن)', () => {
    expect(nextStepTarget(makeTable(40, 10))).toBe(20)
  })

  it('startNextStep در همان مرحله می‌ماند (چله‌های چندگانه در عادت‌سازی)', () => {
    let h = habitWith(makeTable(40, 10, 'دقیقه', { finalTarget: 60, stepSize: 10, startDate: TODAY }))
    const t2 = startNextStep(h.table!, 20, { todayISO: TODAY })
    expect(t2.steps).toHaveLength(2)
    expect(t2.steps[0].status).toBe('completed')
    expect(t2.steps[1]).toMatchObject({ target: 20, status: 'active', stage: 'habit_forming' })
    // شروع = روز بعد از آخرین روز چله‌ی قبل
    expect(t2.steps[1].start_date).toBe('2026-10-26')
    // 🔒 چله‌ی جدید هنوز شروع نشده — ثبت بی‌اثر
    expect(withTableLog({ ...h, table: t2 }, '1', { actual_value: 20, quality: 'complete' }, TODAY).table!.steps[1].daily_logs).toHaveLength(0)
    // و مربع امروز = ۰
    expect(currentCellDay(t2, TODAY)).toBe(0)
  })

  it('گذار مرحله فقط صریح است — ده چله در عادت‌سازی ممکن است', () => {
    let t = makeTable(7, 10, undefined, { startDate: '2026-01-01' })
    for (let i = 0; i < 9; i++) t = startNextStep(t, 10, { todayISO: TODAY })
    expect(t.steps).toHaveLength(10)
    expect(t.steps.every(s => s.stage === 'habit_forming')).toBe(true)
    // حالا گذار صریح به ملکه‌سازی
    const t2 = startNextStep(t, 10, { stage: 'mastery', todayISO: TODAY })
    expect(t2.steps[t2.steps.length - 1].stage).toBe('mastery')
    expect(t2.steps[0].stage).toBe('habit_forming') // تاریخچه دست نمی‌خورد
  })

  it('tableStats شمارنده‌ی مراحل را می‌دهد', () => {
    let t = makeTable(40, 10, undefined, { startDate: TODAY })
    t.steps[0].daily_logs = [{ date: '1', actual_value: 10, quality: 'complete' }]
    t.steps[0].done_days = 1
    t = startNextStep(t, 20, { stage: 'mastery', todayISO: TODAY })
    const s = tableStats(t, TODAY)
    expect(s.stepNo).toBe(2)
    expect(s.totalSteps).toBe(2)
    expect(s.totalDone).toBe(1)
    expect(s.stageCounts).toEqual({ habit_forming: 1, mastery: 1, consolidation: 0 })
  })

  it('nextStageOf مسیر را جلو می‌برد', () => {
    expect(nextStageOf('habit_forming')).toBe('mastery')
    expect(nextStageOf('mastery')).toBe('consolidation')
    expect(nextStageOf('consolidation')).toBe('consolidation')
  })

  it('شروع چله‌ی بعدی با تاریخ صریح در گذشته مجاز است (جاافتاده قابل ثبت می‌شود)', () => {
    const t = makeTable(7, 10, undefined, { startDate: '2026-08-01' })
    const t2 = startNextStep(t, 10, { durationDays: 40, startDate: '2026-09-08', todayISO: TODAY })
    const s2 = t2.steps[1]
    expect(s2.duration_days).toBe(40)
    expect(s2.start_date).toBe('2026-09-08')
    // مربع‌های ۱ تا ۹ (۸ تا ۱۶ سپتامبر) قابل ثبت‌اند
    expect(isSlotEditable(s2, 1, TODAY)).toBe(true)
    expect(isSlotEditable(s2, 9, TODAY)).toBe(true) // ۸ + ۸ = ۱۶ سپتامبر = امروز
    expect(isSlotEditable(s2, 10, TODAY)).toBe(false) // فردا
  })
})
