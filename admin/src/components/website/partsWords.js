// The Website page's parts: their rules and words, with no React in them
// (api/test/website-parts-words.test.mjs). Relative imports only.

import { typedLink, webLink } from '../../../../shared/links.js'
import { mapsEmbedSrc } from '../../../../shared/placeBlocks.js'

const list = (a, and = 'and') => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + and + ' ' + a[a.length - 1])

// ── What was typed and not saved ─────────────────────────────

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Whether a part holds something not saved. */
export const draftDirty = ({ value, base }) =>
  [...new Set([...Object.keys(value), ...Object.keys(base)])].some(k => !same(value[k], base[k]))

/**
 * A part when a fresh copy of what is saved comes in (its own save, or
 * someone else's): a box nobody touched takes the new value, one that was
 * typed in keeps what was typed. `value` is what is on screen, `base` what it
 * started from.
 */
export function settleDraft({ value, base }, saved) {
  const next = {}
  for (const k of new Set([...Object.keys(saved), ...Object.keys(value)])) {
    const v = same(value[k], base[k]) ? saved[k] : value[k]
    if (v !== undefined) next[k] = v
  }
  return { value: next, base: saved }
}

// ── Links ────────────────────────────────────────────────────

/** A web address as it is saved, https:// put in front of a bare one, or null (shared/links.js). */
export const webAddress = v => webLink(typedLink(v, { mail: false, paths: false }))

export const SOCIAL_PLATFORMS = [
  { key: 'instagram', label: 'Instagram', placeholder: 'instagram.com/yourname' },
  { key: 'facebook', label: 'Facebook', placeholder: 'facebook.com/yourpage' },
  { key: 'x', label: 'X', placeholder: 'x.com/yourname' },
  { key: 'tiktok', label: 'TikTok', placeholder: 'tiktok.com/@yourname' },
  { key: 'youtube', label: 'YouTube', placeholder: 'youtube.com/@yourname' },
]

/** Why the social pages can't be saved, or null. */
export function socialProblem(links) {
  const bad = SOCIAL_PLATFORMS.filter(p => String(links?.[p.key] ?? '').trim() && !webAddress(links[p.key]))
  if (!bad.length) return null
  return list(bad.map(p => p.label)) + (bad.length === 1 ? ' needs' : ' need') + ' a web address, such as ' + bad[0].placeholder + '.'
}

/** Why the widget's buttons after a booking can't be saved, or null: a button without words or a link would be left out without a word. */
export function buttonsProblem(buttons) {
  const i = (buttons || []).findIndex(b => !String(b.label ?? '').trim() || !String(b.url ?? '').trim())
  return i < 0 ? null : 'Button ' + (i + 1) + ' after booking needs words and a link.'
}

// ── Find us ──────────────────────────────────────────────────

/** Why what was pasted for the map won't show one, or null. An iframe tag from Google Maps is fine: its address is taken out. */
export function mapProblem(raw) {
  if (!String(raw ?? '').trim()) return null
  const src = mapsEmbedSrc(raw)
  if (!src) return "That isn't a map. In Google Maps, tap Share, then Embed a map, then Copy HTML, and paste it here."
  // A link to the map, not the map: Google won't draw it inside another page. A My Maps one (/maps/d/embed) it does.
  if (/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl|(www\.)?google\.[a-z.]+\/maps(?!\/(d\/(u\/\d+\/)?)?embed)|maps\.google\.)/i.test(src) && !/[?&]output=embed/i.test(src)) {
    return 'That is a link to the map, not the map itself. In Google Maps, tap Share, then Embed a map, then Copy HTML.'
  }
  return null
}

/** Why an exact spot can't be saved, or null. Both numbers or neither. */
export function spotProblem(lat, lng) {
  const empty = v => v === null || v === undefined || v === ''
  if (empty(lat) && empty(lng)) return null
  if (empty(lat) || empty(lng)) return 'The exact spot needs both numbers, or neither.'
  const ok = (v, max) => Number.isFinite(Number(v)) && Math.abs(Number(v)) <= max
  return ok(lat, 90) && ok(lng, 180) ? null : 'The exact spot is two numbers, such as 51.8113 and -0.0290.'
}

/** A venue's address in one line. */
export const addressLine = c => [c.address_line1, c.address_line2, c.city, c.postcode].map(x => String(x ?? '').trim()).filter(Boolean).join(', ')

// ── The notice across the site ───────────────────────────────

export const NOTICE_KINDS = [{ value: 'info', label: 'News' }, { value: 'warn', label: 'A change' }, { value: 'alert', label: 'Urgent' }]

/** Why the notice can't be saved, or null: switched on with no words, guests would see nothing. */
export const noticeProblem = v => (v.banner_enabled && !String(v.banner_text ?? '').trim() ? 'Write what the notice says, or switch it off.' : null)

// ── Opening hours ────────────────────────────────────────────

export const WEEK = [
  { day: 1, name: 'Monday' }, { day: 2, name: 'Tuesday' }, { day: 3, name: 'Wednesday' }, { day: 4, name: 'Thursday' },
  { day: 5, name: 'Friday' }, { day: 6, name: 'Saturday' }, { day: 0, name: 'Sunday' },
]
const hhmm = t => String(t ?? '').slice(0, 5)
const sitting = r => ({ opens_at: hhmm(r?.opens_at), closes_at: hhmm(r?.closes_at), label: r?.label || '' })

/** The week a person fills in, from the rows as they are kept: { day: { closed, sittings: [{ opens_at, closes_at, label }] } }. */
export function weekOf(rows) {
  const week = {}
  for (const { day } of WEEK) {
    const mine = (rows || []).filter(r => Number(r.day_of_week) === day)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    const open = mine.filter(r => !r.is_closed)
    week[day] = { closed: !open.length, sittings: (open.length ? open : mine.length ? mine.slice(0, 1) : [null]).map(sitting) }
  }
  return week
}

/** The rows to save for a week: every day has one at least, a closed day exactly one. */
export function hoursRows(week) {
  return WEEK.flatMap(({ day }) => {
    const { closed, sittings } = week[day]
    return (closed ? sittings.slice(0, 1) : sittings).map((s, i) => ({
      day_of_week: day,
      opens_at: closed ? null : s.opens_at || null,
      closes_at: closed ? null : s.closes_at || null,
      is_closed: closed,
      label: s.label.trim() || null,
      sort_order: i,
    }))
  })
}

/** A day opened again after Closed: times to start from where it has none. */
export const openDay = d => ({ closed: false, sittings: d.sittings.map((s, i) => (s.opens_at || s.closes_at || i ? s : { ...s, opens_at: '12:00', closes_at: '22:00' })) })

/** One more sitting on a day, the evening's times to start from. */
export const addSitting = d => ({ closed: false, sittings: [...d.sittings, { opens_at: '17:00', closes_at: '22:00', label: '' }] })

/** Why a week can't be saved, or null: guests would read a time with nothing beside it. */
export function hoursProblem(week) {
  for (const { day, name } of WEEK) {
    if (week[day].closed) continue
    for (const s of week[day].sittings) {
      if (!s.opens_at || !s.closes_at) return name + ' needs an opening and a closing time, or tick Closed.'
      if (s.opens_at === s.closes_at) return name + ' opens and closes at the same time.'
    }
  }
  return null
}

/** A day as guests read it: "12:00 to 15:00 (Lunch), 17:00 to 22:00", or Closed. */
export function dayWords({ closed, sittings }) {
  if (closed) return 'Closed'
  return sittings.map(s => s.opens_at + ' to ' + s.closes_at + (s.label ? ' (' + s.label + ')' : '')).join(', ')
}

// ── Allergens ────────────────────────────────────────────────

/** The names a dish's allergens are kept and shown under in the website's own table. */
export const TABLE_ALLERGENS = [
  'gluten', 'dairy', 'egg', 'soy', 'peanut', 'tree nut', 'fish', 'shellfish', 'sesame', 'mustard', 'celery', 'sulphites', 'lupin', 'molluscs',
]

/** What a dish in the table contains, in words. */
export const containsWords = row => (row.allergens?.length ? 'Contains ' + list(row.allergens) : 'No allergens ticked')

// ── Terms, privacy and cookies ───────────────────────────────

const LEGAL_NAMES = { terms: 'Terms', privacy: 'Privacy', cookies: 'Cookies' }

/** The button that makes the legal pages there aren't yet, or null: "Make the 3 pages", "Make the Privacy page". */
export function makePagesWords(missing, all = 3) {
  if (!missing.length) return null
  if (missing.length === all) return 'Make the ' + all + ' pages'
  return 'Make the ' + list(missing.map(s => LEGAL_NAMES[s] || s)) + (missing.length === 1 ? ' page' : ' pages')
}
