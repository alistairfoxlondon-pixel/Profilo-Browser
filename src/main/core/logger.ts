import fs from 'node:fs'
import path from 'node:path'
import { paths } from './paths'

let stream: fs.WriteStream | null = null
let bytes = 0
const MAX_BYTES = 5 * 1024 * 1024

function ensureStream(): fs.WriteStream {
  if (stream) return stream
  fs.mkdirSync(paths.logsDir, { recursive: true })
  const file = path.join(paths.logsDir, 'main.log')
  try {
    bytes = fs.statSync(file).size
  } catch {
    bytes = 0
  }
  stream = fs.createWriteStream(file, { flags: 'a' })
  return stream
}

export function logMain(scope: string, message: string): void {
  const line = `${new Date().toISOString()} [${scope}] ${message}\n`
  try {
    const s = ensureStream()
    s.write(line)
    bytes += Buffer.byteLength(line)
    if (bytes > MAX_BYTES) {
      s.end()
      stream = null
      const file = path.join(paths.logsDir, 'main.log')
      try {
        fs.renameSync(file, `${file}.1`)
      } catch {
        /* ignore */
      }
      bytes = 0
    }
  } catch {
    /* logging must never throw */
  }
  if (process.env.NODE_ENV !== 'production') {
    // eslint-disable-next-line no-console
    console.log(`[${scope}] ${message}`)
  }
}

export function logError(scope: string, err: unknown): void {
  const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err)
  logMain(scope, msg)
}
