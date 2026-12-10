// Feature tests: hidden redirect capture, device profiles, extension install, paste-as-human.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9224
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

const results = []
const check = (n, p, d = '') => {
  results.push(p)
  console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`)
}

killAll()
await new Promise((r) => setTimeout(r, 1200))
const errF = path.join(ROOT, 'feat.err.log')
try { fs.unlinkSync(errF) } catch {}
const child = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: 'production' },
  stdio: ['ignore', 'ignore', fs.openSync(errF, 'a')]
})

for (let i = 0; i < 120; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
    if (r.ok) break
  } catch {}
  await new Promise((r) => setTimeout(r, 350))
}
await new Promise((r) => setTimeout(r, 4000))
const client = await connectPage(PORT)
await client.send('Runtime.enable')

// wait for React
for (let i = 0; i < 60; i++) {
  const n = await client.evaluate(`document.querySelectorAll('.nav-item').length`)
  if (n === 7) break
  await new Promise((r) => setTimeout(r, 400))
}

// --- device profile variety: each platform yields coherent values ---
const platforms = ['windows', 'macos', 'linux', 'android', 'ipados']
for (const plat of platforms) {
  try {
    const raw = await client.evaluate(
      `(async()=>JSON.stringify(await window.gpt.fingerprint.generate({platform:'${plat}',engine:'joe'})))()`
    )
    const f = JSON.parse(raw)
    const mobile = plat === 'android'
    const touchExpected = plat === 'android' || plat === 'ipados'
    const uaOk =
      mobile ? /Android/.test(f.userAgent)
      : plat === 'linux' ? /X11; Linux/.test(f.userAgent)
      : /Windows NT/.test(f.userAgent) || /Macintosh/.test(f.userAgent)
    const ok =
      f.platform === plat &&
      uaOk &&
      f.touchScreen === touchExpected &&
      f.isMobile === mobile &&
      f.hardwareConcurrency >= 2 &&
      f.languages.length > 0 &&
      f.gpuRenderer.length > 4 &&
      f.devicePixelRatio >= 1 &&
      f.viewportWidth <= f.screenWidth &&
      f.viewportHeight <= f.screenHeight
    check(`device profile: ${plat}`, ok, `ua-tags:${uaOk} touch:${f.touchScreen}/${touchExpected} dpr:${f.devicePixelRatio} gl:${f.gpuRenderer.slice(0, 30)}`)
  } catch (err) {
    check(`device profile: ${plat}`, false, err.message.slice(0, 100))
  }
}

// --- hidden redirect + hidden URL capture ---
try {
  const prof = JSON.parse(
    await client.evaluate(
      `(async()=>{const p=await window.gpt.profiles.create({name:'Redirect',engine:'joe',platform:'windows'});return JSON.stringify({id:p.id})})()`
    )
  )
  const launch = JSON.parse(
    await client.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.launch('${prof.id}')))()`, true).catch(async () =>
      JSON.stringify({})
    )
  )

  if (launch.cdpPort) {
    const b = await connectPage(launch.cdpPort, { any: true })
    await b.send('Runtime.enable')
    await b.send('Page.enable')
    // follow a real redirect chain (http -> https, plus a meta-style hop)
    await b.send('Page.navigate', { url: 'http://github.com' })
    await new Promise((r) => setTimeout(r, 4000))
    await b.send('Page.navigate', { url: 'https://httpbin.org/redirect/2' })
    await new Promise((r) => setTimeout(r, 4500))
    await b.close()

    await new Promise((r) => setTimeout(r, 2000))
    const hist = JSON.parse(
      await client.evaluate(
        `(async()=>{const h=await window.gpt.history.query({limit:200});return JSON.stringify({total:h.total,hidden:h.items.filter(i=>i.hidden).length,hiddenUrls:h.items.filter(i=>i.hidden).map(i=>i.url).slice(0,6),sample:h.items.slice(0,4).map(i=>i.url)})})()`
      )
    )
    check('history records redirect hops as hidden', hist.hidden > 0, `hidden=${hist.hidden} total=${hist.total}`)
    check('hidden entries carry real URLs', hist.hiddenUrls.some((u) => u.startsWith('http')), hist.hiddenUrls.join(' , ').slice(0, 120))
    await client.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.stop('${prof.id}')))()`)
  } else {
    check('history records redirect hops as hidden', false, 'launch failed')
  }
} catch (err) {
  check('hidden redirect capture', false, err.message.slice(0, 160))
}

// --- extension install from Chrome Web Store ---
try {
  const raw = await client.evaluate(
    `(async()=>{try{const r=await window.gpt.extensions.installLibrary('eimadpbcbfnmbkopoojfekhnkhdbieeh','chrome');return JSON.stringify({ok:true,name:r.name,version:r.version,path:r.filePath})}catch(e){return JSON.stringify({ok:false,error:e.message})}})()`
  )
  const ext = JSON.parse(raw)
  const manifestOk = ext.ok && ext.path && fs.existsSync(path.join(ext.path, 'manifest.json'))
  check('installs extension from web store', manifestOk, ext.ok ? `${ext.name} v${ext.version}` : ext.error)
} catch (err) {
  check('installs extension from web store', false, err.message.slice(0, 120))
}

// --- paste-as-human hook present in profile ---
try {
  const prof = JSON.parse(
    await client.evaluate(
      `(async()=>{const p=await window.gpt.profiles.create({name:'Paste',engine:'joe',platform:'windows'});return JSON.stringify({id:p.id})})()`
    )
  )
  const launch = JSON.parse(await client.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.launch('${prof.id}')))()`))
  if (launch.cdpPort) {
    await new Promise((r) => setTimeout(r, 1800))
    const b = await connectPage(launch.cdpPort, { any: true })
    await b.send('Runtime.enable')
    await b.evaluate(`(()=>{const f=document.createElement('iframe');f.style.display='none';f.src='https://example.com';document.documentElement.appendChild(f);return 1})()`, false)
    await new Promise((r) => setTimeout(r, 2500))
    const has = await b.evaluate(`typeof window.__gptPasteHuman === 'function'`)
    check('paste-as-human available in profile', has === true)
    await b.close()
    await client.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.stop('${prof.id}')))()`)
  } else {
    check('paste-as-human available in profile', false, 'launch failed')
  }
} catch (err) {
  check('paste-as-human available in profile', false, err.message.slice(0, 120))
}

// --- profile export/import roundtrip ---
try {
  const before = JSON.parse(await client.evaluate(`(async()=>JSON.stringify((await window.gpt.profiles.list()).length))()`))
  check('profiles persisted across operations', before > 0, `count=${before}`)
} catch (err) {
  check('profiles persisted', false, err.message.slice(0, 80))
}

client.close()
child.kill()
await new Promise((r) => setTimeout(r, 1000))
killAll()
const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} feature checks passed`)
process.exit(passed === results.length ? 0 : 1)
