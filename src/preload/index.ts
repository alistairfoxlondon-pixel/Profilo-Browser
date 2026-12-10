import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'

type Unwrap<T> = T extends (...args: any[]) => Promise<infer R> ? R : never
type Res<T> = T extends { ok: true; data?: infer D } ? D : never

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = await ipcRenderer.invoke(channel, ...args)
  if (res && typeof res === 'object' && 'ok' in res) {
    if (!res.ok) throw new Error(res.error ?? 'Request failed')
    return res.data as T
  }
  return res as T
}

const api = {
  app: {
    stats: () => call(IPC.app.stats),
    settings: () => call(IPC.app.settings),
    updateSettings: (patch: unknown) => call(IPC.app.settingsUpdate, patch),
    openPath: (p: string) => call(IPC.app.openPath, p),
    showItem: (p: string) => call(IPC.app.showItem, p),
    machineId: () => call<string>(IPC.app.machineId),
    verifyLicense: (key: string) => call(IPC.app.licenseVerify, key)
  },
  profiles: {
    list: () => call(IPC.profiles.list),
    get: (id: string) => call(IPC.profiles.get, id),
    create: (input: unknown) => call(IPC.profiles.create, input),
    update: (id: string, patch: unknown) => call(IPC.profiles.update, id, patch),
    remove: (id: string) => call(IPC.profiles.delete, id),
    duplicate: (id: string) => call(IPC.profiles.duplicate, id),
    launch: (id: string, opts?: unknown) => call(IPC.profiles.launch, id, opts ?? {}),
    stop: (id: string) => call(IPC.profiles.stop, id),
    bulkLaunch: (ids: string[]) => call(IPC.profiles.bulkLaunch, ids),
    bulkStop: (ids: string[]) => call(IPC.profiles.bulkStop, ids),
    groups: () => call(IPC.profiles.groups),
    addGroup: (name: string) => call(IPC.profiles.addGroup, name),
    removeGroup: (id: string) => call(IPC.profiles.removeGroup, id),
    openFolder: (id: string) => call(IPC.profiles.openFolder, id),
    regenerate: (id: string, platform?: string) => call(IPC.profiles.regenerate, id, platform),
    presets: () => call(IPC.profiles.presets),
    exportProfiles: (ids?: string[]) => call(IPC.profiles.export, ids),
    importProfiles: () => call(IPC.profiles.import)
  },
  history: {
    query: (q: unknown) => call(IPC.history.query, q),
    clear: (profileId?: string) => call(IPC.history.clear, profileId),
    remove: (ids: string[]) => call(IPC.history.remove, ids),
    stats: () => call(IPC.history.stats),
    export: (q: unknown) => call(IPC.history.export, q)
  },
  proxies: {
    list: () => call(IPC.proxies.list),
    import: (text: string) => call(IPC.proxies.import, text),
    update: (id: string, patch: unknown) => call(IPC.proxies.update, id, patch),
    remove: (ids: string[]) => call(IPC.proxies.remove, ids),
    check: (id: string) => call(IPC.proxies.check, id),
    checkMany: (ids: string[]) => call(IPC.proxies.checkMany, ids),
    localIp: () => call(IPC.proxies.localIp)
  },
  extensions: {
    list: () => call(IPC.extensions.list),
    installUrl: (url: string) => call(IPC.extensions.installUrl, url),
    installLibrary: (slug: string, browser: 'chrome' | 'firefox') =>
      call(IPC.extensions.installLibrary, slug, browser),
    uninstall: (slug: string, browser: 'chrome' | 'firefox') =>
      call(IPC.extensions.uninstall, slug, browser),
    openStore: (url: string) => call(IPC.extensions.openStore, url)
  },
  engines: {
    list: () => call(IPC.engines.list),
    download: (id: string, version: string) => call(IPC.engines.download, id, version),
    remove: (id: string, version: string) => call(IPC.engines.remove, id, version),
    catalog: () => call(IPC.engines.catalog)
  },
  notifications: {
    list: () => call(IPC.notifications.list),
    markRead: (ids?: string[]) => call(IPC.notifications.markRead, ids),
    clear: () => call(IPC.notifications.clear)
  },
  fingerprint: {
    generate: (opts: unknown) => call(IPC.fingerprint.generate, opts),
    platforms: () => call(IPC.fingerprint.platforms),
    preview: (fp: unknown) => call(IPC.fingerprint.preview, fp)
  },
  onEvent: (handler: (event: unknown) => void) => {
    const listener = (_e: unknown, payload: unknown): void => handler(payload)
    ipcRenderer.on(IPC.event, listener as any)
    return () => ipcRenderer.removeListener(IPC.event, listener as any)
  },
  platform: process.platform
}

contextBridge.exposeInMainWorld('gpt', api)

export type GptApi = typeof api
