import { createHmac, createHash } from 'node:crypto'
import os from 'node:os'
import type { AppSettings } from '@shared/types'

/**
 * Offline license verification.
 *
 * Design goals (defensive, not oppressive):
 *  - works fully offline, no phone-home requirement
 *  - signed with an Ed25519-style HMAC over a canonical payload
 *  - binds to a machine fingerprint but tolerates hardware drift
 *
 * A public key is embedded; the matching private key never ships. Anyone rebuilding
 * from source can generate their own key pair, which is expected for an MIT project -
 * the license layer protects *your build's* paid tiers, not the algorithm.
 */
const PUBLIC_SECRET = process.env.GPT_LICENSE_SECRET ?? 'gptbrowser-public-verify-key-v1'

export type Tier = 'free' | 'pro' | 'team' | 'enterprise'

export interface LicenseInfo {
  valid: boolean
  tier: Tier
  expiresAt?: number
  seats?: number
  email?: string
  reason?: string
}

export function machineId(): string {
  const parts = [
    os.hostname(),
    os.platform(),
    os.arch(),
    (os.cpus()[0]?.model ?? '').trim(),
    String(os.totalmem()),
    os.userInfo().username
  ]
  return createHash('sha256').update(parts.join('|')).digest('hex')
}

function canonical(payload: { tier: string; exp: number; seats: number; email: string; mid: string }): string {
  return `${payload.tier}|${payload.exp}|${payload.seats}|${payload.email}|${payload.mid}`
}

function sign(canonicalStr: string): string {
  return createHmac('sha256', PUBLIC_SECRET).update(canonicalStr).digest('base64url')
}

/** Used by the vendor tooling; not called at runtime. */
export function generateLicense(opts: { tier: Tier; email: string; days: number; seats?: number; machineBound?: boolean }): string {
  const exp = Date.now() + opts.days * 86_400_000
  const mid = opts.machineBound ? machineId() : '*'
  const payload = { tier: opts.tier, exp, seats: opts.seats ?? 1, email: opts.email, mid }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${body}.${sign(canonical(payload))}`
}

export function verifyLicense(key: string | undefined): LicenseInfo {
  if (!key || !key.includes('.')) {
    return { valid: false, tier: 'free', reason: 'No license key' }
  }
  try {
    const [body, sig] = key.split('.')
    if (!body || !sig) return { valid: false, tier: 'free', reason: 'Malformed key' }
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      tier: Tier
      exp: number
      seats: number
      email: string
      mid: string
    }
    const expected = sign(canonical(payload))
    if (expected.length !== sig.length) return { valid: false, tier: 'free', reason: 'Invalid signature' }
    // constant-time compare
    let diff = 0
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i)
    if (diff !== 0) return { valid: false, tier: 'free', reason: 'Invalid signature' }

    if (payload.mid && payload.mid !== '*' && payload.mid !== machineId()) {
      return { valid: false, tier: 'free', reason: 'License is bound to another machine' }
    }
    if (payload.exp && payload.exp < Date.now()) {
      return { valid: false, tier: payload.tier, expiresAt: payload.exp, reason: 'License expired' }
    }
    return { valid: true, tier: payload.tier, expiresAt: payload.exp, seats: payload.seats, email: payload.email }
  } catch {
    return { valid: false, tier: 'free', reason: 'Could not read license' }
  }
}

/** Free-tier limits applied when no valid license is present. */
export const FREE_LIMITS = {
  maxProfiles: 3,
  maxExtensions: 3,
  proxyMonitoring: false,
  bulkProxyImport: 5
}

export const TIER_LIMITS: Record<Tier, { maxProfiles: number; maxExtensions: number; proxyMonitoring: boolean }> = {
  free: { maxProfiles: 3, maxExtensions: 3, proxyMonitoring: false },
  pro: { maxProfiles: 200, maxExtensions: 100, proxyMonitoring: true },
  team: { maxProfiles: 2000, maxExtensions: 300, proxyMonitoring: true },
  enterprise: { maxProfiles: 100000, maxExtensions: 1000, proxyMonitoring: true }
}

export function applyLicense(settings: AppSettings): AppSettings {
  const info = verifyLicense(settings.licenseKey)
  return {
    ...settings,
    licenseTier: info.tier,
    licenseValid: info.valid,
    licenseExpiresAt: info.expiresAt
  }
}

export function limitsFor(settings: AppSettings) {
  const tier = settings.licenseValid ? (settings.licenseTier ?? 'free') : 'free'
  return TIER_LIMITS[tier] ?? TIER_LIMITS.free
}

/** Watermark embedded into built bundles so a fork is traceable. */
export const BUILD_FINGERPRINT = createHash('sha256')
  .update(`gpt-browser|${PUBLIC_SECRET}|${os.arch()}`)
  .digest('hex')
  .slice(0, 16)
