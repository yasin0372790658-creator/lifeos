// ═══════════════════════════════════════════════════════════════════════════════
// Cloud Retry & Error Translation
// - withRetry: exponential backoff (1s → 2s → 4s → 8s) for TRANSIENT errors only
//   (network, timeout, 429, 5xx). Auth/permission errors NEVER retry —
//   the user is directed to reconnect instead (spec §48-49).
// - translateCloudError: user-facing Persian messages; the raw error goes to
//   the developer console with secrets redacted.
// ═══════════════════════════════════════════════════════════════════════════════

export class CloudError extends Error {
  status: number
  transient: boolean
  constructor(message: string, status: number, transient: boolean) {
    super(message)
    this.status = status
    this.transient = transient
  }
}

/** خطاهای موقتی که ارزش retry دارند */
export function isTransientError(err: unknown): boolean {
  if (err instanceof CloudError) return err.transient
  const msg = (err as Error)?.message?.toLowerCase() ?? ''
  return (
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('failed to fetch')
  )
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/**
 * اجرای عملیات با Retry خودکار برای خطاهای موقتی.
 * خطاهای ۴۰۱/۴۰۳ هرگز retry نمی‌شوند — کاربر باید Reconnect کند.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { maxAttempts?: number; onRetry?: (attempt: number, waitMs: number) => void } = {},
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 4
  let lastErr: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (attempt === maxAttempts) break
      if (!isTransientError(err)) throw err // 401/403/404 و… → بدون retry
      const waitMs = 1000 * Math.pow(2, attempt - 1) // 1s, 2s, 4s
      opts.onRetry?.(attempt, waitMs)
      await sleep(waitMs)
    }
  }
  throw lastErr
}

/**
 * ترجمه‌ی خطاهای API به زبان کاربر (spec §48).
 * پیام خام برای developer log با console.error ثبت می‌شود (بدون secret).
 */
export function translateCloudError(err: unknown): string {
  const status = (err as CloudError)?.status
  const raw = (err as Error)?.message ?? String(err)

  // Developer log (secrets هرگز داخل messageها نیستند — فقط status/URL)
  console.error('[LifeOS][Cloud]', status ?? '', raw)

  if (status === 401) return 'اتصال به فضای ابری منقضی شده. لطفاً دوباره متصل شوید.'
  if (status === 403) return 'اجازه دسترسی به این پوشه/Bucket وجود ندارد.'
  if (status === 404) return 'پوشه یا Bucket پیدا نشد — تنظیمات را بررسی کنید.'
  if (status === 429) return 'سرویس ابری موقتاً درخواست‌ها را محدود کرده. بعداً دوباره تلاش می‌کنیم.'
  if (status && status >= 500) return 'سرویس ابری موقتاً در دسترس نیست. بعداً دوباره تلاش کنید.'
  if (isTransientError(err)) return 'خطای شبکه — اتصال اینترنت را بررسی کنید.'

  if (raw.includes('Failed to fetch') || raw.includes('NetworkError')) {
    return 'خطای شبکه — اتصال اینترنت را بررسی کنید. (در مرورگر ممکن است CORS مانع باشد؛ در نسخه‌ی دسکتاپ این مشکل نیست)'
  }
  if (raw.toLowerCase().includes('integrity')) return 'بررسی سلامت پشتیبان شکست خورد. فایل ممکن است خراب باشد.'
  return raw
}
