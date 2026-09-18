// ═══════════════════════════════════════════════════════════════════════════════
// Progressive habit tests — پلکانی: هدف روزانه بالا می‌رود، روزهای آسان/حداقل.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  progressiveDayInfo, habitDayDone, buildProgressivePreview,
  type ProgressiveConfig,
} from '../habit-utils'

const START_DAY = '2026-01-01'

// پله‌های ۴۰ روزه: شروع ۵ دقیقه، هر پله +۵، نهایی ۶۰ · ۷ روز آسان، ۲ روز حداقل
const CFG: ProgressiveConfig = {
  startValue: 5, finalValue: 60, unit: 'دقیقه',
  cycleDays: 40, stepSize: 5,
  graceDays: 7, minDays: 2, minFloorValue: 1,
  startDay: START_DAY,
}

function day(offset: number): string {
  const d = new Date(START_DAY + 'T12:00:00')
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('progressiveDayInfo', () => {
  it('پله‌ی اول: روزهای عادی = مقدار شروع', () => {
    const info = progressiveDayInfo(CFG, day(0))!
    expect(info.cycleIndex).toBe(0)
    expect(info.target).toBe(5)
    expect(info.dayType).toBe('full')
  })

  it('روزهای پایانی پله = حداقل (آخرین ۲ روز)', () => {
    const info = progressiveDayInfo(CFG, day(38))!
    expect(info.dayType).toBe('min')
    expect(info.target).toBe(1)
    expect(progressiveDayInfo(CFG, day(39))!.dayType).toBe('min')
  })

  it('روزهای آسان = نصف هدف (۷ روز قبل از حداقل‌ها)', () => {
    const info = progressiveDayInfo(CFG, day(31))!
    expect(info.dayType).toBe('grace')
    expect(info.target).toBe(2.5) // نصف ۵
  })

  it('پله‌ی دوم: هدف = شروع + گام (۱۰)', () => {
    const info = progressiveDayInfo(CFG, day(40))!
    expect(info.cycleIndex).toBe(1)
    expect(info.target).toBe(10)
    expect(info.dayType).toBe('full')
  })

  it('سقف = مقدار نهایی؛ بعد از رسیدن، هدف ثابت می‌ماند', () => {
    // ۱۲ پله × ۵ = ۶۰ → از اینجا به بعد ۶۰
    const info = progressiveDayInfo(CFG, day(12 * 40))!
    expect(info.target).toBe(60)
    const far = progressiveDayInfo(CFG, day(20 * 40 + 5))!
    expect(far.target).toBe(60)
  })

  it('روز قبل از شروع برنامه → ۰ روز گذشته، هدف شروع', () => {
    const info = progressiveDayInfo(CFG, START_DAY)!
    expect(info.daysSince).toBe(0)
    expect(info.target).toBe(5)
  })
})

describe('habitDayDone', () => {
  it('عادت پیشرفته: روز عادی با مقدار کامل = انجام شده', () => {
    expect(habitDayDone({ kind: 'progressive', progressive: CFG }, day(0), 5)).toBe(true)
    expect(habitDayDone({ kind: 'progressive', progressive: CFG }, day(0), 4)).toBe(false)
  })

  it('روز آسان: نصف هدف کافی است', () => {
    expect(habitDayDone({ kind: 'progressive', progressive: CFG }, day(31), 2.5)).toBe(true)
    expect(habitDayDone({ kind: 'progressive', progressive: CFG }, day(31), 2)).toBe(false)
  })

  it('روز حداقل: همان حداقل کافی است', () => {
    expect(habitDayDone({ kind: 'progressive', progressive: CFG }, day(38), 1)).toBe(true)
    // روز حداقل حتی با نصف هدفِ کامل هم «انجام شده» حساب می‌شود (1 ≥ 1)
  })
})

describe('buildProgressivePreview', () => {
  it('پله‌ها را با هدف صعودی و روزهای آسان/حداقل نشان می‌دهد', () => {
    const rows = buildProgressivePreview(CFG)
    expect(rows.length).toBeGreaterThanOrEqual(6)
    expect(rows[0]).toMatchObject({ target: 5, grace: 2.5, min: 1 })
    expect(rows[1].target).toBe(10)
    // صعودی بودن
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].target).toBeGreaterThanOrEqual(rows[i - 1].target)
    }
  })

  it('در پله‌ی آخر متوقف می‌شود (هدف نهایی)', () => {
    const cfg: ProgressiveConfig = { ...CFG, startValue: 25, finalValue: 30, stepSize: 5 }
    const rows = buildProgressivePreview(cfg)
    expect(rows[rows.length - 1].target).toBe(30)
  })
})
