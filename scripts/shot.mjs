// Dev utility: screenshot + console capture of the running app over CDP.
import fs from 'node:fs'

const PORT = process.argv[2] ? Number(process.argv[2]) : 9222
const OUT = process.argv[3] ?? 'shot.png'

const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
const targets = await res.json()
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'))
if (!page) {
  console.error('no page target', targets.map((t) => t.url))
  process.exit(1)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 1
const pending = new Map()
const logs = []

ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString())
  if (msg.id) {
    const p = pending.get(msg.id)
    if (p) {
      pending.delete(msg.id)
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result)
    }
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    logs.push(`[${msg.params.type}] ${msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`)
  } else if (msg.method === 'Runtime.exceptionThrown') {
    logs.push(`[EXCEPTION] ${msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text}`)
  } else if (msg.method === 'Log.entryAdded') {
    logs.push(`[log:${msg.params.entry.level}] ${msg.params.entry.text}`)
  }
})

function send(method, params = {}) {
  const mid = id++
  return new Promise((resolve, reject) => {
    pending.set(mid, { resolve, reject })
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
}

await new Promise((r) => ws.on('open', r))
await send('Runtime.enable')
await send('Log.enable')
await send('Page.enable')

// error surface check
const errs = await send('Runtime.evaluate', {
  expression: `JSON.stringify({
    rootChildren: document.getElementById('root')?.children.length ?? -1,
    title: document.title,
    navItems: document.querySelectorAll('.nav-item').length,
    pageTitle: document.querySelector('.page-title')?.textContent ?? null,
    bodyText: (document.body.innerText||'').slice(0,200)
  })`,
  returnByValue: true
})
console.log('DOM:', errs.result.value)

await new Promise((r) => setTimeout(r, 600))
const shot = await send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
console.log('saved', OUT)
if (logs.length) console.log('LOGS:\n' + logs.join('\n'))
ws.close()
process.exit(0)
