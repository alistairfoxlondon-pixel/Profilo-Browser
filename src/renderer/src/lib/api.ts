/** Typed handle onto the preload bridge. */
import type {
  AppSettings,
  AppStats,
  EngineInfo,
  Extension,
  FingerprintConfig,
  Group,
  HistoryPage,
  HistoryQuery,
  Notification,
  Profile,
  ProxyCheckResult,
  ProxyConfig
} from '@shared/types'

interface Api {
  app: {
    stats: () => Promise<AppStats>
    settings: () => Promise<AppSettings>
    updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>
    openPath: (p: string) => Promise<string>
    showItem: (p: string) => Promise<boolean>
    machineId: () => Promise<string>
    verifyLicense: (key: string) => Promise<{ valid: boolean; tier: string; expiresAt?: number; reason?: string; email?: string }>
  }
  profiles: {
    list: () => Promise<Profile[]>
    get: (id: string) => Promise<Profile>
    create: (input: {
      name: string
      engine: string
      platform: string
      proxyId?: string
      startUrls?: string[]
      groupId?: string
      tags?: string[]
    }) => Promise<Profile>
    update: (id: string, patch: Partial<Profile>) => Promise<Profile>
    remove: (id: string) => Promise<boolean>
    duplicate: (id: string) => Promise<Profile>
    launch: (id: string, opts?: { urls?: string[]; headless?: boolean }) => Promise<{ ok: boolean; pid?: number }>
    stop: (id: string) => Promise<boolean>
    bulkLaunch: (ids: string[]) => Promise<{ id: string; ok: boolean; error?: string }[]>
    bulkStop: (ids: string[]) => Promise<boolean>
    groups: () => Promise<Group[]>
    addGroup: (name: string) => Promise<Group>
    removeGroup: (id: string) => Promise<boolean>
    openFolder: (id: string) => Promise<string>
    regenerate: (id: string, platform?: string) => Promise<Profile>
    presets: () => Promise<{ platforms: { id: string; label: string }[]; baseline: Record<string, unknown> }>
    exportProfiles: (ids?: string[]) => Promise<{ saved: boolean; filePath?: string; count?: number }>
    importProfiles: () => Promise<{ imported: number; skipped: number }>
  }
  history: {
    query: (q: HistoryQuery) => Promise<HistoryPage>
    clear: (profileId?: string) => Promise<boolean>
    remove: (ids: string[]) => Promise<boolean>
    stats: () => Promise<{ total: number; hidden: number }>
    export: (q: HistoryQuery) => Promise<{ saved: boolean; filePath?: string; count?: number }>
  }
  proxies: {
    list: () => Promise<ProxyConfig[]>
    import: (text: string) => Promise<{ added: number; invalid: number; proxies: ProxyConfig[] }>
    update: (id: string, patch: Partial<ProxyConfig>) => Promise<ProxyConfig>
    remove: (ids: string[]) => Promise<boolean>
    check: (id: string) => Promise<ProxyCheckResult | null>
    checkMany: (ids: string[]) => Promise<Record<string, ProxyCheckResult | null>>
    localIp: () => Promise<{ ip: string | null }>
  }
  extensions: {
    list: () => Promise<Extension[]>
    installUrl: (url: string) => Promise<Extension>
    installLibrary: (slug: string, browser: 'chrome' | 'firefox') => Promise<Extension>
    uninstall: (slug: string, browser: 'chrome' | 'firefox') => Promise<boolean>
    openStore: (url: string) => Promise<boolean>
  }
  engines: {
    list: () => Promise<EngineInfo[]>
    download: (id: string, version: string) => Promise<{ ok: boolean; path?: string; error?: string }>
    remove: (id: string, version: string) => Promise<boolean>
    catalog: () => Promise<{ version: string; revision: string }[]>
  }
  notifications: {
    list: () => Promise<Notification[]>
    markRead: (ids?: string[]) => Promise<boolean>
    clear: () => Promise<boolean>
  }
  fingerprint: {
    generate: (opts: { platform?: string; engine?: string; proxyId?: string }) => Promise<FingerprintConfig>
    platforms: () => Promise<{ id: string; label: string }[]>
    preview: (fp: FingerprintConfig) => Promise<FingerprintConfig>
  }
  onEvent: (handler: (event: any) => void) => () => void
  platform: string
}

declare global {
  interface Window {
    gpt: Api
  }
}

export const api: Api = window.gpt

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}
