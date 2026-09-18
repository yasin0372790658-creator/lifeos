// ═══════════════════════════════════════════════════════════════════════════════
// Tests — habits-v2 quality (spec §4, §5, §10)
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  qualityFromValue, quickTapValue, habitDailyTarget, dayScore,
  qualityColor, DEFAULT_QUALITY_COLORS, legacyValueToLog,
  logOf, withLog, withoutLog,
} from '../quality'
import type { HabitV2 } from '../model'

const baseHabit = (over: Partial<HabitV2> = {}): HabitV2 => ({
  id: 'h1', title: 'آب', icon: '💧', color: '#4B3F72',
  type: 'counter', advanced_mode: false, daily_logs: [], created_at: 0,
  ...over,
})

describe('qualityFromValue — آستانه‌های §4.1', () => {
  it('>= 100% → complete', () => {
    expect(qualityFromValue(10, 10)).toBe('complete')
    expect(qualityFromValue(12, 10)).toBe('complete')
  })
  it('50% ≤ v < 100% → incomplete', () => {
    expect(qualityFromValue(5, 10)).toBe('incomplete')
    expect(qualityFromValue(9, 10)).toBe('incomplete')
  })
  it('< 50% → emergency', () => {
    expect(qualityFromValue(4, 10)).toBe('emergency')
    expect(qualityFromValue(0.5, 10)).toBe('emergency')
  })
  it('timer target = minutes', () => {
    // ۱۰ دقیقه از هدف ۱۰ دقیقه‌ای = کامل
    expect(qualityFromValue(10, habitDailyTarget(baseHabit({ type: 'timer', target_minutes: 10 })))).toBe('complete')
    // ۵ دقیقه از ۱۰ = ناقص
    expect(qualityFromValue(5, habitDailyTarget(baseHabit({ type: 'timer', target_minutes: 10 })))).toBe('incomplete')
    // ۲ دقیقه از ۱۰ = اضطراری
    expect(qualityFromValue(2, habitDailyTarget(baseHabit({ type: 'timer', target_minutes: 10 })))).toBe('emergency')
  })
})

describe('quickTapValue — مقادیر نماینده‌ی §4.2', () => {
  it('complete = 100% target, incomplete = 50%, emergency = 25%', () => {
    expect(quickTapValue('complete', 10)).toBe(10)
    expect(quickTapValue('incomplete', 10)).toBe(5)
    expect(quickTapValue('emergency', 10)).toBe(2.5)
  })
  it('round-trips through the thresholds', () => {
    for (const q of ['complete', 'incomplete', 'emergency'] as const) {
      const v = quickTapValue(q, 40)
      expect(qualityFromValue(v, 40)).toBe(q === 'complete' ? 'complete' : q)
    }
  })
})

describe('dayScore — فرمول تجمیعی §5', () => {
  it('(1×complete + 0.5×incomplete + 0.25×emergency) / counted', () => {
    const habits = [
      baseHabit({ id: 'a', daily_logs: [{ date: '2026-09-01', actual_value: 10, quality: 'complete' }] }),
      baseHabit({ id: 'b', daily_logs: [{ date: '2026-09-01', actual_value: 5, quality: 'incomplete' }] }),
      baseHabit({ id: 'c', daily_logs: [{ date: '2026-09-01', actual_value: 2, quality: 'emergency' }] }),
      baseHabit({ id: 'd' }), // خالی — در مخرج نیست
    ]
    // (1 + 0.5 + 0.25) / 3 ≈ 0.583
    expect(dayScore(habits, '2026-09-01')).toBeCloseTo(0.5833, 3)
  })
  it('empty day → 0', () => {
    expect(dayScore([baseHabit()], '2026-09-02')).toBe(0)
  })
  it('all complete → 1', () => {
    const habits = [
      baseHabit({ daily_logs: [{ date: 'x', actual_value: 1, quality: 'complete' }] }),
      baseHabit({ daily_logs: [{ date: 'x', actual_value: 1, quality: 'complete' }] }),
    ]
    expect(dayScore(habits, 'x')).toBe(1)
  })
})

describe('qualityColor — اولویت: global اول، override اختیاری (§10)', () => {
  it('global color without override', () => {
    expect(qualityColor('complete', DEFAULT_QUALITY_COLORS, baseHabit())).toBe('#2E7D5B')
  })
  it('per-habit override wins when set', () => {
    const h = baseHabit({ color_overrides: { complete: '#123456' } })
    expect(qualityColor('complete', DEFAULT_QUALITY_COLORS, h)).toBe('#123456')
  })
})

describe('legacyValueToLog — تبدیل تاریخچه‌ی قدیمی', () => {
  it('boolean true → complete', () => {
    expect(legacyValueToLog({ id: 1, title: 'x' } as never, 'd', true))
      .toEqual({ date: 'd', actual_value: 1, quality: 'complete' })
  })
  it('boolean false → null (روز خالی)', () => {
    expect(legacyValueToLog({ id: 1, title: 'x' } as never, 'd', false)).toBeNull()
  })
  it('numeric: value ≥ target → complete; half → incomplete; tiny → emergency', () => {
    const h = { id: 1, title: 'x', kind: 'numeric', targetValue: 8 } as never
    expect(legacyValueToLog(h, 'd', 8)?.quality).toBe('complete')
    expect(legacyValueToLog(h, 'd', 4)?.quality).toBe('incomplete')
    expect(legacyValueToLog(h, 'd', 1)?.quality).toBe('emergency')
  })
  it('timed: بر اساس دقیقه‌ی هدف', () => {
    const h = { id: 1, title: 'x', kind: 'timed', targetMinutes: 20 } as never
    expect(legacyValueToLog(h, 'd', 20)?.quality).toBe('complete')
    expect(legacyValueToLog(h, 'd', 10)?.quality).toBe('incomplete')
  })
  it('quit: ≤ cap = complete، بیشتر = emergency', () => {
    const h = { id: 1, title: 'x', kind: 'quit', targetValue: 2 } as never
    expect(legacyValueToLog(h, 'd', 0)?.quality).toBe('complete')
    expect(legacyValueToLog(h, 'd', 2)?.quality).toBe('complete')
    expect(legacyValueToLog(h, 'd', 5)?.quality).toBe('emergency')
  })
})

describe('log list helpers', () => {
  it('logOf finds by date', () => {
    const logs = [{ date: 'a', actual_value: 1, quality: 'complete' as const }]
    expect(logOf(logs, 'a')).toBeDefined()
    expect(logOf(logs, 'b')).toBeUndefined()
  })
  it('withLog replaces same day and keeps sorted', () => {
    const logs = [
      { date: '2026-09-01', actual_value: 1, quality: 'complete' as const },
      { date: '2026-09-02', actual_value: 1, quality: 'complete' as const },
    ]
    const next = withLog(logs, { date: '2026-09-01', actual_value: 0.5, quality: 'incomplete' })
    expect(next).toHaveLength(2)
    expect(next[0].quality).toBe('incomplete')
    expect(next.map(l => l.date)).toEqual(['2026-09-01', '2026-09-02'])
  })
  it('withoutLog removes the day', () => {
    const logs = [{ date: 'a', actual_value: 1, quality: 'complete' as const }]
    expect(withoutLog(logs, 'a')).toHaveLength(0)
  })
})
