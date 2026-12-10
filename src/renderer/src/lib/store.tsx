import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AppSettings,
  AppStats,
  EngineInfo,
  Extension,
  Group,
  Notification,
  Profile,
  ProxyConfig
} from '@shared/types'
import { api } from './api'

export interface Toast {
  id: string
  kind: 'success' | 'error' | 'info' | 'warning'
  title: string
  message?: string
}

interface StoreValue {
  ready: boolean
  profiles: Profile[]
  groups: Group[]
  proxies: ProxyConfig[]
  extensions: Extension[]
  engines: EngineInfo[]
  notifications: Notification[]
  settings: AppSettings | null
  stats: AppStats | null
  toasts: Toast[]
  showToast: (t: Omit<Toast, 'id'>) => void
  dismissToast: (id: string) => void
  refresh: {
    profiles: () => Promise<void>
    proxies: () => Promise<void>
    extensions: () => Promise<void>
    engines: () => Promise<void>
    notifications: () => Promise<void>
    stats: () => Promise<void>
    settings: () => Promise<void>
    groups: () => Promise<void>
  }
  unreadCount: number
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [proxies, setProxies] = useState<ProxyConfig[]>([])
  const [extensions, setExtensions] = useState<Extension[]>([])
  const [engines, setEngines] = useState<EngineInfo[]>([])
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [stats, setStats] = useState<AppStats | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastTimers = useRef(new Map<string, number>())

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
    const timer = toastTimers.current.get(id)
    if (timer) {
      window.clearTimeout(timer)
      toastTimers.current.delete(id)
    }
  }, [])

  const showToast = useCallback(
    (t: Omit<Toast, 'id'>) => {
      const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-3), { ...t, id }])
      const timeout = window.setTimeout(() => dismissToast(id), t.kind === 'error' ? 6000 : 3800)
      toastTimers.current.set(id, timeout)
    },
    [dismissToast]
  )

  const refresh = useMemo(
    () => ({
      profiles: async () => setProfiles(await api.profiles.list()),
      proxies: async () => setProxies(await api.proxies.list()),
      extensions: async () => setExtensions(await api.extensions.list()),
      engines: async () => setEngines(await api.engines.list()),
      notifications: async () => setNotifications(await api.notifications.list()),
      stats: async () => setStats(await api.app.stats()),
      settings: async () => setSettings(await api.app.settings()),
      groups: async () => setGroups(await api.profiles.groups())
    }),
    []
  )

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const [p, g, px, ex, en, n, s, st] = await Promise.all([
          api.profiles.list(),
          api.profiles.groups(),
          api.proxies.list(),
          api.extensions.list(),
          api.engines.list(),
          api.notifications.list(),
          api.app.settings(),
          api.app.stats()
        ])
        if (cancelled) return
        setProfiles(p)
        setGroups(g)
        setProxies(px)
        setExtensions(ex)
        setEngines(en)
        setNotifications(n)
        setSettings(s)
        setStats(st)
        setReady(true)
      } catch (err) {
        if (!cancelled) {
          showToast({ kind: 'error', title: 'Failed to load', message: String(err) })
          setReady(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [showToast])

  useEffect(() => {
    const off = api.onEvent((event: any) => {
      if (!event || typeof event !== 'object') return
      switch (event.type) {
        case 'profiles:changed':
          setProfiles(event.payload)
          void api.app.stats().then(setStats)
          break
        case 'profile:status':
          setProfiles((prev) =>
            prev.map((p) =>
              p.id === event.payload.profileId
                ? {
                    ...p,
                    status: event.payload.status,
                    runtime: event.payload.runtime ?? (event.payload.status === 'idle' ? undefined : p.runtime),
                    lastError: event.payload.error ?? (event.payload.status === 'running' ? undefined : p.lastError)
                  }
                : p
            )
          )
          void api.app.stats().then(setStats)
          break
        case 'history:bulk':
          void api.app.stats().then(setStats)
          break
        case 'proxies:changed':
          setProxies(event.payload)
          break
        case 'extensions:changed':
          setExtensions(event.payload)
          break
        case 'engines:changed':
          setEngines(event.payload)
          break
        case 'notification': {
          const n = event.payload as Notification
          setNotifications((prev) => [n, ...prev])
          if (n.kind === 'proxy-down') {
            showToast({ kind: 'error', title: n.title, message: n.message })
          } else if (n.kind === 'proxy-rotated') {
            const meta = n.meta as { previousIp?: string; newIp?: string } | undefined
            showToast({
              kind: 'warning',
              title: n.title,
              message: meta?.previousIp && meta?.newIp ? `${meta.previousIp} → ${meta.newIp}` : n.message
            })
          } else if (n.kind === 'success') {
            showToast({ kind: 'success', title: n.title, message: n.message })
          }
          break
        }
        case 'engine:progress':
          setEngines((prev) =>
            prev.map((e) =>
              e.id === event.payload.id
                ? {
                    ...e,
                    downloading: event.payload.downloading,
                    progress: event.payload.progress,
                    downloadError: event.payload.error
                  }
                : e
            )
          )
          break
        default:
          break
      }
    })
    return off
  }, [showToast])

  const value: StoreValue = {
    ready,
    profiles,
    groups,
    proxies,
    extensions,
    engines,
    notifications,
    settings,
    stats,
    toasts,
    showToast,
    dismissToast,
    refresh,
    unreadCount: notifications.filter((n) => !n.read).length
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}
