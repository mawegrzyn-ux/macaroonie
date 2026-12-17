// shared/pos/kitchenLook.js
//
// Kitchen screen designs (migration 355, kds_designs; KDS designer plan wave
// 1, step K2, 17 Dec 2026): how tickets look on the kitchen screens. A design
// belongs to the whole group; one is the default, and a screen may pick
// another (pos_devices.settings.kds_design_id). ONE implementation used by:
//   - the API: what is saved (normaliseKitchenLook(), lookProblems(); routes
//     api/src/routes/kitchenDesigns.js) and what a screen downloads
//     (screenLook(), kdsConfig() in api/src/services/kitchenSvc.js)
//   - the kitchen screen, the test bench and the live view
//     (pos/src/kitchen/KitchenApp.jsx): lookFor() and courseBand()
//   - the admin's designer: the presets, the switches and what can never be
//     hidden, and the warnings
//
// The look, as stored:
//
//   {
//     v: 1,
//     colours: { states: { [key]: '#rrggbb' },   the 16 keys of KITCHEN_COLOURS
//                sections: [{ name, colour }] },  dish names by menu section name
//     head: { number, covers, server, promised, source },   ticket top switches
//     body: { seats, elsewhere, route_lines },               ticket body switches
//     course_bands: false,   a fired course's header in the course's colour
//     type_edge: false,      a left edge in the order type's badge colour
//   }
//
// Only the switches in LOOK_SWITCHES exist: the normaliser drops every other
// key, so the parts in NEVER_HIDDEN (the allergy lines above all) cannot be
// turned off by any client. No key holds a size: the allergy lines are drawn
// at least at the dish name size, never faded, always first (the owner's
// answer to Q5); the words on a set colour come only from inkOn(), which
// keeps them at 4.58 to 1 or better on any colour.

import {
  KITCHEN_COLOURS, normaliseKitchenColours, sectionColoursById, ticketColours, inkOn,
} from './kitchenColours.js'
import { contrast } from '../themeKit.js'

/** The most designs a group can have. */
export const KDS_DESIGNS_MAX = 20

/** The parts of a ticket a design may hide, each with its words for the designer. */
export const LOOK_SWITCHES = {
  head: [
    { key: 'number', label: 'Ticket place number', hint: 'The 1, 2, 3 on the ticket top that matches the numbered buttons along the bottom.' },
    { key: 'covers', label: 'Covers', hint: '"4 cvr" on the ticket top.' },
    { key: 'server', label: 'Server\'s name', hint: 'Who took the order, after the covers.' },
    { key: 'promised', label: 'Promised time', hint: '"for 18:30" on online and GloriaFood orders.' },
    { key: 'source', label: 'Where the order came from', hint: 'The GloriaFood chip.' },
  ],
  body: [
    { key: 'seats', label: 'Seat numbers', hint: '"S2" on a dish.' },
    { key: 'elsewhere', label: 'Dishes at other stations', hint: '"Also on this order: ..." under the allergies and note.' },
    { key: 'route_lines', label: 'Where each dish is', hint: 'The Waiting at, At, From and Then lines under a dish.' },
  ],
}

/** What no design can hide, in words for the designer. */
export const NEVER_HIDDEN = {
  head: ['the title and its badge', 'the timer', 'RUSH', 'NEW', 'CHECKED and PREPARED', 'how many dishes are ticked', 'the order type'],
  body: ['allergies (always first, never smaller than dish names)', 'notes', 'options', 'course headers', 'VOID, ADD and REMAKE', 'meal deal parts'],
}

function freeze(o) {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v)
  return Object.freeze(o)
}

const switchesOn = list => Object.fromEntries(list.map(s => [s.key, true]))

/** The Standard look: no colour set, every part shown, no bands, no edge. */
export const LOOK_DEFAULTS = freeze({
  v: 1,
  colours: { states: {}, sections: [] },
  head: switchesOn(LOOK_SWITCHES.head),
  body: switchesOn(LOOK_SWITCHES.body),
  course_bands: false,
  type_edge: false,
})

/**
 * Ready-made sets of the 16 state colours (sections and switches are left as
 * they are). Every pair reads 4.5 to 1 or better with the words inkOn() gives
 * (the unit test checks): High contrast's lowest is 6.47, Colour-blind
 * friendly's 5.18, which uses blue where the standard look has green and
 * orange where it has red.
 */
export const LOOK_PRESETS = freeze([
  { key: 'standard', label: 'Standard', hint: 'The kitchen screen\'s own colours.', states: {} },
  {
    key: 'high_contrast', label: 'High contrast', hint: 'Darker rows and tops, for bright kitchens and screens far away.',
    states: {
      todo: '#064e3b', ticked: '#1f2937', upcoming: '#14532d', held: '#3f3f46', voided: '#7f1d1d',
      head: '#065f46', head_new: '#713f12', head_rush: '#9a3412', head_prepared: '#166534', head_checked: '#1e40af',
      timer_warn: '#facc15', timer_late: '#b91c1c', note: '#fef08a', allergy: '#b91c1c',
      option_removed: '#b91c1c', option_added: '#7e22ce',
    },
  },
  {
    key: 'colour_blind', label: 'Colour-blind friendly', hint: 'Blue in place of green and orange in place of red.',
    states: {
      todo: '#1e3a8a', ticked: '#172554', upcoming: '#312e81', held: '#27272a', voided: '#7c2d12',
      head: '#1d4ed8', head_new: '#854d0e', head_rush: '#c2410c', head_prepared: '#0369a1', head_checked: '#6d28d9',
      timer_warn: '#fbbf24', timer_late: '#9a3412', note: '#fde047', allergy: '#c2410c',
      option_removed: '#c2410c', option_added: '#1d4ed8',
    },
  },
])

const HEX = /^#[0-9a-f]{6}$/i
const isHex = v => typeof v === 'string' && HEX.test(v)
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})

/**
 * A look as kept: v 1, the colours through normaliseKitchenColours(), each
 * switch a boolean (else on), course_bands and type_edge booleans (else off),
 * every other key dropped.
 */
export function normaliseKitchenLook(raw) {
  const r = obj(raw)
  const switches = (list, given) => {
    const g = obj(given)
    return Object.fromEntries(list.map(s => [s.key, typeof g[s.key] === 'boolean' ? g[s.key] : true]))
  }
  return {
    v: 1,
    colours: normaliseKitchenColours(r.colours),
    head: switches(LOOK_SWITCHES.head, r.head),
    body: switches(LOOK_SWITCHES.body, r.body),
    course_bands: r.course_bands === true,
    type_edge: r.type_edge === true,
  }
}

/** The look with its state colours replaced by a preset's; sections and switches kept. */
export function applyPreset(look, key) {
  const n = normaliseKitchenLook(look)
  const preset = LOOK_PRESETS.find(p => p.key === key)
  if (!preset) return n
  return { ...n, colours: { states: { ...preset.states }, sections: n.colours.sections } }
}

/**
 * The look as a screen draws it: dish name colours by section id instead of
 * by name ({ [sectionId]: colour }, sectionColoursById()). sections: the
 * venue's menu sections, [{ id, title }].
 */
export function screenLook(look, sections) {
  const n = normaliseKitchenLook(look)
  return { ...n, colours: { states: n.colours.states, sections: sectionColoursById(n.colours, sections) } }
}

const STANDARD = { id: null, name: 'Standard', look: screenLook(LOOK_DEFAULTS, []) }

/**
 * The design a kitchen screen draws: its own pick (deviceSettings.kds_design_id)
 * when the config has it, else the group's default (config.look_default),
 * else the Standard look. A pick of a design that has gone draws the default.
 * Returns { id, name, look } with the look in screen form (screenLook()).
 */
export function lookFor(config, deviceSettings) {
  const looks = obj(config?.looks)
  const pick = deviceSettings?.kds_design_id
  const d = (pick && looks[pick]) || (config?.look_default && looks[config.look_default]) || null
  if (!d || !d.look || typeof d.look !== 'object') return STANDARD
  return { id: d.id ?? null, name: d.name || 'Standard', look: d.look }
}

const ratioText = r => (Math.round(r * 10) / 10).toFixed(1)

/**
 * Warnings for the designer, written out: [{ code, key, ratio, message }].
 * None refuses a save: the allergy and note bands can't read badly (inkOn()),
 * so what is left are colours a person picked as words.
 *   section_name   a section's dish name colour reads under 3 to 1 on the dish row
 *   option         a set option colour reads under 3 to 1 on its white chip
 *   number_hidden  the ticket place number (#1, #2 on the ticket top, the
 *                  bottom bar's buttons) is hidden; the order number in the
 *                  title's badge never is
 */
export function lookProblems(look) {
  const n = normaliseKitchenLook(look)
  const colours = ticketColours(n.colours)
  const out = []
  const row = colours.todo.bg
  for (const s of n.colours.sections) {
    const ratio = contrast(s.colour, row)
    if (ratio < 3) {
      const better = inkOn(row) === '#ffffff' ? 'lighter' : 'darker'
      out.push({
        code: 'section_name', key: s.name, ratio,
        message: `${s.name}: dish names in ${s.colour} read ${ratioText(ratio)} to 1 on the dish row. Pick a ${better} colour.`,
      })
    }
  }
  for (const c of KITCHEN_COLOURS.filter(k => k.words)) {
    const v = colours[c.key]
    if (!v.set) continue
    const ratio = contrast(v.ink, v.bg)
    if (ratio < 3) {
      out.push({
        code: 'option', key: c.key, ratio,
        message: `${c.label}: ${v.ink} reads ${ratioText(ratio)} to 1 on white. Pick a darker colour.`,
      })
    }
  }
  if (!n.head.number) {
    out.push({ code: 'number_hidden', key: 'number', ratio: null, message: 'Ticket place numbers are hidden: cooks match tickets to the numbered buttons by position only.' })
  }
  return out
}

/** A fired course's header band in the course's colour: { bg, ink }, or null when the colour isn't #rrggbb. */
export function courseBand(colour) {
  if (!isHex(colour)) return null
  const bg = colour.toLowerCase()
  return { bg, ink: inkOn(bg) }
}
