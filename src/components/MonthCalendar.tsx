// ═══════════════════════════════════════════════════════════════════════════════
// MonthCalendar — تقویم ماهانه‌ی مشترک (شمسی/میلادی/قمری)
//
// همان تقویمی که بخش عادت‌ها دارد؛ حالا کامپوننت مشترک است تا هر بخشی که
// «تقویم مثل عادت‌ها» می‌خواهد (کارها، حس‌وحال و…) دقیقاً همین را ببیند:
//  • نوع تقویم از همان تنظیمِ «تقویم بخش کارها» (tasksCalendarType) خوانده می‌شود
//  • انتخاب روز → نمای تقویم به ماهِ همان روز می‌رود (همگام با سالنامه و جدول)
//  • تبدیل ماه شمسی با «روزِ دقیقِ انتخابی» انجام می‌شود، نه آخرِ ماه میلادی
//    (رفعِ باگ پرش ماه) — یک کلیک همیشه همان روز را نشان می‌دهد
//  • جدید: کلیک روی نام ماه/سال → چرخ‌دنده‌ی پرش سریع (مثل iOS) — دیگر برای
//    رفتن به سالی دور لازم نیست فلش را ده‌ها بار بزنی
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useState } from 'react'
import { toPersianNum, toShamsi, shamsiMonthDays, shamsiMonthStartWeekDay, toHijri, hijriMonthDays, hijriMonthStartWeekDay, hijriToGregorianDate, gregorianMonthDays, gregorianMonthStartWeekDay, GREGORIAN_MONTH_NAMES, JALALI_MONTH_NAMES } from '../lib/shamsi'
import { toGregorian, toJalaali } from 'jalaali-js'
import { useApp } from '../lib/store'
import WheelColumn, { ROW_HEIGHT } from './WheelColumn'
import type { WheelItem } from './WheelColumn'

const FA_WEEK_DAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']

const calNavBtn: React.CSSProperties = {
  width: 28, height: 28, borderRadius: 8, border: '1px solid var(--border)',
  background: 'var(--bg-elevated)', color: 'var(--text-secondary)', fontSize: 13,
  cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center',
}

function isoToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** محدوده‌ی پرش سال برای هر تقویم */
const YEAR_RANGE: Record<'shamsi' | 'gregorian' | 'qamari', [number, number]> = {
  shamsi: [1300, 1500],
  gregorian: [1900, 2100],
  qamari: [1320, 1520],
}

export default function MonthCalendar({ selected, onSelect, marks, disableFuture = false, calendarType }: {
  selected: string | null
  onSelect: (iso: string) => void
  /** روزهایی که نقطه‌ی «ثبت دارد» می‌گیرند (اختیاری) */
  marks?: Set<string>
  /** آینده غیرفعال شود؟ (ژورنال: بله — برای تسک‌ها آینده باید آزاد باشد) */
  disableFuture?: boolean
  /** اگر داده شود، تنظیم «تقویم بخش کارها» را نادیده می‌گیرد — برای پیکرهای مستقل (شمسی/میلادی سوییچ‌دار) */
  calendarType?: 'shamsi' | 'gregorian' | 'qamari'
}) {
  const { settings } = useApp()
  const calType = calendarType ?? (settings as { tasksCalendarType?: 'shamsi' | 'gregorian' | 'qamari' }).tasksCalendarType ?? 'shamsi'
  const today = isoToday()
  const nowD = new Date()
  const todayJ = toShamsi(nowD)
  const todayH = toHijri(nowD)

  // نمای ماه: اگر روزی انتخاب است، ماهِ همان روز (با تقویم فعال) — وگرنه امروز
  const selView = useMemo((): { y: number; m: number } => {
    if (selected) {
      const [y, m, d] = selected.split('-').map(Number)
      if (calType === 'gregorian') return { y, m }
      if (calType === 'qamari') {
        const h = toHijri(new Date(y, m - 1, d))
        return { y: h.hy, m: h.hm }
      }
      // ⚠️ تبدیل باید با خودِ روز انتخابی انجام شود، نه ماه میلادیِ آن:
      // ماه میلادی بین دو ماه شمسی کشیده می‌شود و با «آخرِ ماه»، تقویم
      // به ماه بعدی می‌پرید (باگ پرش ماه). حالا روزِ دقیق مبناست.
      const j = toJalaali(y, m, d)
      return { y: j.jy, m: j.jm }
    }
    if (calType === 'gregorian') return { y: nowD.getFullYear(), m: nowD.getMonth() + 1 }
    if (calType === 'qamari') return { y: todayH.hy, m: todayH.hm }
    return { y: todayJ.year, m: todayJ.month }
  }, [selected, calType]) // eslint-disable-line react-hooks/exhaustive-deps

  const [view, setView] = useState(selView)
  useEffect(() => { setView(selView) }, [selView.y, selView.m]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── چرخ‌دنده‌ی پرش ماه/سال (روی چیپ‌های عنوان) ──────────────────────────────
  const [wheelOpen, setWheelOpen] = useState<null | 'month' | 'year'>(null)
  useEffect(() => { setWheelOpen(null) }, [calType]) // سوییچ تقویم → بستن چرخ‌ها

  const totalDays = calType === 'gregorian' ? gregorianMonthDays(view.y, view.m)
    : calType === 'qamari' ? hijriMonthDays(view.y, view.m)
    : shamsiMonthDays(view.y, view.m)
  const startCol = calType === 'gregorian' ? gregorianMonthStartWeekDay(view.y, view.m)
    : calType === 'qamari' ? hijriMonthStartWeekDay(view.y, view.m)
    : shamsiMonthStartWeekDay(view.y, view.m)

  // تبدیل (سال، ماه، روز) در تقویم فعال → ISO میلادی (فرمت ذخیره‌سازی مشترک)
  const isoOf = (d: number): string => {
    if (calType === 'shamsi') {
      const g = toGregorian(view.y, view.m, d)
      return `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}`
    }
    if (calType === 'qamari') {
      const g = hijriToGregorianDate(view.y, view.m, d)
      return `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}`
    }
    return `${view.y}-${String(view.m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  const cells: (number | null)[] = [...Array(startCol).fill(null), ...Array.from({ length: totalDays }, (_, i) => i + 1)]
  while (cells.length % 7 !== 0) cells.push(null)

  // عنوان ماه — نام ماه در همان تقویمِ فعال
  const firstG = calType === 'shamsi' ? toGregorian(view.y, view.m, 1) : null
  const monthTitle = calType === 'gregorian'
    ? `${GREGORIAN_MONTH_NAMES[view.m - 1]} ${toPersianNum(view.y)}`
    : calType === 'qamari'
      ? `${toHijri(hijriToGregorianDate(view.y, view.m, 1)).monthName} ${toPersianNum(view.y)}`
      : `${JALALI_MONTH_NAMES[view.m - 1]} ${toPersianNum(view.y)}`

  // آیا ماه بعد «تمامش آینده» است و باید فلش جلو غیرفعال شود؟
  const nextMonthIso = (() => {
    const ny = view.m === 12 ? view.y + 1 : view.y
    const nm = view.m === 12 ? 1 : view.m + 1
    return calType === 'shamsi' ? (() => { const g = toGregorian(ny, nm, 1); return `${g.gy}-${String(g.gm).padStart(2, '0')}-${String(g.gd).padStart(2, '0')}` })()
      : calType === 'qamari' ? (() => { const g = hijriToGregorianDate(ny, nm, 1); return `${g.getFullYear()}-${String(g.getMonth() + 1).padStart(2, '0')}-${String(g.getDate()).padStart(2, '0')}` })()
        : `${ny}-${String(nm).padStart(2, '0')}-01`
  })()
  const nextDisabled = disableFuture && nextMonthIso > today

  const chipStyle = (active: boolean): React.CSSProperties => ({
    padding: '2px 8px', borderRadius: 7, cursor: 'pointer', fontFamily: 'inherit',
    fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)',
    border: '1px solid transparent', background: active ? 'var(--accent-soft)' : 'transparent',
    transition: 'background 0.12s',
  })

  // ── آیتم‌های چرخ‌دنده ──
  const monthItems: WheelItem[] = useMemo(() => {
    if (calType === 'gregorian') return GREGORIAN_MONTH_NAMES.map((n, i) => ({ value: i + 1, label: n }))
    if (calType === 'qamari') {
      return Array.from({ length: 12 }, (_, i) => ({
        value: i + 1,
        label: toHijri(hijriToGregorianDate(view.y, i + 1, 1)).monthName,
      }))
    }
    return JALALI_MONTH_NAMES.map((n, i) => ({ value: i + 1, label: n }))
  }, [calType, view.y])

  const [yearLo, yearHi] = YEAR_RANGE[calType]
  const yearItems: WheelItem[] = useMemo(() =>
    Array.from({ length: yearHi - yearLo + 1 }, (_, i) => ({ value: yearLo + i, label: String(yearLo + i) })),
  [yearLo, yearHi])

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <button onClick={() => setView(v => (v.m === 1 ? { y: v.y - 1, m: 12 } : { ...v, m: v.m - 1 }))} style={calNavBtn}>›</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, position: 'relative' }}>
          {/* چیپ ماه + چیپ سال → باز کردن چرخ‌دنده‌ی پرش */}
          <button
            onClick={() => setWheelOpen(w => (w === 'month' ? null : 'month'))}
            style={chipStyle(wheelOpen === 'month')}
          >{monthTitle.split(' ')[0]}</button>
          <button
            onClick={() => setWheelOpen(w => (w === 'year' ? null : 'year'))}
            style={chipStyle(wheelOpen === 'year')}
          >{toPersianNum(view.y)}</button>

          {/* پنل چرخ‌دنده — overlay روی خود گرید، بدون تغییر اندازه‌ی پاپ‌اور */}
          {wheelOpen && (
            <>
              <div
                onClick={() => setWheelOpen(null)}
                style={{ position: 'fixed', inset: 0, zIndex: 1 }}
              />
              <div
                className="fade-up"
                style={{
                  position: 'absolute', top: 'calc(100% + 4px)', left: '50%', transform: 'translateX(-50%)',
                  zIndex: 2, background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                  borderRadius: 12, padding: '4px 6px', boxShadow: '0 12px 36px rgba(0,0,0,0.25)',
                  display: 'flex', gap: 2,
                }}
              >
                {wheelOpen === 'month' ? (
                  <WheelColumn
                    items={monthItems}
                    value={view.m}
                    onChange={v => { setView(vv => ({ ...vv, m: v })); setWheelOpen(null) }}
                    width={104}
                  />
                ) : (
                  <WheelColumn
                    items={yearItems}
                    value={view.y}
                    onChange={v => { setView(vv => ({ ...vv, y: v })); setWheelOpen(null) }}
                    width={88}
                  />
                )}
              </div>
            </>
          )}
        </div>
        <button
          onClick={() => setView(v => (v.m === 12 ? { y: v.y + 1, m: 1 } : { ...v, m: v.m + 1 }))}
          disabled={nextDisabled}
          style={{ ...calNavBtn, opacity: nextDisabled ? 0.35 : 1, cursor: nextDisabled ? 'not-allowed' : 'pointer' }}
        >‹</button>
      </div>

      {/* فضای چرخ‌دنده‌ی باز — تا گرید زیرش نپرد و پاپ‌اور نلرزد */}
      <div style={{ height: wheelOpen ? ROW_HEIGHT * 5 + 8 : 0, transition: 'height 0.15s ease', overflow: 'hidden', position: 'relative' }}>
        {/* فقط فضا؛ خود پنل بالا absolute رندر می‌شود */}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, direction: 'rtl' }}>
        {FA_WEEK_DAYS.map(d => (
          <div key={d} style={{ textAlign: 'center', fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>{d}</div>
        ))}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />
          const iso = isoOf(d)
          const isSel = selected === iso
          const isToday = iso === today
          const future = iso > today
          const marked = marks?.has(iso)
          return (
            <button
              key={i}
              disabled={disableFuture && future}
              // 🔑 یک کلیک همیشه همان روز را نشان می‌دهد — امروز هم قابل کلیک است
              // و هرگز toggle نمی‌شود
              onClick={() => onSelect(iso)}
              style={{
                minHeight: 36, borderRadius: 9, cursor: future ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                border: isSel ? '2px solid var(--accent)' : isToday ? '1.5px solid var(--spark-amber)' : '1px solid var(--border)',
                background: isSel ? 'var(--accent)' : 'transparent',
                color: isSel ? 'white' : 'var(--text-primary)', opacity: future ? 0.35 : 1,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                fontSize: 12.5, fontWeight: isToday || isSel ? 800 : 500, transition: 'all 0.12s', gap: 2,
              }}
            >
              {toPersianNum(d)}
              {marked && !future && (
                <span style={{
                  width: 4, height: 4, borderRadius: '50%',
                  background: isSel ? 'white' : 'var(--spark-amber)', lineHeight: 1,
                }} />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
