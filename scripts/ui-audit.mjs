// Visit every page, screenshot it, and audit geometry/overflow/interaction sizes.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9225
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
const OUTDIR = path.join(ROOT, 'ui-shots')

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
await new Promise((r) => setTimeout(r, 1200))
fs.mkdirSync(OUTDIR, { recursive: true })

const child = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: 'production' },
  stdio: ['ignore', 'ignore', 'ignore']
})

for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}
  await new Promise((r) => setTimeout(r, 350))
}
await new Promise((r) => setTimeout(r, 4000))
const c = await connectPage(PORT)
await c.send('Runtime.enable')
await c.send('Page.enable')

// seed some data so tables/cards aren't all empty
await c.evaluate(`(async()=>{
  await window.gpt.proxies.import('45.12.33.7:8080:u:p\\nsocks5://a:b@91.20.4.5:1080\\n102.44.1.9:3128');
  const p1 = await window.gpt.profiles.create({name:'Shop US',engine:'joe',platform:'windows'});
  const p2 = await window.gpt.profiles.create({name:'Adwords UK',engine:'chrome',platform:'macos'});
  const p3 = await window.gpt.profiles.create({name:'Pixel Mobile',engine:'joe',platform:'android'});
  return 'ok';
})()`)
await new Promise((r) => setTimeout(r, 1200))

const pages = ['Profiles', 'History', 'Proxies', 'Extensions', 'Browsers', 'Settings']
const findings = []

for (const label of pages) {
  await c.evaluate(`(()=>{const b=[...document.querySelectorAll('.nav-item')].find(x=>x.textContent.trim().startsWith('${label}'));b&&b.click();return 1})()`)
  await new Promise((r) => setTimeout(r, 750))

  const report = await c.evaluate(`(() => {
    const issues = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.right > innerWidth + 2) issues.push('overflow-right:' + (el.className.baseVal ?? el.className ?? el.tagName).toString().slice(0,40));
      if (r.left < -2) issues.push('overflow-left:' + (el.className.baseVal ?? el.className ?? el.tagName).toString().slice(0,40));
      if (issues.length > 6) break;
    }
    let clipped = 0;
    for (const el of document.querySelectorAll('span,div,p,td,th,button,label')) {
      if (!el.textContent || el.children.length) continue;
      const st = getComputedStyle(el);
      if (st.textOverflow === 'ellipsis' || st.whiteSpace === 'nowrap' || st.overflow === 'visible') continue;
      if (el.scrollWidth > el.clientWidth + 2) clipped++;
    }
    let smallBtns = 0;
    for (const b of document.querySelectorAll('button')) {
      const r = b.getBoundingClientRect();
      if (r.width && r.height && r.height < 20) smallBtns++;
    }
    return JSON.stringify({
      title: document.querySelector('.page-title')?.textContent?.trim(),
      issues, clipped, smallBtns,
      hOverflow: document.documentElement.scrollWidth > innerWidth,
      contentH: document.querySelector('.page-content')?.scrollHeight ?? 0,
      contentVisible: document.querySelector('.page-content')?.clientHeight ?? 0
    });
  })()`)
  const r = JSON.parse(report)
  const bad = r.issues.length > 0 || r.clipped > 0 || r.hOverflow
  findings.push({ label, ...r, bad })
  console.log(`${bad ? 'ISSUE' : 'OK   '}  ${label.padEnd(11)} title="${r.title}" clipped=${r.clipped} smallBtns=${r.smallBtns} hOverflow=${r.hOverflow}`)
  if (r.issues.length) console.log('      ', r.issues.slice(0, 4).join(' | '))

  const shot = await c.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUTDIR, `${label.toLowerCase()}.png`), Buffer.from(shot.data, 'base64'))
}

c.close()
child.kill()
await new Promise((r) => setTimeout(r, 800))
killAll()

const bad = findings.filter((f) => f.bad)
console.log(`\n${findings.length - bad.length}/${findings.length} pages clean`)
process.exit(bad.length ? 1 : 0)
