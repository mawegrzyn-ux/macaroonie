// QR codes (shared/qr.js): the version each length needs at each level (the
// standard's byte-mode capacities, versions 1 to 40), the fixed patterns, the
// format bits, whole codes compared with ones a trusted encoder made
// (fixtures/qr-vectors.json: python-qrcode 8.2, checked against segno 1.6.6
// and read back with OpenCV, 29 Nov 2026), the mask choice, and one known
// code (checked with a QR reader when it was written).
// Run: node --test shared/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { qrMatrix, qrSvg, qrVersion, qrPenalty } from '../qr.js'

// Byte-mode capacity per version (1-40) at each level, from the standard's
// table (the same as segno's).
const CAPACITY = {
  L: [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858, 929, 1003, 1091, 1171, 1273, 1367, 1465, 1528, 1628, 1732, 1840, 1952, 2068, 2188, 2303, 2431, 2563, 2699, 2809, 2953],
  M: [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666, 711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989, 2099, 2213, 2331],
  Q: [11, 20, 32, 46, 60, 74, 86, 108, 130, 151, 177, 203, 241, 258, 292, 322, 364, 394, 442, 482, 509, 565, 611, 661, 715, 751, 805, 868, 908, 982, 1030, 1112, 1168, 1228, 1283, 1351, 1423, 1499, 1579, 1663],
  H: [7, 14, 24, 34, 44, 58, 64, 84, 98, 119, 137, 155, 177, 194, 220, 250, 280, 310, 338, 382, 403, 439, 461, 511, 535, 593, 625, 658, 698, 742, 790, 842, 898, 958, 983, 1051, 1093, 1139, 1219, 1273],
}
const VECTORS = JSON.parse(fs.readFileSync(new URL('./fixtures/qr-vectors.json', import.meta.url), 'utf8')).vectors
const rowsOf = m => m.modules.map(r => r.map(v => (v ? '1' : '0')).join(''))
const unpack = (b64, size) => {
  const bytes = Buffer.from(b64, 'base64')
  const rows = []
  for (let y = 0; y < size; y++) {
    let row = ''
    for (let x = 0; x < size; x++) { const i = y * size + x; row += (bytes[i >> 3] & (0x80 >> (i & 7))) ? '1' : '0' }
    rows.push(row)
  }
  return rows
}

test('qr: each length takes the smallest version that holds it', () => {
  for (const [ecc, caps] of Object.entries(CAPACITY)) {
    caps.forEach((cap, i) => {
      assert.equal(qrVersion('x'.repeat(cap), { ecc }), i + 1, `${ecc} ${cap} bytes`)
      if (i < 39) assert.equal(qrVersion('x'.repeat(cap + 1), { ecc }), i + 2, `${ecc} ${cap + 1} bytes`)
    })
    for (const i of [0, 9, 10, 19, 39]) assert.equal(qrMatrix('x'.repeat(caps[i]), { ecc }).version, i + 1)
    assert.equal(qrVersion('x'.repeat(caps[39] + 1), { ecc }), null)
    assert.throws(() => qrMatrix('x'.repeat(caps[39] + 1), { ecc }), /Too long/)
  }
  // A smallest version to start from: a short text in a bigger code.
  assert.equal(qrMatrix('abc', { version: 5 }).version, 5)
  assert.equal(qrMatrix('abc', { version: 5 }).size, 37)
  // Characters outside ASCII take their UTF-8 bytes.
  assert.equal(qrMatrix('£'.repeat(7)).version, 1)
  assert.equal(qrMatrix('£'.repeat(8)).version, 2)
})

test('qr: finder, timing and format patterns are in place', () => {
  for (const ecc of ['L', 'M', 'Q', 'H']) {
    const { size, modules: m } = qrMatrix('https://installer.example.com/link/ABC-DEF', { ecc })
    // Finder centres and their light ring.
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      assert.equal(m[cy][cx], true)
      assert.equal(m[cy - 2][cx], false)
      assert.equal(m[cy][cx + 3], true)
    }
    // Timing patterns alternate.
    for (let i = 8; i < size - 8; i++) {
      assert.equal(m[6][i], i % 2 === 0)
      assert.equal(m[i][6], i % 2 === 0)
    }
    assert.equal(m[size - 8][8], true, 'the dark module')
    // Format bits: both copies agree and decode to the level asked for.
    const a = [], b = []
    for (let i = 0; i <= 5; i++) a.push(m[i][8])
    a.push(m[7][8], m[8][8], m[8][7])
    for (let i = 9; i < 15; i++) a.push(m[8][14 - i])
    for (let i = 0; i < 8; i++) b.push(m[8][size - 1 - i])
    for (let i = 8; i < 15; i++) b.push(m[size - 15 + i][8])
    assert.deepEqual(a, b)
    const bits = a.reduce((v, on, i) => v | ((on ? 1 : 0) << i), 0) ^ 0x5412
    assert.equal(bits >> 13, { L: 1, M: 0, Q: 3, H: 2 }[ecc])
    let rem = bits >> 10
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    assert.equal(rem & 0x3ff, bits & 0x3ff, 'BCH check bits')
  }
})

test('qr: whole codes match a trusted encoder at every size (versions 1 to 40, four levels, eight masks)', () => {
  assert.ok(VECTORS.length > 100)
  const seen = { versions: new Set(), levels: new Set(), masks: new Set() }
  for (const v of VECTORS) {
    const m = qrMatrix(v.text, { ecc: v.ecc, version: v.version, mask: v.mask })
    assert.equal(m.version, v.version, v.text.slice(0, 40))
    assert.equal(m.mask, v.mask)
    const rows = rowsOf(m)
    if (v.modules) assert.deepEqual(rows, unpack(v.modules, m.size), `${v.ecc} v${v.version} mask ${v.mask}`)
    else assert.equal(crypto.createHash('sha256').update(rows.join('\n')).digest('hex'), v.sha256, `${v.ecc} v${v.version} mask ${v.mask}`)
    seen.versions.add(v.version); seen.levels.add(v.ecc); seen.masks.add(v.mask)
  }
  for (const ver of [1, 2, 7, 10, 14, 21, 32, 40]) assert.ok(seen.versions.has(ver), 'version ' + ver)
  assert.equal(seen.levels.size, 4)
  assert.equal(seen.masks.size, 8)
})

test('qr: the mask is the one with the lowest penalty (the first on a tie)', () => {
  for (const [text, ecc] of [['https://onethai.co.uk/visit?loc=One%20Thai%20Soho&r=T2-47', 'M'], ['HELLO WORLD', 'L'], ['x'.repeat(300), 'Q'], ['Pad Thai £9.50', 'H']]) {
    const auto = qrMatrix(text, { ecc })
    const scores = [0, 1, 2, 3, 4, 5, 6, 7].map(mask => qrPenalty(qrMatrix(text, { ecc, mask }).modules))
    assert.equal(auto.mask, scores.indexOf(Math.min(...scores)), text.slice(0, 20))
    assert.deepEqual(rowsOf(auto), rowsOf(qrMatrix(text, { ecc, mask: auto.mask })))
  }
  // Penalties of the standard's four rules: a plain light square scores runs, blocks and the dark share.
  const blank = Array.from({ length: 21 }, () => new Array(21).fill(false))
  assert.equal(qrPenalty(blank), 21 * 2 * (3 + 16) + 20 * 20 * 3 + 100)
  assert.throws(() => qrMatrix('x', { mask: 9 }), /Unknown mask/)
})

test('qr: a known code stays the same, and the svg draws it', () => {
  const text = 'https://installer.macaroonie.com/link/ABC-DEF'
  const m = qrMatrix(text)
  assert.equal(m.version, 4)
  const s = m.modules.map(r => r.map(v => (v ? 1 : 0)).join('')).join('\n')
  assert.equal(crypto.createHash('sha256').update(s).digest('hex').slice(0, 16), '3c835981e8238bae')
  const svg = qrSvg(text, { margin: 2, title: 'Link "this"' })
  assert.match(svg, /^<svg[^>]+viewBox="0 0 37 37"/)
  assert.match(svg, /aria-label="Link &quot;this&quot;"/)
  const dark = m.modules.flat().filter(Boolean).length
  assert.equal((svg.match(/h1v1h-1z/g) || []).length, dark)
  assert.throws(() => qrMatrix('x', { ecc: 'Z' }), /Unknown error correction/)
})

test('qr: the background is the light colour, or none at all (gift voucher cards, D1)', () => {
  const text = 'MV1.0000000000000000'
  const rect = svg => (svg.match(/<rect[^>]*>/g) || [])
  // As before: a white square behind the code and its margin, unless another colour is given.
  assert.deepEqual(rect(qrSvg(text, { margin: 2 })).map(r => r.match(/fill="([^"]+)"/)[1]), ['#ffffff'])
  assert.deepEqual(rect(qrSvg(text, { margin: 2, light: '#fef3c7' })).map(r => r.match(/fill="([^"]+)"/)[1]), ['#fef3c7'])
  // None, transparent or empty: no square, the code alone, its margin still in the viewBox.
  for (const light of ['none', 'transparent', '', null]) {
    const svg = qrSvg(text, { margin: 2, dark: '#123456', light })
    assert.deepEqual(rect(svg), [], String(light))
    const { size, modules } = qrMatrix(text)
    assert.match(svg, new RegExp('viewBox="0 0 ' + (size + 4) + ' ' + (size + 4) + '"'))
    assert.equal((svg.match(/h1v1h-1z/g) || []).length, modules.flat().filter(Boolean).length)
    assert.match(svg, /<path d="M[^"]+" fill="#123456"\/><\/svg>$/)
  }
  // A colour is escaped, as before.
  assert.match(qrSvg(text, { light: '"><x' }), /fill="&quot;&gt;&lt;x"/)
})
