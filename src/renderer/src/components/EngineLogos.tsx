import React from 'react'
import type { EngineId } from '@shared/types'

import chromeUrl from '../assets/brand/chrome.svg'
import chromiumUrl from '../assets/brand/chromium.svg'
import braveUrl from '../assets/brand/brave.svg'
import edgeUrl from '../assets/brand/edge.svg'
import operaUrl from '../assets/brand/opera.svg'
import firefoxUrl from '../assets/brand/firefox.svg'

/**
 * Genuine vendor logos, unmodified.
 *
 * Each file is the official mark as published by the vendor. They are loaded as
 * images (not inlined) so every file keeps its own gradient and clip ids — two
 * SVGs with the same internal ids in one document corrupt each other.
 */
const BRAND_URLS: Record<string, string> = {
  chrome: chromeUrl,
  chromium: chromiumUrl,
  brave: braveUrl,
  edge: edgeUrl,
  opera: operaUrl,
  firefox: firefoxUrl
}

const BRAND_LABELS: Record<string, string> = {
  chrome: 'Google Chrome',
  chromium: 'Chromium',
  brave: 'Brave',
  edge: 'Microsoft Edge',
  opera: 'Opera',
  firefox: 'Mozilla Firefox',
  joe: 'Joe Browser'
}

/**
 * Joe Browser mark — a gradient tile carrying a hand-drawn "J" and a spark.
 * Deliberately unrelated to any other vendor's geometry.
 */
export function JoeLogo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Joe Browser"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="joeMarkTile" x1="8" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8F7DFF" />
          <stop offset="0.52" stopColor="#6C5CE7" />
          <stop offset="1" stopColor="#1EC8E0" />
        </linearGradient>
        <linearGradient id="joeMarkJ" x1="20" y1="16" x2="44" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#EDEAFF" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="17" fill="url(#joeMarkTile)" />
      <path d="M3 20C3 10.6 10.6 3 20 3h24c9.4 0 17 7.6 17 17v3H3v-3Z" fill="#FFFFFF" opacity="0.14" />
      <path
        d="M40.5 17.5v16.9c0 7.6-6.1 13.7-13.6 13.7-5.2 0-9.7-3-11.9-7.4"
        fill="none"
        stroke="url(#joeMarkJ)"
        strokeWidth="6.2"
        strokeLinecap="round"
      />
      <path
        d="M48.6 12.2l1.5 3.3 3.3 1.5-3.3 1.5-1.5 3.3-1.5-3.3-3.3-1.5 3.3-1.5z"
        fill="#FFFFFF"
        opacity="0.95"
      />
    </svg>
  )
}

export function EngineLogo({
  engine,
  size = 28,
  tile = false
}: {
  engine: EngineId | string
  size?: number
  /** put the logo on a light tile so dark-on-dark marks stay legible */
  tile?: boolean
}) {
  if (engine === 'joe' || !BRAND_URLS[engine]) return <JoeLogo size={size} />
  const img = (
    <img
      src={BRAND_URLS[engine]}
      width={size}
      height={size}
      alt={BRAND_LABELS[engine] ?? engine}
      draggable={false}
      style={{ display: 'block', flexShrink: 0, objectFit: 'contain' }}
    />
  )
  if (!tile) return img
  return (
    <span
      style={{
        width: size + 10,
        height: size + 10,
        borderRadius: Math.round((size + 10) * 0.26),
        background: 'rgba(255,255,255,0.94)',
        display: 'grid',
        placeItems: 'center',
        flexShrink: 0,
        boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.06)'
      }}
    >
      {img}
    </span>
  )
}

export function engineName(engine: EngineId | string): string {
  return BRAND_LABELS[engine] ?? engine
}
