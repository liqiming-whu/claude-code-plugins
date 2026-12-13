// Pixel avatars and picture boxes for the persona panel. Pure functions only:
// the hooks module reads the files through `$.fs` and hands the bytes here.
// The module runs on ES2023 with no decoder of its own, so the avatars come
// as binary PPM (written by scripts/make_avatars.py) and PNG read for size.

import type { PersonaHubAvatarVariant } from '../types'

export type AvatarVariant = PersonaHubAvatarVariant
export type AvatarMode = 'auto' | 'pixel' | 'image'
export const AVATAR_MODES: readonly AvatarMode[] = ['auto', 'pixel', 'image']
/** The environment variables that tell a terminal able to draw pictures. */
export const TERMINAL_ENV_KEYS: readonly string[] = ['TERM', 'TERM_PROGRAM', 'KITTY_WINDOW_ID', 'LC_TERMINAL', 'TMUX']

export type Pixels = { width: number; height: number; rgb: Uint8Array }

/** A Raster keeps 1024 colour pairs at once; past that the terminal merges colours. */
const MAX_CELLS = 1024
const MAX_COLUMNS = 32
/** The engine refuses a Raster taller than this, and with it the whole tree. */
const MAX_ROWS = 256
const UPPER_HALF = 0x2580
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = new Map([...ALPHABET].map((ch, i) => [ch, i] as const))
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

// ---- Base64 ----------------------------------------------------------------

export function encodeBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const hasB = i + 1 < bytes.length
    const hasC = i + 2 < bytes.length
    const n = (bytes[i]! << 16) | ((hasB ? bytes[i + 1]! : 0) << 8) | (hasC ? bytes[i + 2]! : 0)
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]!
    out += hasB ? ALPHABET[(n >> 6) & 63]! : '='
    out += hasC ? ALPHABET[n & 63]! : '='
  }
  return out
}

export function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, '')
  if (clean.length % 4 === 1) throw new Error('base64: the length is not whole')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let value = 0
  let bits = 0
  let o = 0
  for (const ch of clean) {
    const v = LOOKUP.get(ch)
    if (v === undefined) throw new Error(`base64: unexpected ${JSON.stringify(ch)}`)
    value = ((value << 6) | v) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (value >> bits) & 0xff
    }
  }
  return out
}

// ---- Pixel avatar ----------------------------------------------------------

const isSpace = (b: number) => b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d

/** A binary PPM (P6, maxval 255), or null for anything else or too short. */
export function parsePpm(bytes: Uint8Array): Pixels | null {
  const fields: string[] = []
  let i = 0
  while (fields.length < 4) {
    while (i < bytes.length) {
      const b = bytes[i]!
      if (isSpace(b)) i++
      else if (b === 0x23) while (i < bytes.length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++
      else break
    }
    let token = ''
    while (i < bytes.length && !isSpace(bytes[i]!) && bytes[i] !== 0x23 && token.length < 16) token += String.fromCharCode(bytes[i++]!)
    if (!token) return null
    fields.push(token)
  }
  // Exactly one whitespace byte separates the header from the pixels.
  if (i >= bytes.length || !isSpace(bytes[i]!)) return null
  i++
  const [magic, w = '', h = '', max] = fields
  if (magic !== 'P6' || max !== '255' || !/^\d+$/.test(w) || !/^\d+$/.test(h)) return null
  const width = Number(w)
  const height = Number(h)
  if (width < 1 || height < 1) return null
  const size = width * height * 3
  if (bytes.length - i < size) return null
  return { width, height, rgb: bytes.slice(i, i + size) }
}

/** Each target pixel is the rounded mean of the source pixels its area covers. */
export function scalePixels(src: Pixels, width: number, height: number): Pixels {
  const rgb = new Uint8Array(width * height * 3)
  for (let ty = 0; ty < height; ty++) {
    const y0 = Math.floor((ty * src.height) / height)
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * src.height) / height))
    for (let tx = 0; tx < width; tx++) {
      const x0 = Math.floor((tx * src.width) / width)
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * src.width) / width))
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const k = (y * src.width + x) * 3
          r += src.rgb[k]!
          g += src.rgb[k + 1]!
          b += src.rgb[k + 2]!
          n++
        }
      }
      const o = (ty * width + tx) * 3
      rgb[o] = Math.round(r / n)
      rgb[o + 1] = Math.round(g / n)
      rgb[o + 2] = Math.round(b / n)
    }
  }
  return { width, height, rgb }
}

/** Cells for a picture: its proportion kept (a cell is two pixels tall), at most 32 columns and 1024 cells. */
export function rasterSize(src: { width: number; height: number }, maxColumns: number): { columns: number; rows: number } | null {
  const rowsFor = (c: number) => Math.max(1, Math.round((c * src.height) / src.width / 2))
  const fits = (c: number) => c * rowsFor(c) <= MAX_CELLS && rowsFor(c) <= MAX_ROWS
  let columns = Math.max(1, Math.min(MAX_COLUMNS, Math.floor(maxColumns), src.width))
  while (columns > 1 && !fits(columns)) columns--
  // Too tall even one column wide: no Raster the engine takes.
  return fits(columns) ? { columns, rows: rowsFor(columns) } : null
}

/** A Raster's `cells`: per cell, row-major, `▀` with the upper pixel as foreground and the lower as background. */
export function rasterCells(px: Pixels): string {
  const rows = Math.floor(px.height / 2)
  const out = new Uint8Array(px.width * rows * 12)
  const view = new DataView(out.buffer)
  const color = (x: number, y: number) => {
    const k = (y * px.width + x) * 3
    return (px.rgb[k]! << 16) | (px.rgb[k + 1]! << 8) | px.rgb[k + 2]!
  }
  let o = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < px.width; c++) {
      view.setUint32(o, UPPER_HALF, true)
      view.setUint32(o + 4, color(c, 2 * r), true)
      view.setUint32(o + 8, color(c, 2 * r + 1), true)
      o += 12
    }
  }
  return encodeBase64(out)
}

export function pixelAvatar(src: Pixels, maxColumns: number): { columns: number; rows: number; cells: string } | null {
  const size = rasterSize(src, maxColumns)
  if (!size) return null
  return { ...size, cells: rasterCells(scalePixels(src, size.columns, size.rows * 2)) }
}

// ---- Picture ---------------------------------------------------------------

/**
 * A whole PNG's size, or null when the bytes are not one: its chunks must run
 * whole from an IHDR (13 bytes of data) through at least one IDAT to an IEND.
 * The engine refuses a whole tree whose PNG lacks the IHDR, and a surface draws
 * only the alt for one cut short; neither says to make the file again. The
 * CRCs are not checked: what goes wrong with a copied file is its end.
 */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 8 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let size: { width: number; height: number } | null = null
  let hasData = false
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(bytes[at + 4]!, bytes[at + 5]!, bytes[at + 6]!, bytes[at + 7]!)
    const end = at + 12 + length
    if (end > bytes.length) return null
    if (at === 8) {
      if (type !== 'IHDR' || length !== 13) return null
      const width = view.getUint32(16)
      const height = view.getUint32(20)
      if (width === 0 || height === 0) return null
      size = { width, height }
    } else if (type === 'IDAT') hasData = true
    else if (type === 'IEND') return hasData ? size : null
    at = end
  }
  return null
}

/** The cells an Image takes: its proportion kept over cells `cell` pixels in size (1:2 when unknown). */
export function imageBox(
  size: { width: number; height: number },
  maxColumns: number,
  cell?: { width: number; height: number },
): { columns: number; rows: number } {
  const columns = Math.max(1, Math.min(MAX_COLUMNS, Math.floor(maxColumns)))
  const ratio = cell && cell.width > 0 && cell.height > 0 ? cell.width / cell.height : 0.5
  const rows = Math.min(255, Math.max(1, Math.round((columns * ratio * size.height) / size.width)))
  return { columns, rows }
}

/**
 * Pixels or a picture: every surface but the terminal draws an Image (or its
 * alt); the terminal draws one only in kitty, Ghostty or iTerm2 outside tmux.
 */
export function avatarModeFor(surface: string, mode: AvatarMode, env: Readonly<Record<string, string | undefined>>): 'pixel' | 'image' {
  if (surface !== 'terminal') return 'image'
  if (mode !== 'auto') return mode
  if (env.TMUX) return 'pixel'
  const drawsPictures =
    env.TERM === 'xterm-kitty' || Boolean(env.KITTY_WINDOW_ID) || env.TERM_PROGRAM === 'ghostty' || env.TERM_PROGRAM === 'iTerm.app' || env.LC_TERMINAL === 'iTerm2'
  return drawsPictures ? 'image' : 'pixel'
}

/** The second image's name, as dsh-persona-hub names it. */
export function secondaryLabelOf(fileName: string | null): string {
  if (!fileName) return ''
  if (/^anime\./i.test(fileName)) return '二次元'
  if (/^secondary\./i.test(fileName)) return '第二形象'
  return fileName.replace(/\.[^.]+$/, '')
}
