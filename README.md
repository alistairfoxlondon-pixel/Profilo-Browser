# GPT Browser

A professional anti-detect browser for Windows. Each profile is a fully isolated browser
identity — its own fingerprint, proxy, cookies and storage — plus a centralized history that
sees every redirect and hidden URL across all of them.

Built on Electron + React + TypeScript. Fingerprint control is applied through the Chrome
DevTools Protocol and a document-start injection layer.

---

## Highlights

**Isolation that actually holds**
- Persistent per-profile `user-data-dir`: cookies, cache, localStorage and IndexedDB never mix.
- Fingerprint values are seeded, so a profile keeps the *same* identity every launch — a
  changing fingerprint is trivially detectable, a stable one is not.
- Coherence rules prevent impossible combinations (an Android UA with a Windows GPU, a Retina
  screen with `devicePixelRatio: 1`, touch points on a desktop, and so on).

**Fingerprint surface covered**
User agent · User-Agent Client Hints · `navigator.platform` · hardwareConcurrency ·
deviceMemory · languages + `Intl` locale · timezone (zone *and* `getTimezoneOffset`) · screen
resolution, availHeight, colour depth, orientation · devicePixelRatio · WebGL vendor/renderer
and extension list · canvas (stable per-profile noise on `toDataURL`, `toBlob`, `getImageData`,
`measureText`) · WebGL `readPixels` noise · audio (`AnalyserNode`, `AudioBuffer`) · font
enumeration · plugins/mimeTypes · WebRTC ICE candidate scrubbing · media devices ·
`navigator.webdriver` and automation leftovers · notification permission · `performance` timing.

**Native-looking patches**
Every override is installed through accessors whose `Function.prototype.toString` reports
`[native code]`, so `Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent').get`
still looks native. A probe that diffs native code for tampering sees nothing.

**Device profiles**
Windows · macOS · Linux · Android · iPadOS. Each drives UA, GPU, screen, touch, fonts, plugin
set and audio device list together, so the whole surface stays internally consistent.

**Proxies that behave like real proxy browsers**
- HTTP / HTTPS / SOCKS4 / SOCKS5, with username/password auth.
- Chromium cannot take proxy credentials on the command line, so GPT Browser runs a loopback
  relay per profile that forwards upstream with auth. This also blocks DNS leaks: hostnames are
  resolved by the proxy, never locally.
- On launch the exit IP is resolved and the profile's timezone, locale and `Accept-Language`
  are matched to it automatically.
- Bulk import accepts `host:port`, `host:port:user:pass`, `scheme://user:pass@host:port` and
  `scheme://host:port:user:pass`, and reports unparseable lines.
- Quality score combines latency, geo resolution and data-centre detection.

**Live proxy monitoring**
Every running profile with a proxy is re-probed on an interval. An IP change raises a
rotation notice with **previous IP → new IP**; repeated failure raises an offline notice. Both
appear as in-app toasts and in the notification drawer.

**Centralized history (the flagship feature)**
All profiles stream into one index:
- Full navigation history across every profile in a single, searchable list.
- **Hidden URLs**: redirect hops, `Location` headers and scheduled navigations that never
  appear in a normal browser's history. Each is marked `HIDDEN`.
- Copy any URL, open it in a new tab (launches the owning profile if needed), expand a row for
  full URL, referrer, frame type and redirect step, or export everything to CSV.

**Extensions**
A curated library (Dark Reader, uBlock Origin, Bitwarden, Tampermonkey, SwitchyOmega,
Wappalyzer, Session Buddy, Cookie Editor and more), plus install-by-URL from the Chrome Web
Store or Firefox Add-ons. CRX3 packages are unpacked natively and loaded per profile.

**Paste as Human**
Built into every profile — no extension needed. Paste is intercepted and replayed character by
character with a log-normal rhythm, real `keydown`/`keypress`/`keyup` events and native value
setters so frameworks like React still register the input.

**Browsers**
Joe Browser (bundled Chromium, version-pinnable, downloaded in-app), plus detected Chrome,
Chromium, Brave, Edge, Opera and Firefox.

Joe Browser opens its own local start page: the Joe mark, a search box, one-click access to the
fingerprint checkers below and a live read-out of the identity the browser is really presenting
(UA, platform, cores, memory, GPU, timezone, screen, exit IP). It is a file on disk, so it adds
no network surface.

Firefox exposes no DevTools protocol, so fingerprint overrides and Human paste apply to the
Chromium engines (Joe, Chrome, Chromium, Brave, Edge, Opera). The profile editor says so when
Firefox is selected rather than pretending otherwise.

---

## Architecture

```
src/
  shared/            domain types + IPC channel contract (single source of truth)
  main/
    index.ts         app lifecycle, window, every IPC handler
    services.ts      wires services, history batching, status events
    core/
      store.ts       crash-safe JSON store (atomic rename + fsync + .bak) and JSONL log
      profiles.ts    profile CRUD, groups, import/export, fingerprint repair
      proxies.ts     parsing, CRUD, concurrent checking
      extensions.ts  CRX3/AMO install, manifest read, per-profile resolution
      history.ts     cross-profile index + JSONL persistence + retention sweep
      monitor.ts     live exit-IP watcher -> notifications
      license.ts     offline signed license verification
      settings.ts    preferences
    engine/
      detect.ts      browser discovery, version parsing
      download.ts    Chrome-for-Testing kernel download/unpack
      cdp.ts         dependency-free CDP client over the runtime WebSocket
      launcher.ts    process spawn, per-target overrides, history capture
    fingerprint/
      dataset.ts     UA/GPU/screen/font/locale datasets
      generator.ts   seeded synthesis + coherence normalisation
      build.ts       compiles a fingerprint into the injected payload
      inject.core.js document-start override script
    net/
      relay.ts       authenticating loopback proxy + byte accounting
      socks.ts       SOCKS4/SOCKS5 handshakes
      checker.ts     exit-IP, geo, latency, score
  preload/index.ts   narrow, typed contextBridge surface
  renderer/          React UI (design tokens, pages, components)
```

### Design decisions

- **Atomic persistence.** Writes go to a temp file, `fsync`, then `rename`, with a rolling
  `.bak`. A power cut mid-write cannot corrupt profiles.
- **No native modules.** The CDP client uses the WebSocket built into the Electron runtime. An
  earlier `ws`-based version crashed inside the bundle on an optional native addon; removing
  the dependency eliminated that entire failure class.
- **One choke point for overrides.** `applyToTarget` applies every CDP override and each one is
  individually fault-tolerant, so a single unsupported domain never aborts a launch.
- **Failure isolation.** IPC handlers, event listeners and the history pipeline cannot throw
  into the app. A broken profile shows an error on its card and nothing else.

---

## Getting started

```bash
npm install
npm run dev          # development with HMR
npm run build        # production build
npm run dist         # Windows installer -> release/
```

Requirements: Node 20+, Windows 10/11. A GPU is not required — WebGL falls back to SwiftShader
and the renderer string is still spoofed.

### First run

1. **Browsers** → install a Joe Browser kernel (or use a detected Chrome/Edge).
2. **Proxies** → import your list and run *Check all*.
3. **Profiles** → *New profile*, pick device + proxy, save.
4. **Open** the profile. Everything it visits lands in **History**, hidden URLs included.

Keyboard: `Ctrl+1..5` switch sections, `Ctrl+,` opens settings.

---

## Verifying it yourself

```bash
node scripts/test-run.mjs          # 19 end-to-end checks (needs a Joe kernel)
node scripts/test-features.mjs     # device profiles, hidden redirects, extensions, paste
node scripts/fp-verify.mjs <port>  # probe a live profile's fingerprint
node scripts/audit-layout.mjs      # overlap / clipping / overflow at 1440 and 980 px
node scripts/audit-contrast.mjs    # WCAG AA contrast on every screen
node scripts/verify-assets.mjs     # every brand and OS mark actually renders
```

Set `GPT_BROWSER_DATA=<folder>` to run any of them against a throwaway data set instead of your
real profiles.

The fingerprint probe reads the values back from inside a running browser and asserts that
overrides applied, that getters still report `[native code]`, and that canvas output is stable
across repeated reads (unstable canvas output is itself a detection signal).

Then confirm against real testers inside a profile: `browserleaks.com/canvas`,
`browserleaks.com/webgl`, `pixelscan.net`, `whoer.net`, `iphey.com`.

---

## Licensing and protection

Code is MIT (see `LICENSE`). MIT is deliberately permissive, so it does **not** stop someone
re-hosting your binary or shipping a fork. The protections that actually matter are layered
outside the license:

1. **Trademark.** "GPT Browser" and the logo are not granted by MIT. `TRADEMARK.md` states
   forks must rebrand. This is the single most effective protection and costs nothing.
2. **Signed license keys.** `src/main/core/license.ts` verifies HMAC-signed, optionally
   machine-bound, expiring keys **offline**. Free tier is capped; paid tiers unlock limits.
   Your signing secret never ships — set `GPT_LICENSE_SECRET` at build time.
3. **Code signing certificate.** Sign the installer (EV certificate). Unsigned rebuilds trigger
   SmartScreen warnings and look untrustworthy to your customers — a practical moat.
4. **Server-side value.** Proxy pools, cloud sync and team features live on your server, where
   a copied client is useless without an account.
5. **Build watermark.** `BUILD_FINGERPRINT` is embedded per build so a leaked binary can be
   traced to its origin.

Generate a key (vendor side only):

```js
import { generateLicense } from './src/main/core/license'
generateLicense({ tier: 'pro', email: 'user@example.com', days: 365, seats: 1, machineBound: true })
```

If you prefer a copyleft license so forks must stay open, swap `LICENSE` for AGPL-3.0 — that
closes the "repackage as closed-source" path but deters some commercial integrators.

## Responsible use

GPT Browser is a privacy and multi-account management tool. Respect the terms of service of the
sites you use it with, and the law in your jurisdiction. The maintainers do not support using
it for fraud, unauthorised access, or evading lawful account restrictions.
