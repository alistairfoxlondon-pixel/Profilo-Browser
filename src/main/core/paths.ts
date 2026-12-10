import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'

// An explicit root lets tests and power users keep isolated data sets without
// touching the real profile store.
let rootOverride: string | null = process.env.GPT_BROWSER_DATA?.trim() || null

export function setDataRoot(dir: string): void {
  rootOverride = dir
}

export function dataRoot(): string {
  const base = rootOverride ?? app.getPath('userData')
  const dir = path.join(base, 'GPTBrowser')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export const paths = {
  get root(): string {
    return dataRoot()
  },
  get db(): string {
    return path.join(dataRoot(), 'db')
  },
  get profilesDir(): string {
    return path.join(dataRoot(), 'profiles')
  },
  get kernelsDir(): string {
    return path.join(dataRoot(), 'kernels')
  },
  get extensionsDir(): string {
    return path.join(dataRoot(), 'extensions')
  },
  get historyDir(): string {
    return path.join(dataRoot(), 'history')
  },
  get logsDir(): string {
    return path.join(dataRoot(), 'logs')
  },
  get cacheDir(): string {
    return path.join(dataRoot(), 'cache')
  },
  profileDir(profileId: string): string {
    return path.join(dataRoot(), 'profiles', profileId)
  },
  profileUserData(profileId: string): string {
    return path.join(dataRoot(), 'profiles', profileId, 'userdata')
  },
  kernelDir(engineId: string, version: string): string {
    return path.join(dataRoot(), 'kernels', engineId, version)
  },
  ensure(): void {
    for (const dir of [
      paths.db,
      paths.profilesDir,
      paths.kernelsDir,
      paths.extensionsDir,
      paths.historyDir,
      paths.logsDir,
      paths.cacheDir
    ]) {
      fs.mkdirSync(dir, { recursive: true })
    }
  }
}
