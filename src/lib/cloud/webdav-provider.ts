// ═══════════════════════════════════════════════════════════════════════════════
// WebDAV Cloud Storage Provider
// Works with: Nextcloud, OwnCloud, Synology, and any WebDAV server.
// ═══════════════════════════════════════════════════════════════════════════════

import type {
  CloudStorageProvider, CloudFile, CloudFolder,
  StorageQuota, ConnectionStatus, ProviderMetadata,
} from './providers'
import { getProviderById } from './registry'
import { safeFetch } from '../electron-bridge'
import { withRetry, CloudError, translateCloudError } from './retry'

const BACKUP_FOLDER = 'Personal Life OS'

export interface WebDavConfig {
  url: string      // e.g. https://example.com/remote.php/dav/files/user/
  username: string
  password: string
}

export class WebDavProvider implements CloudStorageProvider {
  readonly metadata: ProviderMetadata
  private status: ConnectionStatus = 'disconnected'
  private config: WebDavConfig | null = null

  constructor() {
    this.metadata = getProviderById('webdav')!
  }

  async connect(config: Record<string, string>): Promise<void> {
    this.config = {
      url: config.url.replace(/\/+$/, ''),
      username: config.username,
      password: config.password,
    }
    this.status = 'connected'
  }

  async disconnect(): Promise<void> {
    this.config = null
    this.status = 'disconnected'
  }

  private get authHeader(): string {
    if (!this.config) throw new Error('Not connected')
    return 'Basic ' + btoa(`${this.config.username}:${this.config.password}`)
  }

  private get baseUrl(): string {
    return this.config?.url?.replace(/\/+$/, '') || ''
  }

  private async webDavRequest(method: string, path: string, body?: ArrayBuffer | string, headers?: Record<string, string>): Promise<Response> {
    const url = `${this.baseUrl}/${path.replace(/^\//, '')}`
    return withRetry(() => safeFetch(url, {
      method,
      headers: {
        Authorization: this.authHeader,
        ...headers,
      },
      body,
    }))
  }

  async testConnection(config: Record<string, string>): Promise<{ ok: boolean; message: string }> {
    const url = config.url?.replace(/\/+$/, '')
    const auth = 'Basic ' + btoa(`${config.username}:${config.password}`)

    // پایپ‌لاین کامل تست (spec §34): آپلود فایل تستی → دانلود → حذف
    const testPath = '.lifeos-connection-test.txt'
    const testBody = new TextEncoder().encode('lifeos-connection-test')
    try {
      const putRes = await withRetry(() => safeFetch(`${url}/${testPath}`, {
        method: 'PUT', headers: { Authorization: auth }, body: testBody,
      }))
      if (!putRes.ok) throw new CloudError('Upload test failed', putRes.status, putRes.status === 429 || putRes.status >= 500)

      const getRes = await withRetry(() => safeFetch(`${url}/${testPath}`, {
        method: 'GET', headers: { Authorization: auth },
      }))
      if (!getRes.ok) throw new CloudError('Download test failed', getRes.status, getRes.status === 429 || getRes.status >= 500)
      const text = new TextDecoder().decode(await getRes.arrayBuffer())
      if (text !== 'lifeos-connection-test') {
        return { ok: false, message: 'محتوای دانلودشده با آپلودشده مطابقت ندارد.' }
      }

      await safeFetch(`${url}/${testPath}`, { method: 'DELETE', headers: { Authorization: auth } })
      return { ok: true, message: 'اتصال WebDAV کامل و سالم است ✓ (آپلود، دانلود و حذف تست شد)' }
    } catch (e) {
      try { await safeFetch(`${url}/${testPath}`, { method: 'DELETE', headers: { Authorization: auth } }) } catch { /* ignore */ }
      if ((e as CloudError).status === 401) return { ok: false, message: 'نام کاربری یا رمز اشتباه است.' }
      return { ok: false, message: translateCloudError(e) }
    }
  }

  async createBackupFolder(): Promise<CloudFolder> {
    try {
      await this.webDavRequest('MKCOL', BACKUP_FOLDER)
    } catch { /* folder might exist */ }

    for (const sub of ['backups', 'snapshots', 'manifests', 'attachments']) {
      try {
        await this.webDavRequest('MKCOL', `${BACKUP_FOLDER}/${sub}`)
      } catch { /* ignore */ }
    }

    return { id: BACKUP_FOLDER, name: BACKUP_FOLDER, path: `/${BACKUP_FOLDER}/`, parentId: null }
  }

  async uploadFile(folderPath: string, fileName: string, data: ArrayBuffer, _mimeType = 'application/octet-stream'): Promise<CloudFile> {
    const path = `${folderPath.replace(/^\//, '')}${fileName}`
    const res = await this.webDavRequest('PUT', path, data, { 'Content-Type': 'application/octet-stream' })
    if (!res.ok) throw new Error(`Upload failed: ${res.status}`)

    return {
      id: path, name: fileName, path: `/${path}`, size: data.byteLength,
      mimeType: 'application/octet-stream', createdAt: Date.now(), modifiedAt: Date.now(),
    }
  }

  async downloadFile(fileIdOrPath: string): Promise<ArrayBuffer> {
    const path = fileIdOrPath.startsWith('/') ? fileIdOrPath.slice(1) : fileIdOrPath
    const res = await this.webDavRequest('GET', path)
    if (!res.ok) throw new Error(`Download failed: ${res.status}`)
    return res.arrayBuffer()
  }

  async deleteFile(fileIdOrPath: string): Promise<void> {
    const path = fileIdOrPath.startsWith('/') ? fileIdOrPath.slice(1) : fileIdOrPath
    const res = await this.webDavRequest('DELETE', path)
    if (!res.ok && res.status !== 404) throw new Error(`Delete failed: ${res.status}`)
  }

  async listFiles(folderPath: string): Promise<CloudFile[]> {
    const path = folderPath.replace(/^\//, '').replace(/\/$/, '')
    const res = await this.webDavRequest('PROPFIND', path || '/', undefined, { Depth: '1' })
    if (!res.ok) throw new Error(`List failed: ${res.status}`)

    const text = await res.text()
    const files: CloudFile[] = []

    // Parse PROPFIND XML — namespace-agnostic (d:, D:, or any other prefix)
    const responseBlocks = text.split(/<(?:[\w-]+:)?response\b[^>]*>/i).slice(1)
    for (const block of responseBlocks) {
      const hrefMatch = block.match(/<(?:[\w-]+:)?href\b[^>]*>([^<]+)<\/(?:[\w-]+:)?href>/i)
      if (!hrefMatch) continue
      const href = hrefMatch[1]
      // A folder has a <collection/> element inside <resourcetype>
      const typeMatch = block.match(/<(?:[\w-]+:)?resourcetype\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?resourcetype>/i)
      const isFolder = !!typeMatch && /<(?:[\w-]+:)?collection\b/i.test(typeMatch[1])
      if (isFolder) continue

      const sizeMatch = block.match(/<(?:[\w-]+:)?getcontentlength\b[^>]*>(\d+)<\/(?:[\w-]+:)?getcontentlength>/i)
      const lastModMatch = block.match(/<(?:[\w-]+:)?getlastmodified\b[^>]*>([^<]+)<\/(?:[\w-]+:)?getlastmodified>/i)
      const modifiedAt = lastModMatch ? Date.parse(lastModMatch[1]) : NaN

      const name = decodeURIComponent(href.split('/').filter(Boolean).pop() || '')
      if (!name || name.startsWith('.')) continue

      files.push({
        id: href, name, path: `/${path}/${name}`.replace(/\/+/g, '/'),
        size: parseInt(sizeMatch?.[1] || '0', 10), mimeType: 'application/octet-stream',
        createdAt: isNaN(modifiedAt) ? Date.now() : modifiedAt,
        modifiedAt: isNaN(modifiedAt) ? Date.now() : modifiedAt,
      })
    }

    return files
  }

  async listFolders(parentPath: string = ''): Promise<CloudFolder[]> {
    const path = parentPath.replace(/^\//, '').replace(/\/$/, '')
    const res = await this.webDavRequest('PROPFIND', path || '/', undefined, { Depth: '1' })
    if (!res.ok) return []

    const text = await res.text()
    const folders: CloudFolder[] = []
    const selfPath = path ? `/${path}/` : '/'

    const responseBlocks = text.split(/<(?:[\w-]+:)?response\b[^>]*>/i).slice(1)
    for (const block of responseBlocks) {
      const hrefMatch = block.match(/<(?:[\w-]+:)?href\b[^>]*>([^<]+)<\/(?:[\w-]+:)?href>/i)
      if (!hrefMatch) continue
      const href = hrefMatch[1]
      const typeMatch = block.match(/<(?:[\w-]+:)?resourcetype\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?resourcetype>/i)
      if (!typeMatch || !/<(?:[\w-]+:)?collection\b/i.test(typeMatch[1])) continue

      const hrefPath = `/${decodeURIComponent(href).replace(/^https?:\/\/[^/]+/, '').replace(/^\/+|\/+$/g, '')}/`
      if (hrefPath === selfPath) continue

      const name = decodeURIComponent(href.replace(/\/$/, '').split('/').filter(Boolean).pop() || '')
      if (!name || name.startsWith('.')) continue

      folders.push({ id: href, name, path: hrefPath.replace(/\/+/g, '/'), parentId: null })
    }
    return folders
  }

  async createFolder(parentPath: string, name: string): Promise<CloudFolder> {
    const path = `${parentPath.replace(/^\//, '')}${name}`
    await this.webDavRequest('MKCOL', path)
    return { id: path, name, path: `/${path}/`, parentId: null }
  }

  async getFileMetadata(): Promise<CloudFile | null> { return null }

  async getStorageUsage(): Promise<StorageQuota> {
    // Quota فقط اگر سرور خاصیت quota-used-bytes برگرداند — وگرنه صادقانه «نامشخص» (spec §35)
    try {
      const res = await this.webDavRequest('PROPFIND', '/', undefined, {
        Depth: '0',
        'Content-Type': 'application/xml',
      })
      if (!res.ok) return { used: 0, total: -1, available: -1 }
      const text = await res.text()
      const used = text.match(/<(?:d|D):quota-used-bytes>(\d+)<\/(?:d|D):quota-used-bytes>/)?.[1]
      const avail = text.match(/<(?:d|D):quota-available-bytes>(-?\d+)<\/(?:d|D):quota-available-bytes>/)?.[1]
      if (used === undefined) return { used: 0, total: -1, available: -1 }
      const usedN = parseInt(used)
      const availN = avail !== undefined ? parseInt(avail) : -1
      return { used: usedN, total: availN >= 0 ? usedN + availN : -1, available: availN }
    } catch {
      return { used: 0, total: -1, available: -1 }
    }
  }

  getStatus(): ConnectionStatus { return this.status }

  validateConfig(config: Record<string, string>): { valid: boolean; errors: string[] } {
    const errors: string[] = []
    if (!config.url) errors.push('Server URL الزامی است')
    if (!config.username) errors.push('Username الزامی است')
    if (!config.password) errors.push('Password الزامی است')
    return { valid: errors.length === 0, errors }
  }
}
