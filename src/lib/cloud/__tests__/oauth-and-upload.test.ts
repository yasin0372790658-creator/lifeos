// ═══════════════════════════════════════════════════════════════════════════════
// Phase 7-8 tests: OAuth token expiry logic + Google Drive multipart encoding.
// Pure logic — no network, no IndexedDB.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import { isTokenExpired } from '../oauth-tokens'
import { buildMultipartBody } from '../google-drive-provider'

// ─── Token expiry (§40-adjacent: never send stale tokens) ─────────────────────

describe('isTokenExpired', () => {
  it('token valid far in the future → not expired', () => {
    const now = 1_000_000
    expect(isTokenExpired(now + 3600_000, now)).toBe(false)
  })

  it('token expiring within the 60s margin → treated as expired', () => {
    const now = 1_000_000
    expect(isTokenExpired(now + 30_000, now)).toBe(true)
  })

  it('token already expired → expired', () => {
    const now = 1_000_000
    expect(isTokenExpired(now - 1, now)).toBe(true)
  })
})

// ─── Google Drive multipart body (upload correctness) ─────────────────────────

describe('buildMultipartBody', () => {
  it('wraps metadata + content between boundaries', () => {
    const metadata = { name: 'test.enc', parents: ['appDataFolder'] }
    const content = new TextEncoder().encode('HELLO-LIFEOS')
    const body = buildMultipartBody(metadata, content, 'BOUNDARY123')

    const text = new TextDecoder().decode(body)
    expect(text).toContain('--BOUNDARY123')
    expect(text).toContain('Content-Type: application/json')
    expect(text).toContain('"name":"test.enc"')
    expect(text).toContain('HELLO-LIFEOS')
    expect(text.endsWith(`\r\n--BOUNDARY123--\r\n`)).toBe(true)
  })

  it('preserves binary content byte-exact (no UTF-8 corruption)', () => {
    const binary = new Uint8Array([0, 1, 2, 255, 254, 0x80, 0x7f])
    const body = buildMultipartBody({ name: 'b' }, binary, 'B')
    // tail must come right after the binary content
    const headLen = new TextEncoder().encode(
      `--B\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"name":"b"}\r\n--B\r\nContent-Type: application/octet-stream\r\n\r\n`,
    ).byteLength
    for (let i = 0; i < binary.length; i++) {
      expect(body[headLen + i]).toBe(binary[i])
    }
  })
})
