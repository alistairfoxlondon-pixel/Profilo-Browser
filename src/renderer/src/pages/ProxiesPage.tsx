import React, { useMemo, useState } from 'react'
import {
  Plus,
  Search,
  RefreshCw,
  Trash2,
  CheckCircle2,
  XCircle,
  Network,
  Activity,
  Gauge,
  Globe2,
  Upload
} from 'lucide-react'
import type { ProxyConfig } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useStore } from '../lib/store'
import { Empty, Field, Modal, Spinner } from '../components/ui'
import { timeAgo } from '../lib/format'

export default function ProxiesPage() {
  const { proxies, profiles, refresh, showToast, settings } = useStore()
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [importing, setImporting] = useState(false)
  const [query, setQuery] = useState('')
  const [checkingAll, setCheckingAll] = useState(false)
  const [checking, setChecking] = useState<Record<string, boolean>>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<ProxyConfig | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return proxies
    return proxies.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.host.toLowerCase().includes(q) ||
        (p.country ?? '').toLowerCase().includes(q) ||
        (p.exitIp ?? '').includes(q)
    )
  }, [proxies, query])

  const stats = useMemo(() => {
    const total = proxies.length
    const ok = proxies.filter((p) => p.status === 'ok').length
    const fail = proxies.filter((p) => p.status === 'fail').length
    const avg =
      proxies.filter((p) => typeof p.score === 'number').reduce((sum, p) => sum + (p.score ?? 0), 0) /
      (proxies.filter((p) => typeof p.score === 'number').length || 1)
    return { total, ok, fail, avg: Math.round(avg) }
  }, [proxies])

  async function handleImport(): Promise<void> {
    if (!importText.trim()) return
    setImporting(true)
    try {
      const result = await api.proxies.import(importText)
      await refresh.proxies()
      showToast({
        kind: result.added ? 'success' : 'warning',
        title: `${result.added} proxies added`,
        message: result.invalid ? `${result.invalid} lines could not be parsed` : undefined
      })
      setImportOpen(false)
      setImportText('')
    } catch (err) {
      showToast({ kind: 'error', title: 'Import failed', message: errorMessage(err) })
    } finally {
      setImporting(false)
    }
  }

  async function checkOne(id: string): Promise<void> {
    setChecking((c) => ({ ...c, [id]: true }))
    try {
      const result = await api.proxies.check(id)
      await refresh.proxies()
      if (result?.ok) {
        showToast({
          kind: 'success',
          title: 'Proxy is healthy',
          message: `${result.ip} · ${result.countryCode ?? '?'} · ${result.latencyMs}ms · score ${result.score}`
        })
      } else {
        showToast({ kind: 'error', title: 'Proxy check failed', message: result?.error ?? 'No response' })
      }
    } catch (err) {
      showToast({ kind: 'error', title: 'Check failed', message: errorMessage(err) })
    } finally {
      setChecking((c) => ({ ...c, [id]: false }))
    }
  }

  async function checkAll(): Promise<void> {
    const ids = filtered.map((p) => p.id)
    if (!ids.length) return
    setCheckingAll(true)
    try {
      await api.proxies.checkMany(ids)
      await refresh.proxies()
      showToast({ kind: 'success', title: 'All proxies checked' })
    } catch (err) {
      showToast({ kind: 'error', title: 'Bulk check failed', message: errorMessage(err) })
    } finally {
      setCheckingAll(false)
    }
  }

  async function removeSelected(): Promise<void> {
    if (!selected.size) return
    try {
      await api.proxies.remove([...selected])
      setSelected(new Set())
      await refresh.proxies()
      showToast({ kind: 'success', title: 'Proxies removed' })
    } catch (err) {
      showToast({ kind: 'error', title: 'Remove failed', message: errorMessage(err) })
    }
  }

  const usageCount = (proxyId: string): number => profiles.filter((p) => p.proxyId === proxyId).length

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            <span className="page-title-icon">
              <Network />
            </span>
            Proxies
          </h1>
          <span className="page-subtitle">
            {stats.total} proxies · {stats.ok} healthy
            {stats.fail ? ` · ${stats.fail} failing` : ''}
            {stats.total ? ` · avg score ${stats.avg}` : ''}
          </span>
        </div>

        <div className="page-actions">
          <div className="search" style={{ width: 210 }}>
            <Search />
            <input className="input" placeholder="Search host, country, IP…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button className="btn btn-secondary" onClick={() => void checkAll()} disabled={checkingAll || !filtered.length}>
            {checkingAll ? <Spinner /> : <RefreshCw />} Check all
          </button>
          <button className="btn btn-primary" onClick={() => setImportOpen(true)}>
            <Plus /> Import
          </button>
        </div>
      </div>

      <div className="page-content">
        {selected.size ? (
          <div className="selection-bar" style={{ marginBottom: 'var(--s-3)', borderRadius: 'var(--r-sm)' }}>
            <span>{selected.size} selected</span>
            <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
              <button className="btn btn-sm btn-secondary" onClick={() => setSelected(new Set())}>
                Clear
              </button>
              <button className="btn btn-sm btn-danger" onClick={() => void removeSelected()}>
                <Trash2 /> Remove
              </button>
            </div>
          </div>
        ) : null}

        {!proxies.length ? (
          <Empty
            icon={<Network />}
            title="No proxies yet"
            description="HTTP, SOCKS4 or SOCKS5. Location and timezone are resolved automatically."
            action={
              <button className="btn btn-primary" onClick={() => setImportOpen(true)}>
                <Upload /> Import proxies
              </button>
            }
          />
        ) : (
          <div className="card table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }} />
                  <th>Proxy</th>
                  <th>Type</th>
                  <th>Exit IP</th>
                  <th>Location</th>
                  <th>Latency</th>
                  <th>Score</th>
                  <th>Checked</th>
                  <th style={{ width: 96, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const isSelected = selected.has(p.id)
                  const used = usageCount(p.id)
                  return (
                    <tr key={p.id} className={isSelected ? 'selected' : undefined}>
                      <td>
                        <button
                          className="checkbox"
                          data-checked={isSelected}
                          onClick={() =>
                            setSelected((prev) => {
                              const next = new Set(prev)
                              if (next.has(p.id)) next.delete(p.id)
                              else next.add(p.id)
                              return next
                            })
                          }
                          aria-label="Select"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" width="11" height="11">
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        </button>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <StatusIcon status={p.status} />
                          <div style={{ minWidth: 0 }}>
                            <div className="truncate" style={{ fontWeight: 500 }}>
                              {p.label}
                            </div>
                            <div className="mono" style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>
                              {p.host}:{p.port}
                              {p.username ? ' · auth' : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="badge" style={{ textTransform: 'uppercase', fontSize: 9 }}>
                          {p.type}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)' }}>
                        {p.exitIp ?? '—'}
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {p.countryCode ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <Globe2 size={11} style={{ color: 'var(--text-tertiary)' }} />
                            {p.countryCode}
                            {p.city ? <span style={{ color: 'var(--text-tertiary)' }}>· {p.city}</span> : null}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                        {p.latencyMs ? `${p.latencyMs}ms` : '—'}
                      </td>
                      <td>
                        <ScoreBar score={p.score ?? 0} />
                      </td>
                      <td style={{ color: 'var(--text-tertiary)', fontSize: 'var(--fs-xs)' }}>
                        {p.lastCheckedAt ? timeAgo(p.lastCheckedAt) : '—'}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 3, justifyContent: 'flex-end', alignItems: 'center' }}>
                          {used ? (
                            <span className="badge" style={{ fontSize: 9 }}>
                              {used} profile{used > 1 ? 's' : ''}
                            </span>
                          ) : null}
                          <button
                            className="btn-icon sm"
                            title="Check now"
                            onClick={() => void checkOne(p.id)}
                            disabled={checking[p.id]}
                          >
                            {checking[p.id] ? <Spinner size={13} /> : <RefreshCw />}
                          </button>
                          <button
                            className="btn-icon sm"
                            title="Remove"
                            onClick={async () => {
                              await api.proxies.remove([p.id])
                              await refresh.proxies()
                            }}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import proxies"

        width={560}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setImportOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => void handleImport()} disabled={importing || !importText.trim()}>
              {importing ? <Spinner /> : null} Import
            </button>
          </>
        }
      >
        <Field
          label="Proxy list"
          hint={
            settings?.licenseValid
              ? 'Supported: host:port, host:port:user:pass, scheme://user:pass@host:port'
              : 'Free tier accepts up to 5 proxies per import. Activate a license for unlimited bulk import.'
          }
        >
          <textarea
            className="textarea"
            style={{ minHeight: 220 }}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={`192.168.1.1:8080
socks5://user:pass@1.2.3.4:1080
1.2.3.4:1080:user:pass
http://5.6.7.8:3128`}
            spellCheck={false}
          />
        </Field>
      </Modal>
    </div>
  )
}

function StatusIcon({ status }: { status: ProxyConfig['status'] }) {
  if (status === 'ok') return <CheckCircle2 size={14} style={{ color: 'var(--success)', flexShrink: 0 }} />
  if (status === 'fail') return <XCircle size={14} style={{ color: 'var(--danger)', flexShrink: 0 }} />
  if (status === 'checking') return <Spinner size={13} />
  return <Activity size={14} style={{ color: 'var(--text-disabled)', flexShrink: 0 }} />
}

function ScoreBar({ score }: { score: number }) {
  const color = score >= 75 ? 'var(--success)' : score >= 45 ? 'var(--warning)' : 'var(--danger)'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 84 }}>
      <div
        style={{
          flex: 1,
          height: 4,
          borderRadius: 999,
          background: 'var(--bg-elevated)',
          overflow: 'hidden'
        }}
      >
        <div
          style={{
            width: `${Math.max(3, score)}%`,
            height: '100%',
            background: color,
            borderRadius: 999,
            transition: 'width var(--dur-slow) var(--ease-out)'
          }}
        />
      </div>
      <span style={{ fontSize: 10, color, fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{score}</span>
    </div>
  )
}
