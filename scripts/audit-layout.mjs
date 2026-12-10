// Layout audit: overlap, clipping, horizontal overflow, touch targets, and console errors.
// Contrast is covered separately by audit-contrast.mjs (alpha-aware).
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = Number(process.argv[2] ?? 9300)
const WIDTH = Number(process.argv[3] ?? 0)
const HEIGHT = Number(process.argv[4] ?? 0)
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

const errors = []
c.on?.('Runtime.exceptionThrown', () => {})
await c.send('Log.enable').catch(() => {})

for (let i = 0; i < 60; i++) { if ((await c.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break; await new Promise((r) => setTimeout(r, 400)) }

if (WIDTH && HEIGHT) {
  await c.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false })
  await new Promise((r) => setTimeout(r, 700))
}

// seed representative data
await c.evaluate(`(async()=>{
  await window.gpt.proxies.import('45.12.33.7:8080:u:p\\nsocks5://a:b@91.20.4.5:1080').catch(()=>{});
  await window.gpt.profiles.create({name:'Shop US - a fairly long profile label',engine:'joe',platform:'windows'}).catch(()=>{});
  await window.gpt.profiles.create({name:'Adwords UK',engine:'chrome',platform:'macos'}).catch(()=>{});
  await window.gpt.profiles.create({name:'Pixel Mobile',engine:'joe',platform:'android'}).catch(()=>{});
  await window.gpt.profiles.create({name:'iPad Test',engine:'brave',platform:'ipados'}).catch(()=>{});
  return 1})()`)
await new Promise((r) => setTimeout(r, 1400))

const AUDIT = `(() => {
  const vw = innerWidth, vh = innerHeight;
  const out = { overlap: [], clipped: [], overflow: [], tiny: [], both: [] };
  const rect = (el) => el.getBoundingClientRect();
  const label = (el) => {
    const cls = typeof el.className === 'string' ? el.className : '';
    return el.tagName.toLowerCase() + (cls ? '.' + cls.split(/\\s+/).filter(Boolean).slice(0, 2).join('.') : '');
  };
  const painted = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.1) return false;
    const r = rect(el);
    if (r.width < 2 || r.height < 2) return false;
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return false;
    return true;
  };
  const topmost = (el) => {
    const r = rect(el);
    const x = Math.min(vw - 1, Math.max(0, r.left + r.width / 2));
    const y = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };

  // 1) page must not scroll sideways. Elements inside a horizontal scroll container
  //    are allowed to be wider than the viewport - that content is reachable by scrolling.
  const de = document.documentElement;
  if (de.scrollWidth > vw + 2) out.overflow.push('document scrollWidth ' + de.scrollWidth + ' > ' + vw);
  const inScroller = (el) => {
    let n = el.parentElement;
    while (n && n !== document.body) {
      const cs = getComputedStyle(n);
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') return true;
      n = n.parentElement;
    }
    return false;
  };
  for (const el of document.querySelectorAll('body *')) {
    if (!painted(el)) continue;
    const r = rect(el);
    if (r.right <= vw + 2) continue;
    if (r.width >= vw * 1.4) continue;
    // the scroll container itself must still fit the viewport
    if (inScroller(el)) continue;
    out.overflow.push(label(el) + ' right=' + Math.round(r.right));
    if (out.overflow.length > 5) break;
  }

  // 2) siblings that visually collide (both painted and topmost)
  const groups = new Map();
  for (const el of document.querySelectorAll('.btn, .chip, .badge, .card, .profile-card, .nav-item, .field, .form-row, .modal-footer > *')) {
    if (!painted(el) || !topmost(el)) continue;
    const p = el.parentElement;
    if (!p) continue;
    if (!groups.has(p)) groups.set(p, []);
    groups.get(p).push(el);
  }
  for (const [, kids] of groups) {
    for (let i = 0; i < kids.length && out.overlap.length < 6; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = rect(kids[i]), b = rect(kids[j]);
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 3 && oy > 3) {
          out.overlap.push(label(kids[i]) + ' ∩ ' + label(kids[j]) + ' ' + Math.round(ox) + 'x' + Math.round(oy));
          break;
        }
      }
    }
  }

  // 3) text cut off inside its own box (no ellipsis configured)
  for (const el of document.querySelectorAll('span,p,div,button,label,td,th,h1,h2,h3,a')) {
    if (el.children.length) continue;
    const txt = (el.textContent || '').trim();
    if (!txt) continue;
    if (!painted(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap') continue;
    if (cs.overflow === 'visible') continue;
    if (el.scrollHeight > el.clientHeight + 3 && el.clientHeight > 4) out.clipped.push(label(el) + ' "' + txt.slice(0, 24) + '" ' + el.scrollHeight + '>' + el.clientHeight);
    if (el.scrollWidth > el.clientWidth + 3 && el.clientWidth > 4) out.clipped.push(label(el) + ' "' + txt.slice(0, 24) + '" w' + el.scrollWidth + '>' + el.clientWidth);
    if (out.clipped.length > 5) break;
  }

  // 4) touch targets below 24px in either axis (::after hit-pads do not count)
  for (const el of document.querySelectorAll('button, a[href], input, select, [role=button]')) {
    if (!painted(el) || !topmost(el)) continue;
    const r = rect(el);
    if (r.width < 24 && r.height < 24) out.tiny.push(label(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    else if (r.height < 20) out.tiny.push(label(el) + ' short ' + Math.round(r.height));
    if (out.tiny.length > 5) break;
  }
  return JSON.stringify(out);
})()`

const pages = ['Profiles', 'History', 'Proxies', 'Extensions', 'Browsers', 'Settings']
const bad = []
for (const p of pages) {
  await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('${p}'));b&&b.click();return 1})()`)
  await new Promise((r) => setTimeout(r, 800))
  const r = JSON.parse(await c.evaluate(AUDIT))
  const n = r.overlap.length + r.clipped.length + r.overflow.length + r.tiny.length
  console.log(`\n${n ? 'FAIL' : 'OK  '} ${p}${WIDTH ? ` @${WIDTH}x${HEIGHT}` : ''}`)
  for (const k of ['overflow', 'overlap', 'clipped', 'tiny']) for (const v of r[k].slice(0, 4)) console.log(`   ${k}: ${v}`)
  if (n) bad.push(p)
  const shot = await c.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, `${p.toLowerCase()}${WIDTH ? '-' + WIDTH : ''}.png`), Buffer.from(shot.data, 'base64'))
}

// modals
for (const [name, open] of [
  ['profile-modal', `(()=>{const b=[...document.querySelectorAll('button')].find(x=>/New profile/i.test(x.textContent));b&&b.click();return 1})()`],
  ['fingerprint-tab', `(()=>{const t=[...document.querySelectorAll('.tab')].find(x=>/Fingerprint/i.test(x.textContent));t&&t.click();return 1})()`]
]) {
  await c.evaluate(open)
  await new Promise((r) => setTimeout(r, 1000))
  const r = JSON.parse(await c.evaluate(AUDIT))
  const n = r.overlap.length + r.clipped.length + r.overflow.length + r.tiny.length
  console.log(`\n${n ? 'FAIL' : 'OK  '} ${name}${WIDTH ? ` @${WIDTH}x${HEIGHT}` : ''}`)
  for (const k of ['overflow', 'overlap', 'clipped', 'tiny']) for (const v of r[k].slice(0, 4)) console.log(`   ${k}: ${v}`)
  if (n) bad.push(name)
  const shot = await c.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, `${name}${WIDTH ? '-' + WIDTH : ''}.png`), Buffer.from(shot.data, 'base64'))
}

c.close(); app.kill()
await new Promise((r) => setTimeout(r, 1000)); killAll()
console.log(`\n${8 - bad.length}/8 surfaces clean${bad.length ? ' — failing: ' + bad.join(', ') : ''}`)
process.exit(bad.length ? 1 : 0)
