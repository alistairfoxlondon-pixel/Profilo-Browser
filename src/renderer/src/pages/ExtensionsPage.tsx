import React, { useMemo, useState } from 'react'
import { Search, Plus, Download, Check, Trash2, Puzzle, ExternalLink, Star, Sparkles } from 'lucide-react'
import type { Extension } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useStore } from '../lib/store'
import { Empty, Field, Modal, Spinner } from '../components/ui'

const CATEGORIES = ['All', 'Appearance', 'Privacy', 'Security', 'Productivity', 'Developer', 'Network', 'Media', 'Other']

export default function ExtensionsPage() {
  const { extensions, refresh, showToast } = useStore()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [browserTab, setBrowserTab] = useState<'chrome' | 'firefox'>('chrome')
  const [addOpen, setAddOpen] = useState(false)
  const [addUrl, setAddUrl] = useState('')
  const [installing, setInstalling] = useState<Record<string, boolean>>({})
  const [adding, setAdding] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return extensions
      .filter((e) => e.browser === browserTab)
      .filter((e) => (category === 'All' ? true : e.category === category))
      .filter((e) => (!q ? true : e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q)))
      .sort((a, b) => {
        if (a.recommended !== b.recommended) return a.recommended ? -1 : 1
        if (a.installed !== b.installed) return a.installed ? -1 : 1
        return a.name.localeCompare(b.name)
      })
  }, [extensions, query, category, browserTab])

  async function install(ext: Extension): Promise<void> {
    if (!ext.slug) {
      await api.extensions.openStore(ext.storeUrl)
      showToast({ kind: 'info', title: 'Opened store', message: 'Copy the extension link and add it here.' })
      return
    }
    setInstalling((s) => ({ ...s, [ext.slug]: true }))
    try {
      await api.extensions.installLibrary(ext.slug, ext.browser)
      await refresh.extensions()
      showToast({ kind: 'success', title: 'Extension installed', message: ext.name })
    } catch (err) {
      showToast({ kind: 'error', title: 'Install failed', message: errorMessage(err) })
    } finally {
      setInstalling((s) => ({ ...s, [ext.slug]: false }))
    }
  }

  async function uninstall(ext: Extension): Promise<void> {
    try {
      await api.extensions.uninstall(ext.slug, ext.browser)
      await refresh.extensions()
      showToast({ kind: 'success', title: 'Extension removed', message: ext.name })
    } catch (err) {
      showToast({ kind: 'error', title: 'Remove failed', message: errorMessage(err) })
    }
  }

  async function addFromUrl(): Promise<void> {
    if (!addUrl.trim()) return
    setAdding(true)
    try {
      const ext = await api.extensions.installUrl(addUrl)
      await refresh.extensions()
      showToast({ kind: 'success', title: 'Extension installed', message: ext.name })
      setAddOpen(false)
      setAddUrl('')
    } catch (err) {
      showToast({ kind: 'error', title: 'Could not install', message: errorMessage(err) })
    } finally {
      setAdding(false)
    }
  }

  const installedCount = extensions.filter((e) => e.installed).length

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            <span className="page-title-icon">
              <Puzzle />
            </span>
            Extensions
          </h1>
          <span className="page-subtitle">{installedCount} installed · {extensions.length} available</span>
        </div>

        <div className="page-actions">
          <div className="view-switch">
            <button className={browserTab === 'chrome' ? 'active' : ''} onClick={() => setBrowserTab('chrome')}>
              Chrome
            </button>
            <button className={browserTab === 'firefox' ? 'active' : ''} onClick={() => setBrowserTab('firefox')}>
              Firefox
            </button>
          </div>
          <div className="search" style={{ width: 220 }}>
            <Search />
            <input className="input" placeholder="Search extensions…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
            <Plus /> Add by URL
          </button>
        </div>
      </div>

      <div className="category-bar">
        {CATEGORIES.map((c) => (
          <button key={c} className={`chip interactive${category === c ? ' active' : ''}`} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>

      <div className="page-content">
        {!filtered.length ? (
          <Empty icon={<Puzzle />} title="No extensions found" description="Try a different search term or category." />
        ) : (
          <div className="ext-grid">
            {filtered.map((ext) => {
              const busy = !!installing[ext.slug]
              return (
                <div key={`${ext.browser}_${ext.slug || ext.name}`} className="card ext-card">
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                    <div className="ext-icon">
                      <Puzzle size={17} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="truncate" style={{ fontWeight: 600, fontSize: 'var(--fs-md)' }}>
                          {ext.name}
                        </span>
                        {ext.recommended ? (
                          <span title="Recommended" style={{ display: 'inline-flex' }}>
                            <Sparkles size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          </span>
                        ) : null}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 2 }}>
                        <span className="badge" style={{ fontSize: 9, height: 16, padding: '0 5px' }}>
                          {ext.category}
                        </span>
                        {ext.rating ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, color: 'var(--text-tertiary)' }}>
                            <Star size={9} style={{ fill: 'var(--warning)', color: 'var(--warning)' }} />
                            {ext.rating}
                          </span>
                        ) : null}
                        {ext.installs ? (
                          <span style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>{ext.installs}</span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <p className="ext-desc">{ext.description}</p>

                  <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
                    {ext.installed ? (
                      <>
                        <button className="btn btn-sm btn-secondary" style={{ flex: 1 }} disabled>
                          <Check /> Installed{ext.version ? ` · v${ext.version}` : ''}
                        </button>
                        <button className="btn btn-sm btn-ghost" onClick={() => void uninstall(ext)} title="Remove">
                          <Trash2 />
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-sm btn-primary" style={{ flex: 1 }} onClick={() => void install(ext)} disabled={busy}>
                        {busy ? <Spinner size={13} /> : <Download />} {ext.slug ? 'Install' : 'Open store'}
                      </button>
                    )}
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() => void api.extensions.openStore(ext.storeUrl).catch(() => undefined)}
                      title="View in store"
                    >
                      <ExternalLink />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add extension by URL"
        subtitle="Chrome Web Store or Firefox Add-ons"
        width={520}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => void addFromUrl()} disabled={adding || !addUrl.trim()}>
              {adding ? <Spinner /> : null} Install
            </button>
          </>
        }
      >
        <Field label="Extension URL" hint="Paste the full detail page URL from the store.">
          <input
            className="input mono"
            value={addUrl}
            onChange={(e) => setAddUrl(e.target.value)}
            placeholder="https://chromewebstore.google.com/detail/..."
            spellCheck={false}
          />
        </Field>
      </Modal>
    </div>
  )
}
