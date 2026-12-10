// Verify: no "unsupported flag" / "restore pages" infobars, and default page = browserscan.
import { spawn, execSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { connectPage } from './cdp-lib.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9231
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
await new Promise((r) => setTimeout(r, 1200))
const child = spawn(electron, [ROOT, `--remote-debugging-port=${PORT}`, '--no-sandbox'], {
  cwd: ROOT, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'ignore']
})
for (let i = 0; i < 130; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break } catch {}; await new Promise((r) => setTimeout(r, 350)) }
await new Promise((r) => setTimeout(r, 4000))
const app = await connectPage(PORT)
await app.send('Runtime.enable')
for (let i = 0; i < 60; i++) { if ((await app.evaluate(`document.querySelectorAll('.nav-item').length`)) === 7) break; await new Promise((r) => setTimeout(r, 400)) }

// default start url
const prof = JSON.parse(await app.evaluate(`(async()=>{const p=await window.gpt.profiles.create({name:'Infobar',engine:'joe',platform:'windows'});return JSON.stringify({id:p.id,urls:p.startUrls})})()`))
add('new profile defaults to browserscan.net', prof.urls?.[0]?.includes('browserscan'), prof.urls?.join(','))

const launch = JSON.parse(await app.evaluate(`(async()=>{try{return JSON.stringify(await window.gpt.profiles.launch('${prof.id}'))}catch(e){return JSON.stringify({error:e.message})}})()`))
add('profile launches', launch.ok === true, launch.error || `pid=${launch.pid}`)

if (launch.cdpPort) {
  await new Promise((r) => setTimeout(r, 4500))
  const b = await connectPage(launch.cdpPort, { any: true })
  await b.send('Runtime.enable')

  // 1. the page Chrome opened by default
  const firstUrl = b.target.url
  add('first tab is browserscan.net', /browserscan/i.test(firstUrl), firstUrl)

  // 2. no infobar elements in the chrome:// page furniture
  const infobar = await b.evaluate(`(() => {
    // Chrome desktop infobars live in the browser UI; a page can detect the
    // automation bubble only via the userAgent, so we assert the flags instead.
    return JSON.stringify({
      hasPlaywrightGlobal: typeof window.__playwright !== 'undefined',
      webdriver: navigator.webdriver,
      ua: navigator.userAgent.slice(0, 80)
    });
  })()`)
  const ib = JSON.parse(infobar)
  add('no playwright global leak', ib.hasPlaywrightGlobal === false)
  add('webdriver not exposed', ib.webdriver === false)

  // password/save bubbles are governed by command-line flags, not prefs:
  // assert on the live process while it is still running.
  try {
    const out = execSync(
      `powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='chrome.exe'\\" | Select-Object -ExpandProperty CommandLine"`,
      { encoding: 'utf8', timeout: 20000 }
    )
    const flagsOk =
      /--disable-save-password-bubble/.test(out) && /--test-type/.test(out) && /--disable-infobars/.test(out)
    add('launch flags suppress Chrome bars', flagsOk)
  } catch (e) {
    add('launch flags suppress Chrome bars', false, 'cmdline read failed')
  }

  await b.close()
  // stop first: Chrome rewrites Preferences on exit, so the clean-exit marker is
  // only meaningful after teardown.
  await app.evaluate(`(async()=>JSON.stringify(await window.gpt.profiles.stop('${prof.id}')))()`)
  await new Promise((r) => setTimeout(r, 2500))

  const prefsPath = path.join(
    process.env.APPDATA ?? '',
    'GPT Browser', 'GPTBrowser', 'profiles', prof.id, 'userdata', 'Default', 'Preferences'
  )
  if (fs.existsSync(prefsPath)) {
    const prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf8'))
    add('clean-exit marker set (no restore bubble)', prefs.profile?.exit_type === 'Normal', String(prefs.profile?.exit_type))
    add('default browser check off', prefs.browser?.check_default_browser === false)
    add('webrtc non-proxied udp off', prefs.webrtc?.ip_handling_policy === 'disable_non_proxied_udp', String(prefs.webrtc?.ip_handling_policy))
  } else {
    add('Preferences written', false, 'file missing: ' + prefsPath)
  }
}

app.close()
child.kill()
await new Promise((r) => setTimeout(r, 1200))
killAll()
const passed = checks.filter(Boolean).length
console.log(`\n${passed}/${checks.length} infobar checks passed`)
process.exit(passed === checks.length ? 0 : 1)
