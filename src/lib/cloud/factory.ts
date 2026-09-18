// ═══════════════════════════════════════════════════════════════════════════════
// Cloud Provider Factory — builds a CONNECTED CloudStorageProvider from the
// stored (encrypted) credential. Used by BackupManager UI and the Cloud Relay.
// ═══════════════════════════════════════════════════════════════════════════════

import type { CloudStorageProvider } from './providers'
import { getProviderById } from './registry'
import { getPrimaryProvider, loadCredential } from './credentials'
import { S3CloudProvider } from './s3-provider'
import { WebDavProvider } from './webdav-provider'
import { GoogleDriveProvider } from './google-drive-provider'
import { OneDriveProvider } from './onedrive-provider'

const S3_IDS = ['s3', 'parspack', 'liara', 'arvancloud']
const OAUTH_IDS = ['google-drive', 'onedrive']

/** Provider قابل‌اتصال برای این شناسه وجود دارد؟ (وضعیت صادقانه — بدون پشتیبانی ساختگی) */
export function isProviderImplemented(providerId: string): boolean {
  return S3_IDS.includes(providerId) || providerId === 'webdav' || OAUTH_IDS.includes(providerId)
}

export function createProviderInstance(providerId: string): CloudStorageProvider | null {
  if (S3_IDS.includes(providerId)) return new S3CloudProvider(providerId)
  if (providerId === 'webdav') return new WebDavProvider()
  if (providerId === 'google-drive') return new GoogleDriveProvider()
  if (providerId === 'onedrive') return new OneDriveProvider()
  return null
}

/**
 * Provider اصلیِ متصل‌شده را برمی‌گرداند — یا null اگر اتصالی نیست.
 * هرگز شبکه‌ای را بلاک نمی‌کند؛ فقط credential ذخیره‌شده را می‌خواند.
 */
export async function createConnectedPrimaryProvider(): Promise<CloudStorageProvider | null> {
  const primary = getPrimaryProvider()
  if (!primary) return null
  const meta = getProviderById(primary.providerId)
  const impl = createProviderInstance(primary.providerId)
  if (!meta || !impl) return null
  const cfg = await loadCredential(primary.providerId, meta.sensitiveFields)
  if (!cfg) return null
  await impl.connect(cfg)
  return impl
}
