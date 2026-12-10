import { app, BrowserWindow, ipcMain, shell, dialog, Menu, nativeTheme, clipboard } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { IPC, type IpcResult } from '@shared/ipc'
import type { AppSettings, EngineId, PlatformId } from '@shared/types'
import { paths } from './core/paths'
import { logMain, logError } from './core/logger'
import { initServices, getServices, shutdownServices } from './services'
import { detectEngines, listKernelVersions, engineName, resolveEngineVersion } from './engine/detect'
import { downloadKernel, deleteKernel, fetchKernelCatalog, kernelSize } from './engine/download'
import { checkProxy, detectLocalIp, geoForIp } from './net/checker'
import {
  generateFingerprint,
  normalizeFingerprint,
  PLATFORM_OPTIONS,
  hostBaseline,
  alignUserAgentToKernel
} from './fingerprint/generator'
import { verifyLicense, machineId } from './core/license'
import { shortId } from '@shared/ids'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const isDev = !app.isPackaged

let mainWindow: BrowserWindow | null = null
let shuttingDown = false

// Linux/Windows GPU safety: never crash on odd drivers
app.disableHardwareAcceleration = app.disableHardwareAcceleration

function emit(event: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC.event, event)
  }
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data }
}
function fail(error: unknown): IpcResult<never> {
  const message = error instanceof Error ? error.message : String(error)
  return { ok: false, error: message }
}

/** Wrap every handler so a thrown error never crashes the app or hangs the renderer. */
function handle<T>(channel: string, fn: (...args: any[]) => Promise<T> | T): void {
  ipcMain.handle(channel, async (_e, ...args: any[]) => {
    try {
      return ok(await fn(...args))
    } catch (err) {
      logError('ipc', `${channel}: ${err instanceof Error ? err.stack : String(err)}`)
      return fail(err)
    }
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: '#08090c',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#08090c',
      symbolColor: '#8b8f9c',
      height: 44
    },
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // external links always go to the system browser, never inside the shell
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function buildMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        { label: 'New Profile', accelerator: 'CmdOrCtrl+N', click: () => emit({ type: 'menu:new-profile' }) },
        { type: 'separator' },
        { label: 'Open Data Folder', click: () => void shell.openPath(paths.root) },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Documentation', click: () => void shell.openExternal('https://github.com') },
        { label: 'About GPT Browser', click: () => emit({ type: 'menu:about' }) }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function registerIpc(): void {
  /* ---------------- app ---------------- */
  handle(IPC.app.stats, async () => {
    const s = getServices()
    const profiles = s.profiles.list()
    const historyStats = s.history.stats()
    return {
      profileCount: profiles.length,
      runningCount: s.launcher.list().length,
      extensionCount: s.extensions.installedCount(),
      proxyCount: s.proxies.list().length,
      proxyHealthy: s.proxies.list().filter((p) => p.status === 'ok').length,
      historyCount: historyStats.total,
      hiddenCount: historyStats.hidden
    }
  })

  handle(IPC.app.settings, () => getServices().settings.get())

  handle(IPC.app.settingsUpdate, async (patch: Partial<AppSettings>) => {
    const s = getServices()
    const next = await s.settings.update(patch)
    if (typeof patch.proxyMonitorInterval === 'number') s.monitor.setInterval_(patch.proxyMonitorInterval)
    if (patch.proxyMonitorEnabled === true) s.monitor.start()
    if (patch.proxyMonitorEnabled === false) s.monitor.stop()
    if (typeof patch.historyRetentionDays === 'number') {
      // applied on next sweep
    }
    return next
  })

  handle(IPC.app.openPath, async (target: string) => {
    const resolved = path.resolve(target)
    if (!resolved.startsWith(paths.root) && !fs.existsSync(resolved)) {
      throw new Error('Path is outside the app data directory')
    }
    return shell.openPath(resolved)
  })

  handle(IPC.app.showItem, (target: string) => {
    shell.showItemInFolder(target)
    return true
  })

  handle(IPC.app.machineId, () => machineId())

  handle(IPC.app.licenseVerify, async (key: string) => {
    const info = verifyLicense(key)
    await getServices().settings.update({ licenseKey: key, licenseTier: info.tier, licenseValid: info.valid })
    emit({ type: 'app:ready' })
    return info
  })

  /* ---------------- profiles ---------------- */
  handle(IPC.profiles.list, () => getServices().profiles.list())

  handle(IPC.profiles.get, (id: string) => {
    const p = getServices().profiles.get(id)
    if (!p) throw new Error('Profile not found')
    return p
  })

  handle(IPC.profiles.create, async (input: any) => {
    const s = getServices()
    const profile = await s.profiles.create(input)
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return profile
  })

  handle(IPC.profiles.update, async (id: string, patch: any) => {
    const s = getServices()
    const profile = await s.profiles.update(id, patch)
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return profile
  })

  handle(IPC.profiles.delete, async (id: string) => {
    const s = getServices()
    if (s.launcher.isRunning(id)) throw new Error('Stop the profile before deleting it')
    await s.profiles.delete(id)
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return true
  })

  handle(IPC.profiles.duplicate, async (id: string) => {
    const s = getServices()
    const copy = await s.profiles.duplicate(id)
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return copy
  })

  handle(IPC.profiles.launch, async (id: string, opts: { urls?: string[]; headless?: boolean } = {}) => {
    const s = getServices()
    const profile = s.profiles.get(id)
    if (!profile) throw new Error('Profile not found')
    if (s.launcher.isRunning(id)) return { ok: true, pid: s.launcher.get(id)?.proc.pid }

    await s.profiles.setStatus(id, 'starting')
    emit({ type: 'profile:status', payload: { profileId: id, status: 'starting' } })

    try {
      let proxy = null
      let timezone = profile.fingerprint.timezone

      // Timezone must agree with the *actual* exit IP. With no proxy that is this
      // machine, so resolve its real location instead of trusting a stored value -
      // a mismatch here is one of the loudest fingerprint signals there is.
      if (!profile.proxyId) {
        try {
          const ip = await detectLocalIp()
          if (ip) {
            const geo = await geoForIp(ip)
            if (geo?.tz) timezone = geo.tz
          }
        } catch {
          /* offline: keep the stored zone */
        }
      }

      if (profile.proxyId) {
        proxy = s.proxies.get(profile.proxyId) ?? null
        if (proxy) {
          // refresh geo snapshot so timezone follows the current exit ip
          const result = await checkProxy(proxy).catch(() => null)
          if (result?.ok) {
            const updated = await s.proxies.update(proxy.id, {
              status: 'ok',
              exitIp: result.ip,
              country: result.country,
              countryCode: result.countryCode,
              city: result.city,
              region: result.region,
              timezone: result.timezone,
              isp: result.isp,
              score: result.score,
              latencyMs: result.latencyMs,
              lastCheckedAt: Date.now()
            })
            if (updated) proxy = updated
            if (result.timezone) timezone = result.timezone
          }
          if (!result?.ok) {
            const fb = proxy.timezone
            if (fb) timezone = fb
          }
          emit({ type: 'proxies:changed', payload: s.proxies.list() })
        }
      }

      // Advertised UA / client hints must match the kernel that is really running.
      const kernelVer = resolveEngineVersion(profile.engine, profile.kernelVersion)
      if (kernelVer) {
        profile.fingerprint = alignUserAgentToKernel({ ...profile.fingerprint, timezone }, kernelVer)
      }

      const inst = await s.launcher.launch(profile, proxy, { urls: opts.urls, headless: opts.headless, timezone })
      await s.profiles.setStatus(id, 'running', {
        runtime: {
          pid: inst.proc.pid ?? 0,
          cdpPort: inst.cdpPort,
          startedAt: inst.startedAt,
          exitIp: proxy?.exitIp,
          timezone,
          lastIp: proxy?.exitIp
        },
        lastError: undefined
      })
      await s.profiles.markUsed(id)
      emit({
        type: 'profile:status',
        payload: {
          profileId: id,
          status: 'running',
          runtime: {
            pid: inst.proc.pid ?? 0,
            cdpPort: inst.cdpPort,
            startedAt: inst.startedAt,
            exitIp: proxy?.exitIp,
            timezone,
            lastIp: proxy?.exitIp
          }
        }
      })
      emit({ type: 'profiles:changed', payload: s.profiles.list() })
      return { ok: true, pid: inst.proc.pid, cdpPort: inst.cdpPort }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      await s.profiles.setStatus(id, 'error', { lastError: message })
      emit({ type: 'profile:status', payload: { profileId: id, status: 'error', error: message } })
      emit({ type: 'profiles:changed', payload: s.profiles.list() })
      throw new Error(message)
    }
  })

  handle(IPC.profiles.stop, async (id: string) => {
    const s = getServices()
    await s.profiles.setStatus(id, 'stopping')
    emit({ type: 'profile:status', payload: { profileId: id, status: 'stopping' } })
    await s.launcher.stop(id)
    await s.profiles.setStatus(id, 'idle', { runtime: undefined })
    emit({ type: 'profile:status', payload: { profileId: id, status: 'idle' } })
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return true
  })

  handle(IPC.profiles.bulkLaunch, async (ids: string[]) => {
    const s = getServices()
    const results: { id: string; ok: boolean; error?: string }[] = []
    for (const id of ids) {
      try {
        await (ipcMain as any) // no-op to keep types simple
        const profile = s.profiles.get(id)
        if (!profile || s.launcher.isRunning(id)) {
          results.push({ id, ok: false, error: 'Already running or missing' })
          continue
        }
        // stagger launches to avoid CPU spikes
        await new Promise((r) => setTimeout(r, 900))
        await s.profiles.setStatus(id, 'starting')
        emit({ type: 'profile:status', payload: { profileId: id, status: 'starting' } })
        let proxy = profile.proxyId ? s.proxies.get(profile.proxyId) ?? null : null
        const inst = await s.launcher.launch(profile, proxy, {})
        await s.profiles.setStatus(id, 'running', {
          runtime: { pid: inst.proc.pid ?? 0, cdpPort: inst.cdpPort, startedAt: inst.startedAt }
        })
        emit({ type: 'profile:status', payload: { profileId: id, status: 'running' } })
        results.push({ id, ok: true })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        await s.profiles.setStatus(id, 'error', { lastError: message })
        emit({ type: 'profile:status', payload: { profileId: id, status: 'error', error: message } })
        results.push({ id, ok: false, error: message })
      }
    }
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return results
  })

  handle(IPC.profiles.bulkStop, async (ids: string[]) => {
    const s = getServices()
    await Promise.all(ids.map((id) => s.launcher.stop(id).catch(() => undefined)))
    await s.profiles.bulkStatus('idle', ids)
    for (const id of ids) emit({ type: 'profile:status', payload: { profileId: id, status: 'idle' } })
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return true
  })

  handle(IPC.profiles.groups, () => getServices().profiles.groups())

  handle(IPC.profiles.addGroup, async (name: string) => {
    const g = await getServices().profiles.addGroup(name)
    emit({ type: 'profiles:changed', payload: getServices().profiles.list() })
    return g
  })

  handle(IPC.profiles.removeGroup, async (id: string) => {
    await getServices().profiles.removeGroup(id)
    emit({ type: 'profiles:changed', payload: getServices().profiles.list() })
    return true
  })

  handle(IPC.profiles.openFolder, async (id: string) => {
    const dir = paths.profileDir(id)
    fs.mkdirSync(dir, { recursive: true })
    return shell.openPath(dir)
  })

  handle(IPC.profiles.regenerate, async (id: string, platform?: PlatformId) => {
    const s = getServices()
    const profile = s.profiles.get(id)
    if (!profile) throw new Error('Profile not found')
    const proxy = profile.proxyId ? s.proxies.get(profile.proxyId) : null
    const fp = generateFingerprint({
      platform: platform ?? profile.fingerprint.platform,
      engine: profile.engine,
      country: proxy?.countryCode,
      baseline: hostBaseline(),
      matchHost: (platform ?? profile.fingerprint.platform) === hostBaseline().platform
    })
    if (proxy?.timezone) fp.timezone = proxy.timezone
    const updated = await s.profiles.update(id, { fingerprint: normalizeFingerprint(fp) })
    emit({ type: 'profiles:changed', payload: s.profiles.list() })
    return updated
  })

  handle(IPC.profiles.presets, () => ({
    platforms: PLATFORM_OPTIONS,
    baseline: hostBaseline()
  }))

  handle(IPC.profiles.export, async (ids?: string[]) => {
    const s = getServices()
    const data = s.profiles.exportProfiles(ids)
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export profiles',
      defaultPath: path.join(app.getPath('documents'), `gptbrowser-profiles-${Date.now()}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (canceled || !filePath) return { saved: false }
    await fs.promises.writeFile(filePath, JSON.stringify({ version: 1, profiles: data }, null, 2), 'utf8')
    return { saved: true, filePath, count: data.length }
  })

  handle(IPC.profiles.import, async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Import profiles',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (canceled || !filePaths.length) return { imported: 0, skipped: 0 }
    const raw = await fs.promises.readFile(filePaths[0], 'utf8')
    const result = await getServices().profiles.importProfiles(JSON.parse(raw))
    emit({ type: 'profiles:changed', payload: getServices().profiles.list() })
    return result
  })

  /* ---------------- history ---------------- */
  handle(IPC.history.query, (q: any) => getServices().history.query(q ?? {}))

  handle(IPC.history.clear, async (profileId?: string) => {
    await getServices().history.clear(profileId)
    return true
  })

  handle(IPC.history.remove, async (ids: string[]) => {
    await getServices().history.remove(ids)
    return true
  })

  handle(IPC.history.stats, () => getServices().history.stats())

  handle(IPC.history.export, async (q: any) => {
    const page = getServices().history.query({ ...q, limit: 100000, offset: 0 })
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export history',
      defaultPath: path.join(app.getPath('documents'), `gptbrowser-history-${Date.now()}.csv`),
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    if (canceled || !filePath) return { saved: false }
    const esc = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`
    const header = 'profile,visited_at,hidden,url,status,type,referrer\n'
    const rows = page.items
      .map((e) =>
        [
          esc(e.profileName),
          esc(new Date(e.visitedAt).toISOString()),
          esc(e.hidden ? 'hidden' : 'visible'),
          esc(e.url),
          esc(e.status ?? ''),
          esc(e.resourceType ?? ''),
          esc(e.referrer ?? '')
        ].join(',')
      )
      .join('\n')
    await fs.promises.writeFile(filePath, header + rows, 'utf8')
    return { saved: true, filePath, count: page.items.length }
  })

  /* ---------------- proxies ---------------- */
  handle(IPC.proxies.list, () => getServices().proxies.list())

  handle(IPC.proxies.import, async (text: string) => {
    const s = getServices()
    const result = await s.proxies.bulkImport(text)
    emit({ type: 'proxies:changed', payload: s.proxies.list() })
    return result
  })

  handle(IPC.proxies.update, async (id: string, patch: any) => {
    const s = getServices()
    const p = await s.proxies.update(id, patch)
    emit({ type: 'proxies:changed', payload: s.proxies.list() })
    return p
  })

  handle(IPC.proxies.remove, async (ids: string[]) => {
    const s = getServices()
    await s.proxies.remove(ids)
    emit({ type: 'proxies:changed', payload: s.proxies.list() })
    return true
  })

  handle(IPC.proxies.check, async (id: string) => {
    const s = getServices()
    const result = await s.proxies.check(id)
    emit({ type: 'proxies:changed', payload: s.proxies.list() })
    return result
  })

  handle(IPC.proxies.checkMany, async (ids: string[]) => {
    const s = getServices()
    const result = await s.proxies.checkMany(ids, 5)
    emit({ type: 'proxies:changed', payload: s.proxies.list() })
    return result
  })

  handle(IPC.proxies.localIp, async () => {
    const ip = await detectLocalIp()
    return { ip }
  })

  /* ---------------- extensions ---------------- */
  handle(IPC.extensions.list, () => getServices().extensions.list())

  handle(IPC.extensions.installUrl, async (url: string) => {
    const s = getServices()
    const ext = await s.extensions.installFromUrl(url)
    emit({ type: 'extensions:changed', payload: s.extensions.list() })
    return ext
  })

  handle(IPC.extensions.installLibrary, async (slug: string, browser: 'chrome' | 'firefox') => {
    const s = getServices()
    const ext =
      browser === 'chrome'
        ? await s.extensions.installChrome(slug, 'global')
        : await s.extensions.installFirefox(slug, 'global')
    emit({ type: 'extensions:changed', payload: s.extensions.list() })
    return ext
  })

  handle(IPC.extensions.uninstall, async (slug: string, browser: 'chrome' | 'firefox') => {
    const s = getServices()
    await s.extensions.uninstall(slug, browser)
    emit({ type: 'extensions:changed', payload: s.extensions.list() })
    return true
  })

  handle(IPC.extensions.openStore, async (url: string) => {
    if (!/^https:\/\/(chromewebstore\.google\.com|addons\.mozilla\.org)\//.test(url)) {
      throw new Error('Unsupported store URL')
    }
    await shell.openExternal(url)
    return true
  })

  /* ---------------- engines ---------------- */
  handle(IPC.engines.list, async () => {
    const engines = await detectEngines()
    return engines.map((e) => ({ ...e, kernelVersions: listKernelVersions(e.id) }))
  })

  handle(IPC.engines.download, async (id: EngineId, version: string) => {
    const result = await downloadKernel(id, version, (p) => {
      emit({ type: 'engine:progress', payload: p })
    })
    if (result.ok) emit({ type: 'engines:changed', payload: await detectEngines() })
    return result
  })

  handle(IPC.engines.remove, async (id: EngineId, version: string) => {
    await deleteKernel(id, version)
    emit({ type: 'engines:changed', payload: await detectEngines() })
    return true
  })

  handle(IPC.engines.catalog, async () => {
    const catalog = await fetchKernelCatalog()
    return catalog
  })

  /* ---------------- notifications ---------------- */
  handle(IPC.notifications.list, () => getServices().notifications.list())

  handle(IPC.notifications.markRead, (ids?: string[]) => {
    getServices().notifications.markRead(ids)
    return true
  })

  handle(IPC.notifications.clear, () => {
    getServices().notifications.clear()
    return true
  })

  /* ---------------- fingerprint ---------------- */
  handle(IPC.fingerprint.generate, (opts: any) => {
    const proxy = opts.proxyId ? getServices().proxies.get(opts.proxyId) : null
    return generateFingerprint({
      platform: opts.platform ?? 'windows',
      engine: opts.engine ?? 'joe',
      country: proxy?.countryCode ?? opts.country,
      baseline: hostBaseline(),
      matchHost: false
    })
  })

  handle(IPC.fingerprint.platforms, () => PLATFORM_OPTIONS)

  handle(IPC.fingerprint.preview, (fp: any) => normalizeFingerprint(fp))
}

/* ------------------------------------------------------------------ */

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    paths.ensure()
    logMain('app', `starting GPT Browser ${app.getVersion()} on ${process.platform}`)

    try {
      await initServices(emit)
    } catch (err) {
      logError('app', `service init failed: ${err}`)
      dialog.showErrorBox('GPT Browser failed to start', String(err))
      app.quit()
      return
    }

    nativeTheme.themeSource = 'dark'
    registerIpc()
    buildMenu()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', (e) => {
    if (shuttingDown) return
    e.preventDefault()
    shuttingDown = true
    logMain('app', 'shutting down')
    void shutdownServices()
      .catch((err) => logError('shutdown', err))
      .finally(() => {
        app.exit(0)
      })
  })

  process.on('uncaughtException', (err) => {
    logError('uncaught', err)
  })
  process.on('unhandledRejection', (reason) => {
    logError('unhandledRejection', reason)
  })
}
