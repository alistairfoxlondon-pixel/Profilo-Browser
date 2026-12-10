// Shared helper: connect to a CDP page target using the built-in WebSocket.
export async function connectPage(port, opts = {}) {
  let targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  let page = targets.find((t) => t.type === 'page' && (opts.any || !t.url.startsWith('devtools://')))
  if (!page && opts.create) {
    // open a fresh tab so a slow or hostile page cannot poison the next one
    await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(opts.create)}`, { method: 'PUT' }).catch(async () => {
      await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(opts.create)}`)
    })
    await new Promise((r) => setTimeout(r, 900))
    targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    page = targets.find((t) => t.type === 'page' && (opts.any || !t.url.startsWith('devtools://')))
  }
  if (!page) throw new Error(`no page target on ${port}: ${targets.map((t) => t.url).join(', ')}`)

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 1
  const pending = new Map()
  const logs = []

  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data))
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) p.reject(new Error(JSON.stringify(m.error)))
      else p.resolve(m.result)
      return
    }
    if (m.method === 'Runtime.consoleAPICalled') {
      logs.push(`[${m.params.type}] ${m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`)
    } else if (m.method === 'Runtime.exceptionThrown') {
      logs.push(`[EXCEPTION] ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`)
    } else if (m.method === 'Log.entryAdded') {
      logs.push(`[log:${m.params.entry.level}] ${m.params.entry.text}`)
    }
  })

  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error('ws error')), { once: true })
  })

  const send = (method, params = {}) => {
    const mid = id++
    return new Promise((resolve, reject) => {
      pending.set(mid, { resolve, reject })
      ws.send(JSON.stringify({ id: mid, method, params }))
    })
  }

  const evaluate = async (expression, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true })
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    }
    return r.result.value
  }

  return { ws, send, evaluate, logs, target: page, close: () => ws.close() }
}
