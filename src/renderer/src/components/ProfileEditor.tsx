import React, { useEffect, useMemo, useState } from 'react'
import { Dices, Monitor, Cpu, Globe2, Shield, Settings2, Sparkles, AlertTriangle } from 'lucide-react'
import type { EngineId, FingerprintConfig, PlatformId, Profile } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useStore } from '../lib/store'
import { Field, Modal, Spinner, Switch, SwitchRow } from './ui'
import { PlatformIcon } from './Brand'
import { EngineLogo } from './EngineLogos'
import { platformLabel } from '../lib/format'

type Tab = 'general' | 'fingerprint' | 'proxy' | 'advanced'

const PLATFORMS: { id: PlatformId; label: string }[] = [
  { id: 'windows', label: 'Windows 11' },
  { id: 'macos', label: 'macOS Sonoma' },
  { id: 'linux', label: 'Linux (Ubuntu)' },
  { id: 'android', label: 'Android 14' },
  { id: 'ipados', label: 'iPadOS 17' }
]

const ENGINES: { id: EngineId; label: string }[] = [
  { id: 'joe', label: 'Joe Browser' },
  { id: 'chrome', label: 'Google Chrome' },
  { id: 'chromium', label: 'Chromium' },
  { id: 'brave', label: 'Brave' },
  { id: 'edge', label: 'Microsoft Edge' },
  { id: 'opera', label: 'Opera' },
  { id: 'firefox', label: 'Firefox' }
]

const GPU_CHOICES: Record<string, { vendor: string; renderer: string; label: string }[]> = {
  windows: [
    { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'NVIDIA RTX 3060' },
    { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'NVIDIA RTX 4060' },
    { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'NVIDIA GTX 1660S' },
    { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'Intel UHD 630' },
    { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'Intel Iris Xe' },
    { vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', label: 'AMD RX 6700 XT' }
  ],
  macos: [
    { vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)', label: 'Apple M1' },
    { vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', label: 'Apple M2' },
    { vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)', label: 'Apple M3 Pro' }
  ],
  linux: [
    { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', label: 'Mesa UHD 620' },
    { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1050 Ti/PCIe/SSE2, OpenGL 4.5)', label: 'GTX 1050 Ti' }
  ],
  android: [
    { vendor: 'Qualcomm', renderer: 'Adreno (TM) 740', label: 'Adreno 740' },
    { vendor: 'Qualcomm', renderer: 'Adreno (TM) 730', label: 'Adreno 730' },
    { vendor: 'ARM', renderer: 'Mali-G715 MC11', label: 'Mali G715' }
  ],
  ipados: [{ vendor: 'Apple Inc.', renderer: 'Apple GPU', label: 'Apple GPU' }]
}

export default function ProfileEditor({
  open,
  profile,
  onClose
}: {
  open: boolean
  profile: Profile | null
  onClose: () => void
}) {
  const { proxies, groups, refresh, showToast, extensions } = useStore()
  const [tab, setTab] = useState<Tab>('general')
  const [saving, setSaving] = useState(false)

  const [name, setName] = useState('')
  const [engine, setEngine] = useState<EngineId>('joe')
  const [platform, setPlatform] = useState<PlatformId>('windows')
  const [proxyId, setProxyId] = useState<string>('')
  const [groupId, setGroupId] = useState<string>('')
  const [startUrls, setStartUrls] = useState('')
  const [notes, setNotes] = useState('')
  const [tags, setTags] = useState('')
  const [fp, setFp] = useState<FingerprintConfig | null>(null)
  const [settings, setSettings] = useState<Profile['settings'] | null>(null)

  useEffect(() => {
    if (!open) return
    setTab('general')
    if (profile) {
      setName(profile.name)
      setEngine(profile.engine)
      setPlatform(profile.fingerprint.platform)
      setProxyId(profile.proxyId ?? '')
      setGroupId(profile.groupId ?? '')
      setStartUrls(profile.startUrls.join('\n'))
      setNotes(profile.notes)
      setTags(profile.tags.join(', '))
      setFp({ ...profile.fingerprint })
      setSettings({ ...profile.settings })
    } else {
      setName('')
      setEngine('joe')
      setPlatform('windows')
      setProxyId('')
      setGroupId(groups[0]?.id ?? '')
      setStartUrls('')
      setNotes('')
      setTags('')
      setFp(null)
      setSettings({
        blockImages: false,
        blockMedia: false,
        blockWebfonts: false,
        memoryLimitMb: 0,
        pasteHumanized: true,
        suppressDialogs: false,
        extensionIds: [],
        restoreSession: true,
        portScanProtection: true
      })
    }
  }, [open, profile, groups])

  // generate a preview fingerprint for new profiles / platform changes
  useEffect(() => {
    if (!open) return
    if (profile) return
    let cancelled = false
    void (async () => {
      try {
        const generated = await api.fingerprint.generate({ platform, engine, proxyId: proxyId || undefined })
        if (!cancelled) setFp(generated)
      } catch {
        /* ignore */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, platform, engine, proxyId, profile])

  const gpuChoices = useMemo(() => GPU_CHOICES[platform] ?? GPU_CHOICES.windows, [platform])

  async function regenerate(): Promise<void> {
    try {
      const generated = await api.fingerprint.generate({ platform, engine, proxyId: proxyId || undefined })
      setFp(generated)
      showToast({ kind: 'success', title: 'Fingerprint regenerated' })
    } catch (err) {
      showToast({ kind: 'error', title: 'Regenerate failed', message: errorMessage(err) })
    }
  }

  async function save(): Promise<void> {
    if (!fp) return
    if (!name.trim()) {
      showToast({ kind: 'error', title: 'Name is required' })
      setTab('general')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        engine,
        fingerprint: { ...fp, platform },
        proxyId: proxyId || undefined,
        groupId: groupId || undefined,
        startUrls: startUrls
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        notes,
        tags: tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        settings: settings ?? undefined
      }

      if (profile) {
        await api.profiles.update(profile.id, payload as Partial<Profile>)
      } else {
        // create returns the new profile, so the tuned fingerprint is applied to
        // exactly that record - no name-based guessing.
        const created = await api.profiles.create({
          name: payload.name,
          engine: payload.engine,
          platform,
          proxyId: payload.proxyId,
          startUrls: payload.startUrls,
          groupId: payload.groupId,
          tags: payload.tags
        })
        await api.profiles.update(created.id, {
          fingerprint: payload.fingerprint,
          notes: payload.notes,
          settings: payload.settings
        } as Partial<Profile>)
      }

      await refresh.profiles()
      showToast({ kind: 'success', title: profile ? 'Profile updated' : 'Profile created', message: payload.name })
      onClose()
    } catch (err) {
      showToast({ kind: 'error', title: 'Save failed', message: errorMessage(err) })
    } finally {
      setSaving(false)
    }
  }

  const setF = <K extends keyof FingerprintConfig>(key: K, value: FingerprintConfig[K]): void => {
    setFp((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  const chromeExtensions = extensions.filter((e) => e.installed && e.browser === 'chrome')

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={profile ? 'Edit profile' : 'New profile'}
      subtitle={profile ? profile.name : undefined}
      width={760}
      footer={
        <>
          {!profile ? (
            <button className="btn btn-secondary left" onClick={() => void regenerate()}>
              <Dices /> Regenerate
            </button>
          ) : null}
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? <Spinner /> : null}
            {profile ? 'Save changes' : 'Create profile'}
          </button>
        </>
      }
    >
      <div className="tabs">
        {(
          [
            { id: 'general', label: 'General', icon: Settings2 },
            { id: 'fingerprint', label: 'Fingerprint', icon: FingerprintIcon },
            { id: 'proxy', label: 'Network', icon: Globe2 },
            { id: 'advanced', label: 'Advanced', icon: Shield }
          ] as { id: Tab; label: string; icon: React.ElementType }[]
        ).map((t) => {
          const Icon = t.icon
          return (
            <button key={t.id} className={`tab${tab === t.id ? ' active' : ''}`} onClick={() => setTab(t.id)}>
              <Icon /> {t.label}
            </button>
          )
        })}
      </div>

      <div style={{ paddingTop: 'var(--s-4)', display: 'flex', flexDirection: 'column', gap: 'var(--s-4)' }}>
        {tab === 'general' ? (
          <>
            <Field label="Profile name">
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Shop Account — US"
                maxLength={64}
              />
            </Field>

            <div className="grid grid-2" style={{ gap: 'var(--s-4)' }}>
              <Field label="Browser engine">
                <div className="engine-picker">
                  {ENGINES.map((e) => (
                    <button
                      key={e.id}
                      className={`engine-option${engine === e.id ? ' active' : ''}`}
                      onClick={() => setEngine(e.id)}
                    >
                      <EngineLogo engine={e.id} size={22} />
                      <span className="truncate">{e.label}</span>
                    </button>
                  ))}
                </div>
                {engine === 'firefox' ? (
                  <div className="inline-note warn">
                    <AlertTriangle />
                    <span>Firefox has no DevTools protocol: fingerprint overrides and Human paste run on Chromium engines only.</span>
                  </div>
                ) : null}
              </Field>

              <Field label="Device profile" hint="Sets user-agent, screen, GPU and touch together.">
                <div className="platform-picker">
                  {PLATFORMS.map((p) => (
                    <button
                      key={p.id}
                      className={`platform-option${platform === p.id ? ' active' : ''}`}
                      onClick={() => setPlatform(p.id)}
                    >
                      <PlatformIcon platform={p.id} size={20} />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </Field>
            </div>

            <div className="grid grid-2" style={{ gap: 'var(--s-4)' }}>
              <Field label="Group">
                <select className="select" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Tags" hint="Comma separated.">
                <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="shop, us, adwords" />
              </Field>
            </div>

            <Field label="Startup URLs" hint="One per line.">
              <textarea
                className="textarea"
                value={startUrls}
                onChange={(e) => setStartUrls(e.target.value)}
                placeholder={'https://browserscan.net\nhttps://iphey.com'}
                rows={3}
              />
            </Field>

            <Field label="Notes">
              <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Optional internal notes" />
            </Field>
          </>
        ) : null}

        {tab === 'fingerprint' && fp ? (
          <>
            <div className="fp-summary">
              <div className="fp-summary-item">
                <PlatformIcon platform={platform} size={16} />
                <div>
                  <div className="fp-k">Device</div>
                  <div className="fp-v">{platformLabel(platform)}</div>
                </div>
              </div>
              <div className="fp-summary-item">
                <Monitor size={16} />
                <div>
                  <div className="fp-k">Screen</div>
                  <div className="fp-v">
                    {fp.screenWidth}×{fp.screenHeight} @ {fp.devicePixelRatio}x
                  </div>
                </div>
              </div>
              <div className="fp-summary-item">
                <Cpu size={16} />
                <div>
                  <div className="fp-k">Hardware</div>
                  <div className="fp-v">
                    {fp.hardwareConcurrency} cores · {fp.deviceMemory} GB
                  </div>
                </div>
              </div>
              <div className="fp-summary-item">
                <Globe2 size={16} />
                <div>
                  <div className="fp-k">Locale</div>
                  <div className="fp-v">{fp.locale}</div>
                </div>
              </div>
            </div>

            <Field label="User agent" hint="Auto-generated to match the device.">
              <div className="input-group">
                <input className="input mono" value={fp.userAgent} onChange={(e) => setF('userAgent', e.target.value)} />
                <button className="btn btn-secondary" onClick={() => void regenerate()} title="Regenerate">
                  <Dices />
                </button>
              </div>
            </Field>

            <div className="grid grid-3" style={{ gap: 'var(--s-3)' }}>
              <Field label="Cores">
                <select className="select" value={fp.hardwareConcurrency} onChange={(e) => setF('hardwareConcurrency', Number(e.target.value))}>
                  {[2, 4, 6, 8, 10, 12, 16].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Memory" hint="Browsers cap this hint at 8 GB.">
                <select className="select" value={Math.min(fp.deviceMemory, 8)} onChange={(e) => setF('deviceMemory', Number(e.target.value))}>
                  {[2, 4, 8].map((n) => (
                    <option key={n} value={n}>
                      {n} GB
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Colour depth">
                <select className="select" value={fp.colorDepth} onChange={(e) => setF('colorDepth', Number(e.target.value))}>
                  <option value={24}>24 bit</option>
                  <option value={30}>30 bit</option>
                </select>
              </Field>
            </div>

            <div className="grid grid-3" style={{ gap: 'var(--s-3)' }}>
              <Field label="Screen width">
                <input
                  className="input"
                  type="number"
                  value={fp.screenWidth}
                  onChange={(e) => setF('screenWidth', Number(e.target.value) || 1920)}
                />
              </Field>
              <Field label="Screen height">
                <input
                  className="input"
                  type="number"
                  value={fp.screenHeight}
                  onChange={(e) => setF('screenHeight', Number(e.target.value) || 1080)}
                />
              </Field>
              <Field label="Pixel ratio">
                <input
                  className="input"
                  type="number"
                  step="0.25"
                  value={fp.devicePixelRatio}
                  onChange={(e) => setF('devicePixelRatio', Number(e.target.value) || 1)}
                />
              </Field>
            </div>

            <Field label="GPU renderer" hint="Vendor string is derived automatically from the renderer.">
              <select
                className="select"
                value={fp.gpuRenderer}
                onChange={(e) => {
                  const choice = gpuChoices.find((g) => g.renderer === e.target.value)
                  setFp((prev) =>
                    prev
                      ? { ...prev, gpuRenderer: e.target.value, gpuVendor: choice?.vendor ?? prev.gpuVendor }
                      : prev
                  )
                }}
              >
                {gpuChoices.map((g) => (
                  <option key={g.renderer} value={g.renderer}>
                    {g.label}
                  </option>
                ))}
                {!gpuChoices.some((g) => g.renderer === fp.gpuRenderer) ? (
                  <option value={fp.gpuRenderer}>{fp.gpuRenderer.slice(0, 40)}…</option>
                ) : null}
              </select>
            </Field>

            <div className="grid grid-2" style={{ gap: 'var(--s-3)' }}>
              <Field label="Language">
                <input className="input mono" value={fp.languages.join(',')} onChange={(e) => setF('languages', e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />
              </Field>
              <Field label="Timezone" hint="Follows the proxy automatically when it resolves.">
                <input className="input mono" value={fp.timezone} onChange={(e) => setF('timezone', e.target.value)} />
              </Field>
            </div>

            <div className="card" style={{ padding: '0 var(--s-4)' }}>
              <SwitchRow title="Canvas noise" description="Stable per-profile perturbation on canvas reads." checked={fp.canvasNoise} onChange={(v) => setF('canvasNoise', v)} />
              <SwitchRow title="WebGL noise" description="Perturbs readPixels and reports your chosen GPU." checked={fp.webglNoise} onChange={(v) => setF('webglNoise', v)} />
              <SwitchRow title="Audio noise" description="Inaudible variance in AudioContext output." checked={fp.audioNoise > 0} onChange={(v) => setF('audioNoise', v ? 0.2 : 0)} />
              <SwitchRow title="Client rects noise" description="Sub-pixel jitter in element geometry." checked={fp.clientRectsNoise} onChange={(v) => setF('clientRectsNoise', v)} />
              <SwitchRow title="Touch support" description="Advertise touch and mobile viewport." checked={fp.touchScreen} onChange={(v) => setF('touchScreen', v)} />
            </div>
          </>
        ) : null}

        {tab === 'proxy' ? (
          <>
            <Field label="Proxy" hint="Leave empty for a direct connection.">
              <select className="select" value={proxyId} onChange={(e) => setProxyId(e.target.value)}>
                <option value="">No proxy (direct connection)</option>
                {proxies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.type}://{p.host}:{p.port}
                    {p.countryCode ? ` (${p.countryCode})` : ''}
                  </option>
                ))}
              </select>
            </Field>

            <div
              className="card card-pad"
              style={{ background: 'var(--bg-raised)', display: 'flex', alignItems: 'center', gap: 9 }}
            >
              <Sparkles size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
              <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)' }}>
                Timezone, locale and Accept-Language follow the proxy automatically.
              </span>
            </div>

            <div className="switch-row" style={{ borderTop: 'none' }}>
              <div className="switch-row-text">
                <div className="switch-row-title">WebRTC policy</div>
                <div className="switch-row-desc">Prevents local IP leaks through ICE candidates.</div>
              </div>
              <select
                className="select"
                style={{ width: 160 }}
                value={fp?.webRTC ?? 'proxy'}
                onChange={(e) => setF('webRTC', e.target.value as FingerprintConfig['webRTC'])}
              >
                <option value="proxy">Proxy only</option>
                <option value="disabled">Disabled</option>
                <option value="real">Real IP</option>
              </select>
            </div>

            <SwitchRow
              title="Do Not Track"
              description="Sends the DNT header."
              checked={!!fp?.doNotTrack}
              onChange={(v) => setF('doNotTrack', v)}
            />
          </>
        ) : null}

        {tab === 'advanced' && settings ? (
          <>
            <div className="card" style={{ padding: '0 var(--s-4)' }}>
              <SwitchRow
                title="Paste as Human"
                description="Types pasted text with a human rhythm and real key events."
                checked={settings.pasteHumanized}
                onChange={(v) => setSettings({ ...settings, pasteHumanized: v })}
              />
              <SwitchRow
                title="Restore last session"
                description="Reopen last session tabs."
                checked={settings.restoreSession}
                onChange={(v) => setSettings({ ...settings, restoreSession: v })}
              />
              <SwitchRow
                title="Port scan protection"
                description="Forces DNS through the proxy."
                checked={settings.portScanProtection}
                onChange={(v) => setSettings({ ...settings, portScanProtection: v })}
              />
            </div>

            <Field label="Content blocking" hint="Saves bandwidth on metered proxies.">
              <div className="card" style={{ padding: '0 var(--s-4)' }}>
                <SwitchRow title="Block images" checked={settings.blockImages} onChange={(v) => setSettings({ ...settings, blockImages: v })} />
                <SwitchRow title="Block media" checked={settings.blockMedia} onChange={(v) => setSettings({ ...settings, blockMedia: v })} />
                <SwitchRow title="Block web fonts" checked={settings.blockWebfonts} onChange={(v) => setSettings({ ...settings, blockWebfonts: v })} />
              </div>
            </Field>

            <div className="grid grid-2" style={{ gap: 'var(--s-3)' }}>
              <Field label="JS heap limit (MB)" hint="0 disables the override.">
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={8192}
                  value={settings.memoryLimitMb}
                  onChange={(e) => setSettings({ ...settings, memoryLimitMb: Number(e.target.value) || 0 })}
                />
              </Field>
              <Field label="Fingerprint seed" hint="Stable seed = stable identity.">
                <input className="input mono" readOnly value={fp?.seed ?? ''} />
              </Field>
            </div>

            <Field label="Extensions" hint="Chrome engines only.">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {chromeExtensions.length ? (
                  chromeExtensions.map((e) => {
                    const on = settings.extensionIds.includes(e.id)
                    return (
                      <button
                        key={e.id}
                        className={`chip interactive${on ? ' active' : ''}`}
                        onClick={() =>
                          setSettings({
                            ...settings,
                            extensionIds: on
                              ? settings.extensionIds.filter((x) => x !== e.id)
                              : [...settings.extensionIds, e.id]
                          })
                        }
                      >
                        {on ? '✓ ' : ''}
                        {e.name}
                      </button>
                    )
                  })
                ) : (
                  <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-tertiary)' }}>
                    No extensions installed yet.
                  </span>
                )}
              </div>
            </Field>
          </>
        ) : null}
      </div>
    </Modal>
  )
}

function FingerprintIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
      <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
      <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
      <path d="M2 12a10 10 0 0 1 18-6" />
      <path d="M2 16h.01" />
      <path d="M21.8 16c.2-2 .131-5.354 0-6" />
      <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
      <path d="M8.65 22c.21-.66.45-1.32.57-2" />
      <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
    </svg>
  )
}
