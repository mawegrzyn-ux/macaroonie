// The Side menu (api/src/routes/nav.js): a section moved inside one of its own
// used to be taken, and the whole branch left the menu.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'

let owner
before(async () => { const ids = await resetAndSeed(); owner = as(A.owner, ids.a) })
after(closeApp)

test('a section can\'t go inside itself, or inside one of its own', async () => {
  const make = body => ok(owner.post('/api/nav/items', { kind: 'section', ...body }), body.label)
  const top = await make({ label: 'Zqx top', parent_id: null })
  const mid = await make({ label: 'Zqx middle', parent_id: top.id })
  const low = await make({ label: 'Zqx lower', parent_id: mid.id })
  const move = (item, parent_id) => owner.patch('/api/nav/items/' + item.id + '/reparent', { parent_id, index: 0 })
  for (const to of [top, mid, low]) assert.equal((await move(top, to.id)).status, 400, to.label)
  // Anywhere else is fine, out of the branch too.
  await ok(move(low, top.id))
  await ok(move(mid, low.id))
  await ok(move(low, null))
})
