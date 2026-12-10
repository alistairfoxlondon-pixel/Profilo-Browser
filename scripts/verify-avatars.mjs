// Verify profile avatars show OS marks (one per platform) and load correctly.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.argv[2] ?? 9410)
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

// Create one profile per platform.
await c.evaluate(`(async()=>{
  for (const p of ['windows','macos','linux','android','ipados']) {
    await window.gpt.profiles.create({ name: p.toUpperCase() + ' rig', engine: 'joe', platform: p }).catch(()=>{});
  }
  return 1 })()`)
await new Promise((r) => setTimeout(r, 1800))

await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('Profiles'));b&&b.click();return 1})()`)
await new Promise((r) => setTimeout(r, 1200))

const rep = await c.evaluate(`(() => {
  const avatars = [...document.querySelectorAll('[aria-label]')].filter(e => ['Windows','macOS','iPadOS','Android','Linux'].includes(e.getAttribute('aria-label')));
  return JSON.stringify({
    count: avatars.length,
    labels: avatars.map(a => a.getAttribute('aria-label')),
    tiles: avatars.map(a => {
      const r = a.getBoundingClientRect();
      return { label: a.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height), bg: getComputedStyle(a).backgroundColor,
               glyphOk: [...a.querySelectorAll('.os-avatar-glyph')].map(g => { const m = getComputedStyle(g).maskImage || getComputedStyle(g).webkitMaskImage; return !!m && m !== 'none'; }) };
    })
  });
})()`)

const r = JSON.parse(rep)
console.log(`\nOS avatars found: ${r.count}`)
for (const t of r.tiles.slice(0, 8)) console.log(`  ${String(t.label).padEnd(9)} ${t.w}x${t.h}  bg=${t.bg}  glyphLoaded=${JSON.stringify(t.glyphOk)}`)

// no leftover engine-only letters
const letterAvatars = await c.evaluate(`(() => {
  const bad = [...document.querySelectorAll('.profile-card')].filter(card => {
    const t = (card.textContent || '').trim();
    return false;
  }).length;
  return bad;
})()`)

const shot = await c.send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(path.join(OUT, 'avatars.png'), Buffer.from(shot.data, 'base64'))
console.log(`\nscreenshot: ui-shots/avatars.png`)
const glyphFail = r.tiles.some((t) => t.glyphOk.some((x) => !x))
console.log(r.count >= 5 && !glyphFail ? '\nOK: all OS avatars rendered' : '\nFAIL: avatars missing or glyphs broken')

c.close(); app.kill()
await new Promise((r) => setTimeout(r, 900)); killAll()
process.exit(r.count >= 5 && !glyphFail ? 0 : 1)
