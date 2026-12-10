import path from 'node:path'
import type { AppSettings } from '@shared/types'
import { JsonStore } from './store'
import { paths } from './paths'
import { applyLicense } from './license'

export class SettingsService {
  private store: JsonStore<AppSettings>
  private cache: AppSettings | null = null

  constructor() {
    this.store = new JsonStore<AppSettings>(path.join(paths.db, 'settings.json'), () => ({
      dataDir: paths.root,
      proxyMonitorInterval: 60,
      proxyMonitorEnabled: true,
      notificationsEnabled: true,
      theme: 'dark',
      hardwareAcceleration: true,
      historyRetentionDays: 180,
      defaultEngine: 'joe',
      launchArgs: '',
      licenseTier: 'free',
      licenseValid: false,
      telemetry: false
    }))
  }

  async init(): Promise<void> {
    const raw = await this.store.read()
    this.cache = applyLicense({ ...raw, dataDir: paths.root })
    if (!this.cache.licenseKey) {
      this.cache.licenseValid = false
      this.cache.licenseTier = 'free'
    }
  }

  get(): AppSettings {
    if (!this.cache) throw new Error('SettingsService not initialised')
    return this.cache
  }

  async update(patch: Partial<AppSettings>): Promise<AppSettings> {
    const next = applyLicense({ ...this.get(), ...patch, dataDir: paths.root })
    this.cache = next
    await this.store.write(next)
    return next
  }

  async flush(): Promise<void> {
    await this.store.flushNow()
  }
}
