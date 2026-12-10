/** Every IPC channel name in one place so main and preload cannot drift. */
export const IPC = {
  app: {
    stats: 'app:stats',
    settings: 'app:settings',
    settingsUpdate: 'app:settings:update',
    autoLaunch: 'app:autoLaunch',
    openPath: 'app:openPath',
    quit: 'app:quit',
    machineId: 'app:machineId',
    licenseVerify: 'app:license:verify',
    showItem: 'app:showItem'
  },
  profiles: {
    list: 'profiles:list',
    get: 'profiles:get',
    create: 'profiles:create',
    update: 'profiles:update',
    delete: 'profiles:delete',
    duplicate: 'profiles:duplicate',
    launch: 'profiles:launch',
    stop: 'profiles:stop',
    bulkLaunch: 'profiles:bulkLaunch',
    bulkStop: 'profiles:bulkStop',
    groups: 'profiles:groups',
    addGroup: 'profiles:addGroup',
    removeGroup: 'profiles:removeGroup',
    openFolder: 'profiles:openFolder',
    regenerate: 'profiles:regenerate',
    presets: 'profiles:presets',
    export: 'profiles:export',
    import: 'profiles:import'
  },
  history: {
    query: 'history:query',
    clear: 'history:clear',
    remove: 'history:remove',
    export: 'history:export',
    stats: 'history:stats'
  },
  proxies: {
    list: 'proxies:list',
    import: 'proxies:import',
    update: 'proxies:update',
    remove: 'proxies:remove',
    check: 'proxies:check',
    checkMany: 'proxies:checkMany',
    localIp: 'proxies:localIp'
  },
  extensions: {
    list: 'extensions:list',
    installUrl: 'extensions:installUrl',
    installLibrary: 'extensions:installLibrary',
    uninstall: 'extensions:uninstall',
    openStore: 'extensions:openStore'
  },
  engines: {
    list: 'engines:list',
    download: 'engines:download',
    remove: 'engines:remove',
    catalog: 'engines:catalog'
  },
  notifications: {
    list: 'notifications:list',
    markRead: 'notifications:markRead',
    clear: 'notifications:clear'
  },
  fingerprint: {
    generate: 'fingerprint:generate',
    platforms: 'fingerprint:platforms',
    preview: 'fingerprint:preview'
  },
  event: 'gpt:event'
} as const

export type InvokeChannel =
  | (typeof IPC.app)[keyof typeof IPC.app]
  | (typeof IPC.profiles)[keyof typeof IPC.profiles]
  | (typeof IPC.history)[keyof typeof IPC.history]
  | (typeof IPC.proxies)[keyof typeof IPC.proxies]
  | (typeof IPC.extensions)[keyof typeof IPC.extensions]
  | (typeof IPC.engines)[keyof typeof IPC.engines]
  | (typeof IPC.notifications)[keyof typeof IPC.notifications]
  | (typeof IPC.fingerprint)[keyof typeof IPC.fingerprint]

export interface IpcResult<T> {
  ok: boolean
  data?: T
  error?: string
}
