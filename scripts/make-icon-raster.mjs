// Generate build/icon.ico + icon.png for the GPT Browser mark.
// A gradient tile, a white shield outline and a four-point spark — drawn with
// signed-distance shapes so every size from 16 to 256 px stays crisp.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const ROOT = path.resolve(import.meta.dirname, '..')

// gradient stops (top-left -> bottom-right)
const STOPS = [
  { t: 0, c: [143, 125, 255] }, // #8F7DFF
  { t: 0.55, c: [108, 92, 231] }, // #6C5CE7
  { t: 1, c: [30, 200, 224] } // #1EC8E0
]

function gradient(x, y, size) {
  const t = Math.max(0, Math.min(1, (x / size) * 0.55 + (y / size) * 0.45))
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1]
    const b = STOPS[i]
    if (t <= b.t) {
      const f = (t - a.t) / (b.t - a.t || 1)
      return [
        Math.round(a.c[0] + (b.c[0] - a.c[0]) * f),
        Math.round(a.c[1] + (b.c[1] - a.c[1]) * f),
        Math.round(a.c[2] + (b.c[2] - a.c[2]) * f)
      ]
    }
  }
  return STOPS[STOPS.length - 1].c
}

function crc32(buf) {
  const table = []
  let c
  for (let n = 0; n < 256; n++) {
    c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  let crc = 0xffffffff
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const t = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
  return Buffer.concat([len, t, data, crc])
}

function encodePng(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  let o = 0
  for (let y = 0; y < size; y++) {
    raw[o++] = 0
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      raw[o++] = rgba[i]
      raw[o++] = rgba[i + 1]
      raw[o++] = rgba[i + 2]
      raw[o++] = rgba[i + 3]
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** Signed distance to a rounded rectangle. */
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r)
  const qy = Math.abs(py - cy) - (hh - r)
  const ax = Math.max(qx, 0)
  const ay = Math.max(qy, 0)
  return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(qx, qy), 0) - r
}

/** Distance to a convex polygon's edge set; inside = negative. */
function sdPolygon(px, py, pts) {
  let inside = false
  let best = Infinity
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]
    const [xj, yj] = pts[j]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
    const dx = xi - xj
    const dy = yi - yj
    const t = Math.max(0, Math.min(1, ((px - xj) * dx + (py - yj) * dy) / (dx * dx + dy * dy)))
    const ddx = px - (xj + t * dx)
    const ddy = py - (yj + t * dy)
    best = Math.min(best, Math.hypot(ddx, ddy))
  }
  return inside ? -best : best
}

/** Distance-ish value to a rhombus (|dx|/a + |dy|/b = 1). */
function rhombus(px, py, cx, cy, a, b) {
  return Math.abs(px - cx) / a + Math.abs(py - cy) / b
}

function render(size) {
  const rgba = new Uint8Array(size * size * 4)
  const S = size
  const cx = S / 2
  const cy = S / 2
  const tileR = S * 0.27

  // shield polygon, normalised
  const w = S * 0.225
  const h = S * 0.27
  const shield = [
    [cx, cy - h],
    [cx + w, cy - h * 0.62],
    [cx + w, cy + h * 0.18],
    [cx, cy + h],
    [cx - w, cy + h * 0.18],
    [cx - w, cy - h * 0.62]
  ]
  const stroke = Math.max(1, S * 0.052)
  const sparkA = S * 0.088
  const sparkB = S * 0.032

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const px = x + 0.5
      const py = y + 0.5
      const i = (y * S + x) * 4

      const dTile = sdRoundRect(px, py, cx, cy, S / 2, S / 2, tileR)
      const tileA = Math.max(0, Math.min(1, 0.5 - dTile))
      if (tileA <= 0) {
        rgba[i + 3] = 0
        continue
      }
      const base = gradient(px, py, S)
      let r = base[0]
      let g = base[1]
      let b = base[2]
      let a = tileA

      // top sheen
      const sheen = Math.max(0, 1 - (py / S) / 0.42) * 0.16
      if (sheen > 0) {
        const k = sheen * tileA
        r = Math.round(r * (1 - k) + 255 * k)
        g = Math.round(g * (1 - k) + 255 * k)
        b = Math.round(b * (1 - k) + 255 * k)
      }

      // shield outline
      const dShield = sdPolygon(px, py, shield)
      const ring = Math.abs(dShield) - stroke / 2
      const ringA = Math.max(0, Math.min(1, 0.5 - ring)) * tileA
      if (ringA > 0) {
        r = Math.round(r * (1 - ringA) + 255 * ringA)
        g = Math.round(g * (1 - ringA) + 255 * ringA)
        b = Math.round(b * (1 - ringA) + 255 * ringA)
      }

      // four-point spark: union of two rhombi
      const s1 = rhombus(px, py, cx, cy, sparkB, sparkA)
      const s2 = rhombus(px, py, cx, cy, sparkA, sparkB)
      const sv = Math.min(s1, s2)
      const sparkA2 = Math.max(0, Math.min(1, (1 - sv) * (S / 6))) * tileA
      if (sparkA2 > 0) {
        r = Math.round(r * (1 - sparkA2) + 255 * sparkA2)
        g = Math.round(g * (1 - sparkA2) + 255 * sparkA2)
        b = Math.round(b * (1 - sparkA2) + 255 * sparkA2)
      }

      rgba[i] = r
      rgba[i + 1] = g
      rgba[i + 2] = b
      rgba[i + 3] = Math.round(a * 255)
      void a
    }
  }
  return rgba
}

function encodeIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  const dir = Buffer.alloc(16 * entries.length)
  let offset = 6 + 16 * entries.length
  const blobs = []
  entries.forEach((e, idx) => {
    const b = idx * 16
    dir[b] = e.size >= 256 ? 0 : e.size
    dir[b + 1] = e.size >= 256 ? 0 : e.size
    dir.writeUInt16LE(1, b + 4)
    dir.writeUInt16LE(32, b + 6)
    dir.writeUInt32LE(e.png.length, b + 8)
    dir.writeUInt32LE(offset, b + 12)
    offset += e.png.length
    blobs.push(e.png)
  })
  return Buffer.concat([header, dir, ...blobs])
}

const SIZES = [16, 24, 32, 48, 64, 128, 256]
const entries = SIZES.map((size) => ({ size, png: encodePng(size, render(size)) }))
fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), encodeIco(entries))
fs.writeFileSync(path.join(ROOT, 'build', 'icon.png'), entries[entries.length - 1].png)
console.log('wrote build/icon.ico + build/icon.png')
