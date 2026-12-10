import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Search,
  Copy,
  ExternalLink,
  History as HistoryIcon,
  EyeOff,
  Eye,
  Trash2,
  Download,
  ChevronLeft,
  ChevronRight,
  Filter,
  Link2,
  ArrowRight
} from 'lucide-react'
import type { HistoryEntry, HistoryPage as HistoryPageData } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useStore } from '../lib/store'
import { Empty, Spinner } from '../components/ui'
import { formatDateTime, hostOf, pathOf } from '../lib/format'

const PAGE_SIZE = 100

export default function HistoryPage() {
  const { profiles, showToast, stats } = useStore()
  const [data, setData] = useState<HistoryPageData>({ total: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [profileFilter, setProfileFilter] = useState('')
  const [onlyHidden, setOnlyHidden] = useState(false)
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<string | null>(null)
  const debounce = useRef<number | null>(null)

  const load = useCallback(
    async (q: string, pid: string, hidden: boolean, off: number) => {
      setLoading(true)
      try {
        const result = await api.history.query({
          search: q || undefined,
          profileId: pid || undefined,
          onlyHidden: hidden || undefined,
          limit: PAGE_SIZE,
          offset: off
        })
        setData(result)
      } catch (err) {
        showToast({ kind: 'error', title: 'Could not load history', message: errorMessage(err) })
      } finally {
        setLoading(false)
      }
    },
    [showToast]
  )

  useEffect(() => {
    void load(query, profileFilter, onlyHidden, offset)
  }, [load, query, profileFilter, onlyHidden, offset])

  const onSearch = (value: string): void => {
    setQuery(value)
    setOffset(0)
    if (debounce.current) window.clearTimeout(debounce.current)
    debounce.current = window.setTimeout(() => void load(value, profileFilter, onlyHidden, 0), 220)
  }

  const copy = async (url: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url)
      showToast({ kind: 'success', title: 'URL copied' })
    } catch {
      showToast({ kind: 'error', title: 'Clipboard unavailable' })
    }
  }

  const openInNewTab = async (entry: HistoryEntry): Promise<void> => {
    const profile = profiles.find((p) => p.id === entry.profileId)
    if (!profile) {
      showToast({ kind: 'error', title: 'Profile no longer exists' })
      return
    }
    try {
      if (profile.status !== 'running') {
        await api.profiles.launch(profile.id, { urls: [entry.url] })
        showToast({ kind: 'success', title: 'Opening in new browser', message: profile.name })
      } else {
        // profile already running: append a tab through a fresh launch is not possible,
        // so we copy instead and inform the user
        await navigator.clipboard.writeText(entry.url)
        showToast({ kind: 'info', title: 'URL copied', message: 'Profile is running — paste in a new tab' })
      }
    } catch (err) {
      showToast({ kind: 'error', title: 'Could not open', message: errorMessage(err) })
    }
  }

  const toggleSelect = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const removeSelected = async (): Promise<void> => {
    if (!selected.size) return
    try {
      await api.history.remove([...selected])
      setSelected(new Set())
      await load(query, profileFilter, onlyHidden, offset)
      showToast({ kind: 'success', title: 'Entries removed' })
    } catch (err) {
      showToast({ kind: 'error', title: 'Delete failed', message: errorMessage(err) })
    }
  }

  const clearAll = async (): Promise<void> => {
    try {
      await api.history.clear()
      setSelected(new Set())
      await load(query, profileFilter, onlyHidden, 0)
      setOffset(0)
      showToast({ kind: 'success', title: 'History cleared' })
    } catch (err) {
      showToast({ kind: 'error', title: 'Clear failed', message: errorMessage(err) })
    }
  }

  const exportCsv = async (): Promise<void> => {
    try {
      const r = await api.history.export({
        search: query || undefined,
        profileId: profileFilter || undefined,
        onlyHidden: onlyHidden || undefined
      })
      if (r.saved) showToast({ kind: 'success', title: 'History exported', message: `${r.count} rows` })
    } catch (err) {
      showToast({ kind: 'error', title: 'Export failed', message: errorMessage(err) })
    }
  }

  const page = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE))
  const hiddenCount = data.items.filter((i) => i.hidden).length

  // group the visible items by day for readability
  const grouped = useMemo(() => {
    const out: { day: string; items: HistoryEntry[] }[] = []
    for (const item of data.items) {
      const day = new Date(item.visitedAt).toDateString()
      const last = out[out.length - 1]
      if (last && last.day === day) last.items.push(item)
      else out.push({ day, items: [item] })
    }
    return out
  }, [data.items])

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            <span className="page-title-icon">
              <HistoryIcon />
            </span>
            History
          </h1>
          <span className="page-subtitle">
            {data.total.toLocaleString()} entries
            {stats?.hiddenCount ? ` · ${stats.hiddenCount.toLocaleString()} hidden URLs` : ''}
          </span>
        </div>

        <div className="page-actions">
          <button
            className={`chip interactive${onlyHidden ? ' active' : ''}`}
            onClick={() => {
              setOnlyHidden((v) => !v)
              setOffset(0)
            }}
          >
            {onlyHidden ? <EyeOff /> : <Eye />} Hidden only
          </button>
          <select
            className="select"
            style={{ width: 180, height: 32 }}
            value={profileFilter}
            onChange={(e) => {
              setProfileFilter(e.target.value)
              setOffset(0)
            }}
          >
            <option value="">All profiles</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="search" style={{ width: 220 }}>
            <Search />
            <input
              className="input"
              placeholder="Search URLs, titles…"
              value={query}
              onChange={(e) => onSearch(e.target.value)}
            />
          </div>
          <button className="btn btn-ghost" onClick={() => void exportCsv()} title="Export CSV">
            <Download />
          </button>
          <button className="btn btn-ghost" onClick={() => void clearAll()} title="Clear all history">
            <Trash2 />
          </button>
        </div>
      </div>

      {selected.size ? (
        <div className="selection-bar">
          <span>
            {selected.size} selected
          </span>
          <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
            <button className="btn btn-sm btn-secondary" onClick={() => setSelected(new Set())}>
              Clear
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => void removeSelected()}>
              <Trash2 /> Delete
            </button>
          </div>
        </div>
      ) : null}

      <div className="page-content" style={{ paddingTop: 'var(--s-4)' }}>
        {loading && !data.items.length ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 46 }} />
            ))}
          </div>
        ) : !data.items.length ? (
          <Empty
            icon={<HistoryIcon />}
            title="No browsing activity yet"
            description="Launch a profile and browse. Navigations, redirects and hidden URLs are collected here across all profiles."
          />
        ) : (
          <>
            {grouped.map((group) => (
              <div key={group.day} style={{ marginBottom: 'var(--s-5)' }}>
                <div className="history-day">
                  {new Date(group.day).toLocaleDateString([], {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric'
                  })}
                  <span style={{ marginLeft: 8, color: 'var(--text-quaternary)' }}>{group.items.length}</span>
                </div>

                <div className="card" style={{ overflow: 'hidden' }}>
                  {group.items.map((item, idx) => {
                    const isSelected = selected.has(item.id)
                    const isExpanded = expanded === item.id
                    return (
                      <div key={item.id}>
                        <div
                          className={`history-row${isSelected ? ' selected' : ''}`}
                          style={{
                            borderTop: idx === 0 ? 'none' : '1px solid var(--border-subtle)'
                          }}
                          onClick={() => toggleSelect(item.id)}
                        >
                          <button
                            className="checkbox"
                            data-checked={isSelected}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleSelect(item.id)
                            }}
                            aria-label="Select"
                            style={{ flexShrink: 0 }}
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" width="11" height="11">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          </button>

                          <div className="history-favicon">
                            <img
                              src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostOf(item.url))}&sz=32`}
                              alt=""
                              width={15}
                              height={15}
                              onError={(e) => {
                                ;(e.currentTarget as HTMLImageElement).style.visibility = 'hidden'
                              }}
                              draggable={false}
                            />
                          </div>

                          <div className="history-main">
                            <div className="history-url-line">
                              <span className="history-host">{hostOf(item.url)}</span>
                              <span className="history-path truncate">{pathOf(item.url)}</span>
                              {item.hidden ? (
                                <span className="badge badge-warning" style={{ height: 16, fontSize: 9, padding: '0 5px' }}>
                                  HIDDEN
                                </span>
                              ) : null}
                              {item.status && item.status >= 400 ? (
                                <span className="badge badge-danger" style={{ height: 16, fontSize: 9, padding: '0 5px' }}>
                                  {item.status}
                                </span>
                              ) : null}
                            </div>
                            <div className="history-sub">
                              <span className="profile-dot" style={{ background: profileColor(item.profileId) }} />
                              <span>{item.profileName}</span>
                              <span style={{ opacity: 0.35 }}>·</span>
                              <span>{formatDateTime(item.visitedAt)}</span>
                              {item.resourceType ? (
                                <>
                                  <span style={{ opacity: 0.35 }}>·</span>
                                  <span className="mono" style={{ fontSize: 10 }}>
                                    {item.resourceType}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          <div className="history-actions">
                            <button
                              className="btn-icon sm"
                              title="Copy URL"
                              onClick={(e) => {
                                e.stopPropagation()
                                void copy(item.url)
                              }}
                            >
                              <Copy />
                            </button>
                            <button
                              className="btn-icon sm"
                              title="Open in new tab"
                              onClick={(e) => {
                                e.stopPropagation()
                                void openInNewTab(item)
                              }}
                            >
                              <ExternalLink />
                            </button>
                            <button
                              className="btn-icon sm"
                              title="Details"
                              onClick={(e) => {
                                e.stopPropagation()
                                setExpanded(isExpanded ? null : item.id)
                              }}
                            >
                              <Link2 />
                            </button>
                          </div>
                        </div>

                        {isExpanded ? (
                          <div className="history-detail fade-in">
                            <DetailRow label="Full URL" value={item.url} onCopy={() => void copy(item.url)} />
                            {item.referrer ? <DetailRow label="Referrer" value={item.referrer} onCopy={() => void copy(item.referrer!)} /> : null}
                            <DetailRow label="Frame" value={item.frameType} />
                            {item.step !== undefined ? <DetailRow label="Redirect step" value={String(item.step)} /> : null}
                            {item.chainId ? <DetailRow label="Chain" value={item.chainId} mono /> : null}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}

            {data.total > PAGE_SIZE ? (
              <div className="pagination">
                <span style={{ color: 'var(--text-tertiary)', fontSize: 'var(--fs-sm)' }}>
                  Page {page} of {totalPages}
                </span>
                <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
                  <button
                    className="btn btn-sm btn-secondary"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  >
                    <ChevronLeft /> Previous
                  </button>
                  <button
                    className="btn btn-sm btn-secondary"
                    disabled={offset + PAGE_SIZE >= data.total}
                    onClick={() => setOffset(offset + PAGE_SIZE)}
                  >
                    Next <ChevronRight />
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

function DetailRow({ label, value, onCopy, mono }: { label: string; value: string; onCopy?: () => void; mono?: boolean }) {
  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className={`detail-value${mono ? ' mono' : ''}`} title={value}>
        {value}
      </span>
      {onCopy ? (
        <button className="btn-icon sm" onClick={onCopy} title="Copy">
          <Copy />
        </button>
      ) : null}
    </div>
  )
}

const PALETTE = ['#7c6cff', '#22d3ee', '#34d399', '#fbbf24', '#fb7185', '#a78bfa', '#38bdf8', '#f472b6']
function profileColor(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}
