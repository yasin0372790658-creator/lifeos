// ═══════════════════════════════════════════════════════════════════════════════
// OAuth Token Manager — per-provider token lifecycle (§16/§17/§45).
//
//  • Tokens NEVER in plaintext: access/refresh tokens are stored through
//    secureEncrypt (OS keyring via safeStorage on desktop).
//  • Refresh is transparent: getValidAccessToken() refreshes when expiring
//    within a 60s margin, using the refresh token (offline_access).
//  • No passwords are ever requested or stored.
//  • Return null when unrecoverable — callers treat it as "needs reconnect".
// ═══════════════════════════════════════════════════════════════════════════════

import { secureEncrypt, secureDecrypt, isElectron } from '../electron-bridge'

const TOKEN_PREFIX = 'lifeos.oauth.tokens.'

export interface OAuthTokenSet {
  accessToken: string
  refreshToken: string | null
  expiresAt: number
  scope: string
}

/** Everything needed to keep a token alive, persisted per provider. */
interface StoredTokenSet extends OAuthTokenSet {
  tokenUrl: string
  clientId: string
}

interface TokenEnvelope {
  at: string       // encrypted access token
  rt: string | null // encrypted refresh token
  exp: number
  scope: string
  tokenUrl: string
  clientId: string
}

function envelopeKey(providerId: string): string {
  return TOKEN_PREFIX + providerId
}

async function loadEnvelope(providerId: string): Promise<TokenEnvelope | null> {
  try {
    const raw = localStorage.getItem(envelopeKey(providerId))
    if (!raw) return null
    return JSON.parse(raw) as TokenEnvelope
  } catch { return null }
}

async function saveEnvelope(providerId: string, tokens: StoredTokenSet): Promise<void> {
  const envelope: TokenEnvelope = {
    at: await secureEncrypt(tokens.accessToken),
    rt: tokens.refreshToken ? await secureEncrypt(tokens.refreshToken) : null,
    exp: tokens.expiresAt,
    scope: tokens.scope,
    tokenUrl: tokens.tokenUrl,
    clientId: tokens.clientId,
  }
  localStorage.setItem(envelopeKey(providerId), JSON.stringify(envelope))
}

async function decryptField(value: string | null | undefined): Promise<string | null> {
  if (!value) return null
  try { return await secureDecrypt(value) } catch { return null }
}

export async function clearTokens(providerId: string): Promise<void> {
  localStorage.removeItem(envelopeKey(providerId))
}

export async function hasTokens(providerId: string): Promise<boolean> {
  return localStorage.getItem(envelopeKey(providerId)) !== null
}

/** Store the result of a fresh OAuth start (login or re-consent). */
export async function storeNewTokens(
  providerId: string,
  tokens: OAuthTokenSet,
  tokenUrl: string,
  clientId: string,
): Promise<void> {
  await saveEnvelope(providerId, { ...tokens, tokenUrl, clientId })
}

async function refreshAccessToken(providerId: string, stored: StoredTokenSet): Promise<StoredTokenSet | null> {
  if (!stored.refreshToken) return null
  if (!isElectron || !window.electronAPI) return null
  try {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: stored.refreshToken,
      client_id: stored.clientId,
    })
    const res = await window.electronAPI.fetch(stored.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
      body: body.toString(),
    })
    if (!res.ok) return null
    const data = JSON.parse(res.body)
    if (!data?.access_token) return null
    const next: StoredTokenSet = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || stored.refreshToken,
      expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      scope: data.scope || stored.scope,
      tokenUrl: stored.tokenUrl,
      clientId: stored.clientId,
    }
    await saveEnvelope(providerId, next)
    return next
  } catch { return null }
}

/**
 * Returns a valid access token, refreshing transparently if needed.
 * Null = "user must reconnect" — never fake success.
 */
export async function getValidAccessToken(providerId: string): Promise<string | null> {
  const envelope = await loadEnvelope(providerId)
  if (!envelope) return null

  const accessToken = await decryptField(envelope.at)
  if (!accessToken) return null

  const REFRESH_MARGIN_MS = 60_000
  if (Date.now() < envelope.exp - REFRESH_MARGIN_MS) {
    return accessToken
  }

  const refreshToken = await decryptField(envelope.rt)
  const refreshed = await refreshAccessToken(providerId, {
    accessToken, refreshToken, expiresAt: envelope.exp, scope: envelope.scope,
    tokenUrl: envelope.tokenUrl, clientId: envelope.clientId,
  })
  return refreshed?.accessToken ?? null
}

/** Does this token set expire within `withinMs`? (pure, testable) */
export function isTokenExpired(expiresAt: number, now: number = Date.now(), withinMs: number = 60_000): boolean {
  return now >= expiresAt - withinMs
}
