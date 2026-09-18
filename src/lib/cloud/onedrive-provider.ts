// ═══════════════════════════════════════════════════════════════════════════════
// OneDrive Provider — official Microsoft Graph API, OAuth 2.0 + PKCE (§17).
//
//  • Scope: Files.ReadWrite.AppFolder + User.Read (offline_access for refresh)
//    → The app can ONLY access its own special approot folder.
//  • OAuth loopback + PKCE run in the Electron main process; Microsoft
//    passwords are never collected or stored.
//  • All network traffic goes through safeFetch (main process).
// ═══════════════════════════════════════════════════════════════════════════════

import type {
  CloudStorageProvider, CloudFile, CloudFolder,
  StorageQuota, ConnectionStatus, ProviderMetadata,
} from './providers'
import { getProviderById } from './registry'
import { safeFetch } from '../electron-bridge'
import { getValidAccessToken, storeNewTokens, clearTokens, type OAuthTokenSet } from './oauth-tokens'
import { CloudError, withRetry } from './retry'

const GRAPH = 'https://graph.microsoft.com/v1.0'
const APP_ROOT = 'me/drive/special/approot'
const SCOPE = 'Files.ReadWrite.AppFolder User.Read offline_access'

export interface OneDriveConfig {
  clientId: string
  accessToken?: string
  refreshToken?: string | null
  expiresAt?: number
  scope?: string
}

async function ensureOk(res: Response, action: string): Promise<Response> {
  if (res.ok) return res
  const transient = res.status === 429 || res.status >= 500 || res.status === 408
  if (res.status === 401) throw new CloudError(`${action}: احراز هویت منقضی است`, 401, false)
  throw new CloudError(`${action} failed: ${res.status}`, res.status, transient)
}

export class OneDriveProvider implements CloudStorageProvider {
  readonly metadata: ProviderMetadata
  private status: ConnectionStatus = 'disconnected'
  private config: OneDriveConfig | null = null
  private pathCache = new Map<string, string>()

  constructor() {
    this.metadata = getProviderById('onedrive')!
  }

  async connect(config: Record<string, string>): Promise<void> {
    this.config = { clientId: config.clientId }
    this.status = 'connected'
  }

  async disconnect(): Promise<void> {
    await clearTokens('onedrive')
    this.config = null
    this.status = 'disconnected'
  }

  async oauthLogin(clientId: string): Promise<OAuthTokenSet & { clientId: string }> {
    if (!clientId) throw new Error('Client ID الزامی است')
    const { startOAuthFlow } = await import('../electron-bridge')
    const tokens = await startOAuthFlow({
      authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
      tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      clientId,
      scope: SCOPE,
    })
    await storeNewTokens('onedrive', tokens, 'https://login.microsoftonline.com/common/oauth2/v2.0/token', clientId)
    this.status = 'connected'
    return { ...tokens, clientId }
  }

  private async graphFetch(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await getValidAccessToken('onedrive')
    if (!token) throw new CloudError('احراز هویت منقضی است — دوباره به OneDrive وصل شوید', 401, false)
    return withRetry(() => safeFetch(`${GRAPH}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
    }))
  }

  /** Resolve "/Personal Life OS/sync" → approot-relative item id */
  async resolveFolderPath(path: string): Promise<string> {
    const segments = path.split('/').filter(Boolean)
    let currentPath = ''
    for (const seg of segments) {
      currentPath = currentPath ? `${currentPath}/${seg}` : seg
      const cached = this.pathCache.get(currentPath)
      if (cached) continue
      const parentApi = currentPath === seg
        ? `${APP_ROOT}:/`
        : `${APP_ROOT}:/${currentPath.split('/').slice(0, -1).join('/')}:`
      // ensure parent chain exists, then create child if missing
      const url = `${parentApi}/${encodeURIComponent(seg)}`
      const probe = await this.graphFetch(`${url}?$select=id`).catch(() => null)
      if (probe && probe.ok) continue
      const createParent = currentPath === seg ? APP_ROOT : `${APP_ROOT}:/${currentPath.split('/').slice(0, -1).join('/')}:`
      const created = await this.graphFetch(`${createParent}/children`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: seg, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
      })
      if (!created.ok && created.status !== 409) await ensureOk(created, 'Create folder')
      this.pathCache.set(currentPath, 'resolved')
    }
    const finalUrl = segments.length === 0
      ? APP_ROOT
      : `${APP_ROOT}:/${segments.map(encodeURIComponent).join('/')}`
    const res = await this.graphFetch(`${finalUrl}?$select=id`)
    await ensureOk(res, 'Resolve folder')
    return (await res.json()).id
  }

  async testConnection(_config?: Record<string, string>): Promise<{ ok: boolean; message: string }> {
    try {
      const name = '.lifeos-connection-test'
      const content = new TextEncoder().encode('lifeos-test')
      const up = await this.graphFetch(`${APP_ROOT}:/LifeOS-connection-test.txt:/content`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: content as any,
      })
      await ensureOk(up, 'Upload test')
      const meta = await up.json()
      const down = await this.graphFetch(`/me/drive/items/${meta.id}/content`)
      await ensureOk(down, 'Download test')
      const text = new TextDecoder().decode(await down.arrayBuffer())
      await this.graphFetch(`/me/drive/items/${meta.id}`, { method: 'DELETE' }).catch(() => null)
      if (text !== 'lifeos-test') return { ok: false, message: 'محتوای دانلودشده مطابقت ندارد.' }
      return { ok: true, message: 'اتصال OneDrive سالم است ✓ (فقط به پوشه‌ی اختصاصی اپ دسترسی دارد)' }
    } catch (e) {
      return { ok: false, message: (e as Error).message }
    }
  }

  async createBackupFolder(): Promise<CloudFolder> {
    await this.resolveFolderPath('Personal Life OS')
    return { id: 'Personal Life OS', name: 'Personal Life OS', path: '/Personal Life OS/', parentId: null }
  }

  async uploadFile(folderPath: string, fileName: string, data: ArrayBuffer, _mimeType = 'application/octet-stream'): Promise<CloudFile> {
    const segments = folderPath.split('/').filter(Boolean)
    const apiPath = segments.length === 0
      ? `${APP_ROOT}:/${encodeURIComponent(fileName)}:/content`
      : `${APP_ROOT}:/${[...segments, fileName].map(encodeURIComponent).join('/')}:/:/content`
    const res = await this.graphFetch(apiPath, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: data as any,
    })
    await ensureOk(res, 'Upload')
    const meta = await res.json()
    return {
      id: meta.id, name: fileName, path: `/${folderPath}/${fileName}`.replace(/\/+/g, '/'),
      size: Number(meta.size || data.byteLength), mimeType: _mimeType,
      createdAt: Date.now(), modifiedAt: Date.now(),
    }
  }

  async downloadFile(fileIdOrPath: string): Promise<ArrayBuffer> {
    const apiPath = fileIdOrPath.startsWith('/')
      ? `${APP_ROOT}:/${fileIdOrPath.split('/').filter(Boolean).map(encodeURIComponent).join('/')}:`
      : `/me/drive/items/${fileIdOrPath}`
    const res = await this.graphFetch(`${apiPath}/content`)
    await ensureOk(res, 'Download')
    return res.arrayBuffer()
  }

  async deleteFile(fileIdOrPath: string): Promise<void> {
    const apiPath = fileIdOrPath.startsWith('/')
      ? `${APP_ROOT}:/${fileIdOrPath.split('/').filter(Boolean).map(encodeURIComponent).join('/')}:`
      : `/me/drive/items/${fileIdOrPath}`
    const res = await this.graphFetch(apiPath, { method: 'DELETE' })
    if (!res.ok && res.status !== 404 && res.status !== 204) await ensureOk(res, 'Delete')
  }

  async listFiles(folderPath: string): Promise<CloudFile[]> {
    const segments = folderPath.split('/').filter(Boolean)
    const apiPath = segments.length === 0
      ? `${APP_ROOT}:/children`
      : `${APP_ROOT}:/${segments.map(encodeURIComponent).join('/')}:/children`
    const res = await this.graphFetch(`${apiPath}?$select=id,name,size,lastModifiedDateTime,folder&$top=200`)
    await ensureOk(res, 'List')
    const data = await res.json()
    return (data.value || [])
      .filter((f: any) => !f.folder)
      .map((f: any) => ({
        id: f.id, name: f.name, path: `/${folderPath}/${f.name}`.replace(/\/+/g, '/'),
        size: Number(f.size || 0), mimeType: 'application/octet-stream',
        createdAt: Date.parse(f.lastModifiedDateTime) || Date.now(),
        modifiedAt: Date.parse(f.lastModifiedDateTime) || Date.now(),
      }))
  }

  async listFolders(parentPath: string = ''): Promise<CloudFolder[]> {
    const segments = parentPath.split('/').filter(Boolean)
    const apiPath = segments.length === 0
      ? `${APP_ROOT}:/children`
      : `${APP_ROOT}:/${segments.map(encodeURIComponent).join('/')}:/children`
    const res = await this.graphFetch(`${apiPath}?$select=id,name,folder,parentReference&$top=100`)
    if (!res.ok) return []
    const data = await res.json()
    return (data.value || [])
      .filter((f: any) => f.folder)
      .map((f: any) => ({
        id: f.id, name: f.name,
        path: `/${parentPath}/${f.name}`.replace(/\/+/g, '/'),
        parentId: null,
      }))
  }

  async createFolder(parentPath: string, name: string): Promise<CloudFolder> {
    await this.resolveFolderPath(parentPath)
    return { id: name, name, path: `/${parentPath}/${name}`.replace(/\/+/g, '/'), parentId: null }
  }

  async getFileMetadata(): Promise<CloudFile | null> { return null }

  async getStorageUsage(): Promise<StorageQuota> {
    try {
      const res = await this.graphFetch('/me/drive?$select=quota')
      await ensureOk(res, 'Quota')
      const q = (await res.json()).quota || {}
      const total = q.total != null ? Number(q.total) : -1
      const used = q.used != null ? Number(q.used) : 0
      return { used, total, available: q.remaining != null ? Number(q.remaining) : -1 }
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
