// The office's colours (admin/src/lib/officeColours.js, docs/OFFICE_UI.md 9):
// whatever theme colour a group picks, the words drawn from it read, and the
// fixed late, due and done colours in admin/src/index.css read too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { contrast, hexToHsl, inkOn, officeColours, textSafe, READS_AT, INK } from '../../admin/src/lib/officeColours.js'

// The default, a dark green, a light yellow (the hard case), a bright blue, and a spread of the rest.
const THEMES = ['#630812', '#0b5d4b', '#f2b705', '#1d4ed8', '#000000', '#ffffff', '#ff0000', '#00ff00', '#7f7f7f', '#f97316', '#3b82f6', '#fdf2f8']

test('a theme colour used for words, and as the focus ring, reads on white, on a tile and on the ground', () => {
  for (const theme of THEMES) {
    const c = officeColours(theme)
    for (const on of ['#ffffff', c.tile, c.ground]) {
      assert.ok(contrast(c.ink, on) >= READS_AT, theme + ': ' + c.ink + ' on ' + on + ' is ' + contrast(c.ink, on).toFixed(2))
    }
  }
})

test('the words on the filled button are white or ink, whichever reads better', () => {
  for (const theme of THEMES) {
    const { fill, onFill } = officeColours(theme)
    assert.equal(fill, theme)
    const other = onFill === INK ? '#ffffff' : INK
    assert.ok(contrast(onFill, fill) >= contrast(other, fill), theme)
    assert.ok(contrast(onFill, fill) >= 4, theme + ' ' + contrast(onFill, fill).toFixed(2))
  }
  assert.equal(inkOn('#630812'), '#ffffff')
  assert.equal(inkOn('#f2b705'), INK)
})

test('a colour that already reads is left as the group picked it', () => {
  assert.equal(textSafe('#630812'), '#630812')
  assert.notEqual(textSafe('#f2b705'), '#f2b705')
})

test('a colour that is not one falls back to the default theme, and has no HSL', () => {
  assert.equal(officeColours('red').fill, '#630812')
  assert.equal(officeColours(null).fill, '#630812')
  assert.equal(hexToHsl('nope'), null)
  assert.equal(hexToHsl('#ffffff'), '0 0% 100%')
})

test('late, due and done read as words on white, on their own soft colours and on the default tile', () => {
  const css = fs.readFileSync(new URL('../../admin/src/index.css', import.meta.url), 'utf8')
  const shade = name => {
    const m = css.match(new RegExp('--' + name + ':\\s*(\\d+) (\\d+) (\\d+);'))
    assert.ok(m, 'index.css has no --' + name)
    return '#' + m.slice(1).map(v => Number(v).toString(16).padStart(2, '0')).join('')
  }
  const { tile } = officeColours('#630812')
  for (const role of ['late', 'due', 'done']) {
    for (const words of [600, 700, 800, 900]) {
      for (const on of ['#ffffff', shade(role + '-50'), shade(role + '-100'), tile]) {
        const c = contrast(shade(role + '-' + words), on)
        assert.ok(c >= READS_AT, role + '-' + words + ' on ' + on + ' is ' + c.toFixed(2))
      }
    }
  }
})
