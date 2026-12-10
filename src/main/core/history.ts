import path from 'node:path'
import type { HistoryEntry, HistoryPage, HistoryQuery } from '@shared/types'
import { JsonlLog } from './store'
import { paths } from './paths'
import { logMain } from './logger'

/**
 * Centralized history index.
 *
 * Every profile streams entries here. Keeping a single in-memory index (capped) plus the
 * on-disk JSONL gives instant cross-profile search and survives restarts.
 */
export class HistoryService {
  private log: JsonlLog<HistoryEntry>
  private entries: HistoryEntry[] = []
  private indexLoaded = false
  private dirty = false
  private readonly maxMemory = 60_000
  private retentionDays: number
  private sweepTimer: NodeJS.Timeout | null = null

  constructor(retentionDays = 180) {
    this.log = new JsonlLog<HistoryEntry>(path.join(paths.historyDir, 'history.jsonl'))
    this.retentionDays = retentionDays
  }

  async init(): Promise<void> {
    const all = await this.log.readAll()
    this.entries = all.slice(-this.maxMemory)
    this.indexLoaded = true
    this.prune()
    this.sweepTimer = setInterval(() => void this.sweep(), 6 * 60 * 60 * 1000)
    if (this.sweepTimer.unref) this.sweepTimer.unref()
    logMain('history', `loaded ${this.entries.length} entries`)
  }

  async add(items: HistoryEntry[]): Promise<void> {
    if (!items.length) return
    for (const item of items) this.entries.push(item)
    if (this.entries.length > this.maxMemory) {
      this.entries = this.entries.slice(-this.maxMemory)
      this.dirty = true
    }
    await this.log.append(items)
  }

  query(q: HistoryQuery): HistoryPage {
    const limit = Math.min(Math.max(q.limit ?? 200, 1), 2000)
    const offset = Math.max(q.offset ?? 0, 0)
    const search = q.search?.trim().toLowerCase()
    const from = q.from ?? 0
    const to = q.to ?? Number.MAX_SAFE_INTEGER

    const filtered: HistoryEntry[] = []
    // newest first
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i]
      if (e.visitedAt < from || e.visitedAt > to) continue
      if (q.profileId && e.profileId !== q.profileId) continue
      if (q.onlyHidden && !e.hidden) continue
      if (search) {
        const hay = `${e.url} ${e.title} ${e.profileName}`.toLowerCase()
        if (!hay.includes(search)) continue
      }
      filtered.push(e)
    }

    return {
      total: filtered.length,
      items: filtered.slice(offset, offset + limit)
    }
  }

  countByProfile(): Record<string, number> {
    const out: Record<string, number> = {}
    for (const e of this.entries) out[e.profileId] = (out[e.profileId] ?? 0) + 1
    return out
  }

  stats(): { total: number; hidden: number } {
    let hidden = 0
    for (const e of this.entries) if (e.hidden) hidden++
    return { total: this.entries.length, hidden }
  }

  async clear(profileId?: string): Promise<void> {
    if (profileId) {
      this.entries = this.entries.filter((e) => e.profileId !== profileId)
      await this.log.rewrite(this.entries)
    } else {
      this.entries = []
      await this.log.rewrite([])
    }
    this.dirty = false
  }

  async remove(ids: string[]): Promise<void> {
    const set = new Set(ids)
    this.entries = this.entries.filter((e) => !set.has(e.id))
    await this.log.rewrite(this.entries)
  }

  private prune(): void {
    if (!this.retentionDays || this.retentionDays <= 0) return
    const cutoff = Date.now() - this.retentionDays * 86_400_000
    const before = this.entries.length
    this.entries = this.entries.filter((e) => e.visitedAt >= cutoff)
    if (this.entries.length !== before) this.dirty = true
  }

  private async sweep(): Promise<void> {
    this.prune()
    if (!this.dirty) return
    this.dirty = false
    try {
      await this.log.rewrite(this.entries)
    } catch (err) {
      logMain('history', `sweep failed: ${String(err)}`)
    }
  }

  async close(): Promise<void> {
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    if (this.dirty) await this.log.rewrite(this.entries).catch(() => undefined)
    await this.log.close()
  }
}
