import net from 'node:net'

/** Low-level SOCKS4/SOCKS5 handshake helpers used by the relay and the checker. */

export function buildSocks5Connect(host: string, port: number, username?: string, password?: string): Buffer[] {
  const parts: Buffer[] = []
  const hasAuth = !!(username || password)
  parts.push(Buffer.from(hasAuth ? [0x05, 0x02, 0x00, 0x02] : [0x05, 0x01, 0x00]))

  const isIpv4 = net.isIP(host) === 4
  const isIpv6 = net.isIP(host) === 6
  const addrParts: number[] = []
  let addrBuf: Buffer

  if (isIpv4) {
    addrParts.push(0x01)
    addrBuf = Buffer.from(host.split('.').map(Number))
  } else if (isIpv6) {
    addrParts.push(0x04)
    const expanded = expandIpv6(host)
    addrBuf = Buffer.from(expanded)
  } else {
    addrParts.push(0x03)
    const nameBuf = Buffer.from(host, 'ascii')
    addrBuf = Buffer.concat([Buffer.from([nameBuf.length]), nameBuf])
  }

  const portBuf = Buffer.alloc(2)
  portBuf.writeUInt16BE(port, 0)
  parts.push(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, ...addrParts]), addrBuf, portBuf]))
  return parts
}

export function buildSocks5Auth(username: string, password: string): Buffer {
  const u = Buffer.from(username, 'utf8')
  const p = Buffer.from(password, 'utf8')
  return Buffer.concat([
    Buffer.from([0x01, u.length]),
    u,
    Buffer.from([p.length]),
    p
  ])
}

function expandIpv6(ip: string): number[] {
  const [head, tail] = ip.split('::')
  const headParts = head ? head.split(':') : []
  const tailParts = tail !== undefined ? (tail ? tail.split(':') : []) : []
  const missing = 8 - headParts.length - tailParts.length
  const groups = [...headParts, ...Array(Math.max(0, missing)).fill('0'), ...tailParts]
  const bytes: number[] = []
  for (const g of groups) {
    const v = parseInt(g || '0', 16) & 0xffff
    bytes.push((v >> 8) & 0xff, v & 0xff)
  }
  return bytes.slice(0, 16)
}

export function buildSocks4Connect(host: string, port: number, userId = ''): Buffer[] {
  const portBuf = Buffer.alloc(2)
  portBuf.writeUInt16BE(port, 0)
  const uid = Buffer.from(userId, 'ascii')
  const parts: Buffer[] = []
  const isIpv4 = net.isIP(host) === 4
  if (isIpv4) {
    const ipBuf = Buffer.from(host.split('.').map(Number))
    parts.push(Buffer.concat([Buffer.from([0x04, 0x01]), portBuf, ipBuf, uid, Buffer.from([0x00])]))
  } else {
    // SOCKS4a: 0.0.0.x with hostname appended
    const nameBuf = Buffer.from(host, 'ascii')
    parts.push(
      Buffer.concat([
        Buffer.from([0x04, 0x01]),
        portBuf,
        Buffer.from([0, 0, 0, 1]),
        uid,
        Buffer.from([0x00]),
        nameBuf,
        Buffer.from([0x00])
      ])
    )
  }
  return parts
}

export interface HandshakeResult {
  ok: boolean
  error?: string
}

/** Perform the CONNECT handshake on an established socket. */
export async function socks5Handshake(
  socket: net.Socket,
  host: string,
  port: number,
  username?: string,
  password?: string
): Promise<HandshakeResult> {
  const hasAuth = !!(username || password)
  socket.write(Buffer.from(hasAuth ? [0x05, 0x02, 0x00, 0x02] : [0x05, 0x01, 0x00]))

  const method = await readExactly(socket, 2, 8000)
  if (!method) return { ok: false, error: 'socks5: no method response' }
  if (method[0] !== 0x05) return { ok: false, error: 'socks5: bad version' }
  if (method[1] === 0xff) return { ok: false, error: 'socks5: no acceptable auth method' }

  if (method[1] === 0x02) {
    if (!username) return { ok: false, error: 'socks5: auth required but no credentials' }
    socket.write(buildSocks5Auth(username, password ?? ''))
    const authResp = await readExactly(socket, 2, 8000)
    if (!authResp) return { ok: false, error: 'socks5: auth timeout' }
    if (authResp[1] !== 0x00) return { ok: false, error: 'socks5: authentication rejected' }
  }

  const req = buildSocks5Connect(host, port)[1]
  socket.write(req)

  const head = await readExactly(socket, 4, 12000)
  if (!head) return { ok: false, error: 'socks5: connect timeout' }
  if (head[0] !== 0x05) return { ok: false, error: 'socks5: bad reply version' }
  if (head[1] !== 0x00) {
    return { ok: false, error: `socks5: connect failed code ${head[1]}` }
  }
  // consume bound address
  const atyp = head[3]
  if (atyp === 0x01) await readExactly(socket, 4 + 2, 8000)
  else if (atyp === 0x04) await readExactly(socket, 16 + 2, 8000)
  else if (atyp === 0x03) {
    const lenBuf = await readExactly(socket, 1, 8000)
    if (lenBuf) await readExactly(socket, lenBuf[0] + 2, 8000)
  }
  return { ok: true }
}

export async function socks4Handshake(
  socket: net.Socket,
  host: string,
  port: number,
  userId = ''
): Promise<HandshakeResult> {
  const req = buildSocks4Connect(host, port, userId)[0]
  socket.write(req)
  const resp = await readExactly(socket, 8, 12000)
  if (!resp) return { ok: false, error: 'socks4: connect timeout' }
  if (resp[1] !== 0x5a) return { ok: false, error: `socks4: failed code ${resp[1]}` }
  return { ok: true }
}

export function readExactly(socket: net.Socket, n: number, timeoutMs: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    let buf = Buffer.alloc(0)
    let done = false
    const finish = (v: Buffer | null): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onErr)
      socket.off('close', onClose)
      resolve(v)
    }
    const onData = (chunk: Buffer): void => {
      buf = Buffer.concat([buf, chunk])
      if (buf.length >= n) {
        const out = buf.subarray(0, n)
        const rest = buf.subarray(n)
        if (rest.length) socket.unshift(rest)
        finish(out)
      }
    }
    const onErr = (): void => finish(null)
    const onClose = (): void => finish(null)
    const timer = setTimeout(() => finish(null), timeoutMs)
    socket.on('data', onData)
    socket.on('error', onErr)
    socket.on('close', onClose)
  })
}
