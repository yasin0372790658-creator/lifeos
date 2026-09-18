// ═══════════════════════════════════════════════════════════════════════════════
// Electron Bridge — provides access to Electron APIs from renderer.
//
// Security:
//  • Electron: secrets are encrypted by the OS keyring (safeStorage/DPAPI).
//  • Browser: secrets are encrypted with AES-GCM using a non-extractable
//    device key stored in IndexedDB (never localStorage), with a legacy
//    base64 fallback for old data.
//  • Network requests go through the main process (IPC) with a binary-safe
//    base64 transport so uploads/downloads are never corrupted.
// ═══════════════════════════════════════════════════════════════════════════════

declare global {
  interface Window {
    electronAPI?: {
      encryptString: (plainText: string) => Promise<string>
      decryptString: (encrypted: string) => Promise<string>
      readFile: (filePath: string) => Promise<string | null>
      writeFile: (filePath: string, content: string) => Promise<boolean>
      exists: (filePath: string) => Promise<boolean>
      mkdir: (dirPath: string) => Promise<boolean>
      listEntries: (dirPath: string) => Promise<{ name: string; isDirectory: boolean; path: string }[]>
      oauthStart: (params: {
        authUrl: string; tokenUrl: string; clientId: string
        clientSecret?: string; scope: string
      }) => Promise<{ accessToken: string; refreshToken: string | null; expiresAt: number; scope: string }>
      getVersion: () => Promise<string>
      getPlatform: () => Promise<string>
      getDataPath: () => Promise<string>
      fetch: (url: string, options?: any) => Promise<any>
    }
  }
}

const isElectron = typeof window !== 'undefined' && !!window.electronAPI

// ─── WebCrypto device-key storage (browser mode) ──────────────────────────────

const KEY_DB = 'lifeos-crypto'
const KEY_STORE = 'keys'
const KEY_ID = 'device-aes-gcm-v1'

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_DB, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(KEY_STORE)) req.result.createObjectStore(KEY_STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function getDeviceKey(): Promise<CryptoKey | null> {
  try {
    const db = await openKeyDb()
    const existing = await new Promise<CryptoKey | null>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE, 'readonly')
      const req = tx.objectStore(KEY_STORE).get(KEY_ID)
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error)
    })
    if (existing) return existing
    // Generate a non-extractable AES-GCM key and persist it (CryptoKey is cloneable into IDB)
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE, 'readwrite')
      tx.objectStore(KEY_STORE).put(key, KEY_ID)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    return key
  } catch {
    return null
  }
}

// ─── Secure Storage ───

export async function secureEncrypt(plainText: string): Promise<string> {
  if (isElectron && window.electronAPI) {
    return window.electronAPI.encryptString(plainText)
  }
  // Browser fallback: AES-GCM with a non-extractable device key in IndexedDB
  const key = await getDeviceKey()
  if (!key) {
    console.warn('[LifeOS] WebCrypto unavailable — secrets stored with base64 only')
    return 'b64:' + btoa(unescape(encodeURIComponent(plainText)))
  }
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plainText))
  const combined = new Uint8Array(iv.byteLength + ct.byteLength)
  combined.set(iv, 0)
  combined.set(new Uint8Array(ct), iv.byteLength)
  let bin = ''
  for (const b of combined) bin += String.fromCharCode(b)
  return 'wc:' + btoa(bin)
}

export async function secureDecrypt(encrypted: string): Promise<string> {
  if (isElectron && window.electronAPI) {
    return window.electronAPI.decryptString(encrypted)
  }
  if (encrypted.startsWith('wc:')) {
    const key = await getDeviceKey()
    if (!key) throw new Error('Device key unavailable')
    const bin = atob(encrypted.slice(3))
    const combined = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) combined[i] = bin.charCodeAt(i)
    const iv = combined.slice(0, 12)
    const ct = combined.slice(12)
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct)
    return new TextDecoder().decode(pt)
  }
  if (encrypted.startsWith('b64:')) encrypted = encrypted.slice(4)
  // Legacy plaintext base64 fallback
  return decodeURIComponent(escape(atob(encrypted)))
}

// ─── Binary-safe base64 helpers ───

function bufToB64(buf: ArrayBuffer | Uint8Array): string {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < u8.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + CHUNK)))
  }
  return btoa(bin)
}

function b64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
  return u8.buffer
}

// ─── CORS-free fetch ───

export async function safeFetch(url: string, options?: RequestInit): Promise<Response> {
  if (isElectron && window.electronAPI) {
    // Use main process to bypass CORS — body is transported binary-safe
    let body: any = undefined
    const rawBody = options?.body
    if (rawBody != null) {
      if (typeof rawBody === 'string') {
        body = rawBody
      } else if (rawBody instanceof ArrayBuffer) {
        body = JSON.stringify({ __lifeosBinary: bufToB64(rawBody) })
      } else if (ArrayBuffer.isView(rawBody)) {
        body = JSON.stringify({ __lifeosBinary: bufToB64(rawBody as Uint8Array) })
      } else if (typeof Blob !== 'undefined' && rawBody instanceof Blob) {
        body = JSON.stringify({ __lifeosBinary: bufToB64(await rawBody.arrayBuffer()) })
      } else if (typeof URLSearchParams !== 'undefined' && rawBody instanceof URLSearchParams) {
        body = rawBody.toString()
      } else {
        body = String(rawBody)
      }
    }

    const headerEntries: [string, string][] = options?.headers instanceof Headers
      ? Array.from((options.headers as Headers).entries())
      : Array.isArray(options?.headers)
        ? Array.from(options.headers as [string, string][])
        : Object.entries((options?.headers as Record<string, string>) ?? {})

    const result = await window.electronAPI.fetch(url, {
      method: options?.method || 'GET',
      headers: Object.fromEntries(headerEntries),
      body,
    })

    // Binary-safe response: prefer base64 decode
    const payload: ArrayBuffer = result.bodyBase64 != null
      ? b64ToBuf(result.bodyBase64)
      : new TextEncoder().encode(result.body ?? '').buffer as ArrayBuffer

    return new Response(payload, {
      status: result.status,
      statusText: result.statusText,
      headers: new Headers(result.headers),
    })
  }

  // Browser fallback: direct fetch (may fail with CORS)
  return fetch(url, options)
}

// ─── OAuth 2.0 (loopback + PKCE, executed in the main process) ───

export interface OAuthStartParams {
  authUrl: string
  tokenUrl: string
  clientId: string
  clientSecret?: string
  scope: string
}

export interface OAuthTokens {
  accessToken: string
  refreshToken: string | null
  expiresAt: number
  scope: string
}

export async function startOAuthFlow(params: OAuthStartParams): Promise<OAuthTokens> {
  if (!isElectron || !window.electronAPI) {
    throw new Error('ورود ابری فقط داخل نسخه‌ی دسکتاپ (Electron) در دسترس است')
  }
  return window.electronAPI.oauthStart(params)
}

// ─── App Info ───

export async function getAppVersion(): Promise<string> {
  if (isElectron && window.electronAPI) {
    return window.electronAPI.getVersion()
  }
  return '1.0.0-web'
}

export async function getPlatform(): Promise<string> {
  if (isElectron && window.electronAPI) {
    return window.electronAPI.getPlatform()
  }
  return navigator.platform
}

export { isElectron }
