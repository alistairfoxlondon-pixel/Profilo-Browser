// End-to-end harness: launches the built app, waits for CDP, drives flows, reports.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const APP_PORT = 9223
const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')

function killAll() {
  for (const name of ['electron', 'chrome']) {
    try {
      const out = execSync(`tasklist /fi "imagename eq ${name}.exe" /fo csv /nh`, { encoding: 'utf8' })
      for (const line of out.split('\n')) {
        const m = line.match(/^"[^"]+","(\d+)"/)
        if (m) {
          try {
            execSync(`taskkill /pid ${m[1]} /f /t`, { stdio: 'ignore' })
          } catch {}
        }
      }
    } catch {}
  }
}

async function waitPort(port, timeoutMs = 45000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (r.ok) return true
    } catch {}
    await new Promise((r) => setTimeout(r, 300))
  }
  return false
}

const results = []
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

killAll()
await new Promise((r) => setTimeout(r, 1500))

const outLog = path.join(ROOT, 'test.out.log')
const errLog = path.join(ROOT, 'test.err.log')
for (const f of [outLog, errLog]) try { fs.unlinkSync(f) } catch {}

const child = spawn(electron, [ROOT, `--remote-debugging-port=${APP_PORT}`, '--no-sandbox'], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: 'production' },
  stdio: ['ignore', fs.openSync(outLog, 'a'), fs.openSync(errLog, 'a')],
  detached: false
})

const up = await waitPort(APP_PORT)
check('app starts and exposes CDP', up)
if (!up) {
  console.log(fs.readFileSync(errLog, 'utf8').slice(-2000))
  process.exit(1)
}

await new Promise((r) => setTimeout(r, 3500))
const client = await connectPage(APP_PORT)
await client.send('Runtime.enable')

const step = async (name, expr, validate) => {
  try {
    const raw = await client.evaluate(expr)
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw
    const ok = validate ? validate(value) : true
    check(name, ok, typeof value === 'object' ? JSON.stringify(value).slice(0, 160) : String(value))
    return value
  } catch (err) {
    check(name, false, err.message.slice(0, 200))
    return null
  }
}

// 1. shell renders (poll: React mounts after the CDP port opens)
const shell = await (async () => {
  const deadline = Date.now() + 25000
  while (Date.now() < deadline) {
    try {
      const raw = await client.evaluate(
        `JSON.stringify({nav: document.querySelectorAll('.nav-item').length, title: document.querySelector('.page-title')?.textContent || null, root: document.getElementById('root')?.children.length || 0})`
      )
      const v = JSON.parse(raw)
      if (v.nav === 7) return v
    } catch {
      /* page may not be ready yet */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  return { nav: 0, title: null }
})()
check('renderer shell renders', shell.nav === 7 && shell.title === 'Profiles', JSON.stringify(shell))

// 2. engines detected
const engines = await step('engine detection', `(async()=>JSON.stringify(await window.gpt.engines.list()))()`, (v) => Array.isArray(v) && v.length === 7)
const joeInstalled = engines?.find((e) => e.id === 'joe')?.installed
check('joe kernel present', !!joeInstalled)

// 3. proxy parsing (bulk import formats + rejection + dedupe)
const octet = Math.floor(Math.random() * 200) + 20
await step(
  'proxy parsing (4 formats, rejects junk)',
  `(async()=>JSON.stringify(await window.gpt.proxies.import('${octet}.1.2.3:8080:user:pass\\nsocks5://a:b@${octet}.4.5.6:1080\\n${octet}.7.8.9:3128\\nnot-a-proxy\\n${octet}.1.2.3:8080:user:pass')))().catch(e=>JSON.stringify({err:e.message}))`,
  (v) => v.added === 3 && v.invalid === 1
)

// 4. profile creation with coherent fingerprint
const prof = await step(
  'profile create + fingerprint coherence',
  `(async()=>{const p=await window.gpt.profiles.create({name:'E2E',engine:'joe',platform:'windows'});
    const f=p.fingerprint;
    return JSON.stringify({id:p.id, uaStd:/Chrome\\/\\d+/.test(f.userAgent) && !/Joe\\//.test(f.userAgent),
      cores:f.hardwareConcurrency>=2, mem:f.deviceMemory>=4, screenOk:f.screenWidth<=3840,
      tz:!!f.timezone, langs:f.languages.length>0, gpu:!!f.gpuRenderer});})()`,
  (v) => v.uaStd && v.cores && v.mem && v.screenOk && v.tz && v.langs && v.gpu
)

// 5. launch the browser
if (prof) {
  const launch = await step(
    'profile launch',
    `(async()=>{try{return JSON.stringify(await window.gpt.profiles.launch('${prof.id}'))}catch(e){return JSON.stringify({error:e.message})}})()`,
    (v) => v.ok === true
  )

  // 6. fingerprint actually applied inside the browser
  if (launch?.cdpPort) {
    await new Promise((r) => setTimeout(r, 2000))
    try {
      const b = await connectPage(launch.cdpPort, { any: true })
      await b.send('Runtime.enable')
      await b.send('Page.enable')
      // Navigate to a real http origin so the init script is guaranteed to have run
      // on a fresh document, then wait for the injected marker to appear.
      await b.send('Page.navigate', { url: 'https://example.com' })
      let ready = false
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 300))
        try {
          const marker = await b.evaluate(`typeof window.__gpt_fp__ !== 'undefined' && document.readyState !== 'loading'`)
          if (marker === true) {
            ready = true
            break
          }
        } catch {
          /* context swapping during navigation */
        }
      }
      if (!ready) check('injection marker present', false, 'init script never observed')
      const probe = await b.evaluate(`(() => {
        const gl = document.createElement('canvas').getContext('webgl');
        const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
        const c = document.createElement('canvas'); c.width=200;c.height=40;
        const cx = c.getContext('2d'); cx.font='14px Arial'; cx.fillText('fp check',2,2);
        const a=c.toDataURL().slice(-32), bb=c.toDataURL().slice(-32);
        return JSON.stringify({
          injected: typeof window.__gpt_fp__ !== 'undefined',
          webdriver: navigator.webdriver,
          uaHasJoe: /Joe\\//.test(navigator.userAgent),
          cores: navigator.hardwareConcurrency,
          lang: navigator.languages.length,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'none',
          canvasStable: a===bb,
          fontGhost: document.fonts.check('12px "NoSuchFont123"'),
          natives: /native code/.test(Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Navigator.prototype,'userAgent').get))
        });
      })()`)
      const pv = JSON.parse(probe)
      check('init script injected in profile', pv.injected === true)
      check('navigator.webdriver hidden', pv.webdriver === false)
      check('no distinguishing UA token', pv.uaHasJoe === false)
      check('hardware/locale overridden', pv.cores >= 2 && pv.lang >= 1)
      check('webgl renderer spoofed', typeof pv.gpu === 'string' && pv.gpu !== 'none')
      check('canvas noise deterministic', pv.canvasStable === true)
      check('font list spoofed', pv.fontGhost === false)
      check('getters look native', pv.natives === true)
      await b.close()
    } catch (err) {
      check('in-browser fingerprint probe', false, err.message.slice(0, 160))
    }
  }

  // 7. history capture from the running browser
  await new Promise((r) => setTimeout(r, 1500))
  await step(
    'history captured across navigations',
    `(async()=>{const h=await window.gpt.history.query({limit:50});return JSON.stringify({total:h.total,hasHttp:h.items.some(i=>i.url.startsWith('http'))})})()`,
    (v) => v.total > 0 && v.hasHttp
  )

  // 8. stop
  await step('profile stop', `(async()=>JSON.stringify(await window.gpt.profiles.stop('${prof.id}')))()`, (v) => v === true)
}

// 9. license rejects forged keys
await step(
  'forged license rejected',
  `(async()=>JSON.stringify(await window.gpt.app.verifyLicense('ZmFrZQ==.ZmFrZXNpZw')))()`,
  (v) => v.valid === false
)

// 10. no renderer errors
const errs = client.logs.filter((l) => l.includes('EXCEPTION'))
check('no renderer exceptions', errs.length === 0, errs.slice(0, 2).join(' | '))

client.close()
child.kill()
await new Promise((r) => setTimeout(r, 1200))
killAll()

const passed = results.filter((r) => r.pass).length
console.log(`\n${passed}/${results.length} checks passed`)
process.exit(passed === results.length ? 0 : 1)
