import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { EngineId, EngineInfo } from '@shared/types'
import { paths } from '../core/paths'

const exec = promisify(execFile)

const LOCAL = process.env.LOCALAPPDATA ?? ''
const PF = process.env.ProgramFiles ?? 'C:\\Program Files'
const PF86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'

interface Candidate {
  id: EngineId
  name: string
  paths: string[]
  accent: string
  supportsCDP: boolean
  builtin: boolean
}

const CANDIDATES: Candidate[] = [
  {
    id: 'joe',
    name: 'Joe Browser',
    paths: [],
    accent: '#7c6cff',
    supportsCDP: true,
    builtin: true
  },
  {
    id: 'chrome',
    name: 'Google Chrome',
    accent: '#4285F4',
    supportsCDP: true,
    builtin: false,
    paths: [
      path.join(PF, 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(PF86, 'Google\\Chrome\\Application\\chrome.exe'),
      path.join(LOCAL, 'Google\\Chrome\\Application\\chrome.exe')
    ]
  },
  {
    id: 'chromium',
    name: 'Chromium',
    accent: '#8AB4F8',
    supportsCDP: true,
    builtin: false,
    paths: [
      path.join(LOCAL, 'Chromium\\Application\\chrome.exe'),
      path.join(PF, 'Chromium\\Application\\chrome.exe'),
      path.join(PF86, 'Chromium\\Application\\chrome.exe')
    ]
  },
  {
    id: 'brave',
    name: 'Brave',
    accent: '#FB542B',
    supportsCDP: true,
    builtin: false,
    paths: [
      path.join(PF, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(PF86, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'),
      path.join(LOCAL, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe')
    ]
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    accent: '#0EA5E9',
    supportsCDP: true,
    builtin: false,
    paths: [
      path.join(PF86, 'Microsoft\\Edge\\Application\\msedge.exe'),
      path.join(PF, 'Microsoft\\Edge\\Application\\msedge.exe')
    ]
  },
  {
    id: 'opera',
    name: 'Opera',
    accent: '#FF1B2D',
    supportsCDP: true,
    builtin: false,
    paths: [
      path.join(LOCAL, 'Programs\\Opera\\launcher.exe'),
      path.join(LOCAL, 'Programs\\Opera\\opera.exe'),
      path.join(PF, 'Opera\\launcher.exe'),
      path.join(PF86, 'Opera\\launcher.exe')
    ]
  },
  {
    id: 'firefox',
    name: 'Mozilla Firefox',
    accent: '#FF7139',
    supportsCDP: false,
    builtin: false,
    paths: [
      path.join(PF, 'Mozilla Firefox\\firefox.exe'),
      path.join(PF86, 'Mozilla Firefox\\firefox.exe')
    ]
  }
]

async function fileVersion(exe: string): Promise<string | undefined> {
  try {
    const ps = `(Get-Item -LiteralPath '${exe.replace(/'/g, "''")}').VersionInfo.ProductVersion`
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      timeout: 6000,
      windowsHide: true
    })
    const v = stdout.trim()
    return v || undefined
  } catch {
    return undefined
  }
}

function findLocalKernel(id: EngineId): { path: string; version: string } | null {
  const base = path.join(paths.kernelsDir, id)
  if (!fs.existsSync(base)) return null
  const versions = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => compareVersions(b, a))
  for (const v of versions) {
    const exe = path.join(base, v, 'chrome.exe')
    if (fs.existsSync(exe)) return { path: exe, version: v }
  }
  return null
}

/** Version of the binary that will actually be launched for this engine. */
export function resolveEngineVersion(id: EngineId, preferredVersion?: string): string | undefined {
  if (preferredVersion) {
    const direct = path.join(paths.kernelsDir, id, preferredVersion, 'chrome.exe')
    if (fs.existsSync(direct)) return preferredVersion
  }
  const local = findLocalKernel(id)
  return local?.version
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.\-]/).map((n) => parseInt(n, 10) || 0)
  const pb = b.split(/[.\-]/).map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

export async function detectEngines(): Promise<EngineInfo[]> {
  const out: EngineInfo[] = []
  for (const c of CANDIDATES) {
    const local = findLocalKernel(c.id)
    if (c.id === 'joe' || c.id === 'chromium') {
      if (local) {
        out.push({
          id: c.id,
          name: c.name,
          path: local.path,
          installed: true,
          version: local.version,
          downloadable: true,
          builtin: c.builtin,
          supportsCDP: c.supportsCDP,
          accent: c.accent,
          kernelVersions: listKernelVersions(c.id)
        })
      } else {
        out.push({
          id: c.id,
          name: c.name,
          installed: false,
          downloadable: true,
          builtin: c.builtin,
          supportsCDP: c.supportsCDP,
          accent: c.accent,
          kernelVersions: listKernelVersions(c.id)
        })
      }
      continue
    }

    let found: string | undefined
    for (const p of c.paths) {
      if (fs.existsSync(p)) {
        found = p
        break
      }
    }
    if (found) {
      const version = await fileVersion(found)
      out.push({
        id: c.id,
        name: c.name,
        path: found,
        installed: true,
        version,
        downloadable: false,
        builtin: false,
        supportsCDP: c.supportsCDP,
        accent: c.accent
      })
    } else {
      out.push({
        id: c.id,
        name: c.name,
        installed: false,
        downloadable: c.id !== 'firefox',
        builtin: false,
        supportsCDP: c.supportsCDP,
        accent: c.accent
      })
    }
  }
  return out
}

export function listKernelVersions(id: EngineId): string[] {
  const base = path.join(paths.kernelsDir, id)
  if (!fs.existsSync(base)) return []
  try {
    return fs
      .readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .filter((v) => fs.existsSync(path.join(base, v, 'chrome.exe')))
      .sort((a, b) => compareVersions(b, a))
  } catch {
    return []
  }
}

export function resolveEngineBinary(id: EngineId, preferredVersion?: string): string | null {
  if (preferredVersion) {
    const direct = path.join(paths.kernelsDir, id, preferredVersion, 'chrome.exe')
    if (fs.existsSync(direct)) return direct
  }
  const local = findLocalKernel(id)
  if (local) return local.path
  const cand = CANDIDATES.find((c) => c.id === id)
  if (!cand) return null
  for (const p of cand.paths) {
    if (fs.existsSync(p)) return p
  }
  return null
}

export function engineName(id: EngineId): string {
  return CANDIDATES.find((c) => c.id === id)?.name ?? id
}

export function supportsCDP(id: EngineId): boolean {
  return CANDIDATES.find((c) => c.id === id)?.supportsCDP ?? false
}
