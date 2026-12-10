import React, { useEffect, useState } from 'react'
import { FolderOpen, KeyRound, ShieldCheck, Bell, Clock, Database, Info, Copy, Check, Sparkles, Settings as SettingsIcon } from 'lucide-react'
import { api, errorMessage } from '../lib/api'
import { useStore } from '../lib/store'
import { Field, Section, SwitchRow } from '../components/ui'

export default function SettingsPage() {
  const { settings, refresh, showToast } = useStore()
  const [licenseKey, setLicenseKey] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [machineId, setMachineId] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void api.app.machineId().then(setMachineId).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (settings?.licenseKey) setLicenseKey(settings.licenseKey)
  }, [settings?.licenseKey])

  if (!settings) return null

  async function patch(update: Parameters<typeof api.app.updateSettings>[0]): Promise<void> {
    try {
      await api.app.updateSettings(update)
      await refresh.settings()
    } catch (err) {
      showToast({ kind: 'error', title: 'Could not save', message: errorMessage(err) })
    }
  }

  async function verify(): Promise<void> {
    setVerifying(true)
    try {
      const info = await api.app.verifyLicense(licenseKey.trim())
      await refresh.settings()
      if (info.valid) {
        showToast({ kind: 'success', title: 'License activated', message: `${info.tier.toUpperCase()} plan` })
      } else {
        showToast({ kind: 'error', title: 'License rejected', message: info.reason ?? 'Invalid key' })
      }
    } catch (err) {
      showToast({ kind: 'error', title: 'Verification failed', message: errorMessage(err) })
    } finally {
      setVerifying(false)
    }
  }

  async function copyMachineId(): Promise<void> {
    try {
      await navigator.clipboard.writeText(machineId)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            <span className="page-title-icon">
              <SettingsIcon />
            </span>
            Settings
          </h1>
        </div>
      </div>

      <div className="page-content">
        <div className="settings-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-6)' }}>
            <Section title={<><Bell />Proxy monitoring</>}>
              <div className="card" style={{ padding: '0 var(--s-4)' }}>
                <SwitchRow
                  title="Live proxy monitoring"
                  description="Detect when a proxy goes offline or rotates its exit IP while a profile is running."
                  checked={settings.proxyMonitorEnabled}
                  onChange={(v) => void patch({ proxyMonitorEnabled: v })}
                />
                <div className="switch-row">
                  <div className="switch-row-text">
                    <div className="switch-row-title">Check interval</div>
                    <div className="switch-row-desc">How often each running profile's exit IP is re-resolved.</div>
                  </div>
                  <select
                    className="select"
                    style={{ width: 130 }}
                    value={settings.proxyMonitorInterval}
                    onChange={(e) => void patch({ proxyMonitorInterval: Number(e.target.value) })}
                  >
                    {[30, 60, 120, 300, 600].map((s) => (
                      <option key={s} value={s}>
                        {s < 60 ? `${s} seconds` : `${s / 60} minutes`}
                      </option>
                    ))}
                  </select>
                </div>
                <SwitchRow
                  title="Desktop notifications"
                  description="Surface proxy events as in-app toasts."
                  checked={settings.notificationsEnabled}
                  onChange={(v) => void patch({ notificationsEnabled: v })}
                />
              </div>
            </Section>

            <Section title={<><Clock />History</>}>
              <div className="card" style={{ padding: '0 var(--s-4)' }}>
                <div className="switch-row">
                  <div className="switch-row-text">
                    <div className="switch-row-title">Retention</div>
                    <div className="switch-row-desc">Entries older than this are pruned during maintenance.</div>
                  </div>
                  <select
                    className="select"
                    style={{ width: 140 }}
                    value={settings.historyRetentionDays}
                    onChange={(e) => void patch({ historyRetentionDays: Number(e.target.value) })}
                  >
                    {[7, 30, 90, 180, 365, 3650].map((d) => (
                      <option key={d} value={d}>
                        {d >= 365 ? `${d / 365} year${d > 365 ? 's' : ''}` : `${d} days`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </Section>

            <Section title={<><Sparkles />Defaults</>}>
              <div className="card" style={{ padding: '0 var(--s-4)' }}>
                <div className="switch-row">
                  <div className="switch-row-text">
                    <div className="switch-row-title">Default engine</div>
                    <div className="switch-row-desc">Preselected when creating a new profile.</div>
                  </div>
                  <select
                    className="select"
                    style={{ width: 160 }}
                    value={settings.defaultEngine}
                    onChange={(e) => void patch({ defaultEngine: e.target.value as typeof settings.defaultEngine })}
                  >
                    <option value="joe">Joe Browser</option>
                    <option value="chrome">Google Chrome</option>
                    <option value="chromium">Chromium</option>
                    <option value="brave">Brave</option>
                    <option value="edge">Microsoft Edge</option>
                    <option value="opera">Opera</option>
                    <option value="firefox">Firefox</option>
                  </select>
                </div>
                <SwitchRow
                  title="Hardware acceleration"
                  description="Disable only if you see rendering glitches."
                  checked={settings.hardwareAcceleration}
                  onChange={(v) => void patch({ hardwareAcceleration: v })}
                />
              </div>
            </Section>

            <Section title={<><Database />Data</>}>
              <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Database size={15} style={{ color: 'var(--text-tertiary)' }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 'var(--fs-base)', fontWeight: 500 }}>Data directory</div>
                    <div className="mono truncate" style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                      {settings.dataDir}
                    </div>
                  </div>
                  <button className="btn btn-sm btn-secondary" onClick={() => void api.app.openPath(settings.dataDir)}>
                    <FolderOpen /> Open
                  </button>
                </div>
              </div>
            </Section>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-6)' }}>
            <Section title={<><ShieldCheck />License</>}>
              <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-4)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <ShieldCheck
                    size={17}
                    style={{ color: settings.licenseValid ? 'var(--success)' : 'var(--text-tertiary)' }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>
                      {settings.licenseTier} plan
                    </div>
                    <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-tertiary)' }}>
                      {settings.licenseValid
                        ? settings.licenseExpiresAt
                          ? `Expires ${new Date(settings.licenseExpiresAt).toLocaleDateString()}`
                          : 'Active'
                        : 'Community edition limits apply'}
                    </div>
                  </div>
                </div>

                <Field label="License key">
                  <input
                    className="input mono"
                    value={licenseKey}
                    onChange={(e) => setLicenseKey(e.target.value)}
                    placeholder="Paste your license key"
                    spellCheck={false}
                  />
                </Field>
                <button className="btn btn-primary" onClick={() => void verify()} disabled={verifying || !licenseKey.trim()}>
                  <KeyRound /> {verifying ? 'Verifying…' : 'Activate'}
                </button>

                <div className="divider" />

                <div>
                  <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-tertiary)', marginBottom: 6 }}>
                    Machine ID (for machine-bound licenses)
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="input mono" readOnly value={machineId} style={{ fontSize: 10 }} />
                    <button className="btn btn-secondary" onClick={() => void copyMachineId()} title="Copy">
                      {copied ? <Check /> : <Copy />}
                    </button>
                  </div>
                </div>
              </div>
            </Section>


            <Section title={<><Info />About</>}>
              <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Info size={14} style={{ color: 'var(--text-tertiary)' }} />
                  <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                    GPT Browser 1.0.0 · MIT licensed
                  </span>
                </div>
                <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-tertiary)', lineHeight: 1.65 }}>
                  Fingerprint engine, Joe Browser and history run entirely on this device.
                  No profile data leaves your machine.
                </div>
              </div>
            </Section>
          </div>
        </div>
      </div>
    </div>
  )
}
