// The website's block anchors (shared/blockAnchors.js), used by the site's
// renderer.eta and tabs.eta and by the page builder.
// Run: node --test shared/test/blockAnchors.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeAnchorId, resolveBlockAnchor, claimAnchor, ANCHOR_FALLBACK } from '../blockAnchors.js'

test('a typed anchor is made a safe id', () => {
  assert.equal(sanitizeAnchorId('#Our menu!'), 'Our-menu')
  assert.equal(sanitizeAnchorId('  --a  b-- '), 'a-b')
  assert.equal(sanitizeAnchorId(null), '')
  assert.equal(sanitizeAnchorId('x'.repeat(80)).length, 60)
})

test('a block has its own anchor, else its type\'s fallback, else none', () => {
  assert.equal(resolveBlockAnchor('text', { anchor_id: 'story' }), 'story')
  assert.equal(resolveBlockAnchor('contact', {}), 'contact')
  assert.equal(resolveBlockAnchor('contact', { anchor_id: 'reach-us' }), 'reach-us')
  assert.equal(resolveBlockAnchor('text', null), '')
  assert.deepEqual(Object.keys(ANCHOR_FALLBACK).sort(), ['contact', 'find_us', 'opening_hours', 'reservations_widget'])
})

test('the first to claim an anchor keeps it', () => {
  const used = new Set()
  assert.equal(claimAnchor(used, 'contact'), 'contact')
  assert.equal(claimAnchor(used, 'contact'), '')
  assert.equal(claimAnchor(used, ''), '')
  assert.equal(claimAnchor(null, 'menu'), 'menu', 'no set: given as it is')
})
