import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import type { EngineId, FingerprintConfig } from '@shared/types'
import { MIME_TYPES, PLUGINS_CHROME } from './dataset'

let templateCache: string | null = null

function templatePath(): string {
  // works in dev (src) and packaged (resources)
  const candidates = [
    path.join(app.getAppPath(), 'src/main/fingerprint/inject.core.js'),
    path.join(process.resourcesPath ?? '', 'inject.core.js'),
    path.join(app.getAppPath(), 'out/main/inject.core.js')
  ]
  for (const c of candidates) {
    if (fs.existsSync(c)) return c
  }
  return candidates[0]
}

function template(): string {
  if (templateCache) return templateCache
  templateCache = fs.readFileSync(templatePath(), 'utf8')
  return templateCache
}

export interface InjectPayload {
  seed: string
  userAgent: string
  navPlatform: string
  vendor: string
  hardwareConcurrency: number
  deviceMemory: number
  maxTouchPoints: number
  languages: string[]
  locale: string
  timezone: string
  doNotTrack: boolean
  screenWidth: number
  screenHeight: number
  devicePixelRatio: number
  colorDepth: number
  isMobile: boolean
  canvasNoise: boolean
  audioNoise: number
  webglNoise: boolean
  clientRectsNoise: boolean
  gpuVendor: string
  gpuRenderer: string
  fonts: string[]
  pluginsMode: 'chrome' | 'none' | 'custom'
  plugins: { name: string; filename: string; description: string; mimes: typeof MIME_TYPES }[] | null
  webRTC: 'proxy' | 'disabled' | 'real'
  battery: boolean
  pasteHumanized: boolean
  uaData: {
    brands: { brand: string; version: string }[]
    fullVersions: { brand: string; version: string }[]
    mobile: boolean
    platform: string
    platformVersion: string
    architecture: string
    bitness: string
    model: string
    uaFullVersion: string
  }
  connection: { effectiveType: string; downlink: number; rtt: number }
  deviceList: { deviceId: string; kind: string; label: string; groupId: string }[]
  voices: { voiceURI: string; name: string; lang: string; localService: boolean; default: boolean }[]
}

const PLATFORM_VERSION: Record<string, string> = {
  windows: '15.0.0',
  macos: '14.6.1',
  linux: '6.5.0',
  android: '14.0.0',
  ipados: '17.5.1'
}

const UADATA_PLATFORM: Record<string, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  android: 'Android',
  ipados: 'macOS'
}

function archFor(platform: string): { architecture: string; bitness: string; model: string } {
  switch (platform) {
    case 'android':
      return { architecture: '', bitness: '', model: 'Pixel 8' }
    case 'ipados':
      return { architecture: 'arm', bitness: '64', model: '' }
    case 'macos':
      return { architecture: 'arm', bitness: '64', model: '' }
    case 'windows':
      return { architecture: 'x86', bitness: '64', model: '' }
    default:
      return { architecture: 'x86', bitness: '64', model: '' }
  }
}

function hashCode(str: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

function mkRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function buildPayload(fp: FingerprintConfig, engine: EngineId, opts: { pasteHumanized?: boolean } = {}): InjectPayload {
  const rnd = mkRng(hashCode(fp.seed || 'gpt'))
  const major = fp.uaBrandVersion.split('.')[0]
  const arch = archFor(fp.platform)

  const browserLabel =
    engine === 'edge'
      ? 'Microsoft Edge'
      : engine === 'opera'
        ? 'Opera'
        : 'Google Chrome'

  const brands = fp.userAgent.includes('Firefox')
    ? [
        { brand: 'Firefox', version: major },
        { brand: 'Not_A Brand', version: '24' }
      ]
    : [
        { brand: 'Chromium', version: major },
        { brand: browserLabel, version: major },
        { brand: 'Not_A Brand', version: '24' }
      ]

  const fullVersions = brands.map((b) => ({
    brand: b.brand,
    version: b.brand === 'Not_A Brand' ? '24.0.0.0' : fp.uaBrandVersion
  }))

  const deviceList = (() => {
    const kinds: ('audioinput' | 'videoinput' | 'audiooutput')[] = ['audioinput', 'videoinput']
    if (fp.platform !== 'android') kinds.push('audiooutput')
    const list: InjectPayload['deviceList'] = []
    for (const kind of kinds) {
      const count = kind === 'audiooutput' ? 3 : fp.mediaDevices
      for (let i = 0; i < count; i++) {
        const id = Math.floor(rnd() * 1e12).toString(16).padStart(24, '0').slice(0, 12) +
          Math.floor(rnd() * 1e12).toString(16).padStart(12, '0')
        list.push({
          deviceId: id.slice(0, 64),
          kind,
          label: '',
          groupId: Math.floor(rnd() * 1e15).toString(16).padStart(16, '0').slice(0, 32)
        })
      }
    }
    return list
  })()

  const voiceSets: Record<string, string[]> = {
    windows: ['Microsoft David - English (United States)', 'Microsoft Zira - English (United States)', 'Google US English'],
    macos: ['Samantha', 'Alex', 'Victoria', 'Google US English'],
    linux: ['English (America)', 'Google US English'],
    android: ['English (United States)', 'Google US English'],
    ipados: ['Samantha', 'Daniel', 'Google US English']
  }

  const voices = (voiceSets[fp.platform] ?? voiceSets.windows).map((name, i) => ({
    voiceURI: name,
    name,
    lang: i === 0 ? fp.languages[0] : 'en-US',
    localService: i !== 2,
    default: i === 0
  }))

  /*
   * The PDF plugin set must match the real browser exactly: five entries, all sharing
   * the two PDF mime types. A wrong count or extra mime type is an immediate
   * "inconsistent navigator.plugins" signal.
   */
  const plugins =
    fp.pluginsMode === 'chrome'
      ? PLUGINS_CHROME.map((p) => ({
          name: p.name,
          filename: p.filename,
          description: p.description,
          mimes: MIME_TYPES
        }))
      : null

  return {
    seed: fp.seed,
    userAgent: fp.userAgent,
    navPlatform: fp.navPlatform,
    vendor: 'Google Inc.',
    hardwareConcurrency: fp.hardwareConcurrency,
    deviceMemory: fp.deviceMemory,
    maxTouchPoints: fp.touchScreen ? (fp.platform === 'ipados' ? 5 : 5) : 0,
    languages: fp.languages,
    locale: fp.locale,
    timezone: fp.timezone,
    doNotTrack: fp.doNotTrack,
    screenWidth: fp.screenWidth,
    screenHeight: fp.screenHeight,
    devicePixelRatio: fp.devicePixelRatio,
    colorDepth: fp.colorDepth,
    isMobile: fp.isMobile,
    canvasNoise: fp.canvasNoise,
    audioNoise: fp.audioNoise,
    webglNoise: fp.webglNoise,
    clientRectsNoise: fp.clientRectsNoise,
    gpuVendor: fp.gpuVendor,
    gpuRenderer: fp.gpuRenderer,
    fonts: fp.fonts,
    pluginsMode: fp.pluginsMode,
    plugins,
    webRTC: fp.webRTC,
    battery: fp.battery,
    pasteHumanized: !!opts.pasteHumanized,
    uaData: {
      brands,
      fullVersions,
      mobile: fp.isMobile,
      platform: UADATA_PLATFORM[fp.platform] ?? 'Windows',
      platformVersion: PLATFORM_VERSION[fp.platform] ?? '15.0.0',
      architecture: arch.architecture,
      bitness: arch.bitness,
      model: arch.model,
      uaFullVersion: fp.uaBrandVersion
    },
    connection: {
      effectiveType: fp.isMobile ? '4g' : '4g',
      downlink: fp.isMobile ? 10 + Math.round(rnd() * 40) : 10,
      rtt: fp.isMobile ? 50 + Math.round(rnd() * 50) : 50
    },
    deviceList,
    voices
  }
}

/** Produce the final executable source string for injection. */
export function buildScript(fp: FingerprintConfig, engine: EngineId, opts: { pasteHumanized?: boolean } = {}): string {
  const payload = buildPayload(fp, engine, opts)
  const src = template()
  const json = JSON.stringify(payload)
  return src.replace('/*__GPT_CONFIG__*/ null', json)
}

/** A tiny script that only carries the paste-human behaviour (injected lazily). */
export function pasteHumanOnlyScript(action: 'paste' | 'type', text: string): string {
  const payload = JSON.stringify(text)
  if (action === 'paste') {
    return `(function(){try{if(window.__gptPasteHuman){window.__gptPasteHuman(${payload});}}catch(e){}})()`
  }
  return ''
}
