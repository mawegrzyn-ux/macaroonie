// The guests' find_dishes (the website chat and the guest connector,
// ai/tools/guest.js) on the one dish search (ai/tools/dishSearch.js), and the
// guest tools' links on a one-location site. Guests read only what guests are
// served: the live release of the menus shown to guests at the venue, the
// sections shown everywhere, the tags shown on menus.
//   - vegan, mild and tofu find the dish with a tofu choice (named in
//     matching_option) and leave out one marked spicy (listed: it has a spice
//     choice)
//   - avoiding peanuts leaves out "contains" and "may contain", keeps a dish
//     that can be made without them (ask for it without), and never counts a
//     dish with no allergen tags as free from them
//   - a section hidden on the website and a menu not shown to guests are never
//     read; a draft change is not seen until the menu is published
//   - words that name no tag are said, and nothing is searched
//   - a venue whose menus carry no allergen tags at all says so
//   - another group's venue is refused on the website chat
//   - a one-location site's link is its home page, else /locations/{slug}
//   - the staff find_dishes finds a dish by its choice too
//   - review fixes: an allergen-free wish with a tag of its own ("gluten
//     free", "coeliac", "gf") also avoids the allergen; a tag that only starts
//     with the guest's word ("Vegan on request") is not the wish; answers that
//     understood nothing still carry the allergy line
//   - the booking code email (request_booking_code, ai/codes.js; the email
//     designer's PR 6): the kind pepper.booking_code through buildGuestEmail(),
//     the subject without the code, the plain-text part first, the guest's
//     typed name escaped, the code that verifies, the ai_access_code row in
//     email_log; a location's own design from the guest connector, then Reset;
//     another group's website chat sends nothing
// The tools are run without a model: the website chat's context
// (makeContext(), channel guest_chat, as routes/aiApi.js builds it) and the
// guest connector over POST /mcp.
import test from 'node:test'
import assert from 'node:assert/strict'

const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { menuSaveBody } = await import('../src/routes/menus.js')
const { makeContext } = await import('../src/ai/context.js')
const { audienceTools, parseInput } = await import('../src/ai/tools/index.js')
const { ALLERGY_NOTE } = await import('../src/ai/tools/guest.js')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
const RULES = {
  slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 60,
  cutoff_before_mins: 0, hold_ttl_secs: 300, allow_cross_section_combo: false, allow_non_adjacent_combo: false,
  allow_widget_bookings_after_doors_close: false, enable_unconfirmed_flow: false, enable_reconfirmed_status: false,
  enable_arrived_status: false,
}
const NO_INFO = 'no allergen information online: ask the restaurant'

let ids, owner, bOwner, soho, bVenue, dinner

/** A guest tool run as the website chat of a group (its own venues only). */
async function chat(tenantId, name, input) {
  const app = await getApp()
  const ctx = makeContext({ app, channel: 'guest_chat', tenantId, log: quiet })
  const tool = audienceTools('guest').find(t => t.name === name)
  assert.ok(tool, name)
  return tool.run(ctx, parseInput(tool, input))
}
const dishes = (tenantId, input) => chat(tenantId, 'find_dishes', input)

/** A guest connector tool's answer (any AI app, POST /mcp). */
async function mcp(name, args) {
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/mcp',
    payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  assert.equal(res.statusCode, 200, res.body.slice(0, 300))
  const out = res.json()
  assert.ok(!out.result.isError, out.result.content?.[0]?.text)
  return out.result.structuredContent
}

/** A staff tool run as the owner (Pepper's chat). */
async function staff(name, input) {
  const app = await getApp()
  const ctx = makeContext({
    app, channel: 'staff_chat', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + A.owner }, principal: { sub: A.owner, email: A.owner + '@test.local' }, actor: A.owner + '@test.local',
  })
  const tool = audienceTools('staff').find(t => t.name === name)
  return tool.run(ctx, parseInput(tool, input))
}

async function tag(who, code, label, glyph = code.slice(0, 2).toUpperCase()) {
  return ok(who.post('/api/menus/dietary', { code, label, glyph }), 'tag ' + label)
}

/** A menu with these sections, its allergen levels set through the matrix, published. */
async function makeMenu(who, { name, slug, shown = true, sections, levels = {} }) {
  const m = await ok(who.post('/api/menus', { name, slug, is_published: shown }), 'menu ' + name)
  const full = await ok(who.get(`/api/menus/${m.id}`))
  await ok(who.patch(`/api/menus/${m.id}`, { ...menuSaveBody(full), sections }), 'menu ' + name + ' sections')
  const saved = await ok(who.get(`/api/menus/${m.id}`))
  const matrix = await ok(who.get(`/api/menus/${m.id}/allergens`))
  const byKey = k => matrix.tags.find(t => t.standard_key === k).id
  // The matrix saves a dish's every tag: its dietary tags go with its allergens.
  const items = Object.entries(levels).map(([dish, lv]) => {
    const it = saved.sections.flatMap(s => s.items).find(i => i.name === dish)
    const diet = (it.dietary || []).map(code => [matrix.tags.find(t => t.code === code).id, 'contains'])
    return { item_id: it.id, levels: Object.fromEntries([...diet, ...Object.entries(lv).map(([k, level]) => [byKey(k), level])]) }
  })
  if (items.length) await ok(who.put(`/api/menus/${m.id}/allergens`, { items }), 'allergens ' + name)
  await ok(who.post(`/api/menus/${m.id}/publish`, {}), 'publish ' + name)
  return ok(who.get(`/api/menus/${m.id}`))
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho', timezone: 'Europe/London' }))).id
  await ok(owner.post(`/api/venues/${soho}/rules`, RULES))
  await ok(owner.post('/api/menus/dietary/standard-allergens', {}))
  await tag(owner, 'vg', 'Vegan')
  await tag(owner, 'veg', 'Vegetarian')
  await tag(owner, 'hot', 'Spicy')
  const protein = await ok(owner.post('/api/menus/variant-groups', {
    name: 'Protein', options: [{ label: 'Chicken', price_pence: 1250 }, { label: 'Tofu', price_pence: 1150 }],
  }))
  const spice = await ok(owner.post('/api/menus/variant-groups', {
    name: 'Spice level', options: [{ label: 'Mild', price_pence: 0 }, { label: 'Medium', price_pence: 0 }, { label: 'Hot', price_pence: 0 }],
  }))
  const attach = g => ({ group_id: g.id, overrides: [] })
  dinner = await makeMenu(owner, {
    name: 'Dinner', slug: 'dinner-gm',
    sections: [
      { title: 'Mains', items: [
        { name: 'Green Curry', description: 'Coconut milk, bamboo, Thai basil.', dietary: ['vg', 'hot'], variant_groups: [attach(protein), attach(spice)] },
        { name: 'Jungle Stir Fry', description: 'Mixed vegetables, light soy.', dietary: ['vg'], variant_groups: [attach(protein)] },
        { name: 'Satay Tofu', price_pence: 900, dietary: ['vg'] },
        { name: 'Pad Thai', price_pence: 1200, description: 'Rice noodles, tamarind, crushed peanuts.' },
        { name: 'Prawn Crackers', price_pence: 400 },
      ] },
      { title: 'Staff only', visibility: 'website_hidden', items: [
        { name: 'Staff Tofu Curry', price_pence: 500, dietary: ['vg'] },
      ] },
    ],
    levels: {
      'Green Curry': { peanuts: 'contains' },
      'Jungle Stir Fry': { soya: 'contains' },
      'Satay Tofu': { peanuts: 'may_contain', soya: 'contains' },
      'Pad Thai': { peanuts: 'removable', eggs: 'contains' },
      'Staff Tofu Curry': { soya: 'contains' },
    },
  })
  await makeMenu(owner, {
    name: 'Tasting', slug: 'tasting-gm', shown: false,
    sections: [{ title: 'Courses', items: [{ name: 'Hidden Tofu Bowl', price_pence: 3000, dietary: ['vg'] }] }],
    levels: { 'Hidden Tofu Bowl': { soya: 'contains' } },
  })

  // The other group: a venue whose menu has no allergen tags at all.
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Elsewhere', slug: 'elsewhere', timezone: 'Europe/London' }))).id
  await makeMenu(bOwner, { name: 'Bistro', slug: 'bistro-gm', sections: [{ title: 'Plates', items: [{ name: 'Steak Frites', price_pence: 2200 }] }] })
})
test.after(closeApp)

test('vegan, mild and tofu: the dish with a tofu choice, not the one marked spicy', async () => {
  const out = await dishes(ids.a, { venue_id: soho, search: 'tofu', dietary: ['vegan'], mild: true })
  const names = out.dishes.map(d => d.name)
  assert.ok(names.includes('Jungle Stir Fry'), names.join(', '))
  assert.ok(!names.includes('Green Curry'), 'marked spicy: left out')
  const jungle = out.dishes.find(d => d.name === 'Jungle Stir Fry')
  assert.deepEqual(jungle.matching_option, ['Protein: Tofu'])
  assert.deepEqual(jungle.dietary, ['Vegan'])
  assert.deepEqual(jungle.allergens, { contains: ['Soya'] })
  assert.equal(jungle.price, 'from £11.50', 'as the menu shows it: its cheapest choice')
  assert.ok(jungle.choices.some(c => /Tofu £11\.50/.test(c)), jungle.choices.join('; '))
  assert.equal(jungle.menu, 'Dinner')
  assert.equal(jungle.section, 'Mains')
  // The curry is spicy-tagged but offers a spice choice: said, apart.
  assert.ok(out.marked_spicy_with_a_spice_choice.some(n => n.startsWith('Green Curry (Spice level: Mild')), JSON.stringify(out))
  assert.match(out.read_as, /dietary: Vegan/)
  assert.match(out.read_as, /not marked Spicy/)
  assert.equal(out.note_on_allergens, ALLERGY_NOTE)
  assert.match(ALLERGY_NOTE, /tell the staff about it when they book and again when they order/)
  // Without mild the curry is back, with its spice choice named.
  const all = await dishes(ids.a, { venue_id: soho, search: 'tofu', dietary: ['vegan'] })
  const curry = all.dishes.find(d => d.name === 'Green Curry')
  assert.ok(curry, 'without mild')
  assert.equal(curry.spice_choice, 'Spice level: Mild, Medium, Hot')
  // The guest connector answers the same.
  const viaMcp = await mcp('find_dishes', { venue_id: soho, search: 'tofu', dietary: ['vegan'], mild: true })
  assert.deepEqual(viaMcp.dishes.map(d => d.name), names)
})

test('avoiding peanuts: contains and may contain are out, can be made without stays, no tags is never free from', async () => {
  const out = await dishes(ids.a, { venue_id: soho, avoid: ['peanuts'] })
  const names = out.dishes.map(d => d.name)
  assert.ok(!names.includes('Green Curry'), 'contains')
  assert.ok(!names.includes('Satay Tofu'), 'may contain counts as having it')
  assert.ok(names.includes('Jungle Stir Fry'))
  const pad = out.dishes.find(d => d.name === 'Pad Thai')
  assert.ok(pad, 'can be made without: stays in')
  assert.deepEqual(pad.ask_for_it_without, ['Peanuts'])
  assert.deepEqual(pad.allergens, { can_be_made_without: ['Peanuts'], contains: ['Eggs'] })
  assert.equal(pad.price, '£12.00')
  assert.ok(!names.includes('Prawn Crackers'), 'no allergen tags: not free from anything')
  assert.deepEqual(out.no_allergen_information, ['Prawn Crackers'])
  assert.match(out.no_allergen_information_note, /not counted as free from anything/)
  assert.equal(out.note_on_allergens, ALLERGY_NOTE)
  assert.doesNotMatch(JSON.stringify(out.dishes), /safe for|allergy friendly/i)
  // A guest's words for it: "dairy free", "peanut allergy" and "no nuts" are read as the allergens they name.
  const words = await dishes(ids.a, { venue_id: soho, dietary: ['dairy free'], avoid: ['peanut allergy', 'no nuts'] })
  assert.match(words.read_as, /avoiding: Milk, Peanuts, Nuts/)
  // A bare "nut" is read as peanuts too, so a peanut dish is never offered for "nut allergy";
  // "tree nuts" stays tree nuts only.
  const nut = await dishes(ids.a, { venue_id: soho, avoid: ['nut allergy'] })
  assert.match(nut.read_as, /avoiding: Nuts, Peanuts/)
  assert.ok(!nut.dishes.some(d => d.name === 'Green Curry' || d.name === 'Satay Tofu'), 'peanut dishes left out')
  const tree = await dishes(ids.a, { venue_id: soho, avoid: ['tree nuts'] })
  assert.match(tree.read_as, /avoiding: Nuts$|avoiding: Nuts;/)
  assert.ok(tree.dishes.some(d => d.name === 'Green Curry'), 'tree nuts alone keeps a peanut dish')
  // A dish with no allergen tags says so when it is found.
  const crackers = await dishes(ids.a, { venue_id: soho, search: 'crackers' })
  assert.deepEqual(crackers.dishes.map(d => [d.name, d.allergens]), [['Prawn Crackers', NO_INFO]])
})

test('a section hidden on the website and a menu not shown to guests are never read', async () => {
  const out = await dishes(ids.a, { venue_id: soho, search: 'tofu' })
  const names = out.dishes.map(d => d.name)
  assert.ok(!names.includes('Staff Tofu Curry'), 'hidden on the website')
  assert.ok(!names.includes('Hidden Tofu Bowl'), 'not shown to guests')
  const listing = await dishes(ids.a, { venue_id: soho })
  assert.deepEqual(listing.menus.map(m => m.menu), ['Dinner'])
  assert.deepEqual(listing.menus[0].sections.map(s => s.section), ['Mains'])
  assert.deepEqual(listing.menus[0].sections[0].dishes, ['Green Curry', 'Jungle Stir Fry', 'Satay Tofu', 'Pad Thai', 'Prawn Crackers'])
  assert.ok(listing.tags_on_this_menu.dietary.includes('Vegan'))
  // Only that menu by name; a menu not served is "no menu called".
  await assert.rejects(dishes(ids.a, { venue_id: soho, menu: 'Tasting', search: 'tofu' }), /No menu called "Tasting" here\. The menus: Dinner/)
})

test('a draft change is not seen until the menu is published', async () => {
  const full = await ok(owner.get(`/api/menus/${dinner.id}`))
  const body = menuSaveBody(full)
  body.sections[0].items.find(i => i.name === 'Satay Tofu').description = 'Now with zqx sauce.'
  await ok(owner.patch(`/api/menus/${dinner.id}`, body))
  assert.equal((await dishes(ids.a, { venue_id: soho, search: 'zqx' })).dishes.length, 0, 'the draft is not served')
  await ok(owner.post(`/api/menus/${dinner.id}/publish`, {}))
  assert.deepEqual((await dishes(ids.a, { venue_id: soho, search: 'zqx' })).dishes.map(d => d.name), ['Satay Tofu'], 'published: served')
})

test('words that name no tag are said, and nothing is searched; veggie and vegetarian read the tags', async () => {
  const out = await dishes(ids.a, { venue_id: soho, dietary: ['halal'], avoid: ['peanuts'] })
  assert.deepEqual(out.not_understood, ['halal'])
  assert.deepEqual(out.dishes, [])
  assert.match(out.message, /Nothing was searched/)
  assert.ok(out.tags_on_this_menu.allergens.includes('Peanuts'))
  assert.equal(out.note_on_allergens, ALLERGY_NOTE, 'not understood: the allergy line still goes with it')
  // Vegetarian is met by a vegan dish too.
  const veggie = await dishes(ids.a, { venue_id: soho, dietary: ['veggie'] })
  assert.match(veggie.read_as, /dietary: Vegetarian or Vegan/)
  assert.ok(veggie.dishes.some(d => d.name === 'Jungle Stir Fry'))
})

test('sold out at the venue now is said', async () => {
  const jungle = dinner.sections[0].items.find(i => i.name === 'Jungle Stir Fry')
  await ok(owner.put(`/api/orders/availability/${soho}/${jungle.id}`, { sold_out: 'today' }))
  const out = await dishes(ids.a, { venue_id: soho, search: 'jungle' })
  assert.equal(out.dishes[0].sold_out, 'sold out at the moment')
  await ok(owner.put(`/api/orders/availability/${soho}/${jungle.id}`, { sold_out: false }))
  assert.equal((await dishes(ids.a, { venue_id: soho, search: 'jungle' })).dishes[0].sold_out, undefined)
})

test('a venue whose menus carry no allergen tags at all says so; another group\'s venue is refused on the website chat', async () => {
  const out = await dishes(ids.b, { venue_id: bVenue, avoid: ['peanuts'] })
  assert.equal(out.allergen_information, NO_INFO)
  assert.deepEqual(out.dishes, [])
  assert.match(out.message, /no dish can be said to be free from Peanuts/)
  // No spicy tag on that menu: mild can't be told, and nothing is searched.
  const mild = await dishes(ids.b, { venue_id: bVenue, mild: true })
  assert.deepEqual([mild.not_understood, mild.dishes], [['mild'], []])
  const mildAvoid = await dishes(ids.b, { venue_id: bVenue, mild: true, avoid: ['peanuts'] })
  assert.equal(mildAvoid.note_on_allergens, ALLERGY_NOTE, 'no spicy tag: the allergy line still goes with it')
  const plain = await dishes(ids.b, { venue_id: bVenue, search: 'steak' })
  assert.equal(plain.dishes[0].allergens, NO_INFO)
  // Group B's website chat can't read group A's menu, nor A's chat B's.
  await assert.rejects(dishes(ids.b, { venue_id: soho, search: 'tofu' }), /Restaurant not found/)
  await assert.rejects(dishes(ids.a, { venue_id: bVenue, search: 'steak' }), /Restaurant not found/)
})

test('the staff find_dishes finds a dish by its choice, and says which', async () => {
  const out = await staff('find_dishes', { search: 'tofu' })
  const curry = out.dishes.find(d => d.name === 'Green Curry')
  assert.ok(curry, out.dishes.map(d => d.name).join(', '))
  assert.deepEqual(curry.matching_option, ['Protein: Tofu'])
  assert.equal(out.dishes.find(d => d.name === 'Satay Tofu').matching_option, undefined, 'in its own name: no option named')
})

test('a one-location site links to its home page; with two, to the location\'s page', async () => {
  await sql`
    INSERT INTO tenant_site (tenant_id, subdomain_slug, is_published) VALUES (${ids.a}, 'gm-thai', true)
    ON CONFLICT (tenant_id) DO UPDATE SET subdomain_slug = 'gm-thai', custom_domain = NULL, is_published = true`
  const one = await chat(ids.a, 'get_restaurant', { venue_id: soho })
  assert.match(one.website, /^https?:\/\/gm-thai\.[^/]+\/$/, one.website)
  const found = await chat(ids.a, 'find_restaurants', {})
  assert.equal(found.restaurants[0].website, one.website)
  const leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds', timezone: 'Europe/London' }))).id
  await ok(owner.post(`/api/venues/${leeds}/rules`, RULES))
  const two = await chat(ids.a, 'get_restaurant', { venue_id: soho })
  assert.match(two.website, /^https?:\/\/gm-thai\.[^/]+\/locations\/soho$/, two.website)
  const both = await chat(ids.a, 'find_restaurants', {})
  assert.deepEqual(both.restaurants.map(r => r.website.replace(/^.*\//, '')), ['leeds', 'soho'])
})

test('an allergen-free wish with a tag of its own avoids the allergen too; a tag that only starts with the word is not the wish', async () => {
  // Group A: a Gluten free tag on dishes, one of which may contain gluten, one recorded with milk.
  await tag(owner, 'gf', 'Gluten free')
  await makeMenu(owner, {
    name: 'Noodles', slug: 'noodles-gm',
    sections: [{ title: 'Bowls', items: [
      { name: 'Wheat Noodles', price_pence: 900, dietary: ['gf'] },
      { name: 'Rice Noodles', price_pence: 900, dietary: ['gf'] },
      { name: 'Creamy Noodles', price_pence: 900, dietary: ['gf'] },
      { name: 'Glass Noodles', price_pence: 900, dietary: ['gf'] },
    ] }],
    levels: {
      'Wheat Noodles': { gluten: 'may_contain' },
      'Rice Noodles': { soya: 'contains' },
      'Creamy Noodles': { milk: 'contains' },
    },
  })
  for (const word of ['gluten free', 'coeliac', 'gf']) {
    const out = await dishes(ids.a, { venue_id: soho, menu: 'Noodles', dietary: [word] })
    assert.match(out.read_as, /dietary: Gluten free; avoiding: Gluten/, word)
    assert.deepEqual(out.dishes.map(d => d.name), ['Rice Noodles', 'Creamy Noodles'], word + ': may contain gluten is out')
    assert.deepEqual(out.no_allergen_information, ['Glass Noodles'], word + ': no allergen record is listed apart')
    assert.equal(out.note_on_allergens, ALLERGY_NOTE)
  }
  // "dairy free" with no Dairy free tag: the allergen alone.
  const dairy = await dishes(ids.a, { venue_id: soho, menu: 'Noodles', dietary: ['dairy free'] })
  assert.ok(!dairy.dishes.some(d => d.name === 'Creamy Noodles'))

  // Group B: the only vegan-like tag is "Vegan on request", the only gluten one "Gluten free option".
  await tag(bOwner, 'vor', 'Vegan on request')
  await tag(bOwner, 'gfo', 'Gluten free option')
  const vegan = await dishes(ids.b, { venue_id: bVenue, dietary: ['vegan'] })
  assert.deepEqual([vegan.not_understood, vegan.dishes], [['vegan'], []], 'vegan is not read as Vegan on request')
  assert.ok(vegan.tags_on_this_menu.dietary.includes('Vegan on request'))
  assert.equal(vegan.note_on_allergens, ALLERGY_NOTE)
  // "gluten free" is not Gluten free option: it is the allergen, and that menu records none.
  const gluten = await dishes(ids.b, { venue_id: bVenue, dietary: ['gluten free'] })
  assert.deepEqual([gluten.allergen_information, gluten.dishes], [NO_INFO, []])
  assert.doesNotMatch(JSON.stringify(gluten), /Gluten free option/)
  assert.equal(gluten.note_on_allergens, ALLERGY_NOTE)
})

test('the booking code email on the guest email designer: the subject without the code, the plain text first, the name escaped, the code that verifies, the email_log row; a location\'s design, then Reset', async () => {
  const realFetch = globalThis.fetch
  const sent = []
  const table = (await ok(owner.post(`/api/venues/${soho}/tables`, { label: 'GM1', min_covers: 1, max_covers: 4 }), 'table')).id
  /** A booking at Soho, days ahead, made by a guest called <b>Bob</b>. */
  async function booking(days, email) {
    const startsAt = new Date(Date.now() + days * 86400000)
    const [row] = await sql`
      INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, guest_email, status)
      VALUES (${ids.a}, ${soho}, ${table}, ${startsAt}, ${new Date(startsAt.getTime() + 5400000)}, 2, '<b>Bob</b>', ${email}, 'confirmed')
      RETURNING id`
    return { id: row.id, reference: row.id.slice(0, 8).toUpperCase(), email }
  }
  /** The code email a tool call sends to `b`, with its email_log row, once both are there (it goes after the reply). */
  async function codeMail(b, call) {
    const from = sent.length
    const [{ n: logged }] = await sql`SELECT count(*)::int AS n FROM email_log WHERE booking_id = ${b.id}`
    const out = await call()
    const end = Date.now() + 8000
    while (Date.now() < end) {
      const m = sent.slice(from).find(x => x.personalizations[0].to[0].email === b.email)
      const rows = await sql`SELECT template_type, recipient, subject, provider, status FROM email_log WHERE booking_id = ${b.id} ORDER BY created_at`
      if (m && rows.length > logged) {
        const part = type => m.content.find(c => c.type === type)?.value || ''
        return { out, subject: m.subject, from: m.from, types: m.content.map(c => c.type), text: part('text/plain'), html: part('text/html'), log: rows.at(-1) }
      }
      await new Promise(r => setTimeout(r, 30))
    }
    assert.fail('no code email to ' + b.email)
  }

  // Soho's emails go through SendGrid, a stand-in: nothing leaves this process.
  await ok(owner.post(`/api/email-templates/settings/${soho}`, { email_provider: 'sendgrid', provider_api_key: 'SG.gm-test', from_name: 'Zqg Soho', from_email: 'hello@zqg.example' }))
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      sent.push(JSON.parse(opts.body))
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
  try {
    // The website chat: the built-in design, the old words, the code in the details only.
    const bob = await booking(5, 'bob.code@zqg.test')
    const first = await codeMail(bob, () => chat(ids.a, 'request_booking_code', { reference: bob.reference, email: bob.email }))
    assert.match(first.out.message, /a 6-digit code has been emailed/)
    assert.equal(first.subject, 'Your code to change your booking at Soho', 'today\'s subject, with no code')
    assert.deepEqual(first.types, ['text/plain', 'text/html'])
    assert.deepEqual(first.from, { email: 'hello@zqg.example', name: 'Zqg Soho' }, 'the location\'s sender')
    const code = /give it this code:\n\n(\d{6})\n/.exec(first.text)?.[1]
    assert.ok(code, first.text)
    assert.match(first.text, /^Hi <b>Bob<\/b>,$/m, 'the name as typed in the plain text')
    assert.match(first.text, /The code works for 15 minutes\. If it wasn't you, ignore this email: nothing changes without the code\./)
    assert.match(first.html, /^<!doctype html>/i, 'drawn by the designer (MJML)')
    assert.ok(first.html.includes('Hi &lt;b&gt;Bob&lt;/b&gt;,') && !first.html.includes('<b>Bob'), 'the name escaped in the HTML')
    assert.ok(first.html.includes('>' + code + '</p>'), 'the code in the details block')
    assert.ok(!first.subject.includes(code))
    assert.deepEqual(first.log, { template_type: 'ai_access_code', recipient: bob.email, subject: first.subject, provider: 'sendgrid', status: 'sent' })
    const verified = await chat(ids.a, 'verify_booking_code', { reference: bob.reference, email: bob.email, code })
    assert.match(verified.access_key, /^bk_/, 'the code in the email unlocks the booking')

    // Another group's website chat finds nothing to send.
    const before = sent.length
    const other = await chat(ids.b, 'request_booking_code', { reference: bob.reference, email: bob.email })
    assert.equal(other.message, first.out.message, 'the same reply')
    await new Promise(r => setTimeout(r, 300))
    assert.equal(sent.length, before, 'no email')

    // Soho's own design, from the guest connector; Reset goes back to the built-in.
    const design = {
      v: 1,
      blocks: [
        { id: 'pgh1', type: 'heading', data: { text: 'Your Soho code, {guest_name}', size: 26, align: 'left', colour: 'text' } },
        { id: 'pgd1', type: 'details', data: { heading: '', options: {} } },
      ],
    }
    const draft = { venue_id: soho, kind: 'pepper.booking_code', subject: 'Change your {venue_name} booking', preheader: 'Valid {minutes} minutes', design }
    assert.equal((await owner.put('/api/email-templates/designs', { ...draft, subject: 'Your code {code}' })).status, 422, 'the code is no field')
    const saved = await ok(owner.put('/api/email-templates/designs', draft))
    const ann = await booking(6, 'ann.code@zqg.test')
    const designed = await codeMail(ann, () => mcp('request_booking_code', { reference: ann.reference, email: ann.email }))
    assert.equal(designed.subject, 'Change your Soho booking')
    assert.ok(designed.html.includes('Your Soho code, &lt;b&gt;Bob&lt;/b&gt;'))
    assert.match(designed.text, /^\d{6}$/m, 'the code in the details')
    assert.ok(!designed.text.includes('Someone asked'), 'the built-in\'s words are gone')
    assert.equal(designed.log.template_type, 'ai_access_code')
    await ok(owner.delete('/api/email-templates/designs/' + saved.id))
    const reset = await codeMail(ann, () => mcp('request_booking_code', { reference: ann.reference, email: ann.email }))
    assert.equal(reset.subject, 'Your code to change your booking at Soho', 'back to the built-in')
  } finally {
    globalThis.fetch = realFetch
  }
})
