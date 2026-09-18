// ═══════════════════════════════════════════════════════════════════════════════
// Calendar Calculation Engine — Layer 1 (master spec §35)
// PURE calendar math. No network, no storage, no UI.
//
// CANONICAL DATE (§3): every date is a Gregorian civil date string "YYYY-MM-DD"
// (date-only — never a Date object with time/timezone, §27). Jalali and Hijri
// are always DERIVED from the canonical date, never independent sources.
//
// ── CALCULATION METHODS & HONEST LIMITS (§4/§37) ──────────────────────────────
//
//  Jalali (Solar Hijri):
//    • Method: jalaali-js (Behrooz Khojasteh / Borkowski 33-year algorithm)
//    • Accurate range: ~1178–1633 AP (≈1799–2254 CE)
//    • License: MIT (see THIRD_PARTY_NOTICES.md)
//
//  Hijri (Lunar):
//    • Method: Umm al-Qura calendar via Intl "islamic-umalqura" (ICU tables)
//    • Official Saudi civil calendar — CALCULATED, not moon-sighting.
//      Real-world religious dates may shift ±1 day versus local sighting.
//      The app NEVER claims sighting accuracy (§10/§37).
//    • ICU/ICU4X valid range: ~1300–1500 AH (≈1882–2174 CE)
//    • Fallback: if Intl umalqura is unavailable (ancient WebView), the
//      arithmetic (tabular) Islamic calendar is used and flagged via
//      getHijriStandard() — the UI can surface this honestly.
//
//  Gregorian: proleptic Gregorian (JS Date math on civil components).
//
//  Supported conversion range overall: 1882–2174 CE (limited by Umm al-Qura).
//  Outside that range conversions still work (arithmetic fallback) but are
//  documented as approximate.
// ═══════════════════════════════════════════════════════════════════════════════

import { toJalaali, toGregorian as jalaaliToGregorian, jalaaliMonthLength, isLeapJalaaliYear } from 'jalaali-js'

// ─── ISO date helpers (date-only semantics — §27) ─────────────────────────────

export type IsoDate = string // "YYYY-MM-DD"

export function isIsoDate(v: unknown): v is IsoDate {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
}

export function isoOf(gy: number, gm: number, gd: number): IsoDate {
  return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`
}

export function parseIso(iso: IsoDate): { gy: number; gm: number; gd: number } {
  return {
    gy: Number(iso.slice(0, 4)),
    gm: Number(iso.slice(5, 7)),
    gd: Number(iso.slice(8, 10)),
  }
}

export function isValidGregorian(gy: number, gm: number, gd: number): boolean {
  if (!Number.isInteger(gy) || gy < 1 || gy > 9999) return false
  if (!Number.isInteger(gm) || gm < 1 || gm > 12) return false
  if (!Number.isInteger(gd) || gd < 1 || gd > gregorianMonthLength(gy, gm)) return false
  return true
}

export function gregorianMonthLength(gy: number, gm: number): number {
  if (gm === 2) {
    const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0
    return leap ? 29 : 28
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][gm - 1]
}

export function isLeapGregorian(gy: number): boolean {
  return (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0
}

/** ISO date + N days (pure civil arithmetic, no timezone) */
export function addDays(iso: IsoDate, days: number): IsoDate {
  const { gy, gm, gd } = parseIso(iso)
  const d = new Date(Date.UTC(gy, gm - 1, gd, 12))
  d.setUTCDate(d.getUTCDate() + days)
  return isoOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/** Weekday: 0=Saturday … 6=Friday (Persian week, matches shamsi.ts) */
export function isoWeekDaySat(iso: IsoDate): number {
  const { gy, gm, gd } = parseIso(iso)
  // 2000-01-01 was a Saturday — day-diff from that anchor mod 7
  const a = new Date(Date.UTC(gy, gm - 1, gd, 12))
  const b = Date.UTC(2000, 0, 1, 12)
  const diff = Math.round((a.getTime() - b) / 86_400_000)
  return ((diff % 7) + 7) % 7
}

// ─── Jalali conversion (via jalaali-js) ───────────────────────────────────────

export function gregorianToJalali(iso: IsoDate): { jy: number; jm: number; jd: number } {
  const { gy, gm, gd } = parseIso(iso)
  return toJalaali(gy, gm, gd)
}

export function jalaliToIso(jy: number, jm: number, jd: number): IsoDate {
  const { gy, gm, gd } = jalaaliToGregorian(jy, jm, jd)
  return isoOf(gy, gm, gd)
}

export function jalaliMonthLengthOf(jy: number, jm: number): number {
  return jalaaliMonthLength(jy, jm)
}

export function isLeapJalali(jy: number): boolean {
  return isLeapJalaaliYear(jy)
}

// ─── Hijri conversion (Umm al-Qura via Intl, documented §4) ───────────────────

export type HijriStandard = 'umalqura-intl' | 'tabular-fallback'

let _hijriStandard: HijriStandard | null = null

/** Which Hijri method is actually in use on this runtime (§37 honesty). */
export function getHijriStandard(): HijriStandard {
  if (_hijriStandard) return _hijriStandard
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC',
    })
    // Probe: 2024-01-01 (noon UTC) must be a valid Hijri date
    const parts = f.formatToParts(new Date(Date.UTC(2024, 0, 1, 12)))
    const year = Number(parts.find(p => p.type === 'year')?.value)
    _hijriStandard = year > 1400 && year < 1500 ? 'umalqura-intl' : 'tabular-fallback'
  } catch {
    _hijriStandard = 'tabular-fallback'
  }
  return _hijriStandard
}

export const HIJRI_MONTH_NAMES = [
  'محرم', 'صفر', 'ربیع‌الاول', 'ربیع‌الثانی', 'جمادی‌الاول', 'جمادی‌الثانی',
  'رجب', 'شعبان', 'رمضان', 'شوال', 'ذی‌القعده', 'ذی‌الحجه',
]

// Fallback: arithmetic (tabular) Islamic calendar — the classic Kuwaiti
// algorithm. Deterministic everywhere, ±1–2 days vs. real sighting.
function jdFromGregorian(gy: number, gm: number, gd: number): number {
  let y = gy, m = gm
  if (m < 3) { y -= 1; m += 12 }
  const a = Math.floor(y / 100)
  const b = 2 - a + Math.floor(a / 4)
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + gd + b - 1524
}

function gregorianFromJd(jdn: number): { gy: number; gm: number; gd: number } {
  let l = jdn + 68569
  const n = Math.floor((4 * l) / 146097)
  l = l - Math.floor((146097 * n + 3) / 4)
  const i = Math.floor((4000 * (l + 1)) / 1461001)
  l = l - Math.floor((1461 * i) / 4) + 31
  const j = Math.floor((80 * l) / 2447)
  const gd = l - Math.floor((2447 * j) / 80)
  l = Math.floor(j / 11)
  const gm = j + 2 - 12 * l
  const gy = 100 * (n - 49) + i + l
  return { gy, gm, gd }
}

function tabularHijriFromJd(jdIn: number): { hy: number; hm: number; hd: number } {
  let l = Math.floor(jdIn) - 1948440 + 10632
  const n = Math.floor((l - 1) / 10631)
  l = l - 10631 * n + 354
  const j = Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719)
    + Math.floor(l / 5670) * Math.floor((43 * l) / 15238)
  l = l - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50)
    - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29
  const hm = Math.floor((24 * l) / 709)
  const hd = l - Math.floor((709 * hm) / 24)
  const hy = 30 * n + j - 30
  return { hy, hm, hd }
}

function tabularJdFromHijri(hy: number, hm: number, hd: number): number {
  return Math.floor((11 * hy + 3) / 30) + 354 * hy + 30 * hm
    - Math.floor((hm - 1) / 2) + hd + 1948440 - 385
}

// Cached Intl formatter — construction is expensive, do it once (§26)
let _umalquraFmt: Intl.DateTimeFormat | null | undefined

function umalquraParts(gy: number, gm: number, gd: number): { hy: number; hm: number; hd: number } | null {
  if (_umalquraFmt === undefined) {
    try {
      _umalquraFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
        day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC',
      })
    } catch { _umalquraFmt = null }
  }
  if (!_umalquraFmt) return null
  try {
    // Noon UTC — immune to date-line/DST shifts (§27)
    const parts = _umalquraFmt.formatToParts(new Date(Date.UTC(gy, gm - 1, gd, 12)))
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value)
    const hy = get('year'), hm = get('month'), hd = get('day')
    if (!hy || !hm || !hd) return null
    return { hy, hm, hd }
  } catch { return null }
}

// ─── Cached conversions (§26 — UI renders repeatedly, cache aggressively) ─────

const G2H_CACHE = new Map<IsoDate, { hy: number; hm: number; hd: number }>()
const J2G_CACHE = new Map<string, IsoDate>()
const H2G_CACHE = new Map<string, IsoDate>()
const CACHE_CAP = 50_000

function cacheSet<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= CACHE_CAP) map.clear() // cheap reset instead of LRU bookkeeping
  map.set(key, value)
}

/** Gregorian ISO → Hijri (canonical direction — always through Gregorian) */
export function gregorianToHijri(iso: IsoDate): { hy: number; hm: number; hd: number } {
  const cached = G2H_CACHE.get(iso)
  if (cached) return cached
  const { gy, gm, gd } = parseIso(iso)
  let result = umalquraParts(gy, gm, gd)
  if (!result) {
    result = tabularHijriFromJd(jdFromGregorian(gy, gm, gd))
  }
  cacheSet(G2H_CACHE, iso, result)
  return result
}

/** Jalali ISO-parts → Gregorian ISO (cached) */
export function jalaliToIsoCached(jy: number, jm: number, jd: number): IsoDate {
  const key = `${jy}-${jm}-${jd}`
  const cached = J2G_CACHE.get(key)
  if (cached) return cached
  const iso = jalaliToIso(jy, jm, jd)
  cacheSet(J2G_CACHE, key, iso)
  return iso
}

/**
 * Hijri → Gregorian ISO (Umm al-Qura).
 * Reverse conversion searches ±5 days around the tabular estimate using the
 * FORWARD converter — guaranteed consistent with gregorianToHijri (§4: no
 * independent dual calculations that might disagree).
 */
export function hijriToIso(hy: number, hm: number, hd: number): IsoDate {
  const key = `${hy}-${hm}-${hd}`
  const cached = H2G_CACHE.get(key)
  if (cached) return cached

  const estimate = gregorianFromJd(tabularJdFromHijri(hy, hm, hd))
  let estIso = isoOf(estimate.gy, estimate.gm, estimate.gd)

  const matches = (iso: IsoDate) => {
    const h = gregorianToHijri(iso)
    return h.hy === hy && h.hm === hm && h.hd === hd
  }

  // Linear probe around the estimate (Umm al-Qura can deviate ≤ 2 days
  // from tabular; 5 is a safe bound)
  let found: IsoDate | null = null
  for (let off = 0; off <= 5 && !found; off++) {
    for (const dir of off === 0 ? [0] : [-1, 1]) {
      const candidate = addDays(estIso, off * dir)
      if (matches(candidate)) { found = candidate; break }
    }
  }

  // Range guard: outside Umm al-Qura validity the search fails — fall back
  // to the tabular estimate (documented approximation)
  if (!found) found = estIso
  cacheSet(H2G_CACHE, key, found)
  return found
}

/** Hijri month length (Umm al-Qura — 29 or 30) */
export function hijriMonthLengthOf(hy: number, hm: number): number {
  const first = hijriToIso(hy, hm, 1)
  const nextFirst = hm === 12 ? hijriToIso(hy + 1, 1, 1) : hijriToIso(hy, hm + 1, 1)
  const { gy: gy1, gm: gm1, gd: gd1 } = parseIso(first)
  const { gy: gy2, gm: gm2, gd: gd2 } = parseIso(nextFirst)
  const a = Date.UTC(gy1, gm1 - 1, gd1, 12)
  const b = Date.UTC(gy2, gm2 - 1, gd2, 12)
  return Math.round((b - a) / 86_400_000)
}

// ─── Triple calendar date (canonical model §3) ────────────────────────────────

export interface CalendarDate {
  iso: IsoDate          // canonical Gregorian (single source of truth)
  gregorian: { gy: number; gm: number; gd: number }
  jalali: { jy: number; jm: number; jd: number }
  hijri: { hy: number; hm: number; hd: number }
  weekDaySat: number    // 0=Saturday … 6=Friday
}

export function toCalendarDate(iso: IsoDate): CalendarDate {
  const g = parseIso(iso)
  const j = gregorianToJalali(iso)
  const h = gregorianToHijri(iso)
  return {
    iso,
    gregorian: g,
    jalali: j,
    hijri: h,
    weekDaySat: isoWeekDaySat(iso),
  }
}
