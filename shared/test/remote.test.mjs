import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanInput, cleanInfo, isOnline, createGestureRecorder, sessionState, endReasonText, ONLINE_SECS, TAP_SLOP, LONG_PRESS_MS,
} from '../remote.js'

test('input from the viewer is checked and tidied', () => {
  assert.deepEqual(cleanInput({ kind: 'pointer', action: 'down', x: 0.5, y: 0.25, button: 2, extra: 1 }),
    { kind: 'pointer', action: 'down', x: 0.5, y: 0.25, button: 2 })
  assert.equal(cleanInput({ kind: 'pointer', action: 'down', x: 1.01, y: 0 }), null, 'off the screen')
  assert.equal(cleanInput({ kind: 'pointer', action: 'down', x: '0.5', y: 0 }), null)
  assert.equal(cleanInput({ kind: 'pointer', action: 'hover', x: 0, y: 0 }), null)
  assert.equal(cleanInput({ kind: 'pointer', action: 'up', x: 0, y: 1, button: 7 }).button, 0, 'unknown button = left')
  assert.deepEqual(cleanInput({ kind: 'wheel', x: 0.1, y: 0.1, dy: 50 }), { kind: 'wheel', x: 0.1, y: 0.1, dy: 10, dx: 0 })
  assert.equal(cleanInput({ kind: 'wheel', x: 0.1, y: 0.1, dy: 0 }), null, 'a wheel that doesn\'t move')
  assert.deepEqual(cleanInput({ kind: 'key', action: 'down', key: 'a', code: 'KeyA', ctrl: 1 }),
    { kind: 'key', action: 'down', key: 'a', code: 'KeyA', ctrl: true, alt: false, shift: false, meta: false })
  assert.equal(cleanInput({ kind: 'key', action: 'down' }), null)
  assert.equal(cleanInput({ kind: 'key', action: 'down', key: 'x'.repeat(30) }), null)
  assert.equal(cleanInput({ kind: 'text', text: 'x'.repeat(501) }), null)
  assert.deepEqual(cleanInput({ kind: 'text', text: 'Hi' }), { kind: 'text', text: 'Hi' })
  assert.deepEqual(cleanInput({ kind: 'nav', action: 'back' }), { kind: 'nav', action: 'back' })
  assert.equal(cleanInput({ kind: 'nav', action: 'reboot' }), null)
  assert.deepEqual(cleanInput({ kind: 'screen', index: 1 }), { kind: 'screen', index: 1 })
  assert.equal(cleanInput({ kind: 'screen', index: -1 }), null)
  assert.deepEqual(cleanInput({ kind: 'sas' }), { kind: 'sas' })
  assert.equal(cleanInput({ kind: 'run', cmd: 'calc' }), null, 'nothing else')
  assert.equal(cleanInput(null), null)
})

test('what a device says about itself is kept short', () => {
  const info = cleanInfo({ os: '  Android 14 ', model: 'x'.repeat(200), control: true, secret: 'no', screens: [{ w: 1920.4, h: 99999, primary: 1 }] })
  assert.equal(info.os, 'Android 14')
  assert.equal(info.model.length, 80)
  assert.equal(info.secret, undefined)
  assert.equal(info.control, true)
  assert.deepEqual(info.screens, [{ w: 1920, h: 20000, primary: true }])
  assert.deepEqual(cleanInfo('nope'), {})
})

test('online while its link is open and heard from lately', () => {
  const now = Date.parse('2026-12-03T10:00:00Z')
  const at = s => new Date(now - s * 1000).toISOString()
  assert.equal(isOnline({ connected: true, last_seen_at: at(10) }, now), true)
  assert.equal(isOnline({ connected: true, last_seen_at: at(ONLINE_SECS + 1) }, now), false, 'not heard from')
  assert.equal(isOnline({ connected: false, last_seen_at: at(1) }, now), false, 'link closed')
  assert.equal(isOnline(null, now), false)
})

test('touches become gestures for Android', () => {
  let t = 0
  const g = createGestureRecorder({ now: () => t })
  const p = (action, x, y) => g.push({ kind: 'pointer', action, x, y, button: 0 })
  assert.equal(p('down', 0.5, 0.5), null)
  t = 80
  assert.deepEqual(p('up', 0.5 + TAP_SLOP / 2, 0.5), { type: 'tap', x: 0.5, y: 0.5 }, 'a short touch that barely moved')
  t = 1000
  p('down', 0.2, 0.2)
  t = 1000 + LONG_PRESS_MS + 100
  assert.deepEqual(p('up', 0.2, 0.2), { type: 'press', x: 0.2, y: 0.2, duration: LONG_PRESS_MS + 100 }, 'held')
  t = 5000
  p('down', 0.5, 0.8)
  for (let i = 1; i <= 100; i++) { t += 3; p('move', 0.5, 0.8 - i * 0.006) }
  t += 3
  const swipe = p('up', 0.5, 0.2)
  assert.equal(swipe.type, 'swipe')
  assert.ok(swipe.points.length <= 40, 'at most 40 points')
  assert.deepEqual(swipe.points[0], { x: 0.5, y: 0.8 })
  assert.deepEqual(swipe.points.at(-1), { x: 0.5, y: 0.2 })
  assert.equal(swipe.duration, 303)
  // A cancel drops the stroke; an up without a down does nothing.
  p('down', 0.1, 0.1)
  assert.equal(p('cancel', 0.1, 0.1), null)
  assert.equal(p('up', 0.1, 0.1), null)
  // The wheel scrolls: the finger moves the other way.
  const w = g.push({ kind: 'wheel', x: 0.5, y: 0.5, dy: 1, dx: 0 })
  assert.deepEqual(w, { type: 'swipe', points: [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.25 }], duration: 250 })
  const far = g.push({ kind: 'wheel', x: 0.5, y: 0.1, dy: -10, dx: 0 })
  assert.equal(far.points[1].y, 0.98, 'kept on the screen')
  // A very short swipe still lasts long enough for Android to see it.
  t = 9000; p('down', 0.1, 0.1); t = 9001
  assert.equal(p('up', 0.4, 0.1).duration, 60)
})

test('a session\'s state and why it ended', () => {
  assert.equal(sessionState({}), 'asking')
  assert.equal(sessionState({ accepted_at: 'x' }), 'connected')
  assert.equal(sessionState({ accepted_at: 'x', ended_at: 'y' }), 'ended')
  assert.equal(endReasonText('declined'), 'Not allowed at the device')
  assert.equal(endReasonText('nonsense'), 'Ended')
})
