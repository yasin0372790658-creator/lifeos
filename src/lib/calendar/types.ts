// ═══════════════════════════════════════════════════════════════════════════════
// Calendar Event Model + Provider abstraction (§6/§7/§34)
// The UI never touches external APIs or raw datasets — only this layer (§35).
// ═══════════════════════════════════════════════════════════════════════════════

import type { IsoDate } from './engine'

// ─── Event categories (§6/§11) ────────────────────────────────────────────────

export type EventCategory =
  | 'iranian'        // مناسبت‌های رسمی/ملی ایران
  | 'islamic'        // مناسبت‌های اسلامی/قمری
  | 'international'  // روزهای جهانی و مناسبت‌های بین‌المللی
  | 'publicHoliday'  // تعطیلات رسمی (هر کشور)
  | 'cultural'       // مناسبت‌های فرهنگی
  | 'historical'     // مناسبت‌های تاریخی
  | 'observance'     // بزرگداشت‌ها (غیرتعطیل)
  | 'user'           // رویدادهای کاربر

export type EventType =
  | 'PublicHoliday' | 'Observance' | 'InternationalDay' | 'CulturalDay' | 'HistoricalDay' | 'UserEvent'

export interface CalendarEvent {
  id: string
  title: string
  titleEn?: string
  description?: string

  canonicalDate: IsoDate          // تاریخ کانونی میلادی — منبع یگانه حقیقت
  calendarType: 'jalali' | 'hijri' | 'gregorian' | 'user' // تقویم منشأ رویداد
  eventType: EventType
  category: EventCategory

  countryCode?: string            // ISO 3166-1 alpha-2 (IR, DE, …)
  isHoliday: boolean
  isOfficial: boolean

  source: string                  // dataset id: 'iran-events', 'islamic-events', …
  sourcePriority: number          // §19 — کوچک‌تر = بالاتر

  /** Optional concrete Jalali/Hijri derivation (computed by the ENGINE, §18) */
  jalali?: { jy: number; jm: number; jd: number }
  hijri?: { hy: number; hm: number; hd: number }

  language: 'fa' | 'en'
}

// ─── Dataset record schema (JSON files in public/calendar/datasets/) ─────────

/**
 * A dataset record is a RECURRING definition — not a concrete date.
 * Concrete dates are materialized by the engine for any time window,
 * so datasets stay tiny and work for future years forever (§15/§30).
 * `exact` records carry a fixed Gregorian date for one-off events.
 */
export interface DatasetEvent {
  id: string
  title: string
  titleEn?: string
  category: EventCategory
  eventType: EventType
  isHoliday?: boolean
  isOfficial?: boolean
  countryCode?: string

  /** ONE of these recurrence anchors */
  fixedJalali?: { m: number; d: number }   // e.g. Nowruz {1,1}
  fixedHijri?: { m: number; d: number }    // e.g. Ashura {1,10}
  fixedGregorian?: { m: number; d: number }// e.g. Christmas {12,25}
  exactDate?: IsoDate                      // one-off concrete event
}

export interface CalendarDataset {
  datasetId: string            // 'iran-events', 'islamic-events', 'international-events'
  provider: string             // provider name
  version: string              // §33 — independent of app version: "2026.09.01.1"
  language: 'fa' | 'en'
  priority: number             // §19 — smaller = wins conflicts
  countryCode?: string
  sourceUrl?: string
  license?: string
  generatedAt?: string
  minDate?: IsoDate
  maxDate?: IsoDate
  events: DatasetEvent[]
}

export interface DatasetManifest {
  schemaVersion: 1
  generatedAt: string
  datasets: Array<{
    datasetId: string
    version: string
    fileName: string
    checksum: string           // SHA-256 of the raw file
    sizeBytes: number
    minDate?: IsoDate
    maxDate?: IsoDate
  }>
}

// ─── Provider interface (§7) ──────────────────────────────────────────────────

export interface ICalendarEventProvider {
  readonly id: string
  readonly categories: readonly EventCategory[]
  /** Events for an inclusive Gregorian ISO range — offline, local only */
  getEventsForRange(startIso: IsoDate, endIso: IsoDate): Promise<CalendarEvent[]>
}

// ─── Dataset metadata row (repository) ────────────────────────────────────────

export interface DatasetRow {
  datasetId: string            // primary key
  provider: string
  version: string
  minDate: IsoDate | null
  maxDate: IsoDate | null
  downloadedAt: number
  checksum: string
  source: 'builtin' | 'remote'
  active: 0 | 1
  json: string                 // full dataset JSON — self-contained in IDB
}

export interface UserEventRow {
  id: string
  title: string
  description?: string
  canonicalDate: IsoDate
  /** سالانه تکرار شود؟ */
  recurrence: 'none' | 'yearly'
  color?: string
  reminder?: boolean
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

export interface CalendarDataStatus {
  datasets: Array<{ datasetId: string; version: string; active: boolean; source: string; downloadedAt: number }>
  lastCheckAt: number | null
  lastSyncAt: number | null
  lastError: string | null
  coverageUntil: IsoDate | null
}
