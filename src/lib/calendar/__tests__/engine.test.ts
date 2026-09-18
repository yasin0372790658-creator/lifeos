// ═══════════════════════════════════════════════════════════════════════════════
// Calendar Engine tests — conversion accuracy, boundaries, leap years (§28).
// Anchors verified against published Umm al-Qura tables and jalaali-js
// references. Round-trip property tests cover 7 years of every day.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import {
  isIsoDate, isoOf, parseIso, isValidGregorian, gregorianMonthLength, isLeapGregorian,
  addDays, isoWeekDaySat,
  gregorianToJalali, jalaliToIso, jalaliMonthLengthOf, isLeapJalali,
  gregorianToHijri, hijriToIso, hijriMonthLengthOf, getHijriStandard,
  toCalendarDate,
} from '../engine'

describe('ISO date helpers', () => {
  it('recognizes valid ISO dates', () => {
    expect(isIsoDate('2026-08-31')).toBe(true)
    expect(isIsoDate('2026-8-31')).toBe(false)
    expect(isIsoDate('31-08-2026')).toBe(false)
  })

  it('gregorianMonthLength handles February leap years', () => {
    expect(gregorianMonthLength(2024, 2)).toBe(29)
    expect(gregorianMonthLength(2023, 2)).toBe(28)
    expect(gregorianMonthLength(2000, 2)).toBe(29)  // div-400
    expect(gregorianMonthLength(1900, 2)).toBe(28)  // div-100 not div-400
  })

  it('isLeapGregorian matches known years', () => {
    expect(isLeapGregorian(2024)).toBe(true)
    expect(isLeapGregorian(2026)).toBe(false)
    expect(isLeapGregorian(2000)).toBe(true)
    expect(isLeapGregorian(1900)).toBe(false)
  })

  it('addDays crosses month and year boundaries correctly', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')   // non-leap Feb
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')   // leap Feb
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')   // year boundary
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
  })

  it('isoWeekDaySat: 2026-08-31 is a Monday (index 2 in Sat-based week)', () => {
    // 2026-08-31 → Monday. Sat=0,Sun=1,Mon=2
    expect(isoWeekDaySat('2026-08-31')).toBe(2)
    expect(isoWeekDaySat('2026-08-29')).toBe(0) // Saturday
    expect(isoWeekDaySat('2026-08-28')).toBe(6) // Friday
  })
})

describe('Jalali conversion', () => {
  it('Nowruz 1405 = 2026-03-21', () => {
    expect(jalaliToIso(1405, 1, 1)).toBe('2026-03-21')
    expect(gregorianToJalali('2026-03-21')).toEqual({ jy: 1405, jm: 1, jd: 1 })
  })

  it('Esfand 29/30 boundary: 1403 is a leap Jalali year', () => {
    expect(isLeapJalali(1403)).toBe(true)
    expect(jalaliMonthLengthOf(1403, 12)).toBe(30)
    expect(jalaliToIso(1403, 12, 30)).toBe('2025-03-20')
    // Next day = Farvardin 1, 1404
    expect(gregorianToJalali('2025-03-21')).toEqual({ jy: 1404, jm: 1, jd: 1 })
  })

  it('non-leap Jalali year has 29-day Esfand', () => {
    expect(isLeapJalali(1405)).toBe(false)
    expect(jalaliMonthLengthOf(1405, 12)).toBe(29)
  })

  it('Jalali months 1-6 have 31 days, 7-11 have 30 days', () => {
    for (let m = 1; m <= 6; m++) expect(jalaliMonthLengthOf(1405, m)).toBe(31)
    for (let m = 7; m <= 11; m++) expect(jalaliMonthLengthOf(1405, m)).toBe(30)
  })
})

describe('Hijri conversion (Umm al-Qura)', () => {
  it('runtime uses the Umm al-Qura Intl calendar', () => {
    expect(getHijriStandard()).toBe('umalqura-intl')
  })

  it('verified Umm al-Qura anchors', () => {
    // Anchors from the published Umm al-Qura civil calendar (§37: documented
    // method — CALCULATED calendar, not moon-sighting)
    expect(gregorianToHijri('2026-02-18')).toMatchObject({ hy: 1447, hm: 9, hd: 1 })  // 1 Ramadan 1447
    expect(gregorianToHijri('2026-03-20')).toMatchObject({ hy: 1447, hm: 10, hd: 1 }) // 1 Shawwal 1447 (Eid al-Fitr)
    expect(gregorianToHijri('2026-05-27')).toMatchObject({ hy: 1447, hm: 12, hd: 10 }) // Eid al-Adha
  })

  it('hijriToIso is the exact inverse of gregorianToHijri at the anchors', () => {
    expect(hijriToIso(1447, 9, 1)).toBe('2026-02-18')
    expect(hijriToIso(1447, 10, 1)).toBe('2026-03-20')
    expect(hijriToIso(1447, 12, 10)).toBe('2026-05-27')
  })

  it('Hijri month lengths are 29 or 30 only', () => {
    for (let hy = 1447; hy <= 1449; hy++) {
      for (let hm = 1; hm <= 12; hm++) {
        const len = hijriMonthLengthOf(hy, hm)
        expect(len === 29 || len === 30).toBe(true)
      }
    }
  })

  it('Hijri year transition: last day of Dhu al-Hijjah → 1 Muharram', () => {
    const len = hijriMonthLengthOf(1447, 12)
    const lastDay = hijriToIso(1447, 12, len)
    const next = addDays(lastDay, 1)
    expect(gregorianToHijri(next)).toMatchObject({ hy: 1448, hm: 1, hd: 1 })
  })
})

describe('Round-trip property: every day 2024–2030 (§4/§28)', () => {
  it('Gregorian → Jalali → Gregorian round-trips exactly', () => {
    let iso = '2024-01-01'
    const end = '2031-01-01'
    let count = 0
    while (iso < end) {
      const j = gregorianToJalali(iso)
      expect(jalaliToIso(j.jy, j.jm, j.jd)).toBe(iso)
      iso = addDays(iso, 1)
      count++
    }
    expect(count).toBeGreaterThan(2500)
  })

  it('Gregorian → Hijri → Gregorian round-trips exactly', () => {
    let iso = '2024-01-01'
    const end = '2031-01-01'
    while (iso < end) {
      const h = gregorianToHijri(iso)
      expect(hijriToIso(h.hy, h.hm, h.hd)).toBe(iso)
      iso = addDays(iso, 1)
    }
  })

  it('canonical triple model: all three calendars agree on every sampled day', () => {
    // §18/§G — Jalali and Hijri are DERIVED from the same canonical date,
    // so converting back from each derived value must return the same day.
    const samples = ['2026-03-21', '2026-08-31', '2026-12-31', '2026-02-18', '2025-03-20']
    for (const iso of samples) {
      const cd = toCalendarDate(iso)
      expect(jalaliToIso(cd.jalali.jy, cd.jalali.jm, cd.jalali.jd)).toBe(iso)
      expect(hijriToIso(cd.hijri.hy, cd.hijri.hm, cd.hijri.hd)).toBe(iso)
      expect(cd.gregorian).toEqual(parseIso(iso))
    }
  })
})
