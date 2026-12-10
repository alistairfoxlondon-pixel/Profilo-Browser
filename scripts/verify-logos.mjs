// Verify every engine logo actually loads as an image (not a broken src) and is visible.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.argv[2] ?? 9400)
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
const OUT = path.join(ROOT, 'ui-shots')

function killAll() {
  for (const name of ['electron', 'chrome']) {
    try {
      const o = execSync(`tasklist /fi "imagename eq ${name}.exe" /fo csv /nh`, { encoding: 'utf8' })
      for (const line of o.split('\n')) { const m = line.match(/^"[^"]+","(\d+)"/); if (m) try { execSync(`taskkill /pid ${m[1]} /f /t`, { stdio: 'ignore' }) } catch {} }
    } catch {}
  }
}

killAll()
await new Promise((r) => setTimeout(r, 1200))
fs.mkdirSync(OUT, { recursive: true })
const app = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], { cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'ignore'] })
for (let i = 0; i < 130; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}; await new Promise((r) => setTimeout(r, 350)) }
await new Promise((r) => setTimeout(r, 4000))
const c = await connectPage(PORT)
await c.send('Runtime.enable')
await c.send('Page.enable')
for (let i = 0; i < 60; i++) { if ((await c.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break; await new Promise((r) => setTimeout(r, 400)) }

// Go to Browsers page where all engine rows render.
await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('Browsers'));b&&b.click();return 1})()`)
await new Promise((r) => setTimeout(r, 1500))

const report = await c.evaluate(`(() => {
  const imgs = [...document.querySelectorAll('img')];
  return JSON.stringify(imgs.map(i => ({
    alt: i.alt,
    src: i.src.startsWith('data:') ? 'data:' + i.src.slice(5, 30) + '...' : i.src.split('/').pop(),
    complete: i.complete,
    nw: i.naturalWidth,
    nh: i.naturalHeight,
    w: Math.round(i.getBoundingClientRect().width),
    h: Math.round(i.getBoundingClientRect().height),
    visible: i.getBoundingClientRect().width > 0
  })));
})()`)

const imgs = JSON.parse(report)
console.log(`\n${imgs.length} logo <img> elements on the Browsers page:\n`)
let broken = 0
for (const i of imgs) {
  const ok = i.complete && i.nw > 0 && i.visible
  if (!ok) broken++
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${String(i.alt).padEnd(20)} ${String(i.nw).padStart(4)}x${String(i.nh).padEnd(4)} shown ${i.w}x${i.h}  ${i.src}`)
}

const shot = await c.send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(path.join(OUT, 'brands.png'), Buffer.from(shot.data, 'base64'))
console.log(`\nscreenshot: ui-shots/brands.png`)
console.log(broken ? `\n${broken} BROKEN LOGO(S)` : `\nall ${imgs.length} logos loaded`)

c.close(); app.kill()
await new Promise((r) => setTimeout(r, 900)); killAll()
process.exit(broken || imgs.length === 0 ? 1 : 0)
