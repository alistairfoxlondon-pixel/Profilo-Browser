import path from 'node:path'
import type { ProxyConfig, ProxyCheckResult } from '@shared/types'
import { shortId } from '@shared/ids'
import { JsonStore } from './store'
import { paths } from './paths'
import { checkProxy } from '../net/checker'
import { logMain } from './logger'

interface ProxyDb {
  proxies: ProxyConfig[]
}

export interface ParsedProxyLine {
  type: ProxyConfig['type']
  host: string
  port: number
  username?: string
  password?: string
  label?: string
}

/** Parse the many formats users paste in bulk. */
export function parseProxyLine(line: string): ParsedProxyLine | null {
  const raw = line.trim()
  if (!raw || raw.startsWith('#') || raw.startsWith('//')) return null

  // scheme://user:pass@host:port  |  scheme://host:port:user:pass
  const schemeMatch = raw.match(/^(https?|socks4|socks5|socks):\/\/(.+)$/i)
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase().replace('socks', 'socks5')
    const type = (scheme === 'socks' ? 'socks5' : scheme) as ProxyConfig['type']
    const rest = schemeMatch[2]
    if (rest.includes('@')) {
      try {
        const u = new URL(`${schemeMatch[1]}://${rest}`)
        return {
          type,
          host: u.hostname,
          port: Number(u.port) || 0,
          username: decodeURIComponent(u.username) || undefined,
          password: decodeURIComponent(u.password) || undefined
        }
      } catch {
        return null
      }
    }
    // host:port:user:pass
    const parts = rest.split(':')
    if (parts.length >= 2) {
      return {
        type,
        host: parts[0],
        port: Number(parts[1]) || 0,
        username: parts[2] || undefined,
        password: parts.slice(3).join(':') || undefined
      }
    }
    return null
  }

  const parts = raw.split(/[:\s,;|]+/).filter(Boolean)
  if (parts.length < 2) return null

  const host = parts[0]
  const port = Number(parts[1])
  if (!host || !Number.isFinite(port) || port <= 0 || port > 65535) return null

  let username: string | undefined
  let password: string | undefined
  let type: ProxyConfig['type'] = 'http'

  if (parts.length >= 4) {
    username = parts[2]
    password = parts.slice(3).join(':')
  } else if (parts.length === 3) {
    // could be host:port:user or type:host:port
    if (/^(http|https|socks4|socks5)$/i.test(parts[0])) {
      type = parts[0].toLowerCase() as ProxyConfig['type']
      return { type, host: parts[1], port: Number(parts[2]) || 0 }
    }
    username = parts[2]
  }

  return { type, host, port, username, password }
}

export function formatProxy(p: ProxyConfig): string {
  const auth = p.username ? `${p.username}:${p.password ?? ''}@` : ''
  return `${p.type}://${auth}${p.host}:${p.port}`
}

export class ProxyService {
  private store: JsonStore<ProxyDb>
  private cache: ProxyDb | null = null
  private checking = new Set<string>()

  constructor() {
    this.store = new JsonStore<ProxyDb>(path.join(paths.db, 'proxies.json'), () => ({ proxies: [] }))
  }

  async init(): Promise<void> {
    this.cache = await this.store.read()
  }

  private db(): ProxyDb {
    if (!this.cache) throw new Error('ProxyService not initialised')
    return this.cache
  }

  list(): ProxyConfig[] {
    return [...this.db().proxies].sort((a, b) => b.createdAt - a.createdAt)
  }

  get(id: string): ProxyConfig | undefined {
    return this.db().proxies.find((p) => p.id === id)
  }

  async bulkImport(text: string): Promise<{ added: number; invalid: number; proxies: ProxyConfig[] }> {
    const lines = text.split(/\r?\n/)
    const added: ProxyConfig[] = []
    let invalid = 0
    for (const line of lines) {
      const parsed = parseProxyLine(line)
      if (!parsed || !parsed.port) {
        if (line.trim()) invalid++
        continue
      }
      const dup = this.db().proxies.find(
        (p) => p.host === parsed.host && p.port === parsed.port && p.username === parsed.username
      )
      if (dup) continue
      const proxy: ProxyConfig = {
        id: shortId('px', 10),
        label: parsed.label ?? `${parsed.host}:${parsed.port}`,
        type: parsed.type,
        host: parsed.host,
        port: parsed.port,
        username: parsed.username,
        password: parsed.password,
        status: 'unknown',
        createdAt: Date.now()
      }
      this.db().proxies.push(proxy)
      added.push(proxy)
    }
    await this.store.write(this.db())
    return { added: added.length, invalid, proxies: added }
  }

  async update(id: string, patch: Partial<ProxyConfig>): Promise<ProxyConfig | undefined> {
    const p = this.get(id)
    if (!p) return undefined
    Object.assign(p, patch, { id: p.id })
    await this.store.write(this.db())
    return p
  }

  async remove(ids: string[]): Promise<void> {
    this.db().proxies = this.db().proxies.filter((p) => !ids.includes(p.id))
    await this.store.write(this.db())
  }

  async check(id: string): Promise<ProxyCheckResult | null> {
    const proxy = this.get(id)
    if (!proxy) return null
    if (this.checking.has(id)) {
      return null
    }
    this.checking.add(id)
    try {
      await this.update(id, { status: 'checking' })
      const result = await checkProxy(proxy)
      await this.update(id, {
        status: result.ok ? 'ok' : 'fail',
        exitIp: result.ip,
        country: result.country,
        countryCode: result.countryCode,
        city: result.city,
        region: result.region,
        timezone: result.timezone,
        isp: result.isp,
        score: result.score,
        latencyMs: result.latencyMs,
        lastCheckedAt: Date.now()
      })
      return result
    } catch (err) {
      logMain('proxy', `check failed: ${String(err)}`)
      await this.update(id, { status: 'fail', lastCheckedAt: Date.now(), score: 0 })
      return null
    } finally {
      this.checking.delete(id)
    }
  }

  async checkMany(ids: string[], concurrency = 4): Promise<Record<string, ProxyCheckResult | null>> {
    const out: Record<string, ProxyCheckResult | null> = {}
    const queue = [...ids]
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length) {
        const id = queue.shift()
        if (!id) break
        out[id] = await this.check(id)
      }
    })
    await Promise.all(workers)
    return out
  }

  async flush(): Promise<void> {
    await this.store.flushNow()
  }
}
