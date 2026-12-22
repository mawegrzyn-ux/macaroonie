// shared/test/brandFonts.test.mjs: a group's own fonts (shared/brandFonts.js)
// and the font name rule they share with Google's (shared/fonts.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fontFormat, familyProblem, brandFamilies, fontFaceCss, faceLabel, FONT_FORMATS, BRAND_FONT_LIMITS,
} from '../brandFonts.js'
import { isFontName, cleanFontName, isGoogleFont, googleFontsUrl, themeFonts } from '../fonts.js'

const bytes = (head) => Uint8Array.from([...head, ...new Array(20).fill(0)])

test('a file\'s format is what its first bytes say, never its name', () => {
  assert.equal(fontFormat(bytes([0x77, 0x4f, 0x46, 0x32])), 'woff2')
  assert.equal(fontFormat(bytes([0x77, 0x4f, 0x46, 0x46])), 'woff')
  assert.equal(fontFormat(bytes([0x00, 0x01, 0x00, 0x00])), 'ttf')
  assert.equal(fontFormat(bytes([0x74, 0x72, 0x75, 0x65])), 'ttf')
  assert.equal(fontFormat(bytes([0x4f, 0x54, 0x54, 0x4f])), 'otf')
  assert.equal(fontFormat(bytes([0x74, 0x74, 0x63, 0x66])), null, 'a collection')
  assert.equal(fontFormat(bytes([0x89, 0x50, 0x4e, 0x47])), null, 'a PNG')
  assert.equal(fontFormat(bytes([0x50, 0x4b, 0x03, 0x04])), null, 'a zip')
  assert.equal(fontFormat(Uint8Array.from([0x77, 0x4f, 0x46, 0x32])), null, 'too short')
  assert.equal(fontFormat(null), null)
  assert.equal(BRAND_FONT_LIMITS.bytes, 2 * 1024 * 1024)
  assert.equal(BRAND_FONT_LIMITS.files, 20)
})

test('a family\'s name: safe in CSS, never a Google font\'s, never an object\'s own', () => {
  assert.equal(familyProblem('Acme Sans'), null)
  assert.equal(familyProblem('  Acme   Sans '), null, 'trimmed and single-spaced first')
  assert.equal(cleanFontName('  Acme   Sans '), 'Acme Sans')
  assert.match(familyProblem('Inter'), /on the font lists already/)
  assert.match(familyProblem('inter'), /^Inter is on the font lists already/, 'whatever its capitals')
  assert.equal(familyProblem('oswald'), null, 'a display font only when its list is given')
  assert.match(familyProblem('oswald', { listed: ['Oswald', 'Bebas Neue'] }), /^Oswald is on/)
  for (const bad of ['', '"; } body {', 'Acme/Sans', 'constructor', '__proto__', 'x'.repeat(61), '-dash']) {
    assert.ok(familyProblem(bad), JSON.stringify(bad))
    assert.equal(isFontName(bad), false, JSON.stringify(bad))
  }
  // A line break in what was typed is a space once cleaned, never in a stored name.
  assert.equal(isFontName('Acme\nSans'), false)
  assert.equal(cleanFontName('Acme\nSans'), 'Acme Sans')
  assert.ok(isFontName('Ñandú 2'), 'letters of any language')
  assert.equal(isGoogleFont('constructor'), false)
  assert.equal(isGoogleFont('Lora'), true)
})

test('only Google\'s fonts go into a Google address; the accent font may be the group\'s own', () => {
  const url = googleFontsUrl(['Lora', 'Acme Sans', 'constructor'])
  assert.ok(url.includes('family=Lora'))
  assert.ok(!url.includes('Acme') && !url.includes('constructor'))
  assert.equal(googleFontsUrl(['Acme Sans']), null)
  assert.equal(themeFonts({ script_font: 'Acme Script' }).accent, 'Acme Script')
  assert.equal(themeFonts({ script_font: 'bad;}' }).accent, 'Caveat')
})

test('@font-face rules: the families named, safe addresses only, absolute with a base', () => {
  const fonts = [
    { family: 'Acme Sans', weight: 400, style: 'normal', format: 'woff2', url: '/uploads/t1/fonts/a.woff2' },
    { family: 'Acme Sans', weight: 700, style: 'italic', format: 'ttf', url: '/uploads/t1/fonts/b.ttf' },
    { family: 'Other', weight: 400, style: 'normal', format: 'otf', url: 'https://cdn.example/o.otf' },
    { family: 'Bad', weight: 400, style: 'normal', format: 'woff2', url: '/uploads/x"); } body { color:red' },
    { family: 'Inter', weight: 400, style: 'normal', format: 'woff2', url: '/uploads/t1/fonts/inter.woff2' },
    { family: 'Odd', weight: 450, style: 'oblique', format: 'woff', url: '/uploads/t1/fonts/o.woff' },
    { family: 'Wrong', weight: 400, style: 'normal', format: 'eot', url: '/uploads/t1/fonts/w.eot' },
  ]
  assert.equal(fontFaceCss(fonts, { names: ['Acme Sans'] }),
    '@font-face{font-family:"Acme Sans";src:url("/uploads/t1/fonts/a.woff2") format("woff2");font-weight:400;font-style:normal;font-display:swap}\n'
    + '@font-face{font-family:"Acme Sans";src:url("/uploads/t1/fonts/b.ttf") format("truetype");font-weight:700;font-style:italic;font-display:swap}')
  const all = fontFaceCss(fonts)
  assert.ok(all.includes('"Other"') && all.includes('format("opentype")'))
  assert.ok(!all.includes('Bad') && !all.includes('"Inter"') && !all.includes('Wrong'))
  assert.ok(all.includes('"Odd"') && all.includes('font-weight:400;font-style:normal'), 'an odd weight or style falls back')
  assert.ok(fontFaceCss(fonts, { names: new Set(['Acme Sans']), base: 'https://zpa.macaroonie.com/' })
    .includes('url("https://zpa.macaroonie.com/uploads/t1/fonts/a.woff2")'))
  assert.equal(fontFaceCss(fonts, { names: [] }), '')
  assert.deepEqual(brandFamilies(fonts), ['Acme Sans', 'Bad', 'Inter', 'Odd', 'Other', 'Wrong'])
  assert.deepEqual(brandFamilies([{ family: 'B' }, { family: 'A' }, { family: 'B' }, { family: 'x;y' }]), ['A', 'B'])
  assert.equal(faceLabel({ family: 'Acme Sans', weight: 700, style: 'italic' }), 'Acme Sans Bold italic')
  assert.equal(FONT_FORMATS.ttf.css, 'truetype')
})

test('@font-face rules with the file held as data: only when asked, a font\'s type and base64 only; block for a print file', () => {
  const held = [
    { family: 'Acme Sans', weight: 700, style: 'normal', format: 'woff2', url: 'data:font/woff2;base64,d09GMgABAAA=' },
    { family: 'Quote', weight: 400, style: 'normal', format: 'woff2', url: 'data:font/woff2;base64,AAAA");}body{color:red' },
    { family: 'Html', weight: 400, style: 'normal', format: 'woff2', url: 'data:text/html;base64,PHNjcmlwdD4=' },
  ]
  assert.equal(fontFaceCss(held), '', 'a data address is refused unless asked for')
  assert.equal(fontFaceCss(held, { data: true, display: 'block' }),
    '@font-face{font-family:"Acme Sans";src:url("data:font/woff2;base64,d09GMgABAAA=") format("woff2");font-weight:700;font-style:normal;font-display:block}')
  assert.match(fontFaceCss(held, { data: true }), /font-display:swap\}$/)
  assert.match(fontFaceCss(held, { data: true, display: 'optional' }), /font-display:swap\}$/, 'only block or swap')
})
