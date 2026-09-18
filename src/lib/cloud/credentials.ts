// ═══════════════════════════════════════════════════════════════════════════════
// Secure Credential Storage — Stores cloud provider credentials encrypted
// in localStorage. Secrets never appear in logs, operation logs, or sync.
//
// Uses Electron safeStorage when available, falls back to AES-GCM with
// a device-derived key in browser mode.
// ═══════════════════════════════════════════════════════════════════════════════

import type { ConnectionStatus } from './providers'
import { secureEncrypt, secureDecrypt } from '../electron-bridge'

const CRED_PREFIX = 'lifeos.cloud.cred.'
const CRED_INDEX_KEY = 'lifeos.cloud.credIndex'

export interface StoredCredential {
  providerId: string
  label: string
  config: Record<string, string>
  connectedAt: number
  lastSyncAt: number | null
  status: ConnectionStatus
  isPrimary: boolean
}

// ─── Index Management ─────────────────────────────────────────────────────────

function getIndex(): StoredCredential[] {
  try {
    return JSON.parse(localStorage.getItem(CRED_INDEX_KEY) || '[]')
  } catch {
    return []
  }
}

function saveIndex(index: StoredCredential[]): void {
  localStorage.setItem(CRED_INDEX_KEY, JSON.stringify(index))
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function saveCredential(
  providerId: string,
  label: string,
  config: Record<string, string>,
  sensitiveFields: string[],
  isPrimary: boolean = false,
): Promise<void> {
  const encryptedConfig: Record<string, string> = {}
  for (const [key, value] of Object.entries(config)) {
    if (sensitiveFields.includes(key) && value) {
      encryptedConfig[key] = await secureEncrypt(value)
    } else {
      encryptedConfig[key] = value
    }
  }

  const storageKey = CRED_PREFIX + providerId
  localStorage.setItem(storageKey, JSON.stringify(encryptedConfig))

  const index = getIndex()
  const existing = index.findIndex(c => c.providerId === providerId)
  const entry: StoredCredential = {
    providerId,
    label,
    config: Object.fromEntries(
      Object.entries(config).map(([k, v]) =>
        sensitiveFields.includes(k) ? [k, '••••••••'] : [k, v]
      )
    ),
    connectedAt: Date.now(),
    lastSyncAt: null,
    status: 'connected',
    isPrimary,
  }

  if (existing >= 0) {
    index[existing] = entry
  } else {
    index.push(entry)
  }

  if (isPrimary) {
    for (const c of index) {
      if (c.providerId !== providerId) c.isPrimary = false
    }
  }

  saveIndex(index)
}

export async function loadCredential(
  providerId: string,
  sensitiveFields: string[],
): Promise<Record<string, string> | null> {
  const raw = localStorage.getItem(CRED_PREFIX + providerId)
  if (!raw) return null

  try {
    const encrypted = JSON.parse(raw) as Record<string, string>
    const config: Record<string, string> = {}

    for (const [key, value] of Object.entries(encrypted)) {
      if (sensitiveFields.includes(key) && value && !value.startsWith('•')) {
        config[key] = await secureDecrypt(value)
      } else {
        config[key] = value
      }
    }

    return config
  } catch {
    return null
  }
}

export function removeCredential(providerId: string): void {
  localStorage.removeItem(CRED_PREFIX + providerId)
  const index = getIndex().filter(c => c.providerId !== providerId)
  saveIndex(index)
}

export function getCredentialIndex(): StoredCredential[] {
  return getIndex()
}

export function updateCredentialStatus(providerId: string, status: ConnectionStatus): void {
  const index = getIndex()
  const entry = index.find(c => c.providerId === providerId)
  if (entry) {
    entry.status = status
    saveIndex(index)
  }
}

export function updateCredentialSyncTime(providerId: string): void {
  const index = getIndex()
  const entry = index.find(c => c.providerId === providerId)
  if (entry) {
    entry.lastSyncAt = Date.now()
    saveIndex(index)
  }
}

export function hasCredential(providerId: string): boolean {
  return localStorage.getItem(CRED_PREFIX + providerId) !== null
}

export function getPrimaryProvider(): StoredCredential | null {
  return getIndex().find(c => c.isPrimary) || null
}

export function redactConfig(config: Record<string, string>, sensitiveFields: string[]): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(config)) {
    result[key] = sensitiveFields.includes(key) ? '••••••••' : value
  }
  return result
}
