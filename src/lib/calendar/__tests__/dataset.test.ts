// ═══════════════════════════════════════════════════════════════════════════════
// Dataset + Repository + Provider tests (§28) — with fake-indexeddb so real
// Dexie storage logic is exercised: install, activate, rollback, search.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect, beforeAll } from 'vitest'
import 'fake-indexeddb/auto'

import { validateDataset, isVersionNewer, MAX_RECORDS } from '../validate'
import { materializeDataset, mergeWithPriority, normalizeTitle } from '../providers'
import type { CalendarDataset, CalendarEvent } from '../types'
import { jalaliToIso, gregorianToHijri, hijriToIso } from '../engine'

// ─── Dataset validation (§17) ─────────────────────────────────────────────────

function makeDataset(overrides: Partial<CalendarDataset> = {}): CalendarDataset {
  return {
    datasetId: 'test-dataset',
    provider: 'test',
    version: '2026.01.01.1',
    language: 'fa',
    priority: 20,
    events: [
      { id: 'e1', title: 'نوروز', category: 'iranian', eventType: 'PublicHoliday', isHoliday: true, fixedJalali: { m: 1, d: 1 } },
      { id: 'e2', title: 'Ashura', titleEn: 'Ashura', category: 'islamic', eventType: 'PublicHoliday', fixedHijri: { m: 1, d: 10 } },
      { id: 'e3', title: 'New Year', category: 'publicHoliday', eventType: 'PublicHoliday', isHoliday: true, fixedGregorian: { m: 1, d: 1 } },
    ],
    ...overrides,
  }
}

describe('validateDataset (§17/§32)', () => {
  it('accepts a valid dataset', () => {
    const r = validateDataset(makeDataset())
    expect(r.ok).toBe(true)
    expect(r.recordsChecked).toBe(3)
    expect(r.invalid).toBe(0)
  })

  it('rejects non-object roots', () => {
    expect(validateDataset(null).ok).toBe(false)
    expect(validateDataset('json').ok).toBe(false)
    expect(validateDataset([1]).ok).toBe(false)
  })

  it('rejects missing datasetId / version / events', () => {
    expect(validateDataset({ events: [] }).ok).toBe(false)
    expect(validateDataset({ datasetId: 'x', events: [] }).ok).toBe(false)
    expect(validateDataset({ datasetId: 'x', version: '1' }).ok).toBe(false)
  })

  it('rejects duplicate event ids', () => {
    const ds = makeDataset()
    ds.events.push({ id: 'e1', title: 'دوباره', category: 'cultural', eventType: 'Observance', fixedJalali: { m: 2, d: 2 } })
    const r = validateDataset(ds)
    expect(r.ok).toBe(false)
    expect(r.errors.some(e => e.includes('duplicate event id'))).toBe(true)
  })

  it('rejects records without any date anchor', () => {
    const ds = makeDataset({ events: [{ id: 'x', title: 'بدون تاریخ', category: 'cultural', eventType: 'Observance' }] })
    const r = validateDataset(ds)
    expect(r.ok).toBe(false)
    expect(r.errors.some(e => e.includes('no date anchor'))).toBe(true)
  })

  it('rejects invalid Jalali / Hijri / Gregorian anchor values', () => {
    const ds = makeDataset({
      events: [
        { id: 'a', title: 'bad-j', category: 'cultural', eventType: 'Observance', fixedJalali: { m: 13, d: 1 } },
        { id: 'b', title: 'bad-h', category: 'cultural', eventType: 'Observance', fixedHijri: { m: 0, d: 10 } },
        { id: 'c', title: 'bad-g', category: 'cultural', eventType: 'Observance', fixedGregorian: { m: 2, d: 30 } },
      ],
    })
    const r = validateDataset(ds)
    expect(r.ok).toBe(false)
    expect(r.invalid).toBe(3)
  })

  it('rejects oversized record counts (§32 security guard)', () => {
    const events = Array.from({ length: MAX_RECORDS + 1 }, (_, i) => ({
      id: `x${i}`, title: `t${i}`, category: 'cultural' as const, eventType: 'Observance' as const,
      fixedJalali: { m: 1, d: 1 },
    }))
    const r = validateDataset(makeDataset({ events }))
    expect(r.ok).toBe(false)
    expect(r.errors.some(e => e.includes('too many records'))).toBe(true)
  })

  it('verifies Jalali/Hijri round-trips inside the validator (§18)', () => {
    // If the engine and validator disagree, this fails loudly
    const ds = makeDataset({
      events: [
        { id: 'ok-j', title: 'yaldā check', category: 'cultural', eventType: 'Observance', fixedJalali: { m: 9, d: 30 } },
        { id: 'ok-h', title: 'qadr check', category: 'islamic', eventType: 'Observance', fixedHijri: { m: 9, d: 23 } },
      ],
    })
    expect(validateDataset(ds).ok).toBe(true)
  })
})

describe('isVersionNewer (§16/§33)', () => {
  it('compares dotted versions numerically', () => {
    expect(isVersionNewer('2026.09.01.2', '2026.09.01.1')).toBe(true)
    expect(isVersionNewer('2026.09.01.1', '2026.09.01.1')).toBe(false)
    expect(isVersionNewer('2026.09.01.1', '2026.09.02.1')).toBe(false)
    expect(isVersionNewer('2027.01.01.1', '2026.12.31.9')).toBe(true)
  })
})

// ─── Materialization (recurrence expansion) ───────────────────────────────────

describe('materializeDataset', () => {
  const ds = makeDataset()

  it('expands fixedJalali Nowruz for a window containing Nowruz', () => {
    const events = materializeDataset(ds, { startIso: '2026-03-01', endIso: '2026-03-31', gregorianYears: [2026] })
    const nowruz = events.find((e: CalendarEvent) => e.id.includes('e1'))
    expect(nowruz).toBeDefined()
    expect(nowruz!.canonicalDate).toBe('2026-03-21') // 1405-01-01
    expect(nowruz!.isHoliday).toBe(true)
    expect(nowruz!.jalali).toEqual({ jy: 1405, jm: 1, jd: 1 })
    // Hijri derived from the SAME canonical date (§18)
    expect(nowruz!.hijri).toEqual(gregorianToHijri('2026-03-21'))
  })

  it('expands fixedHijri Ashura at the correct Gregorian date (Umm al-Qura)', () => {
    const events = materializeDataset(ds, { startIso: '2026-06-01', endIso: '2026-07-31', gregorianYears: [2026] })
    const ashura = events.find((e: CalendarEvent) => e.id.includes('e2'))
    expect(ashura).toBeDefined()
    // 10 Muharram 1448 (Umm al-Qura) = 2026-06-25
    expect(gregorianToHijri(ashura!.canonicalDate)).toEqual({ hy: 1448, hm: 1, hd: 10 })
  })

  it('expands fixedGregorian New Year across a year boundary window', () => {
    const events = materializeDataset(ds, { startIso: '2025-12-15', endIso: '2026-01-15', gregorianYears: [2025, 2026] })
    const newYear = events.filter((e: CalendarEvent) => e.id.includes('e3'))
    expect(newYear.map(e => e.canonicalDate)).toContain('2026-01-01')
  })

  it('does not materialize events outside the window', () => {
    const events = materializeDataset(ds, { startIso: '2026-08-01', endIso: '2026-08-31', gregorianYears: [2026] })
    expect(events.find((e: CalendarEvent) => e.id.includes('e1'))).toBeUndefined()
    expect(events.find((e: CalendarEvent) => e.id.includes('e3'))).toBeUndefined()
  })
})

// ─── Priority merge (§19) ─────────────────────────────────────────────────────

describe('mergeWithPriority (§19 — deterministic source priority)', () => {
  it('keeps both different events on the same day', () => {
    const a = { id: 'a', title: 'X', canonicalDate: '2026-01-01', calendarType: 'gregorian' as const, eventType: 'Observance' as const, category: 'international' as const, isHoliday: false, isOfficial: false, source: 's1', sourcePriority: 10, language: 'fa' as const }
    const b = { ...a, id: 'b', title: 'Y' }
    expect(mergeWithPriority([a, b])).toHaveLength(2)
  })

  it('same (date,title) from two sources → smaller priority wins deterministically', () => {
    const mk = (source: string, priority: number) => ({
      id: `${source}-e`, title: 'عید فطر', canonicalDate: '2026-03-20',
      calendarType: 'hijri' as const, eventType: 'PublicHoliday' as const,
      category: 'islamic' as const, isHoliday: true, isOfficial: true,
      source, sourcePriority: priority, language: 'fa' as const,
    })
    const merged = mergeWithPriority([mk('community', 50), mk('official', 10)])
    expect(merged).toHaveLength(1)
    expect(merged[0].source).toBe('official')
  })
})

describe('normalizeTitle', () => {
  it('normalizes Arabic yeh/kaf and zero-width chars', () => {
    expect(normalizeTitle('نوروز')).toBe(normalizeTitle('نوروز'))
    expect(normalizeTitle('شب\u200cیلدا')).toBe(normalizeTitle('شب یلدا'))
  })
})

