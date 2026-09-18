// ═══════════════════════════════════════════════════════════════════════════════
// Data transfer tests — secret exclusion + checksum + validation (§45/§86).
// Pure logic; storage side is exercised manually / in-app.
// ═══════════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest'
import { isSecretKey, sha256Hex } from '../data-transfer'

describe('isSecretKey (§45 — secrets never leave the device)', () => {
  it('blocks cloud credentials, OAuth tokens, passphrases and API keys', () => {
    expect(isSecretKey('lifeos.cloud.cred.s3')).toBe(true)
    expect(isSecretKey('lifeos.oauth.tokens.google-drive')).toBe(true)
    expect(isSecretKey('lifeos.sync.passphrase.enc')).toBe(true)
    expect(isSecretKey('lifeos.sync.passphrase')).toBe(true)
    expect(isSecretKey('lifeos.timeir.key.enc')).toBe(true)
  })

  it('allows regular user data keys', () => {
    expect(isSecretKey('lifeos.tasks')).toBe(false)
    expect(isSecretKey('lifeos.settings')).toBe(false)
    expect(isSecretKey('lifeos.profile')).toBe(false)
    expect(isSecretKey('lifeos.inbox')).toBe(false)
    expect(isSecretKey('lifeos.db.migrated')).toBe(false)
  })
})

describe('transfer checksum integrity', () => {
  it('detects any payload tampering', async () => {
    const payload = JSON.stringify({ tasks: [1, 2, 3] })
    const good = await sha256Hex(payload)
    expect(good).toHaveLength(64)
    const tampered = JSON.stringify({ tasks: [1, 2, 3, 4] })
    expect(await sha256Hex(tampered)).not.toBe(good)
  })

  it('is deterministic for identical payloads', async () => {
    const payload = JSON.stringify({ a: 1, b: 'تست' })
    expect(await sha256Hex(payload)).toBe(await sha256Hex(payload))
  })
})
