// ═══════════════════════════════════════════════════════════════════════════════
// Cloud Setup Wizard — Step-by-step wizard for connecting cloud providers.
// ═══════════════════════════════════════════════════════════════════════════════

import { useState } from 'react'
import {
  PROVIDERS, getProviderById, saveCredential, hasCredential,
  type ProviderMetadata, type StoredCredential,
} from '../lib/cloud'
import { S3CloudProvider } from '../lib/cloud/s3-provider'
import { WebDavProvider } from '../lib/cloud/webdav-provider'
import { GoogleDriveProvider } from '../lib/cloud/google-drive-provider'
import { OneDriveProvider } from '../lib/cloud/onedrive-provider'
import { isElectron } from '../lib/electron-bridge'
import type { CloudStorageProvider } from '../lib/cloud/providers'

type WizardStep = 'select' | 'info' | 'config' | 'test' | 'success'

const cardStyle: React.CSSProperties = {
  background: 'var(--bg-elevated)', borderRadius: 16, padding: '20px 24px',
  boxShadow: 'var(--shadow)', border: '1px solid var(--border)', marginBottom: 16,
}

const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg)', border: '1px solid var(--border)',
  borderRadius: 9, padding: '10px 12px', fontSize: 12, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
}

const btnStyle: React.CSSProperties = {
  padding: '10px 20px', borderRadius: 10, border: 'none', cursor: 'pointer',
  fontSize: 13, fontWeight: 600, fontFamily: 'inherit', transition: 'all 0.15s',
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { bg: string; text: string; label: string }> = {
    supported: { bg: 'rgba(76,175,80,0.12)', text: '#4CAF50', label: 'پشتیبانی کامل' },
    beta: { bg: 'rgba(33,150,243,0.12)', text: '#2196F3', label: 'بتا' },
    limited: { bg: 'rgba(255,152,0,0.12)', text: '#FF9800', label: 'محدود' },
    unavailable: { bg: 'rgba(158,158,158,0.12)', text: '#9E9E9E', label: 'غیرفعال' },
  }
  const s = map[status] || map.unavailable
  return (
    <span style={{
      fontSize: 10, padding: '2px 8px', borderRadius: 99,
      background: s.bg, color: s.text, fontWeight: 600,
    }}>{s.label}</span>
  )
}

export default function CloudSetup({ onDone }: { onDone?: () => void }) {
  const [step, setStep] = useState<WizardStep>('select')
  const [selected, setSelected] = useState<ProviderMetadata | null>(null)
  const [config, setConfig] = useState<Record<string, string>>({})
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [oauthBusy, setOauthBusy] = useState(false)
  const [label, setLabel] = useState('')
  const [showFieldHelp, setShowFieldHelp] = useState(false) // «از کجا بگیرم؟» (spec §14/22)

  // Only providers with real implementations are listed here
  const IMPLEMENTED = ['s3', 'parspack', 'liara', 'arvancloud', 'webdav', 'google-drive', 'onedrive']

  const getProvider = (id: string): CloudStorageProvider | null => {
    if (['s3', 'parspack', 'liara', 'arvancloud'].includes(id)) return new S3CloudProvider(id)
    if (id === 'webdav') return new WebDavProvider()
    if (id === 'google-drive') return new GoogleDriveProvider()
    if (id === 'onedrive') return new OneDriveProvider()
    return null
  }

  const handleSelect = (meta: ProviderMetadata) => {
    setSelected(meta)
    setLabel(meta.name)
    setConfig({})
    setTestResult(null)
    // Pre-fill defaults for S3 providers
    if (meta.id === 'parspack') {
      setConfig({ endpoint: 'https://s3.parspack.net', region: 'tehran' })
    } else if (meta.id === 'liara') {
      setConfig({ endpoint: 'https://storage.iran.liara.space', region: 'default' })
    } else if (meta.id === 'arvancloud') {
      setConfig({ endpoint: 'https://ir-thr-at1.arvanstorage.ir', region: 'ir-thr-at1' })
    }
    setStep('info')
  }

  const handleTest = async () => {
    if (!selected) return
    setTesting(true)
    setTestResult(null)
    try {
      const provider = getProvider(selected.id)
      if (!provider) {
        setTestResult({ ok: false, msg: 'این Provider هنوز پیاده‌سازی نشده.' })
        return
      }
      const result = await provider.testConnection(config)
      setTestResult({ ok: result.ok, msg: result.message })
    } catch (e) {
      setTestResult({ ok: false, msg: (e as Error).message })
    } finally {
      setTesting(false)
    }
  }

  /**
   * OAuth one-click connect: browser login → tokens stored securely →
   * connection test → credential saved. Tokens never enter the credential
   * JSON — only the clientId does (tokens live in the encrypted token store).
   */
  const handleOAuthConnect = async () => {
    if (!selected) return
    const provider = getProvider(selected.id)
    if (!provider) return
    if (!isElectron || !window.electronAPI) {
      setTestResult({ ok: false, msg: 'ورود ابری فقط در نسخه‌ی دسکتاپ (Electron) در دسترس است.' })
      return
    }
    setOauthBusy(true)
    setTestResult(null)
    try {
      const clientId = config.clientId?.trim()
      if (!clientId) {
        setTestResult({ ok: false, msg: 'ابتدا Client ID را وارد کنید.' })
        return
      }
      if (selected.id === 'google-drive') {
        await (provider as GoogleDriveProvider).oauthLogin(clientId)
      } else if (selected.id === 'onedrive') {
        await (provider as OneDriveProvider).oauthLogin(clientId)
      } else {
        setTestResult({ ok: false, msg: 'این Provider از OAuth پشتیبانی نمی‌کند.' })
        return
      }
      // Test the pipeline with the fresh tokens
      const result = await provider.testConnection({})
      setTestResult({ ok: result.ok, msg: result.message })
      if (result.ok) {
        // Only the clientId is persisted as credential — tokens live encrypted
        await saveCredential(selected.id, label || selected.name, { clientId }, [], true)
        setStep('success')
      }
    } catch (e) {
      setTestResult({ ok: false, msg: (e as Error).message })
    } finally {
      setOauthBusy(false)
    }
  }

  const handleConnect = async () => {
    if (!selected) return
    setConnecting(true)
    try {
      await saveCredential(selected.id, label || selected.name, config, selected.sensitiveFields, true)
      setStep('success')
    } catch (e) {
      setTestResult({ ok: false, msg: (e as Error).message })    } finally {
      setConnecting(false)
    }
  }

  // ── Step: Select Provider ──
  if (step === 'select') {
    const iranian = PROVIDERS.filter(p => p.id === 'parspack' || p.id === 'liara' || p.id === 'arvancloud')
    const international = PROVIDERS.filter(p => !iranian.includes(p))

    return (
      <div style={{ padding: '28px 36px 48px', maxWidth: 700 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 6px' }}>
          ☁️ افزودن فضای ابری
        </h1>
        <p style={{ margin: '0 0 24px', color: 'var(--text-muted)', fontSize: 13 }}>
          یک سرویس ذخیره‌سازی ابری برای پشتیبان‌گیری انتخاب کنید
        </p>

        {/* Recommended */}
        <div style={{ ...cardStyle, border: '1.5px solid rgba(76,175,80,0.3)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#4CAF50', marginBottom: 12 }}>⭐ پیشنهادی</div>
          {international.filter(p => p.supportStatus === 'supported').slice(0, 3).map(p => (
            <ProviderCard key={p.id} provider={p} onClick={() => handleSelect(p)} connected={hasCredential(p.id)} />
          ))}
        </div>

        {/* International */}
        <div style={cardStyle}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>
            🌍 بین‌المللی
          </div>
          {international.filter(p => p.supportStatus !== 'supported').map(p => (
            <ProviderCard key={p.id} provider={p} onClick={() => handleSelect(p)} connected={hasCredential(p.id)} />
          ))}
        </div>

        {/* Iranian */}
        <div style={cardStyle}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>
            🇮🇷 ایرانی
          </div>
          {iranian.map(p => (
            <ProviderCard key={p.id} provider={p} onClick={() => handleSelect(p)} connected={hasCredential(p.id)} />
          ))}
        </div>
      </div>
    )
  }

  // ── Step: Provider Info ──
  if (step === 'info' && selected) {
    return (
      <div style={{ padding: '28px 36px 48px', maxWidth: 600 }}>
        <button onClick={() => setStep('select')} style={{ ...btnStyle, background: 'var(--bg-hover)', color: 'var(--text-secondary)', marginBottom: 16 }}>
          ← بازگشت
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <span style={{ fontSize: 32 }}>{selected.icon}</span>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>{selected.name}</h1>
            <StatusBadge status={selected.supportStatus} />
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>این چیست؟</div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.7 }}>{selected.whatIsIt}</p>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>فضای رایگان</div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-primary)' }}>
            {selected.freeStorageInfo}
            <span style={{ fontSize: 10, color: 'var(--text-muted)', marginRight: 6 }}>(تأیید: {selected.freeStorageLastVerified})</span>
          </p>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>نوع احراز هویت</div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-primary)' }}>
            {selected.authenticationType === 'oauth' ? 'OAuth — رمز عبور شما هرگز خواسته نمی‌شود' :
             selected.authenticationType === 'apikey' ? 'API Key — کلید دسترسی اختصاصی' :
             selected.authenticationType === 'login' ? 'ورود با ایمیل و رمز' : 'WebDAV'}
          </p>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>حریم خصوصی</div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.7 }}>
            تمام Backupها قبل از آپلود رمزنگاری می‌شوند. {selected.name} فقط فایل‌های رمزنگاری‌شده را می‌بیند.
          </p>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>مراحل اتصال</div>
          {selected.setupInstructions.map((step, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, marginBottom: 8, fontSize: 12, color: 'var(--text-primary)' }}>
              <span style={{ color: 'var(--accent-ink)', fontWeight: 700, minWidth: 20 }}>{i + 1}.</span>
              <span>{step}</span>
            </div>
          ))}
        </div>

        <button onClick={() => setStep('config')} style={{ ...btnStyle, background: '#4B3F72', color: 'white', width: '100%' }}>
          ادامه →
        </button>
      </div>
    )
  }

  // ── Step: Configuration ──
  if (step === 'config' && selected) {
    const allFields = [...selected.requiredFields, ...selected.optionalFields]
    const hasFields = allFields.length > 0

    return (
      <div style={{ padding: '28px 36px 48px', maxWidth: 600 }}>
        <button onClick={() => setStep('info')} style={{ ...btnStyle, background: 'var(--bg-hover)', color: 'var(--text-secondary)', marginBottom: 16 }}>
          ← بازگشت
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <span style={{ fontSize: 28 }}>{selected.icon}</span>
          <h1 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>اتصال به {selected.name}</h1>
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 12 }}>نام اتصال</div>
          <input
            value={label}
            onChange={e => setLabel(e.target.value)}
            style={inputStyle}
            placeholder={`مثلاً ${selected.name} اصلی`}
          />
        </div>

        {hasFields && (        <div style={cardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)' }}>
              اطلاعات اتصال
            </div>
            {selected.requiredFields.length > 0 && (
              <button
                onClick={() => setShowFieldHelp(v => !v)}
                style={{
                  background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  fontSize: 11, color: '#6E9FFF', fontWeight: 600,
                }}
              >
                {showFieldHelp ? '▲ بستن راهنما' : '❓ این اطلاعات را از کجا بگیرم؟'}
              </button>
            )}
          </div>
          {showFieldHelp && (
            <div style={{
              padding: '10px 14px', borderRadius: 10, marginBottom: 14,
              background: 'rgba(110,159,255,0.08)', border: '1px solid rgba(110,159,255,0.2)',
            }}>
              {selected.setupInstructions.map((s, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, fontSize: 11, color: 'var(--text-secondary)', marginBottom: 5 }}>
                  <span style={{ color: 'var(--accent-ink)', fontWeight: 700, minWidth: 16 }}>{i + 1}.</span>
                  <span style={{ lineHeight: 1.7 }}>{s}</span>
                </div>
              ))}
              {selected.documentationUrl && (
                <button
                  onClick={() => window.open(selected.documentationUrl, '_blank')}
                  style={{
                    marginTop: 6, background: 'none', border: '1px solid var(--border)',
                    borderRadius: 8, padding: '5px 12px', cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 10.5, color: 'var(--text-secondary)',
                  }}
                >
                  📄 مستندات رسمی {selected.name}
                </button>
              )}
            </div>
          )}
            {allFields.map(field => (
              <div key={field.key} style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>
                  {field.label} {field.required && <span style={{ color: '#F44336' }}>*</span>}
                </label>
                {field.type === 'password' ? (
                  <input
                    type="password"
                    value={config[field.key] || ''}
                    onChange={e => setConfig(c => ({ ...c, [field.key]: e.target.value }))}
                    style={inputStyle}
                    placeholder={field.placeholder}
                  />
                ) : (
                  <input
                    type={field.type === 'url' ? 'url' : 'text'}
                    value={config[field.key] || ''}
                    onChange={e => setConfig(c => ({ ...c, [field.key]: e.target.value }))}
                    style={inputStyle}
                    placeholder={field.placeholder}
                  />
                )}
                {field.helpText && (
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>{field.helpText}</div>
                )}
              </div>
            ))}
          </div>
        )}

        {!hasFields && selected.authenticationType === 'oauth' && (
          <div style={{ ...cardStyle, textAlign: 'center', padding: '30px 24px' }}>
            <div style={{ fontSize: 14, color: 'var(--text-primary)', marginBottom: 8 }}>
              با کلیک روی دکمه زیر، وارد حساب {selected.name} خود شوید.
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.7 }}>
              رمز عبور شما هرگز خواسته نمی‌شود. فقط اجازه دسترسی به پوشه اختصاصی داده می‌شود.
            </div>
          </div>
        )}

        {testResult && (
          <div style={{
            padding: '10px 16px', borderRadius: 10, marginBottom: 16,
            background: testResult.ok ? 'rgba(76,175,80,0.12)' : 'rgba(244,67,54,0.12)',
            border: `1px solid ${testResult.ok ? 'rgba(76,175,80,0.3)' : 'rgba(244,67,54,0.3)'}`,
            color: testResult.ok ? '#4CAF50' : '#F44336', fontSize: 12, fontWeight: 600,
          }}>
            {testResult.ok ? '✓' : '✕'} {testResult.msg}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10 }}>
          {selected.authenticationType === 'oauth' && IMPLEMENTED.includes(selected.id) ? (
            /* OAuth providers: single connect button (browser login + test + save) */
            <button
              onClick={handleOAuthConnect}
              disabled={oauthBusy || !config.clientId?.trim()}
              style={{
                ...btnStyle,
                background: oauthBusy || !config.clientId?.trim() ? '#ccc' : '#4B3F72',
                color: 'white', flex: 1, cursor: oauthBusy ? 'default' : 'pointer',
              }}
            >
              {oauthBusy ? '↻ در حال ورود… مرورگر باز شده است' : selected.id === 'google-drive' ? '🔓 ورود با Google' : '🔓 ورود با Microsoft'}
            </button>
          ) : (
            <>
              <button
                onClick={handleTest}
                disabled={testing}
                style={{ ...btnStyle, background: 'var(--bg-hover)', color: 'var(--text-secondary)', border: '1px solid var(--border)', flex: 1 }}
              >
                {testing ? '↻ در حال تست…' : '🔍 تست اتصال'}
              </button>

              {IMPLEMENTED.includes(selected.id) ? (
                <button
                  onClick={handleConnect}
                  disabled={connecting || (testResult !== null && !testResult.ok)}
                  style={{
                    ...btnStyle, background: connecting || (testResult && !testResult.ok) ? '#ccc' : '#4B3F72',
                    color: 'white', flex: 1, cursor: connecting ? 'default' : 'pointer',
                  }}
                >
                  {connecting ? '↻ در حال اتصال…' : '✓ اتصال'}
                </button>
              ) : (
                <button disabled style={{ ...btnStyle, background: '#ccc', color: '#999', flex: 1 }}>
                  🔒 به‌زودی
                </button>
              )}
            </>
          )}
        </div>
      </div>
    )
  }

  // ── Step: Success ──
  if (step === 'success' && selected) {
    return (
      <div style={{ padding: '28px 36px 48px', maxWidth: 500, textAlign: 'center' }}>
        <div style={{ fontSize: 64, marginBottom: 16 }}>✅</div>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 8px' }}>
          اتصال موفقیت‌آمیز
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 24 }}>
          {selected.name} با موفقیت متصل شد
        </p>

        <div style={{ ...cardStyle, textAlign: 'right' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Provider:</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{selected.icon} {selected.name}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>پوشه:</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>Personal Life OS/</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>رمزنگاری:</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#4CAF50' }}>فعال ✓</span>
          </div>
        </div>

        <button onClick={onDone} style={{ ...btnStyle, background: '#4B3F72', color: 'white', width: '100%' }}>
          بازگشت به تنظیمات
        </button>
      </div>
    )
  }

  return null
}

// ─── Provider Card ────────────────────────────────────────────────────────────

function ProviderCard({ provider, onClick, connected }: {
  provider: ProviderMetadata
  onClick: () => void
  connected: boolean
}) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: 12, width: '100%',
        padding: '12px 14px', borderRadius: 12, border: '1px solid var(--border)',
        background: connected ? 'rgba(76,175,80,0.05)' : 'var(--bg)',
        cursor: 'pointer', marginBottom: 8, textAlign: 'right',
        transition: 'all 0.15s',
      }}
      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = '#4B3F72' }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)' }}
    >
      <span style={{ fontSize: 24, flexShrink: 0 }}>{provider.icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{provider.name}</span>
          <StatusBadge status={provider.supportStatus} />
          {connected && <span style={{ fontSize: 10, color: '#4CAF50', fontWeight: 600 }}>متصل ✓</span>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{provider.description}</div>
      </div>
      <span style={{ color: 'var(--text-muted)', fontSize: 16 }}>←</span>
    </button>
  )
}
