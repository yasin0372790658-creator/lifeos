// ═══════════════════════════════════════════════════════════════════════════════
// LifeOS Cloud Module — Public API
// ═══════════════════════════════════════════════════════════════════════════════

// Provider Interface & Types
export type {
  CloudStorageProvider, CloudFile, CloudFolder, StorageQuota,
  ProviderMetadata, ProviderCapabilities, ProviderStatus,
  AuthType, ConnectionStatus, FieldDef,
} from './providers'

// Provider Registry
export {
  PROVIDERS, getProviderById, getSupportedProviders, getAvailableProviders,
  getIranianProviders, getOAuthProviders, getS3Providers,
} from './registry'

// Secure Credential Storage
export {
  saveCredential, loadCredential, removeCredential, getCredentialIndex,
  updateCredentialStatus, updateCredentialSyncTime, hasCredential,
  getPrimaryProvider, redactConfig,
} from './credentials'
export type { StoredCredential } from './credentials'

// S3 Provider
export { S3CloudProvider } from './s3-provider'
export type { S3Config } from './s3-provider'

// WebDAV Provider
export { WebDavProvider } from './webdav-provider'
export type { WebDavConfig } from './webdav-provider'

// Backup & Restore Manager
export { BackupManager, createEmergencyLocalBackup } from './backup-manager'
export type { BackupManifest, BackupProgress } from './backup-manager'

// Retry & Error Translation
export { withRetry, translateCloudError, isTransientError, CloudError } from './retry'
