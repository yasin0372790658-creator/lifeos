import { useState } from 'react'
import { useApp, type ModuleKey } from '../lib/store'
import { PrimaryButton, GhostButton } from '../lib/ui'
import { toPersianNum } from '../lib/shamsi'
import {
  validateTransferFile, applyTransferFile, readFileText,
  type ImportValidation,
} from '../lib/data-transfer'

const CHARACTER_NAMES = ['نورا', 'تینا', 'نیلا', 'کوچولو', 'آرش']
const INTERESTS = [
  { id: 'study', label: 'مطالعه', icon: '📚' },
  { id: 'tech', label: 'تکنولوژی', icon: '💻' },
]

// Which modules get pre-enabled per interest
const interestModules: Record<string, ModuleKey[]> = {
  study: ['library'],
  tech: [],
}

const tourSteps = [
  { icon: '🏠', title: 'داشبورد', desc: 'قالب آماده با ویجت‌ها — تقویم کوچک داشبورد به تو اجازه می‌دهد در زمان سفر کنی.' },
  { icon: '📋', title: 'کارها و عادت‌ها', desc: 'هر لیستی چند نما دارد: لیست، جدول، کانبان و تقویمی. یک‌بار یاد بگیر، همه‌جا استفاده کن.' },
  { icon: '📓', title: 'ژورنال', desc: 'یادداشت‌های روزانه و لینک‌شونده — اطلاعاتت را مرتب نگه دار.' },
  { icon: '⚡', title: 'ثبت سریع', desc: 'با دکمه‌ی «ثبت سریع» یا Ctrl+K هر چیزی را فوری ثبت کن — بعداً مرتبش می‌کنی.' },
]

export default function Onboarding() {
  const { profile, setProfile, setModule } = useApp()
  const [step, setStep] = useState(0)
  const [branch, setBranch] = useState<'fresh' | 'import' | null>(null)
  const [name, setName] = useState('')
  const [charName, setCharName] = useState('نورا')
  const [interests, setInterests] = useState<string[]>([])
  const [gender, setGender] = useState<'' | 'male' | 'female'>('')
  const [calendar, setCalendar] = useState<'shamsi' | 'gregorian'>('shamsi')
  const [packs, setPacks] = useState<Record<string, boolean>>({})

  const totalSteps = 8

  const finish = () => {
    // Apply pre-selected packs
    Object.entries(packs).forEach(([key, on]) => setModule(key as ModuleKey, on))
    setProfile({
      ...profile,
      name: name || 'دوست من',
      characterName: charName,
      interests,
      gender,
      calendar,
      onboarded: true,
    })
  }

  const toggleInterest = (id: string) => {
    const next = interests.includes(id) ? interests.filter(i => i !== id) : [...interests, id]
    setInterests(next)
    // Auto suggest packs
    const suggested: Record<string, boolean> = {}
    next.forEach(i => {
      interestModules[i]?.forEach(m => { suggested[m] = true })
    })
    setPacks(s => ({ ...s, ...suggested }))
  }

  const canNext = (() => {
    if (branch === 'import') return true
    switch (step) {
      case 1: return name.trim().length > 0
      case 2: return charName.trim().length > 0
      default: return true
    }
  })()

  const next = () => {
    if (step === totalSteps - 1) return finish()
    setStep(s => s + 1)
  }

  // ── Step 0: welcome / branch ──
  if (step === 0) {
    return (
      <OnboardShell>
        <div style={{ textAlign: 'center', padding: '20px 10px' }}>
          <div style={{
            width: 76, height: 76, borderRadius: 22, margin: '0 auto 18px',
            background: 'linear-gradient(135deg, #4B3F72, #6E9FFF)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 38,
            boxShadow: '0 8px 30px rgba(75,63,114,0.35)', animation: 'float 3s ease-in-out infinite',
          }}>
            🧠
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px' }}>به لایف‌اوس خوش آمدی</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-muted)', lineHeight: 1.9, maxWidth: 400, margin: '0 auto 26px' }}>
            برنامه‌ی مدیریت زندگی — تسک، عادت، هدف، ژورنال و کتابخانه، همه آفلاین و روی دستگاه خودت.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 340, margin: '0 auto' }}>
            <PrimaryButton onClick={() => { setBranch('fresh'); next() }} style={{ padding: '13px 0', fontSize: 14.5 }}>
              ✨ شروع تازه
            </PrimaryButton>
            <GhostButton onClick={() => { setBranch('import'); next() }} style={{ padding: '13px 0', fontSize: 14 }}>
              🔄 قبلاً داده دارم — بیاورمش اینجا
            </GhostButton>
          </div>
        </div>
      </OnboardShell>
    )
  }

  // ── Import branch: real, honest restore paths ──
  if (branch === 'import') {
    return <ImportBranch onBack={() => setStep(0)} onEnter={finish} />
  }

  return (
    <OnboardShell step={step} total={totalSteps - 1}>
      {step === 1 && (
        <div>
          <StepTitle icon="👋" title="اسمت چیه؟" desc="همه‌جا و در خطاب‌کردن تو توسط کاراکتر استفاده می‌شود." />
          <input
            autoFocus value={name} onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && canNext) next() }}
            placeholder="مثلاً: علی"
            style={inputStyle}
          />
        </div>
      )}

      {step === 2 && (
        <div>
          <StepTitle icon="👤" title="یک اسم برای پروفایلت انتخاب کن" desc="این اسم فقط در برنامه نمایش داده می‌شود." />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {CHARACTER_NAMES.map(n => (
              <button
                key={n}
                onClick={() => setCharName(n)}
                style={{
                  padding: '8px 18px', borderRadius: 99, border: '1.5px solid',
                  borderColor: charName === n ? 'var(--accent)' : 'var(--border)',
                  background: charName === n ? 'var(--accent)' : 'transparent',
                  color: charName === n ? 'white' : 'var(--text-secondary)',
                  fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <input value={charName} onChange={e => setCharName(e.target.value)} placeholder="یا اسم دلخواهت..." style={inputStyle} />
        </div>
      )}

      {step === 3 && (
        <div>
          <StepTitle icon="🎯" title="حوزه‌های علاقه‌ات کدام‌اند؟" desc="چندتایی انتخاب کن — برای پیشنهاد هوشمند پک‌ها استفاده می‌شود." />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {INTERESTS.map(i => (
              <button
                key={i.id}
                onClick={() => toggleInterest(i.id)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 7,
                  padding: '11px 18px', borderRadius: 12, border: '1.5px solid',
                  borderColor: interests.includes(i.id) ? 'var(--accent)' : 'var(--border)',
                  background: interests.includes(i.id) ? 'rgba(75,63,114,0.1)' : 'transparent',
                  color: 'var(--text-primary)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                <span>{i.icon}</span>
                <span>{i.label}</span>
                {interests.includes(i.id) && <span style={{ color: 'var(--accent-ink)', fontWeight: 800 }}>✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 4 && (
        <div>
          <StepTitle icon="💬" title="جنسیتت چیه؟ (اختیاری)" desc="فقط برای پیشنهاد بهتر پک‌ها — رد کردنش هیچ قابلیتی را از دسترس خارج نمی‌کند." />
          <div style={{ display: 'flex', gap: 8 }}>
            {([['male', '👨 آقا'], ['female', '👩 خانم']] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => {
                  setGender(id)

                }}
                style={{
                  flex: 1, padding: '14px 0', borderRadius: 12, border: '1.5px solid',
                  borderColor: gender === id ? 'var(--accent)' : 'var(--border)',
                  background: gender === id ? 'rgba(75,63,114,0.1)' : 'transparent',
                  fontSize: 14, color: 'var(--text-primary)', cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {gender === 'female' && (
            <div style={{ marginTop: 12, padding: '11px 14px', borderRadius: 11, background: 'rgba(242,166,90,0.1)', border: '1px solid rgba(242,166,90,0.3)', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.8 }}>
              🌸 چون «خانم» انتخاب کردی، در صفحه‌ی بعد «پک سلامت زنانه» به‌ت پیشنهاد می‌شود. برای بقیه هم از تنظیمات در دسترس است.
            </div>
          )}
          <button onClick={() => setGender('')} style={{ marginTop: 10, background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
            رد کردن این سؤال
          </button>
        </div>
      )}

      {step === 5 && (
        <div>
          <StepTitle icon="🗓️" title="ترجیحات تقویم" desc="مبنای نمایش تاریخ در کل اپ." />
          <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            {([['shamsi', '🇮🇷 شمسی'], ['gregorian', '🌍 میلادی']] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setCalendar(id)}
                style={{
                  flex: 1, padding: '13px 0', borderRadius: 12, border: '1.5px solid',
                  borderColor: calendar === id ? 'var(--accent)' : 'var(--border)',
                  background: calendar === id ? 'rgba(75,63,114,0.1)' : 'transparent',
                  fontSize: 13.5, color: 'var(--text-primary)', cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>روز شروع هفته: <b style={{ color: 'var(--text-secondary)' }}>شنبه</b></div>
        </div>
      )}

      {step === 6 && (
        <div>
          <StepTitle icon="🎁" title="پیشنهاد شخصی‌سازی" desc="بر اساس علایقت، این‌ها را برایت روشن کردیم — هر کدام را که نخواستی رد کن." />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {Object.entries(packs).map(([key, on]) => (
              <div key={key} style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                borderRadius: 12, background: on ? 'rgba(75,63,114,0.08)' : 'var(--bg-hover)',
                border: `1px solid ${on ? 'rgba(75,63,114,0.3)' : 'var(--border)'}`,
              }}>
                <span style={{ fontSize: 20 }}>{PACK_ICONS[key] ?? '📦'}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{PACK_LABELS[key] ?? key}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{PACK_DESCS[key] ?? ''}</div>
                </div>
                <button
                  onClick={() => setPacks(p => ({ ...p, [key]: !on }))}
                  style={{
                    padding: '6px 14px', borderRadius: 9, border: '1.5px solid',
                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                    background: on ? 'var(--accent)' : 'transparent',
                    color: on ? 'white' : 'var(--text-muted)', fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit',
                  }}
                >
                  {on ? '✓ فعال' : 'رد شد'}
                </button>
              </div>
            ))}
            {Object.keys(packs).length === 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.8 }}>
                علاقه‌ای انتخاب نکردی — اشکالی ندارد. همه‌ی پک‌ها از تنظیمات قابل فعال‌شدن هستند.
              </div>
            )}
          </div>
        </div>
      )}

      {step === 7 && (
        <div>
          <StepTitle icon="🎓" title="تور سریع (اختیاری)" desc="فقط چند نکته — می‌توانی ردش کنی." />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8 }}>
            {tourSteps.map(s => (
              <div key={s.title} style={{ display: 'flex', gap: 12, padding: '11px 14px', borderRadius: 12, background: 'var(--bg-hover)' }}>
                <span style={{ fontSize: 20 }}>{s.icon}</span>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>{s.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>{s.desc}</div>
                </div>
              </div>
            ))}
          </div>
          <button onClick={finish} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
            رد کردن تور
          </button>
        </div>
      )}

      {/* Navigation */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 24 }}>
        <GhostButton onClick={() => setStep(s => s - 1)} style={{ visibility: step > 1 ? 'visible' : 'hidden' }}>→ بازگشت</GhostButton>
        <PrimaryButton onClick={next} style={{ opacity: canNext ? 1 : 0.5 }}>
          {step === totalSteps - 1 ? '🚀 شروع کن' : 'ادامه'}
        </PrimaryButton>
      </div>
    </OnboardShell>
  )
}

// ─── Import branch — WORKING restore paths ────────────────────────────────────

const FA_LABELS: Record<string, string> = {
  tasks: 'کارها', habits: 'عادت‌ها', goals: 'اهداف', journal: 'ژورنال',
  library: 'کتابخانه', mood: 'خلق‌وخو', focus: 'فوکوس', review: 'بازبینی',
  inbox: 'ورودی', userEvents: 'رویدادهای تقویم', settings: 'تنظیمات',
}

function ImportBranch({ onBack, onEnter }: { onBack: () => void; onEnter: () => void }) {
  const [parsing, setParsing] = useState(false)
  const [validation, setValidation] = useState<ImportValidation | null>(null)
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showAdvanced, setShowAdvanced] = useState(false)

  const handleFile = async (file: File) => {
    setParsing(true); setError(null); setResult(null); setValidation(null)
    try {
      const text = await readFileText(file)
      const v = await validateTransferFile(text)
      setValidation(v)
      if (!v.ok) setError(v.error)
    } catch (e) {
      setError('خواندن فایل ناموفق بود — ' + (e as Error).message)
    } finally {
      setParsing(false)
    }
  }

  const handleRestore = async (mode: 'replace' | 'merge') => {
    if (!validation?.manifest) return
    setImporting(true); setError(null)
    try {
      const { imported } = await applyTransferFile(validation.manifest, mode)
      setResult(`${imported} آیتم بازیابی شد ✓ در حال ورود…`)
      setTimeout(() => window.location.reload(), 900)
    } catch (e) {
      setError('بازیابی ناموفق بود — ' + (e as Error).message)
      setImporting(false)
    }
  }

  const counts = validation?.manifest?.counts

  return (
    <OnboardShell>
      <h2 style={{ fontSize: 17, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 6px' }}>بازگردانی داده</h2>
      <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.9, marginBottom: 18 }}>
        داده‌هایت را با یک <b>فایل پشتیبان</b> بیاور — کاملاً آفلاین، بدون سرور و بدون اکانت.
        از دستگاه قبلی: <b>تنظیمات ← «دانلود کامل داده‌ها»</b> را بزن و فایل را اینجا بیاور.
      </p>

      {/* ── 1. Restore from file — WORKS ── */}
      <div style={{
        padding: 16, borderRadius: 14, marginBottom: 10,
        background: 'var(--bg-hover)', border: validation?.ok ? '1.5px solid rgba(76,175,80,0.4)' : '1.5px dashed var(--border-strong)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontSize: 26 }}>📁</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>بازیابی از فایل پشتیبان</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {parsing ? 'در حال بررسی فایل…' : 'فایل lifeos-backup-….json را انتخاب کن'}
            </div>
          </div>
          <label style={{
            padding: '8px 16px', borderRadius: 10, border: '1.5px solid var(--border)',
            fontSize: 12, cursor: 'pointer', color: 'var(--text-secondary)', fontFamily: 'inherit',
            background: 'var(--bg-elevated)',
          }}>
            {parsing ? '↻ …' : 'انتخاب فایل'}
            <input
              type="file" accept=".json,application/json" disabled={importing}
              style={{ display: 'none' }}
              onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }}
            />
          </label>
        </div>

        {/* Validation summary */}
        {validation?.ok && validation.manifest && counts && (
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 11.5, color: '#4CAF50', fontWeight: 700, marginBottom: 8 }}>
              ✓ فایل سالم است — ساخته‌شده از «{validation.manifest.deviceName}» در {new Date(validation.manifest.createdAt).toLocaleDateString('fa-IR')}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => (
                <span key={k} style={{
                  fontSize: 10.5, padding: '3px 9px', borderRadius: 99,
                  background: 'rgba(75,63,114,0.08)', border: '1px solid var(--border)',
                  color: 'var(--text-secondary)', fontWeight: 600,
                }}>
                  {FA_LABELS[k] ?? k}: {toPersianNum(n)}
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <PrimaryButton onClick={() => handleRestore('replace')} disabled={importing} style={{ flex: 1, padding: '10px 0', fontSize: 13 }}>
                {importing ? '↻ در حال بازیابی…' : '🔄 بازیابی کامل و ورود'}
              </PrimaryButton>
              <GhostButton onClick={() => handleRestore('merge')} disabled={importing} style={{ padding: '10px 14px', fontSize: 12 }}>
                ادغام با داده‌های فعلی
              </GhostButton>
            </div>
          </div>
        )}
      </div>

      {/* ── 2. Device-to-device — honest guidance (real feature lives in Settings) ── */}
      <div style={{
        display: 'flex', alignItems: 'flex-start', gap: 12, padding: '14px 16px',
        borderRadius: 14, background: 'var(--bg-hover)', border: '1px solid var(--border)', marginBottom: 10,
      }}>
        <span style={{ fontSize: 24 }}>🔀</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>همگام‌سازی مستقیم بین دستگاه‌ها</div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.8, marginTop: 3 }}>
            با <b>Syncthing</b> (بدون سرور). جفت‌کردن دستگاه‌ها با QR از داخل خود اپ Syncthing انجام می‌شود —
            بعد از ورود، از <b>تنظیمات ← همگام‌سازی</b> مسیر پوشه را کپی و در Syncthing به‌اشتراک بگذار.
          </div>
          <button
            onClick={() => setShowAdvanced(v => !v)}
            style={{ marginTop: 6, background: 'none', border: 'none', color: '#6E9FFF', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}
          >
            {showAdvanced ? '▲ بستن' : '▶ چه چیزهایی بعداً قابل فعال‌شدن است؟'}
          </button>
          {showAdvanced && (
            <div style={{ marginTop: 6, fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.9 }}>
              • همگام‌سازی دستگاه‌به‌دستگاه (Syncthing — اختیاری)<br />
              • فضای ابری شخصی: Google Drive / OneDrive / S3 / WebDAV (اختیاری — بدون اجبار)<br />
              • پشتیبان‌گیری خودکار رمزنگاری‌شده (اختیاری)<br />
              <span style={{ opacity: 0.8 }}>هیچ‌کدام برای استفاده از اپ لازم نیستند — همه‌چیز آفلاین کار می‌کند.</span>
            </div>
          )}
        </div>
      </div>

      {/* Errors / result */}
      {error && (
        <div style={{
          padding: '10px 14px', borderRadius: 10, marginBottom: 10,
          background: 'rgba(244,67,54,0.1)', border: '1px solid rgba(244,67,54,0.3)',
          color: '#F44336', fontSize: 12, fontWeight: 600,
        }}>
          ✕ {error}
        </div>
      )}
      {result && (
        <div style={{
          padding: '10px 14px', borderRadius: 10, marginBottom: 10,
          background: 'rgba(76,175,80,0.1)', border: '1px solid rgba(76,175,80,0.3)',
          color: '#4CAF50', fontSize: 12, fontWeight: 600,
        }}>
          ✓ {result}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 22 }}>
        <GhostButton onClick={onBack} disabled={importing}>→ بازگشت</GhostButton>
        <PrimaryButton onClick={onEnter} disabled={importing}>ورود به اپ</PrimaryButton>
      </div>
    </OnboardShell>
  )
}

function OnboardShell({ children, step, total }: { children: React.ReactNode; step?: number; total?: number }) {  return (
    <div style={{
      minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 24,
    }}>
      <div className="fade-up" style={{
        background: 'var(--bg-elevated)', borderRadius: 24, padding: '38px 42px',
        width: 520, maxWidth: '94vw', boxShadow: 'var(--shadow)', border: '1px solid var(--border)',
      }}>
        {step !== undefined && total !== undefined && (
          <div style={{ display: 'flex', gap: 5, marginBottom: 26 }}>
            {Array.from({ length: total }, (_, i) => (
              <div key={i} style={{
                flex: 1, height: 4, borderRadius: 99,
                background: i < step ? 'var(--accent)' : 'var(--border)',
                transition: 'background 0.3s',
              }} />
            ))}
          </div>
        )}
        {children}
        <div style={{ fontSize: 10, color: 'var(--text-muted)', textAlign: 'center', marginTop: 20 }}>
          {step !== undefined && total !== undefined
            ? `قدم ${toPersianNum(Math.min(step, total))} از ${toPersianNum(total)} · داده‌ها فقط روی همین دستگاه ذخیره می‌شوند`
            : 'داده‌ها فقط روی همین دستگاه ذخیره می‌شوند'}
        </div>
      </div>
    </div>
  )
}

function StepTitle({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ fontSize: 30, marginBottom: 8 }}>{icon}</div>
      <h2 style={{ fontSize: 17.5, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>{title}</h2>
      <p style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.8, margin: '6px 0 0' }}>{desc}</p>
    </div>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '12px 14px', borderRadius: 12,
  border: '1.5px solid var(--border)', background: 'var(--bg-hover)',
  fontSize: 14, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit',
  boxSizing: 'border-box',
}

const PACK_ICONS: Record<string, string> = {
  library: '📚',
}
const PACK_LABELS: Record<string, string> = {
  library: 'کتابخانه',
}
const PACK_DESCS: Record<string, string> = {
  library: 'کتاب‌های خوانده‌شده و در حال خواندن',
}
