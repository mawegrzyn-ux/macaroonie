// Slide decks and handouts (shared/pepperDecks.js): the caps, keep, the document and its policy.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { ArtifactError } from '../chatArtifacts.js'
import { DiagramError } from '../diagram.js'
import {
  normaliseDeck, deckHtml, density, slideLines, DeckError, DECK_CAPS, DECK_RUNTIME, deckPolicy,
} from '../pepperDecks.js'

const hash = s => createHash('sha256').update(s, 'utf8').digest('base64')
const x = n => 'x'.repeat(n)
const list = (n, len) => Array.from({ length: n }, (_, i) => (i + ' ' + x(len)).slice(0, len))
const BAD = '<script>alert(1)</script> "><img src=x onerror=alert(1)> javascript:alert(1) https://evil.example </style>'
const LOOK = { colors: { background: '#ffffff', text: '#1f2328', primary: '#b3261e', primary_text: '#ffffff', accent: '#f6e7e6', muted: '#5f6670', border: '#d9dce1' }, fonts: { heading: 'Playfair Display', body: 'Inter' }, shape: 'soft' }

const everyLayout = (kind = 'slides') => ({
  title: 'Week 50 ' + BAD.slice(0, 60),
  kind,
  slides: [
    { layout: 'title', heading: BAD.slice(0, 70), sub: BAD.slice(0, 140) },
    { layout: 'points', heading: 'Points ' + BAD.slice(0, 40), points: [BAD.slice(0, 80), 'https://evil.example/x'] },
    { layout: 'figures', heading: 'Figures', figures: [{ label: BAD.slice(0, 32), value: '<b>12</b>', note: 'javascript:alert(1)' }] },
    { layout: 'chart', heading: 'Chart', note: '</style>', chart: { kind: 'bar', labels: ['<script>alert(1)</script>', 'Leeds'], series: [{ label: '"><img src=x>', values: [10, 20], format: 'money' }] } },
    { layout: 'table', heading: 'Table', note: BAD.slice(0, 120), table: { columns: [{ label: '<i>Venue</i>' }, { label: 'Net', format: 'money' }], rows: [['</style><script>', 12.5], ['javascript:x', 3]] } },
    { layout: 'diagram', heading: 'Diagram one', diagram: { nodes: [{ id: 'a', label: '<script>alert(1)</script>' }, { id: 'b', label: 'https://evil.example' }], edges: [{ from: 'a', to: 'b', label: '"><img' }] } },
    { layout: 'diagram', heading: 'Diagram two', diagram: { nodes: [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two' }], edges: [{ from: 'a', to: 'b' }] } },
    { layout: 'steps', heading: 'Steps', steps: ['<em>first</em>', 'second'] },
    { layout: 'checklist', heading: 'Checklist', items: ['</style>', 'Lock up'] },
  ],
})

const refused = (fn, re, Kind = DeckError) => assert.throws(fn, err => err instanceof Kind && re.test(err.message), String(re))

test('the slide caps, each with its own words', () => {
  const C = DECK_CAPS.slides
  const deck = slide => () => normaliseDeck({ title: 'T', slides: [slide] })
  refused(() => normaliseDeck({ title: 'T', slides: Array.from({ length: C.slides + 1 }, () => ({ layout: 'title', heading: 'H' })) }), /^A slide deck has 16 slides at most/)
  refused(deck({ layout: 'points', heading: 'H', points: list(C.points + 1, 10) }), /^Slide 1: a points slide shows at most 5 points\. Split it over two slides, or make a handout\.$/)
  refused(deck({ layout: 'points', heading: 'H', points: [x(C.point + 1)] }), /^Slide 1: a point on a slide is 80 characters at most\. Shorten it, or make a handout\.$/)
  refused(deck({ layout: 'steps', heading: 'H', steps: list(C.steps + 1, 10) }), /a steps slide shows at most 5 steps/)
  refused(deck({ layout: 'steps', heading: 'H', steps: [x(C.step + 1)] }), /a step on a slide is 80 characters at most/)
  refused(deck({ layout: 'checklist', heading: 'H', items: list(C.checklist + 1, 10) }), /a checklist slide shows at most 6 items/)
  refused(deck({ layout: 'checklist', heading: 'H', items: [x(C.item + 1)] }), /^Slide 1: an item on a slide is 60 characters at most\. Shorten it, or make a handout\.$/)
  refused(deck({ layout: 'table', heading: 'H', table: { columns: ['A'], rows: Array.from({ length: 7 }, () => ['a']) } }),
    /^Slide 1: a table slide shows at most 6 rows and 4 columns\. Split it over two slides, or make a handout\.$/)
  refused(deck({ layout: 'table', heading: 'H', table: { columns: ['A', 'B', 'C', 'D', 'E'], rows: [['a']] } }), /at most 6 rows and 4 columns/)
  refused(deck({ layout: 'table', heading: 'H', table: { columns: ['A'], rows: [[x(25)]] } }), /column headings and cells on a slide are 24 characters at most/)
  refused(deck({ layout: 'chart', heading: 'H', chart: { kind: 'bar', labels: list(13, 3), series: [{ label: 'S', values: [1] }] } }), /a chart slide shows at most 12 labels and 4 series/)
  refused(deck({ layout: 'chart', heading: 'H', chart: { kind: 'bar', labels: ['a'], series: list(5, 2).map(l => ({ label: l, values: [1] })) } }), /at most 12 labels and 4 series/)
  const boxes = n => Array.from({ length: n }, (_, i) => ({ id: 'n' + i, label: 'Box ' + i }))
  refused(deck({ layout: 'diagram', heading: 'H', diagram: { nodes: boxes(13) } }), /a diagram slide shows at most 12 boxes and 16 arrows/)
  const ring = Array.from({ length: 17 }, (_, i) => ({ from: 'n' + (i % 12), to: 'n' + ((i + 5) % 12) }))
  refused(deck({ layout: 'diagram', heading: 'H', diagram: { nodes: boxes(12), edges: ring } }), /at most 12 boxes and 16 arrows/)
  refused(deck({ layout: 'figures', heading: 'H', figures: [1, 2, 3, 4, 5].map(i => ({ label: 'L' + i, value: '1' })) }), /at most 4 figures/)
  refused(deck({ layout: 'figures', heading: 'H', figures: [{ label: 'L', value: x(17) }] }), /value 16/)
  refused(deck({ layout: 'title', heading: x(71) }), /a heading is 70 characters at most/)
  refused(deck({ layout: 'title', heading: ' ' }), /^Slide 1: give it a heading\.$/)
  refused(deck({ layout: 'title', heading: 'H', sub: x(141) }), /140 characters at most/)
  refused(deck({ layout: 'chart', heading: 'H', note: x(121), chart: { kind: 'bar', labels: ['a'], series: [{ label: 'S', values: [1] }] } }), /a note is 120 characters at most/)
  refused(deck({ layout: 'poster', heading: 'H' }), /layout is one of/)
  refused(() => normaliseDeck({ title: ' ', slides: [{ layout: 'title', heading: 'H' }] }), /A deck needs a title/)
  refused(() => normaliseDeck({ title: 'T', slides: [] }), /at least one slide/)
})

test('a handout holds more: its own caps and words', () => {
  const C = DECK_CAPS.handout
  const deck = slide => () => normaliseDeck({ title: 'T', kind: 'handout', slides: [slide] })
  refused(() => normaliseDeck({ title: 'T', kind: 'handout', slides: Array.from({ length: C.slides + 1 }, () => ({ layout: 'title', heading: 'H' })) }), /^A handout has 12 sections at most/)
  assert.equal(deck({ layout: 'points', heading: 'H', points: list(C.points, C.point) })().slides[0].points.length, 8)
  refused(deck({ layout: 'points', heading: 'H', points: list(C.points + 1, 10) }), /^Section 1: a points section shows at most 8 points\. Split it over two sections\.$/)
  refused(deck({ layout: 'points', heading: 'H', points: [x(C.point + 1)] }), /^Section 1: a point on a section is 160 characters at most\. Shorten it\.$/)
  refused(deck({ layout: 'steps', heading: 'H', steps: list(C.steps + 1, 10) }), /at most 10 steps/)
  refused(deck({ layout: 'checklist', heading: 'H', items: list(C.checklist + 1, 10) }), /at most 15 items/)
  refused(deck({ layout: 'checklist', heading: 'H', items: [x(C.item + 1)] }), /90 characters at most/)
  const rows = n => Array.from({ length: n }, () => ['a', 'b', 'c', 'd', 'e', 'f'])
  assert.equal(deck({ layout: 'table', heading: 'H', table: { columns: ['A', 'B', 'C', 'D', 'E', 'F'], rows: rows(20) } })().slides[0].table.rows.length, 20)
  refused(deck({ layout: 'table', heading: 'H', table: { columns: ['A'], rows: rows(21) } }), /a table section shows at most 20 rows and 6 columns\. Split it over two sections\./)
  refused(deck({ layout: 'table', heading: 'H', table: { columns: ['A'], rows: [[x(41)]] } }), /40 characters at most/)
  refused(deck({ layout: 'chart', heading: 'H', chart: { kind: 'bar', labels: list(32, 3), series: [{ label: 'S', values: [1] }] } }), /at most 31 labels and 6 series/)
  refused(deck({ layout: 'diagram', heading: 'H', diagram: { nodes: Array.from({ length: 25 }, (_, i) => ({ id: 'n' + i, label: 'B' })) } }), /at most 24 boxes and 32 arrows/)
})

test('a table\'s, chart\'s or diagram\'s own rules are passed on with the slide\'s number', () => {
  refused(() => normaliseDeck({ title: 'T', slides: [{ layout: 'title', heading: 'H' }, { layout: 'chart', heading: 'H', chart: { kind: 'pie', labels: ['a'], series: [{ label: 'A', values: [1] }, { label: 'B', values: [2] }] } }] }),
    /^Slide 2: a pie chart shows one series/, ArtifactError)
  refused(() => normaliseDeck({ title: 'T', slides: [{ layout: 'table', heading: 'H', table: { columns: [], rows: [['a']] } }] }), /^Slide 1: a table needs at least one column/, ArtifactError)
  refused(() => normaliseDeck({ title: 'T', slides: [{ layout: 'diagram', heading: 'H', diagram: { nodes: [{ id: 'a', label: 'A' }], edges: [{ from: 'a', to: 'z' }] } }] }), /^Slide 1: an arrow goes to "z"/, DiagramError)
})

test('keep copies a slide from the latest version, checked again against this version\'s caps', () => {
  const v1 = normaliseDeck(everyLayout(), { currency: 'EUR' })
  refused(() => normaliseDeck({ title: 'T', slides: [{ layout: 'keep', slide: 1 }] }), /^keep only works when changing a deck: set deck to the title of a deck made in this chat\.$/)
  const v2 = normaliseDeck({ title: 'T', slides: [{ layout: 'keep', slide: 1 }, { layout: 'points', heading: 'New', points: ['a'] }, { layout: 'keep', slide: 5 }] }, { previous: v1 })
  assert.deepEqual(v2.slides[0], v1.slides[0])
  assert.deepEqual(v2.slides[2], v1.slides[4])
  assert.equal(v2.slides[2].table.currency, 'EUR', 'a kept table keeps its money')
  refused(() => normaliseDeck({ title: 'T', slides: [{ layout: 'keep', slide: 10 }] }, { previous: v1 }), /^This deck has 9 slides: there is no slide 10\.$/)
  refused(() => normaliseDeck({ title: 'T', slides: [{ layout: 'keep', slide: 0 }] }, { previous: v1 }), /there is no slide 0/)
  // A handout's big table can't be kept on a slide.
  const big = normaliseDeck({ title: 'H', kind: 'handout', slides: [{ layout: 'table', heading: 'H', table: { columns: ['A'], rows: Array.from({ length: 12 }, () => ['a']) } }] })
  refused(() => normaliseDeck({ title: 'H', slides: [{ layout: 'keep', slide: 1 }] }, { previous: big }), /^Slide 1: a table slide shows at most 6 rows/)
  refused(() => normaliseDeck({ title: 'H', kind: 'handout', slides: [{ layout: 'keep', slide: 2 }] }, { previous: big }), /^This handout has 1 section: there is no section 2\.$/)
  assert.deepEqual(slideLines(v2), ['1. ' + v1.slides[0].heading + ' (title)', '2. New (points)', '3. Table (table)'])
})

test('density: below 1 for a slide at its caps, 1 for a short one', () => {
  const C = DECK_CAPS.slides
  const full = normaliseDeck({ title: 'T', slides: [
    { layout: 'points', heading: x(70), points: list(C.points, C.point) },
    { layout: 'table', heading: x(70), table: { columns: list(4, 24), rows: Array.from({ length: 6 }, () => list(4, 24)) } },
    { layout: 'points', heading: 'Short', points: ['One', 'Two'] },
    { layout: 'title', heading: 'Hello' },
  ] })
  const d = full.slides.map(density)
  assert.ok(d[0] < 1 && d[0] >= 0.7, 'points at caps ' + d[0])
  assert.ok(d[1] < 1 && d[1] >= 0.7, 'table at caps ' + d[1])
  assert.equal(d[2], 1)
  assert.equal(d[3], 1)
  assert.ok(d.every(v => Math.round(v * 100) % 5 === 0), 'steps of 0.05: one class each')
})

test('the document: every word escaped, one marker per diagram, no link, no style attribute, the logo only as data', () => {
  const deck = normaliseDeck(everyLayout(), { currency: 'GBP' })
  const logo = { mimetype: 'image/png', base64: Buffer.from('not really a png').toString('base64') }
  for (const as of ['view', 'file']) {
    const html = deckHtml(deck, { look: LOOK, brand: 'Thai <b>House</b>', logo, as, hash })
    assert.ok(html.startsWith('<!doctype html>'))
    assert.ok(!/<script>alert|<img src=x|<\/style><script>|<i>Venue|<em>first|<b>12|<b>House/.test(html), 'nothing the model wrote is markup')
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.ok(!/href=/i.test(html), 'no link')
    assert.ok(!/\son[a-z]+=/i.test(html.replace(/onerror=alert\(1\)&gt;/g, '')), 'no event handler attribute')
    const srcs = [...html.matchAll(/\ssrc="([^"]*)"/g)].map(m => m[1])
    assert.ok(srcs.length === 1 && srcs[0].startsWith('data:image/png;base64,'), 'the logo is the one src')
    assert.equal((html.match(/<\/style>/g) || []).length, 1, 'one style element, never closed early')
    // A style attribute only on the chart's own SVG root (blocked by the policy, accepted).
    const styled = [...html.matchAll(/<([a-z]+)[^>]*\sstyle="/g)].map(m => m[1])
    assert.deepEqual(styled, ['svg'])
    assert.match(html, /<marker id="dg-arrow-6"/)
    assert.match(html, /<marker id="dg-arrow-7"/)
    assert.ok(!html.includes('id="dg-arrow"'), 'no diagram uses the shared default id')
    assert.match(html, /--primary:#b3261e;/)
    assert.match(html, /--heading-font:'Playfair Display'/)
    assert.match(html, /aria-label="Slide 2 of 9: Points /)
    assert.ok(!/<section[^>]*style=/.test(html))
  }
  // A logo that isn't a PNG or JPEG, or isn't plain base64, is left out.
  assert.ok(!deckHtml(deck, { logo: { mimetype: 'image/svg+xml', base64: 'PHN2Zz4=' }, hash }).includes('<img'))
  assert.ok(!deckHtml(deck, { logo: { mimetype: 'image/png', base64: '"><script>' }, hash }).includes('<img'))
  // Colours and fonts that aren't checked values fall back.
  const odd = deckHtml(deck, { look: { colors: { primary: 'red;}</style><script>' }, fonts: { heading: 'Evil"}' } }, hash })
  assert.ok(!odd.includes('</style><script>') && !odd.includes('Evil'))
})

test('the policy comes first and pins the one script and the one style by their hashes', () => {
  const deck = normaliseDeck(everyLayout(), { currency: 'GBP' })
  const style = html => html.match(/<style>([\s\S]*?)<\/style>/)[1]
  const meta = html => html.match(/<head><meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1]
  const view = deckHtml(deck, { look: LOOK, brand: 'B', as: 'view', hash })
  const policy = meta(view)
  assert.ok(policy, 'the policy is the first thing in head')
  for (const d of ['default-src \'none\'', 'img-src data:', 'font-src \'none\'', 'connect-src \'none\'', 'media-src \'none\'', 'form-action \'none\'',
    'frame-src \'none\'', 'child-src \'none\'', 'worker-src \'none\'', 'manifest-src \'none\'', 'base-uri \'none\'', 'object-src \'none\'']) {
    assert.ok(policy.includes(d), d)
  }
  assert.ok(policy.includes('script-src \'sha256-' + hash(DECK_RUNTIME) + '\''))
  assert.ok(policy.includes('style-src \'sha256-' + hash(style(view)) + '\''))
  const scripts = [...view.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1])
  assert.deepEqual(scripts, [DECK_RUNTIME], 'the runtime is the only script')
  assert.equal((view.match(/<script/g) || []).length, 1)
  assert.match(view, /<section class="slide l-points d-\d+" aria-label="Slide 2 of 9[^"]*" hidden>/, 'in view, slides after the first are hidden')
  assert.ok(!/<section class="slide l-title[^>]*hidden/.test(view))
  for (const html of [deckHtml(deck, { look: LOOK, as: 'file', hash }), deckHtml({ ...deck, kind: 'handout' }, { look: LOOK, as: 'view', hash })]) {
    assert.ok(meta(html).includes('script-src \'none\''))
    assert.ok(!html.includes('<script'))
    assert.ok(meta(html).includes('style-src \'sha256-' + hash(style(html)) + '\''))
    assert.ok(!/ hidden>/.test(html))
  }
  assert.equal(deckPolicy({ script: null, style: 'abc' }).split('; ')[1], 'script-src \'none\'')
  // The rest of head, in order.
  assert.match(view, /<meta charset="utf-8"><meta name="viewport"[^>]+><meta name="referrer" content="no-referrer"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><meta http-equiv="x-dns-prefetch-control" content="off"><title>/)
  // A file prints one slide per page; a handout on A4.
  assert.match(style(deckHtml(deck, { as: 'file', hash })), /@page\{size:338\.67mm 190\.5mm;margin:0\}/)
  assert.match(style(deckHtml({ ...deck, kind: 'handout' }, { as: 'file', hash })), /@page\{size:A4;margin:14mm\}/)
  // Type from the slide's width: the vw line first, for browsers without container units.
  assert.match(style(view), /font-size:calc\(100vw \/ 32 \* var\(--s\)\);font-size:calc\(100cqw \/ 32 \* var\(--s\)\)/)
})

test('the runtime: one slide at a time, messages only from the app, no key or pointer handler', () => {
  assert.ok(!/keydown|keyup|keypress|pointer|click|touch|mouse|focus/i.test(DECK_RUNTIME))
  assert.ok(DECK_RUNTIME.includes('e.source !== parent'))
  assert.ok(DECK_RUNTIME.includes('"pepper-deck:go"') && DECK_RUNTIME.includes('"pepper-deck:at"'))
  assert.ok(!/setAttribute|\.style|innerHTML|location|fetch|open\(/.test(DECK_RUNTIME))
  assert.ok(DECK_RUNTIME.split('\n').length <= 8, 'about 8 lines')
})
