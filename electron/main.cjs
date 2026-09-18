// Electron main process — loads the built Vite app for Windows desktop packaging
const { app, BrowserWindow, shell, ipcMain, safeStorage, session } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const https = require('node:https')
const http = require('node:http')
const crypto = require('node:crypto')
const { Buffer } = require('node:buffer')

const isDev = !!process.env.VITE_DEV_SERVER_URL

// ─── Hard limits for net:fetch ( SSRF / abuse mitigation ) ────────────────────
const MAX_RESPONSE_BYTES = 100 * 1024 * 1024 // 100 MB
const MAX_REQUEST_BYTES = 100 * 1024 * 1024  // 100 MB

function getDataDir() {
  const dir = path.join(app.getPath('userData'), 'LifeOS')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** Only allow file operations inside the app's own data directory. */
function resolveWithinDataDir(targetPath) {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') return null
  const dataDir = getDataDir()
  const resolved = path.resolve(targetPath)
  const base = path.resolve(dataDir)
  const rel = path.relative(base, resolved)
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null
  return resolved
}

/** Content-Security-Policy for the production renderer (defense in depth). */
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://cdn.jsdelivr.net https://fonts.gstatic.com",
  "connect-src 'self' https: http:",
  "media-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ')

function hardenSession() {
  // Enforce CSP on every response — covers file:// and any future remote content
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!isDev) {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [PROD_CSP],
          'X-Content-Type-Options': ['nosniff'],
        },
      })
    } else {
      callback({ responseHeaders: details.responseHeaders })
    }
  })

  // Deny permission requests (notifications already handled by the app itself)
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = ['notifications', 'clipboard-sanitized-write']
    callback(allowed.includes(permission))
  })
}

function createWindow() {
  const preloadPath = path.join(__dirname, 'preload.cjs')

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#141221',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      preload: preloadPath,
    },
  })

  win.once('ready-to-show', () => win.show())

  // Open external links in the default browser — never inside the app window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  // Block in-window navigation away from the app (prevents iframe/nav abuse)
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL()
    if (isDev) {
      const devBase = process.env.VITE_DEV_SERVER_URL
      if (!url.startsWith(devBase)) event.preventDefault()
    } else if (current && !url.startsWith('file://')) {
      event.preventDefault()
    }
  })

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    const index = path.join(__dirname, '..', 'dist', 'index.html')
    win.loadFile(index)
  }
}

// ─── IPC Handlers ─────────────────────────────────────────────────────────────

// Safe Storage — encrypt/decrypt using OS keyring (DPAPI on Windows)
ipcMain.handle('safeStorage:encrypt', async (_event, plainText) => {
  if (typeof plainText !== 'string') throw new Error('Invalid input')
  if (!safeStorage.isAvailable()) {
    // Mark clearly so renderer can warn the user
    return 'b64:' + Buffer.from(plainText, 'utf-8').toString('base64')
  }
  return safeStorage.encryptString(plainText).toString('base64')
})

ipcMain.handle('safeStorage:decrypt', async (_event, encrypted) => {
  if (typeof encrypted !== 'string' || encrypted === '') return ''
  if (encrypted.startsWith('b64:')) {
    // Legacy fallback marker — unencrypted base64
    return Buffer.from(encrypted.slice(4), 'base64').toString('utf-8')
  }
  if (!safeStorage.isAvailable()) {
    return Buffer.from(encrypted, 'base64').toString('utf-8')
  }
  try {
    return safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
  } catch {
    // Not OS-encrypted (legacy plaintext base64)
    return Buffer.from(encrypted, 'base64').toString('utf-8')
  }
})

// File System operations — RESTRICTED to the app data directory
ipcMain.handle('fs:readFile', async (_event, filePath) => {
  const safe = resolveWithinDataDir(filePath)
  if (!safe) throw new Error('ACCESS_DENIED: مسیر خارج از پوشه داده‌های LifeOS است')
  try {
    return fs.readFileSync(safe, 'utf-8')
  } catch (e) {
    return null
  }
})

ipcMain.handle('fs:writeFile', async (_event, filePath, content) => {
  const safe = resolveWithinDataDir(filePath)
  if (!safe) throw new Error('ACCESS_DENIED: مسیر خارج از پوشه داده‌های LifeOS است')
  if (typeof content !== 'string' || content.length > MAX_REQUEST_BYTES) throw new Error('Invalid content')
  const dir = path.dirname(safe)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(safe, content, 'utf-8')
  return true
})

ipcMain.handle('fs:exists', async (_event, filePath) => {
  const safe = resolveWithinDataDir(filePath)
  if (!safe) return false
  return fs.existsSync(safe)
})

ipcMain.handle('fs:mkdir', async (_event, dirPath) => {
  const safe = resolveWithinDataDir(dirPath)
  if (!safe) throw new Error('ACCESS_DENIED: مسیر خارج از پوشه داده‌های LifeOS است')
  if (!fs.existsSync(safe)) fs.mkdirSync(safe, { recursive: true })
  return true
})

// List files/subfolders of a directory INSIDE the app data directory
// (used by the Syncthing file transport to discover operation files)
ipcMain.handle('fs:listEntries', async (_event, dirPath) => {
  const safe = resolveWithinDataDir(dirPath)
  if (!safe) throw new Error('ACCESS_DENIED: مسیر خارج از پوشه داده‌های LifeOS است')
  if (!fs.existsSync(safe)) return []
  try {
    const entries = fs.readdirSync(safe, { withFileTypes: true })
    return entries.map(e => ({
      name: e.name,
      isDirectory: e.isDirectory(),
      path: path.join(safe, e.name),
    }))
  } catch {
    return []
  }
})

// App Info
ipcMain.handle('app:version', () => app.getVersion())
ipcMain.handle('app:platform', () => process.platform)
ipcMain.handle('app:dataPath', () => getDataDir())

// Network — requests from the main process (CORS does not apply).
// Guards: http/https only, size caps, link-local (cloud metadata) blocked.
function isBlockedHost(hostname) {
  const h = String(hostname || '').toLowerCase()
  if (h === '169.254.169.254' || h.endsWith('.169.254.169.254')) return true // cloud metadata
  if (h.startsWith('169.254.')) return true // link-local
  if (h === 'metadata.google.internal') return true
  return false
}

function decodeBody(options) {
  const raw = options && options.body
  if (raw == null) return null
  if (typeof raw === 'string') {
    // Binary payloads arrive as {"__lifeosBinary":"<base64>"}
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && typeof parsed.__lifeosBinary === 'string') {
        const buf = Buffer.from(parsed.__lifeosBinary, 'base64')
        if (buf.byteLength > MAX_REQUEST_BYTES) throw new Error('PAYLOAD_TOO_LARGE')
        return buf
      }
    } catch (e) {
      if (e.message === 'PAYLOAD_TOO_LARGE') throw e
      // plain string body
    }
    const buf = Buffer.from(raw, 'utf-8')
    if (buf.byteLength > MAX_REQUEST_BYTES) throw new Error('PAYLOAD_TOO_LARGE')
    return buf
  }
  throw new Error('Invalid body type')
}

ipcMain.handle('net:fetch', async (_event, url, options = {}) => {
  return new Promise((resolve, reject) => {
    let urlObj
    try {
      urlObj = new URL(url)
    } catch {
      return reject(new Error('INVALID_URL'))
    }
    const isHttps = urlObj.protocol === 'https:'
    if (!isHttps && urlObj.protocol !== 'http:') {
      return reject(new Error('SCHEME_NOT_ALLOWED: فقط http و https مجاز است'))
    }
    if (isBlockedHost(urlObj.hostname)) {
      return reject(new Error('HOST_NOT_ALLOWED'))
    }

    let bodyBuf = null
    try {
      bodyBuf = decodeBody(options)
    } catch (e) {
      return reject(e)
    }

    const lib = isHttps ? https : http
    const reqOptions = {
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: options.method || 'GET',
      headers: {
        'User-Agent': 'LifeOS/1.0',
        'Accept': 'application/json, */*',
        ...(options.headers || {}),
      },
      // Don't follow redirects automatically — providers decide what to do
      maxRedirects: 0,
    }
    if (bodyBuf) reqOptions.headers['Content-Length'] = bodyBuf.byteLength

    const req = lib.request(reqOptions, (res) => {
      const chunks = []
      let size = 0
      let aborted = false
      res.on('data', (chunk) => {
        size += chunk.byteLength
        if (size > MAX_RESPONSE_BYTES) {
          aborted = true
          req.destroy(new Error('RESPONSE_TOO_LARGE: پاسخ بزرگ‌تر از حد مجاز است'))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        if (aborted) return
        const body = Buffer.concat(chunks)
        resolve({
          status: res.statusCode,
          statusText: res.statusMessage,
          headers: Object.fromEntries(Object.entries(res.headers)),
          // base64 keeps binary-safe transport over IPC (uploads/downloads intact)
          bodyBase64: body.toString('base64'),
          body: body.toString('utf-8'),
          ok: res.statusCode >= 200 && res.statusCode < 300,
        })
      })
    })

    // Timeout: 30 seconds — prevents hanging when server is unreachable or filtered
    req.setTimeout(30000, () => {
      req.destroy(new Error('TIMEOUT: سرور پاسخ نداد — اتصال شبکه را بررسی کنید یا دوباره تلاش کنید'))
    })

    req.on('error', reject)

    if (bodyBuf) req.write(bodyBuf)
    req.end()
  })
})

// ─── OAuth 2.0 + PKCE (RFC 8252 loopback flow) ────────────────────────────────
// Opens the system browser; a one-shot localhost server captures the redirect.
// Secrets never touch the renderer — only tokens come back.
ipcMain.handle('oauth:start', async (_event, params) => {
  const { authUrl, tokenUrl, clientId, clientSecret, scope } = params || {}
  if (typeof authUrl !== 'string' || !authUrl.startsWith('https://')) throw new Error('INVALID_AUTH_URL')
  if (typeof tokenUrl !== 'string' || !tokenUrl.startsWith('https://')) throw new Error('INVALID_TOKEN_URL')
  if (typeof clientId !== 'string' || !clientId.trim()) throw new Error('INVALID_CLIENT_ID')
  if (typeof scope !== 'string' || !scope.trim()) throw new Error('INVALID_SCOPE')

  // PKCE (RFC 7636)
  const verifier = crypto.randomBytes(32).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const state = crypto.randomBytes(16).toString('base64url')

  const server = http.createServer((req, res) => {
    // Landing page — small, self-contained, Persian
    const ok = (msg) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><html lang="fa" dir="rtl"><body style="font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;background:#141221;color:#fff"><div style="text-align:center"><div style="font-size:48px">${msg.includes('خطا') ? '❌' : '✅'}</div><p>${msg}</p><p style="opacity:.6;font-size:13px">می‌توانید این برگه را ببندید و به LifeOS برگردید.</p></div></body></html>`)
    }
    const u = new URL(req.url, `http://127.0.0.1`)
    if (u.pathname === '/callback') {
      const code = u.searchParams.get('code')
      const err = u.searchParams.get('error')
      if (err) {
        ok('خطا: ورود لغو شد یا رد شد — ' + err)
        server.emit('oauth-error', new Error('OAUTH_DENIED: ' + err))
        return
      }
      if (!code) {
        ok('خطا: پاسخی از سرور دریافت نشد')
        server.emit('oauth-error', new Error('OAUTH_NO_CODE'))
        return
      }
      ok('ورود موفق بود')
      server.emit('oauth-code', code)
    } else {
      res.writeHead(404); res.end()
    }
  })

  const port = await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
  const redirectUri = `http://127.0.0.1:${port}/callback`

  const authEndpoint = new URL(authUrl)
  authEndpoint.searchParams.set('client_id', clientId.trim())
  authEndpoint.searchParams.set('response_type', 'code')
  authEndpoint.searchParams.set('redirect_uri', redirectUri)
  authEndpoint.searchParams.set('scope', scope)
  authEndpoint.searchParams.set('state', state)
  authEndpoint.searchParams.set('code_challenge', challenge)
  authEndpoint.searchParams.set('code_challenge_method', 'S256')

  await shell.openExternal(authEndpoint.toString())

  try {
    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('OAUTH_TIMEOUT: زمان ورود تمام شد')), 5 * 60 * 1000)
      server.once('oauth-code', (c) => { clearTimeout(timer); resolve(c) })
      server.once('oauth-error', (e) => { clearTimeout(timer); reject(e) })
    })

    // Token exchange — from the MAIN process (client secrets never reach the renderer)
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId.trim(),
      code_verifier: verifier,
    })
    if (typeof clientSecret === 'string' && clientSecret.trim()) {
      body.set('client_secret', clientSecret.trim())
    }
    const ctrl = new AbortController()
    const to = setTimeout(() => ctrl.abort(), 30000)
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: body.toString(),
      signal: ctrl.signal,
    })
    clearTimeout(to)
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`OAUTH_TOKEN_FAILED: ${res.status} ${text.slice(0, 200)}`)
    }
    const tok = await res.json()
    return {
      accessToken: tok.access_token,
      refreshToken: tok.refresh_token || null,
      expiresAt: Date.now() + (Number(tok.expires_in) || 3600) * 1000,
      scope: tok.scope || scope,
    }
  } finally {
    server.close()
  }
})

// ─── App Lifecycle ────────────────────────────────────────────────────────────

app.whenReady().then(() => {
  hardenSession()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
