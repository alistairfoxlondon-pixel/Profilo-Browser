import React, { useEffect, useRef } from 'react'
import { Check, X, AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react'
import { useStore } from '../lib/store'

/* ---------------- Modal ---------------- */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 520
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
  footer?: React.ReactNode
  width?: number
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      const el = ref.current?.querySelector<HTMLElement>(
        'input:not([type=hidden]):not([readonly]), textarea, select'
      )
      el?.focus()
    }, 70)
    return () => window.clearTimeout(timer)
  }, [open])

  if (!open) return null

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal" style={{ maxWidth: width }} ref={ref} role="dialog" aria-modal="true">
        <div className="modal-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="modal-title truncate">{title}</div>
            {subtitle ? <div className="modal-sub">{subtitle}</div> : null}
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>
  )
}

/* ---------------- Switch ---------------- */
export function Switch({
  checked,
  onChange,
  disabled
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="switch"
      data-on={checked}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={disabled ? { opacity: 0.4, pointerEvents: 'none' } : undefined}
    />
  )
}

export function SwitchRow({
  title,
  description,
  checked,
  onChange,
  disabled
}: {
  title: string
  description?: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="switch-row">
      <div className="switch-row-text">
        <div className="switch-row-title">{title}</div>
        {description ? <div className="switch-row-desc">{description}</div> : null}
      </div>
      <Switch checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  )
}

/* ---------------- Checkbox ---------------- */
export function Checkbox({
  checked,
  onChange,
  label
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label?: string
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        background: 'none',
        border: 'none',
        padding: 0,
        color: 'inherit',
        fontSize: 'var(--fs-base)'
      }}
    >
      <span className="checkbox" data-checked={checked}>
        <Check strokeWidth={3.5} />
      </span>
      {label ? <span style={{ color: 'var(--text-secondary)' }}>{label}</span> : null}
    </button>
  )
}

/* ---------------- Field ---------------- */
export function Field({
  label,
  hint,
  children,
  style
}: {
  label?: string
  hint?: string
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  return (
    <div className="field" style={style}>
      {label ? <label className="field-label">{label}</label> : null}
      {children}
      {hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  )
}

/* ---------------- Section ---------------- */
export function Section({
  title,
  action,
  children
}: {
  title: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 'var(--s-3)' }}>
        <div className="section-title" style={{ margin: 0 }}>
          {title}
        </div>
        {action ? <div style={{ marginLeft: 'auto' }}>{action}</div> : null}
      </div>
      {children}
    </div>
  )
}

/* ---------------- Empty ---------------- */
export function Empty({
  icon,
  title,
  description,
  action
}: {
  icon: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {description ? <div className="empty-desc">{description}</div> : null}
      {action ? <div style={{ marginTop: 'var(--s-2)' }}>{action}</div> : null}
    </div>
  )
}

/* ---------------- Toasts ---------------- */
const TOAST_ICONS = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  warning: AlertTriangle
} as const

export function ToastStack() {
  const { toasts, dismissToast } = useStore()
  if (!toasts.length) return null
  return (
    <div className="toast-stack">
      {toasts.map((t) => {
        const Icon = TOAST_ICONS[t.kind]
        return (
          <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismissToast(t.id)}>
            <Icon className="toast-icon" />
            <div className="toast-body">
              <div className="toast-title">{t.title}</div>
              {t.message ? <div className="toast-msg">{t.message}</div> : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ---------------- Spinner ---------------- */
export function Spinner({ size = 14 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} />
}
