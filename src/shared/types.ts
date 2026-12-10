/**
 * GPT Browser - shared domain types.
 * Single source of truth for main <-> renderer contract.
 */

export type EngineId =
  | 'joe'
  | 'chrome'
  | 'chromium'
  | 'brave'
  | 'edge'
  | 'firefox'
  | 'opera'

export type PlatformId =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'android'
  | 'ipados'

export type UaMode = 'auto' | 'custom'

export interface ProxyConfig {
  id: string
  /** display label */
  label: string
  type: 'http' | 'https' | 'socks4' | 'socks5'
  host: string
  port: number
  username?: string
  password?: string
  /** last resolved exit ip */
  exitIp?: string
  country?: string
  countryCode?: string
  city?: string
  region?: string
  timezone?: string
  isp?: string
  /** 0-100 synthetic quality score */
  score?: number
  latencyMs?: number
  status: 'unknown' | 'ok' | 'fail' | 'checking'
  lastCheckedAt?: number
  tags?: string[]
  createdAt: number
}

export interface FingerprintConfig {
  seed: string
  platform: PlatformId
  uaMode: UaMode
  userAgent: string
  uaBrandVersion: string
  /** navigator.platform equivalent */
  navPlatform: string
  screenWidth: number
  screenHeight: number
  devicePixelRatio: number
  /** visible viewport */
  viewportWidth: number
  viewportHeight: number
  colorDepth: number
  hardwareConcurrency: number
  deviceMemory: number
  /** webgl vendor/renderer pair */
  gpuVendor: string
  gpuRenderer: string
  /** 4 = webgl2, 3 = webgl1 */
  webglVersion: number
  canvasNoise: boolean
  /** audio fingerprint noise strength 0..1 */
  audioNoise: number
  webglNoise: boolean
  /** client rect noise */
  clientRectsNoise: boolean
  /** fonts list to advertise */
  fonts: string[]
  languages: string[]
  locale: string
  timezone: string
  doNotTrack: boolean
  /** webrtc: 'proxy' | 'disabled' | 'real' */
  webRTC: 'proxy' | 'disabled' | 'real'
  /** battery api enabled */
  battery: boolean
  /** simulate touch (mobile) */
  touchScreen: boolean
  isMobile: boolean
  /** mediaDevices device count */
  mediaDevices: number
  /** plugin profile */
  pluginsMode: 'chrome' | 'none' | 'custom'
  /** hide automation flags */
  stealth: boolean
  /** hardware acceleration flag */
  hardwareAcceleration: boolean
}

export interface DeviceProfile {
  id: string
  label: string
  platform: PlatformId
  fingerprint: FingerprintConfig
}

export type ProfileStatus = 'idle' | 'starting' | 'running' | 'stopping' | 'error'

export interface Profile {
  id: string
  name: string
  engine: EngineId
  /** pinned kernel version, e.g. "131.0.6778.86" */
  kernelVersion?: string
  fingerprint: FingerprintConfig
  proxyId?: string
  /** startup urls */
  startUrls: string[]
  groupId?: string
  tags: string[]
  notes: string
  status: ProfileStatus
  /** last error message if status error */
  lastError?: string
  /** live runtime info */
  runtime?: ProfileRuntime
  createdAt: number
  updatedAt: number
  lastUsedAt?: number
  favorite: boolean
  /** per-profile setting overrides */
  settings: ProfileSettings
}

export interface ProfileSettings {
  blockImages: boolean
  blockMedia: boolean
  blockWebfonts: boolean
  memoryLimitMb: number
  pasteHumanized: boolean
  /** keep alert/confirm dialogs suppressed for automation */
  suppressDialogs: boolean
  /** extension ids enabled for this profile */
  extensionIds: string[]
  /** restore last session tabs */
  restoreSession: boolean
  /** traffic compression through proxy */
  portScanProtection: boolean
}

export interface ProfileRuntime {
  pid: number
  cdpPort: number
  startedAt: number
  /** resolved exit ip at launch */
  exitIp?: string
  /** effective timezone at launch */
  timezone?: string
  /** last observed exit ip (monitor) */
  lastIp?: string
}

export interface Group {
  id: string
  name: string
  color: string
  createdAt: number
}

export interface HistoryEntry {
  id: string
  profileId: string
  profileName: string
  url: string
  title: string
  /** epoch ms */
  visitedAt: number
  /** transit only: appears in a redirect chain but not final */
  hidden: boolean
  /** 'main_frame' | 'sub_frame' | 'xmlhttprequest' | 'redirect' */
  frameType: string
  /** chain id to group redirects */
  chainId?: string
  /** referrer reported */
  referrer?: string
  /** http status if known */
  status?: number
  /** resource type */
  resourceType?: string
  /** position in redirect chain */
  step?: number
}

export interface NavChain {
  id: string
  profileId: string
  startedAt: number
  urls: string[]
}

export interface Extension {
  id: string
  name: string
  description: string
  /** chrome | firefox */
  browser: 'chrome' | 'firefox'
  storeUrl: string
  /** crx id or amo slug */
  slug: string
  iconUrl?: string
  category: string
  installs?: string
  rating?: number
  recommended?: boolean
  installed: boolean
  /** local path version */
  version?: string
  installedAt?: number
  /** per-profile install scope: 'global' | profileId */
  scope: 'global' | string
  filePath?: string
  builtin?: boolean
}

export interface ProxyCheckResult {
  ok: boolean
  ip?: string
  country?: string
  countryCode?: string
  city?: string
  region?: string
  timezone?: string
  isp?: string
  latencyMs?: number
  score: number
  error?: string
}

export interface EngineInfo {
  id: EngineId
  name: string
  /** installed binary path */
  path?: string
  installed: boolean
  /** detected version */
  version?: string
  /** downloadable */
  downloadable: boolean
  builtin: boolean
  /** supports CDP fingerprinting */
  supportsCDP: boolean
  /** available kernel versions (for pinned) */
  kernelVersions?: string[]
  /** brand color for UI */
  accent?: string
  downloading?: boolean
  progress?: number
  downloadError?: string
}

export interface Notification {
  id: string
  kind: 'proxy-down' | 'proxy-rotated' | 'info' | 'error' | 'success'
  title: string
  message: string
  profileId?: string
  profileName?: string
  createdAt: number
  read: boolean
  meta?: Record<string, string | number | undefined>
}

export interface AppSettings {
  dataDir: string
  /** global proxy monitoring interval seconds */
  proxyMonitorInterval: number
  proxyMonitorEnabled: boolean
  notificationsEnabled: boolean
  theme: 'dark' | 'light' | 'system'
  hardwareAcceleration: boolean
  /** auto-clean history older than days */
  historyRetentionDays: number
  defaultEngine: EngineId
  launchArgs: string
  licenseKey?: string
  licenseTier?: 'free' | 'pro' | 'team' | 'enterprise'
  licenseValid: boolean
  licenseExpiresAt?: number
  telemetry: boolean
}

export interface AppStats {
  profileCount: number
  runningCount: number
  extensionCount: number
  proxyCount: number
  proxyHealthy: number
  historyCount: number
  hiddenCount: number
}

export interface LaunchOptions {
  profileId: string
  cdpPort?: number
  headless?: boolean
  urls?: string[]
}

export interface LaunchResult {
  ok: boolean
  pid?: number
  cdpPort?: number
  error?: string
}

export interface HistoryQuery {
  profileId?: string
  search?: string
  onlyHidden?: boolean
  from?: number
  to?: number
  limit?: number
  offset?: number
}

export interface HistoryPage {
  total: number
  items: HistoryEntry[]
}

export type IpcChannel =
  | 'profiles:list'
  | 'profiles:create'
  | 'profiles:update'
  | 'profiles:delete'
  | 'profiles:duplicate'
  | 'profiles:launch'
  | 'profiles:stop'
  | 'profiles:stats'
  | 'profiles:open-folder'
  | 'profiles:status'

export interface NewProfileInput {
  name: string
  engine: EngineId
  platform: PlatformId
  proxyId?: string
  startUrls?: string[]
  groupId?: string
  tags?: string[]
}

export interface UpdateProfileInput {
  id: string
  patch: Partial<Omit<Profile, 'id' | 'createdAt'>>
}

export type Event =
  | { type: 'profiles:changed'; payload: Profile[] }
  | { type: 'profile:status'; payload: { profileId: string; status: ProfileStatus; runtime?: ProfileRuntime; error?: string } }
  | { type: 'history:new'; payload: HistoryEntry }
  | { type: 'history:bulk'; payload: HistoryEntry[] }
  | { type: 'notification'; payload: Notification }
  | { type: 'engines:changed'; payload: EngineInfo[] }
  | { type: 'engine:progress'; payload: { id: EngineId; progress: number; downloading: boolean; error?: string } }
  | { type: 'extensions:changed'; payload: Extension[] }
  | { type: 'proxies:changed'; payload: ProxyConfig[] }
  | { type: 'app:ready' }
