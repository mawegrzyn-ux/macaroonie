// Pepper at the loyalty counter (1 Jan 2027, no migration; docs/claude/outstanding/pepper.md
// 860): points put right and a reward given, each with Undo; one taken back; a guest who agreed
// in person added; a member's details changed; the programme's rules read. And erasing a member
// clears them from Pepper's chats and its record of what it did. No model: the tools run as a
// chat runs them.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, app, owner, V, sam, fiver, coffee
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))
const card = (name, input = {}, sub) => tool(name).describe(ctxOf(sub), parseInput(tool(name), input))
const undo = (name, out) => tool(name).inverse(ctxOf(), out._undo)
const member = id => ok(owner.get('/api/loyalty/members/' + id))

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  V = await ok(owner.post('/api/venues', { name: 'Zql First', slug: 'zql-first', timezone: 'Europe/London' }))
  const { programme } = await ok(owner.get('/api/loyalty/programme'))
  await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: { ...programme.settings, name: 'Zql Club', points: { ...programme.settings.points, per_pound: 2, expiry_months: 12 }, features: { ...programme.settings.features, stamps: true } } }))
  fiver = await ok(owner.post('/api/loyalty/rewards', { name: 'Five off', kind: 'amount_off', value: 500, points_cost: 100, valid_days: 30 }))
  coffee = await ok(owner.post('/api/loyalty/rewards', { name: 'Ten percent', kind: 'percent_off', value: 10 }))
  sam = await ok(owner.post('/api/loyalty/members', { name: 'Sam Patel', email: 'sam.patel@example.test', phone: '07700900111', agreed: true, marketing: true }))
  await ok(owner.post('/api/loyalty/members', { name: 'Sam Okafor', email: 'okafor@example.test', agreed: true }))
})
after(closeApp)

test('points added with why, and taken back by Undo; never below nothing, and never a guess at who', async () => {
  const c = await card('change_points', { member: 'sam patel', points: 50, reason: 'Missed on Friday' })
  assert.equal(c.title, 'Give Sam Patel 50 points?'); assert.ok(c.lines.includes('Why: Missed on Friday'))
  assert.deepEqual([c.before, c.after, c.pin], [['0 points'], ['50 points'], { member: sam.member_no }])
  const out = await run('change_points', { member: sam.member_no, points: 50, reason: 'Missed on Friday' })
  assert.equal(out.message, 'Sam Patel has 50 points now.')
  assert.equal((await member(sam.id)).ledger[0].note, 'Missed on Friday')
  assert.match((await undo('change_points', out)).message, /^Sam Patel has 0 points again\.$/)
  assert.equal((await member(sam.id)).member.points, 0)
  await assert.rejects(card('change_points', { member: 'sam patel', way: 'take_off', points: 5, reason: 'x' }), /has 0 points, so 5 can't be taken off/)
  // A refund can leave them below 0: adding too few says how many it takes.
  await sql`UPDATE loyalty_members SET points = -50 WHERE id = ${sam.id}`
  await assert.rejects(card('change_points', { member: 'sam patel', points: 30, reason: 'x' }), /has -50 points, so at least 50 have to be added/)
  await sql`UPDATE loyalty_members SET points = 0 WHERE id = ${sam.id}`
  await assert.rejects(card('change_points', { member: 'sam', points: 5, reason: 'x' }), /2 members match "sam".*Sam Okafor.*Ask which one/)
  await assert.rejects(card('change_points', { member: 'nobody here', points: 5, reason: 'x' }), /No loyalty member matches/)
  await assert.rejects(card('change_points', { member: 'sam patel', points: 5, reason: 'x' }, A.viewer))
})

test('a reward given free, Undo takes it off; one given by mistake is taken back', async () => {
  const c = await card('give_reward', { member: 'sam patel', reward: 'five', reason: 'Sorry for the wait' })
  assert.deepEqual(c.lines.slice(1), ['£5 off', 'Worth 100 points; it costs them nothing', 'It lasts 30 days', 'Why: Sorry for the wait'])
  assert.equal(c.pin.reward, fiver.id); assert.equal(c.warnings, undefined)
  const out = await run('give_reward', { member: 'sam patel', ...c.pin, reason: 'Sorry for the wait' })
  const held = async () => (await member(sam.id)).rewards.filter(r => r.status === 'available').map(r => r.name)
  assert.deepEqual(await held(), ['Five off'])
  assert.match((await card('give_reward', { member: 'sam patel', reward: 'five' })).warnings[0], /hold one of these already/)
  await undo('give_reward', out)
  assert.deepEqual(await held(), [])
  await run('give_reward', { member: 'sam patel', reward: 'Ten percent', valid_days: 7 })
  await assert.rejects(card('take_back_reward', { member: 'sam patel', reward: 'five' }), /reward/)
  const back = await card('take_back_reward', { member: 'sam patel', reward: 'ten' })
  assert.match(back.lines[1], /^Given by staff/)
  await run('take_back_reward', { member: 'sam patel', ...back.pin })
  assert.deepEqual(await held(), [])
  await ok(owner.put('/api/loyalty/rewards/' + coffee.id, { ...coffee, is_active: false }))
  await assert.rejects(card('give_reward', { member: 'sam patel', reward: 'ten percent' }), /reward/)
})

test('a guest is added only once they agreed, with the words on the card', async () => {
  const ask = { name: 'Jo Bell', email: 'Jo.Bell@example.test', agreed: false }
  await assert.rejects(card('add_loyalty_member', ask), /Read them this first.*I agree to join the loyalty programme/)
  await assert.rejects(run('add_loyalty_member', ask), /Read them this first/)
  const c = await card('add_loyalty_member', { ...ask, agreed: true, venue: 'zql first' })
  assert.equal(c.title, 'Add Jo Bell as a member?'); assert.ok(c.lines.includes('Newsletter: no')); assert.ok(c.lines.some(l => l.startsWith('They agreed to: "I agree')))
  const out = await run('add_loyalty_member', { ...ask, agreed: true, ...c.pin })
  const m = (await ok(owner.get('/api/loyalty/members?q=jo.bell'))).members[0]
  assert.equal(m.joined_channel, 'staff'); assert.equal(m.marketing_opt_in, false); assert.match(out.message, /^Jo Bell is in the programme, member \d{3} \d{3} \d{3}\.$/)
  await assert.rejects(card('add_loyalty_member', { ...ask, agreed: true }), /is a member already/)
  // An account only (made for a gift voucher) joins with its own email; until then it has no points.
  await sql`UPDATE loyalty_members SET loyalty_joined_at = NULL WHERE id = ${m.id}`
  await assert.rejects(card('change_points', { member: 'jo bell', points: 5, reason: 'x' }), /account only/)
  const join = await card('add_loyalty_member', { ...ask, agreed: true })
  assert.equal(join.title, 'Join Jo Bell to the programme?')
  // A newsletter yes an account has stays, and the card says so.
  await sql`UPDATE loyalty_members SET marketing_opt_in = true WHERE id = ${m.id}`
  assert.ok((await card('add_loyalty_member', { ...ask, agreed: true })).lines.includes('Newsletter: yes, as before'))
  await sql`UPDATE loyalty_members SET marketing_opt_in = false WHERE id = ${m.id}`
  // The joining words changed while the card waited: they are what gets kept as agreed to, so the card is made again.
  const prog = (await ok(owner.get('/api/loyalty/programme'))).programme, save = signup => ok(owner.put('/api/loyalty/programme', { enabled: true, settings: { ...prog.settings, signup: { ...prog.settings.signup, ...signup } } }))
  await save({ terms_text: 'I agree to something new.' })
  await assert.rejects(run('add_loyalty_member', { ...ask, agreed: true, ...join.pin }), /joining words, changed since|changed since this card was made/)
  await save({})
  await run('add_loyalty_member', { ...ask, agreed: true })
  assert.equal((await member(m.id)).member.in_programme, true)
  // A closed membership comes back: a phone not given stays, and what the join changes is on the card.
  await ok(owner.patch('/api/loyalty/members/' + m.id, { phone: '07700900222', status: 'closed' }))
  const again = await card('add_loyalty_member', { ...ask, name: 'Joanna Bell', agreed: true })
  assert.deepEqual([again.before, again.after], [['Name: Jo Bell'], ['Name: Joanna Bell']]); assert.ok(again.lines.some(l => /opens again/.test(l)))
  await run('add_loyalty_member', { ...ask, name: 'Joanna Bell', agreed: true, ...again.pin })
  const back = (await member(m.id)).member
  assert.deepEqual([back.status, back.name, back.phone], ['active', 'Joanna Bell', '07700900222'])
})

test('details changed with a typed surname: the old and the new, tags added and not lost', async () => {
  await ok(owner.patch('/api/loyalty/members/' + sam.id, { tags: ['regular'], notes: 'Window seat' }))
  const input = { member: 'sam patel', email: 'Sam@example.test', add_tags: ['vip', 'Regular'], newsletter: false }
  const c = await card('update_loyalty_member', input)
  assert.equal(c.confirm_word, 'Patel'); assert.equal(tool('update_loyalty_member').class, 'destructive')
  assert.deepEqual(c.before, ['Email: sam.patel@example.test', 'Tags: regular', 'Newsletter: yes'])
  assert.deepEqual(c.after, ['Email: sam@example.test', 'Tags: regular, vip', 'Newsletter: no'])
  assert.equal(c.warnings.length, 2)
  await run('update_loyalty_member', { ...input, ...c.pin })
  // A colleague's note saved after the card was made isn't written over.
  const note = { member: 'sam patel', notes: 'Window seat. Likes it spicy' }, held = await card('update_loyalty_member', note)
  await ok(owner.patch('/api/loyalty/members/' + sam.id, { notes: 'Window seat. NUT ALLERGY' }))
  await assert.rejects(run('update_loyalty_member', { ...note, ...held.pin }), /changed since this card was made/)
  assert.equal((await member(sam.id)).member.notes, 'Window seat. NUT ALLERGY')
  await ok(owner.patch('/api/loyalty/members/' + sam.id, { notes: 'Window seat' }))
  const { member: m } = await member(sam.id)
  assert.deepEqual([m.email, m.tags, m.marketing_opt_in, m.notes, m.phone], ['sam@example.test', ['regular', 'vip'], false, 'Window seat', '07700900111'])
  await assert.rejects(card('update_loyalty_member', { member: 'sam patel', name: 'Sam Patel' }), /nothing to change/)
  await assert.rejects(run('update_loyalty_member', { member: 'sam patel', email: 'okafor@example.test' }), /belongs to member/)
})

test('one of two members with the same name is never picked for them, however many others match', async () => {
  for (let i = 0; i < 12; i++) await ok(owner.post('/api/loyalty/members', { name: 'Alan ' + i, email: `alan${i}@example.test`, agreed: true }))
  for (const e of ['al1', 'al2']) await ok(owner.post('/api/loyalty/members', { name: 'Al', email: e + '@example.test', agreed: true }))
  await assert.rejects(card('change_points', { member: 'al', points: 5, reason: 'x' }), /14 members match "al"/)
  assert.match((await card('change_points', { member: 'al2@example.test', points: 5, reason: 'x' })).lines[0], /al2@example\.test/)
})

test('loyalty_programme: the rules, the rewards and what needs sorting out', async () => {
  const p = await run('loyalty_programme')
  assert.equal(p.name, 'Zql Club'); assert.match(p.now, /^17 members/)
  assert.equal(p.earning, 'Earn 2 points for every £1 you spend.'); assert.match(p.points_run_out, /^after 12 months/)
  assert.deepEqual(p.rewards.map(r => [r.name, r.gives, r.lasts, r.switched_off]), [['Five off', '£5 off, for 100 points', '30 days', undefined], ['Ten percent', '10% off, from a stamp card or staff only', undefined, true]])
  assert.equal(p.use_rewards_at, 'everywhere'); assert.equal(p.venues, 'every venue'); assert.match(p.joining_words, /^I agree to join/); assert.equal(p.needs_sorting_out, 'nothing')
  // What is switched off isn't said to guests as if it ran.
  const on = (await ok(owner.get('/api/loyalty/programme'))).programme.settings
  await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: { ...on, features: { ...on.features, points: false, rewards: false } } }))
  const off = await run('loyalty_programme')
  assert.match(off.earning, /^Points are switched off/); assert.match(off.points_run_out, /^after 12 months/, 'what they hold still goes'); assert.match(off.rewards_note, /can't be swapped for rewards now/)
  await ok(owner.put('/api/loyalty/programme', { enabled: true, settings: on }))
  await ok(owner.put('/api/loyalty/programme', { enabled: false, settings: (await ok(owner.get('/api/loyalty/programme'))).programme.settings }))
  await assert.rejects(card('add_loyalty_member', { name: 'Al', email: 'al@example.test', agreed: true }), /Loyalty is off/)
})

test('erasing a member clears them from Pepper\'s chats and its record; a chat on someone else stays', async () => {
  const conv = async words => {
    const [c] = await sql`INSERT INTO ai_conversations (tenant_id, user_sub, channel, title, system_prompt) VALUES (${ids.a}, ${A.owner}, 'staff_chat', ${words}, 'x') RETURNING id`
    await sql`INSERT INTO ai_messages (tenant_id, conversation_id, seq, role, content) VALUES (${ids.a}, ${c.id}, 1, 'user', ${sql.json([{ type: 'text', text: words }])})`
    return c.id
  }
  // Staff notes go whole: they are words about the person, in the record too.
  await run('update_loyalty_member', { member: sam.member_no, notes: 'Wheelchair, severe nut allergy' })
  const about = await conv('Points for Text, sam@example.test please'), other = await conv('Is Sam on the rota? Sam Patel the chef, I mean')
  // A guest types their own name and phone, and presses this button themselves: those alone find nothing.
  await ok(owner.patch('/api/loyalty/members/' + sam.id, { phone: 'the' }))
  const price = await conv('What is the price of the soup?')
  // Another guest's address that ends or goes on like theirs is not theirs.
  const longer = await conv('Points for old.sam@example.test and sam@example.test.au')
  // An Undo's own row has only the card's title: it goes with the card it undid.
  const cardId = crypto.randomUUID()
  await sql`INSERT INTO ai_actions (tenant_id, channel, tool, input, ok, result, action_id) VALUES (${ids.a}, 'staff_chat', 'change_points', ${sql.json({ member: sam.member_no, points: 5 })}, true, '{}', ${cardId})`
  await sql`INSERT INTO ai_actions (tenant_id, channel, tool, input, ok, result, undo_of) VALUES (${ids.a}, 'staff_chat', 'change_points', ${sql.json({ undo: 'Give Sam Patel 5 points?' })}, true, '{"message":"Sam Patel has 0 points again."}', ${cardId})`
  // A chat where Pepper looked them up, changed them and changed somebody else: what is about them goes, the other stays.
  const notes = 'Allergic to shellfish, "severe".\nOwes us for the cake', others = (await ok(owner.get('/api/loyalty/members?q=okafor'))).members[0]
  await ok(owner.patch('/api/loyalty/members/' + sam.id, { notes, name: 'Text' }))
  const [c2] = await sql`INSERT INTO ai_conversations (tenant_id, user_sub, channel, title, system_prompt) VALUES (${ids.a}, ${A.owner}, 'staff_chat', 'Members', 'x') RETURNING id`
  const say = (seq, role, content) => sql`INSERT INTO ai_messages (tenant_id, conversation_id, seq, role, content) VALUES (${ids.a}, ${c2.id}, ${seq}, ${role}, ${sql.json(content)})`
  await say(1, 'user', [{ type: 'text', text: 'Who is ' + sam.member_no + '? Text is the name' }])
  await say(2, 'assistant', [{ type: 'tool_use', id: 'tu_look', name: 'loyalty_member', input: { member: 'sam' } }])
  await say(3, 'user', [{ type: 'tool_result', tool_use_id: 'tu_look', content: [{ type: 'text', text: JSON.stringify({ name: 'Text', email: 'sam@example.test', staff_notes: notes }) }] }])
  await say(4, 'assistant', [{ type: 'tool_use', id: 'tu_sam', name: 'change_points', input: { member: 'sam', points: 5, reason: 'Was sick here' } }, { type: 'tool_use', id: 'tu_kim', name: 'change_points', input: { member: 'kim', points: 5, reason: 'Birthday' } }])
  const pend = (id, no, reason, surname) => sql`INSERT INTO ai_pending_actions (tenant_id, conversation_id, tool_use_id, tool, input, card, status, expires_at) VALUES (${ids.a}, ${c2.id}, ${id}, 'change_points',
    ${sql.json({ member: no, points: 5, reason })}, ${sql.json({ title: 'Give 5 points?', lines: ['member ' + no, 'Why: ' + reason], confirm_word: surname, class: 'reversible', fields: [{ key: 'reason', label: 'Why', kind: 'text', value: reason }] })}, 'pending', now() + interval '1 day')`
  await pend('tu_sam', sam.member_no, 'Was sick here', 'Patel'); await pend('tu_kim', others.member_no, 'Birthday', 'Okafor')
  const before = await sql`SELECT count(*)::int AS n FROM ai_actions WHERE tenant_id = ${ids.a} AND (input::text ILIKE '%sam patel%' OR result::text ILIKE '%sam patel%')`
  assert.ok(before[0].n > 0, 'the record names them')
  await ok(owner.post('/api/loyalty/members/' + sam.id + '/erase', { confirm: 'ERASE' }))
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM ai_actions WHERE tenant_id = ${ids.a} AND ok AND (input::text ILIKE '%sam patel%' OR result::text ILIKE '%sam patel%' OR input::text ILIKE '%sam@example.test%' OR input::text ILIKE '%nut allergy%')`
  assert.equal(n, 0)
  const kept = JSON.stringify([await sql`SELECT content FROM ai_messages WHERE conversation_id = ${c2.id} ORDER BY seq`, await sql`SELECT input, card FROM ai_pending_actions WHERE conversation_id = ${c2.id} ORDER BY tool_use_id`])
  assert.doesNotMatch(kept, /shellfish|Owes us|sick here|sam@example|Patel/); assert.match(kept, /Birthday/)
  assert.ok(kept.includes('"type":"text"') && !kept.includes('"type":"[removed]"'), 'a guest called Text leaves the chat readable')
  const said = async id => (await sql`SELECT content::text AS t FROM ai_messages WHERE conversation_id = ${id}`)[0].t
  assert.match(await said(about), /Points for \[removed\], \[removed\] please/); assert.match(await said(other), /Sam Patel the chef/)
  assert.match(await said(price), /the price of the soup/); assert.match(await said(longer), /old\.sam@example\.test and sam@example\.test\.au/)
  assert.deepEqual((await sql`SELECT id FROM ai_conversations WHERE tenant_id = ${ids.a} AND closed_reason = 'erased'`).map(r => r.id).sort(), [about, c2.id].sort())
})

test('what is found for somebody erased: as written, in a tool\'s answer, next to a dash; never a longer address, nor every chat for a guest called Text', async () => {
  const chat = async content => {
    const [c] = await sql`INSERT INTO ai_conversations (tenant_id, user_sub, channel, title, system_prompt) VALUES (${ids.a}, ${A.owner}, 'staff_chat', 'x', 'x') RETURNING id`
    await sql`INSERT INTO ai_messages (tenant_id, conversation_id, seq, role, content) VALUES (${ids.a}, ${c.id}, 1, 'user', ${sql.json(content)})`
    return async () => (await sql`SELECT content::text AS t FROM ai_messages WHERE conversation_id = ${c.id}`)[0].t
  }
  const said = text => chat([{ type: 'text', text }]), answer = o => chat([{ type: 'tool_result', tool_use_id: 'tu', content: [{ type: 'text', text: JSON.stringify(o) }] }])
  const gone = [
    await said('It is rae@example.test.She wants a table'), await said('-rae@example.test'), await said('Her email...rae@example.test, <rae@example.test>'), await said('rae@example.test-she asked twice'),
    await answer({ note: 'Regular.\nRae Nolan likes the window' }), await answer({ note: 'Ring\n07700 900333' }), await answer({ note: 'Write to\n-rae@example.test' }),
  ]
  const kept = [await said('mo.rae@example.test, rae@example.test.au and rae@example.test-shop.net'), await said('Soup of the day'), await said('The Textbook is on the shelf')]
  const guest = (name, email, phone) => sql`INSERT INTO customers (tenant_id, name, email, phone) VALUES (${ids.a}, ${name}, ${email}, ${phone}) RETURNING id`
  const [rae] = await guest('Rae Nolan', 'rae@example.test', '07700 900333'), [text] = await guest('Text', 'text@example.test', null)
  const was = await Promise.all(kept.map(f => f()))
  for (const g of [rae, text]) await ok(owner.post('/api/customers/' + g.id + '/anonymise', {}))
  for (const f of gone) assert.doesNotMatch(await f(), /rae@example|Rae Nolan|900333/i)
  assert.deepEqual(await Promise.all(kept.map(f => f())), was)
})
