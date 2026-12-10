import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { spawn } from 'node:child_process'
import type { EngineId } from '@shared/types'
import { paths } from '../core/paths'
import { compareVersions } from './detect'

const CFT_API = 'https://googlechromelabs.github.io/chrome-for-testing'

export interface CftVersion {
  version: string
  revision: string
}

interface CftManifest {
  channels: Record<string, { version: string }>
  versions: { version: string }[]
}

let manifestCache: CftManifest | null = null
let manifestAt = 0

async function manifest(): Promise<CftManifest> {
  if (manifestCache && Date.now() - manifestAt < 5 * 60_000) return manifestCache
  const res = await fetch(`${CFT_API}/last-known-good-versions-with-downloads.json`, {
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new Error(`manifest HTTP ${res.status}`)
  const json = (await res.json()) as { channels: Record<string, { version: string }> }
  // build list from known-good-versions feed on demand; here we return channels
  manifestCache = {
    channels: json.channels,
    versions: Object.values(json.channels).map((c) => ({ version: c.version }))
  }
  manifestAt = Date.now()
  return manifestCache
}

export async function fetchKernelCatalog(): Promise<CftVersion[]> {
  const known = await manifest()
  try {
    const res = await fetch(`${CFT_API}/known-good-versions.json`, {
      signal: AbortSignal.timeout(20000)
    })
    if (res.ok) {
      const json = (await res.json()) as { versions: { version: string; revision: string }[] }
      // keep last ~40 stable versions (major bumps), dedupe by major
      const byMajor = new Map<string, CftVersion>()
      for (const v of json.versions) {
        if (!/^\d+\.\d+\.\d+\.\d+$/.test(v.version)) continue
        const major = v.version.split('.')[0]
        const existing = byMajor.get(major)
        if (!existing || compareVersions(v.version, existing.version) > 0) {
          byMajor.set(major, { version: v.version, revision: v.revision })
        }
      }
      const list = [...byMajor.values()].sort((a, b) => compareVersions(b.version, a.version))
      return list.slice(0, 24)
    }
  } catch {
    /* fall through */
  }
  return known.versions.map((v) => ({ version: v.version, revision: '' }))
}

function downloadUrl(version: string): string {
  const [major, build, patch, rev] = version.split('.')
  const base = `https://storage.googleapis.com/chrome-for-testing-public/${version}/win64`
  void major
  void build
  void patch
  void rev
  return `${base}/chrome-win64.zip`
}

function isBranded(id: EngineId): boolean {
  return id === 'brave' || id === 'edge' || id === 'opera'
}

let activeJob: { id: EngineId; version: string; cancelled: boolean } | null = null

export interface DownloadProgress {
  id: EngineId
  progress: number
  downloading: boolean
  error?: string
}

export async function downloadKernel(
  id: EngineId,
  version: string,
  onProgress: (p: DownloadProgress) => void
): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (activeJob) {
    return { ok: false, error: 'Another kernel download is already running' }
  }
  if (isBranded(id)) {
    return {
      ok: false,
      error: 'This browser must be installed from its official site. GPT Browser will detect it automatically.'
    }
  }

  activeJob = { id, version, cancelled: false }
  const target = paths.kernelDir(id, version)
  const zip = path.join(paths.cacheDir, `${id}-${version}.zip`)
  const tmpDir = path.join(paths.cacheDir, `${id}-${version}-x`)

  try {
    onProgress({ id, progress: 0, downloading: true })
    await fsp.mkdir(paths.cacheDir, { recursive: true })
    await fsp.mkdir(path.dirname(target), { recursive: true })

    const url = downloadUrl(version)
    const res = await fetch(url, { signal: AbortSignal.timeout(600_000) })
    if (!res.ok || !res.body) throw new Error(`download HTTP ${res.status}`)

    const total = Number(res.headers.get('content-length') ?? 0)
    let received = 0
    const body = Readable.fromWeb(res.body as any)
    body.on('data', (chunk: Buffer) => {
      received += chunk.length
      if (total) {
        onProgress({ id, progress: Math.min(0.95, received / total), downloading: true })
      }
    })

    await pipeline(body, fs.createWriteStream(zip))

    onProgress({ id, progress: 0.96, downloading: true })
    await fsp.rm(tmpDir, { recursive: true, force: true })
    await fsp.mkdir(tmpDir, { recursive: true })
    await extractZip(zip, tmpDir)

    // zip contains chrome-win64/ folder
    const inner = path.join(tmpDir, 'chrome-win64')
    const src = fs.existsSync(inner) ? inner : tmpDir
    await fsp.rm(target, { recursive: true, force: true })
    await fsp.rename(src, target)

    // verify
    if (!fs.existsSync(path.join(target, 'chrome.exe'))) {
      throw new Error('Extracted kernel is missing chrome.exe')
    }

    await fsp.rm(zip, { force: true }).catch(() => undefined)
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)

    onProgress({ id, progress: 1, downloading: false })
    return { ok: true, path: path.join(target, 'chrome.exe') }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    onProgress({ id, progress: 0, downloading: false, error: message })
    await fsp.rm(zip, { force: true }).catch(() => undefined)
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined)
    return { ok: false, error: message }
  } finally {
    activeJob = null
  }
}

async function extractZip(zip: string, dest: string): Promise<void> {
  // PowerShell Expand-Archive is present on all supported Windows builds
  await new Promise<void>((resolve, reject) => {
    const ps = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    let err = ''
    ps.stderr.on('data', (d) => (err += d.toString()))
    ps.on('error', reject)
    ps.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`unzip failed (${code}): ${err.slice(0, 300)}`))
    })
  })
}

export async function deleteKernel(id: EngineId, version: string): Promise<void> {
  const dir = paths.kernelDir(id, version)
  await fsp.rm(dir, { recursive: true, force: true })
}

export function kernelSize(id: EngineId, version: string): number {
  const dir = paths.kernelDir(id, version)
  let total = 0
  const walk = (d: string): void => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else {
        try {
          total += fs.statSync(p).size
        } catch {
          /* ignore */
        }
      }
    }
  }
  walk(dir)
  return total
}
