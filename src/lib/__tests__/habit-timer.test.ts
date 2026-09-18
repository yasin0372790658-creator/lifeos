// ═══════════════════════════════════════════════════════════════════════════════
// Habit timer (global) tests — pure time math pieces that are testable without
// real timers: pause accounting and elapsed accumulation.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import type { HabitTimerState } from '../habit-timer'

/** همان منطق habitTimerElapsedMs — مستخرج برای تست (گارد != null مثل کد اصلی) */
function elapsedOf(s: HabitTimerState, now: number): number {
  const segment = s.segmentStartedAt != null ? now - s.segmentStartedAt : 0
  return s.accumulatedMs + segment
}

describe('habit timer — pause/resume time accounting', () => {
  it('running: elapsed = accumulated + (now - segmentStart)', () => {
    const s: HabitTimerState = {
      habitId: 1, habitTitle: 'مطالعه',
      endAt: 1_000 + 15 * 60_000, pausedRemainingMs: null,
      startedAt: 1_000, accumulatedMs: 0, segmentStartedAt: 1_000,
    }
    // 4 دقیقه گذشته
    expect(elapsedOf(s, 1_000 + 4 * 60_000)).toBe(4 * 60_000)
  })

  it('paused: elapsed freezes (segment null, accumulated holds the past)', () => {
    const s: HabitTimerState = {
      habitId: 1, habitTitle: 'مطالعه',
      endAt: null, pausedRemainingMs: 11 * 60_000,
      startedAt: 1_000, accumulatedMs: 4 * 60_000, segmentStartedAt: null,
    }
    // بعد از مکث هر چقدر هم بگذرد، elapsed همان ۴ دقیقه می‌ماند
    expect(elapsedOf(s, 1_000 + 4 * 60_000)).toBe(4 * 60_000)
    expect(elapsedOf(s, 1_000 + 40 * 60_000)).toBe(4 * 60_000)
  })

  it('resume: accounting continues from accumulated', () => {
    const resumed: HabitTimerState = {
      habitId: 1, habitTitle: 'مطالعه',
      endAt: 100_000 + 11 * 60_000, pausedRemainingMs: null,
      startedAt: 1_000, accumulatedMs: 4 * 60_000, segmentStartedAt: 100_000,
    }
    // ۳ دقیقه بعد از ادامه → مجموع ۷ دقیقه
    expect(elapsedOf(resumed, 100_000 + 3 * 60_000)).toBe(7 * 60_000)
  })

  it('multiple pause cycles accumulate correctly', () => {
    let s: HabitTimerState = {
      habitId: 1, habitTitle: 'x',
      endAt: null, pausedRemainingMs: null,
      startedAt: 0, accumulatedMs: 0, segmentStartedAt: 0,
    }
    // segment 1: 2 دقیقه → pause
    s = { ...s, accumulatedMs: elapsedOf(s, 2 * 60_000), segmentStartedAt: null, pausedRemainingMs: 60_000 }
    // segment 2: resume در t=10min → 3 دقیقه اجرا → pause
    s = { ...s, segmentStartedAt: 10 * 60_000, pausedRemainingMs: null, endAt: 10 * 60_000 + 60_000 }
    s = { ...s, accumulatedMs: elapsedOf(s, 13 * 60_000), segmentStartedAt: null, pausedRemainingMs: 60_000 }
    // segment 3: resume در t=20min → 1 دقیقه اجرا (هنوز در حال اجرا)
    s = { ...s, segmentStartedAt: 20 * 60_000, pausedRemainingMs: null, endAt: 20 * 60_000 + 60_000 }
    // elapsed = 2 + 3 + 1 = 6 دقیقه (segment فعلی هم حساب می‌شود)
    expect(elapsedOf(s, 21 * 60_000)).toBe(6 * 60_000)
  })
})
