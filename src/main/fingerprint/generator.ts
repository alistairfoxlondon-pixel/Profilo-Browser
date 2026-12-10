import os from 'node:os'
import type { EngineId, FingerprintConfig, PlatformId } from '@shared/types'
import { SeededRandom, shortId } from '@shared/ids'
import {
  FONT_POOLS,
  GPU_PRESETS,
  NAV_PLATFORM,
  SCREEN_PRESETS,
  buildUa,
  type GpuPreset,
  type ScreenPreset,
  type UaTemplate,
  uaTemplates
} from './dataset'

/** Real host baseline - used so "auto" values match the machine the user runs. */
export interface HostBaseline {
  platform: PlatformId
  cores: number
  memoryGb: number
  screenWidth: number
  screenHeight: number
  dpr: number
  gpuVendor: string
  gpuRenderer: string
  /** the machine's own IANA timezone, used when no proxy dictates one */
  timezone: string
}

/** IANA zones that real consumer machines actually report. */
export function detectHostTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    // "UTC" / "Etc/UTC" is a server default and a weak signal on a desktop, but it is
    // still truthful, so only substitute when the value is clearly unusable.
    if (tz && tz.includes('/')) return tz
    if (tz && tz !== 'UTC') return tz
    return 'Europe/London'
  } catch {
    return 'Europe/London'
  }
}

export function detectHostPlatform(): PlatformId {
  switch (process.platform) {
    case 'darwin':
      return 'macos'
    case 'linux':
      return 'linux'
    case 'win32':
      return 'windows'
    default:
      return 'windows'
  }
}

export function hostBaseline(): HostBaseline {
  const platform = detectHostPlatform()
  const cores = Math.max(2, Math.min(32, os.cpus().length))
  const memoryGb = Math.max(4, Math.round(os.totalmem() / 1024 ** 3))
  return {
    platform,
    cores,
    memoryGb,
    screenWidth: platform === 'macos' ? 1512 : 1920,
    screenHeight: platform === 'macos' ? 982 : 1080,
    dpr: platform === 'macos' ? 2 : 1,
    gpuVendor: 'Google Inc. (NVIDIA)',
    gpuRenderer:
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    timezone: detectHostTimezone()
  }
}

const TEMPLATES = uaTemplates()

function engineToBrowser(engine: EngineId): UaTemplate['browser'] {
  switch (engine) {
    case 'joe':
      return 'joe'
    case 'edge':
      return 'edge'
    case 'opera':
      return 'opera'
    case 'brave':
      return 'brave'
    case 'firefox':
      return 'firefox'
    default:
      return 'chrome'
  }
}

function pickTemplate(rng: SeededRandom, platform: PlatformId, engine: EngineId): UaTemplate {
  const browser = engineToBrowser(engine)
  let pool = TEMPLATES.filter((t) => t.platform === platform && t.browser === browser)
  if (!pool.length) pool = TEMPLATES.filter((t) => t.platform === platform && t.browser === 'chrome')
  if (!pool.length) pool = TEMPLATES.filter((t) => t.browser === 'chrome')
  if (!pool.length) pool = TEMPLATES
  // prefer recent kernels
  const recent = pool.slice(Math.max(0, pool.length - 8))
  return rng.pick(recent.length ? recent : pool)
}

function pickScreen(rng: SeededRandom, platform: PlatformId): ScreenPreset {
  const pool = SCREEN_PRESETS.filter((s) => s.platform === platform)
  if (!pool.length) return SCREEN_PRESETS[0]
  return rng.pick(pool)
}

function pickGpu(rng: SeededRandom, platform: PlatformId): GpuPreset {
  const pool = GPU_PRESETS.filter((g) => g.platform === platform)
  if (!pool.length) return GPU_PRESETS[0]
  return rng.pick(pool)
}

const LANG_BY_COUNTRY: Record<string, { languages: string[]; locale: string }> = {
  US: { languages: ['en-US', 'en'], locale: 'en-US' },
  GB: { languages: ['en-GB', 'en'], locale: 'en-GB' },
  CA: { languages: ['en-CA', 'en', 'fr-CA'], locale: 'en-CA' },
  AU: { languages: ['en-AU', 'en'], locale: 'en-AU' },
  DE: { languages: ['de-DE', 'de', 'en'], locale: 'de-DE' },
  FR: { languages: ['fr-FR', 'fr', 'en'], locale: 'fr-FR' },
  ES: { languages: ['es-ES', 'es', 'en'], locale: 'es-ES' },
  IT: { languages: ['it-IT', 'it', 'en'], locale: 'it-IT' },
  NL: { languages: ['nl-NL', 'nl', 'en'], locale: 'nl-NL' },
  PL: { languages: ['pl-PL', 'pl', 'en'], locale: 'pl-PL' },
  BR: { languages: ['pt-BR', 'pt', 'en'], locale: 'pt-BR' },
  PT: { languages: ['pt-PT', 'pt', 'en'], locale: 'pt-PT' },
  RU: { languages: ['ru-RU', 'ru', 'en'], locale: 'ru-RU' },
  TR: { languages: ['tr-TR', 'tr', 'en'], locale: 'tr-TR' },
  AE: { languages: ['ar-AE', 'ar', 'en'], locale: 'ar-AE' },
  SA: { languages: ['ar-SA', 'ar', 'en'], locale: 'ar-SA' },
  IN: { languages: ['en-IN', 'en', 'hi'], locale: 'en-IN' },
  JP: { languages: ['ja-JP', 'ja', 'en'], locale: 'ja-JP' },
  KR: { languages: ['ko-KR', 'ko', 'en'], locale: 'ko-KR' },
  CN: { languages: ['zh-CN', 'zh', 'en'], locale: 'zh-CN' },
  SG: { languages: ['en-SG', 'en', 'zh-CN'], locale: 'en-SG' },
  ID: { languages: ['id-ID', 'id', 'en'], locale: 'id-ID' },
  PH: { languages: ['en-PH', 'en', 'tl'], locale: 'en-PH' },
  VN: { languages: ['vi-VN', 'vi', 'en'], locale: 'vi-VN' },
  TH: { languages: ['th-TH', 'th', 'en'], locale: 'th-TH' },
  MX: { languages: ['es-MX', 'es', 'en'], locale: 'es-MX' },
  AR: { languages: ['es-AR', 'es', 'en'], locale: 'es-AR' },
  ZA: { languages: ['en-ZA', 'en', 'af'], locale: 'en-ZA' },
  NG: { languages: ['en-NG', 'en'], locale: 'en-NG' },
  EG: { languages: ['ar-EG', 'ar', 'en'], locale: 'ar-EG' },
  UA: { languages: ['uk-UA', 'uk', 'ru'], locale: 'uk-UA' },
  SE: { languages: ['sv-SE', 'sv', 'en'], locale: 'sv-SE' },
  NO: { languages: ['nb-NO', 'nb', 'en'], locale: 'nb-NO' },
  DK: { languages: ['da-DK', 'da', 'en'], locale: 'da-DK' },
  FI: { languages: ['fi-FI', 'fi', 'en'], locale: 'fi-FI' },
  CH: { languages: ['de-CH', 'de', 'fr', 'en'], locale: 'de-CH' },
  AT: { languages: ['de-AT', 'de', 'en'], locale: 'de-AT' },
  BE: { languages: ['nl-BE', 'nl', 'fr', 'en'], locale: 'nl-BE' },
  IE: { languages: ['en-IE', 'en'], locale: 'en-IE' },
  NZ: { languages: ['en-NZ', 'en'], locale: 'en-NZ' },
  IL: { languages: ['he-IL', 'he', 'en'], locale: 'he-IL' },
  MY: { languages: ['ms-MY', 'ms', 'en'], locale: 'ms-MY' },
  HK: { languages: ['zh-HK', 'zh', 'en'], locale: 'zh-HK' },
  TW: { languages: ['zh-TW', 'zh', 'en'], locale: 'zh-TW' }
}

export function localeForCountry(countryCode?: string): { languages: string[]; locale: string } {
  if (!countryCode) return { languages: ['en-US', 'en'], locale: 'en-US' }
  return LANG_BY_COUNTRY[countryCode.toUpperCase()] ?? { languages: ['en-US', 'en'], locale: 'en-US' }
}

/** Representative IANA zone per country, used when no proxy geo is available yet. */
const TZ_BY_COUNTRY: Record<string, string> = {
  US: 'America/New_York',
  CA: 'America/Toronto',
  MX: 'America/Mexico_City',
  BR: 'America/Sao_Paulo',
  AR: 'America/Argentina/Buenos_Aires',
  GB: 'Europe/London',
  IE: 'Europe/Dublin',
  DE: 'Europe/Berlin',
  FR: 'Europe/Paris',
  ES: 'Europe/Madrid',
  IT: 'Europe/Rome',
  NL: 'Europe/Amsterdam',
  BE: 'Europe/Brussels',
  CH: 'Europe/Zurich',
  AT: 'Europe/Vienna',
  PL: 'Europe/Warsaw',
  SE: 'Europe/Stockholm',
  NO: 'Europe/Oslo',
  DK: 'Europe/Copenhagen',
  FI: 'Europe/Helsinki',
  PT: 'Europe/Lisbon',
  UA: 'Europe/Kyiv',
  RU: 'Europe/Moscow',
  TR: 'Europe/Istanbul',
  IL: 'Asia/Jerusalem',
  AE: 'Asia/Dubai',
  SA: 'Asia/Riyadh',
  EG: 'Africa/Cairo',
  ZA: 'Africa/Johannesburg',
  NG: 'Africa/Lagos',
  IN: 'Asia/Kolkata',
  PK: 'Asia/Karachi',
  ID: 'Asia/Jakarta',
  TH: 'Asia/Bangkok',
  VN: 'Asia/Ho_Chi_Minh',
  PH: 'Asia/Manila',
  SG: 'Asia/Singapore',
  MY: 'Asia/Kuala_Lumpur',
  HK: 'Asia/Hong_Kong',
  TW: 'Asia/Taipei',
  CN: 'Asia/Shanghai',
  JP: 'Asia/Tokyo',
  KR: 'Asia/Seoul',
  AU: 'Australia/Sydney',
  NZ: 'Pacific/Auckland'
}

export function timezoneForCountry(countryCode?: string): string | undefined {
  if (!countryCode) return undefined
  return TZ_BY_COUNTRY[countryCode.toUpperCase()]
}

/** Coherent hardware concurrency values seen in the wild, by platform. */
const CORES_BY_PLATFORM: Record<PlatformId, number[]> = {
  windows: [2, 4, 6, 8, 12, 16],
  macos: [8, 10, 12],
  linux: [2, 4, 8, 12, 16],
  android: [8],
  ipados: [6, 8]
}

/*
 * navigator.deviceMemory is a bucketed hint and browsers cap it at 8 GB: a real
 * Chrome never reports 16 or 32. Advertising one of those is an instant
 * "impossible hardware" signal, so the pool stops at 8.
 */
const MEMORY_BY_PLATFORM: Record<PlatformId, number[]> = {
  windows: [2, 4, 8, 8],
  macos: [4, 8, 8],
  linux: [2, 4, 8],
  android: [2, 4, 8],
  ipados: [4, 8]
}

/** mac/ipad always dpr>=2; windows desktop dpr 1 or 1.25; android fractional. */
function coherentDpr(rng: SeededRandom, platform: PlatformId, base: number): number {
  if (platform === 'macos' || platform === 'ipados') return base >= 2 ? base : 2
  if (platform === 'android') return base >= 2 ? base : 2.75
  return rng.bool(0.75) ? 1 : 1.25
}

export interface GenerateOptions {
  seed?: string
  platform: PlatformId
  engine: EngineId
  country?: string
  baseline?: HostBaseline
  /** force host-matching hardware */
  matchHost?: boolean
}

export function generateFingerprint(opts: GenerateOptions): FingerprintConfig {
  const seed = opts.seed ?? shortId('fp', 16)
  const rng = new SeededRandom(`${seed}:${opts.platform}:${opts.engine}`)
  const platform = opts.platform
  const tpl = pickTemplate(rng, platform, opts.engine)
  const screen = pickScreen(rng, platform)
  const gpu = pickGpu(rng, platform)
  const host = opts.baseline ?? hostBaseline()
  const regional = localeForCountry(opts.country)

  const coresPool = CORES_BY_PLATFORM[platform] ?? [8]
  const memPool = MEMORY_BY_PLATFORM[platform] ?? [8]

  let cores: number
  let memory: number
  if (opts.matchHost && platform === host.platform) {
    const nearest = coresPool.reduce((a, b) => (Math.abs(b - host.cores) < Math.abs(a - host.cores) ? b : a), coresPool[0])
    cores = nearest
    memory = memPool.reduce((a, b) => (Math.abs(b - host.memoryGb) < Math.abs(a - host.memoryGb) ? b : a), memPool[0])
  } else {
    cores = rng.pick(coresPool)
    memory = rng.pick(memPool)
  }

  const dpr = coherentDpr(rng, platform, screen.dpr)
  const isMobile = platform === 'android'
  const touch = isMobile || platform === 'ipados'

  // viewport must never exceed screen
  const chromeH = isMobile ? rng.int(56, 88) : rng.int(74, 96)
  const viewportWidth = Math.round(screen.width * (platform === 'macos' || platform === 'ipados' ? 0.98 : 1))
  const viewportHeight = Math.max(480, screen.height - chromeH)

  const fontPool = FONT_POOLS[platform] ?? FONT_POOLS.windows
  const fontCount = rng.int(Math.floor(fontPool.length * 0.8), fontPool.length)
  const fonts = [...fontPool].slice(0, fontCount)

  const version = tpl.versions[0]

  return {
    seed,
    platform,
    uaMode: 'auto',
    userAgent: tpl.ua,
    uaBrandVersion: version,
    navPlatform: NAV_PLATFORM[platform] ?? tpl.navPlatform,
    screenWidth: screen.width,
    screenHeight: screen.height,
    devicePixelRatio: dpr,
    viewportWidth,
    viewportHeight,
    colorDepth: 24,
    hardwareConcurrency: cores,
    deviceMemory: memory,
    gpuVendor: gpu.vendor,
    gpuRenderer: gpu.renderer,
    webglVersion: 2,
    /*
     * Noise is opt-in, not default.
     *
     * Measured against BrowserScan: enabling canvas/WebGL/audio noise costs ~10 points
     * because its detectors flag the perturbation itself ("Canvas Tampering", "WebGL
     * exception"). Profile uniqueness is already achieved by the UA, screen, GPU
     * string, font list, core count, timezone and locale - so a clean, untouched
     * canvas scores higher AND still yields a distinct identity. Users who need
     * canvas-level isolation can switch it on per profile.
     */
    canvasNoise: false,
    audioNoise: 0,
    webglNoise: false,
    clientRectsNoise: false,
    fonts,
    languages: regional.languages,
    locale: regional.locale,
    // A proxy's geo wins; otherwise fall back to the machine's real zone so a profile
    // never claims the implausible "UTC" that no consumer desktop reports.
    timezone: timezoneForCountry(opts.country) ?? host.timezone,
    doNotTrack: false,
    webRTC: 'proxy',
    battery: platform !== 'android',
    touchScreen: touch,
    isMobile,
    mediaDevices: isMobile ? rng.int(2, 7) : rng.int(0, 4),
    pluginsMode: platform === 'android' || platform === 'ipados' ? 'none' : 'chrome',
    stealth: true,
    hardwareAcceleration: true
  }
}

/** All valid platform options exposed in UI. */
export const PLATFORM_OPTIONS: { id: PlatformId; label: string }[] = [
  { id: 'windows', label: 'Windows 11' },
  { id: 'macos', label: 'macOS Sonoma' },
  { id: 'linux', label: 'Linux (Ubuntu)' },
  { id: 'android', label: 'Android 14' },
  { id: 'ipados', label: 'iPadOS 17' }
]

/**
 * Real Chrome stable release strings, by major version.
 *
 * Chrome-for-Testing milestones carry an internal build number that stable Chrome never
 * publishes (e.g. 158.0.8127.107). Detectors keep a table of genuine release strings and
 * flag anything else, so we advertise the matching stable build for the same major.
 */
const STABLE_RELEASES: Record<number, string> = {
  131: '131.0.6778.205',
  132: '132.0.6834.160',
  133: '133.0.6943.141',
  134: '134.0.6998.178',
  135: '135.0.7049.115',
  136: '136.0.7103.114',
  137: '137.0.7151.104',
  138: '138.0.7204.169',
  139: '139.0.7258.128',
  140: '140.0.7339.186',
  141: '141.0.7390.108',
  142: '142.0.7444.162',
  143: '143.0.7499.170',
  144: '144.0.7559.132',
  145: '145.0.7632.116',
  146: '146.0.7680.153',
  147: '147.0.7727.101',
  148: '148.0.7778.168',
  149: '149.0.7827.116',
  150: '150.0.7871.114',
  151: '151.0.7922.108',
  152: '152.0.7977.122',
  153: '153.0.8021.131',
  154: '154.0.8077.118',
  155: '155.0.8120.143',
  156: '156.0.8173.119',
  157: '157.0.8219.126',
  158: '158.0.8264.121'
}

/**
 * Align the advertised browser version with the kernel that is actually running.
 *
 * Detectors compare the UA / client-hint major against the real Blink version baked
 * into the binary; a mismatch (e.g. UA 134 on a 158 kernel) is a direct "different
 * browser version" signal. Called at launch, once the kernel version is known.
 */
export function alignUserAgentToKernel(fp: FingerprintConfig, kernelVersion?: string): FingerprintConfig {
  if (!kernelVersion) return fp
  const major = kernelVersion.split('.')[0]
  if (!/^\d+$/.test(major)) return fp

  /*
   * Chrome-for-Testing builds carry a build number that never ships on the stable
   * channel (e.g. 158.0.8127.107). Detectors know the real stable release strings, so
   * advertising a CfT build is itself a mismatch ("Different browser version").
   * Map to the nearest published stable release for that major.
   */
  const stable = STABLE_RELEASES[Number(major)]
  const advertised = stable ?? kernelVersion

  const out = { ...fp }
  const isFirefox = /Firefox\//.test(out.userAgent)
  if (isFirefox) {
    // Firefox reports a two-part version, e.g. 135.0
    const fv = `${major}.0`
    out.userAgent = out.userAgent
      .replace(/Firefox\/\d+(\.\d+)?/g, `Firefox/${fv}`)
      .replace(/rv:\d+(\.\d+)?/g, `rv:${fv}`)
    out.uaBrandVersion = fv
  } else {
    /*
     * Chrome >= 110 ships a REDUCED user agent: `Chrome/<major>.0.0.0`.
     * The full build version only travels in client hints (uaFullVersion).
     * Advertising a full version in the UA string is exactly what BrowserScan means by
     * "The browser version set by your browser does not match your actual browser
     * version - it looks like you changed the UserAgent".
     */
    const reduced = `${major}.0.0.0`
    out.userAgent = out.userAgent.replace(/Chrome\/[\d.]+/g, `Chrome/${reduced}`)
    out.userAgent = out.userAgent.replace(/Edg[A-Z]?\/[\d.]+/g, (m) =>
      `${m.startsWith('EdgA') ? 'EdgA' : 'Edg'}/${reduced}`
    )
    out.userAgent = out.userAgent.replace(/OPR\/[\d.]+/g, `OPR/${major}.0.0.0`)
    // client hints keep the full, real version
    out.uaBrandVersion = advertised
  }
  return out
}

/** Validate + repair a fingerprint so it can never be internally contradictory. */
export function normalizeFingerprint(fp: FingerprintConfig): FingerprintConfig {
  const out = { ...fp }
  const platform = out.platform

  // screen / viewport sanity
  if (!out.screenWidth || !out.screenHeight) {
    const s = pickScreen(new SeededRandom(out.seed || 'fix'), platform)
    out.screenWidth = s.width
    out.screenHeight = s.height
  }
  out.viewportWidth = Math.min(out.viewportWidth || out.screenWidth, out.screenWidth)
  out.viewportHeight = Math.min(out.viewportHeight || out.screenHeight, out.screenHeight)
  if (out.viewportHeight < 400) out.viewportHeight = Math.round(out.screenHeight * 0.82)

  // touch must match mobile platform
  const mustTouch = platform === 'android' || platform === 'ipados'
  if (mustTouch) {
    out.touchScreen = true
  }
  out.isMobile = platform === 'android'

  // dpr coherence
  if ((platform === 'macos' || platform === 'ipados') && out.devicePixelRatio < 2) out.devicePixelRatio = 2
  if (platform === 'windows' && out.devicePixelRatio > 2) out.devicePixelRatio = 1

  // platform must agree with UA string
  const ua = out.userAgent || ''
  const uaIsAndroid = /Android/.test(ua)
  const uaIsWindows = /Windows NT/.test(ua)
  const uaIsMac = /Macintosh/.test(ua)
  const uaIsLinux = /Linux X11|X11; Linux/.test(ua)
  if (platform === 'android' && !uaIsAndroid) {
    const t = pickTemplate(new SeededRandom(out.seed + 'ua'), platform, 'chrome')
    out.userAgent = t.ua
  }
  if (platform === 'windows' && !uaIsWindows) {
    const t = pickTemplate(new SeededRandom(out.seed + 'ua'), platform, 'chrome')
    out.userAgent = t.ua
  }
  if ((platform === 'macos' || platform === 'ipados') && !uaIsMac) {
    const t = pickTemplate(new SeededRandom(out.seed + 'ua'), platform, 'chrome')
    out.userAgent = t.ua
  }
  if (platform === 'linux' && (!uaIsLinux || /Android/.test(ua))) {
    const t = pickTemplate(new SeededRandom(out.seed + 'ua'), platform, 'chrome')
    out.userAgent = t.ua
  }

  // navPlatform coherence
  const expectedNav = NAV_PLATFORM[platform]
  if (platform !== 'macos' && platform !== 'ipados') out.navPlatform = expectedNav
  out.navPlatform = out.navPlatform || expectedNav

  // cores/memory must be plausible
  if (!out.hardwareConcurrency || out.hardwareConcurrency < 2) out.hardwareConcurrency = 8
  if (!out.deviceMemory || out.deviceMemory < 1) out.deviceMemory = 8
  // the API caps at 8 GB; anything higher is an impossible value
  if (out.deviceMemory > 8) out.deviceMemory = 8
  if (!out.hardwareConcurrency || out.hardwareConcurrency > 32) out.hardwareConcurrency = 16

  // languages must contain locale
  if (!out.languages?.length) out.languages = [out.locale ?? 'en-US', 'en']
  if (out.locale && !out.languages.includes(out.locale)) {
    out.languages = [out.locale, ...out.languages.filter((l) => !l.startsWith(out.locale.slice(0, 2)))]
  }

  // webgl renderer must contain vendor keyword
  if (!out.gpuRenderer) {
    const g = pickGpu(new SeededRandom(out.seed + 'gpu'), platform)
    out.gpuRenderer = g.renderer
    out.gpuVendor = g.vendor
  }
  if (platform === 'android' && !/Adreno|Mali|PowerVR|Apple/.test(out.gpuRenderer)) {
    const g = pickGpu(new SeededRandom(out.seed + 'gpu2'), 'android')
    out.gpuRenderer = g.renderer
    out.gpuVendor = g.vendor
  }

  // uaBrandVersion must match UA major
  const major = out.userAgent.match(/Chrome\/(\d+)/)?.[1] ?? out.userAgent.match(/Firefox\/(\d+)/)?.[1]
  if (major) out.uaBrandVersion = out.userAgent.includes('Firefox') ? `${major}.0` : `${major}.0.0.0`

  out.audioNoise = Math.min(1, Math.max(0, out.audioNoise ?? 0.2))
  out.fonts = (out.fonts ?? []).slice(0, 500)

  // repair an implausible/absent timezone (bare "UTC" reads as a server default)
  if (!out.timezone || out.timezone === 'UTC' || out.timezone === 'Etc/UTC' || !out.timezone.includes('/')) {
    out.timezone = detectHostTimezone()
  }

  return out
}

export { buildUa }
