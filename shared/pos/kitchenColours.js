// shared/pos/kitchenColours.js
//
// Kitchen screen colours: the background a dish row and a ticket's top take
// in each state, the timer's amber and late colours, the notes and allergy
// bands, the option chips' words, and dish names coloured by their menu
// section. Since 17 Dec 2026 (KDS designer plan K2) the colours live in a
// kitchen screen design (kds_designs.look.colours, shared/pos/kitchenLook.js),
// no longer in the venue's settings. ONE implementation used by:
//   - the API: what is saved (normaliseKitchenColours(), through
//     normaliseKitchenLook()) and the kitchen screen's config, where section
//     names become section ids (sectionColoursById(), through screenLook(),
//     kdsConfig() in api/src/services/kitchenSvc.js)
//   - the kitchen screen and the test bench (pos/src/kitchen/KitchenApp.jsx):
//     ticketColours(), sectionColour() and orderTypeLook()
//   - the admin's kitchen screen designer
//   - the kitchen walkthrough on macaroonie.com (api/platform-site/try-kitchen.js)
//
// rowLook() and ticketLook() pick which of these colours a dish row and a
// ticket's top take, for every place that draws kitchen tickets.
//
// Saved: { states: { [key]: '#rrggbb' }, sections: [{ name, colour }] }.
// A state not set keeps the standard look (KITCHEN_COLOURS' bg and ink); a
// colour that is set gets black or white words, whichever has the higher
// contrast (inkOn(), WCAG: 4.58 to 1 or better on any colour). The option
// keys (words: true) are word colours on a white chip. Sections go by name
// (case and spaces ignored), so "Sides" in every menu takes the one colour,
// and a copied or new menu keeps it.

import { contrast } from '../themeKit.js'

// dim: how strongly a dish row's words show in that state (ticked off and on
// its way read as quieter); customDim: the same once a colour is set (held
// rows are dim grey words in the standard look).
export const KITCHEN_COLOURS = [
  { key: 'todo', group: 'dish', label: 'To do', hint: 'A dish still to make here, or to tick off at the pass.', bg: '#0e6b33', ink: '#ffffff', dim: 1 },
  { key: 'ticked', group: 'dish', label: 'Ticked off', hint: 'Done at a prep station; ticked off at the pass or by a runner.', bg: '#0d371e', ink: '#ffffff', dim: 0.55 },
  { key: 'upcoming', group: 'dish', label: 'On its way', hint: 'Still at an earlier station (stations that show dishes before they arrive).', bg: '#163d27', ink: '#ffffff', dim: 0.75 },
  { key: 'held', group: 'dish', label: 'Held', hint: 'Its course hasn\'t been fired yet.', bg: '#27272a', ink: '#a1a1aa', dim: 1, customDim: 0.65 },
  { key: 'voided', group: 'dish', label: 'Voided', hint: 'Taken off the order (struck through).', bg: '#3b0d0d', ink: '#fca5a5', dim: 1 },
  { key: 'head', group: 'head', label: 'Ticket', hint: 'An order being made.', bg: '#2b7a4b', ink: '#ffffff' },
  { key: 'head_new', group: 'head', label: 'New', hint: 'For 30 seconds after new dishes arrive.', bg: '#8f8a4b', ink: '#ffffff' },
  { key: 'head_rush', group: 'head', label: 'Rush', hint: 'An order made a rush.', bg: '#b45309', ink: '#ffffff' },
  { key: 'head_prepared', group: 'head', label: 'Prepared', hint: 'At the pass or a runner: every dish is made and has reached it.', bg: '#1d9a52', ink: '#ffffff' },
  { key: 'head_checked', group: 'head', label: 'All ticked off', hint: 'At the pass or a runner: every dish ticked off, waiting for READY or DONE.', bg: '#2563eb', ink: '#ffffff' },
  { key: 'timer_warn', group: 'timer', label: 'Amber', hint: 'The timer from the station\'s amber time.', bg: '#fbbf24', ink: '#000000' },
  { key: 'timer_late', group: 'timer', label: 'Late', hint: 'The timer from the station\'s red time.', bg: '#dc2626', ink: '#ffffff' },
  { key: 'note', group: 'band', label: 'Notes', hint: 'The order\'s note and each dish\'s own note.', bg: '#fde047', ink: '#000000' },
  { key: 'allergy', group: 'band', label: 'Allergies', hint: 'The order\'s allergy line and each dish\'s own allergies.', bg: '#dc2626', ink: '#ffffff' },
  { key: 'option_removed', group: 'option', label: 'Option taken off', hint: 'Options taken off a dish ("no onion"): the words\' colour on a white chip.', bg: '#ffffff', ink: '#dc2626', words: true },
  { key: 'option_added', group: 'option', label: 'Option added', hint: 'Options added to a dish ("add cheese"): the words\' colour on a white chip.', bg: '#ffffff', ink: '#d61fbf', words: true },
]
export const KITCHEN_COLOUR_KEYS = KITCHEN_COLOURS.map(c => c.key)
export const KITCHEN_COLOUR_GROUPS = [
  { key: 'dish', label: 'Dishes' },
  { key: 'head', label: 'Ticket tops' },
  { key: 'timer', label: 'Timer' },
  { key: 'band', label: 'Notes and allergies' },
  { key: 'option', label: 'Options' },
]
export const SECTION_COLOURS_MAX = 100

// The pass and runners check whole orders (isOrderLevel() in kitchen.js).
const orderLevel = station => station?.kind === 'expo' || station?.kind === 'runner'

/** A dish row's look: 'todo' | 'ticked' | 'upcoming' | 'held' | 'voided' (a stationTickets() item). */
export function rowLook(item) {
  const st = item.state
  if (st === 'voided') return 'voided'
  if (st === 'held') return 'held'
  if (st === 'done' || item.ticked) return 'ticked'
  if (st === 'upcoming') return 'upcoming'
  return 'todo'
}

/**
 * A ticket's top (a stationTickets() ticket at a station): { key, prepared,
 * checked }. key: 'head_rush' > 'head_new' (fresh: new dishes in the last 30
 * seconds, the screen's own alert) > 'head_checked' (the pass or a runner:
 * every dish ticked off) > 'head_prepared' (the pass or a runner: every dish
 * has reached it, and somebody made each of them: not one that skipped a
 * closed station and was made at no other) > 'head'.
 */
export function ticketLook(t, station, fresh = false) {
  const live = t.items.filter(i => i.state !== 'voided' && i.state !== 'held')
  const prepared = orderLevel(station) && live.length > 0 && live.every(i => i.state === 'done' || (i.state === 'active' && !i.unmade))
  const checked = orderLevel(station) && !!t.all_ticked
  const key = t.order.priority ? 'head_rush' : fresh ? 'head_new' : checked ? 'head_checked' : prepared ? 'head_prepared' : 'head'
  return { key, prepared, checked }
}

const HEX = /^#[0-9a-f]{6}$/i
const isHex = v => typeof v === 'string' && HEX.test(v)

/** A section name as matched: case and spaces ignored. */
export const sectionKey = name => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * Black or white, whichever has the higher contrast on the colour (WCAG, as
 * shared/themeKit.js measures it): the words read at 4.58 to 1 or better on
 * any colour. Not a colour code: white.
 */
export function inkOn(hex) {
  if (!isHex(hex)) return '#ffffff'
  return contrast('#000000', hex) >= contrast('#ffffff', hex) ? '#000000' : '#ffffff'
}

// An order type badge's colour when the type has none of its own (Store tech >
// Order types), by the type's place in the list; a type not in the list takes
// the third.
export const ORDER_TYPE_COLOURS = ['#9be7a1', '#25a7a7', '#7c5cd6', '#e0a33a', '#d6577c']

/**
 * An order type badge on a ticket's top (types: the config's order_types,
 * { id, colour } in their order): { bg, ink }. bg is the type's own colour,
 * else one of ORDER_TYPE_COLOURS by its place; the words are black or white
 * from inkOn(), so a light colour gets black words.
 */
export function orderTypeLook(types, typeId) {
  const list = Array.isArray(types) ? types : []
  const i = list.findIndex(t => t?.id === typeId)
  const own = i >= 0 && list[i].colour ? String(list[i].colour) : null
  const bg = own || ORDER_TYPE_COLOURS[(i < 0 ? 2 : i) % ORDER_TYPE_COLOURS.length]
  return { bg, ink: inkOn(bg) }
}

/** What is saved, cleaned: known states with colour codes, sections by name once each. */
export function normaliseKitchenColours(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const states = {}
  for (const k of KITCHEN_COLOUR_KEYS) if (isHex(r.states?.[k])) states[k] = r.states[k].toLowerCase()
  const sections = []
  const seen = new Set()
  for (const s of Array.isArray(r.sections) ? r.sections : []) {
    const name = String(s?.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
    const key = sectionKey(name)
    if (!key || seen.has(key) || !isHex(s?.colour)) continue
    seen.add(key)
    sections.push({ name, colour: s.colour.toLowerCase() })
    if (sections.length >= SECTION_COLOURS_MAX) break
  }
  return { states, sections }
}

/**
 * The colours a ticket is drawn with, from a design's colours ({ states,
 * sections }): { [key]: { bg, ink, dim, set } }. A word colour key (the
 * option chips) set keeps its white chip and takes the colour as its words.
 */
export function ticketColours(colours) {
  const states = colours?.states || {}
  const out = {}
  for (const c of KITCHEN_COLOURS) {
    const v = isHex(states[c.key]) ? states[c.key].toLowerCase() : null
    out[c.key] = !v
      ? { bg: c.bg, ink: c.ink, dim: c.dim ?? 1, set: false }
      : c.words
        ? { bg: c.bg, ink: v, dim: 1, set: true }
        : { bg: v, ink: inkOn(v), dim: c.customDim ?? c.dim ?? 1, set: true }
  }
  return out
}

/** A dish's name colour on the screen: its section's (config colours.sections, by id), or null. */
export function sectionColour(colours, sectionId) {
  const v = sectionId ? colours?.sections?.[sectionId] : null
  return isHex(v) ? v.toLowerCase() : null
}

/**
 * Section colours by section id for a kitchen screen: every section
 * ({ id, title }) whose name is one of the saved ones.
 */
export function sectionColoursById(saved, sections) {
  const want = new Map(normaliseKitchenColours(saved).sections.map(s => [sectionKey(s.name), s.colour]))
  const out = {}
  if (!want.size) return out
  for (const s of sections || []) {
    const c = want.get(sectionKey(s.title))
    if (c && s.id) out[s.id] = c
  }
  return out
}
