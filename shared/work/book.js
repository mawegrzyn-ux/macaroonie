// shared/work/book.js
//
// How we work, read on the phone and on paper (docs/PROCESS_FLOWS.md 4.9 and
// 12, step 2): what a station's own page holds, and what goes in at a step
// with its amount. Steps and times are shared/work/steps.js. The API checks
// and saves with it; the office, the phone, the printed card and Pepper's
// tools read with it.
//
//   PAGE_LIMITS             the most a station's page may hold
//   stationPage(saved)      the page with every field there, whatever was saved
//   pageWritten(page)       whether anyone has written anything on it
//   kitLine(row)            a tool in one line: "Red board: raw meat only"
//   stepsAt(doc, id)        the steps of a process at a station: [{ no, words }]
//   stepsWords(nos)         "step 2", "steps 1, 2 and 5"
//   goesIn(doc, step, lines, names)   what goes in at a step: [{ key, name, amount }]
//   makesWords(recipe)      what the amounts are for: "4 portions", "2 litres"
//   photosOf(doc)           the addresses of its pictures, each once
//
// A station's page: { about, picture, kit: [{ name, note }], always: [words],
// never: [words] }.

import { fmtNum } from '../procurement.js'
import { unitWord } from '../costing.js'
import { allSteps } from './steps.js'

export const PAGE_LIMITS = { about: 600, kit: 30, kitName: 60, kitNote: 120, rules: 20, rule: 200 }

export const stationPage = p => ({ about: p?.about || '', picture: p?.picture || null, kit: (p?.kit || []).map(k => ({ name: k.name, note: k.note || '' })), always: p?.always || [], never: p?.never || [] })
export const pageWritten = p => !!(p?.about || p?.picture || p?.kit?.length || p?.always?.length || p?.never?.length)
export const kitLine = k => k.name + (k.note ? ': ' + k.note : '')

export const stepsAt = (doc, stationId) => allSteps(doc).flatMap((s, i) => (s.station_id === stationId ? [{ no: i + 1, words: s.words }] : []))
const listed = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1))
export const stepsWords = nos => (nos.length === 1 ? 'step ' : 'steps ') + listed(nos)

/** "20 ml", "0.5 litre"; of something counted only the number: "2". */
const amountText = (qty, unit) => fmtNum(qty) + (unit && unit !== 'each' ? ' ' + unitWord(unit) : '')

/**
 * What goes in at a step, in the step's order. The amount is the recipe's
 * (lines: [{ key, qty, unit }]), so it is given only where it can only mean
 * this step: when another step takes the same thing nobody has said how much
 * goes in at which, and `shared` is true instead.
 */
export function goesIn(doc, step, lines, names = {}) {
  return step.takes.map(key => {
    const shared = allSteps(doc).some(s => s.id !== step.id && s.takes.includes(key))
    const amount = shared ? '' : (lines || []).filter(l => l.key === key && l.qty != null).map(l => amountText(l.qty, l.unit)).join(' and ')
    return { key, name: names[key] || 'Something deleted since', amount, shared }
  })
}

/** What the recipe's amounts make, or '' where it doesn't say. */
export function makesWords(recipe) {
  if (!recipe) return ''
  if (recipe.kind === 'prep') return recipe.yield_qty ? amountText(recipe.yield_qty, recipe.yield_unit) : ''
  return recipe.portions ? fmtNum(recipe.portions) + (Number(recipe.portions) === 1 ? ' portion' : ' portions') : ''
}

export const photosOf = doc => [...new Set(allSteps(doc).map(s => s.picture).filter(Boolean))]
