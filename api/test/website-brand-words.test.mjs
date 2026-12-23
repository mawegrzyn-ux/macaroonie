// Brand & theme in words (admin/src/components/website/brandWords.js): the
// sentence under the page's name, colours words can't be read on, how putting
// the brand on other designs went, and what a form keeps of what was typed.
// No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BRAND_COLOURS, applyResult, brandSentence, colourName, colourProblems, designs, leftAfter, unsaved, waiting, withEdit,
} from '../../admin/src/components/website/brandWords.js'

const LIVE = { exists: true, never_published: false, changes: [] }
const CHANGED = { ...LIVE, changes: [{ label: 'Home page' }, { label: 'Brand & theme' }] }
const full = { logo_url: '/l.png', theme: { colors: { primary: '#630812' } } }
const says = (brand, status) => brandSentence({ name: 'Thai House', brand, status })

test('the sentence says what is there and what is missing', () => {
  assert.equal(says({ theme: {} }, LIVE), 'Thai House has no logo and no colours of its own yet.')
  assert.equal(says({ theme: full.theme }, LIVE), 'Thai House has no logo yet.')
  assert.equal(says({ logo_url: '/l.png', theme: {} }, LIVE), 'Thai House still has the standard colours and fonts.')
  assert.equal(says(full, LIVE), 'Thai House has its logo, colours and fonts. The website shows them.')
})

test('it says when the website is behind, and nothing it doesn\'t know', () => {
  assert.equal(says(full, CHANGED), 'Thai House has its logo, colours and fonts. Some of it isn\'t on the website yet.')
  assert.equal(says(full, null), 'Thai House has its logo, colours and fonts.')
  assert.equal(says(full, { exists: true, never_published: true, changes: [] }), 'Thai House has its logo, colours and fonts.')
  assert.equal(brandSentence({ name: null, brand: full, status: LIVE }), ' ')
  assert.equal(brandSentence({ name: 'Thai House', brand: undefined, status: LIVE }), ' ')
})

test('only the brand\'s own changes wait for Publish here', () => {
  assert.equal(waiting(CHANGED), true)
  assert.equal(waiting({ ...LIVE, changes: [{ label: 'Header' }] }), false)
  assert.equal(waiting({ ...LIVE, changes: [{ label: 'Ware: own brand & theme' }] }), false)
  assert.equal(waiting(null), false)
})

test('a colour words can\'t be read on says so, on the colour to change', () => {
  const good = { primary: '#630812', background: '#ffffff', surface: '#f9f6f1', text: '#1a1a1a', muted: '#666666' }
  assert.deepEqual(colourProblems(good), {})
  assert.match(colourProblems({ ...good, primary: '#d4af37' }).primary, /white words on buttons/)
  assert.equal(colourProblems({ ...good, background: '#1a1a1a', surface: '#2a2a2a' }).text, 'Hard to read on the page and cards.')
  assert.equal(colourProblems({ ...good, muted: '#eeeeee' }).muted, 'Hard to read on the page and cards.')
  assert.equal(colourProblems({ ...good, background: '#111111', surface: '#ffffff', text: '#1a1a1a' }).text, 'Hard to read on the page.')
  assert.equal(colourProblems({ ...good, primary: '#1a1a1a', background: '#111111' }).primary, 'Hard to see on the page colour.')
  assert.deepEqual(colourProblems({}), {})
})

test('each colour has one name', () => {
  assert.equal(colourName('primary'), 'Main colour')
  assert.equal(colourName('muted'), 'Quiet text')
  assert.equal(new Set(BRAND_COLOURS.map(c => c.label)).size, 7)
})

test('putting it on other designs', () => {
  assert.equal(designs(1), '1 design')
  assert.equal(applyResult(3, 0), 'The brand is on 3 designs. Kiosks and screens show it within a minute.')
  assert.equal(applyResult(0, 1), '1 design couldn\'t be changed: the list says why.')
  assert.equal(applyResult(1, 2), 'The brand is on 1 design. Kiosks and screens show it within a minute. 2 designs couldn\'t be changed: the list says why.')
})

test('a form keeps what was typed, and lets go of what is as saved', () => {
  const saved = { brand_name: 'Thai House', tagline: '' }
  const one = withEdit({}, saved, 'brand_name', 'Thai Garden')
  assert.deepEqual(one, { brand_name: 'Thai Garden' })
  assert.deepEqual(withEdit(one, saved, 'brand_name', 'Thai House'), {})
  assert.deepEqual(withEdit(one, saved, 'tagline', ''), one)
  assert.equal(unsaved(one, saved), true)
  // Another save caught up with it, or empty and never set are the same.
  assert.equal(unsaved(one, { brand_name: 'Thai Garden' }), false)
  assert.equal(unsaved({ logo_url: '' }, { logo_url: null }), false)
})

test('a save takes away only what it sent', () => {
  const sent = { a: '#111111', b: '#222222' }
  assert.deepEqual(leftAfter({ a: '#111111' }, sent), {})
  assert.deepEqual(leftAfter({ a: '#111111', b: '#333333' }, sent), { b: '#333333' })
  assert.deepEqual(leftAfter({ c: 'new' }, sent), { c: 'new' })
})
