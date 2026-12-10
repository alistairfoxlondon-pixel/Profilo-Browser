import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

/**
 * Crash-safe JSON document store.
 *
 * Guarantees:
 *  - writes are atomic (temp file + fsync + rename)
 *  - a rolling .bak of the previous good copy is kept
 *  - concurrent writes are serialized per-file
 *  - reads fall back to the backup, then to defaults, never throw
 */
export class JsonStore<T> {
  private cache: T | null = null
  private queue: Promise<void> = Promise.resolve()
  private readonly file: string
  private readonly backup: string
  private readonly tmp: string
  private readonly defaults: () => T

  constructor(file: string, defaults: () => T) {
    this.file = file
    this.backup = `${file}.bak`
    this.tmp = `${file}.tmp`
    this.defaults = defaults
  }

  async read(): Promise<T> {
    if (this.cache !== null) return this.cache
    for (const candidate of [this.file, this.backup]) {
      try {
        const raw = await fsp.readFile(candidate, 'utf8')
        if (!raw.trim()) continue
        this.cache = JSON.parse(raw) as T
        return this.cache
      } catch {
        continue
      }
    }
    this.cache = this.defaults()
    return this.cache
  }

  /** Synchronous read for hot paths during app bootstrap. */
  readSync(): T {
    if (this.cache !== null) return this.cache
    for (const candidate of [this.file, this.backup]) {
      try {
        const raw = fs.readFileSync(candidate, 'utf8')
        if (!raw.trim()) continue
        this.cache = JSON.parse(raw) as T
        return this.cache
      } catch {
        continue
      }
    }
    this.cache = this.defaults()
    return this.cache
  }

  async write(value: T): Promise<void> {
    this.cache = value
    const snapshot = JSON.stringify(value)
    this.queue = this.queue.then(() => this.flush(snapshot)).catch(() => undefined)
    return this.queue
  }

  async mutate(fn: (current: T) => T | void): Promise<T> {
    const current = await this.read()
    const next = fn(current)
    const result = (next ?? current) as T
    await this.write(result)
    return result
  }

  private async flush(snapshot: string): Promise<void> {
    await fsp.mkdir(path.dirname(this.file), { recursive: true })
    const handle = await fsp.open(this.tmp, 'w')
    try {
      await handle.writeFile(snapshot, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    // rotate previous good copy
    try {
      await fsp.copyFile(this.file, this.backup)
    } catch {
      /* first write */
    }
    await fsp.rename(this.tmp, this.file)
  }

  async flushNow(): Promise<void> {
    if (this.cache === null) return
    const snapshot = JSON.stringify(this.cache)
    this.queue = this.queue.then(() => this.flush(snapshot)).catch(() => undefined)
    return this.queue
  }
}

/** Append-only JSONL log with rotation, used for the centralized history stream. */
export class JsonlLog<T> {
  private readonly file: string
  private handle: fs.promises.FileHandle | null = null
  private queue: Promise<void> = Promise.resolve()
  private bytes = 0
  private readonly maxBytes: number

  constructor(file: string, maxBytes = 32 * 1024 * 1024) {
    this.file = file
    this.maxBytes = maxBytes
  }

  async append(items: T[]): Promise<void> {
    if (!items.length) return
    const payload = items.map((i) => JSON.stringify(i)).join('\n') + '\n'
    this.queue = this.queue.then(async () => {
      await fsp.mkdir(path.dirname(this.file), { recursive: true })
      if (!this.handle) this.handle = await fsp.open(this.file, 'a')
      await this.handle.write(payload)
      this.bytes += Buffer.byteLength(payload)
      if (this.bytes > this.maxBytes) await this.rotate()
    }).catch(() => undefined)
    return this.queue
  }

  async readAll(): Promise<T[]> {
    try {
      const raw = await fsp.readFile(this.file, 'utf8')
      const out: T[] = []
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue
        try {
          out.push(JSON.parse(line) as T)
        } catch {
          /* skip corrupt line */
        }
      }
      return out
    } catch {
      return []
    }
  }

  async rewrite(items: T[]): Promise<void> {
    const payload = items.map((i) => JSON.stringify(i)).join('\n') + (items.length ? '\n' : '')
    await fsp.mkdir(path.dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    await fsp.writeFile(tmp, payload, 'utf8')
    await fsp.rename(tmp, this.file)
    this.bytes = Buffer.byteLength(payload)
  }

  private async rotate(): Promise<void> {
    if (this.handle) {
      await this.handle.close()
      this.handle = null
    }
    const rolled = `${this.file}.1`
    try {
      await fsp.rm(rolled, { force: true })
      await fsp.rename(this.file, rolled)
    } catch {
      /* ignore */
    }
    this.bytes = 0
  }

  async close(): Promise<void> {
    await this.queue.catch(() => undefined)
    if (this.handle) {
      await this.handle.close()
      this.handle = null
    }
  }
}
