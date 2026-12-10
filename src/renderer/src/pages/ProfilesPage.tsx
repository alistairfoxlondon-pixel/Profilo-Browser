import React, { useMemo, useState } from 'react'
import {
  Plus,
  Search,
  Play,
  Square,
  MoreHorizontal,
  Copy,
  Trash2,
  FolderOpen,
  Star,
  LayoutGrid,
  List,
  Download,
  Upload,
  Pencil,
  PlayCircle,
  Globe2,
  Clock,
  Cpu,
  Sparkles,
  ShieldCheck,
  AlertTriangle
} from 'lucide-react'
import type { Profile } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useStore } from '../lib/store'
import { Empty, Modal, Spinner } from '../components/ui'
import { PlatformAvatar, StatusDot } from '../components/Brand'
import { EngineLogo } from '../components/EngineLogos'
import { engineLabel, platformLabel, timeAgo } from '../lib/format'
import ProfileEditor from '../components/ProfileEditor'

type ViewMode = 'grid' | 'list'

export default function ProfilesPage() {
  const { profiles, groups, proxies, refresh, showToast } = useStore()
  const [query, setQuery] = useState('')
  const [groupFilter, setGroupFilter] = useState<string>('all')
  const [view, setView] = useState<ViewMode>('grid')
  const [editing, setEditing] = useState<Profile | null>(null)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Profile | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return profiles.filter((p) => {
      if (groupFilter !== 'all' && p.groupId !== groupFilter) return false
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        p.fingerprint.userAgent.toLowerCase().includes(q) ||
        (p.fingerprint.platform ?? '').includes(q)
      )
    })
  }, [profiles, query, groupFilter])

  const runningCount = useMemo(() => profiles.filter((p) => p.status === 'running').length, [profiles])

  async function launch(profile: Profile): Promise<void> {
    if (busy[profile.id]) return
    setBusy((b) => ({ ...b, [profile.id]: true }))
    try {
      await api.profiles.launch(profile.id)
      showToast({ kind: 'success', title: 'Browser started', message: profile.name })
    } catch (err) {
      showToast({ kind: 'error', title: 'Could not start profile', message: errorMessage(err) })
    } finally {
      setBusy((b) => ({ ...b, [profile.id]: false }))
    }
  }

  async function stop(profile: Profile): Promise<void> {
    setBusy((b) => ({ ...b, [profile.id]: true }))
    try {
      await api.profiles.stop(profile.id)
      showToast({ kind: 'info', title: 'Browser stopped', message: profile.name })
    } catch (err) {
      showToast({ kind: 'error', title: 'Could not stop profile', message: errorMessage(err) })
    } finally {
      setBusy((b) => ({ ...b, [profile.id]: false }))
    }
  }

  async function remove(profile: Profile): Promise<void> {
    try {
      await api.profiles.remove(profile.id)
      showToast({ kind: 'success', title: 'Profile deleted', message: profile.name })
      await refresh.profiles()
    } catch (err) {
      showToast({ kind: 'error', title: 'Delete failed', message: errorMessage(err) })
    }
    setConfirmDelete(null)
  }

  async function duplicate(profile: Profile): Promise<void> {
    try {
      await api.profiles.duplicate(profile.id)
      await refresh.profiles()
      showToast({ kind: 'success', title: 'Profile duplicated', message: profile.name })
    } catch (err) {
      showToast({ kind: 'error', title: 'Duplicate failed', message: errorMessage(err) })
    }
    setMenuFor(null)
  }

  async function togglePaste(profile: Profile): Promise<void> {
    try {
      await api.profiles.update(profile.id, {
        settings: { ...profile.settings, pasteHumanized: !profile.settings.pasteHumanized }
      })
      await refresh.profiles()
      showToast({
        kind: 'success',
        title: profile.settings.pasteHumanized ? 'Human paste off' : 'Human paste on',
        message: profile.name
      })
    } catch (err) {
      showToast({ kind: 'error', title: 'Update failed', message: errorMessage(err) })
    }
    setMenuFor(null)
  }

  async function toggleFavorite(profile: Profile): Promise<void> {
    try {
      await api.profiles.update(profile.id, { favorite: !profile.favorite })
      await refresh.profiles()
    } catch (err) {
      showToast({ kind: 'error', title: 'Update failed', message: errorMessage(err) })
    }
    setMenuFor(null)
  }

  const proxyFor = (id?: string) => (id ? proxies.find((p) => p.id === id) : undefined)

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            <span className="page-title-icon">
              <LayoutGrid />
            </span>
            Profiles
          </h1>
          <span className="page-subtitle">
            {profiles.length} profile{profiles.length === 1 ? '' : 's'}
            {runningCount ? ` · ${runningCount} running` : ''}
          </span>
        </div>

        <div className="page-actions">
          <div className="search" style={{ width: 220 }}>
            <Search />
            <input
              className="input"
              placeholder="Search profiles…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="seg">
            <button
              className={`seg-btn${view === 'grid' ? ' active' : ''}`}
              onClick={() => setView('grid')}
              title="Grid view"
            >
              <LayoutGrid />
            </button>
            <button
              className={`seg-btn${view === 'list' ? ' active' : ''}`}
              onClick={() => setView('list')}
              title="List view"
            >
              <List />
            </button>
          </div>
          <button
            className="btn-icon"
            onClick={() => void api.profiles.importProfiles().then(() => refresh.profiles())}
            title="Import profiles"
          >
            <Upload />
          </button>
          <button
            className="btn-icon"
            onClick={() =>
              void api.profiles
                .exportProfiles()
                .then((r) => r.saved && showToast({ kind: 'success', title: 'Exported', message: `${r.count} profiles` }))
            }
            title="Export profiles"
          >
            <Download />
          </button>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Plus /> New profile
          </button>
        </div>
      </div>

      {groups.length > 1 ? (
        <div className="filter-bar">
          <button className={`chip interactive${groupFilter === 'all' ? ' active' : ''}`} onClick={() => setGroupFilter('all')}>
            All
            <span style={{ opacity: 0.6 }}>{profiles.length}</span>
          </button>
          {groups.map((g) => {
            const count = profiles.filter((p) => p.groupId === g.id).length
            return (
              <button
                key={g.id}
                className={`chip interactive${groupFilter === g.id ? ' active' : ''}`}
                onClick={() => setGroupFilter(g.id)}
              >
                <span style={{ width: 6, height: 6, borderRadius: 999, background: g.color }} />
                {g.name}
                <span style={{ opacity: 0.6 }}>{count}</span>
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="page-content">
        {!filtered.length ? (
          <Empty
            icon={<LayoutGrid />}
            title={profiles.length ? 'No profiles match' : 'No profiles yet'}
            description={
              profiles.length
                ? 'Adjust your search or group filter.'
                : 'Each profile is an isolated browser identity: its own fingerprint, proxy and storage.'
            }
            action={
              !profiles.length ? (
                <button className="btn btn-primary" onClick={() => setCreating(true)}>
                  <Plus /> Create profile
                </button>
              ) : undefined
            }
          />
        ) : view === 'grid' ? (
          <div className="grid grid-profiles">
            {filtered.map((p) => (
              <ProfileCard
                key={p.id}
                profile={p}
                proxy={proxyFor(p.proxyId)}
                busy={!!busy[p.id]}
                onLaunch={() => void launch(p)}
                onStop={() => void stop(p)}
                onEdit={() => setEditing(p)}
                onMenu={() => setMenuFor(menuFor === p.id ? null : p.id)}
                menuOpen={menuFor === p.id}
                onDuplicate={() => void duplicate(p)}
                onFavorite={() => void toggleFavorite(p)}
                onTogglePaste={() => void togglePaste(p)}
                onDelete={() => setConfirmDelete(p)}
                onOpenFolder={() => void api.profiles.openFolder(p.id)}
              />
            ))}
          </div>
        ) : (
          <ProfileTable profiles={filtered} proxies={proxies} busy={busy} onLaunch={launch} onStop={stop} onEdit={setEditing} />
        )}
      </div>

      <ProfileEditor
        open={creating || !!editing}
        profile={editing}
        onClose={() => {
          setCreating(false)
          setEditing(null)
        }}
      />

      <Modal
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title="Delete profile"
        subtitle="Cookies, storage and cache for this identity are removed."
        width={420}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setConfirmDelete(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={() => confirmDelete && void remove(confirmDelete)}>
              <Trash2 /> Delete
            </button>
          </>
        }
      >
        <div style={{ fontSize: 'var(--fs-base)', lineHeight: 1.6, color: 'var(--text-secondary)' }}>
          Delete <strong style={{ color: 'var(--text-primary)' }}>{confirmDelete?.name}</strong>? History collected
          from it stays in the History section.
        </div>
      </Modal>
    </div>
  )
}

/* ---------------- card ---------------- */

function ProfileCard({
  profile,
  proxy,
  busy,
  onLaunch,
  onStop,
  onEdit,
  onMenu,
  menuOpen,
  onDuplicate,
  onFavorite,
  onTogglePaste,
  onDelete,
  onOpenFolder
}: {
  profile: Profile
  proxy?: { label: string; country?: string; countryCode?: string; status: string; exitIp?: string }
  busy: boolean
  onLaunch: () => void
  onStop: () => void
  onEdit: () => void
  onMenu: () => void
  menuOpen: boolean
  onDuplicate: () => void
  onFavorite: () => void
  onTogglePaste: () => void
  onDelete: () => void
  onOpenFolder: () => void
}) {
  const running = profile.status === 'running'
  const starting = profile.status === 'starting'
  const stopping = profile.status === 'stopping'
  const failed = profile.status === 'error'
  const fp = profile.fingerprint
  const statusLabel = running ? 'Running' : starting ? 'Starting' : stopping ? 'Stopping' : failed ? 'Error' : 'Idle'

  return (
    <div
      className={`card profile-card${running ? ' is-running' : ''}${failed ? ' is-error' : ''}`}
      onDoubleClick={running ? undefined : onLaunch}
    >
      <div className="profile-card-head">
        <div className="profile-avatar-wrap">
          <PlatformAvatar platform={fp.platform} size={42} radius={12} />
          <span className="profile-engine-badge">
            <EngineLogo engine={profile.engine} size={13} />
          </span>
        </div>

        <div className="profile-card-title">
          <div className="profile-name-row">
            <span className="truncate profile-name">{profile.name}</span>
            {profile.favorite ? (
              <Star size={12} className="favorite-star" />
            ) : null}
          </div>
          <div className="profile-meta">
            <StatusDot status={profile.status} />
            <span className={`profile-state ${profile.status}`}>{statusLabel}</span>
            {running && profile.runtime?.exitIp ? (
              <>
                <span className="dot-sep">·</span>
                <span className="mono profile-ip">{profile.runtime.exitIp}</span>
              </>
            ) : (
              <>
                <span className="dot-sep">·</span>
                <span>{timeAgo(profile.lastUsedAt)}</span>
              </>
            )}
          </div>
        </div>

        <div style={{ position: 'relative' }}>
          <button className="btn-icon sm" onClick={onMenu} aria-label="More actions">
            <MoreHorizontal />
          </button>
          {menuOpen ? (
            <div className="context-menu" onMouseLeave={onMenu}>
              <button className="context-item" onClick={onEdit}>
                <Pencil /> Edit profile
              </button>
              <button className="context-item" onClick={onDuplicate}>
                <Copy /> Duplicate
              </button>
              <button className="context-item" onClick={onFavorite}>
                <Star /> {profile.favorite ? 'Remove favourite' : 'Add favourite'}
              </button>
              <button className="context-item" onClick={onTogglePaste}>
                <Sparkles /> Paste as Human: {profile.settings.pasteHumanized ? 'On' : 'Off'}
              </button>
              <button className="context-item" onClick={onOpenFolder}>
                <FolderOpen /> Data folder
              </button>
              <div className="context-divider" />
              <button className="context-item danger" onClick={onDelete}>
                <Trash2 /> Delete
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="profile-tags">
        <span className="mini-chip" title="Operating system">
          <Cpu />
          {platformLabel(fp.platform)}
        </span>
        <span className="mini-chip mono" title="Screen resolution">
          {fp.screenWidth}×{fp.screenHeight}
        </span>
        <span className={`mini-chip${proxy ? '' : ' muted'}`} title={proxy ? `${proxy.label}${proxy.exitIp ? ` · ${proxy.exitIp}` : ''}` : 'Direct connection'}>
          <Globe2 />
          {proxy ? (proxy.countryCode ?? proxy.label) : 'Direct'}
        </span>
        <span className="mini-chip" title="Timezone">
          <Clock />
          {fp.timezone.split('/').pop()?.replace(/_/g, ' ')}
        </span>
        {profile.settings.pasteHumanized ? (
          <span className="mini-chip accent" title="Paste as Human is on">
            <Sparkles />
            Human
          </span>
        ) : null}
      </div>

      {failed && profile.lastError ? (
        <div className="profile-error">
          <AlertTriangle size={12} />
          <span className="truncate">{profile.lastError}</span>
        </div>
      ) : null}

      <div className="profile-actions">
        {running || starting ? (
          <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={onStop} disabled={stopping || busy}>
            {busy || stopping ? <Spinner /> : <Square />} Stop
          </button>
        ) : (
          <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={onLaunch} disabled={busy}>
            {busy ? <Spinner /> : <Play />} Open
          </button>
        )}
        <button className="btn btn-secondary btn-sm" onClick={onEdit} title="Edit profile">
          <Pencil />
        </button>
        <span className="profile-shield" title="Fingerprint isolation active">
          <ShieldCheck />
        </span>
      </div>
    </div>
  )
}

/* ---------------- table ---------------- */

function ProfileTable({
  profiles,
  proxies,
  busy,
  onLaunch,
  onStop,
  onEdit
}: {
  profiles: Profile[]
  proxies: { id: string; label: string; countryCode?: string }[]
  busy: Record<string, boolean>
  onLaunch: (p: Profile) => Promise<void>
  onStop: (p: Profile) => Promise<void>
  onEdit: (p: Profile) => void
}) {
  return (
    <div className="card table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th style={{ width: 40 }} />
            <th>Name</th>
            <th>Browser</th>
            <th>Device</th>
            <th>Proxy</th>
            <th>Timezone</th>
            <th>Last used</th>
            <th style={{ width: 120, textAlign: 'right' }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {profiles.map((p) => {
            const proxy = proxies.find((x) => x.id === p.proxyId)
            const running = p.status === 'running'
            return (
              <tr key={p.id} onDoubleClick={() => void onLaunch(p)}>
                <td>
                  <div className="profile-avatar-wrap" style={{ width: 30, height: 30 }}>
                    <PlatformAvatar platform={p.fingerprint.platform} size={30} radius={9} />
                    <span className="profile-engine-badge small">
                      <EngineLogo engine={p.engine} size={10} />
                    </span>
                  </div>
                </td>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <StatusDot status={p.status} />
                    <span style={{ fontWeight: 500 }}>{p.name}</span>
                    {p.favorite ? <Star size={11} className="favorite-star" /> : null}
                  </div>
                </td>
                <td style={{ color: 'var(--text-secondary)' }}>{engineLabel(p.engine)}</td>
                <td style={{ color: 'var(--text-secondary)' }}>{platformLabel(p.fingerprint.platform)}</td>
                <td style={{ color: 'var(--text-secondary)' }}>{proxy?.countryCode ?? proxy?.label ?? '—'}</td>
                <td className="mono" style={{ color: 'var(--text-tertiary)', fontSize: 'var(--fs-xs)' }}>
                  {p.fingerprint.timezone}
                </td>
                <td style={{ color: 'var(--text-tertiary)' }}>{timeAgo(p.lastUsedAt)}</td>
                <td>
                  <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                    <button className="btn-icon sm" onClick={() => onEdit(p)} title="Edit">
                      <Pencil />
                    </button>
                    {running ? (
                      <button className="btn-icon sm" onClick={() => void onStop(p)} title="Stop">
                        {busy[p.id] ? <Spinner size={13} /> : <Square />}
                      </button>
                    ) : (
                      <button className="btn-icon sm" onClick={() => void onLaunch(p)} title="Open">
                        {busy[p.id] ? <Spinner size={13} /> : <PlayCircle />}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
