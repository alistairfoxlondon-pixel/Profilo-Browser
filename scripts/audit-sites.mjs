/**
 * Multi-site fingerprint audit.
 *
 * Launches one GPT Browser profile, walks a list of public fingerprint / leak
 * test sites in that profile, and records what each site reports. Results are
 * written to test-results/fingerprint-sites.json plus a readable summary.
 *
 * Usage: node scripts/audit-sites.mjs [--only=site,site] [--port=9500]
 */
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const argPort = Number((process.argv.find((a) => a.startsWith('--port=')) ?? '').split('=')[1] || 9500)
const onlyArg = (process.argv.find((a) => a.startsWith('--only=')) ?? '').split('=')[1]
const only = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim())) : null
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
const OUTDIR = path.join(ROOT, 'test-results')
fs.mkdirSync(OUTDIR, { recursive: true })

/** The full list supplied by the user, de-duplicated. */
const SITES = [
  ['pixelscan', 'https://pixelscan.net/'],
  ['iphey', 'https://iphey.com/'],
  ['browserscan', 'https://www.browserscan.net/'],
  ['browserleaks', 'https://browserleaks.com/'],
  ['creepjs', 'https://abrahamjuliot.github.io/creepjs/'],
  ['whoer.net', 'https://whoer.net/'],
  ['amiunique', 'https://amiunique.org/fingerprint'],
  ['coveryourtracks', 'https://coveryourtracks.eff.org/'],
  ['envtrace', 'https://envtrace.net/'],
  ['ipleak', 'https://ipleak.net/'],
  ['ipinfo', 'https://ipinfo.io/'],
  ['whatismyipaddress', 'https://whatismyipaddress.com/'],
  ['deviceinfo', 'https://deviceinfo.me/'],
  ['f.vision', 'http://f.vision/'],
  ['fingerprint.com', 'https://fingerprint.com/products/bot-detection/'],
  ['sannysoft', 'https://bot.sannysoft.com/'],
  ['antoinevastel', 'https://antoinevastel.com/bots/'],
  ['incolumitas-bot', 'https://bot.incolumitas.com/'],
  ['incolumitas-tcpip', 'https://tcpip.incolumitas.com/classify?tlsinfo=true'],
  ['alterlab', 'https://alterlab.io/tools/bot-detection-test'],
  ['ipfighter', 'https://ipfighter.com/'],
  ['privacy.net', 'https://privacy.net/analyzer/'],
  ['leaksradar', 'https://leaksradar.com/'],
  ['dnsleaktest', 'https://www.dnsleaktest.com/'],
  ['ip-api', 'http://ip-api.com/'],
  ['scamalytics', 'https://scamalytics.com/ip'],
  ['spur', 'https://spur.us/'],
  ['browseraudit', 'https://www.browseraudit.com/'],
  ['tls.peet.ws', 'https://tls.peet.ws/api/all'],
  ['webbrowsertools', 'https://webbrowsertools.com/'],
  ['httpbin', 'https://httpbin.org/headers'],
  ['incogniton-webrtc', 'https://incogniton.com/tools/webrtc-leak-test'],
  ['openreplay-webrtc', 'https://openreplay.com/tools/webrtc-leak-test/']
]

// ---------------------------------------------------------------- launch app
function killAll() {
  for (const name of ['electron', 'chrome', 'brave', 'msedge', 'opera']) {
    try {
      const o = execSync(`tasklist /fi "imagename eq ${name}.exe" /fo csv /nh`, { encoding: 'utf8' })
      for (const line of o.split('\n')) {
        const m = line.match(/^"[^"]+","(\d+)"/)
        if (m) try { execSync(`taskkill /pid ${m[1]} /f /t`, { stdio: 'ignore' }) } catch { /* gone */ }
      }
    } catch { /* not running */ }
  }
}

killAll()
await new Promise((r) => setTimeout(r, 1500))

const app = spawn(electron, [ROOT, `--remote-debugging-port=${argPort}`, '--no-sandbox'], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: 'production' },
  stdio: ['ignore', 'ignore', 'ignore']
})
let up = false
for (let i = 0; i < 140; i++) {
  try { if ((await fetch(`http://127.0.0.1:${argPort}/json/version`)).ok) { up = true; break } } catch { /* retry */ }
  await new Promise((r) => setTimeout(r, 350))
}
if (!up) { console.error('app never opened its debug port'); process.exit(2) }
await new Promise((r) => setTimeout(r, 4500))

const ui = await connectPage(argPort)
await ui.send('Runtime.enable')
for (let i = 0; i < 60; i++) {
  if ((await ui.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break
  await new Promise((r) => setTimeout(r, 400))
}

// ------------------------------------------------------------- the profile
const profile = JSON.parse(
  await ui.evaluate(`(async()=>{
    const p = await window.gpt.profiles.create({
      name: 'Audit ${Date.now()}', engine: 'joe', platform: 'windows'
    });
    return JSON.stringify({ id: p.id, fp: p.fingerprint });
  })()`)
)
console.log(`profile ${profile.id}  ua=${profile.fp.userAgent}`)
console.log(`  screen=${profile.fp.screenWidth}x${profile.fp.screenHeight} dpr=${profile.fp.devicePixelRatio} tz=${profile.fp.timezone}`)
console.log(`  gpu=${String(profile.fp.gpuRenderer).slice(0, 60)}`)

const launch = JSON.parse(
  await ui.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.launch('${profile.id}', { urls: ['about:blank'] })))()`)
)
if (!launch.cdpPort) {
  console.error('launch failed:', launch.error)
  process.exit(3)
}
let bport = launch.cdpPort
console.log(`browser cdp on ${bport}\n`)

// --------------------------------------------------------------- each site
/** Pull a compact set of observable values out of whatever page is loaded. */
const EXTRACT = String.raw`(() => {
  const gl = document.createElement('canvas').getContext('webgl');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const nav = navigator;
  const txt = (document.body && document.body.innerText || '').replace(/\s+/g, ' ').trim();
  return JSON.stringify({
    url: location.href,
    title: document.title,
    ua: nav.userAgent,
    platform: nav.platform,
    cores: nav.hardwareConcurrency,
    memory: nav.deviceMemory ?? null,
    touch: nav.maxTouchPoints,
    webdriver: nav.webdriver ?? null,
    lang: nav.language,
    langs: nav.languages,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    tzOffset: new Date().getTimezoneOffset(),
    screen: [screen.width, screen.height],
    avail: [screen.availWidth, screen.availHeight],
    dpr: devicePixelRatio,
    colorDepth: screen.colorDepth,
    glVendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
    glRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    plugins: nav.plugins.length,
    brands: nav.userAgentData ? nav.userAgentData.brands.map(b => b.brand + ' ' + b.version) : null,
    mobile: nav.userAgentData ? nav.userAgentData.mobile : null,
    text: txt.slice(0, 4000),
    textLen: txt.length
  });
})()`

/** Never let a single CDP call hang the whole run. */
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout: ${label}`)), ms))
  ])
}

/** Ask the app for a live CDP port for this profile, relaunching if the browser died. */
async function ensureBrowser() {
  const info = JSON.parse(
    await ui.evaluate(`(async()=>{
      const all = await window.gpt.profiles.list();
      const me = all.find(p => p.id === '${profile.id}');
      return JSON.stringify({ status: me ? me.status : null });
    })()`)
  )
  if (info.status === 'running') {
    try {
      const r = await fetch(`http://127.0.0.1:${bport}/json/version`)
      if (r.ok) return
    } catch { /* fall through to relaunch */ }
  }
  const again = JSON.parse(
    await ui.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.launch('${profile.id}', { urls: ['about:blank'] })))()`)
  )
  if (!again.cdpPort) throw new Error('relaunch failed: ' + again.error)
  bport = again.cdpPort
  await new Promise((r) => setTimeout(r, 4000))
}

let page = await withTimeout(connectPage(bport, { any: true }), 20000, 'connect')
await withTimeout(page.send('Runtime.enable'), 10000, 'Runtime.enable')
await withTimeout(page.send('Page.enable'), 10000, 'Page.enable')

const results = []
for (const [name, url] of SITES) {
  if (only && !only.has(name)) continue
  process.stdout.write(`${name.padEnd(20)} `)
  const row = { name, url, ok: false, error: null }
  try {
    // Page.navigate returns immediately; it never waits on the page's own JS
    await withTimeout(page.send('Page.navigate', { url }), 15000, 'navigate')
    await new Promise((r) => setTimeout(r, 9000))
    const raw = await withTimeout(page.evaluate(EXTRACT), 25000, 'extract')
    Object.assign(row, JSON.parse(raw))
    row.ok = true
    const flags = []
    if (row.webdriver === true) flags.push('WEBDRIVER-TRUE')
    if (!row.tz) flags.push('no-tz')
    if (!row.glRenderer) flags.push('no-webgl')
    console.log(`ok   ${String(row.title).slice(0, 32).padEnd(32)} [${flags.join(',') || 'clean'}]`)
  } catch (err) {
    row.error = String(err && err.message ? err.message : err).slice(0, 200)
    console.log(`FAIL ${row.error}`)
  } finally {
    results.push(row)
    fs.writeFileSync(path.join(OUTDIR, 'fingerprint-sites.partial.json'), JSON.stringify(results, null, 2))
  }

  // Recover if the browser stopped answering, so one crash cannot end the run.
  try {
    const probe = await withTimeout(fetch(`http://127.0.0.1:${bport}/json/version`), 4000, 'health')
    if (!probe.ok) throw new Error('dead')
  } catch {
    try {
      await Promise.resolve(page?.close()).catch(() => {})
      await ensureBrowser()
      page = await withTimeout(connectPage(bport, { any: true }), 20000, 'reconnect')
      await withTimeout(page.send('Runtime.enable'), 10000, 'Runtime.enable')
      await withTimeout(page.send('Page.enable'), 10000, 'Page.enable')
      console.log('   (browser recovered)')
    } catch (e) {
      console.log(`   (recovery failed: ${e.message})`)
    }
  }
}
// ------------------------------------------------------------- consistency
/** Cross-site checks: the same browser must answer identically everywhere. */
const seen = results.filter((r) => r.ok)
const baseline = seen[0]
const consistency = []
if (baseline) {
  const keys = ['ua', 'platform', 'cores', 'touch', 'lang', 'tz', 'tzOffset', 'dpr', 'colorDepth']
  for (const k of keys) {
    const vals = new Set(seen.map((r) => JSON.stringify(r[k])))
    if (vals.size > 1) {
      consistency.push({
        field: k,
        values: seen.map((r) => `${r.name}=${JSON.stringify(r[k])}`)
      })
    }
  }
  const glVendors = new Set(seen.map((r) => r.glVendor).filter(Boolean))
  const glRenderers = new Set(seen.map((r) => r.glRenderer).filter(Boolean))
  if (glRenderers.size > 1) consistency.push({ field: 'glRenderer', values: seen.map((r) => `${r.name}=${String(r.glRenderer).slice(0, 46)}`) })
}

const report = {
  generatedAt: new Date().toISOString(),
  profile: { id: profile.id, fingerprint: profile.fp },
  baseline,
  siteCount: results.length,
  reachable: seen.length,
  consistency,
  results
}
fs.writeFileSync(path.join(OUTDIR, 'fingerprint-sites.json'), JSON.stringify(report, null, 2))

console.log('\n=== consistency across sites ===')
if (!consistency.length) console.log('all reachable sites agree on every checked field')
else for (const c of consistency) console.log(`MISMATCH ${c.field}: ${c.values.slice(0, 6).join(' | ')}`)

console.log(`\n${seen.length}/${results.length} sites reachable; report -> test-results/fingerprint-sites.json`)

try { await ui.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.stop('${profile.id}')))()`) } catch { /* ignore */ }
try { ui.close() } catch { /* ignore */ }
app.kill()
await new Promise((r) => setTimeout(r, 1200))
killAll()
process.exit(0)

