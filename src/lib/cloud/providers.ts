// ═══════════════════════════════════════════════════════════════════════════════
// CloudStorageProvider — Universal interface for all cloud storage backends.
// Phase 1: Core interface definition.
// ═══════════════════════════════════════════════════════════════════════════════

export type ProviderStatus = 'supported' | 'beta' | 'limited' | 'unavailable'
export type AuthType = 'oauth' | 'apikey' | 'login' | 'webdav'
export type ConnectionStatus = 'connected' | 'disconnected' | 'expired' | 'error' | 'quota_full'

export interface ProviderCapabilities {
  oauth: boolean
  upload: boolean
  download: boolean
  delete: boolean
  folders: boolean
  quota: boolean
  multipartUpload: boolean
  resumeUpload: boolean
}

export interface CloudFile {
  id: string
  name: string
  path: string
  size: number
  mimeType: string
  createdAt: number
  modifiedAt: number
  sha256?: string
}

export interface CloudFolder {
  id: string
  name: string
  path: string
  parentId: string | null
}

export interface StorageQuota {
  used: number       // bytes
  total: number      // bytes (-1 = unknown)
  available: number  // bytes (-1 = unknown)
}

export interface ProviderMetadata {
  id: string
  name: string
  nameEn: string
  icon: string              // emoji or SVG path
  description: string       // user-facing description in Farsi
  whatIsIt: string          // what this provider is
  authenticationType: AuthType
  freeStorageInfo: string   // e.g. "15 GB" or "Check provider's current plan"
  freeStorageLastVerified: string  // ISO date
  capabilities: ProviderCapabilities
  documentationUrl: string
  supportStatus: ProviderStatus
  setupInstructions: string[]  // step-by-step for the wizard
  requiredFields: FieldDef[]
  optionalFields: FieldDef[]
  sensitiveFields: string[]  // field names that should be masked in UI
}

export interface FieldDef {
  key: string
  label: string
  type: 'text' | 'password' | 'url' | 'select'
  placeholder?: string
  helpText?: string
  options?: { value: string; label: string }[]
  required?: boolean
}

// ─── Provider Interface ───────────────────────────────────────────────────────

export interface CloudStorageProvider {
  readonly metadata: ProviderMetadata

  /** Connect with stored credentials */
  connect(config: Record<string, string>): Promise<void>

  /** Disconnect — does NOT delete cloud data */
  disconnect(): Promise<void>

  /** Test the full connection pipeline */
  testConnection(config: Record<string, string>): Promise<{ ok: boolean; message: string }>

  /** Create the LifeOS backup folder structure */
  createBackupFolder(parentPath?: string): Promise<CloudFolder>

  /** Upload a file */
  uploadFile(
    folderPath: string,
    fileName: string,
    data: ArrayBuffer,
    mimeType?: string,
  ): Promise<CloudFile>

  /** Download a file */
  downloadFile(fileIdOrPath: string): Promise<ArrayBuffer>

  /** Delete a file */
  deleteFile(fileIdOrPath: string): Promise<void>

  /** List files in a folder */
  listFiles(folderPath: string): Promise<CloudFile[]>

  /** List folders in a path */
  listFolders(parentPath?: string): Promise<CloudFolder[]>

  /** Create a folder */
  createFolder(parentPath: string, name: string): Promise<CloudFolder>

  /** Get file metadata */
  getFileMetadata(fileIdOrPath: string): Promise<CloudFile | null>

  /** Get storage quota (may throw if unsupported) */
  getStorageUsage(): Promise<StorageQuota>

  /** Get current connection status */
  getStatus(): ConnectionStatus

  /** Check if config has all required fields */
  validateConfig(config: Record<string, string>): { valid: boolean; errors: string[] }
}
