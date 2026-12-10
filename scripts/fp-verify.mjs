// Verify fingerprint overrides inside a *launched profile* browser.
import { connectPage } from './cdp-lib.mjs'

const port = Number(process.argv[2] ?? 9300)
const client = await connectPage(port, { any: true })
await client.send('Runtime.enable')
await client.send('Page.enable')

// invisible-frame navigation confirms the init script runs on real origins
await client.evaluate(
  `(() => { const f=document.createElement('iframe'); f.style.display='none'; f.src='https://example.com'; document.documentElement.appendChild(f); return 'ok' })()`,
  false
)
await new Promise((r) => setTimeout(r, 2500))

const probe = String.raw`
(() => {
  const gl = document.createElement('canvas').getContext('webgl');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  const c1 = document.createElement('canvas');
  c1.width = 220; c1.height = 40;
  const cx = c1.getContext('2d');
  cx.textBaseline = 'top'; cx.font = '14px Arial'; cx.fillStyle = '#f60';
  cx.fillRect(0,0,120,20); cx.fillStyle = '#069'; cx.fillText('GPT Browser 123', 2, 2);
  const sig1 = c1.toDataURL().slice(-40);
  const sig2 = c1.toDataURL().slice(-40);

  const navProps = ['userAgent','platform','hardwareConcurrency','deviceMemory','maxTouchPoints','webdriver','vendor'];
  const natives = {};
  for (const p of navProps) {
    const d = Object.getOwnPropertyDescriptor(Navigator.prototype, p);
    if (d && d.get) natives[p] = /native code/.test(Function.prototype.toString.call(d.get));
  }

  return JSON.stringify({
    webdriver: navigator.webdriver === undefined ? 'undefined' : navigator.webdriver,
    ua: navigator.userAgent,
    platform: navigator.platform,
    languages: navigator.languages,
    cores: navigator.hardwareConcurrency,
    memory: navigator.deviceMemory,
    maxTouch: navigator.maxTouchPoints,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    tzOffset: new Date().getTimezoneOffset(),
    screen: [screen.width, screen.height, screen.availHeight],
    dpr: window.devicePixelRatio,
    glVendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
    glRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
    canvasStable: sig1 === sig2,
    plugins: navigator.plugins.length,
    uaBrands: navigator.userAgentData ? navigator.userAgentData.brands.map(b=>b.brand+':'+b.version) : null,
    fontsGhost: document.fonts.check('12px "NoSuchFont12345"'),
    fontsArial: document.fonts.check('12px Arial'),
    nativesIntact: natives,
    isInjected: typeof window.__gpt_fp__ !== 'undefined',
    iframeInjected: (() => { try { const f = document.querySelector('iframe'); return f && f.contentWindow && typeof f.contentWindow.__gpt_fp__ !== 'undefined' } catch(e) { return 'blocked' } })()
  });
})()
`
const raw = await client.evaluate(probe)
console.log(JSON.stringify(JSON.parse(raw), null, 2))
if (client.logs.length) console.error('LOGS:\n' + client.logs.join('\n'))
client.close()
process.exit(0)
