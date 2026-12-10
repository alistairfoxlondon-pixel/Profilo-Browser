import React from 'react'
import type { PlatformId } from '@shared/types'

import appleGlyph from '../assets/os/apple.svg'
import androidGlyph from '../assets/os/android.svg'
import linuxGlyph from '../assets/os/linux.svg'
import windowsGlyph from '../assets/os/windows11.svg'

/**
 * Operating-system marks and the Joe Browser identity.
 *
 * The OS glyphs are the genuine vendor silhouettes (Apple, Android, Tux,
 * Windows) drawn as single-colour paths. They are rendered through a CSS mask
 * so the real outline is kept and tinted at any size — an <img> of a black path
 * would disappear on the dark shell.
 */

interface OsStyle {
  label: string
  short: string
  glyph: string
  /** tile gradient stops */
  from: string
  to: string
  /** ink colour on the tile */
  ink: string
}

const OS: Record<string, OsStyle> = {
  windows: {
    label: 'Windows',
    short: 'Win',
    glyph: windowsGlyph,
    from: '#1E88E5',
    to: '#0B5CAB',
    ink: '#FFFFFF'
  },
  macos: {
    label: 'macOS',
    short: 'Mac',
    glyph: appleGlyph,
    from: '#63637A',
    to: '#2C2C36',
    ink: '#FFFFFF'
  },
  ipados: {
    label: 'iPadOS',
    short: 'iPad',
    glyph: appleGlyph,
    from: '#8B7BFF',
    to: '#5B48E0',
    ink: '#FFFFFF'
  },
  android: {
    label: 'Android',
    short: 'And',
    glyph: androidGlyph,
    from: '#3DDC84',
    to: '#12945A',
    ink: '#FFFFFF'
  },
  linux: {
    label: 'Linux',
    short: 'Linux',
    glyph: linuxGlyph,
    from: '#F3B356',
    to: '#C97C15',
    ink: '#FFFFFF'
  }
}

const FALLBACK: OsStyle = {
  label: 'Device',
  short: 'OS',
  glyph: windowsGlyph,
  from: '#5B6178',
  to: '#3A4053',
  ink: '#FFFFFF'
}

export function osStyle(platform: PlatformId | string): OsStyle {
  return OS[platform] ?? FALLBACK
}

/** Profile avatar: the configured operating system on a polished gradient tile. */
export function PlatformAvatar({
  platform,
  size = 38,
  radius
}: {
  platform: PlatformId | string
  size?: number
  radius?: number
}) {
  const os = osStyle(platform)
  const r = radius ?? Math.round(size * 0.29)
  const glyphSize = Math.round(size * 0.54)
  return (
    <span
      className="os-avatar"
      aria-label={os.label}
      title={os.label}
      style={{
        width: size,
        height: size,
        borderRadius: r,
        background: `linear-gradient(145deg, ${os.from} 0%, ${os.to} 100%)`
      }}
    >
      <span
        className="os-avatar-glyph"
        style={{
          width: glyphSize,
          height: glyphSize,
          background: os.ink,
          maskImage: `url("${os.glyph}")`,
          WebkitMaskImage: `url("${os.glyph}")`
        }}
      />
    </span>
  )
}

/** Small inline OS glyph, no tile — used in dense rows. */
export function PlatformIcon({ platform, size = 14, color }: { platform: PlatformId | string; size?: number; color?: string }) {
  const os = osStyle(platform)
  return (
    <span
      role="img"
      aria-label={os.label}
      title={os.label}
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        display: 'inline-block',
        background: color ?? 'var(--text-secondary)',
        maskImage: `url("${os.glyph}")`,
        WebkitMaskImage: `url("${os.glyph}")`,
        maskSize: 'contain',
        WebkitMaskSize: 'contain',
        maskRepeat: 'no-repeat',
        WebkitMaskRepeat: 'no-repeat',
        maskPosition: 'center',
        WebkitMaskPosition: 'center'
      }}
    />
  )
}

/**
 * GPT Browser mark: a gradient tile holding a shield and a spark — protection
 * plus intelligence, with no borrowed vendor geometry.
 */
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-label="GPT Browser"
      role="img"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <defs>
        <linearGradient id="gbTile" x1="8" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8F7DFF" />
          <stop offset="0.55" stopColor="#6C5CE7" />
          <stop offset="1" stopColor="#4F46E5" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="17" fill="url(#gbTile)" />
      <path d="M3 20C3 10.6 10.6 3 20 3h24c9.4 0 17 7.6 17 17v3H3v-3Z" fill="#FFFFFF" opacity="0.13" />
      <path
        d="M32 13.5 46.5 19.8v10.4c0 7.6-6.1 14.2-14.5 17.3-8.4-3.1-14.5-9.7-14.5-17.3V19.8L32 13.5Z"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.4"
        strokeLinejoin="round"
      />
      <path
        d="M32 22.5l1.7 4.3 4.3 1.7-4.3 1.7-1.7 4.3-1.7-4.3-4.3-1.7 4.3-1.7z"
        fill="#FFFFFF"
      />
    </svg>
  )
}

export function StatusDot({ status }: { status: string }) {
  return <span className={`status-dot ${status}`} />
}
