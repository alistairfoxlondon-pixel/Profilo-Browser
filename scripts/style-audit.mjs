// Verify the design system actually applies: tokens, fonts, contrast, radii, spacing rhythm.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9226
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')

function killAll() {
  for (const name of ['electron', 'chrome']) {
    try {
      const out = execSync(`tasklist /fi "imagename eq ${name}.exe" /fo csv /nh`, { encoding: 'utf8' })
      for (const line of out.split('\n')) {
        const m = line.match(/^"[^"]+","(\d+)"/)
        if (m) try { execSync(`taskkill /pid ${m[1]} /f /t`, { stdio: 'ignore' }) } catch {}
      }
    } catch {}
  }
}

killAll()
await new Promise((r) => setTimeout(r, 1000))
const child = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
  cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'ignore']
})
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}
  await new Promise((r) => setTimeout(r, 350))
}
await new Promise((r) => setTimeout(r, 4000))
const c = await connectPage(PORT)
await c.send('Runtime.enable')

await c.evaluate(`(async()=>{
  await window.gpt.profiles.create({name:'Shop US',engine:'joe',platform:'windows'});
  await window.gpt.profiles.create({name:'UK Ads',engine:'chrome',platform:'macos'});
  return 1})()`)
await new Promise((r) => setTimeout(r, 900))

const raw = await c.evaluate(`(() => {
  const root = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const card = document.querySelector('.card');
  const cardS = card ? getComputedStyle(card) : null;
  const btn = document.querySelector('.btn-primary');
  const btnS = btn ? getComputedStyle(btn) : null;
  const nav = document.querySelector('.nav-item');
  const navS = nav ? getComputedStyle(nav) : null;

  // measure spacing rhythm of page header children
  const header = document.querySelector('.page-header');
  const hS = header ? getComputedStyle(header) : null;

  // contrast helper: accepts #rgb, #rrggbb, rgb()/rgba()
  const parse = (c) => {
    c = String(c).trim();
    if (c.startsWith('#')) {
      let h = c.slice(1);
      if (h.length === 3) h = h.split('').map((x) => x + x).join('');
      return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
    }
    const m = c.match(/[\d.]+/g);
    return m ? m.slice(0,3).map(Number) : [0,0,0];
  };
  const lum = (c) => {
    const [r,g,b] = parse(c).map((v) => {
      v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4);
    });
    return 0.2126*r + 0.7152*g + 0.0722*b;
  };
  const ratio = (a,b) => { const l1=lum(a), l2=lum(b); const hi=Math.max(l1,l2), lo=Math.min(l1,l2); return ((hi+0.05)/(lo+0.05)).toFixed(2); };

  const bgRoot = root.getPropertyValue('--bg-root').trim();
  const textPrimary = root.getPropertyValue('--text-primary').trim();
  const textSecondary = root.getPropertyValue('--text-secondary').trim();
  const textTertiary = root.getPropertyValue('--text-tertiary').trim();

  return JSON.stringify({
    accentToken: root.getPropertyValue('--accent').trim(),
    bgRootToken: bgRoot,
    fontBody: body.fontFamily.split(',')[0],
    bodyBg: body.backgroundColor,
    cardRadius: cardS?.borderRadius,
    cardBorder: cardS?.borderTopColor,
    btnBg: btnS?.backgroundColor,
    btnRadius: btnS?.borderRadius,
    btnHeight: btnS?.height,
    navHeight: navS?.height,
    navRadius: navS?.borderRadius,
    headerPad: hS?.padding,
    contrast: {
      primaryOnRoot: ratio(textPrimary || '#ffffff', bgRoot || '#000000'),
      secondaryOnRoot: ratio(textSecondary || '#aaaaaa', bgRoot || '#000000'),
      tertiaryOnRoot: ratio(textTertiary || '#777777', bgRoot || '#000000')
    },
    cardCount: document.querySelectorAll('.card').length,
    profileCards: document.querySelectorAll('.profile-card').length
  });
})()`)

const v = JSON.parse(raw)
const checks = []
const add = (n, ok, d) => { checks.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`) }

add('accent token applied', v.accentToken === '#7c6cff', v.accentToken)
add('dark background token applied', v.bgRootToken === '#08090c', v.bgRootToken)
add('body background rendered dark', /rgb\(8, 9, 12\)/.test(v.bodyBg), v.bodyBg)
add('inter/system font stack active', /Inter|Segoe/.test(v.fontBody), v.fontBody)
add('cards use rounded radius', v.cardRadius && v.cardRadius !== '0px', String(v.cardRadius))
add('primary button themed', v.btnBg !== 'rgba(0, 0, 0, 0)' && v.btnBg !== 'transparent', v.btnBg)
add('button height on grid', v.btnHeight === '32px', v.btnHeight)
add('nav item height on grid', v.navHeight === '34px', v.navHeight)
add('header padding uses scale', /20px|16px/.test(String(v.headerPad)), String(v.headerPad))
add('primary text contrast >= 7', Number(v.contrast.primaryOnRoot) >= 7, `${v.contrast.primaryOnRoot}:1`)
add('secondary text contrast >= 4.5', Number(v.contrast.secondaryOnRoot) >= 4.5, `${v.contrast.secondaryOnRoot}:1`)
add('tertiary text contrast >= 3', Number(v.contrast.tertiaryOnRoot) >= 3, `${v.contrast.tertiaryOnRoot}:1`)
add('profile cards render', v.profileCards >= 2, String(v.profileCards))

c.close()
child.kill()
await new Promise((r) => setTimeout(r, 700))
killAll()
const passed = checks.filter(Boolean).length
console.log(`\n${passed}/${checks.length} style checks passed`)
process.exit(passed === checks.length ? 0 : 1)
