// The office's look for the group (migration 401): PUT /api/office-look, read
// with GET /api/me by everyone in the group.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'

let ids, owner, operator, viewer, other
before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
})
after(closeApp)

test('a group starts with the standard colour on its menu', async () => {
  assert.deepEqual((await ok(viewer.get('/api/me'))).office_look, { colour: null, rail: 'colour' })
})

test('what an owner saves is everyone\'s in the group, and nobody else\'s', async () => {
  assert.deepEqual(await ok(owner.put('/api/office-look', { colour: '#0B5D4B', rail: 'dark' })), { colour: '#0b5d4b', rail: 'dark' })
  for (const who of [owner, operator, viewer]) assert.deepEqual((await ok(who.get('/api/me'))).office_look, { colour: '#0b5d4b', rail: 'dark' })
  assert.deepEqual((await ok(other.get('/api/me'))).office_look, { colour: null, rail: 'colour' })
  // Back to the standard one.
  assert.deepEqual(await ok(owner.put('/api/office-look', { colour: null, rail: 'colour' })), { colour: null, rail: 'colour' })
})

test('only Settings Manage may change it, and only to a colour', async () => {
  for (const who of [operator, viewer]) assert.equal((await who.put('/api/office-look', { colour: '#0b5d4b', rail: 'dark' })).status, 403)
  for (const body of [{ colour: 'red', rail: 'dark' }, { colour: '#0b5d4', rail: 'dark' }, { colour: null, rail: 'pink' }, { colour: null }]) {
    assert.equal((await owner.put('/api/office-look', body)).status, 400, JSON.stringify(body))
  }
  assert.deepEqual((await ok(owner.get('/api/me'))).office_look, { colour: null, rail: 'colour' })
})
