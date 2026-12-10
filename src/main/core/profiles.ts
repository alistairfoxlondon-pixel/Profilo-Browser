import path from 'node:path'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import type {
  EngineId,
  FingerprintConfig,
  Group,
  NewProfileInput,
  PlatformId,
  Profile,
  ProfileSettings
} from '@shared/types'
import { shortId } from '@shared/ids'
import { JsonStore } from './store'
import { paths } from './paths'
import { generateFingerprint, normalizeFingerprint, hostBaseline, type HostBaseline } from '../fingerprint/generator'

/** Every new profile opens on a check page so the identity can be verified at a glance. */
export const DEFAULT_START_URL = 'https://www.browserscan.net/'

export const DEFAULT_SETTINGS: ProfileSettings = {
  blockImages: false,
  blockMedia: false,
  blockWebfonts: false,
  memoryLimitMb: 0,
  pasteHumanized: true,
  suppressDialogs: false,
  extensionIds: [],
  restoreSession: true,
  portScanProtection: true
}

interface ProfileDb {
  profiles: Profile[]
  groups: Group[]
  baseline?: HostBaseline
}

const GROUP_COLORS = ['#7c6cff', '#22d3ee', '#34d399', '#fbbf24', '#fb7185', '#a78bfa', '#38bdf8']

export class ProfileService {
  private store: JsonStore<ProfileDb>
  private cache: ProfileDb | null = null

  constructor() {
    this.store = new JsonStore<ProfileDb>(path.join(paths.db, 'profiles.json'), () => ({
      profiles: [],
      groups: [{ id: 'g_default', name: 'Default', color: GROUP_COLORS[0], createdAt: Date.now() }]
    }))
  }

  async init(): Promise<void> {
    this.cache = await this.store.read()
    this.cache.baseline = this.cache.baseline ?? hostBaseline()
    if (!this.cache.groups.length) {
      this.cache.groups = [{ id: 'g_default', name: 'Default', color: GROUP_COLORS[0], createdAt: Date.now() }]
    }
    // repair any profiles with drifted fingerprints
    for (const p of this.cache.profiles) {
      p.fingerprint = normalizeFingerprint(p.fingerprint)
      p.settings = { ...DEFAULT_SETTINGS, ...p.settings }
      if (p.status === 'running' || p.status === 'starting') p.status = 'idle'
      p.runtime = undefined
    }
    await this.store.write(this.cache)
  }

  private db(): ProfileDb {
    if (!this.cache) throw new Error('ProfileService not initialised')
    return this.cache
  }

  private async persist(): Promise<void> {
    await this.store.write(this.db())
  }

  list(): Profile[] {
    return [...this.db().profiles].sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1
      return (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt)
    })
  }

  get(id: string): Profile | undefined {
    return this.db().profiles.find((p) => p.id === id)
  }

  groups(): Group[] {
    return [...this.db().groups]
  }

  async create(input: NewProfileInput): Promise<Profile> {
    const platform: PlatformId = input.platform
    const engine: EngineId = input.engine
    const baseline = this.db().baseline ?? hostBaseline()

    const fingerprint: FingerprintConfig = generateFingerprint({
      platform,
      engine,
      baseline,
      matchHost: platform === baseline.platform
    })

    const now = Date.now()
    const profile: Profile = {
      id: shortId('p', 12),
      name: input.name.trim() || 'New Profile',
      engine,
      fingerprint,
      proxyId: input.proxyId,
      startUrls: input.startUrls?.length ? input.startUrls : [DEFAULT_START_URL],
      groupId: input.groupId ?? this.db().groups[0]?.id,
      tags: input.tags ?? [],
      notes: '',
      status: 'idle',
      createdAt: now,
      updatedAt: now,
      favorite: false,
      settings: { ...DEFAULT_SETTINGS },
      kernelVersion: undefined
    }

    this.db().profiles.push(profile)
    await this.persist()
    return profile
  }

  async update(id: string, patch: Partial<Profile>): Promise<Profile> {
    const profile = this.get(id)
    if (!profile) throw new Error('Profile not found')

    if (patch.fingerprint) {
      patch.fingerprint = normalizeFingerprint({ ...profile.fingerprint, ...patch.fingerprint })
    }
    if (patch.settings) {
      patch.settings = { ...profile.settings, ...patch.settings }
    }
    Object.assign(profile, patch, { id: profile.id, updatedAt: Date.now() })
    await this.persist()
    return profile
  }

  async setStatus(id: string, status: Profile['status'], extra?: Partial<Profile>): Promise<void> {
    const profile = this.get(id)
    if (!profile) return
    profile.status = status
    if (extra) Object.assign(profile, extra)
    profile.updatedAt = Date.now()
    await this.persist()
  }

  async markUsed(id: string): Promise<void> {
    const p = this.get(id)
    if (!p) return
    p.lastUsedAt = Date.now()
    await this.persist()
  }

  async delete(id: string): Promise<void> {
    const idx = this.db().profiles.findIndex((p) => p.id === id)
    if (idx < 0) return
    this.db().profiles.splice(idx, 1)
    await this.persist()
    // remove profile data directory (cookies, storage) - keeps disk clean
    const dir = paths.profileDir(id)
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }

  async duplicate(id: string): Promise<Profile> {
    const source = this.get(id)
    if (!source) throw new Error('Profile not found')
    const now = Date.now()
    const copy: Profile = {
      ...structuredClone(source),
      id: shortId('p', 12),
      name: `${source.name} copy`,
      status: 'idle',
      runtime: undefined,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: undefined,
      favorite: false,
      fingerprint: {
        ...source.fingerprint,
        seed: shortId('fp', 16)
      }
    }
    copy.fingerprint = normalizeFingerprint(copy.fingerprint)
    this.db().profiles.push(copy)
    await this.persist()
    return copy
  }

  async bulkStatus(status: Profile['status'], ids: string[]): Promise<void> {
    for (const id of ids) {
      const p = this.get(id)
      if (p) p.status = status
    }
    await this.persist()
  }

  async addGroup(name: string): Promise<Group> {
    const group: Group = {
      id: shortId('g', 8),
      name: name.trim() || 'Group',
      color: GROUP_COLORS[this.db().groups.length % GROUP_COLORS.length],
      createdAt: Date.now()
    }
    this.db().groups.push(group)
    await this.persist()
    return group
  }

  async removeGroup(id: string): Promise<void> {
    if (id === 'g_default') return
    this.db().groups = this.db().groups.filter((g) => g.id !== id)
    const fallback = this.db().groups[0]?.id
    for (const p of this.db().profiles) if (p.groupId === id) p.groupId = fallback
    await this.persist()
  }

  async importProfiles(data: unknown): Promise<{ imported: number; skipped: number }> {
    const arr = Array.isArray(data) ? data : (data as any)?.profiles
    if (!Array.isArray(arr)) throw new Error('Invalid import file')
    let imported = 0
    let skipped = 0
    for (const raw of arr) {
      try {
        if (!raw || typeof raw !== 'object' || !raw.fingerprint) {
          skipped++
          continue
        }
        const now = Date.now()
        const p: Profile = {
          ...(raw as Profile),
          id: shortId('p', 12),
          status: 'idle',
          runtime: undefined,
          createdAt: now,
          updatedAt: now
        }
        p.fingerprint = normalizeFingerprint({ ...p.fingerprint, seed: shortId('fp', 16) })
        p.settings = { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) }
        this.db().profiles.push(p)
        imported++
      } catch {
        skipped++
      }
    }
    await this.persist()
    return { imported, skipped }
  }

  exportProfiles(ids?: string[]): Profile[] {
    const all = this.db().profiles
    const selected = ids?.length ? all.filter((p) => ids.includes(p.id)) : all
    return selected.map((p) => ({ ...structuredClone(p), status: 'idle', runtime: undefined }))
  }

  /** Legacy data-dir migration helper: detects a pre-existing import. */
  async profileDirExists(id: string): Promise<boolean> {
    return fs.existsSync(paths.profileUserData(id))
  }

  async flush(): Promise<void> {
    await this.store.flushNow()
  }
}
