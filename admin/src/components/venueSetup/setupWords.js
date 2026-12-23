// src/components/venueSetup/setupWords.js
//
// The New venue page in words: how far a venue's setup has got, step by step,
// and what stops a step being saved. A step's state is read from what is kept
// (the opening, routes/storeOpenings.js), never from which pages were opened:
//   done    it has what it needs
//   later   the person left it for its own page
//   todo    nobody has said anything about it yet
// Relative imports only: api/test reads this file.

import { slugify } from '../../../../shared/storeOpening.js'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const listed = w => (w.length < 2 ? w.join('') : w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1])
const areaOf = (o, key) => (o.areas || []).find(a => a.key === key)

export const STEP_NAMES = {
  venue: 'The venue', brand: 'Brand & theme', menu: 'Menu', hours: 'Opening hours', tables: 'Tables and bookings',
  rest: 'Everything else', check: 'Check and create',
}
export const STEP_KEYS = Object.keys(STEP_NAMES)
/** Areas with a step of their own; the others are Everything else. */
export const OWN_STEP = new Set(['hours', 'tables', 'booking_rules'])

/** The server calls a venue with no name New location. */
export const isNamed = o => !!o?.plan?.venue?.name && o.plan.venue.name !== 'New location'
export const setupName = o => (o.status === 'created' && o.venue?.name) || (isNamed(o) ? o.plan.venue.name : 'New venue')

/** "3 December 2026" of a YYYY-MM-DD day or a moment. */
export function dayWords(v, { year = true } = {}) {
  if (!v) return ''
  const d = new Date(String(v).length === 10 ? v + 'T12:00:00' : v)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) })
}

// Copy, set up here or later, for a step that is one area.
function areaState(area, template, setUp) {
  if (area?.mode === 'copy') return { state: 'done', says: 'Like ' + (template?.name || 'the other venue') }
  if (area?.mode === 'new') return { state: 'done', says: setUp() }
  return area?.chosen ? { state: 'later', says: 'Left for later' } : { state: 'todo', says: 'Nothing yet' }
}

/**
 * Each step and how it stands: [{ key, name, state, says }].
 * first: the group has no venue yet. brand: the group has brand colours.
 */
export function stepStates(o, { first = false, brand = true } = {}) {
  const p = o.plan
  const menus = p.menus?.ids?.length || 0
  const rest = (o.areas || []).filter(a => !OWN_STEP.has(a.key))
  const setUp = rest.filter(a => a.mode !== 'skip').length
  const of = {
    venue: isNamed(o) ? { state: 'done', says: p.venue.name } : { state: 'todo', says: 'Needs a name' },
    brand: p.brand?.kit ? { state: 'done', says: 'Its own look' }
      : !first ? { state: 'done', says: 'Like your other venues' }
      : brand ? { state: 'done', says: 'Your brand' } : { state: 'todo', says: 'Nothing yet' },
    menu: menus ? { state: 'done', says: plural(menus, 'menu') }
      : areaOf(o, 'ordering')?.mode === 'copy' ? { state: 'done', says: 'Like ' + (o.template?.name || 'the other venue') }
      // Nothing marks a menu as left for later: someone who has said something about a step after it went past it.
      : ['hours', 'tables'].some(k => areaOf(o, k)?.chosen) ? { state: 'later', says: 'No menu yet' } : { state: 'todo', says: 'Nothing yet' },
    hours: areaState(areaOf(o, 'hours'), o.template, () => 'Open ' + plural((p.hours?.days || []).filter(d => d.open).length, 'day') + ' a week'),
    tables: areaState(areaOf(o, 'tables'), o.template, () => plural((p.tables?.sections || []).reduce((n, s) => n + s.tables.length, 0), 'table')),
    rest: { state: 'done', says: setUp + ' set up, ' + (rest.length - setUp) + ' for later' },
    check: { state: 'todo', says: 'The last step' },
  }
  return STEP_KEYS.map(key => ({ key, name: STEP_NAMES[key], ...of[key] }))
}

const left = steps => steps.filter(s => s.key !== 'check' && s.state === 'todo')
/** Where a person who comes back carries on: the first step with nothing yet, else the check. */
export const carryOnAt = steps => left(steps)[0]?.key || 'check'

/** The sentence under the venue's name. */
export function setupSentence(o, steps) {
  if (o.status === 'created') {
    const list = o.followups || []
    const n = list.filter(f => !f.done).length
    return 'Created' + (o.opened_at ? ' on ' + dayWords(o.opened_at) : '') + '. '
      + (!list.length ? 'Nothing is left to do.' : !n ? 'Everything on the list is done.' : n === list.length ? plural(n, 'thing') + ' left to do.' : n + ' of ' + plural(list.length, 'thing') + ' left to do.')
  }
  if (!isNamed(o)) return 'Start with its name. The rest can wait, and nothing is made until you create it at the end.'
  const todo = left(steps)
  const all = steps.length - 1
  if (!todo.length) return 'Every step is done. Check it, then create it.'
  const names = listed(todo.map(s => s.name))
  return (all - todo.length) + ' of ' + all + ' steps done. ' + names + (todo.length === 1 && !/ and /.test(names) ? ' is' : ' are') + ' left.'
}

/** The sentence on the page that starts one. openings: GET /ai/store-openings. */
export function startSentence(openings) {
  const going = (openings || []).filter(o => o.status !== 'created')
  if (!going.length) return 'Set up a venue step by step. Nothing is made until you create it at the end.'
  if (going.length === 1) return (going[0].name || 'A new venue') + ' is being set up. Carry on where you stopped.'
  return going.length + ' venues are being set up. Carry on where you stopped.'
}

/** What a setup on the list says about itself: { label, tone }. */
export const listState = o => ({
  questions: { label: 'Questions to answer', tone: 'due' },
  ready: { label: 'Ready to check', tone: 'info' },
  created: { label: 'Created', tone: 'done' },
}[o.status] || { label: 'Being set up', tone: 'plain' })

/** The end of a venue's web address as it is typed; '' for no name. */
export const addressFrom = name => (String(name || '').trim() ? slugify(name) : '')
export const typedAddress = v => String(v || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+/, '').slice(0, 60)

/** "The address of its page ends in /leeds. London time, prices in GBP." */
export const defaultsLine = ({ slug, timezone, currency }) =>
  (slug ? 'The address of its page ends in /' + slug + '. ' : '') + String(timezone || '').split('/').pop().replace(/_/g, ' ') + ' time, prices in ' + currency + '.'

export const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim())

// ── What stops a step being saved ───────────────────────────────
// The server drops what it can't use without a word (cleanHours(),
// cleanTables(), cleanRules()), so the page says it first.

/** hours: { days: [{ day, open, sittings: [{ opens_at, closes_at }] }] } → a sentence, or null. */
export function hoursProblem(hours) {
  const open = hours.days.filter(d => d.open)
  if (!open.length) return 'Open at least one day, or pick Later.'
  for (const d of open) {
    for (const s of d.sittings) {
      if (!s.opens_at || !s.closes_at) return DAYS[d.day] + ' needs a first and a last booking time.'
      if (s.closes_at <= s.opens_at) return 'On ' + DAYS[d.day] + ' the last booking (' + s.closes_at + ') has to be after the first (' + s.opens_at + '), on the same day.'
    }
  }
  return null
}

/** tables: { sections: [{ name, tables: [{ label, max_covers }] }] } → a sentence, or null. */
export function tablesProblem(tables) {
  const all = (tables.sections || []).flatMap(s => s.tables)
  if (!all.length) return 'Add a table, or pick Later.'
  const seen = new Set()
  for (const t of all) {
    const name = String(t.label || '').trim()
    if (!name) return 'Give every table a name or number.'
    if (!t.max_covers) return 'Say how many seats table ' + name + ' has.'
    if (seen.has(name.toLowerCase())) return 'Two tables are called ' + name + '. Give each its own name.'
    seen.add(name.toLowerCase())
  }
  return null
}

/** The booking rules a new venue starts with → a sentence, or null. */
export function rulesProblem(r) {
  for (const k of ['slot_duration_mins', 'min_covers', 'max_covers', 'book_until_days', 'cutoff_before_mins']) {
    if (r[k] == null || r[k] === '') return 'Fill in every blank in the booking rules.'
  }
  return r.max_covers < r.min_covers ? 'The biggest party can\'t be smaller than the smallest.' : null
}
