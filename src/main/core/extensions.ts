import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Extension } from '@shared/types'
import { paths } from './paths'
import { logMain } from './logger'
import { EXTENSION_LIBRARY } from './extension-library'

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

interface ExtensionDb {
  installed: Extension[]
}

export class ExtensionService {
  private cache: ExtensionDb = { installed: [] }
  private readonly dbFile: string

  constructor() {
    this.dbFile = path.join(paths.db, 'extensions.json')
  }

  async init(): Promise<void> {
    await fsp.mkdir(paths.db, { recursive: true })
    try {
      const raw = await fsp.readFile(this.dbFile, 'utf8')
      this.cache = JSON.parse(raw) as ExtensionDb
    } catch {
      this.cache = { installed: [] }
    }
    // verify installed extension folders still exist
    this.cache.installed = this.cache.installed.filter((e) => {
      if (!e.filePath) return false
      return fs.existsSync(path.join(e.filePath, 'manifest.json'))
    })
    await this.persist()
  }

  private async persist(): Promise<void> {
    await fsp.writeFile(this.dbFile, JSON.stringify(this.cache, null, 2), 'utf8')
  }

  /** Library + installed, merged into one list for the UI. */
  list(): Extension[] {
    const merged: Extension[] = []
    for (const lib of EXTENSION_LIBRARY) {
      const installed = this.cache.installed.find((i) => i.slug === lib.slug && i.browser === lib.browser)
      merged.push({
        ...lib,
        installed: !!installed,
        version: installed?.version,
        installedAt: installed?.installedAt,
        filePath: installed?.filePath,
        scope: installed?.scope ?? 'global'
      } as Extension)
    }
    // include manually added, not in library
    for (const inst of this.cache.installed) {
      if (merged.some((m) => m.slug === inst.slug && m.browser === inst.browser)) continue
      merged.push(inst)
    }
    return merged
  }

  isInstalled(slug: string, browser: string): boolean {
    return this.cache.installed.some((i) => i.slug === slug && i.browser === browser)
  }

  /** Extract a Chrome Web Store id from a full URL. */
  static parseChromeUrl(input: string): string | null {
    const trimmed = input.trim()
    // raw 32 char a-p id
    if (/^[a-p]{32}$/.test(trimmed)) return trimmed
    const m = trimmed.match(/detail\/(?:[^/]+\/)?([a-p]{32})/) ?? trimmed.match(/[?&]id=([a-p]{32})/)
    return m ? m[1] : null
  }

  /** Extract a Firefox add-on slug from an AMO URL. */
  static parseFirefoxUrl(input: string): string | null {
    const trimmed = input.trim()
    const m = trimmed.match(/addons\.mozilla\.org\/[a-zA-Z-]+\/firefox\/addon\/([^/?#]+)/)
    if (m) return m[1]
    if (/^[a-zA-Z0-9-_@.]+$/.test(trimmed) && trimmed.length <= 120) return trimmed
    return null
  }

  async installFromUrl(input: string): Promise<Extension> {
    const chromeId = ExtensionService.parseChromeUrl(input)
    if (chromeId) return this.installChrome(chromeId, 'global')

    const ffSlug = ExtensionService.parseFirefoxUrl(input)
    if (ffSlug) return this.installFirefox(ffSlug, 'global')

    throw new Error('Unrecognised extension URL. Paste a Chrome Web Store or Firefox Add-ons link.')
  }

  async installChrome(chromeId: string, scope: 'global' | string): Promise<Extension> {
    const dest = path.join(paths.extensionsDir, `crx_${chromeId}`)
    if (fs.existsSync(path.join(dest, 'manifest.json'))) {
      return this.recordInstalled(chromeId, 'chrome', dest, scope)
    }

    const url = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=131.0.0.0&acceptformat=crx3&x=id%3D${chromeId}%26uc`
    const res = await fetch(url, {
      headers: { 'User-Agent': CHROME_UA },
      signal: AbortSignal.timeout(60000),
      redirect: 'follow'
    })
    if (!res.ok) throw new Error(`Chrome Web Store returned ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length < 100) throw new Error('Extension download returned no data')

    await this.extractCrx(buf, dest)

    if (!fs.existsSync(path.join(dest, 'manifest.json'))) {
      throw new Error('Extension package has no manifest - it may be paid or geo-restricted')
    }
    return this.recordInstalled(chromeId, 'chrome', dest, scope)
  }

  /** CRX3 header: "Cr24", version, then header length (4 bytes) then zip payload. */
  private async extractCrx(buf: Buffer, dest: string): Promise<void> {
    let zipBuf: Buffer
    if (buf.subarray(0, 4).toString('ascii') === 'Cr24') {
      const version = buf.readUInt32LE(4)
      let offset: number
      if (version === 2) {
        const pubKeyLen = buf.readUInt32LE(8)
        const sigLen = buf.readUInt32LE(12)
        offset = 16 + pubKeyLen + sigLen
      } else {
        const headerLen = buf.readUInt32LE(8)
        offset = 12 + headerLen
      }
      zipBuf = buf.subarray(offset)
    } else {
      zipBuf = buf
    }

    await fsp.rm(dest, { recursive: true, force: true })
    await fsp.mkdir(dest, { recursive: true })

    const AdmZip = (await import('adm-zip')).default
    const zip = new AdmZip(zipBuf)
    zip.extractAllTo(dest, true)
  }

  async installFirefox(slug: string, scope: 'global' | string): Promise<Extension> {
    const destId = `amo_${createHash('sha1').update(slug).digest('hex').slice(0, 12)}`
    const dest = path.join(paths.extensionsDir, destId)
    if (!fs.existsSync(path.join(dest, 'manifest.json'))) {
      const infoRes = await fetch(`https://addons.mozilla.org/api/v5/addons/addon/${encodeURIComponent(slug)}/`, {
        headers: { 'User-Agent': CHROME_UA },
        signal: AbortSignal.timeout(30000)
      })
      if (!infoRes.ok) throw new Error(`Firefox Add-ons lookup failed (${infoRes.status})`)
      const info = (await infoRes.json()) as any
      const xpiUrl: string | undefined = info?.current_version?.file?.url
      if (!xpiUrl) throw new Error('No downloadable XPI for this add-on')
      const xpiRes = await fetch(xpiUrl, { signal: AbortSignal.timeout(60000) })
      if (!xpiRes.ok) throw new Error(`XPI download failed (${xpiRes.status})`)
      const buf = Buffer.from(await xpiRes.arrayBuffer())
      await fsp.rm(dest, { recursive: true, force: true })
      await fsp.mkdir(dest, { recursive: true })
      const AdmZip = (await import('adm-zip')).default
      new AdmZip(buf).extractAllTo(dest, true)
    }

    const manifest = await this.readManifest(dest)
    const extension: Extension = {
      id: destId,
      name: String(manifest?.name ?? slug),
      description: '',
      browser: 'firefox',
      storeUrl: `https://addons.mozilla.org/firefox/addon/${slug}`,
      slug,
      category: 'Other',
      installed: true,
      version: String(manifest?.version ?? '1.0'),
      installedAt: Date.now(),
      scope,
      filePath: dest
    }
    this.cache.installed = this.cache.installed.filter((i) => !(i.slug === slug && i.browser === 'firefox'))
    this.cache.installed.push(extension)
    await this.persist()
    return extension
  }

  private async recordInstalled(
    chromeId: string,
    browser: 'chrome' | 'firefox',
    dir: string,
    scope: 'global' | string
  ): Promise<Extension> {
    const manifest = await this.readManifest(dir)
    const libEntry = EXTENSION_LIBRARY.find((l) => l.slug === chromeId)
    const extension: Extension = {
      id: `crx_${chromeId}`,
      name: String(libEntry?.name ?? manifest?.name ?? chromeId),
      description: String(libEntry?.description ?? manifest?.description ?? ''),
      browser,
      storeUrl: libEntry?.storeUrl ?? `https://chromewebstore.google.com/detail/${chromeId}`,
      slug: chromeId,
      category: libEntry?.category ?? 'Other',
      iconUrl: libEntry?.iconUrl,
      installed: true,
      version: String(manifest?.version ?? '1.0'),
      installedAt: Date.now(),
      scope,
      filePath: dir
    }
    this.cache.installed = this.cache.installed.filter((i) => !(i.slug === chromeId && i.browser === browser))
    this.cache.installed.push(extension)
    await this.persist()
    return extension
  }

  private async readManifest(dir: string): Promise<any | null> {
    try {
      const raw = await fsp.readFile(path.join(dir, 'manifest.json'), 'utf8')
      return JSON.parse(raw)
    } catch {
      return null
    }
  }

  async uninstall(slug: string, browser: 'chrome' | 'firefox'): Promise<void> {
    const entry = this.cache.installed.find((i) => i.slug === slug && i.browser === browser)
    this.cache.installed = this.cache.installed.filter((i) => !(i.slug === slug && i.browser === browser))
    await this.persist()
    if (entry?.filePath) {
      await fsp.rm(entry.filePath, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /** Folder ids that should be passed to --load-extension for a profile. */
  resolveLoadDirs(extensionIds: string[]): string[] {
    const out: string[] = []
    for (const eid of extensionIds) {
      const inst = this.cache.installed.find((i) => i.id === eid || i.slug === eid)
      if (inst?.filePath && fs.existsSync(path.join(inst.filePath, 'manifest.json'))) {
        out.push(inst.filePath)
      }
    }
    return out
  }

  installedCount(): number {
    return this.cache.installed.length
  }

  async flush(): Promise<void> {
    await this.persist().catch((err) => logMain('extensions', String(err)))
  }
}
