// ═══════════════════════════════════════════════════════════════════════════════
// Habits v2 — Date helpers (ISO day strings, arithmetic)
// ═══════════════════════════════════════════════════════════════════════════════

/** 'YYYY-MM-DD' از Date */
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** امروز به‌صورت ISO day string */
export function todayKey(): string {
  return dateKey(new Date())
}

/** N روز بعد/قبل از یک ISO day (noon-anchored — امن برای DST) */
export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T12:00:00')
  if (isNaN(d.getTime())) return day
  d.setDate(d.getDate() + n)
  return dateKey(d)
}

/** فاصله‌ی دو روز به‌صورت تعداد روز (b - a) */
export function daysBetween(a: string, b: string): number {
  const da = new Date(a + 'T12:00:00')
  const db = new Date(b + 'T12:00:00')
  if (isNaN(da.getTime()) || isNaN(db.getTime())) return 0
  return Math.round((db.getTime() - da.getTime()) / 86_400_000)
}

/** n day-key آخر منتهی به امروز (قدیمی → جدید) */
export function lastNDayKeys(n: number, anchor?: string): string[] {
  const keys: string[] = []
  const end = anchor ? new Date(anchor + 'T12:00:00') : new Date()
  for (let i = n - 1; i >= 0; i--) {
    const cur = new Date(end)
    cur.setDate(end.getDate() - i)
    keys.push(dateKey(cur))
  }
  return keys
}
