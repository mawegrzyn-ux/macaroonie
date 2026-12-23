// What the New venue page says (admin/src/components/venueSetup/setupWords.js):
// how far a setup has got, where someone who comes back carries on, and what
// stops a step being saved. No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addressFrom, carryOnAt, defaultsLine, hoursProblem, isEmail, isNamed, listState, rulesProblem, setupName, setupSentence, startSentence, stepStates,
  tablesProblem, typedAddress,
} from '../../admin/src/components/venueSetup/setupWords.js'
import { normalisePlan, OPENING_AREAS } from '../../shared/storeOpening.js'

// An opening as routes/storeOpenings.js view() sends it, from the person's own choices.
const VENUE = 'aaaaaaaa-0000-4000-8000-000000000001'
function opening(overrides = {}, more = {}) {
  const plan = normalisePlan({}, overrides, { templates: new Set([VENUE]), today: '2026-12-01' })
  return {
    status: 'draft', plan, template: plan.template_venue_id ? { id: VENUE, name: 'Hertford' } : null, followups: [],
    areas: OPENING_AREAS.map(a => ({ key: a.key, label: a.label, mode: plan.modes[a.key], chosen: !!overrides.modes?.[a.key] })), ...more,
  }
}
const SCRATCH = { modes: { booking_rules: 'new', website: 'new', ordering: 'new', till: 'new', cash: 'new' } }
const HOURS = { slot_interval_mins: 15, days: [{ day: 1, open: true, sittings: [{ opens_at: '12:00', closes_at: '22:00' }] }] }
const TABLES = { sections: [{ name: 'Main room', tables: [{ label: '1', min_covers: 1, max_covers: 4 }, { label: '2', min_covers: 1, max_covers: 4 }] }] }
const stateOf = (o, key, opts) => stepStates(o, opts).find(s => s.key === key)

test('a new setup starts with the name, and says nothing is made yet', () => {
  const o = opening(SCRATCH)
  assert.equal(isNamed(o), false)
  assert.equal(setupName(o), 'New venue')
  const steps = stepStates(o)
  assert.equal(carryOnAt(steps), 'venue')
  assert.match(setupSentence(o, steps), /^Start with its name/)
  assert.equal(stateOf(o, 'brand').state, 'done', 'a later venue has the group\'s brand')
  assert.equal(stateOf(o, 'brand', { first: true, brand: false }).state, 'todo', 'a first one has none yet')
})

test('each step is read from what is kept: done, left for later, or nothing yet', () => {
  const o = opening({ ...SCRATCH, venue: { name: 'Leeds' }, modes: { ...SCRATCH.modes, hours: 'new', tables: 'skip' }, hours: HOURS })
  const steps = stepStates(o)
  assert.deepEqual([stateOf(o, 'hours').state, stateOf(o, 'hours').says], ['done', 'Open 1 day a week'])
  assert.deepEqual([stateOf(o, 'tables').state, stateOf(o, 'tables').says], ['later', 'Left for later'])
  assert.deepEqual([stateOf(o, 'menu').state, stateOf(o, 'menu').says], ['later', 'No menu yet'], 'they went past it')
  assert.equal(setupSentence(o, steps), 'Every step is done. Check it, then create it.')
  assert.equal(carryOnAt(steps), 'check')

  const named = opening({ ...SCRATCH, venue: { name: 'Leeds' } })
  assert.equal(setupSentence(named, stepStates(named)), '3 of 6 steps done. Menu, Opening hours and Tables and bookings are left.')
  assert.equal(carryOnAt(stepStates(named)), 'menu')
  const one = opening({ ...SCRATCH, venue: { name: 'Leeds' }, modes: { ...SCRATCH.modes, hours: 'new' }, hours: HOURS, menus: { ids: [VENUE] } })
  assert.equal(setupSentence(one, stepStates(one)), '5 of 6 steps done. Tables and bookings are left.')
  assert.equal(stateOf(one, 'menu').says, '1 menu')
})

test('a venue like another has every step done but its name', () => {
  const o = opening({ template_venue_id: VENUE })
  assert.equal(stateOf(o, 'hours').says, 'Like Hertford')
  assert.equal(stateOf(o, 'menu').says, 'Like Hertford')
  assert.equal(carryOnAt(stepStates(o)), 'venue')
})

test('once created it says what is left to do', () => {
  const made = list => setupSentence({ status: 'created', opened_at: '2026-12-03T10:00:00Z', followups: list }, [])
  assert.equal(made([{ done: false }, { done: false }]), 'Created on 3 December 2026. 2 things left to do.')
  assert.equal(made([{ done: true }, { done: false }]), 'Created on 3 December 2026. 1 of 2 things left to do.')
  assert.equal(made([{ done: true }]), 'Created on 3 December 2026. Everything on the list is done.')
  assert.equal(made([]), 'Created on 3 December 2026. Nothing is left to do.')
})

test('the page that starts one says what is going on', () => {
  assert.match(startSentence([]), /^Set up a venue step by step/)
  assert.match(startSentence([{ status: 'created', name: 'Bath' }]), /^Set up a venue step by step/)
  assert.equal(startSentence([{ status: 'draft', name: 'Leeds' }]), 'Leeds is being set up. Carry on where you stopped.')
  assert.equal(startSentence([{ status: 'draft', name: '' }]), 'A new venue is being set up. Carry on where you stopped.')
  assert.equal(startSentence([{ status: 'draft' }, { status: 'ready' }]), '2 venues are being set up. Carry on where you stopped.')
  assert.equal(listState({ status: 'questions' }).tone, 'due')
  assert.equal(listState({ status: 'draft' }).label, 'Being set up')
})

test('what the server would drop without a word is said before saving', () => {
  // cleanHours() leaves out a sitting that ends before it starts, and its day with it.
  assert.equal(hoursProblem(HOURS), null)
  assert.match(hoursProblem({ days: [{ day: 1, open: false, sittings: [] }] }), /Open at least one day/)
  assert.match(hoursProblem({ days: [{ day: 5, open: true, sittings: [{ opens_at: '17:00', closes_at: '01:00' }] }] }), /^On Friday the last booking \(01:00\)/)
  assert.match(hoursProblem({ days: [{ day: 5, open: true, sittings: [{ opens_at: '', closes_at: '21:00' }] }] }), /^Friday needs/)
  // cleanTables() keeps the first of two tables with one name, and none without seats.
  assert.equal(tablesProblem(TABLES), null)
  assert.match(tablesProblem({ sections: [] }), /^Add a table/)
  assert.equal(tablesProblem({ sections: [...TABLES.sections, { name: 'Terrace', tables: [{ label: '2', max_covers: 2 }] }] }), 'Two tables are called 2. Give each its own name.')
  assert.match(tablesProblem({ sections: [{ name: 'A', tables: [{ label: '7', max_covers: 0 }] }] }), /how many seats table 7/)
  assert.match(tablesProblem({ sections: [{ name: 'A', tables: [{ label: ' ', max_covers: 2 }] }] }), /name or number/)
  const rules = { slot_duration_mins: 90, min_covers: 1, max_covers: 8, book_until_days: 60, cutoff_before_mins: 0 }
  assert.equal(rulesProblem(rules), null, 'no minutes before is an answer')
  assert.match(rulesProblem({ ...rules, book_until_days: null }), /every blank/)
  assert.match(rulesProblem({ ...rules, min_covers: 9 }), /biggest party/)
})

test('the web address follows the name, and only holds what one can', () => {
  assert.equal(addressFrom('Café & Bar Leeds'), 'cafe-and-bar-leeds')
  assert.equal(addressFrom('  '), '')
  assert.equal(typedAddress('Leeds City!'), 'leeds-city-')
  assert.equal(defaultsLine({ slug: 'leeds', timezone: 'America/New_York', currency: 'USD' }), 'The address of its page ends in /leeds. New York time, prices in USD.')
  assert.equal(isEmail('me@'), false)
  assert.equal(isEmail('me@leeds.co'), true)
})
