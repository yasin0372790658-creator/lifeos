// ═══════════════════════════════════════════════════════════════════════════════
// Habits v2 — Data Model (spec §5)
//
// Three base habit types + an Advanced layer (Goal/Cycle/SubGoal engine + the
// three-quality daily log). No classical "streak break" — every day gets a
// quality: complete / incomplete / emergency, or stays empty.
//
// All collections persist through the standard useSyncedState pipeline
// ('lifeos.habits' + 'lifeos.goals' → localStorage + IndexedDB + op-log), so
// the Habits page, Goals page and Dashboard widget always agree.
// ═══════════════════════════════════════════════════════════════════════════════

// ─── Quality (§4) ─────────────────────────────────────────────────────────────

export type LogQuality = 'complete' | 'incomplete' | 'emergency'

export const STAGES = ['habit_forming', 'mastery', 'consolidation'] as const
export type Stage = (typeof STAGES)[number]

export const STAGE_LABEL: Record<Stage, string> = {
  habit_forming: 'عادت‌سازی',
  mastery: 'ملکه‌سازی',
  consolidation: 'تثبیت',
}

export const STAGE_HINT: Record<Stage, string> = {
  habit_forming: 'مقدار زیرهدف‌ها به‌مرور افزایش می‌یابد',
  mastery: 'مقدار نهایی، تکرار در بازه‌ی مشخص (۶ ماه تا ۱ سال)',
  consolidation: 'مقدار ثابت، بی‌سررسید — تا بی‌نهایت',
}

// ─── DailyLog (§5) ────────────────────────────────────────────────────────────

/** کیفیت «خالی» در داده ذخیره نمی‌شود — نبودِ رکورد برای یک روز = خالی */
export interface DailyLog {
  date: string            // 'YYYY-MM-DD'
  actual_value: number    // مقدار واقعی (دقیقه / واحد / ۱ برای تیکی)
  quality: LogQuality
  note?: string           // اختیاری، آزاد
}

// ─── SubGoal (§3.2, §3.5) ─────────────────────────────────────────────────────

export type SubGoalStatus = 'active' | 'completed' | 'interrupted'

export interface SubGoal {
  id: string
  stage: Stage
  target_value: number
  duration_days: number
  start_date: string      // 'YYYY-MM-DD'
  end_date: string        // start + duration - 1
  is_recovery: boolean
  recovery_note?: string  // اجباری وقتی is_recovery=true (§3.5)
  status: SubGoalStatus
  daily_logs: DailyLog[]
}

// ─── Cycle (§3.4) ─────────────────────────────────────────────────────────────

export type CycleStatus = 'active' | 'archived'

export interface Cycle {
  id: string
  attempt_number: number
  status: CycleStatus
  started_at: string      // 'YYYY-MM-DD'
  archived_at?: string    // لحظه‌ی شکست / پایان
  sub_goals: SubGoal[]
}

// ─── Goal (§3) ────────────────────────────────────────────────────────────────

export interface GoalV2 {
  id: string
  title: string
  created_at: number
  final_target_value: number      // قابل ویرایش در هر لحظه (§3.3)
  unit: string                    // 'دقیقه' | 'صفحه' | …
  estimated_timeline?: string     // بازه‌ی زمانی تخمینی — قابل ویرایش (§3.3)
  current_stage: Stage            // از هر دو بخش قابل تغییر است (§7)
  mastery_started_at?: string     // شروع بازه‌ی ملکه‌سازی
  cycles: Cycle[]
  /** عادت‌های متصل — Goal می‌تواند به یک یا چند Habit وصل باشد (§5) */
  habit_ids: string[]
  /** حیطه (حفظ سازگاری با فیلتر بخش اهداف) */
  area?: string
  areaColor?: string
}

// ─── HabitTable — جدول چله‌ی عادت‌های ساده (بازطراحی جدول‌محور) ─────────────
//
// جدولی N روزه از مربع‌های متوالی (۱ تا N) — بدون تاریخ میلادی؛ فقط «روزِ چله».
// مشابه زیرهدفِ حالت پیشرفته ولی برای عادت‌های ساده، به‌علاوه‌ی گام‌های بعدی:
// هر مرحله = یک چله‌ی N روزه با مقدار مشخص. وقتی چله‌ی فعلی کامل شد، کاربر
// می‌تواند چله‌ی بعدی را با مقدار بالاتر بسازد (مسیر پلکانی تا هدف نهایی).

export interface HabitTableStep {
  /** مقدار هدف روزانه‌ی این مرحله (برای timer: دقیقه، counter: تعداد، boolean: ۱) */
  target: number
  duration_days: number
  /** 📅 تاریخ شروع چله — مربع n = این تاریخ + (n−1) روز؛ روزهای آینده قفل‌اند */
  start_date: string
  /** تعداد مربع‌های ثبت‌شده در این مرحله — بعد از بستن چله فریز می‌شود */
  done_days: number
  status: 'active' | 'completed'
  /** لاگ‌های این چله — «تاریخِ» لاگ = شماره‌ی مربع (۱ تا N) به‌صورت رشته */
  daily_logs: DailyLog[]
  /** مرحله‌ی مسیر برای «جدول اصلی» (پیش‌فرض: عادت‌سازی) — گذار فقط صریح است */
  stage?: Stage
}

export interface HabitTable {
  /** طول هر چله — همان «چند روز؟» که موقع ساخت پرسیده می‌شود */
  duration_days: number
  /** هدف نهایی مسیر پلکانی (اختیاری — وقتی کاربر هدف بلندمدت دارد) */
  final_target?: number
  /** واحد نمایشی (برای هم‌شکل بودن با Habit.unit) */
  unit?: string
  /** گام افزایش مقدار بین چله‌ها (اختیاری — حالت پلکانی) */
  step_size?: number
  /** شماره‌ی چله‌ی جاری (۱ = اولین چله) */
  current_step: number
  steps: HabitTableStep[]
}

// ─── Habit (§2, §5) ───────────────────────────────────────────────────────────

export type HabitType = 'timer' | 'counter' | 'boolean'

export interface QualityColors {
  complete: string
  incomplete: string
  emergency: string
}

export interface HabitV2 {
  id: string
  title: string
  icon: string
  color: string
  type: HabitType
  advanced_mode: boolean          // مستقل از نوع (§2)
  target_minutes?: number         // type === 'timer'
  target_count?: number           // type === 'counter'
  unit?: string                   // واحد نمایشی عادت‌های عددی/زمانی
  color_overrides?: Partial<QualityColors>  // §10 — override اختیاری هر عادت
  goal_id?: string                // فقط وقتی advanced_mode=true (§5)
  /**
   * جدول چله — برای عادت‌های غیرپیشرفته (ساده). اگر باشد، صفحه‌ی عادت‌ها به‌جای
   * لیست روز‌تقویمی، جدول N روزه‌ی متوالی را نشان می‌دهد (بازطراحی جدول‌محور).
   */
  table?: HabitTable
  /** عادت‌های غیرپیشرفته مستقیماً اینجا ثبت می‌شوند (§5) */
  daily_logs: DailyLog[]
  created_at: number
}

// ─── Aliases kept small for internal reuse ────────────────────────────────────

export function newId(prefix: string): string {
  const core = (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10)
  return `${prefix}-${core}`
}

// ─── Legacy types (migration input — old shape, never created anew) ───────────

export interface LegacyHabit {
  id: number | string
  title: string
  icon: string
  done: boolean
  streak: number
  color: string
  history?: Record<string, boolean | number>
  kind?: 'simple' | 'timed' | 'numeric' | 'progressive' | 'quit'
  targetMinutes?: number
  targetValue?: number
  unit?: string
  progressive?: {
    startValue: number
    finalValue: number
    unit: string
    cycleDays: number
    stepSize: number
    graceDays: number
    minDays: number
    minFloorValue: number
    startDay: string
  }
  goalId?: string | number
  createdAt?: number
}
