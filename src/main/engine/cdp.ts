export interface CdpEvent {
  method: string
  params: Record<string, any>
  sessionId?: string
}

type Listener = (ev: CdpEvent) => void

interface PendingCall {
  resolve: (v: any) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

/**
 * Minimal, dependency-free CDP client.
 *
 * Uses the WebSocket implementation that ships with the Electron runtime (Node >= 22),
 * so there are no native addons to compile or break across Electron upgrades.
 */
export class CdpClient {
  private ws: WebSocket | null = null
  private nextId = 1
  private pending = new Map<number, PendingCall>()
  private listeners = new Set<Listener>()
  private closed = false
  private readonly url: string

  private constructor(url: string) {
    this.url = url
  }

  static async connect(wsUrl: string, timeoutMs = 15000): Promise<CdpClient> {
    const client = new CdpClient(wsUrl)
    await client.open(timeoutMs)
    return client
  }

  private open(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false
      let ws: WebSocket
      try {
        ws = new WebSocket(this.url)
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)))
        return
      }
      this.ws = ws

      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        try {
          ws.close()
        } catch {
          /* ignore */
        }
        reject(new Error('CDP connect timeout'))
      }, timeoutMs)

      ws.addEventListener('open', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      })
      ws.addEventListener('message', (ev) => {
        this.onMessage(typeof ev.data === 'string' ? ev.data : String(ev.data))
      })
      ws.addEventListener('error', () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(new Error('CDP socket error'))
      })
      ws.addEventListener('close', () => {
        this.closed = true
        for (const [, p] of this.pending) {
          clearTimeout(p.timer)
          p.reject(new Error('CDP connection closed'))
        }
        this.pending.clear()
      })
    })
  }

  private onMessage(raw: string): void {
    let msg: any
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }

    if (typeof msg.id === 'number') {
      const pending = this.pending.get(msg.id)
      if (!pending) return
      clearTimeout(pending.timer)
      this.pending.delete(msg.id)
      if (msg.error) {
        pending.reject(
          new Error(`${msg.error.message ?? 'CDP error'}${msg.error.data ? ` (${msg.error.data})` : ''}`)
        )
      } else {
        pending.resolve(msg.result)
      }
      return
    }

    if (msg.method) {
      const ev: CdpEvent = { method: msg.method, params: msg.params ?? {}, sessionId: msg.sessionId }
      for (const listener of this.listeners) {
        try {
          listener(ev)
        } catch {
          /* listener isolation: one bad handler must not break the rest */
        }
      }
    }
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  send<T = any>(method: string, params: Record<string, any> = {}, sessionId?: string, timeoutMs = 20000): Promise<T> {
    if (this.closed || !this.ws || this.ws.readyState !== 1) {
      return Promise.reject(new Error('CDP socket not open'))
    }
    const id = this.nextId++
    const payload: Record<string, any> = { id, method, params }
    if (sessionId) payload.sessionId = sessionId

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP timeout: ${method}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.ws!.send(JSON.stringify(payload))
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  async close(): Promise<void> {
    this.closed = true
    if (this.ws) {
      try {
        this.ws.close()
      } catch {
        /* ignore */
      }
      this.ws = null
    }
  }

  get isOpen(): boolean {
    return !this.closed && this.ws?.readyState === 1
  }
}

/** Poll /json/version until the browser exposes a debugging endpoint. */
export async function waitForCdp(
  port: number,
  timeoutMs = 30000,
  isAlive: () => boolean = () => true
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  let lastErr = 'unknown'
  while (Date.now() < deadline) {
    if (!isAlive()) throw new Error('Browser process exited before CDP was ready')
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })
      if (res.ok) {
        const json = (await res.json()) as { webSocketDebuggerUrl?: string }
        if (json.webSocketDebuggerUrl) return json.webSocketDebuggerUrl
      }
      lastErr = `HTTP ${res.status}`
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err)
    }
    await new Promise((r) => setTimeout(r, 180))
  }
  throw new Error(`CDP not ready on port ${port}: ${lastErr}`)
}

export interface CdpTarget {
  id: string
  type: string
  url: string
  title: string
  webSocketDebuggerUrl?: string
}

export async function listTargets(port: number): Promise<CdpTarget[]> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })
    if (!res.ok) return []
    return (await res.json()) as CdpTarget[]
  } catch {
    return []
  }
}

export async function findFreePort(start = 9300, end = 9900): Promise<number> {
  const net = await import('node:net')
  for (let port = start; port <= end; port++) {
    const free = await new Promise<boolean>((resolve) => {
      const srv = net.createServer()
      srv.once('error', () => resolve(false))
      srv.once('listening', () => srv.close(() => resolve(true)))
      srv.listen(port, '127.0.0.1')
    })
    if (free) return port
  }
  throw new Error('No free CDP port available')
}
