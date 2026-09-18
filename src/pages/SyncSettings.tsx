// ═══════════════════════════════════════════════════════════════════════════════
// Sync & Backup Settings Page
// ═══════════════════════════════════════════════════════════════════════════════

import { useState, useEffect } from 'react'
import {
  getSyncState, subscribeSyncState, runSync, initSync,
  updateSyncPreferences, setDeviceName, getSyncHealthMessage,
  setSyncPassphrase, getSyncPassphrase, type GlobalSyncState,
} from '../lib/sync'
import { toPersianNum } from '../lib/shamsi'
import {
  getCredentialIndex, getProviderById, getPrimaryProvider, loadCredential,
  updateCredentialSyncTime, type StoredCredential,
} from '../lib/cloud'
import { BackupManager, type BackupManifest } from '../lib/cloud/backup-manager'
import { S3CloudProvider } from '../lib/cloud/s3-provider'
import { WebDavProvider } from '../lib/cloud/webdav-provider'
import type { CloudStorageProvider } from '../lib/cloud/providers'
import { translateCloudError } from '../lib/cloud/retry'
import CloudSetup from './CloudSetup'
import { dateToHHMM, formatTaskTime } from '../lib/time/format-time'
import { useTimeFormat } from '../lib/time/useTimeFormat'

const cardStyle: React.CSSProperties = {
  background: 'var(--bg-elevated)', borderRadius: 16, padding: '20px 24px',
  boxShadow: 'var(--shadow)', border: '1px solid var(--border)', marginBottom: 16,
}

const inputStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg)', border: '1px solid var(--border)',
  borderRadius: 9, padding: '8px 12px', fontSize: 12, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
}

const btnStyle: React.CSSProperties = {
  padding: '8px 18px', borderRadius: 10, border: 'none', cursor: 'pointer',
  fontSize: 12, fontWeight: 600, fontFamily: 'inherit', transition: 'all 0.15s',
}

function StatusDot({ status }: { status: string }) {
  const colors: Record<string, string> = {
    synced: '#4CAF50', syncing: '#FF9800', error: '#F44336',
    offline: '#9E9E9E', connecting: '#2196F3', idle: '#9E9E9E',
  }
  return (
    <span style={{
      display: 'inline-block', width: 8, height: 8, borderRadius: '50%',
      background: colors[status] || '#9E9E9E',
      boxShadow: status === 'syncing' ? `0 0 6px ${colors[status]}` : 'none',
      animation: status === 'syncing' ? 'pulse 1.5s infinite' : 'none',
    }} />
  )
}

export function SyncSection() {
  const { format: timeFmt } = useTimeFormat()
  const [state, setState] = useState<GlobalSyncState>(getSyncState())
  const [newDeviceName, setNewDeviceName] = useState(state.deviceName)
  const [showCloudSetup, setShowCloudSetup] = useState(false)
  const [cloudProviders, setCloudProviders] = useState<StoredCredential[]>(getCredentialIndex())
  const [showSyncthingGuide, setShowSyncthingGuide] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    initSync()
    const unsub = subscribeSyncState(setState)
    return unsub
  }, [])

  const flash = (ok: boolean, msg: string) => {
    setNotice({ ok, msg })
    setTimeout(() => setNotice(null), 4000)
  }

  const handleSyncNow = async () => {
    setSyncing(true)
    try {
      // درخواست صریح کاربر — از backoff عبور می‌کند
      const result = await runSync(true)
      flash(
        result.errors.length === 0,
        result.errors.length === 0
          ? `همگام‌سازی انجام شد — ${toPersianNum(result.sent)} ارسال، ${toPersianNum(result.received)} دریافت`
          : `خطا: ${result.errors.join(', ')}`,
      )
    } catch (e) {
      flash(false, `خطا: ${(e as Error).message}`)
    } finally {
      setSyncing(false)
    }
  }

  const handleSaveDeviceName = () => {
    if (newDeviceName.trim()) {
      setDeviceName(newDeviceName.trim())
      flash(true, 'نام دستگاه ذخیره شد')
    }
  }

  return (
    <>

      {/* Notice */}
      {notice && (
        <div style={{
          padding: '10px 16px', borderRadius: 10, marginBottom: 16,
          background: notice.ok ? 'rgba(76,175,80,0.12)' : 'rgba(244,67,54,0.12)',
          border: `1px solid ${notice.ok ? 'rgba(76,175,80,0.3)' : 'rgba(244,67,54,0.3)'}`,
          color: notice.ok ? '#4CAF50' : '#F44336', fontSize: 12, fontWeight: 600,
        }}>
          {notice.ok ? '✓' : '✕'} {notice.msg}
        </div>
      )}

      {/* پیام سلامت قابل‌فهم (master spec §58) */}
      <div style={{
        padding: '10px 16px', borderRadius: 12, marginBottom: 16,
        background: 'rgba(110,159,255,0.08)', border: '1px solid rgba(110,159,255,0.2)',
        fontSize: 12.5, fontWeight: 600, color: '#5080CC',
      }}>
        {getSyncHealthMessage()}
        {state.pendingOps > 0 && (
          <span style={{ fontSize: 11, color: 'var(--text-muted)', marginRight: 8 }}>
            (تغییرات محلی شما امن است و خودکار همگام می‌شود)
          </span>
        )}
      </div>

      {/* ── This Device ── */}
      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 14 }}>
          📱 این دستگاه
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 80 }}>نام:</span>
          <input
            value={newDeviceName}
            onChange={e => setNewDeviceName(e.target.value)}
            style={{ ...inputStyle, flex: 1 }}
            placeholder="نام این دستگاه"
          />
          <button onClick={handleSaveDeviceName} style={{ ...btnStyle, background: '#4B3F72', color: 'white' }}>
            ذخیره
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 80 }}>شناسه:</span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
            {state.deviceId.slice(0, 16)}…
          </span>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 80 }}>وضعیت:</span>
          <StatusDot status={state.syncStatus} />
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            {state.syncStatus === 'synced' ? 'همگام‌شده' :
             state.syncStatus === 'syncing' ? 'در حال همگام‌سازی…' :
             state.syncStatus === 'error' ? 'خطا' :
             state.syncStatus === 'offline' ? 'آفلاین' : 'آماده'}
          </span>
        </div>
      </div>

      {/* ── Device Sync ── */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
            🔄 همگام‌سازی بین دستگاه‌ها
          </div>
          <button
            onClick={handleSyncNow}
            disabled={syncing}
            style={{
              ...btnStyle,
              background: syncing ? '#ccc' : '#4B3F72',
              color: 'white', cursor: syncing ? 'default' : 'pointer',
            }}
          >
            {syncing ? '↻ در حال همگام‌سازی…' : '🔄 همگام‌سازی'}
          </button>
        </div>

        <p style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: '0 0 12px', lineHeight: 1.7 }}>
          از <strong>Syncthing</strong> برای همگام‌سازی مستقیم بین دستگاه‌های شما استفاده می‌شود.
          داده‌ها به صورت Operation Log منتقل می‌شوند، نه فایل دیتابیس.
        </p>

        {/* Connected devices */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
            دستگاه‌های متصل
          </div>
          {state.devices.length === 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: '8px 0' }}>
              هنوز دستگاهی متصل نشده. Syncthing را نصب و پیکربندی کنید.
            </div>
          ) : (
            state.devices.map(d => (
              <div key={d.id} style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '6px 0', borderBottom: '1px solid var(--border)',
              }}>
                <StatusDot status={d.online ? 'synced' : 'offline'} />
                <span style={{ fontSize: 12, color: 'var(--text-primary)', flex: 1 }}>{d.name}</span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  {d.online ? 'آنلاین' : 'آفلاین'}
                </span>
              </div>
            ))
          )}
        </div>

        {/* Last sync */}
        {state.lastSyncAt && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            آخرین همگام‌سازی: {formatTaskTime(dateToHHMM(new Date(state.lastSyncAt)), timeFmt)}
          </div>
        )}

        {/* ── Syncthing Setup Guide ── */}
        <div style={{ marginTop: 16 }}>
          <button
            onClick={() => setShowSyncthingGuide(g => !g)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, width: '100%',
              padding: '10px 14px', borderRadius: 10, border: '1px solid var(--border)',
              background: 'var(--bg)', cursor: 'pointer', fontFamily: 'inherit',
              fontSize: 12, fontWeight: 600, color: 'var(--text-primary)',
            }}
          >
            <span>📖</span>
            <span style={{ flex: 1, textAlign: 'right' }}>راهنمای نصب و راه‌اندازی Syncthing</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>{showSyncthingGuide ? '▲' : '▼'}</span>
          </button>

          {showSyncthingGuide && (
            <div style={{
              marginTop: 8, padding: '16px 18px', borderRadius: 12,
              background: 'var(--bg)', border: '1px solid var(--border)',
            }}>
              {/* What is Syncthing */}
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
                  Syncthing چیست؟
                </div>
                <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.8 }}>
                  Syncthing یک برنامهی متن‌باز و رایگان برای همگام‌سازی فایل‌ها بین دستگاه‌های شماست.
                  داده‌ها مستقیماً بین دستگاه‌ها منتقل می‌شوند — هیچ سرور مرکزی وجود ندارد.
                  تمام ارتباطات رمزنگاری‌شده هستند.
                </p>
              </div>

              {/* Download Links */}
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  📥 دانلود Syncthing
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {[
                    { label: 'Windows (x64)', url: 'https://syncthing.net/downloads/', icon: '🪟' },
                    { label: 'Android (F-Droid)', url: 'https://f-droid.org/packages/com.nutomic.syncthingandroid/', icon: '🤖' },
                    { label: 'Android (Play Store)', url: 'https://play.google.com/store/apps/details?id=com.nutomic.syncthingandroid', icon: '📱' },
                    { label: 'macOS / Linux', url: 'https://syncthing.net/downloads/', icon: '🐧' },
                  ].map(d => (
                    <a key={d.label} href={d.url} target="_blank" rel="noopener noreferrer" style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px',
                      borderRadius: 8, background: 'var(--bg-elevated)',
                      border: '1px solid var(--border)', fontSize: 11.5,
                      color: 'var(--text-primary)', textDecoration: 'none',
                      transition: 'border-color 0.15s',
                    }}
                      onMouseEnter={e => (e.currentTarget.style.borderColor = '#4B3F72')}
                      onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}
                    >
                      <span>{d.icon}</span>
                      <span style={{ flex: 1 }}>{d.label}</span>
                      <span style={{ color: '#6E9FFF', fontSize: 10 }}>🔗 لینک دانلود</span>
                    </a>
                  ))}
                </div>
              </div>

              {/* Step by step guide */}
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  📋 مراحل راه‌اندازی
                </div>

                {/* Windows */}
                <GuideSection title="🖥️ روی ویندوز (PC اصلی)">
                  <Step num={1} text="Syncthing را دانلود و نصب کنید." />
                  <Step num={2} text="برنامه را اجرا کنید — یک صفحهی وب باز می‌شود (معمولاً localhost:8384)." />
                  <Step num={3} text="در بخش Actions → Show ID، شناسهی این دستگاه (Device ID) را کپی کنید." />
                  <Step num={4} text="یک Folder جدید بسازید و مسیر پوشهی دادهی LifeOS را به آن بدهید." />
                  <Step num={5} text="دستگاه دیگر (موبایل/لپ‌تاپ) را اضافه کنید." />
                  <Step num={6} text="Folder را روی دستگاه دیگر نیز Share کنید." />
                  <Step num={7} text="صبر کنید تا اولین همگام‌سازی انجام شود." />
                </GuideSection>

                {/* Android */}
                <GuideSection title="📱 روی اندروید">
                  <Step num={1} text="Syncthing Android (یا Syncthing-Fork) را نصب کنید." />
                  <Step num={2} text="برنامه را باز کنید و Permissionهای لازم را بدهید." />
                  <Step num={3} text="دستگاه PC را با Device ID اضافه کنید." />
                  <Step num={4} text="پوشهی مورد نظر را برای همگام‌سازی انتخاب کنید." />
                  <Step num={5} text="در قسمت Device، PC خود را Accept کنید." />
                  <Step num={6} text="همگام‌سازی شروع می‌شود." />
                </GuideSection>

                {/* Tips */}
                <GuideSection title="💡 نکات مهم">
                  <Step num={0} text="هر دستگاه یک Device ID منحصر‌به‌فرد دارد — آن را محرمانه نگه دارید." />
                  <Step num={0} text="فقط پوشهی دادهی LifeOS را Share کنید — Syncthing config خود را sync نکنید." />
                  <Step num={0} text="برای همگام‌سازی از راه دور، دستگاه‌ها باید به اینترنت متصل باشند." />
                  <Step num={0} text="Syncthing در Android ممکن است توسط Battery Optimization بسته شود — آن را از بهینه‌سازی باتری خارج کنید." />
                  <Step num={0} text="اگر دستگاهی مدت زیادی Offline بود، هنگام وصل شدن تمام تغییرات قبلی دریافت می‌شود." />
                </GuideSection>
              </div>

              {/* Network info */}
              <div style={{
                padding: '10px 14px', borderRadius: 10,
                background: 'rgba(110,159,255,0.08)', border: '1px solid rgba(110,159,255,0.2)',
                fontSize: 11, color: '#5080CC', lineHeight: 1.7,
              }}>
                <strong>نکته:</strong> Syncthing فقط وقتی کار می‌کند که هر دو دستگاه روشن باشند.
                اگر می‌خواهید همیشه همگام باشد، Syncthing را روی هر دستگاه به صورت سرویس اجرا کنید.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Cloud Relay (همگام‌سازی تأخیری بین دستگاه‌ها) ── */}
      <CloudRelaySection state={state} />

      {/* ── Cloud Backup ── */}
      <CloudBackupSection
        onChanged={() => setCloudProviders(getCredentialIndex())}
        onAddProvider={() => setShowCloudSetup(true)}
      />

      {/* ── Preferences ── */}
      <div style={cardStyle}>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 14 }}>
          ⚙️ تنظیمات
        </div>

        {[
          { key: 'autoSync' as const, label: 'همگام‌سازی خودکار', desc: 'هر ۶۰ ثانیه به صورت خودکار همگام شود' },
          { key: 'wifiOnly' as const, label: 'فقط از طریق Wi-Fi', desc: 'همگام‌سازی فقط در شبکه Wi-Fi' },
          { key: 'syncWhileCharging' as const, label: 'فقط هنگام شارژ', desc: 'همگام‌سازی فقط وقتی دستگاه در حال شارژ است' },
          { key: 'cloudBackupEnabled' as const, label: 'پشتیبان‌گیری خودکار ابری', desc: 'هر ساعت به صورت خودکار پشتیبان بگیرد' },
        ].map(item => (
          <label key={item.key} style={{
            display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0',
            borderBottom: '1px solid var(--border)', cursor: 'pointer',
          }}>
            <input
              type="checkbox"
              checked={state.preferences[item.key] as boolean}
              onChange={e => updateSyncPreferences({ [item.key]: e.target.checked })}
              style={{ width: 16, height: 16, accentColor: '#4B3F72' }}
            />
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{item.label}</div>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{item.desc}</div>
            </div>
          </label>
        ))}
      </div>

      {/* ── Sync History ── */}
      {state.history.length > 0 && (
        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 14 }}>
            📜 تاریخچه همگام‌سازی
          </div>
          {state.history.slice(0, 10).map((h, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0',
              borderBottom: '1px solid var(--border)', fontSize: 11,
            }}>
              <span style={{ color: h.ok ? '#4CAF50' : '#F44336' }}>{h.ok ? '✓' : '✕'}</span>
              <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{h.action}</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {h.sent > 0 && `↑${toPersianNum(h.sent)} `}
                {h.received > 0 && `↓${toPersianNum(h.received)} `}
                {h.conflicts > 0 && `⚠${toPersianNum(h.conflicts)}`}
              </span>
              <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>
                {formatTaskTime(dateToHHMM(new Date(h.time)), timeFmt)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ── Conflicts ── */}
      {state.conflicts.filter(c => c.resolution === 'pending').length > 0 && (
        <div style={{ ...cardStyle, border: '1px solid rgba(255,152,0,0.3)' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#FF9800', marginBottom: 14 }}>
            ⚠️ تداخل‌های حل‌نشده ({toPersianNum(state.conflicts.filter(c => c.resolution === 'pending').length)})
          </div>
          {state.conflicts.filter(c => c.resolution === 'pending').map((c, i) => (
            <div key={i} style={{
              padding: '8px 12px', borderRadius: 8, marginBottom: 8,
              background: 'rgba(255,152,0,0.06)', border: '1px solid rgba(255,152,0,0.15)',
              fontSize: 11,
            }}>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {c.entity} — {c.entityId.slice(0, 8)}…
              </div>
              <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>
                این آیتم همزمان روی دو دستگاه تغییر کرده.
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Cloud Setup Wizard ── */}
      {showCloudSetup && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100,
          background: 'var(--bg)', overflowY: 'auto',
        }}>
          <CloudSetup onDone={() => {
            setShowCloudSetup(false)
            setCloudProviders(getCredentialIndex())
          }} />
        </div>
      )}
    </>
  )
}

// ─── Cloud Relay Section (کانال B: ابر به‌عنوان پست‌باکس عملیات‌ها) ──────────

function CloudRelaySection({ state }: { state: GlobalSyncState }) {
  const [pass, setPass] = useState('')
  const [saved, setSaved] = useState(false)
  const [hasPass, setHasPass] = useState<boolean | null>(null)

  useEffect(() => {
    getSyncPassphrase().then(p => setHasPass(!!p))
  }, [])

  const enabled = state.preferences.cloudSyncEnabled

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
          📮 رله‌ی ابری (همگام‌سازی تأخیری)
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={e => updateSyncPreferences({ cloudSyncEnabled: e.target.checked })}
            style={{ width: 16, height: 16, accentColor: '#4B3F72' }}
          />
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{enabled ? 'فعال' : 'خاموش'}</span>
        </label>
      </div>

      <p style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: '0 0 10px', lineHeight: 1.8 }}>
        وقتی دو دستگاه هم‌زمان آنلاین نیستند، تغییرات رمزنگاری‌شده در <b>حساب ابری خودت</b> می‌مانند و
        دستگاه دیگر بعداً آن‌ها را برمی‌دارد. این با «پشتیبان ابری» فرق دارد: پشتیبان = حالت کامل بازیابی؛
        رله = فقط تغییرات بین دستگاه‌ها.
      </p>

      {/* صف همگام‌سازی (master spec §12/57) */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px',
        borderRadius: 10, marginBottom: 10,
        background: state.pendingOps > 0 ? 'rgba(255,152,0,0.08)' : 'rgba(76,175,80,0.08)',
        border: `1px solid ${state.pendingOps > 0 ? 'rgba(255,152,0,0.25)' : 'rgba(76,175,80,0.25)'}`,
      }}>
        <span style={{ fontSize: 13 }}>{state.pendingOps > 0 ? '⏳' : '✓'}</span>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {state.pendingOps > 0
            ? `${toPersianNum(state.pendingOps)} تغییر در صف انتظار — با اولین اتصال خودکار ارسال می‌شود`
            : 'صف همگام‌سازی خالی است'}
        </span>
      </div>

      {enabled && (
        <>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 100 }}>رمز رله:</span>
            <input
              type="password"
              value={pass}
              onChange={e => setPass(e.target.value)}
              style={{ ...inputStyle, flex: 1 }}
              placeholder={hasPass ? 'رمز ذخیره شده — برای تغییر وارد کنید' : 'رمز مشترک بین دستگاه‌هایتان'}
            />
            <button
              onClick={async () => {
                if (!pass.trim()) return
                await setSyncPassphrase(pass.trim())
                setHasPass(true)
                setPass('')
                setSaved(true)
                setTimeout(() => setSaved(false), 2000)
              }}
              disabled={!pass.trim()}
              style={{
                ...btnStyle,
                background: pass.trim() ? '#4B3F72' : '#ccc',
                color: 'white', cursor: pass.trim() ? 'pointer' : 'default',
              }}
            >
              {saved ? '✓ ذخیره شد' : 'ذخیره'}
            </button>
          </div>
          <div style={{
            padding: '8px 12px', borderRadius: 10,
            background: 'rgba(242,166,90,0.08)', border: '1px solid rgba(242,166,90,0.2)',
            fontSize: 11, color: '#C07430', lineHeight: 1.7, marginBottom: 8,
          }}>
            ⚠️ این رمز را باید روی <b>همه‌ی دستگاه‌هایتان یکسان</b> وارد کنید — همان رمزی که دستگاه دیگر برای خواندن تغییرات استفاده می‌کند.
            ابر فقط داده‌ی رمزنگاری‌شده می‌بیند.
          </div>
          {state.relayError && (
            <div style={{ fontSize: 11, color: '#F44336' }}>
              ✕ {state.relayError}
            </div>
          )}
          {!hasPass && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              برای شروع، رمز رله را ذخیره کنید.
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ─── Cloud Backup Section (Backup + Restore + Retention + Status) ───────────

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function getProviderFor(id: string): CloudStorageProvider | null {
  if (['s3', 'parspack', 'liara', 'arvancloud'].includes(id)) return new S3CloudProvider(id)
  if (id === 'webdav') return new WebDavProvider()
  return null
}

function CloudBackupSection({ onChanged, onAddProvider }: { onChanged: () => void; onAddProvider: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<null | { label: string; msg: string }>(null)
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null)
  const [consentOpen, setConsentOpen] = useState(false) // تأییدیه قبل از اولین پشتیبان (spec §61-62)
  const [restoreList, setRestoreList] = useState<BackupManifest[] | null>(null)
  const [quota, setQuota] = useState<{ used: number; total: number } | null>(null)
  const [lastBackup, setLastBackup] = useState<{ at: number; size: number } | null>(() => {
    try { return JSON.parse(localStorage.getItem('lifeos.cloud.lastBackup') || 'null') } catch { return null }
  })
  const [retention, setRetention] = useState<number | 'all'>(() => {
    try { return JSON.parse(localStorage.getItem('lifeos.cloud.retention') || '"all"') } catch { return 'all' }
  })

  const primary = getPrimaryProvider()
  const primaryMeta = primary ? getProviderById(primary.providerId) : undefined
  const connected = !!primary

  const flash = (ok: boolean, msg: string) => {
    setNotice({ ok, msg })
    setTimeout(() => setNotice(null), 5000)
  }

  // Quota فقط وقتی Provider پشتیبانی کند (spec §4/35) — بدون مقدار جعلی
  useEffect(() => {
    if (!primary) return
    const provider = getProviderFor(primary.providerId)
    const meta = getProviderById(primary.providerId)
    if (!provider || !meta?.capabilities.quota) return
    loadCredential(primary.providerId, meta.sensitiveFields).then(async cfg => {
      if (!cfg) return
      try {
        await provider.connect(cfg)
        const q = await provider.getStorageUsage()
        setQuota({ used: q.used, total: q.total })
      } catch { setQuota(null) }
    })
  }, [primary?.providerId])

  const runBackup = async () => {
    if (!primary || !primaryMeta) return
    if (!password) { flash(false, 'رمز رمزنگاری الزامی است — بدون آن پشتیبان رمزنگاری نمی‌شود.'); return }
    const provider = getProviderFor(primary.providerId)
    if (!provider) { flash(false, 'این Provider هنوز پیاده‌سازی نشده است.'); return }
    setBusy({ label: 'backup', msg: 'شروع…' })
    try {
      const cfg = await loadCredential(primary.providerId, primaryMeta.sensitiveFields)
      await provider.connect(cfg ?? {})
      const sync = getSyncState()
      const mgr = new BackupManager(provider, sync.deviceId, sync.deviceName)
      const manifest = await mgr.backup(password, p => setBusy({ label: 'backup', msg: p.message }))
      const removed = await mgr.applyRetention(retention)
      updateCredentialSyncTime(primary.providerId)
      setLastBackup({ at: Date.now(), size: manifest.totalSize })
      flash(true, `پشتیبان آپلود شد ✓ (${formatBytes(manifest.totalSize)}${removed > 0 ? ` — ${toPersianNum(removed)} پشتیبان قدیمی حذف شد` : ''})`)
      setPassword('')
      setConsentOpen(false)
      onChanged()
    } catch (e) {
      flash(false, `${translateCloudError(e)} — داده‌ی محلی شما امن است.`)
    } finally {
      setBusy(null)
    }
  }

  const openRestore = async () => {
    if (!primary || !primaryMeta) return
    const provider = getProviderFor(primary.providerId)
    if (!provider) { flash(false, 'این Provider هنوز پیاده‌سازی نشده است.'); return }
    setBusy({ label: 'restore-list', msg: 'دریافت لیست پشتیبان‌ها…' })
    try {
      const cfg = await loadCredential(primary.providerId, primaryMeta.sensitiveFields)
      await provider.connect(cfg ?? {})
      const sync = getSyncState()
      const mgr = new BackupManager(provider, sync.deviceId, sync.deviceName)
      const list = await mgr.listBackups()
      setRestoreList(list)
      if (list.length === 0) flash(false, 'هیچ پشتیبانی در فضای ابری پیدا نشد.')
    } catch (e) {
      flash(false, translateCloudError(e))
    } finally {
      setBusy(null)
    }
  }

  const runRestore = async (backupId: string) => {
    if (!primary || !primaryMeta) return
    if (!password) { flash(false, 'برای بازیابی، رمز رمزنگاری همان پشتیبان را وارد کنید.'); return }
    const provider = getProviderFor(primary.providerId)
    if (!provider) return
    if (!confirm('بازیابی، داده‌ی فعلی را با محتوای پشتیبان جایگزین می‌کند.\nقبل از آن یک بکاپ اضطراری محلی به‌صورت خودکار دانلود می‌شود.\nادامه می‌دهید؟')) return
    setBusy({ label: 'restore', msg: 'شروع بازیابی…' })
    try {
      const cfg = await loadCredential(primary.providerId, primaryMeta.sensitiveFields)
      await provider.connect(cfg ?? {})
      const sync = getSyncState()
      const mgr = new BackupManager(provider, sync.deviceId, sync.deviceName)
      const result = await mgr.restore(backupId, password, p => setBusy({ label: 'restore', msg: p.message }))
      if (result.success) {
        flash(true, `بازیابی ${toPersianNum(result.entityCount)} آیتم انجام شد. صفحه رفرش می‌شود…`)
        setTimeout(() => window.location.reload(), 2000)
      } else {
        flash(false, 'بازیابی ناموفق بود — داده‌ی محلی شما دست‌نخورده باقی مانده است.')
      }
    } catch (e) {
      flash(false, translateCloudError(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div style={cardStyle}>
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>
        ☁️ پشتیبان ابری رمزنگاری‌شده
      </div>

      {/* مالکیت داده (spec §72) */}
      <div style={{
        padding: '9px 13px', borderRadius: 10, marginBottom: 12,
        background: 'rgba(110,159,255,0.08)', border: '1px solid rgba(110,159,255,0.2)',
        fontSize: 11, color: '#5080CC', lineHeight: 1.7,
      }}>
        🔒 پشتیبان‌ها در <b>حساب ابری خودِ شما</b> ذخیره می‌شوند. لایف‌اوس هیچ پشتیبانی را روی سرورهای خودش نگه نمی‌دارد و قبل از آپلود، همه‌چیز روی همین دستگاه رمزنگاری می‌شود.
      </div>

      {notice && (
        <div style={{
          padding: '9px 14px', borderRadius: 10, marginBottom: 12,
          background: notice.ok ? 'rgba(76,175,80,0.12)' : 'rgba(244,67,54,0.12)',
          border: `1px solid ${notice.ok ? 'rgba(76,175,80,0.3)' : 'rgba(244,67,54,0.3)'}`,
          color: notice.ok ? '#4CAF50' : '#F44336', fontSize: 12, fontWeight: 600,
        }}>
          {notice.ok ? '✓' : '✕'} {notice.msg}
        </div>
      )}

      {/* وضعیت (spec §69) */}
      {connected && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', marginBottom: 12, fontSize: 11, color: 'var(--text-secondary)' }}>
          <span>Provider: <b>{primaryMeta?.icon} {primary?.label}</b></span>
          <span>آخرین پشتیبان: <b>{lastBackup ? new Date(lastBackup.at).toLocaleString('fa-IR') : 'هرگز'}</b></span>
          {lastBackup && <span>حجم: <b>{formatBytes(lastBackup.size)}</b></span>}
          <span>
            فضای مصرفی ابر: <b>{
              !primaryMeta?.capabilities.quota ? 'نامشخص'
                : quota === null ? '…'
                : quota.total === -1 ? `${formatBytes(quota.used)} (سقف: نامشخص)`
                : `${formatBytes(quota.used)} از ${formatBytes(quota.total)}`
            }</b>
          </span>
        </div>
      )}

      {/* Providerهای متصل */}
      {getCredentialIndex().length > 0 && (
        <div style={{ marginBottom: 12 }}>
          {getCredentialIndex().map(cp => (
            <div key={cp.providerId} style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0',
              borderBottom: '1px solid var(--border)',
            }}>
              <StatusDot status={cp.status} />
              <span style={{ fontSize: 12, color: 'var(--text-primary)', flex: 1 }}>{cp.label}</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{cp.providerId}</span>
              {cp.isPrimary && <span style={{ fontSize: 9.5, color: '#4CAF50', fontWeight: 700 }}>اصلی</span>}
            </div>
          ))}
        </div>
      )}

      {/* رمز رمزنگاری — جدای از Credential ابری (spec §41) */}
      {connected && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 100 }}>رمز رمزنگاری:</span>
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            style={{ ...inputStyle, flex: 1 }}
            placeholder="رمز اختصاصی پشتیبان (الزامی)"
          />
        </div>
      )}
      {connected && (
        <div style={{
          padding: '8px 12px', borderRadius: 10, marginBottom: 12,
          background: 'rgba(242,166,90,0.08)', border: '1px solid rgba(242,166,90,0.2)',
          fontSize: 11, color: '#C07430', lineHeight: 1.7,
        }}>
          ⚠️ این رمز جدا از رمز فضای ابری است. اگر فراموشش کنید، <b>هیچ‌کس</b> — حتی ما — نمی‌تواند پشتیبان را بازیابی کند.
        </div>
      )}

      {/* Retention (spec §37) */}
      {connected && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 100 }}>نگهداری:</span>
          <select
            value={String(retention)}
            onChange={e => {
              const v = e.target.value === 'all' ? 'all' : Number(e.target.value)
              setRetention(v as number | 'all')
              localStorage.setItem('lifeos.cloud.retention', JSON.stringify(v))
            }}
            style={{ ...inputStyle, flex: 1 }}
          >
            <option value="all">همه‌ی پشتیبان‌ها (امن — پیش‌فرض)</option>
            <option value="30">آخرین ۳۰ پشتیبان</option>
            <option value="10">آخرین ۱۰ پشتیبان</option>
            <option value="5">آخرین ۵ پشتیبان</option>
          </select>
        </div>
      )}

      {/* اکشن‌ها */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={onAddProvider} style={{ ...btnStyle, background: '#4B3F72', color: 'white' }}>
          ☁️ افزودن فضای ابری
        </button>
        {connected && (
          <>
            <button
              onClick={() => setConsentOpen(true)}
              disabled={busy !== null}
              style={{ ...btnStyle, background: '#F2A65A', color: '#241B3A', opacity: busy ? 0.5 : 1 }}
            >
              {busy?.label === 'backup' ? '↻ در حال پشتیبان‌گیری…' : '⬆️ پشتیبان‌گیری الان'}
            </button>
            <button
              onClick={openRestore}
              disabled={busy !== null}
              style={{ ...btnStyle, background: 'var(--bg)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}
            >
              {busy?.label === 'restore-list' ? '↻ …' : '📥 بازیابی از ابر'}
            </button>
          </>
        )}
      </div>

      {busy && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 10 }}>
          {busy.msg}
        </div>
      )}

      {/* تأییدیه قبل از پشتیبان (spec §61-62) */}
      {consentOpen && primaryMeta && (
        <div style={{
          marginTop: 14, padding: '14px 16px', borderRadius: 12,
          background: 'var(--bg)', border: '1.5px solid #4B3F72',
        }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
            پشتیبان کجا می‌رود؟
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 2 }}>
            <div>• Provider: <b>{primaryMeta.icon} {primaryMeta.name}</b> — حساب: <b>{primary?.label}</b></div>
            <div>• پوشه: <b>Personal Life OS/</b></div>
            <div>• رمزنگاری: <b style={{ color: '#4CAF50' }}>فعال ✓ (روی همین دستگاه)</b></div>
            <div style={{ marginTop: 6 }}>محتوا: ✓ تسک‌ها ✓ عادت‌ها ✓ اهداف ✓ ژورنال ✓ کتابخانه ✓ حال و انرژی ✓ تنظیمات</div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button onClick={runBackup} disabled={busy !== null} style={{ ...btnStyle, background: '#4CAF50', color: 'white', flex: 1 }}>
              ادامه — پشتیبان بگیر
            </button>
            <button onClick={() => setConsentOpen(false)} style={{ ...btnStyle, background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
              انصراف
            </button>
          </div>
        </div>
      )}

      {/* لیست پشتیبان‌ها برای بازیابی */}
      {restoreList && (
        <div style={{
          marginTop: 14, padding: '14px 16px', borderRadius: 12,
          background: 'var(--bg)', border: '1.5px solid var(--border)',
        }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
            پشتیبان‌های موجود ({toPersianNum(restoreList.length)})
          </div>
          {restoreList.length === 0 && (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>چیزی پیدا نشد.</div>
          )}
          {restoreList.map(m => (
            <div key={m.backupId} style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0',
              borderBottom: '1px solid var(--border)', fontSize: 11.5,
            }}>
              <span style={{ flex: 1, color: 'var(--text-secondary)' }}>
                {new Date(m.createdAt).toLocaleString('fa-IR')}
                <span style={{ color: 'var(--text-muted)', marginRight: 8 }}>({formatBytes(m.totalSize)})</span>
              </span>
              <button
                onClick={() => runRestore(m.backupId)}
                disabled={busy !== null}
                style={{ ...btnStyle, background: '#4B3F72', color: 'white', padding: '5px 14px' }}
              >
                بازیابی
              </button>
            </div>
          ))}
          <button onClick={() => setRestoreList(null)} style={{ ...btnStyle, background: 'var(--bg-hover)', color: 'var(--text-muted)', marginTop: 10 }}>
            بستن
          </button>
        </div>
      )}
    </div>
  )
}

// ─── Guide Components ────────────────────────────────────────────────────────

function GuideSection({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <div style={{ marginBottom: 12 }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, width: '100%',
          padding: '8px 10px', borderRadius: 8, border: 'none',
          background: 'rgba(75,63,114,0.08)', cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 12, fontWeight: 600,
          color: 'var(--text-primary)',
        }}
      >
        <span style={{ flex: 1, textAlign: 'right' }}>{title}</span>
        <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div style={{ padding: '8px 0 0 24px' }}>
          {children}
        </div>
      )}
    </div>
  )
}

function Step({ num, text }: { num: number; text: string }) {
  return (
    <div style={{ display: 'flex', gap: 8, marginBottom: 6, fontSize: 11, color: 'var(--text-secondary)' }}>
      {num > 0 && (
        <span style={{
          width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
          background: 'var(--accent-soft)', color: 'var(--accent-ink)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 9, fontWeight: 700,
        }}>{num}</span>
      )}
      <span style={{ lineHeight: 1.7 }}>{text}</span>
    </div>
  )
}
