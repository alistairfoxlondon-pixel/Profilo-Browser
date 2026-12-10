import React, { useEffect, useState } from 'react'
import { Download, Check, Trash2, Globe2, RefreshCw, Sparkles, ShieldCheck } from 'lucide-react'
import type { EngineId, EngineInfo } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useStore } from '../lib/store'
import { Empty, Field, Modal, Spinner } from '../components/ui'
import { EngineLogo } from '../components/EngineLogos'
import { engineLabel, shortVersion } from '../lib/format'

export default function EnginesPage() {
  const { engines, refresh, showToast } = useStore()
  const [catalog, setCatalog] = useState<{ version: string; revision: string }[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [pickerFor, setPickerFor] = useState<EngineInfo | null>(null)
  const [selectedVersion, setSelectedVersion] = useState('')
  const [busy, setBusy] = useState<Record<string, boolean>>({})

  useEffect(() => {
    void refresh.engines()
  }, [refresh])

  async function download(id: EngineId, version: string): Promise<void> {
    setBusy((b) => ({ ...b, [id]: true }))
    try {
      const result = await api.engines.download(id, version)
      if (!result.ok) throw new Error(result.error ?? 'Download failed')
      await refresh.engines()
      showToast({ kind: 'success', title: `${engineLabel(id)} ${version} installed` })
      setPickerFor(null)
    } catch (err) {
      showToast({ kind: 'error', title: 'Download failed', message: errorMessage(err) })
    } finally {
      setBusy((b) => ({ ...b, [id]: false }))
    }
  }

  async function openPicker(engine: EngineInfo): Promise<void> {
    setPickerFor(engine)
    const versions = (engine.kernelVersions ?? []).length
      ? engine.kernelVersions!
      : []
    setSelectedVersion(versions[0] ?? '')
    if (!versions.length) {
      setCatalogLoading(true)
      try {
        const list = await api.engines.catalog()
        setCatalog(list)
        setSelectedVersion(list[0]?.version ?? '')
      } catch (err) {
        showToast({ kind: 'error', title: 'Could not fetch versions', message: errorMessage(err) })
      } finally {
        setCatalogLoading(false)
      }
    }
  }

  const detected = engines.filter((e) => !e.builtin)
  const builtin = engines.filter((e) => e.builtin)

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            <span className="page-title-icon">
              <Globe2 />
            </span>
            Browsers
          </h1>
          <span className="page-subtitle">{builtin.filter((e) => e.installed).length ? 'Joe Browser ready' : 'Joe Browser not installed'} · {detected.length} detected</span>
        </div>
        <div className="page-actions">
          <button className="btn btn-secondary" onClick={() => void refresh.engines()}>
            <RefreshCw /> Rescan
          </button>
        </div>
      </div>

      <div className="page-content">
        {!engines.length ? (
          <Empty icon={<Globe2 />} title="Scanning for browsers…" />
        ) : (
          <>
            <div className="section-title">Joe Browser</div>
            <div className="engine-grid" style={{ marginBottom: 'var(--s-6)' }}>
              {builtin.map((e) => (
                <EngineCard
                  key={e.id}
                  engine={e}
                  busy={!!busy[e.id]}
                  onDownload={() => void openPicker(e)}
                  onRemove={async (v) => {
                    await api.engines.remove(e.id, v)
                    await refresh.engines()
                  }}
                />
              ))}
            </div>

            <div className="section-title">Detected on this device</div>
            <div className="engine-grid">
              {detected.map((e) => (
                <EngineCard
                  key={e.id}
                  engine={e}
                  busy={!!busy[e.id]}
                  onDownload={() => void openPicker(e)}
                  onRemove={async (v) => {
                    await api.engines.remove(e.id, v)
                    await refresh.engines()
                  }}
                />
              ))}
            </div>

          </>
        )}
      </div>

      <Modal
        open={!!pickerFor}
        onClose={() => setPickerFor(null)}
        title={`Install ${pickerFor ? engineLabel(pickerFor.id) : ''}`}
        subtitle="Pin an exact build for consistent fingerprints"
        width={470}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setPickerFor(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={!selectedVersion || (pickerFor ? !!busy[pickerFor.id] : false)}
              onClick={() => pickerFor && void download(pickerFor.id, selectedVersion)}
            >
              {pickerFor && busy[pickerFor.id] ? <Spinner /> : <Download />} Download
            </button>
          </>
        }
      >
        {catalogLoading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-tertiary)' }}>
            <Spinner /> Fetching available versions…
          </div>
        ) : (
          <Field label="Version">
            <select className="select" value={selectedVersion} onChange={(e) => setSelectedVersion(e.target.value)}>
              {((pickerFor?.kernelVersions ?? []).length
                ? pickerFor!.kernelVersions!.map((v) => ({ version: v, revision: '' }))
                : catalog
              ).map((v) => (
                <option key={v.version} value={v.version}>
                  Chromium {v.version}
                </option>
              ))}
            </select>
          </Field>
        )}
      </Modal>
    </div>
  )
}

function EngineCard({
  engine,
  busy,
  onDownload,
  onRemove
}: {
  engine: EngineInfo
  busy: boolean
  onDownload: () => void
  onRemove: (version: string) => Promise<void>
}) {
  return (
    <div className="card engine-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
        <EngineLogo engine={engine.id} size={36} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 'var(--fs-md)' }} className="truncate">
            {engine.name}
          </div>
          <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-tertiary)' }}>
            {engine.installed ? `v${shortVersion(engine.version)} installed` : 'Not installed'}
          </div>
        </div>
        {engine.installed ? (
          <span className="badge badge-success" style={{ height: 18, fontSize: 9 }}>
            <span className="badge-dot" /> READY
          </span>
        ) : null}
      </div>

      {engine.downloading ? (
        <div style={{ width: '100%' }}>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.round((engine.progress ?? 0) * 100)}%` }} />
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 5 }}>
            Downloading… {Math.round((engine.progress ?? 0) * 100)}%
          </div>
        </div>
      ) : null}

      {engine.downloadError ? (
        <div style={{ fontSize: 10, color: 'var(--danger)', lineHeight: 1.4 }}>{engine.downloadError}</div>
      ) : null}

      {engine.kernelVersions?.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {engine.kernelVersions.slice(0, 3).map((v) => (
            <span key={v} className="chip" style={{ height: 20, fontSize: 10, padding: '0 7px' }}>
              {v.split('.').slice(0, 2).join('.')}
              <button
                className="btn-icon"
                style={{ width: 14, height: 14, marginLeft: 2 }}
                onClick={() => void onRemove(v)}
                title="Uninstall"
              >
                <Trash2 style={{ width: 9, height: 9 }} />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
        {engine.downloadable && !engine.installed ? (
          <button className="btn btn-sm btn-primary" style={{ flex: 1 }} onClick={onDownload} disabled={busy || engine.downloading}>
            {busy ? <Spinner size={13} /> : <Download />} Install
          </button>
        ) : engine.downloadable ? (
          <button className="btn btn-sm btn-secondary" style={{ flex: 1 }} onClick={onDownload} disabled={busy}>
            <Download /> Add version
          </button>
        ) : engine.installed ? (
          <button className="btn btn-sm btn-secondary" style={{ flex: 1 }} disabled>
            <Check /> Detected
          </button>
        ) : (
          <button className="btn btn-sm btn-secondary" style={{ flex: 1 }} disabled title="Install from the official site">
            Not found
          </button>
        )}
      </div>
    </div>
  )
}
