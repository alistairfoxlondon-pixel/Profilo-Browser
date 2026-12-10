import type { Notification, Profile, ProxyConfig } from '@shared/types'
import type { ProxyService } from './proxies'
import type { BrowserLauncher } from '../engine/launcher'
import { shortId } from '@shared/ids'
import { logMain } from './logger'
import { ProxyRelay } from '../net/relay'
import { httpVia } from '../net/checker'

export interface MonitorDeps {
  proxies: ProxyService
  launcher: BrowserLauncher
  getProfiles: () => Profile[]
  notify: (n: Notification) => void
  onProxyUpdated: (p: ProxyConfig) => void
  /** live exit-IP change for a running profile (drives the card readout) */
  onProfileIp?: (profileId: string, ip: string) => void
}

interface WatchState {
  lastIp?: string
  down: boolean
  consecutiveFailures: number
}

/**
 * Live proxy monitor.
 *
 * For every running profile we re-resolve the exit IP through its own relay.
 *  - a change of IP raises a "rotated" notification with old/new values
 *  - an unreachable proxy raises a "down" notification once, then recovers silently
 */
export class ProxyMonitor {
  private timer: NodeJS.Timeout | null = null
  private state = new Map<string, WatchState>()
  private running = false
  private deps: MonitorDeps
  private intervalSec: number

  constructor(deps: MonitorDeps, intervalSec = 60) {
    this.deps = deps
    this.intervalSec = intervalSec
  }

  setInterval_(sec: number): void {
    this.intervalSec = Math.max(15, Math.min(3600, sec))
    if (this.running) {
      this.stop()
      this.start()
    }
  }

  start(): void {
    if (this.running) return
    this.running = true
    const tick = (): void => {
      void this.probe()
    }
    this.timer = setInterval(tick, this.intervalSec * 1000)
    if (this.timer.unref) this.timer.unref()
    setTimeout(tick, 6000)
  }

  stop(): void {
    this.running = false
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private async probe(): Promise<void> {
    const instances = this.deps.launcher.list()
    if (!instances.length) return
    const profiles = this.deps.getProfiles()

    await Promise.all(
      instances.map(async (inst) => {
        const profile = profiles.find((p) => p.id === inst.profileId)
        if (!profile?.proxyId) return
        const proxy = this.deps.proxies.get(profile.proxyId)
        if (!proxy) return

        const prev = this.state.get(profile.id) ?? { down: false, consecutiveFailures: 0 }
        try {
          const relay = new ProxyRelay(proxy)
          await relay.start()
          const ip = await exitIpVia(relay.port)
          await relay.stop()

          if (!ip) {
            prev.consecutiveFailures++
            if (prev.consecutiveFailures >= 2 && !prev.down) {
              prev.down = true
              this.state.set(profile.id, prev)
              this.deps.notify({
                id: shortId('n', 10),
                kind: 'proxy-down',
                title: 'Proxy offline',
                message: `${proxy.label} stopped responding. Profile "${profile.name}" has no exit route.`,
                profileId: profile.id,
                profileName: profile.name,
                createdAt: Date.now(),
                read: false,
                meta: { proxy: proxy.label }
              })
              void this.deps.proxies.update(proxy.id, { status: 'fail' })
            }
            this.state.set(profile.id, prev)
            return
          }

          if (prev.lastIp && prev.lastIp !== ip) {
            this.deps.notify({
              id: shortId('n', 10),
              kind: 'proxy-rotated',
              title: 'Proxy IP rotated',
              message: `${profile.name}: ${prev.lastIp} → ${ip}`,
              profileId: profile.id,
              profileName: profile.name,
              createdAt: Date.now(),
              read: false,
              meta: { previousIp: prev.lastIp, newIp: ip, proxy: proxy.label }
            })
          }

          if (prev.down) {
            this.deps.notify({
              id: shortId('n', 10),
              kind: 'success',
              title: 'Proxy back online',
              message: `${proxy.label} is reachable again (${ip}).`,
              profileId: profile.id,
              profileName: profile.name,
              createdAt: Date.now(),
              read: false
            })
          }

          if (prev.lastIp !== ip) this.deps.onProfileIp?.(profile.id, ip)
          this.state.set(profile.id, { lastIp: ip, down: false, consecutiveFailures: 0 })
          if (proxy.exitIp !== ip || proxy.status !== 'ok') {
            const updated = await this.deps.proxies.update(proxy.id, { exitIp: ip, status: 'ok' })
            if (updated) this.deps.onProxyUpdated(updated)
          }
        } catch (err) {
          logMain('monitor', `probe failed for ${profile.name}: ${String(err)}`)
        }
      })
    )
  }

  forget(profileId: string): void {
    this.state.delete(profileId)
  }
}

async function exitIpVia(relayPort: number): Promise<string | null> {
  const endpoints = ['https://api.ipify.org?format=json', 'https://ipwho.is/']
  for (const url of endpoints) {
    try {
      const body = await httpVia(relayPort, url, 12000)
      const json = JSON.parse(body)
      const ip = json.ip ?? null
      if (ip) return ip
    } catch {
      continue
    }
  }
  return null
}
