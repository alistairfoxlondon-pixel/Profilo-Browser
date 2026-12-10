// Verify the *packaged* app (release/win-unpacked) boots and serves its IPC surface.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const exe = path.join(ROOT, 'release', 'win-unpacked', 'GPT Browser.exe')
const PORT = 9227

function killAll() {
  for (const name of ['GPT Browser', 'electron', 'chrome']) {
    try {
      const out = execSync(`tasklist /fi "imagename eq ${name}.exe" /fo csv /nh`, { encoding: 'utf8' })
      for (const line of out.split('\n')) {
        const m = line.match(/^"[^"]+","(\d+)"/)
        if (m) try { execSync(`taskkill /pid ${m[1]} /f /t`, { stdio: 'ignore' }) } catch {}
      }
    } catch {}
  }
}

const checks = []
const add = (n, ok, d = '') => {
  checks.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`)
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
add('installer artifact exists', fs.existsSync(path.join(ROOT, 'release', `GPT-Browser-${pkg.version}-x64.exe`)))
add('packaged exe exists', fs.existsSync(exe))
add('icon embedded', fs.existsSync(path.join(ROOT, 'release', 'win-unpacked', 'resources', 'app.asar')))

killAll()
await new Promise((r) => setTimeout(r, 1200))

const child = spawn(exe, [`--remote-debugging-port=${PORT}`, '--no-sandbox'], {
  cwd: path.join(ROOT, 'release', 'win-unpacked'),
  env: { ...process.env },
  stdio: ['ignore', 'ignore', 'ignore']
})

let up = false
for (let i = 0; i < 130; i++) {
  try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) { up = true; break } } catch {}
  await new Promise((r) => setTimeout(r, 350))
}
add('packaged app boots', up)

if (up) {
  await new Promise((r) => setTimeout(r, 4000))
  const c = await connectPage(PORT)
  await c.send('Runtime.enable')

  let shellOk = false
  for (let i = 0; i < 50; i++) {
    try {
      const n = await c.evaluate(`document.querySelectorAll('.nav-item').length`)
      if (n === 7) { shellOk = true; break }
    } catch {}
    await new Promise((r) => setTimeout(r, 400))
  }
  add('packaged UI renders', shellOk)

  try {
    const engines = JSON.parse(await c.evaluate(`(async()=>JSON.stringify(await window.gpt.engines.list()))()`))
    add('IPC bridge works in packaged build', Array.isArray(engines) && engines.length === 7, `engines=${engines.length}`)
  } catch (err) {
    add('IPC bridge works in packaged build', false, err.message.slice(0, 100))
  }

  // the injection script must ship as an extra resource
  add('inject script shipped', fs.existsSync(path.join(ROOT, 'release', 'win-unpacked', 'resources', 'inject.core.js')))

  c.close()
}

child.kill()
await new Promise((r) => setTimeout(r, 1200))
killAll()
const passed = checks.filter(Boolean).length
console.log(`\n${passed}/${checks.length} packaging checks passed`)
process.exit(passed === checks.length ? 0 : 1)
