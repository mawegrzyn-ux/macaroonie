// A role's description on Access roles (migration 349): rich text kept as
// TipTap's JSON, rebuilt by cleanRichText() on save, owner only; and
// GET /api/access/roles/:roleId/pages, the pages a member of the role can
// open (navTreeForRole(), the menu pruned as they see it).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { ROLE_DESCRIPTION_CHARS } from '../src/routes/access.js'

let ids, owner, cook

const doc = (...content) => ({ type: 'doc', content })
const para = (...content) => ({ type: 'paragraph', content })
const text = (t, marks) => (marks ? { type: 'text', text: t, marks } : { type: 'text', text: t })

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  // A Cook: bookings to look at, nothing else.
  cook = await ok(owner.post('/api/access/roles', {
    key: 'cook', label: 'Cook', permissions: { bookings: 'view' },
  }), 'cook role')
})
after(closeApp)

const roleById = async id => (await ok(owner.get('/api/access/roles'))).find(r => r.id === id)

test('the owner saves a role description and reads it back from GET /roles', async () => {
  const description = doc(
    { type: 'heading', attrs: { level: 2 }, content: [text('Day to day')] },
    para(text('Runs the '), text('pass', [{ type: 'bold' }]), text(' at lunch.')),
    { type: 'bulletList', content: [{ type: 'listItem', content: [para(text('Checks the fridges'))] }] },
  )
  const saved = await ok(owner.patch('/api/access/roles/' + cook.id, { role_description: description }), 'save')
  assert.deepEqual(saved.role_description, description)
  const read = await roleById(cook.id)
  assert.deepEqual(read.role_description, description)
  // Built-in roles take one too: it is not a permission.
  const opRole = (await ok(owner.get('/api/access/roles'))).find(r => r.key === 'operator')
  const op = await ok(owner.patch('/api/access/roles/' + opRole.id, { role_description: doc(para(text('Front of house'))) }))
  assert.equal(op.role_description.content[0].content[0].text, 'Front of house')
  // And a new role is made with one.
  const made = await ok(owner.post('/api/access/roles', {
    key: 'host', label: 'Host', permissions: {}, role_description: doc(para(text('Greets the guests'))),
  }))
  assert.equal(made.role_description.content[0].content[0].text, 'Greets the guests')
})

test('a script node, an onclick and a javascript: link are stripped; HTML as a string is refused', async () => {
  const sent = doc(
    { type: 'paragraph', attrs: { onclick: 'alert(1)', style: 'color:red' }, content: [
      text('Opens up', [{ type: 'bold', attrs: { onclick: 'alert(2)' } }]),
      text(' and links', [{ type: 'link', attrs: { href: 'javascript:alert(3)', onclick: 'x' } }]),
    ] },
    { type: 'script', content: [text('alert(4)')] },
    { type: 'image', attrs: { src: 'x', onerror: 'alert(5)' } },
  )
  const saved = await ok(owner.patch('/api/access/roles/' + cook.id, { role_description: sent }))
  assert.deepEqual(saved.role_description, doc(para(text('Opens up', [{ type: 'bold' }]), text(' and links'))))
  const stored = JSON.stringify((await roleById(cook.id)).role_description)
  for (const bad of ['script', 'onclick', 'onerror', 'javascript', 'alert', 'style', 'image']) assert.ok(!stored.includes(bad), bad + ' was kept')
  const html = await owner.patch('/api/access/roles/' + cook.id, { role_description: '<p onclick="x">Hi</p><script>alert(1)</script>' })
  assert.equal(html.status, 400)
})

test('over the length cap is refused; empty after cleaning is null', async () => {
  const long = await owner.patch('/api/access/roles/' + cook.id, { role_description: doc(para(text('x'.repeat(ROLE_DESCRIPTION_CHARS + 1)))) })
  assert.equal(long.status, 422)
  assert.match(long.json.error, /characters at most/)
  // Within the words but over the stored size: a word per node, each in every mark.
  const marks = [{ type: 'bold' }, { type: 'italic' }, { type: 'underline' }]
  const heavy = await owner.patch('/api/access/roles/' + cook.id, {
    role_description: doc(...Array.from({ length: 600 }, (_, i) => para(text('w' + i, marks)))),
  })
  assert.equal(heavy.status, 422)
  // Right at the cap saves.
  await ok(owner.patch('/api/access/roles/' + cook.id, { role_description: doc(para(text('y'.repeat(ROLE_DESCRIPTION_CHARS)))) }))

  for (const empty of [doc(), doc(para()), doc(para(text('   '))), doc({ type: 'script', content: [text('alert(1)')] }), null]) {
    const saved = await ok(owner.patch('/api/access/roles/' + cook.id, { role_description: empty }))
    assert.equal(saved.role_description, null, JSON.stringify(empty))
  }
  const [row] = await sql`SELECT role_description FROM tenant_roles WHERE id = ${cook.id}`
  assert.equal(row.role_description, null)
})

test('a PATCH with only the role description leaves label, permissions and active as they were', async () => {
  await ok(owner.patch('/api/access/roles/' + cook.id, { label: 'Line cook', description: 'Short line', is_active: false, permissions: { bookings: 'view', menus: 'view' } }))
  const before = await roleById(cook.id)
  await ok(owner.patch('/api/access/roles/' + cook.id, { role_description: doc(para(text('Cooks the mains'))) }))
  const after = await roleById(cook.id)
  assert.equal(after.label, 'Line cook')
  assert.equal(after.description, 'Short line')
  assert.equal(after.is_active, false)
  assert.deepEqual(after.permissions, before.permissions)
  assert.equal(after.role_description.content[0].content[0].text, 'Cooks the mains')
  // The page's full save (no role_description) leaves the description alone.
  await ok(owner.patch('/api/access/roles/' + cook.id, { label: 'Cook', description: null, is_active: true, permissions: before.permissions }))
  assert.equal((await roleById(cook.id)).role_description.content[0].content[0].text, 'Cooks the mains')
})

test('only the owner changes it: an admin or operator gets 403; another group\'s role is 404', async () => {
  const body = { role_description: doc(para(text('Not mine to write'))) }
  for (const who of [A.admin, A.operator]) {
    const r = await as(who, ids.a).patch('/api/access/roles/' + cook.id, body)
    assert.equal(r.status, 403, who)
    const c = await as(who, ids.a).post('/api/access/roles', { key: 'x-' + who, label: 'X', ...body })
    assert.equal(c.status, 403, who)
  }
  const other = await as(B.owner, ids.b).patch('/api/access/roles/' + cook.id, body)
  assert.equal(other.status, 404)
  assert.equal((await roleById(cook.id)).role_description.content[0].content[0].text, 'Cooks the mains')
})

test('GET /roles/:roleId/pages: the pages the role can open, as its members see the menu', async () => {
  const pages = await ok(owner.get('/api/access/roles/' + cook.id + '/pages'), 'cook pages')
  assert.deepEqual(pages.role, { id: cook.id, label: 'Cook' })
  const routes = pages.pages.map(p => p.route)
  assert.ok(routes.length > 0)
  assert.equal(new Set(routes).size, routes.length, 'each page once')
  for (const p of pages.pages) {
    assert.deepEqual(Object.keys(p).sort(), ['description', 'label', 'route'])
    assert.equal(typeof p.label, 'string')
  }
  assert.ok(routes.includes('/timeline'), 'bookings View opens the timeline')
  for (const r of ['/access', '/team', '/cash', '/navigation']) assert.ok(!routes.includes(r), r + ' is not the cook\'s')
  assert.ok(pages.pages.some(p => p.description), 'pages carry what they are for')

  const roles = await ok(owner.get('/api/access/roles'))
  const ownerRole = roles.find(r => r.key === 'owner')
  const ownerPages = await ok(owner.get('/api/access/roles/' + ownerRole.id + '/pages'))
  const ownerRoutes = new Set(ownerPages.pages.map(p => p.route))
  assert.ok(ownerRoutes.size > routes.length, 'the owner role opens more')
  for (const r of routes) assert.ok(ownerRoutes.has(r), r)
  assert.ok(ownerRoutes.has('/access'))

  // A link hidden from the role (the Navigation designer's per-role hiding) is left out.
  const [link] = await sql`SELECT id FROM nav_items WHERE tenant_id = ${ids.a} AND route = '/timeline'`
  await sql`UPDATE nav_items SET hidden_role_ids = ARRAY[${cook.id}]::uuid[] WHERE id = ${link.id}`
  try {
    const hidden = await ok(owner.get('/api/access/roles/' + cook.id + '/pages'))
    assert.ok(!hidden.pages.some(p => p.route === '/timeline'))
  } finally {
    await sql`UPDATE nav_items SET hidden_role_ids = '{}'::uuid[] WHERE id = ${link.id}`
  }
})

test('GET /roles/:roleId/pages: Navigation View to read it; another group\'s role or no role is 404', async () => {
  for (const who of [A.admin, A.operator, A.viewer]) {
    const r = await as(who, ids.a).get('/api/access/roles/' + cook.id + '/pages')
    assert.equal(r.status, 403, who)
  }
  const other = await as(B.owner, ids.b).get('/api/access/roles/' + cook.id + '/pages')
  assert.equal(other.status, 404)
  assert.ok(!JSON.stringify(other.json).includes('Cook'))
  assert.equal((await owner.get('/api/access/roles/not-a-role/pages')).status, 404)
  assert.equal((await owner.get('/api/access/roles/00000000-0000-0000-0000-000000000000/pages')).status, 404)
})
