// ═══════════════════════════════════════════════════════════════════════════════
// S3-Compatible Cloud Storage Provider
// Works with: AWS S3, Backblaze B2, Wasabi, MinIO, Parspack, Liara, ArvanCloud
// ═══════════════════════════════════════════════════════════════════════════════

import type {
  CloudStorageProvider, CloudFile, CloudFolder,
  StorageQuota, ConnectionStatus, ProviderMetadata,
} from './providers'
import { getProviderById } from './registry'
import { safeFetch } from '../electron-bridge'
import { withRetry, CloudError } from './retry'

export interface S3Config {
  endpoint: string
  region: string
  bucket: string
  accessKey: string
  secretKey: string
  pathPrefix?: string
}

const BACKUP_FOLDER = 'Personal Life OS'

// ─── S3 Signature V4 (minimal) ───────────────────────────────────────────────

async function hmac(key: CryptoKey | ArrayBuffer, data: string): Promise<ArrayBuffer> {
  const k = key instanceof ArrayBuffer
    ? await crypto.subtle.importKey('raw', key, 'HMAC', false, ['sign', 'verify'])
    : key
  return crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data))
}

async function hmacHex(key: CryptoKey | ArrayBuffer, data: string): Promise<string> {
  const buf = await hmac(key, data)
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data instanceof Uint8Array ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer : data)
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

async function makeSignedRequest(
  config: S3Config,
  method: string,
  path: string,
  body?: ArrayBuffer,
  contentType?: string,
): Promise<Record<string, string>> {
  const now = new Date()
  const dateStamp = now.toISOString().slice(0, 10).replace(/-/g, '')
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')

  const payloadHash = body
    ? await sha256Hex(body)
    : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'

  // Signing key chain
  const kDate = await hmac(
    await crypto.subtle.importKey('raw', new TextEncoder().encode('AWS4' + config.secretKey), 'HMAC', false, ['sign']),
    dateStamp,
  )
  const kRegion = await hmac(kDate, config.region || 'us-east-1')
  const kService = await hmac(kRegion, 's3')
  const kSigning = await hmac(kService, 'aws4_request')

  const host = new URL(config.endpoint).host
  const headers: Record<string, string> = {
    host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
  }
  if (contentType) headers['content-type'] = contentType

  const signedHeaderKeys = Object.keys(headers).sort()
  const canonicalHeaders = signedHeaderKeys.map(k => `${k}:${headers[k]}`).join('\n') + '\n'
  const signedHeaders = signedHeaderKeys.join(';')

  const canonicalRequest = [method, encodeURI(path), '', canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const credentialScope = `${dateStamp}/${config.region || 'us-east-1'}/s3/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256', amzDate, credentialScope,
    await sha256Hex(new TextEncoder().encode(canonicalRequest)),
  ].join('\n')

  const signature = await hmacHex(kSigning, stringToSign)

  return {
    ...headers,
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  }
}

/** درخواست امضاشده با retry خودکار برای خطاهای موقتی */
async function signedFetch(
  config: S3Config,
  method: string,
  path: string,
  body?: ArrayBuffer,
  contentType?: string,
): Promise<Response> {
  const headers = await makeSignedRequest(config, method, path, body, contentType)
  const url = `${config.endpoint}${path.startsWith('/') ? path : '/' + path}`
  return withRetry(() => safeFetch(url, {
    method,
    headers: { ...headers, ...(contentType ? { 'Content-Type': contentType } : {}) },
    body,
  }))
}

/** خطای HTTP → CloudError با وضعیت transient مناسب */
async function ensureOk(res: Response, action: string): Promise<Response> {
  if (res.ok || res.status === 207) return res
  const transient = res.status === 429 || res.status >= 500 || res.status === 408
  throw new CloudError(`${action} failed: ${res.status}`, res.status, transient)
}

// ─── S3 Provider Implementation ──────────────────────────────────────────────

export class S3CloudProvider implements CloudStorageProvider {
  readonly metadata: ProviderMetadata
  private status: ConnectionStatus = 'disconnected'
  private config: S3Config | null = null

  constructor(providerId: string = 's3') {
    this.metadata = getProviderById(providerId) || getProviderById('s3')!
  }

  async connect(config: Record<string, string>): Promise<void> {
    this.config = {
      endpoint: config.endpoint,
      region: config.region || 'us-east-1',
      bucket: config.bucket,
      accessKey: config.accessKey,
      secretKey: config.secretKey,
      pathPrefix: config.pathPrefix,
    }
    this.status = 'connected'
  }

  async disconnect(): Promise<void> {
    this.config = null
    this.status = 'disconnected'
  }

  async testConnection(config: Record<string, string>): Promise<{ ok: boolean; message: string }> {
    const s3Config: S3Config = {
      endpoint: config.endpoint,
      region: config.region || 'us-east-1',
      bucket: config.bucket,
      accessKey: config.accessKey,
      secretKey: config.secretKey,
    }

    // پایپ‌لاین کامل تست (spec §34):
    // آپلود آبجکت تستی → دانلود → مقایسه → حذف — هیچ فایل واقعی دست‌نخورده نمی‌ماند
    const testKey = `/${s3Config.bucket}/.lifeos-connection-test.txt`
    const testBody = new TextEncoder().encode('lifeos-connection-test')
    try {
      // 1. Upload test object
      const putRes = await signedFetch(s3Config, 'PUT', testKey, testBody.buffer as ArrayBuffer, 'text/plain')
      await ensureOk(putRes, 'Upload test')

      // 2. Download & verify
      const getRes = await signedFetch(s3Config, 'GET', testKey)
      await ensureOk(getRes, 'Download test')
      const text = new TextDecoder().decode(await getRes.arrayBuffer())
      if (text !== 'lifeos-connection-test') {
        return { ok: false, message: 'محتوای دانلودشده با آپلودشده مطابقت ندارد.' }
      }

      // 3. Delete test object (always cleaned up)
      const delRes = await signedFetch(s3Config, 'DELETE', testKey)
      await ensureOk(delRes, 'Delete test')

      return { ok: true, message: 'اتصال کامل و سالم است ✓ (آپلود، دانلود و حذف تست شد)' }
    } catch (e) {
      // تلاش برای پاک‌کردن آبجکت تستی در صورت خطا
      try { await signedFetch(s3Config, 'DELETE', testKey) } catch { /* ignore */ }
      const status = (e as CloudError).status
      if (status === 403) return { ok: false, message: 'دسترسی رد شد — Access Key یا Secret Key اشتباه است.' }
      if (status === 404) return { ok: false, message: 'Bucket پیدا نشد — نام Bucket را بررسی کنید.' }
      const { translateCloudError } = await import('./retry')
      return { ok: false, message: translateCloudError(e) }
    }
  }

  async createBackupFolder(): Promise<CloudFolder> {
    if (!this.config) throw new Error('Not connected')
    try {
      return await this.createFolder('/', BACKUP_FOLDER)
    } catch {
      // Folder might already exist
      return { id: BACKUP_FOLDER, name: BACKUP_FOLDER, path: `/${BACKUP_FOLDER}/`, parentId: null }
    }
  }

  async uploadFile(folderPath: string, fileName: string, data: ArrayBuffer, mimeType = 'application/octet-stream'): Promise<CloudFile> {
    if (!this.config) throw new Error('Not connected')
    const prefix = this.config.pathPrefix || ''
    const key = `${prefix}${folderPath.replace(/^\//, '')}${fileName}`

    const res = await signedFetch(this.config, 'PUT', `/${this.config.bucket}/${key}`, data, mimeType)
    await ensureOk(res, 'Upload')

    return {
      id: key, name: fileName, path: `/${key}`, size: data.byteLength,
      mimeType, createdAt: Date.now(), modifiedAt: Date.now(),
    }
  }

  async downloadFile(fileIdOrPath: string): Promise<ArrayBuffer> {
    if (!this.config) throw new Error('Not connected')
    const prefix = this.config.pathPrefix || ''
    const key = fileIdOrPath.startsWith('/') ? fileIdOrPath.slice(1) : fileIdOrPath
    const fullKey = key.startsWith(prefix) ? key : `${prefix}${key}`

    const res = await signedFetch(this.config, 'GET', `/${this.config.bucket}/${fullKey}`)
    await ensureOk(res, 'Download')
    return res.arrayBuffer()
  }

  async deleteFile(fileIdOrPath: string): Promise<void> {
    if (!this.config) throw new Error('Not connected')
    const prefix = this.config.pathPrefix || ''
    const key = fileIdOrPath.startsWith('/') ? fileIdOrPath.slice(1) : fileIdOrPath
    const fullKey = key.startsWith(prefix) ? key : `${prefix}${key}`

    const res = await signedFetch(this.config, 'DELETE', `/${this.config.bucket}/${fullKey}`)
    if (!res.ok && res.status !== 404) await ensureOk(res, 'Delete')
  }

  async listFiles(folderPath: string): Promise<CloudFile[]> {
    if (!this.config) throw new Error('Not connected')
    const prefix = this.config.pathPrefix || ''
    const folder = folderPath.startsWith('/') ? folderPath.slice(1) : folderPath
    const listPrefix = `${prefix}${folder}`.replace(/\/$/, '/') + ''

    const res = await signedFetch(this.config, 'GET',
      `/${this.config.bucket}?prefix=${encodeURIComponent(listPrefix)}&delimiter=/&list-type=2`)
    await ensureOk(res, 'List')

    const text = await res.text()
    const files: CloudFile[] = []

    // Parse XML — match each <Contents> block so Key/Size/LastModified stay paired
    for (const m of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const block = m[1]
      const key = block.match(/<Key>([^<]*)<\/Key>/)?.[1]
      if (!key || key.endsWith('/')) continue // skip folder markers
      const size = parseInt(block.match(/<Size>(\d+)<\/Size>/)?.[1] || '0', 10)
      const lastModified = block.match(/<LastModified>([^<]*)<\/LastModified>/)?.[1]
      const modifiedAt = lastModified ? Date.parse(lastModified) : NaN
      const name = decodeURIComponent(key.split('/').pop() || key)
      files.push({
        id: key, name, path: `/${key}`, size: isNaN(size) ? 0 : size,
        mimeType: 'application/octet-stream',
        createdAt: isNaN(modifiedAt) ? Date.now() : modifiedAt,
        modifiedAt: isNaN(modifiedAt) ? Date.now() : modifiedAt,
      })
    }

    return files
  }

  async listFolders(folderPath: string = ''): Promise<CloudFolder[]> {
    if (!this.config) throw new Error('Not connected')
    const prefix = this.config.pathPrefix || ''
    const folder = folderPath.startsWith('/') ? folderPath.slice(1) : folderPath
    const listPrefix = `${prefix}${folder}`.replace(/\/$/, '/')
    if (!listPrefix) return []

    const res = await signedFetch(this.config, 'GET',
      `/${this.config.bucket}?prefix=${encodeURIComponent(listPrefix)}&delimiter=/&list-type=2`)
    await ensureOk(res, 'List folders')

    const text = await res.text()
    const folders: CloudFolder[] = []
    for (const m of text.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)) {
      const p = m[1].match(/<Prefix>([^<]*)<\/Prefix>/)?.[1]
      if (!p || p === listPrefix) continue
      const name = p.replace(/\/$/, '').split('/').pop() || p
      folders.push({ id: p, name: decodeURIComponent(name), path: `/${p}`, parentId: null })
    }
    return folders
  }

  async createFolder(parentPath: string, name: string): Promise<CloudFolder> {
    if (!this.config) throw new Error('Not connected')
    const prefix = this.config.pathPrefix || ''
    const path = `${prefix}${parentPath.replace(/^\//, '')}${name}/`

    const res = await signedFetch(this.config, 'PUT', `/${this.config.bucket}/${path}`, new ArrayBuffer(0))
    if (!res.ok && res.status !== 405) await ensureOk(res, 'Create folder')

    return { id: path, name, path: `/${path}`, parentId: null }
  }

  async getFileMetadata(): Promise<CloudFile | null> { return null }

  async getStorageUsage(): Promise<StorageQuota> {
    // S3 خودش Quota ندارد — حجم مصرفی واقعی با جمع‌کردن اندازه‌ی همه‌ی آبجکت‌ها
    // حساب می‌شود؛ سقف فضا نامشخص است (-1) و UI باید «نامشخص» نشان دهد (spec §35)
    if (!this.config) throw new Error('Not connected')
    try {
      const res = await signedFetch(this.config, 'GET',
        `/${this.config.bucket}?list-type=2&prefix=${encodeURIComponent(this.config.pathPrefix || '')}`)
      await ensureOk(res, 'Storage usage')
      const text = await res.text()
      let used = 0
      for (const m of text.matchAll(/<Size>(\d+)<\/Size>/g)) used += parseInt(m[1])
      return { used, total: -1, available: -1 }
    } catch {
      return { used: 0, total: -1, available: -1 }
    }
  }

  getStatus(): ConnectionStatus { return this.status }

  validateConfig(config: Record<string, string>): { valid: boolean; errors: string[] } {
    const errors: string[] = []
    if (!config.endpoint) errors.push('Endpoint الزامی است')
    if (!config.bucket) errors.push('Bucket Name الزامی است')
    if (!config.accessKey) errors.push('Access Key الزامی است')
    if (!config.secretKey) errors.push('Secret Key الزامی است')
    return { valid: errors.length === 0, errors }
  }
}
