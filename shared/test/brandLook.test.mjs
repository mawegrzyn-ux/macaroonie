// The brand's look (shared/brandLook.js): the rules Brand & theme, Look and
// layout and Pepper's brand tools share.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BRAND_COLOURS, READY_LOOKS, STANDARD_LOOK, SPACE_WORDS, DEFAULT_BOXED_STEPS,
  boxedSteps, changeTheme, colourProblems, fullTheme, lineColour, lookColumns, lookLines, ownLookCopy,
} from '../brandLook.js'
import { cornersOf, websiteCorners } from '../themeKit.js'
import { isFontName } from '../fonts.js'
import { BRAND_OVERRIDE_FIELDS } from '../siteConfig.js'

const labels = r => r.changes.map(c => c.label + ': ' + c.before + ' > ' + c.after)

test('a change keeps everything it does not name, and says what changed in words', () => {
  const saved = {
    colors: { primary: '#111111', background_image: '/uploads/x.jpg' },
    spacing: { gap_px: 9, container_max_px: 1200 },
    logo: { height_px: 60 }, buttons: { padding_x_px: 40, radius_px: 4 },
  }
  const r = changeTheme(saved, { colors: { primary: '#222222' }, spacing: { boxed_step: 4 } })
  assert.deepEqual(r.theme, {
    ...saved,
    colors: { primary: '#222222', background_image: '/uploads/x.jpg' },
    spacing: { gap_px: 9, container_max_px: 1200, boxed_step: 4 },
  })
  assert.deepEqual(labels(r), ['Main colour: #111111 > #222222', 'Space at the sides: Small, 24 px > Large, 64 px'])
  assert.equal(saved.colors.primary, '#111111', 'the saved theme is not touched')
})

test('no change for what is there already, written or not, in any case', () => {
  assert.deepEqual(changeTheme({}, { colors: { primary: STANDARD_LOOK.colors.primary.toUpperCase() } }).changes, [])
  assert.deepEqual(changeTheme(null, { from: 'standard' }).changes, [])
  assert.deepEqual(changeTheme({ colors: { primary: '#FFF' } }, { colors: { primary: '#ffffff' } }).changes, [])
  assert.deepEqual(changeTheme({}, {}).changes, [])
})

test('starting from a look: its colours and fonts, then what was asked on top; the standard look takes the picture off', () => {
  const r = changeTheme({ spacing: { gap_px: 9 }, buttons: { padding_x_px: 40 } }, { from: 'fresh-greens', colors: { accent: '#123456' }, corners: 'round' })
  const greens = READY_LOOKS.find(l => l.key === 'fresh-greens').theme
  assert.deepEqual(r.theme.colors, { ...greens.colors, accent: '#123456' })
  assert.deepEqual(r.theme.typography, greens.typography)
  assert.deepEqual(r.theme.spacing, { gap_px: 9 }, 'the layout stays')
  assert.deepEqual(r.theme.buttons, { padding_x_px: 40, radius_px: websiteCorners('round').buttons.radius_px })
  const back = changeTheme({ colors: { primary: '#000000', background_image: '/x.jpg' }, spacing: { gap_px: 9 } }, { from: 'standard' })
  assert.equal(back.theme.colors.background_image, null)
  assert.equal(back.theme.colors.primary, STANDARD_LOOK.colors.primary)
  assert.deepEqual(back.theme.spacing, { gap_px: 9 })
})

test('the five spaces: one changed keeps the other four; a space in use says its new size', () => {
  const r = changeTheme({}, { steps: { 2: { value: 5, unit: '%', mobile_value: 12, mobile_unit: 'px' } } })
  assert.equal(r.theme.spacing.boxed_steps.length, 5)
  assert.deepEqual(r.theme.spacing.boxed_steps[0], DEFAULT_BOXED_STEPS[0])
  assert.deepEqual(labels(r), [
    'Space at the sides: Small, 24 px > Small, 5%',
    'The size called Small: 24 px > 5% (12 px on a phone)',
  ])
  assert.equal(boxedSteps({ boxed_steps: [{ value: 1, unit: 'px' }] }), DEFAULT_BOXED_STEPS, 'not five: the usual ones')
  assert.equal(SPACE_WORDS.length, 6)
})

test('a picture behind the page: put there, swapped, taken off', () => {
  const swap = (was, now) => labels(changeTheme({ colors: { background_image: was } }, { colors: { background_image: now } }))
  assert.deepEqual(swap(null, '/a.jpg'), ['Picture behind the page: None > Yes'])
  assert.deepEqual(swap('/a.jpg', '/b.jpg'), ['Picture behind the page: Yes > Another picture'])
  assert.deepEqual(swap('/a.jpg', null), ['Picture behind the page: Yes > None'])
  assert.deepEqual(swap('/a.jpg', '/a.jpg'), [])
})

test('every setting has one line; corners go there and back', () => {
  const lines = lookLines({})
  assert.equal(new Set(lines.map(l => l.label)).size, lines.length)
  for (const c of BRAND_COLOURS) assert.ok(lines.some(l => l.label === c.label), c.label)
  for (const s of ['square', 'soft', 'round']) assert.equal(cornersOf(websiteCorners(s)), s)
  assert.equal(cornersOf(STANDARD_LOOK), 'soft')
})

test('the ready-made looks and the standard one can be read, and their fonts exist', () => {
  for (const l of READY_LOOKS) {
    assert.deepEqual(Object.keys(l.theme.colors).sort(), BRAND_COLOURS.map(c => c.key).sort(), l.key)
    assert.ok(isFontName(l.theme.typography.heading_font) && isFontName(l.theme.typography.body_font), l.key)
    const { text, muted } = colourProblems(l.theme.colors)
    assert.equal(text, undefined, l.key)
    assert.equal(muted, undefined, l.key)
  }
  assert.deepEqual(colourProblems(STANDARD_LOOK.colors), {})
})

test('a card draws a chip for a brand colour\'s line only', () => {
  assert.equal(lineColour('Main colour: #630812'), '#630812')
  assert.equal(lineColour('Order: #123456'), null)
  assert.equal(lineColour('Main colour: red'), null)
  assert.equal(lineColour(null), null)
})

test('what is saved: the older columns follow the theme; a look of its own copies every field it covers', () => {
  assert.deepEqual(lookColumns({ colors: { primary: '#222222' }, spacing: {} }), { theme: { colors: { primary: '#222222' }, spacing: {} }, primary_colour: '#222222' })
  assert.equal(lookColumns({ typography: { body_font: 'Lora' } }).font_family, 'Lora')
  const copy = ownLookCopy({ tagline: 'Hi', theme: { colors: { primary: '#222222' }, old_part: 1 } })
  assert.deepEqual(Object.keys(copy).sort(), [...BRAND_OVERRIDE_FIELDS, 'use_brand_override'].sort())
  assert.deepEqual(copy.theme, { colors: { primary: '#222222' } }, 'a part with no place is left out: the route refuses it')
  assert.deepEqual(Object.keys(fullTheme({})), Object.keys(STANDARD_LOOK))
})
