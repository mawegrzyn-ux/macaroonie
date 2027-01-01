// The office and the phone app pick up a new version by themselves: when they
// may start afresh, and which copy of the app a page runs
// (admin/src/lib/newVersionRule.js). The watching itself is checked in a
// browser against two builds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mainScript, isNewer, startAfresh, isMissingPart, IDLE_MS, AWAY_MS } from '../../admin/src/lib/newVersionRule.js'

const built = name => `<!DOCTYPE html><html><head>
    <link rel="icon" href="/favicon.svg" />
    <script type="module" crossorigin src="/assets/${name}.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-D4.css">
    <script id="vite-plugin-pwa:register-sw" src="/registerSW.js"></script></head><body><div id="root"></div></body></html>`

test('the copy a page runs is its main script, whatever else the page holds', () => {
  assert.equal(mainScript(built('index-Bx1')), '/assets/index-Bx1.js')
  assert.equal(mainScript('<script src="/assets/a-1.js" type="module"></script>'), '/assets/a-1.js')
  // Not a built copy (the development server), not a page at all.
  assert.equal(mainScript('<script type="module" src="/src/main.jsx"></script>'), null)
  assert.equal(mainScript('Bad gateway'), null)
  assert.equal(mainScript(null), null)
})

test('another copy on the server is a newer one; not knowing is not', () => {
  assert.equal(isNewer('/assets/index-A.js', '/assets/index-B.js'), true)
  assert.equal(isNewer('/assets/index-A.js', '/assets/index-A.js'), false)
  assert.equal(isNewer(null, '/assets/index-B.js'), false)
  assert.equal(isNewer('/assets/index-A.js', null), false)
})

test('a fresh start waits for a moment that costs nobody anything', () => {
  const now = { ready: true, busy: false, moved: false, typed: false, idleMs: 0, awayMs: null }
  assert.equal(startAfresh(now), false, 'someone is using the page')
  // As the next page opens, also right after typing on the one before it.
  assert.equal(startAfresh({ ...now, moved: true }), true)
  assert.equal(startAfresh({ ...now, moved: true, typed: true }), true)
  // Nobody has touched it for a while; or it has just come back on screen after a while.
  assert.equal(startAfresh({ ...now, idleMs: IDLE_MS }), true)
  assert.equal(startAfresh({ ...now, idleMs: IDLE_MS - 1 }), false)
  assert.equal(startAfresh({ ...now, awayMs: AWAY_MS }), true)
  assert.equal(startAfresh({ ...now, awayMs: AWAY_MS - 1 }), false)
  // Something typed on the page stays, kept or not.
  assert.equal(startAfresh({ ...now, typed: true, idleMs: IDLE_MS * 9 }), false)
  assert.equal(startAfresh({ ...now, typed: true, awayMs: AWAY_MS * 9 }), false)
  // Work not saved, a window open, a save on its way: never, a tapped link included.
  for (const at of [{ moved: true }, { idleMs: IDLE_MS }, { awayMs: AWAY_MS }]) {
    assert.equal(startAfresh({ ...now, ...at, busy: true }), false)
    assert.equal(startAfresh({ ...now, ...at, ready: false }), false)
  }
})

test('a part of the app that is gone is told from a page that broke', () => {
  for (const m of [
    'Failed to fetch dynamically imported module: https://x.test/assets/Help-9a.js',
    'Importing a module script failed.',
    'error loading dynamically imported module: https://x.test/assets/Help-9a.js',
    'Unable to preload CSS for /assets/Help-1.css',
  ]) assert.equal(isMissingPart(m), true, m)
  assert.equal(isMissingPart("Cannot read properties of undefined (reading 'map')"), false)
  assert.equal(isMissingPart(null), false)
})
