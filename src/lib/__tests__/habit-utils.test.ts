// ═══════════════════════════════════════════════════════════════════════════════
// Habit logic tests — streak computation + yearly-grid day counts.
// Anchor-based (no dependency on the real clock).
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  computeStreak, dayCounts, lastNDayKeys, doneOnDay, dateKey, numericState,
} from '../habit-utils'

const ANCHOR = '2026-09-01'

function daysAgo(n: number): string {
  const d = new Date(ANCHOR + 'T12:00:00')
  d.setDate(d.getDate() - n)
  return dateKey(d)
}

describe('computeStreak', () => {
  it('streak of consecutive days ending today', () => {
    const history = { [daysAgo(0)]: true, [daysAgo(1)]: true, [daysAgo(2)]: true }
    expect(computeStreak(history, ANCHOR)).toBe(3)
  })

  it('today not done yet does NOT break the streak (yesterday chain counts)', () => {
    const history = { [daysAgo(1)]: true, [daysAgo(2)]: true, [daysAgo(3)]: true }
    expect(computeStreak(history, ANCHOR)).toBe(3)
  })

  it('a gap breaks the streak', () => {
    const history = { [daysAgo(0)]: true, [daysAgo(2)]: true, [daysAgo(3)]: true }
    expect(computeStreak(history, ANCHOR)).toBe(1)
  })

  it('empty history → 0', () => {
    expect(computeStreak({}, ANCHOR)).toBe(0)
    expect(computeStreak(undefined, ANCHOR)).toBe(0)
  })
})

describe('yearly grid helpers', () => {
  it('lastNDayKeys returns n days ending at anchor, oldest first', () => {
    const keys = lastNDayKeys(5, ANCHOR)
    expect(keys).toHaveLength(5)
    expect(keys[0]).toBe(daysAgo(4))
    expect(keys[4]).toBe(ANCHOR)
  })

  it('dayCounts counts habits done per day', () => {
    const habits = [
      { id: 1, history: { [daysAgo(0)]: true, [daysAgo(1)]: true } },
      { id: 2, history: { [daysAgo(0)]: true } },
      { id: 3, history: {} },
    ]
    const keys = lastNDayKeys(3, ANCHOR)
    const counts = dayCounts(habits, keys)
    expect(counts).toEqual([0, 1, 2]) // daysAgo(2), daysAgo(1), daysAgo(0)
  })

  it('doneOnDay counts a single day', () => {
    const habits = [
      { id: 1, history: { [ANCHOR]: true } },
      { id: 2, history: { [ANCHOR]: true } },
    ]
    expect(doneOnDay(habits, ANCHOR)).toBe(2)
  })

  it('9×40 grid = 360 days (default configuration)', () => {
    expect(lastNDayKeys(9 * 40, ANCHOR)).toHaveLength(360)
  })
})

// ─── Numeric habits (عادت عددی) ───────────────────────────────────────────────

describe('numeric habits', () => {
  it('numericState: value/target/done/pct', () => {
    const h = { kind: 'numeric' as const, targetValue: 10, history: { [ANCHOR]: 4 } }
    const st = numericState(h, ANCHOR)
    expect(st).toEqual({ value: 4, target: 10, done: false, pct: 0.4 })
  })

  it('reaching the target counts as done', () => {
    const h = { kind: 'numeric' as const, targetValue: 10, history: { [ANCHOR]: 10 } }
    expect(numericState(h, ANCHOR).done).toBe(true)
    const over = { kind: 'numeric' as const, targetValue: 10, history: { [ANCHOR]: 12 } }
    expect(numericState(over, ANCHOR).pct).toBe(1)
  })

  it('boolean history entries still work alongside numeric ones', () => {
    const h = { kind: 'numeric' as const, targetValue: 10, history: { [ANCHOR]: 3, [daysAgo(1)]: true } }
    expect(numericState(h, ANCHOR).value).toBe(3)
  })

  it('streak counts numeric days that reached the target', () => {
    const history = {
      [daysAgo(0)]: 10, [daysAgo(1)]: 12, [daysAgo(2)]: 5, // day 2 below target
      [daysAgo(3)]: 10,
    }
    expect(computeStreak(history, ANCHOR, 10)).toBe(2) // today + yesterday
  })

  it('plain boolean streak unaffected when no targetValue given', () => {
    const history = { [daysAgo(0)]: true, [daysAgo(1)]: true }
    expect(computeStreak(history, ANCHOR)).toBe(2)
  })

  it('dayCounts counts numeric habits only when target reached', () => {
    const habits = [
      { kind: 'numeric' as const, targetValue: 10, history: { [ANCHOR]: 10, [daysAgo(1)]: 4 } },
      { kind: 'numeric' as const, targetValue: 2, history: { [ANCHOR]: 1 } },
    ]
    const counts = dayCounts(habits, lastNDayKeys(3, ANCHOR))
    expect(counts).toEqual([0, 0, 1]) // only the first habit reached its target today
  })
})
