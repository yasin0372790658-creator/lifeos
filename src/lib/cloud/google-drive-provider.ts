// ═══════════════════════════════════════════════════════════════════════════════
// Google Drive Provider — official Drive API v3, OAuth 2.0 + PKCE (§16).
//
//  • Scope: https://www.googleapis.com/auth/drive.appdata
//    → The app can ONLY see its own hidden application data folder.
//    It CANNOT read, list, or modify any other file in the user's Drive.
//    This is the narrowest scope that satisfies our storage needs.
//  • OAuth runs through the main process (system browser + loopback + PKCE);
//    the user's Google password is never seen by LifeOS.
//  • All requests go through safeFetch (main-process network, CORS-safe).
// ═══════════════════════════════════════════════════════════════════════════════

import type {
  CloudStorageProvider, CloudFile, CloudFolder,
  StorageQuota, ConnectionStatus, ProviderMetadata,
} from './providers'
import { getProviderById } from './registry'
import { safeFetch } from '../electron-bridge'
import { getValidAccessToken, storeNewTokens, clearTokens, type OAuthTokenSet } from './oauth-tokens'
import { CloudError, withRetry } from './retry'

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3'
const APP_FOLDER = 'appDataFolder'
const FOLDER_MIME = 'application/vnd.google-apps.folder'

export interface GoogleDriveConfig {
  clientId: string
  /** filled after the OAuth flow completes */
  accessToken?: string
  refreshToken?: string | null
  expiresAt?: number
  scope?: string
}

async function ensureOk(res: Response, action: string): Promise<Response> {
  if (res.ok) return res
  const transient = res.status === 429 || res.status >= 500 || res.status === 408
  const body = await res.text().catch(() => '')
  if (res.status === 401) throw new CloudError(`${action}: توکن منقضی است — دوباره وارد شوید`, 401, false)
  if (res.status === 403 && body.includes('storageQuotaExceeded')) {
    throw new CloudError(`${action}: فضای گوگل پر است`, res.status, false)
  }
  throw new CloudError(`${action} failed: ${res.status}`, res.status, transient)
}

/** Multipart/related body for metadata+content upload (pure, testable). */
export function buildMultipartBody(metadata: Record<string, unknown>, content: Uint8Array, boundary: string): Uint8Array {
  const enc = new TextEncoder()
  const head = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
  )
  const tail = enc.encode(`\r\n--${boundary}--\r\n`)
  const body = new Uint8Array(head.byteLength + content.byteLength + tail.byteLength)
  body.set(head, 0)
  body.set(content, head.byteLength)
  body.set(tail, head.byteLength + content.byteLength)
  return body
}

export class GoogleDriveProvider implements CloudStorageProvider {
  readonly metadata: ProviderMetadata
  private status: ConnectionStatus = 'disconnected'
  private config: GoogleDriveConfig | null = null
  /** path → folderId session cache */
  private folderCache = new Map<string, string>()

  constructor() {
    this.metadata = getProviderById('google-drive')!
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  async connect(config: Record<string, string>): Promise<void> {
    // After the OAuth wizard the credential contains the token set
    this.config = {
      clientId: config.clientId,
      accessToken: config.accessToken,
      refreshToken: config.refreshToken,
      expiresAt: config.expiresAt ? Number(config.expiresAt) : undefined,
      scope: config.scope,
    }
    this.status = 'connected'
  }

  async disconnect(): Promise<void> {
    await clearTokens('google-drive')
    this.config = null
    this.status = 'disconnected'
  }

  /**
   * Full OAuth login — opens the system browser (main process handles the
   * loopback server + PKCE). Returns tokens to be saved as the credential.
   */
  async oauthLogin(clientId: string): Promise<OAuthTokenSet & { clientId: string }> {
    if (!clientId) throw new Error('Client ID الزامی است')
    const { startOAuthFlow } = await import('../electron-bridge')
    const tokens = await startOAuthFlow({
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      clientId,
      scope: 'https://www.googleapis.com/auth/drive.appdata',
    })
    await storeNewTokens('google-drive', tokens, 'https://oauth2.googleapis.com/token', clientId)
    this.status = 'connected'
    return { ...tokens, clientId }
  }

  private async authHeader(): Promise<string> {
    const token = await getValidAccessToken('google-drive')
    if (!token) throw new CloudError('احراز هویت منقضی است — دوباره به Google Drive وصل شوید', 401, false)
    return `Bearer ${token}`
  }

  private async driveFetch(path: string, init: RequestInit = {}, api: string = API): Promise<Response> {
    const auth = await this.authHeader()
    return withRetry(() => safeFetch(`${api}${path}`, {
      ...init,
      headers: { Authorization: auth, ...(init.headers || {}) },
    }))
  }

  // ── Path helpers (folders under appDataFolder) ──────────────────────────────

  private async findChild(folderId: string | typeof APP_FOLDER, name: string, mimeType?: string): Promise<{ id: string; mimeType: string } | null> {
    const clauses = [`'${folderId}' in parents`, `name = '${name.replace(/'/g, "\\'")}'`, 'trashed = false']
    if (mimeType) clauses.push(`mimeType = '${mimeType}'`)
    const res = await this.driveFetch(`/files?q=${encodeURIComponent(clauses.join(' and '))}&fields=files(id,mimeType)&pageSize=5`)
    await ensureOk(res, 'Find')
    const data = await res.json()
    return data.files?.[0] ?? null
  }

  /** Resolve (and create when missing) a folder path like "Personal Life OS/sync" */
  async resolveFolderPath(path: string): Promise<string> {
    const segments = path.split('/').filter(Boolean)
    let parentId: string = APP_FOLDER
    let cacheKey = ''
    for (const seg of segments) {
      cacheKey = cacheKey ? `${cacheKey}/${seg}` : seg
      const cached = this.folderCache.get(cacheKey)
      if (cached) { parentId = cached; continue }
      const existing = await this.findChild(parentId, seg, FOLDER_MIME)
      if (existing) {
        this.folderCache.set(cacheKey, existing.id)
        parentId = existing.id
      } else {
        const created = await this.driveFetch('/files?fields=id', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: seg, mimeType: FOLDER_MIME, parents: [parentId] }),
        })
        await ensureOk(created, 'Create folder')
        const data = await created.json()
        this.folderCache.set(cacheKey, data.id)
        parentId = data.id
      }
    }
    return parentId
  }

  // ── Core operations ──────────────────────────────────────────────────────────

  async testConnection(_config?: Record<string, string>): Promise<{ ok: boolean; message: string }> {
    try {
      // آپلود → خواندن → حذف یک فایل تستی کوچک داخل پوشه‌ی اختصاصی اپ
      const name = '.lifeos-connection-test'
      const body = new TextEncoder().encode('lifeos-test')
      const boundary = `lifeos${Date.now()}`
      const created = await this.driveFetch('/files?uploadType=multipart&fields=id', {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: buildMultipartBody({ name, parents: [APP_FOLDER] }, body, boundary) as any,
      }, UPLOAD_API)
      await ensureOk(created, 'Upload test')
      const fileId = (await created.json()).id

      const got = await this.driveFetch(`/files/${fileId}?alt=media`)
      await ensureOk(got, 'Download test')
      const text = new TextDecoder().decode(await got.arrayBuffer())
      await this.driveFetch(`/files/${fileId}`, { method: 'DELETE' }).catch(() => null)

      if (text !== 'lifeos-test') return { ok: false, message: 'محتوای دانلودشده مطابقت ندارد.' }
      return { ok: true, message: 'اتصال Google Drive سالم است ✓ (فقط به پوشه‌ی اختصاصی اپ دسترسی دارد)' }
    } catch (e) {
      return { ok: false, message: (e as Error).message }
    }
  }

  async createBackupFolder(): Promise<CloudFolder> {
    const id = await this.resolveFolderPath('Personal Life OS')
    return { id, name: 'Personal Life OS', path: '/Personal Life OS/', parentId: null }
  }

  async uploadFile(folderPath: string, fileName: string, data: ArrayBuffer, _mimeType = 'application/octet-stream'): Promise<CloudFile> {
    const parentId = await this.resolveFolderPath(folderPath)
    const boundary = `lifeos${Date.now()}`
    const res = await this.driveFetch('/files?uploadType=multipart&fields=id,size', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: buildMultipartBody({ name: fileName, parents: [parentId] }, new Uint8Array(data), boundary) as any,
    }, UPLOAD_API)
    await ensureOk(res, 'Upload')
    const data2 = await res.json()
    return {
      id: data2.id, name: fileName, path: `/${folderPath}/${fileName}`,
      size: data2.size ? Number(data2.size) : data.byteLength,
      mimeType: _mimeType, createdAt: Date.now(), modifiedAt: Date.now(),
    }
  }

  async downloadFile(fileIdOrPath: string): Promise<ArrayBuffer> {
    // Accepts a Drive file ID (preferred) or a "/folder/file" path
    let fileId = fileIdOrPath
    if (fileIdOrPath.includes('/')) {
      const segments = fileIdOrPath.split('/').filter(Boolean)
      const name = segments.pop()!
      const parentPath = segments.join('/')
      const parentId = parentPath ? await this.resolveFolderPath(parentPath) : APP_FOLDER
      const found = await this.findChild(parentId, name)
      if (!found) throw new CloudError('فایل پیدا نشد', 404, false)
      fileId = found.id
    }
    const res = await this.driveFetch(`/files/${fileId}?alt=media`)
    await ensureOk(res, 'Download')
    return res.arrayBuffer()
  }

  async deleteFile(fileIdOrPath: string): Promise<void> {
    let fileId = fileIdOrPath
    if (fileIdOrPath.includes('/')) {
      const segments = fileIdOrPath.split('/').filter(Boolean)
      const name = segments.pop()!
      const parentPath = segments.join('/')
      const parentId = parentPath ? await this.resolveFolderPath(parentPath) : APP_FOLDER
      const found = await this.findChild(parentId, name)
      if (!found) return // already gone — idempotent
      fileId = found.id
    }
    const res = await this.driveFetch(`/files/${fileId}`, { method: 'DELETE' })
    if (!res.ok && res.status !== 404 && res.status !== 204) await ensureOk(res, 'Delete')
  }

  async listFiles(folderPath: string): Promise<CloudFile[]> {
    const parentId = folderPath && folderPath !== '/'
      ? await this.resolveFolderPath(folderPath)
      : APP_FOLDER
    const q = `'${parentId}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`
    const res = await this.driveFetch(`/files?q=${encodeURIComponent(q)}&fields=files(id,name,size,modifiedTime)&pageSize=200`)
    await ensureOk(res, 'List')
    const data = await res.json()
    return (data.files || []).map((f: any) => ({
      id: f.id, name: f.name, path: `/${folderPath}/${f.name}`.replace(/\/+/g, '/'),
      size: Number(f.size || 0), mimeType: 'application/octet-stream',
      createdAt: Date.parse(f.modifiedTime) || Date.now(),
      modifiedAt: Date.parse(f.modifiedTime) || Date.now(),
    }))
  }

  async listFolders(parentPath: string = ''): Promise<CloudFolder[]> {
    const parentId = parentPath && parentPath !== '/' ? await this.resolveFolderPath(parentPath) : APP_FOLDER
    const q = `'${parentId}' in parents and trashed = false and mimeType = '${FOLDER_MIME}'`
    const res = await this.driveFetch(`/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=100`)
    await ensureOk(res, 'List folders')
    const data = await res.json()
    return (data.files || []).map((f: any) => ({
      id: f.id, name: f.name,
      path: `/${parentPath}/${f.name}`.replace(/\/+/g, '/'),
      parentId: null,
    }))
  }

  async createFolder(parentPath: string, name: string): Promise<CloudFolder> {
    const parentId = await this.resolveFolderPath(parentPath)
    const res = await this.driveFetch('/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
    })
    await ensureOk(res, 'Create folder')
    const data = await res.json()
    const path = `/${parentPath}/${name}`.replace(/\/+/g, '/')
    this.folderCache.set(path.replace(/^\//, ''), data.id)
    return { id: data.id, name, path, parentId: null }
  }

  async getFileMetadata(): Promise<CloudFile | null> { return null }

  async getStorageUsage(): Promise<StorageQuota> {
    try {
      const res = await this.driveFetch('/about?fields=storageQuota')
      await ensureOk(res, 'Quota')
      const q = (await res.json()).storageQuota || {}
      const total = q.limit != null ? Number(q.limit) : -1
      const used = q.usage != null ? Number(q.usage) : 0
      return { used, total, available: total >= 0 ? Math.max(0, total - used) : -1 }
    } catch {
      return { used: 0, total: -1, available: -1 }
    }
  }

  getStatus(): ConnectionStatus { return this.status }

  validateConfig(config: Record<string, string>): { valid: boolean; errors: string[] } {
    const errors: string[] = []
    if (!config.clientId) errors.push('OAuth Client ID الزامی است')
    return { valid: errors.length === 0, errors }
  }
}
