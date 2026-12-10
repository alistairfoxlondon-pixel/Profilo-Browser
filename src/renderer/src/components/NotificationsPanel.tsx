import React, { useEffect } from 'react'
import { Bell, X, AlertTriangle, ArrowRightLeft, CheckCircle2, Info, AlertCircle } from 'lucide-react'
import { api } from '../lib/api'
import { useStore } from '../lib/store'
import { timeAgo } from '../lib/format'

const ICONS = {
  'proxy-down': AlertCircle,
  'proxy-rotated': ArrowRightLeft,
  success: CheckCircle2,
  error: AlertCircle,
  info: Info
} as const

const COLORS = {
  'proxy-down': 'var(--danger)',
  'proxy-rotated': 'var(--warning)',
  success: 'var(--success)',
  error: 'var(--danger)',
  info: 'var(--info)'
} as const

export default function NotificationsPanel({ onClose }: { onClose: () => void }) {
  const { notifications, refresh, unreadCount } = useStore()

  useEffect(() => {
    void api.notifications.markRead().then(() => refresh.notifications())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div
        style={{ position: 'fixed', inset: 0, zIndex: 850 }}
        onMouseDown={onClose}
        aria-hidden
      />
      <div className="drawer" style={{ width: 380, zIndex: 860 }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <Bell size={16} style={{ color: 'var(--text-secondary)' }} />
          <div style={{ flex: 1 }}>
            <div className="modal-title" style={{ fontSize: 'var(--fs-md)' }}>
              Notifications
            </div>
            <div className="modal-sub">{unreadCount ? `${unreadCount} unread` : 'All caught up'}</div>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 'var(--s-3)' }}>
          {!notifications.length ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                padding: 'var(--s-8) var(--s-4)',
                color: 'var(--text-tertiary)',
                textAlign: 'center'
              }}
            >
              <Bell size={26} style={{ opacity: 0.4 }} />
              <div style={{ fontSize: 'var(--fs-sm)' }}>Proxy events will appear here.</div>
            </div>
          ) : (
            notifications.map((n) => {
              const Icon = ICONS[n.kind] ?? Info
              const color = COLORS[n.kind] ?? 'var(--info)'
              return (
                <div
                  key={n.id}
                  style={{
                    display: 'flex',
                    gap: 10,
                    padding: 'var(--s-3)',
                    borderRadius: 'var(--r-md)',
                    background: n.read ? 'transparent' : 'var(--bg-raised)',
                    marginBottom: 2
                  }}
                >
                  <Icon size={15} style={{ color, flexShrink: 0, marginTop: 1 }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 'var(--fs-base)', fontWeight: 500 }}>{n.title}</div>
                    <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-tertiary)', lineHeight: 1.5, marginTop: 1 }}>
                      {n.message}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-quaternary)', marginTop: 4 }}>
                      {timeAgo(n.createdAt)}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>

        {notifications.length ? (
          <div className="modal-footer">
            <button
              className="btn btn-sm btn-ghost"
              onClick={async () => {
                await api.notifications.clear()
                await refresh.notifications()
              }}
            >
              Clear all
            </button>
          </div>
        ) : null}
      </div>
    </>
  )
}
