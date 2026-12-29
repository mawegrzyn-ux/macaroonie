// shared/delivery.js
//
// Delivery for online ordering (migration 433): which postcodes a venue
// delivers to, what each area costs and its least order. One rule for the
// server (services/orderSvc.js), the guest ordering page (served at
// /order-api/delivery.js) and Ordering setup.
//
// An area is { id, name, postcodes: [...], fee_pence, min_order_pence }.
// min_order_pence null = the venue's own minimum order. A postcode in an
// area is one of:
//   SG12       a district: every postcode that starts SG12
//   SG12 7     a sector: SG12 7AB, SG12 7ZZ and so on
//   SG12 7AB   one whole postcode
// The first part is always compared whole, so SG1 never takes in SG12. A
// district with no letter at its end takes in the ones with one (W1 takes in
// W1D), as people mean it. The closest match wins, so one street can cost
// more (or less) than the district round it.
//
// The shape is checked and the area looked up; whether the postcode really
// exists isn't (docs/claude/outstanding/ordering.md). No imports: the guest
// page loads this file by itself.

export const MAX_AREAS = 40
export const MAX_POSTCODES = 200

const OUT = '[A-Z]{1,2}[0-9][A-Z0-9]?'
const FULL = new RegExp('^(' + OUT + ')([0-9][A-Z]{2})$')
const SECTOR = new RegExp('^(' + OUT + ') ([0-9])$')
const DISTRICT = new RegExp('^' + OUT + '$')

const tidy = v => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()

/** A whole postcode as it is written ("sg127ab" gives "SG12 7AB"), or null. */
export function fullPostcode(text) {
  const m = FULL.exec(tidy(text).replace(/ /g, ''))
  return m ? m[1] + ' ' + m[2] : null
}

/**
 * One postcode of an area, as it is kept: "SG12", "SG12 7" or "SG12 7AB".
 * { postcode } or { problem }. SG127 (no space) can only be SG12 7.
 */
export function areaPostcode(text) {
  const t = tidy(text)
  if (!t) return { problem: 'Type a postcode.' }
  const full = fullPostcode(t)
  if (full) return { postcode: full }
  if (SECTOR.test(t) || DISTRICT.test(t)) return { postcode: t }
  const run = /^([A-Z]{1,2}[0-9]{2})([0-9])$/.exec(t)
  if (run) return { postcode: run[1] + ' ' + run[2] }
  if (/^[A-Z]{1,2}$/.test(t)) return { problem: t + ' is too wide: add its number, like ' + t + '1.' }
  return { problem: t + " isn't a postcode or the start of one." }
}

/**
 * Postcodes typed or pasted in one box: commas, new lines or spaces between
 * them, never a range. { postcodes: [each once, as typed in order], problems: [text] }.
 */
export function readPostcodes(text) {
  const postcodes = []
  const problems = []
  for (const chunk of String(text ?? '').split(/[,;\n\r]+/)) {
    // SG12-SG14 or SG1-3: read as two postcodes it would leave some out.
    if (/[A-Z0-9]\s*[-\u2010-\u2015]\s*[A-Z0-9]/i.test(chunk)) {
      problems.push(chunk.trim().toUpperCase() + ': type each one, with commas between them.')
      continue
    }
    const words = tidy(chunk).split(' ').filter(Boolean)
    for (let i = 0; i < words.length; i++) {
      let word = words[i]
      // "SG12 7" and "SG12 7AB" are one postcode; "SG12 SG13" is two.
      if (words[i + 1] && /^[0-9][A-Z]{0,2}$/.test(words[i + 1])) word += ' ' + words[++i]
      const r = areaPostcode(word)
      if (r.problem) problems.push(r.problem)
      else if (!postcodes.includes(r.postcode)) postcodes.push(r.postcode)
    }
  }
  return { postcodes, problems }
}

/** How closely an area's postcode fits a whole one: 4 the postcode, 3 its sector, 2 its district, 1 the district without its letter, 0 not at all. */
function fits(entry, postcode) {
  const [out, inn] = postcode.split(' ')
  if (entry === postcode) return 4
  if (entry === out + ' ' + inn[0]) return 3
  if (entry === out) return 2
  return /[A-Z]$/.test(out) && entry === out.slice(0, -1) ? 1 : 0
}

/** The area a whole postcode is in (the closest match), or null. */
export function areaFor(areas, postcode) {
  const p = fullPostcode(postcode)
  if (!p) return null
  let best = null
  let score = 0
  for (const a of areas || []) {
    for (const entry of a.postcodes || []) {
      const s = fits(entry, p)
      if (s > score) { score = s; best = a }
    }
  }
  return best
}

/** What an area is called: its name, else its postcodes. */
export function areaName(area) {
  if (!area) return ''
  if (area.name) return area.name
  const list = area.postcodes || []
  return list.length > 4 ? list.slice(0, 3).join(', ') + ' and ' + (list.length - 3) + ' more' : list.join(', ')
}

/** The least order for an area: its own, else the venue's. */
export const areaMinimum = (area, venueMinimum = 0) => (area?.min_order_pence == null ? Number(venueMinimum) || 0 : Number(area.min_order_pence) || 0)

/**
 * A postcode a guest typed: { ok: true, postcode, area } or { ok: false,
 * code: 'empty' | 'postcode' | 'outside', error } in words for the guest.
 */
export function checkPostcode(areas, text) {
  if (!tidy(text)) return { ok: false, code: 'empty', error: 'Type your postcode' }
  const postcode = fullPostcode(text)
  if (!postcode) return { ok: false, code: 'postcode', error: 'Type your whole postcode, like SG12 9DP' }
  const area = areaFor(areas, postcode)
  if (!area) return { ok: false, code: 'outside', error: "Sorry, we don't deliver to " + postcode }
  return { ok: true, postcode, area }
}

/**
 * What a save of the areas would be refused for: { index, text } naming the
 * area, or null. The same postcode in two areas would leave the charge to
 * chance; a wider and a closer one (SG12 and SG12 7) are fine.
 */
export function areasProblem(areas) {
  const seen = new Map()
  for (const [index, a] of (areas || []).entries()) {
    const list = a.postcodes || []
    const named = a.name || 'Area ' + (index + 1)
    if (!list.length) return { index, text: named + ' has no postcodes.' }
    for (const p of list) {
      const r = areaPostcode(p)
      if (r.problem || r.postcode !== p) return { index, text: named + ': ' + (r.problem || p + ' is written ' + r.postcode + '.') }
      if (seen.has(p) && seen.get(p) !== index) return { index, text: p + ' is in two areas: keep it in one.' }
      seen.set(p, index)
    }
  }
  return null
}

/** An address on one line: "1 High Street, Flat 2, Ware, SG12 9DP". */
export const addressLine = d => (d ? [d.line1, d.line2, d.town, d.postcode].map(x => String(x ?? '').trim()).filter(Boolean).join(', ') : '')

/** Minutes on the road kept on an order when it was placed (0 for a collection): the kitchen has it ready that long before its time. */
export const travelOf = order => (order?.fulfilment === 'delivery' ? Number(order.delivery?.travel_mins) || 0 : 0)
