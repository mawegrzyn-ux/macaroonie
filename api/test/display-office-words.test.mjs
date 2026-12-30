// The Customer displays page's words (admin/src/components/pos/displayWords.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { displayDesignOf, displaySource, displayLines, shapeNote, displayDesignsSentence, shownOn } from '../../admin/src/components/pos/displayWords.js'

const wide = { id: 'a', name: 'Counter', design: { width: 1280, height: 800 } }
const tall = { id: 'b', name: 'Upright', design: { width: 800, height: 1280 } }
const till = { id: 't', name: 'Bar till' }

test('a display shows the design picked for it, else the first', () => {
  assert.equal(displayDesignOf([wide, tall], { settings: { display_design_id: 'b' } }), tall)
  assert.equal(displayDesignOf([wide, tall], { settings: { display_design_id: 'gone' } }), wide)
  assert.equal(displayDesignOf([], { settings: {} }), null)
})

test('whose order it shows, also once that till was taken off', () => {
  const d = { settings: { source_id: 't' } }
  assert.match(displayLines(d, [till], [wide])[0], /order on Bar till\. Design: Counter\./)
  assert.equal(displaySource(d, [{ ...till, revoked_at: '2026-12-30' }]).gone, true)
  assert.match(displayLines(d, [], [])[0], /was taken off.*standard design/)
  assert.match(displayLines({ settings: {} }, [till], [wide])[0], /^On its own/)
})

test('a screen of another shape than its design is said, a bigger one of the same shape is not', () => {
  const on = (width, height) => ({ info: { width, height } })
  assert.equal(shapeNote(on(1920, 1200), wide), null)
  assert.match(shapeNote(on(800, 1280), wide), /Turn the display/)
  assert.match(shapeNote(on(800, 480), wide), /Pick a design of its shape/)
  assert.equal(shapeNote({}, wide), null)
})

test('the designer list', () => {
  assert.match(displayDesignsSentence(0), /No designs yet/)
  assert.match(displayDesignsSentence(3), /^3 designs/)
  assert.equal(shownOn([{ name: 'D', venue: 'Ware' }], false), 'Shown on D (Ware).')
  assert.match(shownOn([], true), /No display shows it yet/)
})
