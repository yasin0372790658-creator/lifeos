// ═══════════════════════════════════════════════════════════════════════════════
// Recurrence tests — مدل بررسی روزانه: تولید «همان روز»، جبران عقب‌ماندگی، هرس آینده.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  occurrenceDates, dailyCheck, applyTemplateChange, seedTemplate,
  WEEKDAY_NAMES_FA, BACKFILL_LIMIT_DAYS,
} from '../recurrence'
import { shiftISO } from '../task-utils'
import type { Recurrence, RecurringTemplate, Task } from '../store'

const ANCHOR = '2026-01-03' // شنبه

function rec(partial: Partial<Recurrence>): Recurrence {
  return { freq: 'weekly', interval: 1, weekDays: [0], ...partial }
}

function tpl(partial: Partial<RecurringTemplate> = {}): RecurringTemplate {
  return {
    id: 7,
    title: 'ورزش',
    priority: 'med',
    project: 'عمومی',
    energy: 1,
    recurrence: rec({}),
    createdAt: Date.parse(ANCHOR + 'T10:00:00'),
    ...partial,
  }
}

// روزِ امروز واقعی (تست‌های مدل روزانه به «امروز» وابسته‌اند)
const TODAY = new Date().toISOString().slice(0, 10)
const TODAY_WD = (new Date().getDay() + 1) % 7 // شنبه=۰

function inst(partial: Partial<Task> & { id: number; templateId?: number; occurrence?: string }): Task {
  return {
    title: 'x', done: false, priority: 'med', project: 'عمومی', due: 'بعداً', energy: 1, status: 'todo',
    ...partial,
  } as Task
}

describe('WEEKDAY_NAMES_FA', () => {
  it('شنبه=۰ … جمعه=۶', () => {
    expect(WEEKDAY_NAMES_FA[0]).toBe('شنبه')
    expect(WEEKDAY_NAMES_FA[6]).toBe('جمعه')
  })
})

describe('occurrenceDates (خالص — بدون تغییر)', () => {
  it('هفتگی: فقط روزهای انتخاب‌شده', () => {
    const dates = occurrenceDates(rec({ weekDays: [0] }), ANCHOR, '2026-01-03', '2026-01-24')
    expect(dates).toEqual(['2026-01-03', '2026-01-10', '2026-01-17', '2026-01-24'])
  })

  it('هفتگی: شنبه و سه‌شنبه (۰ و ۳)', () => {
    const dates = occurrenceDates(rec({ weekDays: [0, 3] }), ANCHOR, '2026-01-03', '2026-01-14')
    expect(dates).toEqual(['2026-01-03', '2026-01-06', '2026-01-10', '2026-01-13'])
  })

  it('هفتگی با فاصله‌ی ۲: یک هفته در میان', () => {
    const dates = occurrenceDates(rec({ interval: 2, weekDays: [0] }), ANCHOR, '2026-01-03', '2026-01-31')
    expect(dates).toEqual(['2026-01-03', '2026-01-17', '2026-01-31'])
  })

  it('روزانه: هر روز', () => {
    const dates = occurrenceDates(rec({ freq: 'daily' }), ANCHOR, '2026-01-03', '2026-01-05')
    expect(dates).toEqual(['2026-01-03', '2026-01-04', '2026-01-05'])
  })

  it('روزانه با فاصله‌ی ۳', () => {
    const dates = occurrenceDates(rec({ freq: 'daily', interval: 3 }), ANCHOR, '2026-01-03', '2026-01-12')
    expect(dates).toEqual(['2026-01-03', '2026-01-06', '2026-01-09', '2026-01-12'])
  })

  it('ماهانه: روز مشخص هر ماه', () => {
    const dates = occurrenceDates(rec({ freq: 'monthly', monthDay: 15 }), ANCHOR, '2026-01-01', '2026-03-31')
    expect(dates).toEqual(['2026-01-15', '2026-02-15', '2026-03-15'])
  })

  it('ماهانه: روز ۳۱ به روز آخر ماه بسته می‌شود', () => {
    const dates = occurrenceDates(rec({ freq: 'monthly', monthDay: 31 }), ANCHOR, '2026-01-01', '2026-03-31')
    expect(dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31'])
  })

  it('سالانه: ماه و روز مشخص', () => {
    const dates = occurrenceDates(rec({ freq: 'yearly', month: 6, monthDay: 1 }), ANCHOR, '2026-01-01', '2028-12-31')
    expect(dates).toEqual(['2026-06-01', '2027-06-01', '2028-06-01'])
  })

  it('endDate تکرار را متوقف می‌کند', () => {
    const dates = occurrenceDates(rec({ weekDays: [0], endDate: '2026-01-10' }), ANCHOR, '2026-01-03', '2026-01-31')
    expect(dates).toEqual(['2026-01-03', '2026-01-10'])
  })

  it('از fromISO که در میانه‌ی الگو باشد درست ادامه می‌دهد', () => {
    const dates = occurrenceDates(rec({ weekDays: [0] }), ANCHOR, '2026-01-13', '2026-01-20')
    expect(dates).toEqual(['2026-01-17'])
  })
})

describe('seedTemplate — مدل روزانه', () => {
  it('اگر امروز روزِ وقوع باشد فقط نمونه‌ی امروز ساخته می‌شود', () => {
    const t = tpl({ recurrence: rec({ weekDays: [TODAY_WD] }) })
    const instances = seedTemplate(t)
    expect(instances).toHaveLength(1)
    const first = instances[0]!
    expect(first.occurrence).toBe(TODAY)
    expect(first.dueDate).toBe(TODAY)
    expect(first.templateId).toBe(t.id)
    expect(first.done).toBe(false)
    expect(first.title).toBe('ورزش')
  })

  it('اگر امروز روزِ وقوع نباشد هیچ نمونه‌ای ساخته نمی‌شود — نه برای آینده', () => {
    const otherDay = (TODAY_WD + 1) % 7
    const t = tpl({ recurrence: rec({ weekDays: [otherDay] }) })
    const instances = seedTemplate(t)
    expect(instances).toHaveLength(0)
  })

  it('تاریخ پایان گذشته → هیچ نمونه‌ای ساخته نمی‌شود', () => {
    const t = tpl({ recurrence: rec({ weekDays: [TODAY_WD], endDate: '2020-01-01' }) })
    expect(seedTemplate(t)).toHaveLength(0)
  })
})

describe('dailyCheck — بررسی روزانه', () => {
  it('روزِ وقوع: نمونه‌ی امروز ساخته می‌شود؛ lastGenerated=امروز', () => {
    const t = tpl({ recurrence: rec({ weekDays: [TODAY_WD] }) })
    const r = dailyCheck([t], [])
    expect(r.toAdd).toHaveLength(1)
    expect(r.toAdd[0]!.occurrence).toBe(TODAY)
    expect(r.lastGeneratedByTemplate[t.id]).toBe(TODAY)
  })

  it('روزِ غیرِ وقوع: هیچ نمونه‌ای ساخته نمی‌شود', () => {
    const otherDay = (TODAY_WD + 2) % 7
    const t = tpl({ recurrence: rec({ weekDays: [otherDay] }) })
    const r = dailyCheck([t], [])
    expect(r.toAdd).toHaveLength(0)
    expect(r.lastGeneratedByTemplate[t.id]).toBe(TODAY)
  })

  it('دو قالب برای امروز → دو نمونه‌ی امروز مستقل', () => {
    const t1 = tpl({ id: 7, recurrence: rec({ weekDays: [TODAY_WD] }), title: 'الف' })
    const t2 = tpl({ id: 8, recurrence: rec({ freq: 'daily' }), title: 'ب' })
    const r = dailyCheck([t1, t2], [])
    expect(r.toAdd).toHaveLength(2)
    expect(r.toAdd.every(x => x.occurrence === TODAY)).toBe(true)
  })

  it('نمونه‌ی موجود تکراری نمی‌سازد و فراخوانی دوم بی‌اثر است', () => {
    const t = tpl({ recurrence: rec({ weekDays: [TODAY_WD] }) })
    const r1 = dailyCheck([t], [])
    const r2 = dailyCheck([t], [...r1.toAdd])
    expect(r2.toAdd).toHaveLength(0)
  })

  it('روز گم‌شده (اپ باز نشده) تا سقف جبران می‌شود', () => {
    const t = tpl({ recurrence: rec({ freq: 'daily' }), lastGenerated: shiftISO(TODAY, -5) })
    const r = dailyCheck([t], [])
    // آخرین بررسی ۵ روز پیش: ۴ روزِ بررسی‌نشده + امروز = ۵ نمونه (از روزِ بعد از lastGenerated)
    expect(r.toAdd).toHaveLength(5)
    expect(r.toAdd.map(x => x.occurrence)).toContain(TODAY)
    expect(r.toAdd.every(x => (x.occurrence ?? '') <= TODAY)).toBe(true)
  })

  it('عقب‌ماندگی بیشتر از سقف → فقط BACKFILL_LIMIT_DAYS روز اخیر ساخته می‌شود', () => {
    const t = tpl({ recurrence: rec({ freq: 'daily' }), lastGenerated: '2020-01-01' })
    const r = dailyCheck([t], [])
    expect(r.toAdd).toHaveLength(BACKFILL_LIMIT_DAYS + 1) // ۳۰ روز جبران + امروز
  })

  it('endDate گذشته → دیگر چیزی ساخته نمی‌شود', () => {
    const t = tpl({ recurrence: rec({ freq: 'daily', endDate: '2020-01-01' }) })
    const r = dailyCheck([t], [])
    expect(r.toAdd).toHaveLength(0)
  })

  it('نمونه‌ی بازِ آینده (میراث مدل قدیم) حذف می‌شود — انجام‌شده حفظ می‌ماند', () => {
    const t = tpl({ recurrence: rec({ weekDays: [TODAY_WD] }) })
    const futureOpen = inst({ id: 100, templateId: t.id, occurrence: '2099-01-01' })
    const futureDone = inst({ id: 101, templateId: t.id, occurrence: '2099-01-02', done: true })
    const r = dailyCheck([t], [futureOpen, futureDone])
    expect(r.toRemove).toContain(100)
    expect(r.toRemove).not.toContain(101)
  })
})

describe('applyTemplateChange — مدل روزانه', () => {
  it('نمونه‌های بازِ آینده حذف می‌شوند؛ تاریخچه حفظ می‌ماند', () => {
    const t = tpl({ recurrence: rec({ weekDays: [1, 3] }) })
    const staleFuture = inst({ id: 100, templateId: t.id, occurrence: '2099-08-08' })
    const doneFuture = inst({ id: 101, templateId: t.id, occurrence: '2099-08-10', done: true })
    const past = inst({ id: 102, templateId: t.id, occurrence: '2020-01-01' })
    const res = applyTemplateChange(t, [staleFuture, doneFuture, past])
    expect(res.toRemove).toContain(100)          // باز و آینده → حذف
    expect(res.toRemove).not.toContain(101)      // انجام‌شده → تاریخچه حفظ
    expect(res.toRemove).not.toContain(102)      // گذشته → حفظ
    expect(res.toAdd.every(x => x.occurrence === TODAY)).toBe(true) // حداکثر امروز
  })

  it('اگر امروز وقوع باشد نمونه‌ی امروز ساخته/به‌روز می‌شود', () => {
    const t = tpl({ recurrence: rec({ weekDays: [TODAY_WD] }) })
    const res = applyTemplateChange(t, [])
    expect(res.toAdd).toHaveLength(1)
    expect(res.toAdd[0]!.occurrence).toBe(TODAY)
    expect(res.lastGenerated).toBe(TODAY)
  })

  it('اگر امروز وقوع نباشد نمونه‌ای اضافه نمی‌شود ولی lastGenerated=امروز', () => {
    const otherDay = (TODAY_WD + 1) % 7
    const t = tpl({ recurrence: rec({ weekDays: [otherDay] }) })
    const res = applyTemplateChange(t, [])
    expect(res.toAdd).toHaveLength(0)
    expect(res.lastGenerated).toBe(TODAY)
  })
})
