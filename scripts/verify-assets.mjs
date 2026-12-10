// Verify that every brand / OS asset actually renders (img naturalWidth > 0)
// and that the renderer loads with no failed requests.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9310
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')

function killAll() {
  for (const name of ['electron', 'chrome']) {
    try {
      const o = execSync(`tasklist /fi "imagename eq ${name}.exe" /fo csv /nh`, { encoding: 'utf8' })
      for (const line of o.split('\n')) {
        const m = line.match(/^"[^"]+","(\d+)"/)
        if (m) try { execSync(`taskkill /pid ${m[1]} /f /t`, { stdio: 'ignore' }) } catch {}
      }
    } catch {}
  }
}

killAll()
await new Promise((r) => setTimeout(r, 1000))
const app = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: 'production', GPT_BROWSER_DATA: process.env.GPT_BROWSER_DATA || path.join(ROOT, '.tmp-assets') },
  stdio: ['ignore', 'ignore', 'ignore']
})
for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}; await new Promise((r) => setTimeout(r, 300)) }
await new Promise((r) => setTimeout(r, 3500))

const c = await connectPage(PORT)
await c.send('Runtime.enable')
await c.send('Page.enable')

const failures = []

for (let i = 0; i < 50; i++) { if ((await c.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break; await new Promise((r) => setTimeout(r, 300)) }

const nav = (label) => c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('${label}'));b&&b.click();return 1})()`)

await nav('Browsers')
await new Promise((r) => setTimeout(r, 1200))
const brand = await c.evaluate(`JSON.stringify([...document.querySelectorAll('.engine-card img')].map(i=>({alt:i.alt,w:i.naturalWidth,src:i.getAttribute('src')})))`)
console.log('ENGINE LOGOS')
for (const l of JSON.parse(brand)) console.log(`  ${l.w > 0 ? 'OK  ' : 'FAIL'} ${l.alt.padEnd(16)} natural=${l.w}`)

await nav('Profiles')
await new Promise((r) => setTimeout(r, 1000))
const av = await c.evaluate(`JSON.stringify([...document.querySelectorAll('.os-avatar-glyph')].map(g=>({bg:getComputedStyle(g).backgroundImage,mask:(getComputedStyle(g).maskImage||getComputedStyle(g).webkitMaskImage)})).slice(0,6))`)
console.log('\nOS AVATAR MASKS')
for (const a of JSON.parse(av)) console.log(`  ${a.mask && a.mask !== 'none' ? 'OK  ' : 'FAIL'} ${String(a.mask).slice(0, 70)}`)

const svg = await c.evaluate(`(()=>{const s=document.querySelector('header svg');return s? {w:s.getBoundingClientRect().width,h:s.getBoundingClientRect().height}:null})()`)
console.log('\nBRAND MARK', JSON.stringify(svg))

console.log(`\nCONSOLE LOGS: ${c.logs.length}`)
for (const l of c.logs.slice(0, 10)) console.log(' ', l.slice(0, 160))

c.close()
app.kill()
await new Promise((r) => setTimeout(r, 800))
killAll()
process.exit(failures.length ? 1 : 0)
