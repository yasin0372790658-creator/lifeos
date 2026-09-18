// ═══════════════════════════════════════════════════════════════════════════════
// Timer utils — shared completion feedback for FocusTimer page AND timed habits.
// ═══════════════════════════════════════════════════════════════════════════════

/** آژیر کوتاه سه‌نتی — بدون فایل صوتی (WebAudio) */
export function playChime(): void {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const notes = [660, 880, 1100]
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain); gain.connect(ctx.destination)
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + 0.02 + i * 0.16)
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2 + i * 0.16)
      osc.start(ctx.currentTime + i * 0.16)
      osc.stop(ctx.currentTime + 0.24 + i * 0.16)
    })
    setTimeout(() => ctx.close().catch(() => {}), 1500)
  } catch { /* audio unavailable — silent fallback */ }
}

export function sendNotification(title: string, body: string): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    new Notification(title, { body, silent: true })
  } catch { /* ignore */ }
}

/** روی تعامل کاربر صدا زده می‌شود — بدون مزاحمت */
export function requestNotificationPermission(): void {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
  } catch { /* ignore */ }
}
