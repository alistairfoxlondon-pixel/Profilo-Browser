import type { PlatformId } from '@shared/types'

export interface UaTemplate {
  platform: PlatformId
  /** browser product name used in UA */
  browser: 'chrome' | 'edge' | 'opera' | 'brave' | 'firefox' | 'joe'
  /** major kernel version, e.g. 131 */
  major: number
  /** full versions available */
  versions: string[]
  /** navigator.userAgent */
  ua: string
  /** Sec-CH-UA brand list */
  brands: { brand: string; version: string }[]
  /** navigator.platform */
  navPlatform: string
  isMobile: boolean
  touchScreen: boolean
}

export interface ScreenPreset {
  platform: PlatformId
  width: number
  height: number
  dpr: number
  label: string
  touch: boolean
}

export interface GpuPreset {
  platform: PlatformId
  vendor: string
  renderer: string
  label: string
  /** webgl2 max texture */
  maxTexture?: number
}

/** Chrome desktop builds we advertise (major -> patch list). */
const CHROME_DESKTOP_VERSIONS = [
  '131.0.6778.86',
  '131.0.6778.140',
  '132.0.6834.84',
  '132.0.6834.111',
  '133.0.6943.99',
  '133.0.6943.142',
  '134.0.6998.89',
  '134.0.6998.118',
  '135.0.7049.85',
  '135.0.7049.115',
  '136.0.7103.94',
  '136.0.7103.114'
]

const CHROME_ANDROID_VERSIONS = [
  '131.0.6778.135',
  '132.0.6834.163',
  '133.0.6943.137',
  '134.0.6998.135',
  '135.0.7049.100',
  '136.0.7103.60'
]

const EDGE_DESKTOP_VERSIONS = [
  '131.0.2903.112',
  '132.0.2957.115',
  '133.0.3065.69',
  '134.0.3124.83',
  '135.0.3179.54'
]

const FIREFOX_VERSIONS = ['128.0', '129.0', '130.0', '131.0', '132.0', '133.0', '134.0', '135.0']

export const OS_TOKENS: Record<PlatformId, string> = {
  windows: 'Windows NT 10.0; Win64; x64',
  macos: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64',
  android: 'Linux; Android 14; K',
  ipados: 'Macintosh; Intel Mac OS X 10_15_7'
}

export const NAV_PLATFORM: Record<PlatformId, string> = {
  windows: 'Win32',
  macos: 'MacIntel',
  linux: 'Linux x86_64',
  android: 'Linux aarch64',
  ipados: 'MacIntel'
}

function chromeBrands(major: number) {
  return [
    { brand: 'Chromium', version: String(major) },
    { brand: 'Google Chrome', version: String(major) },
    { brand: 'Not_A Brand', version: '24' }
  ]
}

function edgeBrands(major: number) {
  return [
    { brand: 'Chromium', version: String(major) },
    { brand: 'Microsoft Edge', version: String(major) },
    { brand: 'Not_A Brand', version: '24' }
  ]
}

function operaBrands(major: number) {
  return [
    { brand: 'Chromium', version: String(major) },
    { brand: 'Opera', version: String(major) },
    { brand: 'Not_A Brand', version: '24' }
  ]
}

function joeBrands(major: number) {
  // Joe Browser is a Chromium build and must present an ordinary Chrome identity.
  return [
    { brand: 'Chromium', version: String(major) },
    { brand: 'Google Chrome', version: String(major) },
    { brand: 'Not_A Brand', version: '24' }
  ]
}

export function buildUa(
  platform: PlatformId,
  engine: 'chrome' | 'edge' | 'opera' | 'brave' | 'firefox' | 'joe',
  version: string
): string {
  const major = Number(version.split('.')[0]) || 131
  if (engine === 'firefox') {
    const osTok =
      platform === 'windows'
        ? 'Windows NT 10.0; Win64; x64'
        : platform === 'macos' || platform === 'ipados'
          ? 'Macintosh; Intel Mac OS X 10.15'
          : 'X11; Linux x86_64'
    return `Mozilla/5.0 (${osTok}; rv:${version}) Gecko/20100101 Firefox/${version}`
  }

  if (platform === 'android') {
    const devices = ['Pixel 8', 'Pixel 7', 'SM-S918B', 'SM-G991B', 'CPH2449', 'V2227A']
    const device = devices[major % devices.length]
    const base = `Mozilla/5.0 (Linux; Android ${major % 2 === 0 ? '14' : '13'}; ${device}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Mobile Safari/537.36`
    if (engine === 'edge') return base.replace('Chrome/', 'Chrome/') + ` EdgA/${version}`
    if (engine === 'opera') return base.replace('Chrome/', 'Chrome/') + ` OPR/${major}.0.0.0`
    if (engine === 'brave') return base
    // Joe is a stock Chromium build - never advertise a unique token.
    if (engine === 'joe') return base
    return base
  }

  if (platform === 'ipados') {
    // iPadOS reports a desktop-class UA
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`
  }

  const osTok = OS_TOKENS[platform]
  const base = `Mozilla/5.0 (${osTok}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`
  switch (engine) {
    case 'edge':
      return base.replace('Chrome/', 'Chrome/') + ` Edg/${version}`
    case 'opera':
      return base.replace('Chrome/', 'Chrome/') + ` OPR/${major}.0.${major}.0`
    case 'brave':
      return base
    case 'joe':
      // Stock Chromium identity: no distinguishing product token in the UA.
      return base
    default:
      return base
  }
}

/** Generate the full UaTemplate pool. */
export function uaTemplates(): UaTemplate[] {
  const out: UaTemplate[] = []
  const push = (
    platform: PlatformId,
    browser: UaTemplate['browser'],
    versions: string[],
    brandFn: (m: number) => { brand: string; version: string }[]
  ) => {
    for (const version of versions) {
      const major = Number(version.split('.')[0])
      out.push({
        platform,
        browser,
        major,
        versions: [version],
        ua: buildUa(platform, browser === 'brave' ? 'chrome' : browser, version),
        brands: brandFn(major),
        navPlatform: NAV_PLATFORM[platform],
        isMobile: platform === 'android',
        touchScreen: platform === 'android' || platform === 'ipados'
      })
    }
  }

  for (const platform of ['windows', 'macos', 'linux'] as PlatformId[]) {
    push(platform, 'chrome', CHROME_DESKTOP_VERSIONS, chromeBrands)
    push(platform, 'edge', EDGE_DESKTOP_VERSIONS, edgeBrands)
    push(platform, 'opera', CHROME_DESKTOP_VERSIONS.slice(0, 6), operaBrands)
    push(platform, 'brave', CHROME_DESKTOP_VERSIONS.slice(0, 6), chromeBrands)
    push(platform, 'joe', CHROME_DESKTOP_VERSIONS, joeBrands)
    push(
      platform,
      'firefox',
      FIREFOX_VERSIONS.map((v) => `${v}.0`),
      (m) => [
        { brand: 'Firefox', version: String(m) },
        { brand: 'Not_A Brand', version: '24' }
      ]
    )
  }
  push('android', 'chrome', CHROME_ANDROID_VERSIONS, chromeBrands)
  push('android', 'edge', CHROME_ANDROID_VERSIONS.slice(0, 3), edgeBrands)
  push('android', 'opera', CHROME_ANDROID_VERSIONS.slice(0, 3), operaBrands)
  push('android', 'joe', CHROME_ANDROID_VERSIONS, joeBrands)
  push(
    'ipados',
    'chrome',
    CHROME_DESKTOP_VERSIONS.slice(4, 10),
    chromeBrands
  )

  return out
}

export const SCREEN_PRESETS: ScreenPreset[] = [
  { platform: 'windows', width: 1920, height: 1080, dpr: 1, label: '1920x1080', touch: false },
  { platform: 'windows', width: 1920, height: 1080, dpr: 1.25, label: '1920x1080 @125%', touch: false },
  { platform: 'windows', width: 2560, height: 1440, dpr: 1, label: '2560x1440', touch: false },
  { platform: 'windows', width: 1536, height: 864, dpr: 1.25, label: '1536x864 @125%', touch: false },
  { platform: 'windows', width: 1366, height: 768, dpr: 1, label: '1366x768', touch: false },
  { platform: 'macos', width: 1920, height: 1080, dpr: 2, label: '1920x1080 Retina', touch: false },
  { platform: 'macos', width: 1512, height: 982, dpr: 2, label: '1512x982 Retina', touch: false },
  { platform: 'macos', width: 1728, height: 1117, dpr: 2, label: '1728x1117 Retina', touch: false },
  { platform: 'macos', width: 1440, height: 900, dpr: 2, label: '1440x900 Retina', touch: false },
  { platform: 'linux', width: 1920, height: 1080, dpr: 1, label: '1920x1080', touch: false },
  { platform: 'linux', width: 1600, height: 900, dpr: 1, label: '1600x900', touch: false },
  { platform: 'android', width: 412, height: 915, dpr: 2.625, label: 'Pixel 8', touch: true },
  { platform: 'android', width: 393, height: 851, dpr: 2.75, label: 'Pixel 7', touch: true },
  { platform: 'android', width: 360, height: 800, dpr: 3, label: 'Galaxy S', touch: true },
  { platform: 'android', width: 384, height: 854, dpr: 2.8125, label: 'OnePlus', touch: true },
  { platform: 'ipados', width: 1024, height: 1366, dpr: 2, label: 'iPad Pro 12.9', touch: true },
  { platform: 'ipados', width: 820, height: 1180, dpr: 2, label: 'iPad Air', touch: true },
  { platform: 'ipados', width: 834, height: 1194, dpr: 2, label: 'iPad Pro 11', touch: true }
]

export const GPU_PRESETS: GpuPreset[] = [
  { platform: 'windows', vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'RTX 3060' },
  { platform: 'windows', vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'RTX 4060' },
  { platform: 'windows', vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'GTX 1660S' },
  { platform: 'windows', vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'UHD 630' },
  { platform: 'windows', vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'Iris Xe' },
  { platform: 'windows', vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'RX 6700 XT' },
  { platform: 'windows', vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'Radeon iGPU' },
  { platform: 'macos', vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', label: 'Apple M2' },
  { platform: 'macos', vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', label: 'Apple M1' },
  { platform: 'macos', vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)', label: 'Apple M3 Pro' },
  { platform: 'macos', vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics, OpenGL 4.1)', label: 'Intel Iris Plus' },
  { platform: 'linux', vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', label: 'Mesa UHD 620' },
  { platform: 'linux', vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Ti/PCIe/SSE2, OpenGL 4.5)', label: 'GTX 1050 Ti' },
  { platform: 'android', vendor: 'Qualcomm', renderer: 'Adreno (TM) 740', label: 'Adreno 740' },
  { platform: 'android', vendor: 'Qualcomm', renderer: 'Adreno (TM) 730', label: 'Adreno 730' },
  { platform: 'android', vendor: 'ARM', renderer: 'Mali-G715 MC11', label: 'Mali G715' },
  { platform: 'android', vendor: 'ARM', renderer: 'Mali-G78 MP14', label: 'Mali G78' },
  { platform: 'ipados', vendor: 'Apple Inc.', renderer: 'Apple GPU', label: 'Apple GPU (iPad)' }
]

export const FONT_POOLS: Record<string, string[]> = {
  windows: [
    'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Cambria Math', 'Candara',
    'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Ebrima',
    'Franklin Gothic Medium', 'Gabriola', 'Gadugi', 'Georgia', 'Impact', 'Ink Free',
    'Javanese Text', 'Leelawadee UI', 'Lucida Console', 'Lucida Sans Unicode',
    'Malgun Gothic', 'Marlett', 'Microsoft Himalaya', 'Microsoft JhengHei',
    'Microsoft New Tai Lue', 'Microsoft PhagsPa', 'Microsoft Sans Serif',
    'Microsoft Tai Le', 'Microsoft YaHei', 'MingLiU-ExtB', 'Mongolian Baiti',
    'MS Gothic', 'MV Boli', 'Myanmar Text', 'Nirmala UI', 'Palatino Linotype',
    'Segoe MDL2 Assets', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Segoe UI Emoji',
    'Segoe UI Historic', 'Segoe UI Symbol', 'SimSun', 'Sitka', 'Sylfaen', 'Symbol',
    'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Webdings', 'Wingdings',
    'Yu Gothic'
  ],
  macos: [
    'American Typewriter', 'Andale Mono', 'Apple Chancery', 'Apple Color Emoji',
    'Apple SD Gothic Neo', 'Arial', 'Arial Black', 'Arial Narrow', 'Arial Rounded MT Bold',
    'Avenir', 'Avenir Next', 'Baskerville', 'Big Caslon', 'Bodoni 72', 'Bradley Hand',
    'Brush Script MT', 'Chalkboard', 'Chalkboard SE', 'Chalkduster', 'Charter', 'Cochin',
    'Comic Sans MS', 'Copperplate', 'Courier', 'Courier New', 'Didot', 'Futura',
    'Geneva', 'Georgia', 'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Herculanum',
    'Hoefler Text', 'Impact', 'Lucida Grande', 'Luminari', 'Marker Felt', 'Menlo',
    'Monaco', 'Noteworthy', 'Optima', 'Palatino', 'Papyrus', 'Phosphate', 'Rockwell',
    'Savoye LET', 'SignPainter', 'Skia', 'Snell Roundhand', 'Tahoma', 'Times',
    'Times New Roman', 'Trattatello', 'Trebuchet MS', 'Verdana', 'Zapfino'
  ],
  linux: [
    'Arial', 'Bitstream Charter', 'Cantarell', 'Century Schoolbook L', 'Courier 10 Pitch',
    'DejaVu Sans', 'DejaVu Sans Mono', 'DejaVu Serif', 'Droid Sans', 'FreeMono',
    'FreeSans', 'FreeSerif', 'Georgia', 'Impact', 'Liberation Mono', 'Liberation Sans',
    'Liberation Serif', 'Nimbus Mono L', 'Nimbus Roman No9 L', 'Nimbus Sans L',
    'Noto Color Emoji', 'Noto Sans', 'Noto Serif', 'Tahoma', 'Times New Roman',
    'Trebuchet MS', 'Ubuntu', 'Ubuntu Condensed', 'Ubuntu Mono', 'Verdana'
  ],
  android: [
    'Noto Sans', 'Noto Sans Arabic', 'Noto Sans Bengali', 'Noto Sans Devanagari',
    'Noto Sans Emoji', 'Noto Sans Hebrew', 'Noto Sans JP', 'Noto Sans KR',
    'Noto Sans SC', 'Noto Sans TC', 'Noto Sans Thai', 'Noto Serif', 'Roboto',
    'Roboto Condensed', 'Roboto Mono'
  ],
  ipados: [
    'American Typewriter', 'Apple Color Emoji', 'Apple SD Gothic Neo', 'Arial',
    'Arial Hebrew', 'Avenir', 'Avenir Next', 'Baskerville', 'Chalkboard SE',
    'Cochin', 'Courier', 'Courier New', 'Didot', 'Futura', 'Georgia', 'Gill Sans',
    'Helvetica', 'Helvetica Neue', 'Hiragino Sans', 'Marker Felt', 'Menlo',
    'Noteworthy', 'Optima', 'Palatino', 'PingFang SC', 'Snell Roundhand',
    'Thonburi', 'Times New Roman', 'Trebuchet MS', 'Verdana'
  ]
}

/** Exactly the five entries a stock Chromium exposes, in the same order. */
export const PLUGINS_CHROME = [
  { name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
  { name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
  { name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
  { name: 'Microsoft Edge PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
  { name: 'WebKit built-in PDF', filename: 'internal-pdf-viewer', description: 'Portable Document Format' }
]

export const MIME_TYPES = [
  { type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' },
  { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' }
]
