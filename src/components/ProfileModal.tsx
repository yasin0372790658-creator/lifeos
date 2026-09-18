// ═══════════════════════════════════════════════════════════════════════════════
// ProfileModal — حساب کاربری (نمایش + ویرایش)
//
// • با portal به document.body رندر می‌شود — مثل بقیه‌ی دیالوگ‌ها دقیقاً وسط
//   صفحه؛ اگر داخل سایدبار بماند، layout متحرکِ سایدبار آن را جابه‌جا می‌کند.
// • دو حالت: «نمایش» (کارت آماده‌ی پروفایل) و «ویرایش» (فرم). ویرایش فقط با
//   دکمه‌ی ✏️ ویرایش شروع می‌شود؛ ذخیره/انصراف برمی‌گردد به نمایش.
// • ذخیره از همان setProfile استور — که پروفایل را در IDB می‌نویسد و operation
//   ثبت می‌کند؛ یعنی بین دستگاه‌ها مثل تسک‌ها sync می‌شود.
// • عکس پروفایل: فایل → AvatarEditor (زوم + جابه‌جایی) → فشرده‌سازی WebP
//   مربعی — کاربر خودش قابِ عکس را تعیین می‌کند.
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp, type Profile } from '../lib/store'
import ShamsiDatePicker, { shamsiLabel } from './ShamsiDatePicker'
import AvatarEditor from './AvatarEditor'
import { computeTotalXp, levelProgress } from '../lib/level'
import { toPersianNum } from '../lib/shamsi'

/** فقط خواندن عکس انتخاب‌شده — فشرده‌سازی/برش بعداً در AvatarEditor انجام می‌شود */
function readImageAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

const fieldStyle: React.CSSProperties = {
  width: '100%', background: 'var(--bg-hover)',
  border: '1.5px solid var(--border)', borderRadius: 10,
  padding: '9px 12px', fontSize: 13, color: 'var(--text-primary)',
  fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
  transition: 'border-color 0.15s',
}

const fieldFocus = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { e.target.style.borderColor = '#6E9FFF' }
const fieldBlur = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { e.target.style.borderColor = 'var(--border)' }

function Label({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5 }}>{children}</div>
}

/** سن از تاریخ تولد (ISO میلادی) */
function ageFrom(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const [y, m, d] = iso.split('-').map(Number)
  const now = new Date()
  let age = now.getFullYear() - y
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--
  return age >= 0 && age < 150 ? age : null
}

export default function ProfileModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, setProfile } = useApp()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Profile>(profile)
  const fileRef = useRef<HTMLInputElement>(null)
  // عکس خامِ انتخاب‌شده — تا کاربر در AvatarEditor قابش را تنظیم کند
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null)

  // هر بار باز شدن: حالت نمایش + داده‌ی تازه از استور
  useEffect(() => {
    if (open) { setEditing(false); setDraft(profile) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape: در ویرایش → برگشت به نمایش؛ در نمایش → بستن
  useEffect(() => {
    if (!open) return
    const fn = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (avatarSrc) { setAvatarSrc(null); return }
      if (editing) setEditing(false)
      else onClose()
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [open, editing, onClose, avatarSrc])

  if (!open) return null

  const set = (patch: Partial<Profile>) => setDraft(d => ({ ...d, ...patch }))

  // ─── ویرایشگر عکس (زوم + جابه‌جایی) — روی خود دیالوگ باز می‌شود ───
  if (avatarSrc) {
    return createPortal(
      <div
        onClick={e => { if (e.target === e.currentTarget) setAvatarSrc(null) }}
        style={{
          position: 'fixed', inset: 0, zIndex: 240, background: 'rgba(36,27,58,0.7)',
          backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        <div
          className="fade-up"
          dir="rtl"
          style={{
            background: 'var(--bg-elevated)', borderRadius: 20, padding: 20,
            width: 320, maxWidth: '94vw', boxShadow: '0 24px 64px rgba(0,0,0,0.3)',
            border: '1px solid var(--border)',
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>
            🖼 تنظیم عکس پروفایل
          </div>
          <AvatarEditor
            src={avatarSrc}
            onDone={webp => { set({ avatar: webp }); setAvatarSrc(null) }}
            onCancel={() => setAvatarSrc(null)}
          />
        </div>
      </div>,
      document.body,
    )
  }

  const pickAvatar = async (file: File | undefined) => {
    if (!file) return
    try { setAvatarSrc(await readImageAsDataURL(file)) } catch { /* ignore */ }
  }

  const save = () => {
    setProfile({ ...draft, name: draft.name.trim() || 'کاربر' })
    setEditing(false)
  }

  // ─── مقادیر نمایشی ───
  const name = (profile.name && profile.name.trim()) || 'کاربر'
  const initial = name.trim().charAt(0) || 'ک'
  const username = (profile.username || '').trim().replace(/^@+/, '')
  const lvl = levelProgress(computeTotalXp())
  const age = ageFrom(profile.birthday)
  const birthdayFa = profile.birthday ? shamsiLabel(profile.birthday) : ''
  const website = (profile.website || '').trim()
  const websiteHref = website ? (/^https?:\/\//.test(website) ? website : `https://${website}`) : ''
  const hasDetails = !!(profile.job?.trim() || profile.bio?.trim() || birthdayFa || profile.location?.trim() || website)

  // ─── کارت نمایش (حالت پیش‌فرض) ───
  const viewCard = (
    <>
      {/* آواتار بزرگ وسط */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginTop: 2 }}>
        <div style={{
          width: 84, height: 84, borderRadius: '50%', overflow: 'hidden',
          background: profile.avatar ? `center/cover url(${profile.avatar})` : 'linear-gradient(135deg, #4B3F72, #6E9FFF)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'white', fontSize: 30, fontWeight: 800,
          border: '2.5px solid var(--border)',
          boxShadow: '0 6px 24px rgba(75,63,114,0.25)',
        }}>
          {!profile.avatar && initial}
        </div>
        <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text-primary)', marginTop: 10, letterSpacing: '-0.02em' }}>
          {name}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3 }}>
          {username && (
            <span dir="ltr" style={{ fontSize: 12, color: '#6E9FFF', fontWeight: 600 }}>@{username}</span>
          )}
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 3,
            fontSize: 10.5, color: 'var(--text-muted)',
            background: 'rgba(242,166,90,0.14)', borderRadius: 99, padding: '1px 8px',
          }}>
            <span style={{ color: '#F2A65A' }}>⭐</span> سطح {toPersianNum(lvl.current)}
          </span>
        </div>
        {profile.job?.trim() && (
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 6, fontWeight: 600 }}>
            💼 {profile.job.trim()}
          </div>
        )}
        {profile.bio?.trim() && (
          <div style={{
            fontSize: 12, color: 'var(--text-secondary)', marginTop: 8, lineHeight: 1.9,
            fontStyle: 'italic', maxWidth: 330, overflowWrap: 'break-word',
          }}>
            «{profile.bio.trim()}»
          </div>
        )}
      </div>

      {/* جزئیات — فقط چیزی که پر شده */}
      {hasDetails ? (
        <div style={{
          marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)',
          display: 'flex', flexDirection: 'column', gap: 7,
        }}>
          {birthdayFa && (
            <InfoRow icon="🎂" label="تاریخ تولد">
              {birthdayFa}
              {age != null && <span style={{ color: 'var(--text-muted)', fontSize: 11 }}> · {toPersianNum(age)} ساله</span>}
            </InfoRow>
          )}
          {profile.location?.trim() && <InfoRow icon="📍" label="محل زندگی">{profile.location.trim()}</InfoRow>}
          {website && (
            <InfoRow icon="🔗" label="وب‌سایت">
              <a href={websiteHref} target="_blank" rel="noreferrer" dir="ltr"
                style={{ color: '#6E9FFF', textDecoration: 'none' }}
                onMouseEnter={e => { e.currentTarget.style.textDecoration = 'underline' }}
                onMouseLeave={e => { e.currentTarget.style.textDecoration = 'none' }}
              >{website}</a>
            </InfoRow>
          )}
        </div>
      ) : (
        <div style={{
          marginTop: 14, padding: '10px 12px', borderRadius: 10, textAlign: 'center',
          background: 'var(--bg-hover)', fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.8,
        }}>
          هنوز چیزی تکمیل نکرده‌ای — با «ویرایش» عکس، شغل، بیو و تولدت را اضافه کن.
        </div>
      )}

      {/* دکمه‌ها */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
        <button
          onClick={onClose}
          style={{
            padding: '9px 18px', borderRadius: 10, border: '1px solid var(--border)',
            background: 'transparent', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
          }}
        >بستن</button>
        <button
          onClick={() => { setDraft(profile); setEditing(true) }}
          style={{
            padding: '9px 22px', borderRadius: 10, border: 'none',
            background: '#F2A65A', color: '#241B3A', fontSize: 13, fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 8px rgba(242,166,90,0.4)', fontFamily: 'inherit',
          }}
        >✏️ ویرایش</button>
      </div>
    </>
  )

  // ─── فرم ویرایش ───
  const editCard = (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
        <div
          onClick={() => fileRef.current?.click()}
          title="انتخاب عکس پروفایل (زوم و جای عکس قابل تنظیم است)"
          style={{
            position: 'relative', width: 72, height: 72, borderRadius: '50%', flexShrink: 0,
            cursor: 'pointer', overflow: 'hidden',
            background: draft.avatar ? `center/cover url(${draft.avatar})` : 'linear-gradient(135deg, #4B3F72, #6E9FFF)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'white', fontSize: 26, fontWeight: 800,
            border: '2px solid var(--border)',
          }}
        >
          {!draft.avatar && (draft.name.trim().charAt(0) || 'ک')}
          <span style={{
            position: 'absolute', bottom: 0, left: 0, right: 0, height: 22,
            background: 'rgba(20,16,40,0.65)', fontSize: 12, textAlign: 'center', lineHeight: '22px',
          }}>📷</span>
        </div>
        <input
          ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
          onChange={e => { pickAvatar(e.target.files?.[0]); e.target.value = '' }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <Label>نام و نام خانوادگی</Label>
          <input
            value={draft.name} onChange={e => set({ name: e.target.value })}
            placeholder="مثلاً: علی رضایی"
            style={fieldStyle} onFocus={fieldFocus} onBlur={fieldBlur}
          />
        </div>
      </div>

      {/* نام کاربری + شغل */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
        <div>
          <Label>نام کاربری</Label>
          <div style={{ position: 'relative' }}>
            <span style={{
              position: 'absolute', top: 9, insetInlineStart: 12, fontSize: 13,
              color: 'var(--text-muted)', pointerEvents: 'none',
            }}>@</span>
            <input
              value={(draft.username || '').trim().replace(/^@+/, '')} onChange={e => set({ username: e.target.value })}
              placeholder="مثلاً: ali"
              dir="ltr" style={{ ...fieldStyle, paddingInlineStart: 26, textAlign: 'left' }}
              onFocus={fieldFocus} onBlur={fieldBlur}
            />
          </div>
        </div>
        <div>
          <Label>شغل</Label>
          <input
            value={draft.job} onChange={e => set({ job: e.target.value })}
            placeholder="مثلاً: طراح محصول"
            style={fieldStyle} onFocus={fieldFocus} onBlur={fieldBlur}
          />
        </div>
      </div>

      {/* بیو */}
      <div style={{ marginBottom: 12 }}>
        <Label>کمی از خودم بگویم</Label>
        <textarea
          value={draft.bio} onChange={e => set({ bio: e.target.value })}
          placeholder="در چند جمله معرفی خودت بنویس — چه کار می‌کنی، چه چیزی دوست داری…"
          rows={3} maxLength={280}
          style={{ ...fieldStyle, resize: 'none', lineHeight: 1.8 }}
          onFocus={fieldFocus} onBlur={fieldBlur}
        />
        <div className="tabular" dir="ltr" style={{ fontSize: 9.5, color: 'var(--text-muted)', textAlign: 'left', marginTop: 2 }}>
          {toPersianNum((draft.bio || '').length)}/{toPersianNum(280)}
        </div>
      </div>

      {/* تولد + محل */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
        <div>
          <Label>تاریخ تولد {ageFrom(draft.birthday) != null && <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>· {toPersianNum(ageFrom(draft.birthday)!)} ساله</span>}</Label>
          <ShamsiDatePicker
            value={draft.birthday}
            onChange={iso => set({ birthday: iso })}
            wheelOnly
          />
        </div>
        <div>
          <Label>محل زندگی</Label>
          <input
            value={draft.location} onChange={e => set({ location: e.target.value })}
            placeholder="مثلاً: تهران"
            style={fieldStyle} onFocus={fieldFocus} onBlur={fieldBlur}
          />
        </div>
      </div>

      {/* وب‌سایت */}
      <div style={{ marginBottom: 14 }}>
        <Label>وب‌سایت / لینک شخصی</Label>
        <input
          value={draft.website} onChange={e => set({ website: e.target.value })}
          placeholder="example.com" dir="ltr"
          style={{ ...fieldStyle, textAlign: 'left' }} onFocus={fieldFocus} onBlur={fieldBlur}
        />
      </div>

      {/* دکمه‌ها */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button
          onClick={() => setEditing(false)}
          style={{
            padding: '9px 18px', borderRadius: 10, border: '1px solid var(--border)',
            background: 'transparent', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
          }}
        >انصراف</button>
        <button
          onClick={save}
          style={{
            padding: '9px 22px', borderRadius: 10, border: 'none',
            background: '#F2A65A', color: '#241B3A', fontSize: 13, fontWeight: 700,
            cursor: 'pointer', boxShadow: '0 2px 8px rgba(242,166,90,0.4)', fontFamily: 'inherit',
          }}
        >ذخیره</button>
      </div>
    </>
  )

  return createPortal(
    <div
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 220, background: 'rgba(36,27,58,0.6)',
        backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        className="fade-up"
        dir="rtl"
        style={{
          background: 'var(--bg-elevated)', borderRadius: 20, padding: 22,
          width: editing ? 470 : 380, maxWidth: '94vw', maxHeight: '92vh', overflowY: 'auto',
          boxShadow: '0 24px 64px rgba(0,0,0,0.3)', border: '1px solid var(--border)',
        }}
      >
        {/* سربرگ مشترک */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: editing ? 16 : 14 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
            {editing ? '✏️ ویرایش حساب کاربری' : '👤 حساب کاربری'}
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 18 }}>×</button>
        </div>

        {editing ? editCard : viewCard}
      </div>
    </div>,
    document.body,
  )
}

/** ردیف اطلاعات کارت نمایش */
function InfoRow({ icon, label, children }: { icon: string; label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12.5, color: 'var(--text-primary)' }}>
      <span style={{ fontSize: 14, flexShrink: 0 }}>{icon}</span>
      <span style={{ color: 'var(--text-muted)', fontSize: 11, minWidth: 62 }}>{label}</span>
      <span style={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{children}</span>
    </div>
  )
}
