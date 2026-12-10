import net from 'node:net'
import tls from 'node:tls'
import http from 'node:http'
import type { ProxyCheckResult, ProxyConfig } from '@shared/types'
import { ProxyRelay } from './relay'

const IP_ENDPOINTS = [
  { url: 'https://ipwho.is/', parse: (j: any) => ({ ip: j.ip, country: j.country, cc: j.country_code, city: j.city, region: j.region, tz: j.timezone?.id, isp: j.connection?.isp }) },
  { url: 'https://ipinfo.io/json', parse: (j: any) => ({ ip: j.ip, country: j.country, cc: j.country, city: j.city, region: j.region, tz: j.timezone, isp: j.org }) },
  { url: 'http://ip-api.com/json/?fields=status,country,countryCode,regionName,city,timezone,isp,query', parse: (j: any) => ({ ip: j.query, country: j.country, cc: j.countryCode, city: j.city, region: j.regionName, tz: j.timezone, isp: j.isp }) }
]

interface GeoInfo {
  ip?: string
  country?: string
  cc?: string
  city?: string
  region?: string
  tz?: string
  isp?: string
}

/** Raw socket HTTP/HTTPS fetch that goes through a given local relay port. */
export function httpVia(port: number, url: string, timeoutMs = 12000): Promise<string> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const isHttps = u.protocol === 'https:'
    const host = u.hostname
    const target = u.port ? Number(u.port) : isHttps ? 443 : 80

    const connectReq = http.request({
      host: '127.0.0.1',
      port,
      method: 'CONNECT',
      path: `${host}:${target}`,
      headers: { Host: `${host}:${target}` },
      timeout: timeoutMs
    })
    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy()
        reject(new Error(`CONNECT ${res.statusCode}`))
        return
      }
      if (!isHttps) {
        const path = u.pathname + u.search
        socket.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: GPTBrowser/1.0\r\nAccept: application/json\r\nConnection: close\r\n\r\n`)
        collect(socket, resolve, reject)
        return
      }
      const tlsSocket = tls.connect({ socket, servername: host, rejectUnauthorized: false }, () => {
        const path = u.pathname + u.search
        tlsSocket.write(
          `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: GPTBrowser/1.0\r\nAccept: application/json\r\nConnection: close\r\n\r\n`
        )
      })
      collect(tlsSocket, resolve, reject)
    })
    connectReq.on('error', reject)
    connectReq.on('timeout', () => connectReq.destroy(new Error('timeout')))
    connectReq.end()
  })
}

function collect(socket: any, resolve: (v: string) => void, reject: (e: Error) => void): void {
  let raw = Buffer.alloc(0)
  const timer = setTimeout(() => {
    socket.destroy()
    reject(new Error('read timeout'))
  }, 15000)
  socket.on('data', (chunk: Buffer) => {
    raw = Buffer.concat([raw, chunk])
    if (raw.length > 1_500_000) {
      clearTimeout(timer)
      socket.destroy()
      reject(new Error('response too large'))
    }
  })
  socket.on('end', () => {
    clearTimeout(timer)
    const text = raw.toString('utf8')
    const idx = text.indexOf('\r\n\r\n')
    if (idx < 0) {
      reject(new Error('malformed response'))
      return
    }
    let body = text.slice(idx + 4)
    if (/transfer-encoding:\s*chunked/i.test(text.slice(0, idx))) body = dechunk(body)
    resolve(body)
  })
  socket.on('error', (e: Error) => {
    clearTimeout(timer)
    reject(e)
  })
}

function dechunk(body: string): string {
  let out = ''
  let i = 0
  while (i < body.length) {
    const nl = body.indexOf('\r\n', i)
    if (nl < 0) break
    const size = parseInt(body.slice(i, nl).trim(), 16)
    if (!size || Number.isNaN(size)) break
    out += body.slice(nl + 2, nl + 2 + size)
    i = nl + 2 + size + 2
  }
  return out
}

async function geoLookup(relayPort: number): Promise<GeoInfo | null> {
  for (const ep of IP_ENDPOINTS) {
    try {
      const body = await httpVia(relayPort, ep.url, 12000)
      const json = JSON.parse(body)
      const parsed = ep.parse(json)
      if (parsed && parsed.ip) return parsed
    } catch {
      continue
    }
  }
  return null
}

function scoreFor(latencyMs: number, hasGeo: boolean, isDataCenter: boolean): number {
  let score = 100
  if (latencyMs > 3000) score -= 45
  else if (latencyMs > 1500) score -= 30
  else if (latencyMs > 800) score -= 18
  else if (latencyMs > 400) score -= 8
  if (!hasGeo) score -= 25
  if (isDataCenter) score -= 10
  return Math.max(1, Math.min(100, Math.round(score)))
}

function looksDataCenter(isp?: string): boolean {
  if (!isp) return false
  return /digitalocean|amazon|aws|google cloud|microsoft azure|ovh|hetzner|linode|vultr|contabo|oracle cloud|cloudflare|hostinger|scaleway/i.test(
    isp
  )
}

/** Full check of one proxy: connectivity, exit ip, geo, latency, score. */
export async function checkProxy(proxy: ProxyConfig): Promise<ProxyCheckResult> {
  const started = Date.now()
  const relay = new ProxyRelay(proxy)
  try {
    await relay.start()
    const geo = await geoLookup(relay.port)
    const latencyMs = Date.now() - started
    if (!geo) {
      return {
        ok: false,
        latencyMs,
        score: 0,
        error: relay.lastError ?? 'Proxy did not return an exit IP'
      }
    }
    return {
      ok: true,
      ip: geo.ip,
      country: geo.country,
      countryCode: geo.cc,
      city: geo.city,
      region: geo.region,
      timezone: geo.tz,
      isp: geo.isp,
      latencyMs,
      score: scoreFor(latencyMs, true, looksDataCenter(geo.isp))
    }
  } catch (err) {
    return {
      ok: false,
      score: 0,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err)
    }
  } finally {
    await relay.stop()
  }
}

/** TCP reachability probe used for the lightweight status column. */
export function tcpPing(host: string, port: number, timeoutMs = 5000): Promise<number | null> {
  return new Promise((resolve) => {
    const start = Date.now()
    const socket = net.createConnection({ host, port })
    let done = false
    const finish = (v: number | null): void => {
      if (done) return
      done = true
      socket.destroy()
      resolve(v)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(Date.now() - start))
    socket.once('timeout', () => finish(null))
    socket.once('error', () => finish(null))
  })
}

/** Resolve geo for a raw IP without a proxy (used for the local machine). */
export async function geoForIp(ip: string): Promise<GeoInfo | null> {
  for (const ep of IP_ENDPOINTS) {
    try {
      const url = ep.url.includes('ip-api.com') || ep.url.includes('ipwho.is')
        ? ep.url.replace(/\/\?.*$/, '').replace(/\/$/, '') + (ep.url.includes('ip-api') ? `/json/${ip}?fields=status,country,countryCode,regionName,city,timezone,isp,query` : `/${ip}`)
        : ep.url
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) })
      if (!res.ok) continue
      const json = await res.json()
      const parsed = ep.parse(json)
      if (parsed?.ip) return parsed
    } catch {
      continue
    }
  }
  return null
}

export async function detectLocalIp(): Promise<string | null> {
  try {
    const res = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(6000) })
    if (!res.ok) return null
    const json = (await res.json()) as { ip?: string }
    return json.ip ?? null
  } catch {
    return null
  }
}
