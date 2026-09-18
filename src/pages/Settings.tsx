import { useState } from 'react'
import { PageHeader, Card, SectionLabel, Toggle, PrimaryButton, GhostButton } from '../lib/ui'
import ThemeToggle from '../components/ThemeToggle'
import { useApp, MODULE_LABELS, defaultSettings, type ModuleKey, type Settings as SettingsType } from '../lib/store'
import { SyncSection } from './SyncSettings'
import { toPersianNum as toFaNum } from '../lib/shamsi'
import { loadQualityColors, saveQualityColors } from '../lib/habits-v2/bridge'
import { useClockSettings } from '../components/clock/clockSettings'
import { CLOCK_STYLES, CLOCK_STYLE_IDS } from '../components/clock/clockStyles'
import { useTimeFormat } from '../lib/time/useTimeFormat'
import {
  downloadFullBackup, validateTransferFile, applyTransferFile, readFileText,
  exportToString, type ImportValidation, type TransferManifest,
} from '../lib/data-transfer'

const ACCENTS = ['#4B3F72', '#6E9FFF', '#F2A65A', '#C07430', '#2E7D5B', '#B0486B']

// ─── رنگ‌های کیفیت عادت‌ها (habits v2 §10) ────────────────────────────────

function QualityColorsSection() {
  const [colors, setColors] = useState(loadQualityColors)
  const change = (q: 'complete' | 'incomplete' | 'emergency', v: string) => {
    const next = { ...colors, [q]: v }
    setColors(next)
    saveQualityColors(next)
  }
  return (
    <Card>
      <SectionLabel>🎨 رنگ‌های کیفیت عادت‌ها</SectionLabel>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.8, marginBottom: 10 }}>
        رنگ پیش‌فرض برای حالت‌های ثبت روزانه‌ی عادت‌ها (کامل/ناقص/اضطراری).
        برای هر عادت به‌صورت جداگانه هم می‌توان از صفحه‌ی ویرایش عادت override کرد.
      </div>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
        {([['complete', 'کامل'], ['incomplete', 'ناقص'], ['emergency', 'اضطراری']] as const).map(([q, label]) => (
          <label key={q} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--text-primary)' }}>
            <input
              type="color"
              value={colors[q]}
              onChange={e => change(q, e.target.value)}
              style={{ width: 34, height: 26, border: 'none', background: 'none', cursor: 'pointer', padding: 0 }}
            />
            {label}
          </label>
        ))}
      </div>
    </Card>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)',
  borderRadius: 9, padding: '8px 11px', fontSize: 11.5, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
}

export default function Settings() {
  const { settings, updateSettings, setModule, profile, setProfile, dark } = useApp()
  const [exported, setExported] = useState(false)
  const [imported, setImported] = useState(false)

  // ── Full data backup/restore state ──
  const [fullBackupBusy, setFullBackupBusy] = useState(false)
  const [fullBackupMsg, setFullBackupMsg] = useState<string | null>(null)
  const [pendingImport, setPendingImport] = useState<ImportValidation | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [confirmText, setConfirmText] = useState('')

  const handleFullBackup = async () => {
    setFullBackupBusy(true); setFullBackupMsg(null)
    try {
      const { fileName } = await downloadFullBackup()
      setFullBackupMsg(`✓ ${fileName} دانلود شد — این فایل را برای انتقال به دستگاه دیگر نگه دار`)
    } catch (e) {
      setFullBackupMsg('✕ ' + (e as Error).message)
    } finally {
      setFullBackupBusy(false)
    }
  }

  const handleImportFile = async (file: File) => {
    setImportError(null); setPendingImport(null)
    try {
      const text = await readFileText(file)
      const v = await validateTransferFile(text)
      if (!v.ok) { setImportError(v.error || 'فایل معتبر نیست'); return }
      // §76 — قبل از تعویض، همیشه یک پشتیبان اضطراری از وضعیت فعلی دانلود کن
      await exportToString().then(json => {
        const blob = new Blob([json], { type: 'application/json' })
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = `lifeos-emergency-before-import-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      })
      setPendingImport(v)
    } catch (e) {
      setImportError('خواندن فایل ناموفق بود — ' + (e as Error).message)
    }
  }

  const handleApplyImport = async () => {
    if (!pendingImport?.manifest) return
    setImportBusy(true); setImportError(null)
    try {
      const { imported } = await applyTransferFile(pendingImport.manifest, 'merge')
      setFullBackupMsg(`✓ ${imported} آیتم بازیابی شد — صفحه رفرش می‌شود…`)
      setPendingImport(null)
      setConfirmText('')
      setTimeout(() => window.location.reload(), 1000)
    } catch (e) {
      setImportError('بازیابی ناموفق بود — ' + (e as Error).message)
      setImportBusy(false)
    }
  }


  const exportSetup = () => {
    const setup = {
      app: 'life-os', version: 1,
      theme: settings.theme, font: settings.font, accent: settings.accent,
      density: settings.density, calendar: settings.calendar,
      weekStart: settings.weekStart, reminderTone: settings.reminderTone,
      modules: settings.modules,
      sidebarOrder: ['dashboard', 'tasks', 'habits', 'goals', 'settings'],
    }
    const blob = new Blob([JSON.stringify(setup, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'life-os-setup.json'; a.click()
    URL.revokeObjectURL(url)
    setExported(true)
    setTimeout(() => setExported(false), 2500)
  }

  const importSetup = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result)) as Partial<SettingsType>
        updateSettings({
          theme: data.theme ?? defaultSettings.theme,
          font: data.font ?? defaultSettings.font,
          accent: data.accent ?? defaultSettings.accent,
          density: data.density ?? defaultSettings.density,
          calendar: data.calendar ?? defaultSettings.calendar,
          weekStart: data.weekStart ?? defaultSettings.weekStart,
          reminderTone: data.reminderTone ?? defaultSettings.reminderTone,
        })
        if (data.modules) {
          (Object.keys(data.modules) as ModuleKey[]).forEach(k => setModule(k, !!data.modules?.[k]))
        }
        setImported(true)
        setTimeout(() => setImported(false), 2500)
      } catch { alert('فایل معتبر نیست') }
    }
    reader.readAsText(file)
  }

  return (
    <div style={{ padding: 'var(--page-pad) var(--page-pad) 48px', minHeight: '100%' }}>
      <PageHeader
        title="تنظیمات"
        subtitle="همه‌چیز قابل تغییر است — و همه‌چیز فقط روی همین دستگاه ذخیره می‌شود"
        actions={
          <GhostButton onClick={exportSetup}>
            {exported ? '✓ دانلود شد' : '⬇ خروجی قالب من'}
          </GhostButton>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        {/* ── Modules ── */}
        <Card>
          <SectionLabel>🧩 ماژول‌ها</SectionLabel>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {(Object.keys(MODULE_LABELS) as ModuleKey[]).map(key => {
              const m = MODULE_LABELS[key]
              return (
                <div key={key} style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: '8px 6px', borderBottom: '1px solid var(--border)',
                }}>
                  <span style={{ fontSize: 17, width: 24, textAlign: 'center' }}>{m.icon}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{m.label}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{m.desc}</div>
                  </div>
                  <span style={{
                    fontSize: 9.5, fontWeight: 700, borderRadius: 99, padding: '3px 10px',
                    background: settings.modules[key] ? 'rgba(46,125,91,0.14)' : 'var(--bg-hover)',
                    color: settings.modules[key] ? '#2E7D5B' : 'var(--text-muted)',
                    border: `1px solid ${settings.modules[key] ? 'rgba(46,125,91,0.35)' : 'var(--border)'}`,
                    whiteSpace: 'nowrap',
                  }}>
                    {settings.modules[key] ? '✓ روشن' : '○ خاموش'}
                  </span>
                  <Toggle on={settings.modules[key]} onChange={v => setModule(key, v)} size="sm" />
                </div>
              )
            })}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.7 }}>
            ماژول‌های خاموش هیچ اثری روی سبکی اپ ندارند؛ فقط از منوها و پک‌ها پنهان می‌شوند.
          </div>
        </Card>

        {/* ── Appearance & Behavior ── */}
        <Card>
          <SectionLabel>⚙️ ظاهر و رفتار</SectionLabel>
          <SettingRow label="شروع هفته">
            <select value={settings.weekStart} onChange={e => updateSettings({ weekStart: e.target.value as SettingsType['weekStart'] })} style={selectStyle}>
              <option value="saturday">شنبه — تقویم شمسی</option>
              <option value="monday">دوشنبه — تقویم میلادی</option>
              <option value="sunday">یکشنبه</option>
            </select>
          </SettingRow>
          <SettingRow label="حالت رنگ">
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {/* سوییچ انیمیشنی روز/شب — در حالت «خودکار» موقعیتِ فعلیِ واقعی را نشان می‌دهد */}
              <ThemeToggle dark={dark} onToggle={light => updateSettings({ theme: light ? 'light' : 'dark' })} />
              <button
                onClick={() => updateSettings({ theme: 'auto' })}
                title="خودکار — با تم سیستم‌عامل"
                style={{
                  padding: '6px 12px', borderRadius: 9, border: '1.5px solid',
                  borderColor: settings.theme === 'auto' ? '#4B3F72' : 'var(--border)',
                  background: settings.theme === 'auto' ? '#4B3F72' : 'transparent',
                  color: settings.theme === 'auto' ? 'white' : 'var(--text-secondary)',
                  fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit',
                  whiteSpace: 'nowrap',
                }}
              >🔄 خودکار</button>
            </div>
          </SettingRow>
          <SettingRow label="رنگ اصلی">
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {ACCENTS.map(c => (
                <div key={c} onClick={() => updateSettings({ accent: c })} style={{
                  width: 22, height: 22, borderRadius: '50%', cursor: 'pointer', background: c,
                  border: settings.accent === c ? '3px solid var(--border-strong)' : '2px solid transparent',
                  boxShadow: settings.accent === c ? `0 0 0 2px ${c}55` : 'none', transition: 'all 0.15s',
                }} />
              ))}
              <label title="انتخاب رنگ دلخواه" style={{
                width: 22, height: 22, borderRadius: '50%', cursor: 'pointer',
                background: 'conic-gradient(#F44336, #FF9800, #FFEB3B, #4CAF50, #2196F3, #9C27B0, #F44336)',
                border: '2px solid var(--border)', position: 'relative',
              }}>
                <input type="color" value={settings.accent}
                  onChange={e => updateSettings({ accent: e.target.value })}
                  style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
              </label>
              {settings.accent && !ACCENTS.includes(settings.accent) && (
                <span style={{ width: 22, height: 22, borderRadius: '50%', background: settings.accent,
                  border: '3px solid var(--border-strong)', boxShadow: `0 0 0 2px ${settings.accent}55` }} />
              )}
            </div>
          </SettingRow>
          <SettingRow label="تقویم پیش‌فرض">
            <select value={settings.calendar} onChange={e => updateSettings({ calendar: e.target.value as SettingsType['calendar'] })} style={selectStyle}>
              <option value="shamsi">شمسی</option>
              <option value="gregorian">میلادی</option>
            </select>
          </SettingRow>
          <SettingRow label="تقویم بخش کارها">
            <select value={settings.tasksCalendarType ?? 'shamsi'} onChange={e => updateSettings({ tasksCalendarType: e.target.value as SettingsType['tasksCalendarType'] })} style={selectStyle}>
              <option value="shamsi">شمسی</option>
              <option value="gregorian">میلادی</option>
              <option value="qamari">قمری</option>
            </select>
          </SettingRow>
          <SettingRow label="نمایش ساعت">
            <select value={settings.timeFormat ?? '24h'} onChange={e => updateSettings({ timeFormat: e.target.value as SettingsType['timeFormat'] })} style={selectStyle}>
              <option value="24h">۲۴ساعته — ۱۴:۳۰</option>
              <option value="12h">۱۲ساعته — ۰۲:۳۰ ب.ظ</option>
            </select>
          </SettingRow>
        </Card>

        {/* ── رنگ‌های کیفیت عادت‌ها (§10 — global) ── */}
        <QualityColorsSection />

        {/* ── ویجت ساعت — تنظیمات اختصاصی ── */}
        <ClockSettingsSection />

        {/* ── Full data backup / device transfer (§76 — WORKING) ── */}
        <Card>
          <SectionLabel>📤 پشتیبان کامل و انتقال بین دستگاه‌ها</SectionLabel>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.9, marginBottom: 12 }}>
            <b>همه‌ی داده‌هایت</b> (کارها، عادت‌ها، اهداف، ژورنال، کتابخانه، ورودی، رویدادهای تقویم و تنظیمات)
            در یک فایل JSON دانلود می‌شود — بدون سرور و بدون اکانت. فایل را با USB/کلاود به دستگاه دیگر ببر و
            در همان‌جا از همین بخش وارد کن. <b>رمزها و توکن‌ها هرگز داخل فایل نمی‌آیند.</b>
          </div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
            <PrimaryButton onClick={handleFullBackup} disabled={fullBackupBusy} style={{ flex: 1 }}>
              {fullBackupBusy ? '↻ در حال آماده‌سازی…' : '⬇ دانلود کامل داده‌ها'}
            </PrimaryButton>
            <label style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'transparent', border: '1.5px solid var(--border)', borderRadius: 12,
              padding: '10px 0', fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer',
            }}>
              ⬆ بازیابی از فایل
              <input type="file" accept=".json,application/json" style={{ display: 'none' }}
                onChange={e => { const f = e.target.files?.[0]; if (f) handleImportFile(f); e.target.value = '' }} />
            </label>
          </div>
          {fullBackupMsg && (
            <div style={{ fontSize: 11.5, color: '#4CAF50', fontWeight: 600, marginBottom: 8 }}>{fullBackupMsg}</div>
          )}
          {importError && (
            <div style={{ fontSize: 11.5, color: '#F44336', fontWeight: 600, marginBottom: 8 }}>✕ {importError}</div>
          )}
          {pendingImport?.ok && pendingImport.manifest && (
            <div style={{ padding: 12, borderRadius: 10, background: 'rgba(255,152,0,0.08)', border: '1px solid rgba(255,152,0,0.3)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                فایل آماده: {pendingImport.totalItems > 0 ? `${toFaNum(pendingImport.totalItems)} آیتم` : 'بدون آیتم داده'}
                {' '}از «{pendingImport.manifest.deviceName}»
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7, marginBottom: 8 }}>
                ⚠ ادغام، رکوردهای همنام (همان ID) را جایگزین می‌کند و بقیه را نگه می‌دارد.
                یک پشتیبان اضطراری از وضعیت فعلی هم دانلود شد — اگر پشیمان شدی می‌توانی برگردی.
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
                برای تأیید، <b style={{ color: 'var(--text-primary)' }}>ادغام</b> را تایپ کن:{' '}
                <input
                  value={confirmText} onChange={e => setConfirmText(e.target.value)}
                  style={{ ...selectStyle, width: 110, padding: '4px 10px' }}
                  placeholder="ادغام"
                />
              </div>
              <PrimaryButton
                onClick={handleApplyImport}
                disabled={importBusy || confirmText.trim() !== 'ادغام'}
                style={{ padding: '8px 18px', fontSize: 12 }}
              >
                {importBusy ? '↻ در حال بازیابی…' : '✓ تأیید و بازیابی'}
              </PrimaryButton>
            </div>
          )}
        </Card>

        {/* ── Export / Import setup ── */}
        <Card>
          <SectionLabel>📦 خروجی / ورودی قالب شخصی</SectionLabel>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.9, marginBottom: 14 }}>
            فقط <b>ظاهر و چیدمان</b>ت — تم، رنگ، فونت، ماژول‌های فعال — در یک فایل جدا دانلود می‌شود.
            <br />
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              بدون هیچ داده‌ی شخصی (تسک، یادداشت، عادت). مثل فرق بین «ظاهر خانه» و «وسایل داخلش».
            </span>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <PrimaryButton onClick={exportSetup} style={{ flex: 1 }}>
              {exported ? '✓ دانلود شد' : '⬇ دانلود قالب من'}
            </PrimaryButton>
            <label style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'transparent', border: '1.5px solid var(--border)', borderRadius: 12,
              padding: '10px 0', fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer',
            }}>
              {imported ? '✓ اعمال شد' : '⬆ ورود قالب'}
              <input type="file" accept=".json" style={{ display: 'none' }}
                onChange={e => { const f = e.target.files?.[0]; if (f) importSetup(f); e.target.value = '' }} />
            </label>
          </div>

          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>پروفایل</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={profile.name} onChange={e => setProfile({ ...profile, name: e.target.value })}
                placeholder="نام" style={{ ...selectStyle, flex: 1 }} />
              <input value={profile.characterName} onChange={e => setProfile({ ...profile, characterName: e.target.value })}
                placeholder="نام کاراکتر" style={{ ...selectStyle, flex: 1 }} />
            </div>

          </div>
        </Card>
      </div>

      {/* ── Sync & Cloud Backup — full section (device sync, relay, providers) ── */}
      <div style={{ marginTop: 16 }}>
        <SyncSection />
      </div>
    </div>
  )
}

// ── ویجت ساعت — بخش اختصاصی تنظیمات ─────────────────────────────────────────
// گزینه‌های خودِ ساعت: سبک پس‌زمینه، تم، ثانیه، تاریخ، نوارهای سال و فرمت ۱۲/۲۴.
// صحنه‌ی آسمان/هواشناسی/انیمیشن حذف شده‌اند — ویجت ساده و سریع است.
function ClockSettingsSection() {
  const [cfg, setCfg] = useClockSettings()
  const { format: appFormat } = useTimeFormat()
  return (
    <Card>
      <SectionLabel>🕐 ویجت ساعت</SectionLabel>
      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 6, lineHeight: 1.7 }}>
        تنظیمات ویجت ساعتِ داشبورد — بلافاصله اعمال می‌شود.
      </div>

      <SettingRow label="پس‌زمینه">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {CLOCK_STYLE_IDS.map(id => {
            const s = CLOCK_STYLES[id]
            const active = (cfg.clockStyle ?? 'classic') === id
            return (
              <button key={id} title={s.label} onClick={() => setCfg({ clockStyle: id })} style={{
                width: 52, height: 38, borderRadius: 10, cursor: 'pointer', position: 'relative',
                border: active ? '2px solid #6E9FFF' : '1.5px solid var(--border)',
                background: s.swatch, backgroundSize: 'cover',
                boxShadow: active ? '0 0 0 3px rgba(110,159,255,0.18)' : 'none',
                transition: 'box-shadow 0.15s', padding: 0,
              }}>
                <span style={{
                  position: 'absolute', inset: 0, display: 'flex', alignItems: 'flex-end',
                  justifyContent: 'center', paddingBottom: 2,
                }}>
                  <span style={{
                    fontSize: 8.5, fontWeight: active ? 700 : 400, color: 'rgba(255,255,255,0.92)',
                    textShadow: '0 1px 3px rgba(0,0,0,0.8)', lineHeight: 1,
                  }}>{s.label}</span>
                </span>
              </button>
            )
          })}
        </div>
      </SettingRow>

      <SettingRow label="تم">
        <div style={{ display: 'flex', gap: 6 }}>
          {([['digital', 'دیجیتال'], ['analog', 'آنالوگ']] as const).map(([id, label]) => (
            <button key={id} onClick={() => setCfg({ theme: id })} style={{
              padding: '6px 14px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 11.5, fontWeight: 600, border: '1.5px solid',
              borderColor: cfg.theme === id ? '#4B3F72' : 'var(--border)',
              background: cfg.theme === id ? '#4B3F72' : 'transparent',
              color: cfg.theme === id ? 'white' : 'var(--text-secondary)',
            }}>{label}</button>
          ))}
        </div>
      </SettingRow>

      <SettingRow label="ثانیه">
        <Toggle on={cfg.showSeconds} onChange={v => setCfg({ showSeconds: v })} size="sm" />
      </SettingRow>

      <SettingRow label="نمایش تاریخ">
        <Toggle on={cfg.showDate} onChange={v => setCfg({ showDate: v })} size="sm" />
      </SettingRow>

      <SettingRow label="نوار سال شمسی">
        <Toggle on={cfg.showShamsiBar} onChange={v => setCfg({ showShamsiBar: v })} size="sm" />
      </SettingRow>

      <SettingRow label="نوار سال میلادی">
        <Toggle on={cfg.showGregorianBar} onChange={v => setCfg({ showGregorianBar: v })} size="sm" />
      </SettingRow>

      <SettingRow label="فرمت ساعت">
        <div style={{ display: 'flex', gap: 6 }}>
          {([['system', `سیستم (${appFormat === '12h' ? '۱۲ساعته' : '۲۴ساعته'})`], ['12h', '۱۲ساعته'], ['24h', '۲۴ساعته']] as const).map(([id, label]) => (
            <button key={id} onClick={() => setCfg({ timeFormat: id })} style={{
              padding: '6px 12px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 11.5, fontWeight: 600, border: '1.5px solid',
              borderColor: (cfg.timeFormat ?? 'system') === id ? '#4B3F72' : 'var(--border)',
              background: (cfg.timeFormat ?? 'system') === id ? '#4B3F72' : 'transparent',
              color: (cfg.timeFormat ?? 'system') === id ? 'white' : 'var(--text-secondary)',
            }}>{label}</button>
          ))}
        </div>
      </SettingRow>
    </Card>
  )
}

function SettingRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '9px 0', borderBottom: '1px solid var(--border)', gap: 12,
    }}>
      <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{label}</span>
      <div style={{ flexShrink: 0 }}>{children}</div>
    </div>
  )
}

const selectStyle: React.CSSProperties = {
  padding: '7px 12px', borderRadius: 9, border: '1px solid var(--border)',
  background: 'var(--bg-hover)', fontSize: 12, color: 'var(--text-secondary)',
  fontFamily: 'inherit', cursor: 'pointer', outline: 'none',
}
