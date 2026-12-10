import type { Notification } from '@shared/types'
import { ProfileService } from './core/profiles'
import { ProxyService } from './core/proxies'
import { ExtensionService } from './core/extensions'
import { HistoryService } from './core/history'
import { SettingsService } from './core/settings'
import { BrowserLauncher } from './engine/launcher'
import { ProxyMonitor } from './core/monitor'
import { logMain } from './core/logger'

export interface Services {
  profiles: ProfileService
  proxies: ProxyService
  extensions: ExtensionService
  history: HistoryService
  settings: SettingsService
  launcher: BrowserLauncher
  monitor: ProxyMonitor
  notifications: NotificationStore
}

export class NotificationStore {
  private items: Notification[] = []
  private readonly max = 300

  add(n: Notification): void {
    this.items.unshift(n)
    if (this.items.length > this.max) this.items.length = this.max
  }

  list(): Notification[] {
    return [...this.items]
  }

  markRead(ids?: string[]): void {
    if (!ids?.length) {
      for (const n of this.items) n.read = true
      return
    }
    const set = new Set(ids)
    for (const n of this.items) if (set.has(n.id)) n.read = true
  }

  clear(): void {
    this.items = []
  }

  unreadCount(): number {
    return this.items.filter((n) => !n.read).length
  }
}

let services: Services | null = null

export async function initServices(emit: (event: any) => void): Promise<Services> {
  const settings = new SettingsService()
  await settings.init()

  const profiles = new ProfileService()
  await profiles.init()

  const proxies = new ProxyService()
  await proxies.init()

  const extensions = new ExtensionService()
  await extensions.init()

  const history = new HistoryService(settings.get().historyRetentionDays)
  await history.init()

  const notifications = new NotificationStore()

  let pendingHistory: any[] = []
  let historyTimer: NodeJS.Timeout | null = null

  const launcher = new BrowserLauncher({
    onHistory: (entries) => {
      pendingHistory.push(...entries)
      if (historyTimer) return
      historyTimer = setTimeout(() => {
        historyTimer = null
        const batch = pendingHistory.splice(0, pendingHistory.length)
        if (!batch.length) return
        void history.add(batch).catch(() => undefined)
        emit({ type: 'history:bulk', payload: batch.slice(-40) })
      }, 200)
    },
    onExited: (profileId, code) => {
      const profile = profiles.get(profileId)
      void profiles.setStatus(profileId, code === 0 || code === null ? 'idle' : 'error', {
        runtime: undefined,
        lastError: code && code !== 0 ? `Browser exited with code ${code}` : undefined
      })
      monitor.forget(profileId)
      emit({
        type: 'profile:status',
        payload: { profileId, status: 'idle', error: code && code !== 0 ? `Exited (${code})` : undefined }
      })
      emit({ type: 'profiles:changed', payload: profiles.list() })
      logMain('launcher', `profile ${profile?.name ?? profileId} exited`)
    }
  })

  let monitor!: ProxyMonitor
  monitor = new ProxyMonitor(
    {
      proxies,
      launcher,
      getProfiles: () => profiles.list(),
      notify: (n) => {
        notifications.add(n)
        // The setting only mutes the surface (toasts); the event still lands in
        // the drawer so nothing is silently lost.
        if (settings.get().notificationsEnabled === false && n.kind !== 'proxy-down') return
        emit({ type: 'notification', payload: n })
      },
      onProxyUpdated: (p) => emit({ type: 'proxies:changed', payload: proxies.list() }),
      onProfileIp: (profileId, ip) => {
        const profile = profiles.get(profileId)
        if (!profile?.runtime) return
        profile.runtime = { ...profile.runtime, lastIp: ip, exitIp: ip }
        void profiles.update(profileId, { runtime: profile.runtime }).catch(() => undefined)
        emit({ type: 'profiles:changed', payload: profiles.list() })
      }
    },
    settings.get().proxyMonitorInterval
  )

  services = { profiles, proxies, extensions, history, settings, launcher, monitor, notifications }

  if (settings.get().proxyMonitorEnabled) monitor.start()

  return services
}

export function getServices(): Services {
  if (!services) throw new Error('Services not initialised')
  return services
}

export async function shutdownServices(): Promise<void> {
  if (!services) return
  services.monitor.stop()
  await services.launcher.stopAll()
  await Promise.allSettled([
    services.profiles.flush(),
    services.proxies.flush(),
    services.settings.flush(),
    services.extensions.flush(),
    services.history.close()
  ])
  services = null
}
