// ═══════════════════════════════════════════════════════════════════════════════
// Tests — time-core: مرزهای 12/24h، پارس، فرمت، پریست‌ها و گزینه‌های نسبی
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from 'vitest'
import {
  displayTime, formatTime, from12Hour, fromMinutes, isPM, parseTime,
  meridiemLabel, relativeToValue, roundToStep, to12Hour, toMinutes,
} from '../time-core'

describe('parseTime', () => {
  it('parses normal 24h values', () => {
    expect(parseTime('08:30')).toEqual({ hour: 8, minute: 30 })
    expect(parseTime('23:59')).toEqual({ hour: 23, minute: 59 })
    expect(parseTime('00:00')).toEqual({ hour: 0, minute: 0 })
  })
  it('parses time portion of datetime-local values', () => {
    expect(parseTime('2026-09-12T14:30')).toEqual({ hour: 14, minute: 30 })
  })
  it('rejects invalid values', () => {
    expect(parseTime('24:00')).toBeNull()
    expect(parseTime('12:60')).toBeNull()
    expect(parseTime('abc')).toBeNull()
    expect(parseTime('')).toBeNull()
    expect(parseTime(undefined)).toBeNull()
  })
})

describe('12h/24h conversion — the AM/PM bug zones', () => {
  it('midnight: 00:xx is 12 AM', () => {
    expect(to12Hour(0)).toBe(12)
    expect(isPM(0)).toBe(false)
    expect(displayTime({ hour: 0, minute: 0 }, { format: '12h' })).toBe('12:00 AM')
  })
  it('12:30 AM stays 00:30', () => {
    expect(from12Hour(12, false)).toBe(0)
    expect(displayTime({ hour: 0, minute: 30 }, { format: '12h' })).toBe('12:30 AM')
  })
  it('noon: 12:00 is 12 PM', () => {
    expect(to12Hour(12)).toBe(12)
    expect(isPM(12)).toBe(true)
    expect(displayTime({ hour: 12, minute: 0 }, { format: '12h' })).toBe('12:00 PM')
  })
  it('12:30 PM stays 12:30', () => {
    expect(from12Hour(12, true)).toBe(12)
    expect(displayTime({ hour: 12, minute: 30 }, { format: '12h' })).toBe('12:30 PM')
  })
  it('11:59 AM / 11:59 PM boundaries', () => {
    expect(displayTime({ hour: 11, minute: 59 }, { format: '12h' })).toBe('11:59 AM')
    expect(displayTime({ hour: 23, minute: 59 }, { format: '12h' })).toBe('11:59 PM')
  })
  it('evening: 20:30 → 08:30 PM', () => {
    expect(to12Hour(20)).toBe(8)
    expect(isPM(20)).toBe(true)
    expect(displayTime({ hour: 20, minute: 30 }, { format: '12h' })).toBe('08:30 PM')
  })
  it('round-trips every hour of the day', () => {
    for (let h = 0; h < 24; h++) {
      const h12 = to12Hour(h)
      expect(from12Hour(h12, isPM(h))).toBe(h)
    }
  })
})

describe('formatting', () => {
  it('24h format is zero-padded', () => {
    expect(displayTime({ hour: 8, minute: 30 }, { format: '24h' })).toBe('08:30')
    expect(displayTime({ hour: 20, minute: 30 }, { format: '24h' })).toBe('20:30')
  })
  it('formatTime always emits normalized HH:MM', () => {
    expect(formatTime({ hour: 20, minute: 30 })).toBe('20:30')
    expect(formatTime({ hour: 0, minute: 5 })).toBe('00:05')
  })
  it('persian digits for display only', () => {
    expect(displayTime({ hour: 20, minute: 30 }, { format: '12h', persian: true })).toBe('۰۸:۳۰ PM')
    expect(displayTime({ hour: 14, minute: 0 }, { format: '24h', persian: true })).toBe('۱۴:۰۰')
  })
  it('meridiemLabel speaks Persian properly', () => {
    expect(meridiemLabel(20, true)).toBe('ب.ظ')
    expect(meridiemLabel(8, true)).toBe('ق.ظ')
    expect(meridiemLabel(20, false)).toBe('PM')
    expect(meridiemLabel(8, false)).toBe('AM')
  })
})

describe('minute arithmetic', () => {
  it('toMinutes/fromMinutes round-trip across midnight', () => {
    expect(toMinutes({ hour: 23, minute: 50 })).toBe(1430)
    expect(fromMinutes(1430 + 20)).toEqual({ hour: 0, minute: 10 }) // wrap
    expect(fromMinutes(-30)).toEqual({ hour: 23, minute: 30 })
  })
  it('roundToStep snaps to 5 minutes', () => {
    expect(roundToStep({ hour: 10, minute: 23 }, 5)).toEqual({ hour: 10, minute: 25 })
  })
  it('relative options compute from now, not hardcoded', () => {
    const base = { hour: 10, minute: 20 }
    const r = relativeToValue({ id: 'x', minutes: 15, labelFa: '', labelEn: '' }, base)
    expect(r).toEqual({ hour: 10, minute: 35 })
    const r2 = relativeToValue({ id: 'y', minutes: 60, labelFa: '', labelEn: '' }, base)
    expect(r2).toEqual({ hour: 11, minute: 20 })
  })
})
