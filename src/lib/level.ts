// ─── Shared XP / Level system ─────────────────────────────────────────────────
// The level shown next to the user's name is not hardcoded: it is derived from
// real work across every module. Each module contributes XP:
//   - tasks:               25 XP per completed task
//   - habits:              15 XP per habit completion (value/streak based)
//   - journal:             10 XP per note
//   - mood:                10 XP per logged day
//   - goals:               50 XP per goal with progress
//
// The level curve (3000 XP per level) so the sidebar
// and any future surface all agree.

export const LEVEL_XP = 3000

export function levelOf(xp: number): number {
  return Math.floor(xp / LEVEL_XP) + 1
}

export function levelProgress(xp: number): { current: number; next: number; pct: number } {
  const current = levelOf(xp)
  const base = (current - 1) * LEVEL_XP
  const next = current * LEVEL_XP
  const pct = Math.min(100, Math.round(((xp - base) / (next - base)) * 100))
  return { current, next, pct }
}

interface XpSource {
  source: string
  xp: number
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

export function computeXpBreakdown(): XpSource[] {
  const sources: XpSource[] = []

  // 1) Tasks — completed ones
  const tasks = readJson<{ done?: boolean }[]>('lifeos.tasks')
  const doneTasks = (tasks ?? []).filter(t => t?.done).length
  if (doneTasks > 0) sources.push({ source: 'تسک‌های انجام‌شده', xp: doneTasks * 25 })

  // 2) Habits — completion streaks
  const habits = readJson<{ streak?: number; done?: boolean; value?: number }[]>('lifeos.habits')
  const habitDone = (habits ?? []).filter(h => h?.done || (h?.value ?? 0) > 0).length
  const habitStreak = (habits ?? []).reduce((s, h) => s + (h?.streak ?? 0), 0)
  const habitXp = habitDone * 15 + Math.floor(habitStreak / 7) * 20
  if (habitXp > 0) sources.push({ source: 'عادت‌ها', xp: habitXp })

  // 3) Journal notes
  const notes = readJson<unknown[]>('lifeos.journal')
  const noteXp = (notes?.length ?? 0) * 10
  if (noteXp > 0) sources.push({ source: 'ژورنال', xp: noteXp })

  // 4) Mood & Energy — logged days
  const mood = readJson<Record<string, unknown>>('lifeos.mood')
  const moodDays = mood ? Object.keys(mood).length : 0
  const moodXp = moodDays * 10
  if (moodXp > 0) sources.push({ source: 'ثبت حس‌وحال', xp: moodXp })

  // 5) Goals
  const goals = readJson<{ progress?: number; done?: boolean }[]>('lifeos.goals')
  const goalCount = (goals ?? []).length
  const goalXp = goalCount * 50
  if (goalXp > 0) sources.push({ source: 'اهداف', xp: goalXp })

  return sources
}

export function computeTotalXp(): number {
  return computeXpBreakdown().reduce((s, x) => s + x.xp, 0)
}
