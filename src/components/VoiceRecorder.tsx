// ═══════════════════════════════════════════════════════════════════════════════
// VoiceRecorder — ضبط صوت برای ژورنال‌نویسی
//
// با MediaRecorder بومی مرورگر (بدون وابستگی جدید): ضبط → توقف → پخش/حذف.
// خروجی data-URL (data:audio/...;base64,…) برمی‌گردد تا داخل رکورد روز در
// IndexedDB ذخیره شود و بعد از رفرش هم پخش‌شدنی بماند.
// اجازه‌ی میکروفون گرفته نشود → پیام فارسیِ راهنما (بدون کرش).
// ═══════════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react'

/** ثانیه‌ی خواندنی — ۶۵ → ۰۱:۰۵ */
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function VoiceRecorder({ value, onChange, disabled }: {
  /** data-URL ضبط فعلی (undefined = ندارد) */
  value?: string
  onChange: (dataUrl: string | undefined) => void
  disabled?: boolean
}) {
  const [state, setState] = useState<'idle' | 'recording' | 'denied' | 'error'>('idle')
  const [seconds, setSeconds] = useState(0)
  const [playing, setPlaying] = useState(false)
  const mediaRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  // پاک‌کاری هنگام unmount — استریم میکروفون و تایمر هرگز نباید جا بمانند
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    if (timerRef.current) window.clearInterval(timerRef.current)
    audioRef.current?.pause()
  }, [])

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }) // گفتار — ۳۲kbps کافی است؛ حجمِ سینک هم کوچک می‌ماند
      chunksRef.current = []
      rec.ondataavailable = ev => { if (ev.data.size > 0) chunksRef.current.push(ev.data) }
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' })
        const reader = new FileReader()
        reader.onloadend = () => {
          onChange(reader.result as string)
          streamRef.current?.getTracks().forEach(t => t.stop())
          streamRef.current = null
        }
        reader.readAsDataURL(blob)
      }
      rec.start()
      mediaRef.current = rec
      setSeconds(0)
      timerRef.current = window.setInterval(() => setSeconds(s => {
        // محافظ ۵ دقیقه‌ای — ضبط فراموش‌شده نباید بی‌نهایت بزرگ شود
        if (s >= 300) { stop() ; return s }
        return s + 1
      }), 1000)
      setState('recording')
    } catch (err) {
      //NotAllowedError → کاربر اجازه نداد؛ بقیه → خطای میکروفون/مرورگر
      setState(err instanceof DOMException && err.name === 'NotAllowedError' ? 'denied' : 'error')
    }
  }

  const stop = () => {
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null }
    mediaRef.current?.stop()
    mediaRef.current = null
    setState('idle')
    setSeconds(0)
  }

  const del = () => {
    audioRef.current?.pause()
    setPlaying(false)
    onChange(undefined)
  }

  const togglePlay = () => {
    if (!value) return
    if (!audioRef.current) {
      const a = new Audio(value)
      a.onended = () => setPlaying(false)
      audioRef.current = a
    } else if (audioRef.current.src !== value) {
      audioRef.current.src = value
    }
    if (playing) { audioRef.current.pause(); setPlaying(false) }
    else { audioRef.current.play().catch(() => setPlaying(false)); setPlaying(true) }
  }

  // ─── حالت ضبط‌شده: پخش / حذف ───
  if (value) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 11, background: 'var(--bg-hover)', border: '1px solid var(--border)' }}>
        <button
          onClick={togglePlay}
          disabled={disabled}
          title={playing ? 'توقف پخش' : 'پخش ضبط'}
          style={{
            width: 34, height: 34, borderRadius: '50%', border: 'none', cursor: 'pointer',
            background: 'var(--accent)', color: 'white', fontSize: 13,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >{playing ? '⏸' : '▶'}</button>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>🎙 ضبط صوت روز</span>
        <span style={{ flex: 1, fontSize: 10.5, color: 'var(--text-muted)' }}>ذخیره شد — بعد از رفرش هم پخش می‌شود</span>
        <button
          onClick={del}
          disabled={disabled}
          title="حذف ضبط"
          style={{
            padding: '4px 10px', borderRadius: 8, border: '1px solid var(--border)',
            background: 'transparent', color: 'var(--text-muted)', fontSize: 10.5, cursor: 'pointer', fontFamily: 'inherit',
          }}
        >حذف</button>
      </div>
    )
  }

  // ─── حالت عادی: دکمه‌ی ضبط ───
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {state === 'recording' ? (
          <button
            onClick={stop}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '9px 16px', borderRadius: 11,
              border: 'none', cursor: 'pointer', fontFamily: 'inherit',
              background: '#E05A5A', color: 'white', fontSize: 12.5, fontWeight: 800,
              boxShadow: '0 2px 10px rgba(224,90,90,0.35)',
            }}
          >
            <span style={{ width: 9, height: 9, borderRadius: '50%', background: 'white', animation: 'pulse-glow 1.2s infinite' }} />
            توقف ضبط · {fmt(seconds)}
          </button>
        ) : (
          <button
            onClick={start}
            disabled={disabled}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '9px 16px', borderRadius: 11,
              border: '1.5px solid var(--border)', cursor: 'pointer', fontFamily: 'inherit',
              background: 'var(--bg-hover)', color: 'var(--text-primary)', fontSize: 12.5, fontWeight: 700,
            }}
          >
            🎙 ضبط صوت
          </button>
        )}
        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          {state === 'denied' ? 'اجازه‌ی میکروفون داده نشد — از تنظیمات مرورگر فعالش کن'
            : state === 'error' ? 'ضبط ممکن نشد — میکروفون را چک کن'
            : state === 'recording' ? 'در حال ضبط… حرفت را بزن'
            : 'اختیاری — صدای‌ات را برای این روز ثبت کن'}
        </span>
      </div>
    </div>
  )
}
