// Focused contrast audit that composites alpha backgrounds correctly and honours
// large-text thresholds. Reports only genuine WCAG AA failures on visible text.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9290
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')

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
const app = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], { cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'ignore'] })
for (let i = 0; i < 130; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}; await new Promise((r) => setTimeout(r, 350)) }
await new Promise((r) => setTimeout(r, 4000))
const c = await connectPage(PORT)
await c.send('Runtime.enable')
for (let i = 0; i < 60; i++) { if ((await c.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break; await new Promise((r) => setTimeout(r, 400)) }

const SCRIPT = `(() => {
  const vw = innerWidth, vh = innerHeight;
  const bad = [];

  const parse = (str) => {
    const m = String(str).match(/[\\d.]+/g);
    if (!m) return null;
    return { r: +m[0], g: +m[1], b: +m[2], a: m.length > 3 ? +m[3] : 1 };
  };
  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1
  });
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  // Compose every ancestor background down onto the real page backdrop.
  const effectiveBg = (el) => {
    let stack = [];
    let n = el;
    while (n && n.nodeType === 1) {
      const bg = parse(getComputedStyle(n).backgroundColor);
      if (bg && bg.a > 0) { stack.push(bg); if (bg.a >= 0.999) break; }
      n = n.parentElement;
    }
    let acc = { r: 8, g: 9, b: 12, a: 1 }; // --bg-root
    for (let i = stack.length - 1; i >= 0; i--) acc = over(stack[i], acc);
    return acc;
  };
  const topmost = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const hit = document.elementFromPoint(Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), Math.min(vh - 1, Math.max(0, r.top + r.height / 2)));
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  };

  for (const el of document.querySelectorAll('*')) {
    if (el.children.length) continue;
    const txt = (el.textContent || '').trim();
    if (!txt) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.15) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) continue;
    if (!topmost(el)) continue;

    const fg = parse(cs.color);
    if (!fg) continue;
    const bg = effectiveBg(el);
    const solid = fg.a < 1 ? over(fg, bg) : fg;
    const l1 = lum(solid), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const px = parseFloat(cs.fontSize) || 13;
    const bold = (parseInt(cs.fontWeight, 10) || 400) >= 700;
    const large = px >= 24 || (bold && px >= 18.66);
    const min = large ? 3 : 4.5;
    if (ratio < min - 0.02) {
      bad.push({
        ratio: +ratio.toFixed(2), need: min, px: Math.round(px),
        text: txt.slice(0, 34),
        fg: cs.color, bg: 'rgb(' + [bg.r, bg.g, bg.b].map(Math.round).join(',') + ')',
        cls: String(el.className || '').slice(0, 40)
      });
    }
  }
  return JSON.stringify(bad);
})()`

let total = 0
for (const label of ['Profiles', 'History', 'Proxies', 'Extensions', 'Browsers', 'Settings']) {
  await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('${label}'));b&&b.click();return 1})()`)
  await new Promise((r) => setTimeout(r, 750))
  const list = JSON.parse(await c.evaluate(SCRIPT))
  total += list.length
  console.log(`\n${list.length ? 'FAIL' : 'PASS'} ${label} — ${list.length} genuine AA failures`)
  for (const b of list.slice(0, 8)) console.log(`   ${b.ratio}:1 (need ${b.need}) ${b.px}px "${b.text}" ${b.fg} on ${b.bg} [${b.cls}]`)
}

// modal
await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('Profiles'));b&&b.click();return 1})()`)
await new Promise((r) => setTimeout(r, 500))
await c.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/New profile/i.test(x.textContent));b&&b.click();return 1})()`)
await new Promise((r) => setTimeout(r, 900))
const ml = JSON.parse(await c.evaluate(SCRIPT))
total += ml.length
console.log(`\n${ml.length ? 'FAIL' : 'PASS'} Profile modal — ${ml.length} failures`)
for (const b of ml.slice(0, 8)) console.log(`   ${b.ratio}:1 (need ${b.need}) ${b.px}px "${b.text}" ${b.fg} on ${b.bg} [${b.cls}]`)

c.close(); app.kill()
await new Promise((r) => setTimeout(r, 1000)); killAll()
console.log(`\nTOTAL genuine contrast failures: ${total}`)
process.exit(total ? 1 : 0)
