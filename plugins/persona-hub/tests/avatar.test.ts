import { describe, expect, test } from 'claude-code/testing'
import { avatarModeFor, decodeBase64, encodeBase64, imageBox, parsePpm, pixelAvatar, pngSize, rasterCells, rasterSize, scalePixels, secondaryLabelOf } from '../hooks/avatar'
import { PNG } from './support'

const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
const ppm = (header: string, data: number[]) => Uint8Array.from([...ascii(header), ...data])
// 2×4：红 绿 / 蓝 白 / 黑 黑 / (10,20,30) (40,50,60)
const DATA = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 10, 20, 30, 40, 50, 60]
const words = (cells: string) => {
  const bytes = decodeBase64(cells)
  const view = new DataView(bytes.buffer)
  return Array.from({ length: bytes.length / 4 }, (_, i) => view.getUint32(i * 4, true))
}

describe('base64', () => {
  test('encodes and decodes with padding', () => {
    expect(encodeBase64(ascii('Man'))).toBe('TWFu')
    expect(encodeBase64(ascii('Ma'))).toBe('TWE=')
    expect(encodeBase64(ascii('M'))).toBe('TQ==')
    expect(Array.from(decodeBase64('TWE='))).toEqual(Array.from(ascii('Ma')))
    expect(() => decodeBase64('T*E=')).toThrow()
  })
})

describe('ppm', () => {
  test('a P6 file with a comment parses', () => {
    const px = parsePpm(ppm('P6\n# make_avatars\n2 4\n255\n', DATA))
    expect(px?.width).toBe(2)
    expect(px?.height).toBe(4)
    expect(Array.from(px!.rgb)).toEqual(DATA)
  })
  test('other formats, depths and short data are refused', () => {
    expect(parsePpm(ppm('P5\n2 4\n255\n', DATA))).toBeNull()
    expect(parsePpm(ppm('P6\n2 4\n65535\n', DATA))).toBeNull()
    expect(parsePpm(ppm('P6\n2 4\n255\n', DATA.slice(0, 10)))).toBeNull()
    expect(parsePpm(ascii('hello'))).toBeNull()
  })
})

describe('pixel avatar', () => {
  test('scaling averages each block', () => {
    const src = { width: 4, height: 2, rgb: Uint8Array.from([0, 0, 0, 10, 10, 10, 100, 100, 100, 100, 100, 100, 20, 20, 20, 30, 30, 30, 100, 100, 100, 100, 100, 100]) }
    expect(Array.from(scalePixels(src, 2, 1).rgb)).toEqual([15, 15, 15, 100, 100, 100])
  })
  test('sizes keep the proportion, at most 32 columns and 1024 cells', () => {
    expect(rasterSize({ width: 64, height: 96 }, 40)).toEqual({ columns: 32, rows: 24 })
    expect(rasterSize({ width: 96, height: 64 }, 40)).toEqual({ columns: 32, rows: 11 })
    expect(rasterSize({ width: 64, height: 96 }, 10)).toEqual({ columns: 10, rows: 8 })
    expect(rasterSize({ width: 2, height: 4 }, 40)).toEqual({ columns: 2, rows: 2 })
    expect(rasterSize({ width: 40, height: 200 }, 40)).toEqual({ columns: 20, rows: 50 })
    // Past 256 rows even one column wide: no Raster the engine takes.
    expect(rasterSize({ width: 1, height: 513 }, 40)).toBeNull()
  })
  test('each cell is an upper half block over two pixels, little-endian', () => {
    expect(words(rasterCells({ width: 2, height: 4, rgb: Uint8Array.from(DATA) }))).toEqual([
      0x2580, 0xff0000, 0x0000ff, 0x2580, 0x00ff00, 0xffffff,
      0x2580, 0x000000, 0x0a141e, 0x2580, 0x000000, 0x28323c,
    ])
  })
  test('pixelAvatar sizes, scales and encodes', () => {
    const src = { width: 2, height: 4, rgb: Uint8Array.from(DATA) }
    expect(pixelAvatar(src, 40)).toEqual({ columns: 2, rows: 2, cells: rasterCells(src) })
  })
})

describe('picture', () => {
  test('a whole PNG gives its size', () => {
    expect(pngSize(decodeBase64(PNG))).toEqual({ width: 256, height: 384 })
    expect(pngSize(ascii('GIF89a'))).toBeNull()
  })
  test('a PNG cut short anywhere is not whole: no picture', () => {
    const whole = decodeBase64(PNG)
    expect(pngSize(whole.subarray(0, 33))).toBeNull()
    expect(pngSize(whole.subarray(0, 60))).toBeNull()
    expect(pngSize(whole.subarray(0, whole.length - 12))).toBeNull()
  })
  test('a PNG cut off inside its IHDR chunk is not a PNG the engine will draw', () => {
    expect(pngSize(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0x80]))).toBeNull()
  })
  test('the picture box follows the cell shape', () => {
    expect(imageBox({ width: 256, height: 384 }, 40)).toEqual({ columns: 32, rows: 24 })
    expect(imageBox({ width: 256, height: 384 }, 20)).toEqual({ columns: 20, rows: 15 })
    expect(imageBox({ width: 256, height: 384 }, 40, { width: 8, height: 20 })).toEqual({ columns: 32, rows: 19 })
  })
})

describe('display mode', () => {
  const kitty = { TERM: 'xterm-kitty' }
  test('the desktop and other surfaces always take the picture', () => {
    expect(avatarModeFor('desktop', 'auto', {})).toBe('image')
    expect(avatarModeFor('vscode', 'pixel', {})).toBe('image')
  })
  test('a terminal that draws pictures is recognised, tmux excepted', () => {
    expect(avatarModeFor('terminal', 'auto', { WT_SESSION: '1' })).toBe('pixel')
    expect(avatarModeFor('terminal', 'auto', kitty)).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { KITTY_WINDOW_ID: '3' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { TERM_PROGRAM: 'ghostty' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { TERM_PROGRAM: 'iTerm.app' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { LC_TERMINAL: 'iTerm2' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { ...kitty, TMUX: '/tmp/tmux-1/default' })).toBe('pixel')
  })
  test('a forced mode wins on the terminal', () => {
    expect(avatarModeFor('terminal', 'pixel', kitty)).toBe('pixel')
    expect(avatarModeFor('terminal', 'image', {})).toBe('image')
  })
  test('the second image is named as DSH names it', () => {
    expect(secondaryLabelOf('anime.jpg')).toBe('二次元')
    expect(secondaryLabelOf('secondary.png')).toBe('第二形象')
    expect(secondaryLabelOf('maid-outfit.webp')).toBe('maid-outfit')
    expect(secondaryLabelOf(null)).toBe('')
  })
})
