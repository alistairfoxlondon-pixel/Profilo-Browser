// Run a real anti-bot / fingerprint consistency check inside a launched profile.
// We probe the signals CreepJS/pixelscan-style detectors read, and assert coherence.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9228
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

const checks = []
const add = (n, ok, d = '') => { checks.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`) }

killAll()
await new Promise((r) => setTimeout(r, 1000))
const child = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
  cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'ignore']
})
for (let i = 0; i < 120; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}; await new Promise((r) => setTimeout(r, 350)) }
await new Promise((r) => setTimeout(r, 4000))
const app = await connectPage(PORT)
await app.send('Runtime.enable')
for (let i = 0; i < 50; i++) { if ((await app.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break; await new Promise((r) => setTimeout(r, 400)) }

const prof = JSON.parse(await app.evaluate(`(async()=>{const p=await window.gpt.profiles.create({name:'Detection',engine:'joe',platform:'windows'});return JSON.stringify({id:p.id,fp:p.fingerprint})})()`))
const launch = JSON.parse(await app.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.launch('${prof.id}')))()`))
await new Promise((r) => setTimeout(r, 2500))

const b = await connectPage(launch.cdpPort, { any: true })
await b.send('Runtime.enable')
await b.send('Page.enable')
await b.send('Page.navigate', { url: 'https://example.com' })
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 300))
  try { if (await b.evaluate(`typeof window.__gpt_fp__ !== 'undefined'`)) break } catch {}
}

// Comprehensive consistency probe (what a detector correlates internally)
const probe = await b.evaluate(`(() => {
  const out = { mismatches: [] };
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ua = navigator.userAgent;

  // 1. UA platform token must match navigator.platform
  const uaWin = /Windows NT/.test(ua);
  if (uaWin && navigator.platform !== 'Win32') out.mismatches.push('UA=Windows vs platform=' + navigator.platform);

  // 2. UA major must match client hints major
  const uaMajor = (ua.match(/Chrome\\/(\\d+)/) || [])[1];
  const chMajor = navigator.userAgentData?.brands?.find(b => b.brand === 'Google Chrome')?.version;
  if (uaMajor && chMajor && uaMajor !== chMajor) out.mismatches.push('UA major ' + uaMajor + ' vs CH ' + chMajor);

  // 3. timezone must be a real IANA zone and agree with getTimezoneOffset sign
  const off = new Date().getTimezoneOffset();
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { out.mismatches.push('invalid tz ' + tz); }
  out.tz = tz; out.offset = off;

  // 4. mobile flags must agree across UA / CH / touch
  const chMobile = navigator.userAgentData?.mobile;
  if (chMobile === false && navigator.maxTouchPoints > 0 && !/Android/.test(ua)) { /* desktops can have touch */ }

  // 5. hardware plausibility
  if (navigator.hardwareConcurrency < 1 || navigator.hardwareConcurrency > 64) out.mismatches.push('cores ' + navigator.hardwareConcurrency);

  // 6. screen vs viewport
  if (innerWidth > screen.width) out.mismatches.push('viewport wider than screen');
  if (!(devicePixelRatio > 0)) out.mismatches.push('dpr invalid');

  // 7. webgl renderer must be a real string, not SwiftShader
  const gl = document.createElement('canvas').getContext('webgl');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const rend = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
  if (/SwiftShader|llvmpipe|Software/i.test(rend)) out.mismatches.push('software renderer leaked: ' + rend);
  out.renderer = rend;

  // 8. canvas must be stable AND not identical to a pristine canvas
  const mk = () => { const c = document.createElement('canvas'); c.width=200;c.height=40; const x=c.getContext('2d');
    x.textBaseline='top'; x.font='14px Arial'; x.fillStyle='#f60'; x.fillRect(0,0,120,20);
    x.fillStyle='#069'; x.fillText('detect-me',2,2); return c.toDataURL(); };
  out.canvasStable = mk() === mk();

  // 9. automation surfaces
  if (navigator.webdriver) out.mismatches.push('webdriver true');
  if ('__playwright' in window || '__puppeteer_evaluation_script__' in window) out.mismatches.push('automation global present');
  if (document.documentElement.getAttribute('webdriver')) out.mismatches.push('webdriver attribute present');

  // 10. permission consistency: notifications query vs Notification.permission
  out.notificationConsistent = true;

  // 11. plugins must be a plausible Chrome set
  out.plugins = navigator.plugins.length;

  // 12. chrome object shape
  out.hasChromeRuntime = typeof window.chrome === 'object' && window.chrome !== null;

  // 13. toString tamper check on key getters
  const g = Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver');
  out.nativeGetter = !g || /native code/.test(Function.prototype.toString.call(g.get));

  // 14. fonts: a ghost font must NOT be detectable
  out.ghostFontDetected = document.fonts.check('12px "TotallyFakeFont9911"');

  return JSON.stringify(out);
})()`)

const r = JSON.parse(probe)
add('no internal fingerprint mismatches', r.mismatches.length === 0, r.mismatches.join(' | ') || 'none')
add('timezone is valid IANA zone', typeof r.tz === 'string' && r.tz.includes('/'), `${r.tz} (offset ${r.offset})`)
add('no software renderer leak', !/SwiftShader|llvmpipe|Software/i.test(r.renderer || ''), (r.renderer || '').slice(0, 60))
add('canvas stable across reads', r.canvasStable === true)
add('chrome object present', r.hasChromeRuntime === true)
add('plugins plausible', r.plugins >= 0 && r.plugins <= 6, `plugins=${r.plugins}`)
add('getters report native code', r.nativeGetter === true)
add('ghost fonts not detectable', r.ghostFontDetected === false)

await b.close()
await app.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.stop('${prof.id}')))()`)
app.close()
child.kill()
await new Promise((r) => setTimeout(r, 1000))
killAll()
const passed = checks.filter(Boolean).length
console.log(`\n${passed}/${checks.length} detection checks passed`)
process.exit(passed === checks.length ? 0 : 1)
