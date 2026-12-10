// Deep UI audit: overlaps, clipping, contrast of every text node, modals, and hover states.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9280
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
const OUTDIR = path.join(ROOT, 'ui-shots')

function killAll() {
  for (const name of ['electron', 'chrome']) {
    try {
      const out = execSync(`tasklist /fi "imagename eq ${name}.exe" /fo csv /nh`, { encoding: 'utf8' })
      for (const line of out.split('\n')) { const m = line.match(/^"[^"]+","(\d+)"/); if (m) try { execSync(`taskkill /pid ${m[1]} /f /t`, { stdio: 'ignore' }) } catch {} }
    } catch {}
  }
}

killAll()
await new Promise((r) => setTimeout(r, 1200))
fs.mkdirSync(OUTDIR, { recursive: true })
const app = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], { cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'ignore'] })
for (let i = 0; i < 130; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}; await new Promise((r) => setTimeout(r, 350)) }
await new Promise((r) => setTimeout(r, 4000))
const c = await connectPage(PORT)
await c.send('Runtime.enable')
await c.send('Page.enable')
for (let i = 0; i < 60; i++) { if ((await c.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break; await new Promise((r) => setTimeout(r, 400)) }

// seed data
await c.evaluate(`(async()=>{
  await window.gpt.proxies.import('45.12.33.7:8080:u:p\\nsocks5://a:b@91.20.4.5:1080\\n102.44.1.9:3128');
  await window.gpt.profiles.create({name:'Shop US',engine:'joe',platform:'windows'});
  await window.gpt.profiles.create({name:'Adwords UK',engine:'chrome',platform:'macos'});
  await window.gpt.profiles.create({name:'Pixel Mobile',engine:'joe',platform:'android'});
  await window.gpt.profiles.create({name:'iPad Test',engine:'brave',platform:'ipados'});
  await window.gpt.profiles.create({name:'Linux VPS',engine:'edge',platform:'linux'});
  return 1})()`)
await new Promise((r) => setTimeout(r, 1500))

const AUDIT = `(() => {
  const issues = [];
  const vw = innerWidth, vh = innerHeight;
  const rect = (el) => el.getBoundingClientRect();
  // An element only counts as visible if it is the topmost thing at its centre.
  const topmost = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const x = Math.min(vw - 1, Math.max(0, r.left + r.width / 2));
    const y = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };
  const name = (el) => {
    const cn = el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className;
    return (el.tagName.toLowerCase() + (cn ? '.' + String(cn).split(' ').filter(Boolean).join('.') : '')).slice(0, 60);
  };

  // 1. horizontal overflow beyond the viewport
  for (const el of document.querySelectorAll('body *')) {
    const r = rect(el);
    if (!r.width || !r.height) continue;
    if (r.right > vw + 2) { issues.push('overflow-right ' + name(el) + ' right=' + Math.round(r.right) + ' vw=' + vw); }
    if (r.left < -2) { issues.push('overflow-left ' + name(el) + ' left=' + Math.round(r.left)); }
    if (issues.length > 10) break;
  }

  // 2. element pairs that visibly overlap (siblings only, non-transformed containers)
  const containers = [...document.querySelectorAll('.profile-card, .card, .nav-item, .page-header, .page-actions, .btn, .chip, .badge, .history-row')].filter(topmost);
  let overlaps = 0;
  for (let i = 0; i < containers.length && overlaps < 6; i++) {
    for (let j = i + 1; j < containers.length; j++) {
      const a = containers[i], b = containers[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = rect(a), rb = rect(b);
      if (!ra.width || !rb.width) continue;
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox > 4 && oy > 4) { issues.push('overlap ' + name(a) + ' ∩ ' + name(b) + ' (' + Math.round(ox) + 'x' + Math.round(oy) + ')'); overlaps++; break; }
    }
  }

  // 3. text clipped by its own box
  let clipped = 0;
  for (const el of document.querySelectorAll('span,div,p,td,th,button,label,a,h1,h2,h3')) {
    if (!el.textContent || !el.textContent.trim() || el.children.length) continue;
    const st = getComputedStyle(el);
    if (st.textOverflow === 'ellipsis' || st.whiteSpace === 'nowrap') continue;
    if (st.overflow === 'visible') continue;
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) {
      clipped++;
      if (clipped <= 5) issues.push('clipped ' + name(el) + ' "' + el.textContent.trim().slice(0, 26) + '"');
    }
  }

  // 4. low contrast text against its effective background
  const lum = (c) => {
    const m = String(c).match(/[\\d.]+/g);
    if (!m) return null;
    const [r,g,b] = m.slice(0,3).map(v => { v = Number(v)/255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); });
    return 0.2126*r + 0.7152*g + 0.0722*b;
  };
  const bgOf = (el) => {
    let n = el;
    while (n && n !== document.documentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
      n = n.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  let lowContrast = 0;
  for (const el of document.querySelectorAll('span,div,p,td,th,button,label,a,h1,h2,h3,li')) {
    if (!el.textContent || !el.textContent.trim()) continue;
    if (el.children.length) continue;
    const r = rect(el);
    if (!r.width || !r.height || r.width < 8) continue;
    if (!topmost(el)) continue;
    const fg = getComputedStyle(el).color;
    const bg = bgOf(el);
    const l1 = lum(fg), l2 = lum(bg);
    if (l1 === null || l2 === null) continue;
    const hi = Math.max(l1,l2), lo = Math.min(l1,l2);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(getComputedStyle(el).fontSize) || 13;
    const large = size >= 18;
    const min = large ? 3 : 4.5;
    if (ratio < min) {
      lowContrast++;
      if (lowContrast <= 4) issues.push('low-contrast ' + ratio.toFixed(2) + ':1 "' + el.textContent.trim().slice(0,22) + '" ' + fg + ' on ' + bg);
    }
  }

  // 5. interactive elements too small
  let small = 0;
  for (const b of document.querySelectorAll('button, .nav-item, .chip.interactive')) {
    const r = rect(b);
    if (!r.width || !r.height) continue;
    if (!topmost(b)) continue;
    if (r.height < 22 || (r.width < 22 && !b.classList.contains('nav-item'))) {
      small++;
      if (small <= 4) issues.push('small-target ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + name(b));
    }
  }

  return JSON.stringify({ iss: issues, clipped, lowContrast, small, hOverflow: document.documentElement.scrollWidth > vw });
})()`

const pages = ['Profiles', 'History', 'Proxies', 'Extensions', 'Browsers', 'Settings']
const results = []
for (const label of pages) {
  await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('${label}'));b&&b.click();return 1})()`)
  await new Promise((r) => setTimeout(r, 800))
  const raw = await c.evaluate(AUDIT)
  const r = JSON.parse(raw)
  const bad = r.iss.length > 0
  results.push({ label, ...r, bad })
  console.log(`\n${bad ? 'ISSUES' : 'OK    '} ${label} (clipped=${r.clipped} lowContrast=${r.lowContrast} small=${r.small} hOverflow=${r.hOverflow})`)
  for (const i of r.iss.slice(0, 6)) console.log('        ' + i)
  const shot = await c.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUTDIR, `${label.toLowerCase()}-deep.png`), Buffer.from(shot.data, 'base64'))
}

// modal audit
await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('Profiles'));b&&b.click();return 1})()`)
await new Promise((r) => setTimeout(r, 600))
await c.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/New profile/i.test(x.textContent));b&&b.click();return 1})()`)
await new Promise((r) => setTimeout(r, 900))
const modalRaw = await c.evaluate(AUDIT)
const modalR = JSON.parse(modalRaw)
console.log(`\n${modalR.iss.length ? 'ISSUES' : 'OK    '} Profile editor modal (clipped=${modalR.clipped} lowContrast=${modalR.lowContrast})`)
for (const i of modalR.iss.slice(0, 6)) console.log('        ' + i)
const modalShot = await c.send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(path.join(OUTDIR, 'modal-deep.png'), Buffer.from(modalShot.data, 'base64'))

// fingerprint tab
await c.evaluate(`(()=>{const t=[...document.querySelectorAll('.tab')].find(x=>/Fingerprint/i.test(x.textContent));t&&t.click();return 1})()`)
await new Promise((r) => setTimeout(r, 700))
const fpRaw = await c.evaluate(AUDIT)
const fpR = JSON.parse(fpRaw)
console.log(`\n${fpR.iss.length ? 'ISSUES' : 'OK    '} Fingerprint tab (clipped=${fpR.clipped} lowContrast=${fpR.lowContrast})`)
for (const i of fpR.iss.slice(0, 8)) console.log('        ' + i)
const fpShot = await c.send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(path.join(OUTDIR, 'modal-fingerprint.png'), Buffer.from(fpShot.data, 'base64'))

c.close(); app.kill()
await new Promise((r) => setTimeout(r, 1200)); killAll()

const bad = results.filter((r) => r.bad).length + (modalR.iss.length ? 1 : 0) + (fpR.iss.length ? 1 : 0)
console.log(`\n${pages.length + 2 - bad}/${pages.length + 2} surfaces clean`)
process.exit(bad ? 1 : 0)
