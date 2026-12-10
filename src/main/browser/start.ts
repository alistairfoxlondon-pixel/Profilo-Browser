import fsp from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { paths } from '../core/paths'

/**
 * Joe Browser start page.
 *
 * A local, dependency-free page that shows the identity the browser is actually
 * presenting (UA, platform, cores, memory, GPU, timezone, screen, exit IP) and
 * links to independent verification tools. It lives on disk and is loaded as a
 * file:// URL, so it adds no network surface of its own.
 */

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Joe Browser</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    min-height: 100vh;
    background:
      radial-gradient(1100px 600px at 15% -10%, rgba(124,108,255,.22), transparent 60%),
      radial-gradient(900px 500px at 100% 0%, rgba(30,200,224,.12), transparent 55%),
      #08090c;
    color: #eef1f7;
    font-family: 'Segoe UI Variable Display', 'Segoe UI', system-ui, -apple-system, sans-serif;
    display: flex; flex-direction: column; align-items: center;
    padding: 72px 24px 40px;
  }
  .wrap { width: 100%; max-width: 780px; display: flex; flex-direction: column; gap: 26px; }
  .brand { display: flex; align-items: center; gap: 14px; }
  .brand svg { flex-shrink: 0; filter: drop-shadow(0 10px 28px rgba(108,92,231,.45)); }
  .brand h1 { font-size: 26px; font-weight: 650; letter-spacing: -0.03em; }
  .brand p { font-size: 13px; color: #9aa1b4; margin-top: 2px; }
  form.search {
    display: flex; align-items: center; gap: 10px;
    background: #10131a; border: 1px solid rgba(255,255,255,.09);
    border-radius: 16px; padding: 6px 8px 6px 18px;
    box-shadow: 0 16px 48px rgba(0,0,0,.45);
    transition: border-color .18s ease, box-shadow .18s ease;
  }
  form.search:focus-within { border-color: rgba(124,108,255,.6); box-shadow: 0 0 0 4px rgba(124,108,255,.14), 0 16px 48px rgba(0,0,0,.45); }
  form.search svg { width: 18px; height: 18px; color: #8d94a7; flex-shrink: 0; }
  form.search input {
    flex: 1; min-width: 0; height: 44px; background: none; border: 0; outline: none;
    color: #eef1f7; font-size: 15px;
  }
  form.search input::placeholder { color: #6b7285; }
  form.search button {
    height: 40px; padding: 0 18px; border: 0; border-radius: 11px; cursor: pointer;
    background: linear-gradient(140deg,#7b6cff,#5b48e0); color: #fff; font-size: 13px; font-weight: 600;
    display: inline-flex; align-items: center; gap: 7px;
  }
  form.search button:hover { background: linear-gradient(140deg,#8d7fff,#6a58f5); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; }
  a.card {
    display: flex; align-items: center; gap: 10px; text-decoration: none;
    background: rgba(20,24,33,.86); border: 1px solid rgba(255,255,255,.06);
    border-radius: 13px; padding: 12px 14px; color: #b6bccb; font-size: 13px;
    transition: border-color .16s ease, transform .16s ease, color .16s ease;
  }
  a.card:hover { border-color: rgba(124,108,255,.45); color: #eef1f7; transform: translateY(-1px); }
  a.card svg { width: 16px; height: 16px; color: #8d94a7; flex-shrink: 0; }
  .identity {
    background: rgba(15,18,24,.9); border: 1px solid rgba(255,255,255,.06);
    border-radius: 16px; padding: 6px 18px;
  }
  .identity h2 {
    font-size: 11px; text-transform: uppercase; letter-spacing: .09em; color: #8d94a7;
    font-weight: 600; padding: 16px 0 10px; display: flex; align-items: center; gap: 7px;
  }
  .rows { display: flex; flex-direction: column; }
  .row { display: flex; align-items: center; gap: 12px; min-height: 34px; border-top: 1px solid rgba(255,255,255,.05); }
  .row:first-child { border-top: 0; }
  .row .k { width: 128px; flex-shrink: 0; font-size: 12px; color: #8d94a7; }
  .row .v { flex: 1; min-width: 0; font-size: 12.5px; font-family: 'Cascadia Code', Consolas, monospace; color: #cfd4e0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .foot { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #6b7285; padding-top: 4px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; border-radius: 999px; background: rgba(124,108,255,.12); color: #b3a7ff; border: 1px solid rgba(124,108,255,.3); font-size: 10.5px; }
  .pill svg { width: 11px; height: 11px; }
  .dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #2fd48a; margin-right: 6px; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="brand">
      <svg width="56" height="56" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="t" x1="8" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#8F7DFF"/><stop offset=".52" stop-color="#6C5CE7"/><stop offset="1" stop-color="#1EC8E0"/>
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="17" fill="url(#t)"/>
        <path d="M3 20C3 10.6 10.6 3 20 3h24c9.4 0 17 7.6 17 17v3H3v-3Z" fill="#fff" opacity=".14"/>
        <path d="M40.5 17.5v16.9c0 7.6-6.1 13.7-13.6 13.7-5.2 0-9.7-3-11.9-7.4" fill="none" stroke="#fff" stroke-width="6.2" stroke-linecap="round"/>
        <path d="M48.6 12.2l1.5 3.3 3.3 1.5-3.3 1.5-1.5 3.3-1.5-3.3-3.3-1.5 3.3-1.5z" fill="#fff" opacity=".95"/>
      </svg>
      <div>
        <h1>Joe Browser</h1>
        <p>Independent identity, isolated storage, monitored proxy.</p>
      </div>
    </div>

    <form class="search" id="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>
      <input id="q" placeholder="Search or enter an address" autocomplete="off" spellcheck="false" />
      <button type="submit">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        Go
      </button>
    </form>

    <div class="grid" id="links"></div>

    <section class="identity">
      <h2>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 4v6c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V6l8-4Z"/></svg>
        This session's identity
      </h2>
      <div class="rows" id="rows"></div>
    </section>

    <div class="foot">
      <span class="pill">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m13 2-9 12h7l-1 8 9-12h-7l1-8Z"/></svg>
        <span class="dot"></span><span id="ip">Resolving exit IP…</span>
      </span>
      <span>Joe Browser · local start page</span>
    </div>
  </div>

<script>
(function () {
  var rows = [
    ['User agent', navigator.userAgent],
    ['Platform', navigator.platform],
    ['Cores', String(navigator.hardwareConcurrency || '—')],
    ['Memory', (navigator.deviceMemory || '—') + (navigator.deviceMemory ? ' GB' : '')],
    ['Languages', (navigator.languages || []).join(', ')],
    ['Timezone', Intl.DateTimeFormat().resolvedOptions().timeZone],
    ['Screen', screen.width + '×' + screen.height + ' @' + (window.devicePixelRatio || 1) + 'x'],
    ['Touch points', String(navigator.maxTouchPoints || 0)],
    ['WebGL', gpu()]
  ]
  function gpu() {
    try {
      var c = document.createElement('canvas')
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl')
      if (!gl) return 'unavailable'
      var ext = gl.getExtension('WEBGL_debug_renderer_info')
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'hidden'
    } catch (e) { return 'unavailable' }
  }
  var host = document.getElementById('rows')
  rows.forEach(function (r) {
    var d = document.createElement('div')
    d.className = 'row'
    var k = document.createElement('span'); k.className = 'k'; k.textContent = r[0]
    var v = document.createElement('span'); v.className = 'v'; v.textContent = r[1]; v.title = r[1]
    d.appendChild(k); d.appendChild(v); host.appendChild(d)
  })

  var ICONS = {
    shield: '<path d="M12 2l8 4v6c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V6l8-4Z"/><path d="m9 12 2 2 4-4"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6-6"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/>'
  }
  var tools = [
    ['BrowserScan', 'https://www.browserscan.net/', 'shield'],
    ['IPHey', 'https://iphey.com/', 'radar'],
    ['BrowserLeaks', 'https://browserleaks.com/', 'eye'],
    ['Whoer', 'https://whoer.net/', 'globe'],
    ['Pixelscan', 'https://pixelscan.net/', 'shield'],
    ['CreepJS', 'https://abrahamjuliot.github.io/creepjs/', 'eye']
  ]
  var grid = document.getElementById('links')
  tools.forEach(function (t) {
    var a = document.createElement('a')
    a.className = 'card'; a.href = t[1]
    a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + ICONS[t[2]] + '</svg><span>' + t[0] + '</span>'
    grid.appendChild(a)
  })

  document.getElementById('search').addEventListener('submit', function (e) {
    e.preventDefault()
    var q = document.getElementById('q').value.trim()
    if (!q) return
    var isUrl = /^[a-z]+:\\/\\//i.test(q) || /^[\\w-]+(\\.[\\w-]+)+(\\/.*)?$/.test(q)
    location.href = isUrl ? (q.indexOf('://') > 0 ? q : 'https://' + q) : 'https://duckduckgo.com/?q=' + encodeURIComponent(q)
  })

  fetch('https://api.ipify.org?format=json', { cache: 'no-store' })
    .then(function (r) { return r.json() })
    .then(function (j) { document.getElementById('ip').textContent = 'Exit IP ' + j.ip })
    .catch(function () { document.getElementById('ip').textContent = 'Exit IP unavailable (offline)' })
})()
</script>
</body>
</html>`

let cachedUrl: string | null = null

/** Write the start page into the data dir once per run and return a file:// URL. */
export async function joeStartPageUrl(): Promise<string> {
  if (cachedUrl) return cachedUrl
  const file = path.join(paths.cacheDir, 'joe-start.html')
  await fsp.mkdir(paths.cacheDir, { recursive: true }).catch(() => undefined)
  await fsp.writeFile(file, PAGE, 'utf8')
  cachedUrl = pathToFileURL(file).toString()
  return cachedUrl
}
