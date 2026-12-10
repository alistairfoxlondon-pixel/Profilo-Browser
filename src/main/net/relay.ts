import net from 'node:net'
import http from 'node:http'
import type { ProxyConfig } from '@shared/types'
import { socks4Handshake, socks5Handshake } from './socks'

/**
 * Local authenticating relay.
 *
 * Chromium cannot take proxy credentials on the command line, so each profile gets a
 * loopback HTTP proxy that transparently forwards upstream with auth. This also gives us:
 *  - a single choke point for DNS-leak prevention (hostnames resolved upstream)
 *  - live byte counters + connection stats per profile
 *  - instant failover signalling for the proxy monitor
 */
export class ProxyRelay {
  private server: http.Server | null = null
  private sockets = new Set<net.Socket>()
  public port = 0
  public bytesUp = 0
  public bytesDown = 0
  public openConnections = 0
  public lastError: string | null = null

  constructor(private readonly proxy: ProxyConfig) {}

  async start(): Promise<number> {
    if (this.server) return this.port

    const server = http.createServer((req, res) => this.handleHttp(req, res))
    server.on('connect', (req, socket, head) => this.handleConnect(req, socket as net.Socket, head))
    server.on('connection', (socket) => {
      this.sockets.add(socket)
      this.openConnections++
      socket.on('close', () => {
        this.sockets.delete(socket)
        this.openConnections = Math.max(0, this.openConnections - 1)
      })
    })
    server.on('clientError', (_err, socket) => {
      try {
        socket.destroy()
      } catch {
        /* ignore */
      }
    })

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        if (addr && typeof addr === 'object') this.port = addr.port
        resolve()
      })
    })
    this.server = server
    return this.port
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const target = req.url ?? ''
    let hostname = ''
    let port = 80
    try {
      const u = new URL(target)
      hostname = u.hostname
      port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80)
    } catch {
      res.writeHead(400).end('bad request')
      return
    }

    const upstream = await this.dial(hostname, port)
    if (!upstream) {
      res.writeHead(502).end('proxy unreachable')
      return
    }

    // tunnel raw HTTP through upstream so SOCKS and HTTP proxies behave identically
    const headers = Object.entries(req.headers)
      .filter(([k]) => k.toLowerCase() !== 'proxy-connection')
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
      .join('\r\n')
    const head = `${req.method} ${target} HTTP/1.1\r\n${headers}\r\n\r\n`
    upstream.write(head)
    req.pipe(upstream)
    req.on('data', (c: Buffer) => (this.bytesUp += c.length))
    upstream.on('data', (c: Buffer) => {
      this.bytesDown += c.length
    })
    upstream.pipe(res)
    const cleanup = (): void => {
      try {
        upstream.destroy()
      } catch {
        /* ignore */
      }
    }
    res.on('close', cleanup)
    upstream.on('error', () => {
      try {
        res.destroy()
      } catch {
        /* ignore */
      }
    })
  }

  private async handleConnect(req: http.IncomingMessage, clientSocket: net.Socket, head: Buffer): Promise<void> {
    const [host, portStr] = (req.url ?? '').split(':')
    const port = Number(portStr) || 443
    clientSocket.on('error', () => {
      try {
        clientSocket.destroy()
      } catch {
        /* ignore */
      }
    })

    const upstream = await this.dial(host, port)
    if (!upstream) {
      clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
      return
    }

    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head && head.length) upstream.write(head)

    clientSocket.on('data', (c: Buffer) => (this.bytesUp += c.length))
    upstream.on('data', (c: Buffer) => {
      this.bytesDown += c.length
    })

    clientSocket.pipe(upstream)
    upstream.pipe(clientSocket)

    const kill = (): void => {
      try {
        upstream.destroy()
      } catch {
        /* ignore */
      }
      try {
        clientSocket.destroy()
      } catch {
        /* ignore */
      }
    }
    clientSocket.on('close', kill)
    upstream.on('close', kill)
    upstream.on('error', kill)
  }

  /** Establish a connection to host:port through the configured upstream proxy. */
  private async dial(host: string, port: number, timeoutMs = 20000): Promise<net.Socket | null> {
    const p = this.proxy
    const socket = await connectTo(p.host, p.port, timeoutMs)
    if (!socket) {
      this.lastError = `connect failed ${p.host}:${p.port}`
      return null
    }

    try {
      if (p.type === 'socks5') {
        const r = await socks5Handshake(socket, host, port, p.username, p.password)
        if (!r.ok) {
          this.lastError = r.error ?? 'socks5 handshake failed'
          socket.destroy()
          return null
        }
      } else if (p.type === 'socks4') {
        const r = await socks4Handshake(socket, host, port, p.username ?? '')
        if (!r.ok) {
          this.lastError = r.error ?? 'socks4 handshake failed'
          socket.destroy()
          return null
        }
      } else {
        // HTTP CONNECT to upstream proxy
        let req = `CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n`
        if (p.username) {
          const token = Buffer.from(`${p.username}:${p.password ?? ''}`).toString('base64')
          req += `Proxy-Authorization: Basic ${token}\r\n`
        }
        req += 'Proxy-Connection: Keep-Alive\r\n\r\n'
        socket.write(req)

        const status = await readLine(socket, 15000)
        if (!status) {
          this.lastError = 'proxy: no response'
          socket.destroy()
          return null
        }
        if (!/^HTTP\/1\.[01] 2\d\d/.test(status)) {
          this.lastError = `proxy: ${status.trim().slice(0, 80)}`
          socket.destroy()
          return null
        }
        // consume remaining headers
        await consumeHeaders(socket, 8000)
      }
      socket.setNoDelay(true)
      return socket
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err)
      try {
        socket.destroy()
      } catch {
        /* ignore */
      }
      return null
    }
  }

  async stop(): Promise<void> {
    for (const s of this.sockets) {
      try {
        s.destroy()
      } catch {
        /* ignore */
      }
    }
    this.sockets.clear()
    if (this.server) {
      const srv = this.server
      this.server = null
      await new Promise<void>((resolve) => {
        srv.close(() => resolve())
        setTimeout(resolve, 1200)
      })
    }
  }
}

function connectTo(host: string, port: number, timeoutMs: number): Promise<net.Socket | null> {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    let settled = false
    const done = (v: net.Socket | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.removeAllListeners('error')
      socket.removeAllListeners('connect')
      if (!v) socket.destroy()
      resolve(v)
    }
    const timer = setTimeout(() => done(null), timeoutMs)
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => {
      socket.setTimeout(0)
      done(socket)
    })
    socket.once('error', () => done(null))
    socket.connect(port, host)
  })
}

function readLine(socket: net.Socket, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    let buf = ''
    let settled = false
    const finish = (v: string | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onErr)
      resolve(v)
    }
    const onData = (chunk: Buffer): void => {
      buf += chunk.toString('latin1')
      const idx = buf.indexOf('\r\n')
      if (idx >= 0) {
        const line = buf.slice(0, idx)
        const rest = buf.slice(idx + 2)
        if (rest) socket.unshift(Buffer.from(rest, 'latin1'))
        finish(line)
      }
    }
    const onErr = (): void => finish(null)
    const timer = setTimeout(() => finish(null), timeoutMs)
    socket.on('data', onData)
    socket.on('error', onErr)
  })
}

function consumeHeaders(socket: net.Socket, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let buf = ''
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onErr)
      resolve()
    }
    const onData = (chunk: Buffer): void => {
      buf += chunk.toString('latin1')
      const idx = buf.indexOf('\r\n\r\n')
      if (idx >= 0) {
        const rest = buf.slice(idx + 4)
        if (rest) socket.unshift(Buffer.from(rest, 'latin1'))
        finish()
      }
      if (buf.length > 65536) finish()
    }
    const onErr = (): void => finish()
    const timer = setTimeout(finish, timeoutMs)
    socket.on('data', onData)
    socket.on('error', onErr)
  })
}
