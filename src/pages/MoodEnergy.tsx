// ═══════════════════════════════════════════════════════════════════════════════
// ژورنال‌نویسی — دفتر روزانه (بازسازی کامل)
//
// این بخش اکنون ژورنال‌نویسیِ روزانه است:
//  ۱. فرم ثبت روز (ستون راست): خلق‌وخو + انرژی (۱۰P) + متنِ روز + صدای همان روز
//     («امروزم چطور بود؟») — انتخاب هر روز از تقویم، همان روز را در «یک» فرم
//     نشان می‌دهد (Backfill روزهای گذشته هم ممکن است)
//  ۲. چارت ۷ روز اخیر: به‌جای دو خطِ جدا برای خلق‌وخو و انرژی، «حسِ خوب» = میانگینِ
//     همان دو — یک عدد واحد در یک چارت
//  ۳. کارت «حجم داده‌ها»: اندازه‌گیریِ واقعی وزن ضبط‌های صوتی (جدول اصلی + کپی در
//     لاگ همگام‌سازی) + پیشنهادِ عملی بر اساس وضعیت
//  ۴. سوت (quick whistle): ثبتِ تک‌ضربه‌ی هشدار روز بد — بدون نوشتن؛ بعداً
//     قابل بازکردن و تکمیل است
//  ۵. ستون چپ: تقویم ماهانه (مثل عادت‌ها و کارها) + ضبط سریع صوتِ امروز
//
// داده: ردیف‌های db.mood (کلید روز؛ per-day) از طریق lifeos.mood — همان
// کلیدی که ویجت داشبورد و موتور سطح می‌خوانند. رکوردهای قدیمیِ مپِ
// localStorage یک‌بار خودکار وارد IndexedDB می‌شوند.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import { PageHeader, Card, SectionLabel } from '../lib/ui'
import { toPersianNum } from '../lib/shamsi'
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { ChartTypeMenu, type MiniChartType } from '../components/ChartTypeMenu'
import MonthCalendar from '../components/MonthCalendar'
import VoiceRecorder from '../components/VoiceRecorder'
import { db } from '../lib/sync/db'
import { recordCreate, recordUpdate, recordDelete, opDb } from '../lib/sync/operations'
import { useMoodDays, loadAllMoodEntries, type MoodEntry, type MoodUpdatedDetail } from '../lib/mood-store'

// ─── مدل داده ────────────────────────────────────────────────────────────────
// MoodEntry و استور مشترک به lib/mood-store.ts منتقل شد — ویجت داشبورد و
// صفحه‌ی ژورنال هر دو از همان منبع می‌خوانند و می‌نویسند.
export type { MoodEntry } from '../lib/mood-store'

// ─── کمکی‌ها ──────────────────────────────────────────────────────────────────

const isoToday = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function lastNDays(n: number): string[] {
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    out.push(isoOfDay(d))
  }
  return out
}
const isoOfDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const WD = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']

function dayLabel(iso: string): string {
  const d = new Date(iso + 'T12:00:00')
  const j = iso === isoToday()
  return `${j ? 'امروز — ' : ''}${WD[d.getDay()]}`
}

const moodEmoji = (v: number) => v <= 3 ? '😞' : v <= 5 ? '😐' : v <= 7 ? '🙂' : '😄'

const tinyBtn: React.CSSProperties = {
  padding: '4px 10px', borderRadius: 8, border: '1px solid',
  fontSize: 10.5, cursor: 'pointer', fontFamily: 'inherit', background: 'transparent',
}

// رنگ واحدِ «حسِ خوب» — میانگینِ خلق‌وخو و انرژی
const WELL_COLOR = 'var(--accent-ink)'

/** حجم واقعی (بایت) داخل یک data-URL از روی طول بخش base64 */
const dataUrlBytes = (url: string): number => {
  const i = url.indexOf(',')
  if (i < 0) return 0
  return Math.max(0, Math.floor(((url.length - i - 1) * 3) / 4))
}

/** نمایش خوانا: ۲۳۰ KB / ۴٫۲ MB */
const fmtBytes = (b: number): string =>
  b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`

// ═══════════════════════════════════════════════════════════════════════════════
// صفحه
// ═══════════════════════════════════════════════════════════════════════════════

export default function JournalPage() {
  const { entries, ready, upsert, remove } = useMoodDays()
  const [selected, setSelected] = useState<string>(isoToday())

  const byDate = useMemo(() => {
    const m = new Map<string, MoodEntry>()
    for (const e of entries) m.set(e.date, e)
    return m
  }, [entries])
  const marks = useMemo(() => new Set(entries.map(e => e.date)), [entries])

  const todayEntry = byDate.get(isoToday())
  const selEntry = byDate.get(selected) ?? null
  const isToday = selected === isoToday()

  // فرم روز انتخاب‌شده — قلب صفحه (همین یک فرم، همه‌ی روزها)
  const [mood, setMood] = useState(5)
  const [energy, setEnergy] = useState(5)
  const [note, setNote] = useState('')
  const [audio, setAudio] = useState<string | undefined>(undefined)
  const [saved, setSaved] = useState<'' | 'ok'>('')
  // فیلدهایی که کاربر همین حالا دستی ویرایش کرده — پرکردن مجدد نباید رویشان بنویسد
  const touchedRef = useRef({ note: false, audio: false })

  // هر بار روز عوض شد → فرم از رکورد همان روز پر می‌شود
  useEffect(() => {
    setMood(selEntry?.mood ?? 5)
    setEnergy(selEntry?.energy ?? 5)
    setNote(selEntry?.note ?? '')
    setAudio(selEntry?.audio)
    setSaved('')
    touchedRef.current = { note: false, audio: false }
  }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── همگام زنده با داشبورد (و بارگذاری اولیه) ──
  // وقتی رکوردِ روزِ باز تغییر کرد — بارگذاری اولیه‌ی async، پچ فیلد-سطح از ویجت
  // «حس‌وحال امروز» داشبورد، یا نوشتن از هر نمای دیگر استور مشترک — فیلدها فقط
  // در صورت تفاوت مقدار به‌روز می‌شوند؛ متنِ در حال ویرایش هرگز خراب نمی‌شود.
  useEffect(() => {
    if (!ready) return
    const rec = byDate.get(selected)
    if (!rec) return
    if (rec.mood !== mood) setMood(rec.mood)
    if (rec.energy !== energy) setEnergy(rec.energy)
    if (!touchedRef.current.note && rec.note !== note) setNote(rec.note)
    if (!touchedRef.current.audio && rec.audio && rec.audio !== audio) setAudio(rec.audio)
  }, [entries, ready, selected]) // eslint-disable-line react-hooks/exhaustive-deps

  const buildEntry = (): MoodEntry => ({
    id: selEntry?.id ?? `mood-${selected}`,
    date: selected,
    mood, energy, note, audio,
    createdAt: selEntry?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  })

  const saveDay = async () => {
    await upsert(buildEntry())
    setSaved('ok')
    setTimeout(() => setSaved(''), 1800)
  }

  // ثبت فوری فیلد خلق/انرژی روی کلیک میله — همان لحظه در ویجت «حس‌وحال امروز»
  // داشبورد (و هر نمای دیگری از استور مشترک) دیده می‌شود؛ متن/صدا با «ثبت» نهایی می‌شود.
  const persistField = (field: 'mood' | 'energy', v: number) => {
    void upsert({
      id: selEntry?.id ?? `mood-${selected}`,
      date: selected,
      mood: field === 'mood' ? v : mood,
      energy: field === 'energy' ? v : energy,
      note, audio,
      createdAt: selEntry?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    })
  }

  const delDay = async () => {
    if (!selEntry) return
    await remove(selEntry.id)
    setSaved('')
  }

  // حذف صدای یک روز مشخص — همان لحظه از جدول اصلی هم می‌پرد
  const removeAudioOf = async (e: MoodEntry) => {
    await upsert({ ...e, audio: undefined, updatedAt: Date.now() })
    if (selected === e.date) setAudio(undefined)
  }

  // ── داده‌ی نمودار ۷ روز (واقعی) — «حسِ خوب» = میانگین خلق‌وخو و انرژی ──
  const weekData = useMemo(() => lastNDays(7).map(iso => {
    const d = new Date(iso + 'T12:00:00')
    const e = byDate.get(iso)
    return {
      day: WD[d.getDay()].slice(0, 1),
      mood: e?.mood ?? 0,
      energy: e?.energy ?? 0,
      well: e ? Math.round(((e.mood + e.energy) / 2) * 10) / 10 : 0,
    }
  }), [byDate])

  const [chartType, setChartType] = useState<MiniChartType>('line')

  // ── حجم داده‌ها — اندازه‌گیری واقعی، نه تخمین ──
  const audioEntries = useMemo(() => entries.filter(e => typeof e.audio === 'string' && e.audio.startsWith('data:')), [entries])
  const audioBytes = useMemo(() => audioEntries.reduce((s, e) => s + dataUrlBytes(e.audio!), 0), [audioEntries])

  // کپیِ دوم داخل لاگ همگام‌سازی (payload و fieldChanges) — با کمی تأخیر می‌خوانیم
  // چون recordCreate/recordUpdate بعد از setEntries نوشته می‌شوند
  const [opsAudioBytes, setOpsAudioBytes] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    const t = window.setTimeout(async () => {
      try {
        const ops = await opDb.operations.where('entity').equals('mood').toArray()
        let sum = 0
        for (const op of ops) {
          for (const src of [op.payload, op.fieldChanges]) {
            const a = (src as { audio?: unknown } | null)?.audio
            if (typeof a === 'string' && a.startsWith('data:')) sum += dataUrlBytes(a)
          }
        }
        if (alive) setOpsAudioBytes(sum)
      } catch {
        if (alive) setOpsAudioBytes(null) // sync خاموش است یا جدول نیست — بی‌صدا
      }
    }, 500)
    return () => { alive = false; window.clearTimeout(t) }
  }, [entries])

  const totalBytes = audioBytes + (opsAudioBytes ?? 0)
  // سطح از «حجم کل» تعیین می‌شود — کپیِ لاگ همگام‌سازی هم بایتِ واقعی روی همین دستگاه است
  const weightLevel: 'empty' | 'light' | 'medium' | 'heavy' =
    totalBytes < 64 * 1024 ? 'empty'
      : totalBytes < 5 * 1024 * 1024 ? 'light'
        : totalBytes < 25 * 1024 * 1024 ? 'medium' : 'heavy'
  const weightMeta = {
    empty: { icon: '🪶', color: 'var(--text-muted)', label: 'خالی — تقریباً هیچ' },
    light: { icon: '✅', color: '#3E9B5F', label: 'سبک — خیالت راحت' },
    medium: { icon: '⚠️', color: '#C07430', label: 'قابل‌قبول — مراقب روند باش' },
    heavy: { icon: '🔴', color: '#E05A5A', label: 'سنگین — وقت تمیزکاری' },
  }[weightLevel]

  // ── بینش‌ها (واقعی) ──
  const voiced = audioEntries
  const noted = entries.filter(e => e.note.trim().length > 0)
  const avg = <T extends { mood: number; energy: number }>(xs: T[], k: 'mood' | 'energy' | 'well') =>
    xs.length ? Math.round(xs.reduce((s, x) => s + (x as unknown as Record<string, number>)[k], 0) / xs.length * 10) / 10 : 0
  const avgMoodNoted = avg(noted, 'mood')
  const avgMoodSilent = avg(entries.filter(e => e.note.trim().length === 0), 'mood')
  const avgWellWeek = avg(weekData.filter(d => d.well > 0), 'well')
  const best = [...entries].sort((a, b) => (b.mood + b.energy) - (a.mood + a.energy))[0]
  const worst = [...entries].sort((a, b) => (a.mood + a.energy) - (b.mood + b.energy))[0]

  const tooltipStyle = {
    background: 'var(--bg-elevated)', border: '1px solid var(--border)',
    borderRadius: 8, fontSize: 11, fontFamily: 'Vazirmatn',
  } as const

  return (
    <div style={{ padding: 'var(--page-pad) var(--page-pad) 48px', minHeight: '100%' }}>
      <PageHeader
        title="ژورنال‌نویسی"
        subtitle="هر روز را انتخاب کن — خلق‌وخو، انرژی، متنِ روز و صدای‌ات را ثبت کن"
      />

      {/* چیدمان RTL: ستون اول سمت راست است — فرمِ روز راست، تقویم و ضبط چپ */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 18, alignItems: 'start' }}>

        {/* ── ستون راست: یک فرمِ روزِ واحد + نمودارها ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
              <SectionLabel>{isToday ? '📝 ثبت امروز' : `📝 ثبت روز — ${dayLabel(selected)}`}</SectionLabel>
              <span className="tabular" style={{ fontSize: 11, color: 'var(--text-muted)', direction: 'ltr' }}>
                {toPersianNum(selected.replace(/-/g, '/'))}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {([
                { label: 'خلق‌وخو', value: mood, setter: (n: number) => { setMood(n); persistField('mood', n) }, color: 'var(--accent-ink)', icon: '😊' },
                { label: 'انرژی', value: energy, setter: (n: number) => { setEnergy(n); persistField('energy', n) }, color: 'var(--spark-amber)', icon: '⚡' },
              ]).map(item => (
                <div key={item.label}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      {item.icon} {item.label}
                    </span>
                    <span style={{ fontSize: 20 }}>{moodEmoji(item.value)}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                      <div
                        key={n}
                        onClick={() => item.setter(n)}
                        title={`${item.label}: ${toPersianNum(n)}/۱۰`}
                        style={{
                          flex: 1, height: 28, borderRadius: 6, cursor: 'pointer',
                          background: n <= item.value ? `color-mix(in srgb, ${item.color} ${Math.round(45 + (n / 10) * 55)}%, transparent)` : 'var(--border)',
                          transition: 'all 0.15s',
                          transform: n === item.value ? 'scaleY(1.25)' : 'scaleY(1)',
                        }}
                      />
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 9.5, color: 'var(--text-muted)' }}>
                    <span>کم</span>
                    <span className="tabular" style={{ fontWeight: 700, color: item.color }}>{toPersianNum(item.value)}/۱۰</span>
                    <span>زیاد</span>
                  </div>
                </div>
              ))}

              {/* متنِ روز — ژورنالِ همان روز */}
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600, marginBottom: 6 }}>
                  ✍️ متنِ روز {isToday ? '' : `— ${dayLabel(selected)}`}
                </div>
                <textarea
                  value={note}
                  onChange={e => { touchedRef.current.note = true; setNote(e.target.value) }}
                  rows={5}
                  placeholder={`امروز چطور بود؟${isToday ? '' : ` (${dayLabel(selected)})`} — هر چیزی که دلت خواست…`}
                  style={{
                    width: '100%', resize: 'vertical', background: 'var(--bg-hover)',
                    border: '1.5px solid var(--border)',
                    borderRadius: 11,
                    padding: '10px 12px', fontSize: 12.5, color: 'var(--text-primary)',
                    fontFamily: 'inherit', lineHeight: 1.9, outline: 'none',
                  }}
                />
              </div>

              {/* ضبط صوتِ همین روز — backfill هم صدادار می‌شود */}
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600, marginBottom: 6 }}>
                  🎙 صدای این روز
                </div>
                <VoiceRecorder value={audio} onChange={setAudio} />
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  onClick={saveDay}
                  disabled={!ready}
                  style={{
                    flex: 1, minWidth: 170,
                    background: saved === 'ok' ? 'var(--bg-active)' : 'var(--spark-amber)',
                    color: '#241B3A', border: 'none', borderRadius: 11,
                    padding: '11px 0', fontSize: 13.5, fontWeight: 700, cursor: 'pointer',
                    boxShadow: saved === 'ok' ? 'none' : '0 2px 10px rgba(242,166,90,0.4)',
                  }}
                >
                  {saved === 'ok' ? '✓ ثبت شد' : `✓ ثبت ${isToday ? 'امروز' : dayLabel(selected).replace('امروز — ', '')}`}
                </button>
                {!isToday && !selEntry && (
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>روز گذشته — Backfill آزاد است</span>
                )}
                {selEntry && !isToday && (
                  <button
                    onClick={delDay}
                    style={{ ...tinyBtn, borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                    title="پاک‌کردن ثبتِ این روز"
                  >پاک‌کردن ثبت روز</button>
                )}
              </div>
              {audio && (
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  🎙 ضبط این روز ذخیره شد — با «ثبت روز» یا تغییر صدا، ماندگار می‌شود.
                </div>
              )}
            </div>
          </Card>

          {/* نمودار ۷ روز — حسِ خوب (تکی) */}
          <Card>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>📈 ۷ روز اخیر — حسِ خوب</span>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
                  حسِ خوب = میانگینِ خلق‌وخو و انرژیِ همان روز · از ۱۰
                </div>
              </div>
              <ChartTypeMenu value={chartType} onChange={setChartType} />
            </div>

            <div dir="ltr">
              {(chartType === 'line' || chartType === 'area') && (
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={weekData} margin={{ top: 6, right: 8, bottom: 0, left: -28 }}>
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--text-muted)', fontFamily: 'Vazirmatn' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 10]} tick={{ fontSize: 9, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${v}/۱۰`, 'حسِ خوب'] as [string, string]} />
                    <Line type="monotone" dataKey="well" stroke={WELL_COLOR} strokeWidth={2.5} dot={{ r: 2.5, fill: WELL_COLOR }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
              {chartType === 'bar' && (
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={weekData} margin={{ top: 6, right: 8, bottom: 0, left: -28 }}>
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: 'var(--text-muted)', fontFamily: 'Vazirmatn' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 10]} tick={{ fontSize: 9, fill: 'var(--text-muted)' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${v}/۱۰`, 'حسِ خوب'] as [string, string]} />
                    <Bar dataKey="well" radius={[4, 4, 0, 0]} maxBarSize={16}>
                      {weekData.map((_, i) => <Cell key={i} fill={WELL_COLOR} fillOpacity={0.85} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
              {chartType === 'heatmap' && (
                <div style={{ height: 220, display: 'flex', alignItems: 'center' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', gap: 3 }}>
                      {weekData.map((d, i) => {
                        const v = d.well
                        return (
                          <div
                            key={i}
                            title={`${d.day}: ${v}/۱۰`}
                            style={{
                              flex: 1, height: 160, borderRadius: 5, cursor: 'pointer',
                              background: v === 0 ? 'var(--border)'
                                : `linear-gradient(135deg, color-mix(in srgb, ${WELL_COLOR} ${Math.round(20 + v * 20)}%, transparent), color-mix(in srgb, ${WELL_COLOR} ${Math.round(45 + v * 20)}%, transparent))`,
                              opacity: v === 0 ? 0.5 : 0.4 + v / 16, transition: 'transform 0.15s',
                            }}
                            onMouseEnter={e => (e.currentTarget as HTMLElement).style.transform = 'scale(1.05)'}
                            onMouseLeave={e => (e.currentTarget as HTMLElement).style.transform = 'scale(1)'}
                          />
                        )
                      })}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--text-muted)', marginTop: 4 }}>
                      {weekData.map((d, i) => <span key={i}>{d.day}</span>)}
                    </div>
                  </div>
                </div>
              )}
              {chartType === 'pie' && (
                <div style={{ height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>
                      میانگین حسِ خوب — ۷ روزِ اخیر
                    </div>
                    <div style={{ fontSize: 34, fontWeight: 800, color: WELL_COLOR }}>
                      {toPersianNum(avgWellWeek || 0)}
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>از ۱۰</div>
                  </div>
                </div>
              )}
            </div>
          </Card>

          {/* بینش‌ها از داده‌ی واقعی */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Card style={{ padding: 16 }}>
              <SectionLabel>🎙 صوت‌های ثبت‌شده</SectionLabel>
              {voiced.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>هنوز صدایی ثبت نشده — روزی حرف‌هایی برای گفتن دارد 🎙</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 150, overflowY: 'auto' }}>
                  {voiced.slice(-6).reverse().map(e => (
                    <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="tabular" style={{ fontSize: 10.5, color: 'var(--text-muted)', direction: 'ltr' }}>{toPersianNum(e.date)}</span>
                      <span style={{ fontSize: 11.5, color: e.note.trim() ? 'var(--text-muted)' : 'var(--text-secondary)', flex: 1 }}>
                        {e.note.trim() ? 'همراه با متن ✓' : 'بدون متن — فقط صدا'}
                      </span>
                      <button onClick={() => setSelected(e.date)} style={{ ...tinyBtn, borderColor: 'var(--border)', color: 'var(--accent-ink)' }}>
                        پخش
                      </button>
                      <button
                        onClick={() => removeAudioOf(e)}
                        style={{ ...tinyBtn, borderColor: 'var(--border)', color: '#E05A5A' }}
                        title="حذف صدای این روز — حجم آزاد می‌شود"
                      >
                        حذف
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card style={{ padding: 16 }}>
              <SectionLabel>🧭 نگاه کلی</SectionLabel>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 2 }}>
                <div>روزهای ثبت‌شده: <b style={{ color: 'var(--text-primary)' }}>{toPersianNum(entries.length)}</b></div>
                {best && <div>بهترین روز: <b style={{ color: 'var(--text-primary)' }}>{toPersianNum(best.date)}</b> ({moodEmoji(best.mood)} {toPersianNum(best.mood)}/۱۰)</div>}
                {worst && <div>سخت‌ترین روز: <b style={{ color: 'var(--text-primary)' }}>{toPersianNum(worst.date)}</b> — برگرد و درباره‌اش بنویس</div>}
                {voiced.length > 0 && <div>روزهای صوت‌دار: <b style={{ color: 'var(--text-primary)' }}>{toPersianNum(voiced.length)}</b> 🎙</div>}
                {noted.length > 2 && avgMoodNoted > 0 && (
                  <div>روزهای نوشته‌شده میانگین خلق‌وخوی {avgMoodSilent > 0 && avgMoodNoted >= avgMoodSilent ? 'بالاتری' : ''} دارند — نوشتن کار می‌کند ✍️</div>
                )}
              </div>
            </Card>
          </div>

          {/* حجم داده‌ها — اندازه‌گیری واقعی + پیشنهاد */}
          <Card style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <SectionLabel>🗄 حجم داده‌های ژورنال</SectionLabel>
              <span style={{ fontSize: 11, fontWeight: 700, color: weightMeta.color }}>
                {weightMeta.icon} {weightMeta.label}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
              <span className="tabular" style={{ fontSize: 24, fontWeight: 800, color: weightMeta.color }}>
                {toPersianNum(fmtBytes(totalBytes))}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>حجم واقعی روی همین دستگاه (تقریبی)</span>
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 2 }}>
              <div>روزهای ثبت‌شده: <b style={{ color: 'var(--text-primary)' }}>{toPersianNum(entries.length)}</b> — متنِ خالص حتی با سال‌ها نوشتن فقط چند صد کیلوبایت است</div>
              <div>ضبط‌های صوتی: <b style={{ color: 'var(--text-primary)' }}>{toPersianNum(voiced.length)}</b> قطعه — {toPersianNum(fmtBytes(audioBytes))}</div>
              {opsAudioBytes != null && opsAudioBytes > 0 && (
                <div>کپیِ دوم در لاگ همگام‌سازی: ≈ {toPersianNum(fmtBytes(opsAudioBytes))} (هر تغییر، نسخه‌ی کامل رکورد را در لاگ نگه می‌دارد)</div>
              )}
            </div>

            {/* پیشنهادها — بسته به وضعیت واقعی */}
            <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-hover)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>💡 پیشنهاد</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.9 }}>
                {weightLevel === 'empty' && (
                  <div>فعلاً بدون ضبط صوتی هستی — حجمِ ژورنال عملاً صفر است. اگر روزی صدای زیاد ثبت کردی، همین‌جا وضعیت را چک کن.</div>
                )}
                {weightLevel !== 'empty' && (
                  <>
                    {audioEntries.length === 0 && (opsAudioBytes ?? 0) > 0 ? (
                      <div>• این حجم از ضبط‌های فعلی نیست — کپی‌های قدیمیِ رکوردهای ژورنال داخل لاگ همگام‌سازی است (هر تغییر، نسخه‌ی کامل رکورد را نگه می‌دارد). روی محتوای روزها اثری ندارد؛ اگر روزی واقعاً سنگین شد، راهِ ساختاری این است که صدا اصلاً وارد payload سینک نشود (فایل جدا + مرجع در رکورد).</div>
                    ) : (
                      <div>• هر دقیقه ضبط ≈ ۲۴۰ کیلوبایت است (کدک ۳۲kbps + ۳۳٪ سربار base64) — ضبط‌ها را زیر ۲ تا ۳ دقیقه نگه دار.</div>
                    )}
                    {(weightLevel === 'medium' || weightLevel === 'heavy') && (
                      <div>• از دکمه‌ی «حذف» کنار هر ضبط در کارت «صوت‌های ثبت‌شده»، صداهای قدیمی را پاک کن — متن‌ها و نمره‌ی آن روز دست‌نخورده می‌مانند.</div>
                    )}
                    {weightLevel === 'heavy' && (
                      <div>• اگر روند ادامه پیدا کند همگام‌سازی کند می‌شود؛ پیشنهاد ساختاری: صدا از payload سینک خارج شود (فایل جدا + فقط مرجع در رکورد) تا هر ضبط یک‌بار ذخیره شود.</div>
                    )}
                  </>
                )}
              </div>
            </div>
          </Card>
        </div>

        {/* ── ستون چپ: تقویم + سوتِ امروز ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card>
            <SectionLabel>📅 تقویم روزها</SectionLabel>
            <MonthCalendar selected={selected} onSelect={setSelected} marks={marks} />
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>
              نقطه‌ی کهربایی = آن روز ثبت دارد · روز آینده قابل ثبت نیست
            </div>
          </Card>

          {/* ضبط صوت سریع — همیشه در دسترس */}
          <Card>
            <SectionLabel>🎙 ضبط صوت امروز</SectionLabel>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.9, marginBottom: 10 }}>
              حال نداری بنویسی؟ دکمه را بزن و حرف بزن — صدای‌ات همین‌جا برای امروز ثبت می‌شود.
            </div>
            <VoiceRecorder
              value={todayEntry?.audio}
              disabled={!ready}
              onChange={async dataUrl => {
                const d = isoToday()
                const existing = byDate.get(d)
                await upsert({
                  id: existing?.id ?? `mood-${d}`,
                  date: d,
                  mood: existing?.mood ?? 5,
                  energy: existing?.energy ?? 5,
                  note: existing?.note ?? '',
                  audio: dataUrl,
                  createdAt: existing?.createdAt ?? Date.now(),
                  updatedAt: Date.now(),
                })
                if (selected === d) setAudio(dataUrl)
              }}
            />
          </Card>
        </div>
      </div>
    </div>
  )
}
