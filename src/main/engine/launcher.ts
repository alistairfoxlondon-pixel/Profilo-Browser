import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import type { FingerprintConfig, HistoryEntry, Profile, ProxyConfig } from '@shared/types'
import { paths } from '../core/paths'
import { buildScript } from '../fingerprint/build'
import { CdpClient, findFreePort, waitForCdp } from './cdp'
import { resolveEngineBinary, supportsCDP } from './detect'
import { ProxyRelay } from '../net/relay'
import { shortId } from '@shared/ids'
import { logMain } from '../core/logger'
import { markCleanExit, seedPreferences } from './prefs'
import { joeStartPageUrl } from '../browser/start'
import { DEFAULT_START_URL } from '../core/profiles'

export interface RunningInstance {
  profileId: string
  profile: Profile
  proc: ChildProcess
  cdp: CdpClient | null
  cdpPort: number
  relay: ProxyRelay | null
  startedAt: number
  exitIp?: string
  timezone: string
  cleanup: () => void
}

export type HistorySink = (entries: HistoryEntry[]) => void

export interface LaunchDeps {
  onHistory: HistorySink
  onExited: (profileId: string, code: number | null) => void
}

const STEALTH_FLAGS = [
  '--disable-blink-features=AutomationControlled',
  '--disable-features=Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion,InterestFeedContentSuggestions,PrivacySandboxSettings4,IsolateOrigins,site-per-process',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-ipc-flooding-protection',
  '--disable-hang-monitor',
  '--disable-prompt-on-repost',
  '--disable-dev-shm-usage',
  '--force-color-profile=srgb',
  '--enable-features=NetworkService',
  '--no-service-autorun',
  '--disable-search-engine-choice-screen',
  '--disable-component-update'
]

const BASE_FLAGS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-sync',
  '--password-store=basic',
  // --- removes the two bars Chrome shows on an automated profile ---
  // --test-type suppresses "You are using an unsupported command-line flag".
  '--test-type',
  '--disable-infobars',
  '--noerrdialogs',
  '--disable-session-crashed-bubble',
  '--hide-crash-restore-bubble',
  '--disable-component-extensions-with-background-pages',
  // --- quiet, predictable UI ---
  '--disable-save-password-bubble',
  '--disable-features=PasswordLeakDetection,AutofillServerCommunication,TranslateUI,MediaRouter,AcceptCHFrame',
  // Keep per-profile memory predictable so several profiles can run side by side.
  '--renderer-process-limit=2',
  '--disable-extensions-http-throttling',
  '--disk-cache-size=134217728'
]

export class BrowserLauncher {
  private instances = new Map<string, RunningInstance>()
  private readonly deps: LaunchDeps
  private stopping = new Set<string>()
  /** Launches are queued: starting several Chromium processes at once starves
   *  memory and CPU, which makes CDP handshakes time out. One at a time, with a
   *  short settle gap, is dramatically more reliable. */
  private launchQueue: Promise<void> = Promise.resolve()
  private static readonly LAUNCH_GAP_MS = 700

  constructor(deps: LaunchDeps) {
    this.deps = deps
  }

  private async enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.launchQueue.then(job, job)
    // keep the chain alive even if a job rejects
    this.launchQueue = run.then(
      () => new Promise<void>((r) => setTimeout(r, BrowserLauncher.LAUNCH_GAP_MS)),
      () => new Promise<void>((r) => setTimeout(r, BrowserLauncher.LAUNCH_GAP_MS))
    )
    return run
  }

  get(profileId: string): RunningInstance | undefined {
    return this.instances.get(profileId)
  }

  list(): RunningInstance[] {
    return [...this.instances.values()]
  }

  isRunning(profileId: string): boolean {
    return this.instances.has(profileId)
  }

  async launch(
    profile: Profile,
    proxy: ProxyConfig | null,
    opts: { urls?: string[]; headless?: boolean; timezone?: string } = {}
  ): Promise<RunningInstance> {
    return this.enqueue(() => this.launchNow(profile, proxy, opts))
  }

  private async launchNow(
    profile: Profile,
    proxy: ProxyConfig | null,
    opts: { urls?: string[]; headless?: boolean; timezone?: string }
  ): Promise<RunningInstance> {
    if (this.instances.has(profile.id)) throw new Error('Profile is already running')

    const exe = resolveEngineBinary(profile.engine, profile.kernelVersion)
    if (!exe) throw new Error(`${profile.engine} is not installed. Install it from the Browsers page.`)

    // Pre-flight memory guard: a Chromium instance needs a few hundred MB. Failing
    // with a clear message beats a silent "spawn UNKNOWN".
    const freeGb = os.freemem() / 1024 ** 3
    if (freeGb < 0.18) {
      throw new Error(
        `Not enough free memory to start a browser (${freeGb.toFixed(2)} GB available). ` +
          'Close some running profiles or other applications and try again.'
      )
    }

    const userDataDir = paths.profileUserData(profile.id)
    await fsp.mkdir(userDataDir, { recursive: true })
    // seed prefs so no "restore pages" / "unsupported flag" bars appear
    const fpForPrefs: FingerprintConfig = {
      ...profile.fingerprint,
      timezone: opts.timezone || profile.fingerprint.timezone || 'Europe/London'
    }
    try {
      await seedPreferences(userDataDir, fpForPrefs, { restoreSession: profile.settings.restoreSession })
    } catch {
      /* prefs are an optimisation, never fatal */
    }

    // 1. start the authenticated relay if a proxy is configured
    let relay: ProxyRelay | null = null
    if (proxy) {
      relay = new ProxyRelay(proxy)
      await relay.start()
    }

    // 2. timezone follows the proxy geography
    const fp: FingerprintConfig = {
      ...profile.fingerprint,
      timezone: opts.timezone || profile.fingerprint.timezone || 'UTC'
    }

    const cdpPort = await findFreePort()
    const args = await this.buildArgs(profile, fp, userDataDir, cdpPort, relay, opts)

    let proc: ChildProcess
    try {
      proc = spawn(exe, args, {
        detached: false,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: false
      })
    } catch (err) {
      if (relay) await relay.stop().catch(() => undefined)
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOMEM' || code === 'EAGAIN') {
        throw new Error(
          'Not enough free memory to start another browser. Close some running profiles and try again.'
        )
      }
      throw err
    }
    // A spawn failure that surfaces asynchronously (Windows reports "spawn UNKNOWN")
    // is almost always the same memory ceiling.
    proc.once('error', (err) => {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOMEM' || code === 'EAGAIN' || /UNKNOWN/.test(err.message)) {
        void relay?.stop().catch(() => undefined)
      }
    })

    const instance: RunningInstance = {
      profileId: profile.id,
      profile,
      proc,
      cdp: null,
      cdpPort,
      relay,
      startedAt: Date.now(),
      exitIp: proxy?.exitIp,
      timezone: fp.timezone,
      cleanup: () => undefined
    }
    this.instances.set(profile.id, instance)

    let stderrTail = ''
    proc.stderr?.on('data', (d: Buffer) => {
      stderrTail = (stderrTail + d.toString()).slice(-3000)
    })

    const onExit = (code: number | null): void => {
      const wasStopping = this.stopping.delete(profile.id)
      this.clearInstance(profile.id)
      if (!wasStopping) this.deps.onExited(profile.id, code)
    }
    proc.once('exit', onExit)
    proc.once('error', (err) => {
      logMain('launcher', `spawn error for ${profile.name}: ${err.message}`)
      this.clearInstance(profile.id)
      // ENOMEM / EAGAIN mean the OS refused to create the process, not that the
      // browser is broken. Say so plainly instead of surfacing "spawn UNKNOWN".
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOMEM' || code === 'EAGAIN' || /UNKNOWN/.test(err.message)) {
        this.deps.onExited(profile.id, -1)
        return
      }
      this.deps.onExited(profile.id, -1)
    })

    // 3. attach CDP and install fingerprint + history hooks
    if (supportsCDP(profile.engine)) {
      try {
        const wsUrl = await waitForCdp(cdpPort, 45000, () => proc.exitCode === null)
        const cdp = await CdpClient.connect(wsUrl)
        instance.cdp = cdp
        instance.cleanup = await this.prepareBrowser(cdp, profile, fp)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        // If the process is gone, surface why: unusable kernel, missing profile dir, or OOM.
        if (proc.exitCode !== null) {
          this.clearInstance(profile.id)
          const detail = stderrTail.trim().slice(-400)
          throw new Error(
            `Browser exited during startup (code ${proc.exitCode}).` +
              (detail ? ` ${detail}` : ' Check that the kernel runs and enough memory is free.')
          )
        }
        // CDP attach failure is non-fatal: the browser still runs, just without overrides
        logMain('launcher', `CDP attach failed for ${profile.name}: ${msg}`)
      }
    }

    return instance
  }

  private async buildArgs(
    profile: Profile,
    fp: FingerprintConfig,
    userDataDir: string,
    cdpPort: number,
    relay: ProxyRelay | null,
    opts: { urls?: string[]; headless?: boolean }
  ): Promise<string[]> {
    const args: string[] = [
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      `--remote-allow-origins=*`,
      `--window-size=${fp.viewportWidth},${fp.viewportHeight + 84}`,
      `--window-position=60,40`,
      `--lang=${fp.locale}`,
      `--accept-lang=${fp.languages.join(',')}`
    ]

    if (relay) {
      args.push(`--proxy-server=http://127.0.0.1:${relay.port}`)
      // loopback bypass disabled so DNS never escapes
      args.push('--proxy-bypass-list=<-loopback>')
      // Port-scan protection resolves every hostname at the proxy instead of
      // locally. It is per-profile so a user debugging a LAN target can turn it off.
      if (profile.settings.portScanProtection) {
        args.push('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1')
      }
    }

    if (fp.stealth) args.push(...STEALTH_FLAGS)
    args.push(...BASE_FLAGS)

    if (!fp.hardwareAcceleration) args.push('--disable-gpu', '--disable-software-rasterizer')
    // Guarantees a WebGL context even on machines without a usable GPU driver,
    // so the fingerprint always has a renderer to report.
    args.push('--enable-unsafe-swiftshader')
    if (opts.headless) args.push('--headless=new')
    if (fp.touchScreen) args.push('--touch-events=enabled')

    if (profile.settings.memoryLimitMb > 0) {
      args.push(`--js-flags=--max-old-space-size=${Math.min(profile.settings.memoryLimitMb, 8192)}`)
    }

    const extDirs = profile.settings.extensionIds
      .map((eid) => path.join(paths.extensionsDir, eid))
      .filter((p) => fs.existsSync(path.join(p, 'manifest.json')))
    if (extDirs.length) {
      args.push(`--load-extension=${extDirs.join(',')}`)
      args.push(`--disable-extensions-except=${extDirs.join(',')}`)
    }

    /*
     * Joe Browser opens its own start page when the profile has no custom
     * startup URLs. It is a local file, so it costs no network and shows the
     * identity the browser is really presenting.
     */
    let urls = opts.urls?.length ? opts.urls : profile.startUrls ?? []
    const untouched = !urls.length || (urls.length === 1 && urls[0] === DEFAULT_START_URL)
    if (profile.engine === 'joe' && untouched) {
      try {
        urls = [await joeStartPageUrl()]
      } catch {
        urls = [DEFAULT_START_URL]
      }
    } else if (!urls.length) {
      urls = [DEFAULT_START_URL]
    }
    for (const u of urls) args.push(u)
    return args
  }

  /** Install page-level overrides on every target and start history capture. */
  private async prepareBrowser(
    cdp: CdpClient,
    profile: Profile,
    fp: FingerprintConfig
  ): Promise<() => void> {
    const script = buildScript(fp, profile.engine, { pasteHumanized: profile.settings.pasteHumanized })
    const majorVersion = fp.uaBrandVersion.split('.')[0]
    // Joe Browser presents an ordinary Chrome client hint set.
    const brandLabel =
      profile.engine === 'edge' ? 'Microsoft Edge' : profile.engine === 'opera' ? 'Opera' : 'Google Chrome'

    const metadata = {
      brands: fp.userAgent.includes('Firefox')
        ? [{ brand: 'Firefox', version: majorVersion }, { brand: 'Not_A Brand', version: '24' }]
        : [
            { brand: 'Chromium', version: majorVersion },
            { brand: brandLabel, version: majorVersion },
            { brand: 'Not_A Brand', version: '24' }
          ],
      fullVersionList: [
        { brand: 'Chromium', version: fp.uaBrandVersion },
        { brand: brandLabel, version: fp.uaBrandVersion }
      ],
      platform: platformHint(fp.platform),
      platformVersion: platformVersionHint(fp.platform),
      architecture: fp.isMobile || fp.platform === 'ipados' ? '' : 'x86',
      model: fp.isMobile ? 'Pixel 8' : '',
      mobile: fp.isMobile,
      bitness: fp.isMobile || fp.platform === 'ipados' ? '' : '64',
      wow64: false
    }

    const dialogOffs: (() => void)[] = []

    const applyToTarget = async (sessionId: string): Promise<void> => {
      const safe = async (method: string, params: Record<string, any>, timeout = 8000): Promise<void> => {
        try {
          await cdp.send(method, params, sessionId, timeout)
        } catch {
          /* individual override must not abort the rest */
        }
      }

      // Auto-dismiss alert/confirm/prompt when the profile asks for it. This is
      // what keeps a page from parking the whole browser on a modal dialog.
      if (profile.settings.suppressDialogs) {
        const offDialogs = cdp.on((ev) => {
          if (ev.sessionId !== sessionId || ev.method !== 'Page.javascriptDialogOpening') return
          void cdp.send('Page.handleJavaScriptDialog', { accept: false }, sessionId, 4000).catch(() => undefined)
        })
        dialogOffs.push(offDialogs)
      }

      await safe('Page.enable', {})
      // NOTE: deliberately no Runtime.enable. Enabling the Runtime domain leaves a
      // detectable side effect that bot detectors read as "controlled by automation".
      // Page + Network are all the history pipeline needs.
      await safe('Network.enable', { maxTotalBufferSize: 100_000_000, maxResourceBufferSize: 10_000_000, maxPostDataSize: 65536 }, 14000)
      await safe('Page.addScriptToEvaluateOnNewDocument', { source: script })
      await safe('Emulation.setTimezoneOverride', { timezoneId: fp.timezone })
      await safe('Emulation.setLocaleOverride', { locale: fp.locale })
      await safe('Emulation.setUserAgentOverride', {
        userAgent: fp.userAgent,
        acceptLanguage: fp.languages.join(','),
        platform: fp.navPlatform,
        userAgentMetadata: metadata
      })
      await safe('Emulation.setDeviceMetricsOverride', {
        width: fp.viewportWidth,
        height: fp.viewportHeight,
        deviceScaleFactor: fp.devicePixelRatio,
        mobile: fp.isMobile,
        screenWidth: fp.screenWidth,
        screenHeight: fp.screenHeight,
        screenOrientation:
          fp.screenWidth > fp.screenHeight
            ? { type: 'landscapePrimary', angle: 90 }
            : { type: 'portraitPrimary', angle: 0 }
      })
      await safe('Emulation.setTouchEmulationEnabled', {
        enabled: fp.touchScreen,
        maxTouchPoints: fp.touchScreen ? 5 : 0
      })
      if (profile.settings.blockImages || profile.settings.blockMedia || profile.settings.blockWebfonts) {
        await safe('Network.setBlockedURLs', {
          urls: [
            ...(profile.settings.blockImages ? ['*.png*', '*.jpg*', '*.jpeg*', '*.gif*', '*.webp*', '*.svg*'] : []),
            ...(profile.settings.blockMedia ? ['*.mp4*', '*.webm*', '*.mp3*', '*.ogg*'] : []),
            ...(profile.settings.blockWebfonts ? ['*.woff', '*.woff2', '*.ttf', '*.otf'] : [])
          ]
        })
      }
    }

    const offTarget = cdp.on((ev) => {
      if (ev.method !== 'Target.attachedToTarget') return
      const info = ev.params?.targetInfo
      const sessionId = ev.params?.sessionId
      if (info?.type === 'page' && sessionId) void applyToTarget(sessionId)
    })

    try {
      await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
      await cdp.send('Target.setDiscoverTargets', { discover: true })
      const { targetInfos } = await cdp.send<{ targetInfos: { targetId: string; type: string }[] }>(
        'Target.getTargets',
        {}
      )
      for (const t of targetInfos) {
        if (t.type !== 'page') continue
        try {
          const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
            targetId: t.targetId,
            flatten: true
          })
          if (sessionId) await applyToTarget(sessionId)
        } catch {
          /* target may have closed */
        }
      }
    } catch {
      /* ignore */
    }

    const offHistory = this.hookHistory(cdp, profile)
    return () => {
      offTarget()
      offHistory()
      for (const off of dialogOffs.splice(0)) {
        try {
          off()
        } catch {
          /* ignore */
        }
      }
    }
  }

  /** Capture navigation, redirect hops and hidden URLs into one stream. */
  private hookHistory(cdp: CdpClient, profile: Profile): () => void {
    const buffered: HistoryEntry[] = []
    const seen = new Set<string>()
    let timer: NodeJS.Timeout | null = null
    const framesLastUrl = new Map<string, string>()

    const flush = (): void => {
      if (!buffered.length) return
      const batch = buffered.splice(0, buffered.length)
      this.deps.onHistory(batch)
    }
    const schedule = (): void => {
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        flush()
      }, 220)
    }
    const push = (entry: HistoryEntry): void => {
      const dedupeKey = `${entry.url}|${entry.hidden}|${Math.floor(entry.visitedAt / 1200)}`
      if (seen.has(dedupeKey)) return
      seen.add(dedupeKey)
      if (seen.size > 4000) seen.clear()
      buffered.push(entry)
      schedule()
    }

    const off = cdp.on((ev) => {
      try {
        const sid = ev.sessionId ?? 'root'
        if (ev.method === 'Network.requestWillBeSent') {
          const p = ev.params
          const url: string | undefined = p.request?.url
          if (!url || !/^https?:/i.test(url)) return
          const type: string = p.type ?? 'Other'
          const frameKey = `${sid}:${p.frameId ?? ''}`
          const isDocument = type === 'Document'
          // Only navigation-grade traffic belongs in history: documents, frames and
          // data calls that actually move the user. Static assets are excluded so the
          // hidden-URL list stays meaningful rather than noisy.
          const interesting = isDocument || type === 'XHR' || type === 'Fetch'
          if (!interesting) return
          if (isStaticAsset(url)) return

          const prevUrl = framesLastUrl.get(frameKey)

          // a redirect hop: the URL we were about to load becomes a hidden entry
          if (p.redirectResponse && prevUrl && prevUrl !== url) {
            push({
              id: shortId('h'),
              profileId: profile.id,
              profileName: profile.name,
              url: prevUrl,
              title: '',
              visitedAt: Date.now(),
              hidden: true,
              frameType: isDocument ? 'main_frame' : 'sub_frame',
              chainId: frameKey,
              referrer: p.request?.referrer || '',
              status: p.redirectResponse.status,
              resourceType: 'redirect',
              step: 1
            })
          }

          framesLastUrl.set(frameKey, url)

          push({
            id: shortId('h'),
            profileId: profile.id,
            profileName: profile.name,
            url,
            title: '',
            visitedAt: Date.now(),
            hidden: false,
            frameType: isDocument ? 'main_frame' : 'sub_frame',
            chainId: frameKey,
            referrer: p.request?.referrer || '',
            resourceType: type,
            step: 0
          })
        } else if (ev.method === 'Network.responseReceived') {
          const p = ev.params
          const headers = p.response?.headers ?? {}
          const location = headers.location ?? headers.Location
          const url: string = p.response?.url ?? ''
          if (location && /^https?:/i.test(location) && url) {
            push({
              id: shortId('h'),
              profileId: profile.id,
              profileName: profile.name,
              url: location,
              title: '',
              visitedAt: Date.now(),
              hidden: true,
              frameType: 'main_frame',
              chainId: `${sid}:${p.frameId ?? ''}`,
              referrer: url,
              status: p.response?.status,
              resourceType: 'redirect-header',
              step: 0
            })
          }
        } else if (ev.method === 'Page.frameScheduledNavigation') {
          const p = ev.params
          const url: string | undefined = p.url
          if (url && /^https?:/i.test(url)) {
            push({
              id: shortId('h'),
              profileId: profile.id,
              profileName: profile.name,
              url,
              title: '',
              visitedAt: Date.now(),
              hidden: true,
              frameType: 'main_frame',
              chainId: `${sid}:${p.frameId ?? ''}`,
              referrer: '',
              resourceType: `scheduled-${p.reason ?? 'redirect'}`,
              step: 0
            })
          }
        }
      } catch {
        /* handlers must never throw */
      }
    })

    return () => {
      off()
      if (timer) clearTimeout(timer)
      timer = null
      flush()
    }
  }

  async stop(profileId: string): Promise<void> {
    const inst = this.instances.get(profileId)
    if (!inst) return
    this.stopping.add(profileId)

    try {
      if (inst.cdp?.isOpen) {
        await inst.cdp.send('Browser.close', {}, undefined, 3000).catch(() => undefined)
      }
    } catch {
      /* ignore */
    }

    const waitExit = async (ms: number): Promise<boolean> => {
      const deadline = Date.now() + ms
      while (Date.now() < deadline) {
        if (inst.proc.exitCode !== null) return true
        await new Promise((r) => setTimeout(r, 120))
      }
      return inst.proc.exitCode !== null
    }

    if (!(await waitExit(2500))) {
      try {
        inst.proc.kill()
      } catch {
        /* ignore */
      }
      if (!(await waitExit(1500))) {
        try {
          spawn('taskkill', ['/pid', String(inst.proc.pid), '/f', '/t'], { windowsHide: true })
        } catch {
          /* ignore */
        }
        await waitExit(1500)
      }
    }

    // rewrite the clean-exit marker so the next launch never shows "Restore pages?"
    await markCleanExit(paths.profileUserData(profileId)).catch(() => undefined)
    this.clearInstance(profileId)
    this.stopping.delete(profileId)
  }

  private clearInstance(profileId: string): void {
    const inst = this.instances.get(profileId)
    if (!inst) return
    try {
      inst.cleanup()
    } catch {
      /* ignore */
    }
    void inst.cdp?.close().catch(() => undefined)
    void inst.relay?.stop().catch(() => undefined)
    this.instances.delete(profileId)
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.instances.keys()].map((id) => this.stop(id).catch(() => undefined)))
  }
}

/** Static file extensions that never represent a navigation the user cares about. */
const STATIC_EXT =
  /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif|woff2?|ttf|otf|eot|css|js|mjs|map|mp4|webm|ogg|mp3|wav|m4a|wasm|zip|gz|br)(\?|#|$)/i

function isStaticAsset(url: string): boolean {
  try {
    return STATIC_EXT.test(new URL(url).pathname) || STATIC_EXT.test(url)
  } catch {
    return false
  }
}

function platformHint(platform: string): string {
  switch (platform) {
    case 'windows':
      return 'Windows'
    case 'macos':
    case 'ipados':
      return 'macOS'
    case 'android':
      return 'Android'
    default:
      return 'Linux'
  }
}

function platformVersionHint(platform: string): string {
  switch (platform) {
    case 'windows':
      return '15.0.0'
    case 'macos':
      return '14.6.1'
    case 'ipados':
      return '17.5.1'
    case 'android':
      return '14.0.0'
    default:
      return '6.5.0'
  }
}
