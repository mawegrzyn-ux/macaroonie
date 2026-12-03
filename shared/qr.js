// QR codes (Model 2, byte mode), no dependencies and no imports, so it can be
// served on its own (the menu screen player's /lib/qr.js, the loyalty web
// app's /qr.js). Devices show their link code as one so an installer's phone
// camera can open it (the installer app, installer.<root>/link/<code>), and
// printed receipts carry one (the QR code block, shared/pos/ticketGraphics.js
// draws it as dots for the printer). Used by the till app (pos/), the menu
// screen player, the venue hub, the API and the admin.
//
//   qrMatrix(text, { ecc, version, mask })  { version, size, mask, modules: [[bool]] }
//                            row by row, true = dark; version = the smallest
//                            to try (the text decides above it), mask 0-7 to
//                            force one (tests); else the lowest penalty
//   qrSvg(text, opts)        an <svg> string (margin in modules, colours;
//                            light 'none' or 'transparent' draws no background,
//                            so what is behind shows: the gift voucher card's
//                            QR block, step D1)
//
// Versions 1 to 40 (up to 2331 bytes at level M; 29 Nov 2026, was 1 to 10).
// Error correction L, M (default), Q or H. The mask is the one with the
// lowest penalty, as the standard asks. shared/test/qr.test.mjs checks whole
// codes against ones a trusted encoder made (shared/test/fixtures/qr-vectors.json).

const MAX_VERSION = 40
const ECC_FORMAT = { L: 1, M: 0, Q: 3, H: 2 }
// Error correction codewords per block and number of blocks, versions 0 (unused) to 40
// (the standard's table 9).
const ECC_PER_BLOCK = {
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
}
const BLOCKS = {
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
}

/** Modules left for data and error correction in a version. */
function rawModules(ver) {
  let n = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const align = Math.floor(ver / 7) + 2
    n -= (25 * align - 10) * align - 55
    if (ver >= 7) n -= 36
  }
  return n
}

const dataCodewords = (ver, ecc) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ecc][ver] * BLOCKS[ecc][ver]

function alignmentPositions(ver, size) {
  if (ver === 1) return []
  const count = Math.floor(ver / 7) + 2
  // Even steps, the first gap taking what is over (version 32's is 26, not 28).
  const step = Math.floor((ver * 8 + count * 3 + 5) / (count * 4 - 4)) * 2
  const out = [6]
  for (let pos = size - 7; out.length < count; pos -= step) out.splice(1, 0, pos)
  return out
}

// ── Reed-Solomon over GF(256), polynomial 0x11D ─────────────────

function gfMul(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}

function rsDivisor(degree) {
  const out = new Array(degree).fill(0)
  out[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < out.length; j++) {
      out[j] = gfMul(out[j], root)
      if (j + 1 < out.length) out[j] ^= out[j + 1]
    }
    root = gfMul(root, 2)
  }
  return out
}

function rsRemainder(data, divisor) {
  const out = divisor.map(() => 0)
  for (const b of data) {
    const factor = b ^ out.shift()
    out.push(0)
    divisor.forEach((c, i) => { out[i] ^= gfMul(c, factor) })
  }
  return out
}

// ── Building the code ───────────────────────────────────────────

function utf8(text) {
  if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(String(text)))
  return Array.from(unescape(encodeURIComponent(String(text))), c => c.charCodeAt(0))
}

/** The data codewords (mode, count, bytes, padding) for a version. */
function dataBytes(bytes, ver, ecc) {
  const bits = []
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1) }
  put(4, 4)                                    // byte mode
  put(bytes.length, ver < 10 ? 8 : 16)
  for (const b of bytes) put(b, 8)
  const cap = dataCodewords(ver, ecc) * 8
  put(0, Math.min(4, cap - bits.length))       // terminator
  while (bits.length % 8) bits.push(0)
  const out = []
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))
  for (let pad = 0xec; out.length < cap / 8; pad ^= 0xec ^ 0x11) out.push(pad)
  return out
}

/** Split into blocks, add error correction, interleave. */
function withEcc(data, ver, ecc) {
  const blocks = BLOCKS[ecc][ver]
  const eccLen = ECC_PER_BLOCK[ecc][ver]
  const raw = Math.floor(rawModules(ver) / 8)
  const shortBlocks = blocks - (raw % blocks)
  const shortLen = Math.floor(raw / blocks)
  const divisor = rsDivisor(eccLen)
  const all = []
  for (let i = 0, k = 0; i < blocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < shortBlocks ? 0 : 1))
    k += dat.length
    const ecw = rsRemainder(dat, divisor)
    if (i < shortBlocks) dat.push(0)
    all.push(dat.concat(ecw))
  }
  const out = []
  for (let i = 0; i < all[0].length; i++) {
    all.forEach((b, j) => { if (i !== shortLen - eccLen || j >= shortBlocks) out.push(b[i]) })
  }
  return out
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

function build(codewords, ver, ecc, mask) {
  const size = ver * 4 + 17
  const mod = Array.from({ length: size }, () => new Array(size).fill(false))
  const fn = Array.from({ length: size }, () => new Array(size).fill(false))
  const set = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true }

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0) }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy
        if (x < 0 || y < 0 || x >= size || y >= size) continue
        const d = Math.max(Math.abs(dx), Math.abs(dy))
        set(x, y, d !== 2 && d !== 4)
      }
    }
  }
  const al = alignmentPositions(ver, size)
  al.forEach((ax, i) => al.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) return
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
  }))

  // Format bits: error correction level and mask, BCH protected, both copies.
  const fmt = (ECC_FORMAT[ecc] << 3) | mask
  let rem = fmt
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  const fbits = ((fmt << 10) | rem) ^ 0x5412
  const fb = i => ((fbits >>> i) & 1) === 1
  for (let i = 0; i <= 5; i++) set(8, i, fb(i))
  set(8, 7, fb(6)); set(8, 8, fb(7)); set(7, 8, fb(8))
  for (let i = 9; i < 15; i++) set(14 - i, 8, fb(i))
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, fb(i))
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, fb(i))
  set(8, size - 8, true)

  if (ver >= 7) {
    let r = ver
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25)
    const vbits = (ver << 12) | r
    for (let i = 0; i < 18; i++) {
      const bit = ((vbits >>> i) & 1) === 1
      const a = size - 11 + (i % 3), b = Math.floor(i / 3)
      set(a, b, bit); set(b, a, bit)
    }
  }

  // Data in the zigzag, then the mask on everything that isn't a pattern.
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const up = ((right + 1) & 2) === 0
        const y = up ? size - 1 - vert : vert
        if (!fn[y][x] && i < codewords.length * 8) {
          mod[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1
          i++
        }
      }
    }
  }
  const m = MASKS[mask]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && m(x, y)) mod[y][x] = !mod[y][x]
  return mod
}

/**
 * The standard's penalty for a finished symbol (lower is easier to read):
 * runs of five or more, 2 x 2 blocks, finder-like 1:1:3:1:1 runs with four
 * light modules inside the symbol on one side, and how far the dark share is
 * from half. Scored with the format bits drawn, as most encoders do (segno
 * scores before drawing them, so its choice can differ: any mask reads).
 */
export function qrPenalty(mod) { return penalty(mod) }

function penalty(mod) {
  const size = mod.length
  let score = 0
  const runs = line => {
    let s = 0, len = 1
    for (let i = 1; i <= line.length; i++) {
      if (i < line.length && line[i] === line[i - 1]) { len++; continue }
      if (len >= 5) s += 3 + (len - 5)
      len = 1
    }
    return s
  }
  const finderLike = line => {
    let s = 0
    const str = line.map(v => (v ? '1' : '0')).join('')
    for (const pat of ['10111010000', '00001011101']) {
      let at = str.indexOf(pat)
      while (at >= 0) { s += 40; at = str.indexOf(pat, at + 1) }
    }
    return s
  }
  for (let y = 0; y < size; y++) { score += runs(mod[y]) + finderLike(mod[y]) }
  for (let x = 0; x < size; x++) {
    const col = mod.map(r => r[x])
    score += runs(col) + finderLike(col)
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = mod[y][x]
      if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) score += 3
    }
  }
  const dark = mod.reduce((n, r) => n + r.filter(Boolean).length, 0)
  const total = size * size
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10
  return score
}

/** Whether `bytes` bytes fit a code of version `ver` at level `ecc`. */
const fits = (bytes, ver, ecc) => 4 + (ver < 10 ? 8 : 16) + bytes * 8 <= dataCodewords(ver, ecc) * 8

/** The smallest version that holds `text` at level `ecc` (from `from`), or null when none does. */
export function qrVersion(text, { ecc = 'M', from = 1 } = {}) {
  if (!Object.prototype.hasOwnProperty.call(ECC_FORMAT, ecc)) throw new Error('Unknown error correction level ' + ecc)
  const n = utf8(text).length
  for (let ver = Math.max(1, Math.floor(from) || 1); ver <= MAX_VERSION; ver++) if (fits(n, ver, ecc)) return ver
  return null
}

/** A QR code for `text`: { version, size, mask, modules } (modules[y][x], true = dark). */
export function qrMatrix(text, { ecc = 'M', version = 1, mask = null } = {}) {
  if (!Object.prototype.hasOwnProperty.call(ECC_FORMAT, ecc)) throw new Error('Unknown error correction level ' + ecc)
  const bytes = utf8(text)
  const ver = qrVersion(text, { ecc, from: version })
  if (!ver) throw new Error('Too long for a QR code here (' + bytes.length + ' bytes)')
  const codewords = withEcc(dataBytes(bytes, ver, ecc), ver, ecc)
  let best = null
  for (let m = 0; m < 8; m++) {
    if (mask != null && m !== mask) continue
    const mod = build(codewords, ver, ecc, m)
    const p = mask != null ? 0 : penalty(mod)
    if (!best || p < best.p) best = { mod, p, m }
  }
  if (!best) throw new Error('Unknown mask ' + mask)
  return { version: ver, size: ver * 4 + 17, mask: best.m, modules: best.mod }
}

/**
 * The code as an SVG string, one path, crisp at any size. light is the
 * background behind the code and its margin (the quiet zone); 'none',
 * 'transparent' or empty draws none, so whatever is behind the code shows
 * (the margin is still left clear round it).
 */
export function qrSvg(text, { ecc = 'M', margin = 4, dark = '#000000', light = '#ffffff', title = '' } = {}) {
  const { size, modules } = qrMatrix(text, { ecc })
  const full = size + margin * 2
  let d = ''
  modules.forEach((row, y) => row.forEach((on, x) => { if (on) d += 'M' + (x + margin) + ' ' + (y + margin) + 'h1v1h-1z' }))
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const clear = !light || light === 'none' || light === 'transparent'
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + full + ' ' + full + '" shape-rendering="crispEdges" role="img"' +
    (title ? ' aria-label="' + esc(title) + '"' : '') + '>' +
    (clear ? '' : '<rect width="' + full + '" height="' + full + '" fill="' + esc(light) + '"/>') +
    '<path d="' + d + '" fill="' + esc(dark) + '"/></svg>'
}
