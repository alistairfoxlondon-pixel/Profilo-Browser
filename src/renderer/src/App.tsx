import React, { useEffect, useMemo, useState } from 'react'
import {
  LayoutGrid,
  History,
  Network,
  Puzzle,
  Globe2,
  Settings as SettingsIcon,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Zap,
  Sparkles
} from 'lucide-react'
import { useStore } from './lib/store'
import { ToastStack } from './components/ui'
import { BrandMark } from './components/Brand'
import ProfilesPage from './pages/ProfilesPage'
import HistoryPage from './pages/HistoryPage'
import ProxiesPage from './pages/ProxiesPage'
import ExtensionsPage from './pages/ExtensionsPage'
import EnginesPage from './pages/EnginesPage'
import SettingsPage from './pages/SettingsPage'
import NotificationsPanel from './components/NotificationsPanel'

export type Route = 'profiles' | 'history' | 'proxies' | 'extensions' | 'engines' | 'settings'

const NAV: { id: Route; label: string; icon: React.ElementType; section: string }[] = [
  { id: 'profiles', label: 'Profiles', icon: LayoutGrid, section: 'Workspace' },
  { id: 'history', label: 'History', icon: History, section: 'Workspace' },
  { id: 'proxies', label: 'Proxies', icon: Network, section: 'Workspace' },
  { id: 'extensions', label: 'Extensions', icon: Puzzle, section: 'Workspace' },
  { id: 'engines', label: 'Browsers', icon: Globe2, section: 'System' },
  { id: 'settings', label: 'Settings', icon: SettingsIcon, section: 'System' }
]

export default function App() {
  const { ready, profiles, proxies, extensions, stats, settings, unreadCount } = useStore()
  const [route, setRoute] = useState<Route>('profiles')
  const [collapsed, setCollapsed] = useState(false)
  const [showNotifications, setShowNotifications] = useState(false)

  const runningCount = useMemo(
    () => profiles.filter((p) => p.status === 'running' || p.status === 'starting').length,
    [profiles]
  )

  const healthyProxies = useMemo(() => proxies.filter((p) => p.status === 'ok').length, [proxies])

  const counts: Record<Route, number | undefined> = {
    profiles: profiles.length || undefined,
    history: stats?.historyCount,
    proxies: proxies.length || undefined,
    extensions: extensions.length || undefined,
    engines: undefined,
    settings: undefined
  }

  // global shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey)) return
      const map: Record<string, Route> = {
        '1': 'profiles',
        '2': 'history',
        '3': 'proxies',
        '4': 'extensions',
        '5': 'engines',
        ',': 'settings'
      }
      if (map[e.key]) {
        e.preventDefault()
        setRoute(map[e.key])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const off = (window as any).gpt?.onEvent?.((ev: any) => {
      if (ev?.type === 'menu:new-profile') setRoute('profiles')
    })
    return () => {
      if (typeof off === 'function') off()
    }
  }, [])

  if (!ready) {
    return (
      <div className="app">
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--text-tertiary)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            <BrandMark size={40} />
            <div style={{ fontSize: 'var(--fs-sm)' }}>Starting GPT Browser…</div>
          </div>
        </div>
      </div>
    )
  }

  const sections = ['Workspace', 'System']

  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar-brand">
          <BrandMark />
          <div className="brand-name">
            GPT <span>Browser</span>
          </div>
        </div>

        <div className="titlebar-center">
          <div className="status-pill">
            <span className={`status-seg${runningCount ? ' live' : ''}`}>
              <Zap />
              {runningCount} running
            </span>
            <span className="status-divider" />
            <span className={`status-seg${healthyProxies ? ' live' : ''}`}>
              <ShieldCheck />
              {healthyProxies}/{proxies.length} proxies
            </span>
            <span className="status-divider" />
            <span className="status-seg accent">
              <Sparkles />
              Isolated
            </span>
          </div>
        </div>

        <div className="titlebar-right">
          <button
            className="btn-icon tooltip-host"
            data-tip="Notifications"
            onClick={() => setShowNotifications((v) => !v)}
            style={{ position: 'relative' }}
          >
            <Bell />
            {unreadCount > 0 ? (
              <span
                style={{
                  position: 'absolute',
                  top: 4,
                  right: 4,
                  minWidth: 14,
                  height: 14,
                  padding: '0 3px',
                  borderRadius: 999,
                  background: 'var(--danger)',
                  color: '#fff',
                  fontSize: 9,
                  fontWeight: 700,
                  display: 'grid',
                  placeItems: 'center',
                  lineHeight: 1
                }}
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            ) : null}
          </button>
        </div>
      </header>

      <div className="app-body">
        <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
          <nav className="sidebar-nav">
            {sections.map((section) => (
              <React.Fragment key={section}>
                <div className="nav-section">{section}</div>
                {NAV.filter((n) => n.section === section).map((item) => {
                  const Icon = item.icon
                  const count = counts[item.id]
                  return (
                    <button
                      key={item.id}
                      className={`nav-item${route === item.id ? ' active' : ''}`}
                      onClick={() => setRoute(item.id)}
                      title={collapsed ? item.label : undefined}
                    >
                      <Icon />
                      <span className="nav-label">{item.label}</span>
                      {count ? <span className="nav-count">{count > 999 ? '999+' : count}</span> : null}
                    </button>
                  )
                })}
              </React.Fragment>
            ))}
          </nav>

          <div className="sidebar-footer">
            <button
              className="license-pill"
              onClick={() => setRoute('settings')}
              title={collapsed ? `${settings?.licenseTier ?? 'free'} plan` : undefined}
            >
              <ShieldCheck
                size={15}
                style={{ color: settings?.licenseValid ? 'var(--success)' : 'var(--text-tertiary)', flexShrink: 0 }}
              />
              <div className="license-pill-text">
                <span className="license-tier" style={{ textTransform: 'capitalize' }}>
                  {settings?.licenseTier ?? 'Free'}
                </span>
              </div>
            </button>
            <button
              className="nav-item"
              onClick={() => setCollapsed((v) => !v)}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              <span className="nav-label">Collapse</span>
            </button>
          </div>
        </aside>

        <main className="main">
          {route === 'profiles' && <ProfilesPage />}
          {route === 'history' && <HistoryPage />}
          {route === 'proxies' && <ProxiesPage />}
          {route === 'extensions' && <ExtensionsPage />}
          {route === 'engines' && <EnginesPage />}
          {route === 'settings' && <SettingsPage />}
        </main>
      </div>

      {showNotifications && <NotificationsPanel onClose={() => setShowNotifications(false)} />}
      <ToastStack />
    </div>
  )
}
