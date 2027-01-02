// src/services/workSaid.js
//
// What a typed method says, read by code: the lengths of time in it, its
// temperatures and its other figures. Pepper's first drafts
// (workDraftAi.js) are held to it, so that a time or a figure of the model's
// own never passes for the kitchen's. Cooks write "1/2 hour", "2½ mins",
// "1h30", "forty-five minutes", "180C"; all of it is read the same way here.
// The cases are in api/test/work-said.test.mjs: add one with every change.
//
//   readMethod(method, more)   the method read once, for every step held to it:
//                            { secs, says(quote), unsaid(words) }, the three below
//   secsSaid(text)           every length of time it can mean, in seconds (a Set):
//                            both ends of a range, "1 hour 30 minutes" only as one
//   saysIt(quote, method)    whether those words stand in the method, whole
//   figuresNotSaid(words, method, more)   the times, temperatures and figures in
//                            `words` that the method doesn't have: a time only as a
//                            time, a temperature only as one. more: names whose
//                            figures count too ("Tortilla 12 inch"). One alone is
//                            no figure: "on one side"

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const alt = list => '(?:' + [...list].sort((a, b) => b.length - a.length).join('|') + ')'
const T = '(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?)'
const re = (body, flags = 'g') => new RegExp(body, flags)

const TENS_ONES = re('\\b(' + alt(Object.keys(TENS)) + ')(?:[- ](' + alt(ONES.slice(1, 10)) + '))?\\b'), FROM_TWO = re('\\b' + alt(ONES.slice(2)) + '\\b')
// "A second pan" is no time.
const ONE_TIME = re('\\b(?:one (?=' + T + '\\b|and a half)|an? (?!sec)(?=' + T + '\\b))'), ONE_RANGE = /\bone (?=(?:more|to|or) )/g, ANOTHER = re('\\banother (?=' + T + '\\b)')
const AND_HALF = re('\\b(\\d+) and a half (?=' + T + '\\b)'), HALF_AFTER = re('\\b(\\d+) (' + T + ') and a half\\b')

/**
 * The text in one plain way of writing: lower case, one space, straight
 * quotes and dashes, every number in figures and every fraction a decimal.
 * "Half an hour" is "30 minutes", "1h30" is "1h 30 minutes".
 */
function plain(text) {
  return String(text ?? '')
    .replace(/[\u02da\u00ba]/g, '\u00b0').replace(/(\d)\s*([\u00bc-\u00be\u2150-\u215e])/g, '$1 $2').normalize('NFKC').toLowerCase()
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/\u2044/g, '/').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, '\'').replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ')
    // Number words.
    .replace(TENS_ONES, (_, tens, one) => TENS[tens] + (one ? ONES.indexOf(one) : 0)).replace(FROM_TWO, w => ONES.indexOf(w))
    .replace(/\b(?:an?|one|(\d+)) hundred(?: (?:and )?(\d{1,2}))?\b/g, (_, n, rest) => (Number(n) || 1) * 100 + (Number(rest) || 0))
    .replace(/\b(?:a )?half[- ]dozen\b/g, '6').replace(/\b(?:(?:a|one) )?dozen\b/g, '12').replace(/\b(?:a )?couple(?: of)?\b/g, '2')
    // Fractions, then parts of an hour and any other half.
    .replace(/(?<![\d./])(?:(\d+) )?(\d)\/([2348])(?![\d/])(?: an? (?=hour))?/g, (all, n, a, b) => (Number(a) < Number(b) ? String(Math.round((Number(n || 0) + a / b) * 1000) / 1000) + (/ an? $/.test(all) ? ' ' : '') : all))
    .replace(/\b(?:3|three)[- ]quarters? of an? hour\b/g, '45 minutes').replace(/\b(?:(?:a|one) )?quarter[- ](?:of an? )?hour\b/g, '15 minutes').replace(/\b(?:a )?half[- ](?:an? )?hour\b/g, '30 minutes').replace(/\bhalf a minute\b/g, '30 seconds')
    .replace(ONE_TIME, '1 ').replace(ONE_RANGE, '1 ').replace(ANOTHER, 'another 1 ')
    .replace(AND_HALF, '$1.5 ').replace(HALF_AFTER, '$1.5 $2')
    // 1,000 is a thousand, 1,5 one and a half.
    .replace(/(?<![\d,.])(\d{1,3}),(\d{3})(?![\d,])/g, '$1$2').replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2')
    // 1:30 hours, 1h30, 1hr30min, 4 mins 30.
    .replace(/\b(\d{1,2}):([0-5]\d) ?(?:hours?|hrs?|h)\b/g, '$1 hours $2 minutes')
    .replace(/(\d ?(?:hours?|hrs?|h)) ?([0-5]?\d)(?![\d.:/]| ?(?:[a-z\u00b0%]))/g, '$1 $2 minutes').replace(/(\d ?(?:minutes?|mins?)) ([0-5]?\d)(?![\d.:/]| ?(?:[a-z\u00b0%]))/g, '$1 $2 seconds')
    .replace(/(\d ?(?:hrs?|h|mins?|m))(?=\d)/g, '$1 ')
    .trim()
}

// ── Times ─────────────────────────────────────────────────

const UNIT = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }
const N = '(\\d+(?:\\.\\d+)?|\\.\\d+)'
const TIME = re('(?<![\\d./])' + N + '(?: ?(?:-|to|or|and) ?' + N + ')?(?:[ -]?|(?: (?:more|further|extra|full|good|long|or so)) )(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|days?|weeks?)(?![a-z\\u00df-\\u00ff])')
const BOTH_SIDES = /^ (?:(?:on|for) )?(?:per|a|each|either|both) sides?\b/

/** The times in a plain text, in order: [{ from, to, secs: what it can mean }]. What is written as hours and minutes is one. */
function timesIn(text) {
  const out = []
  for (const m of text.matchAll(TIME)) {
    const [all, a, b, unit] = m, per = UNIT[unit[0]], from = m.index, to = from + all.length, before = out.at(-1)
    const secs = [a, b].filter(Boolean).map(x => Number(x) * per)
    if (before && !b && before.single && per < before.per && /^,? ?(?:and )?$/.test(text.slice(before.to, from))) {
      Object.assign(before, { to, per, secs: [before.secs[0] + secs[0]] })
      continue
    }
    // 2 x 5 minutes is five, and ten in all; 3 minutes a side is three, and six.
    const times = /(\d+) ?x ?$/.exec(text.slice(0, from))
    if (times && !b) secs.push(secs[0] * Number(times[1]))
    if (BOTH_SIDES.test(text.slice(to))) secs.push(...secs.map(x => x * 2))
    out.push({ from, to, per, single: !b, secs })
  }
  for (const m of text.matchAll(/(?<![\d:])(\d{1,3}):([0-5]\d)(?![\d:])/g)) out.push({ from: m.index, to: m.index + m[0].length, secs: [Number(m[1]) * 60 + Number(m[2])] })
  return out.map(t => ({ ...t, secs: t.secs.map(Math.round) }))
}
export const secsSaid = text => new Set(timesIn(plain(text)).flatMap(t => t.secs))

// ── Temperatures ──────────────────────────────────────────

const TEMP = re('(?<![\\d./])' + N + '(?: ?(?:-|to|or|and) ?' + N + ')? ?(?:\\u00b0 ?([cf])?(?![a-z])|(?:degrees?|deg)\\b(?: ?(c|f|celsius|centigrade|fahrenheit)\\b)?|([cf])\\b)')
// "Fry at 180": a figure as high as that after at, to or above is a temperature, unless it counts something.
const BARE_TEMP = /\b(?:at|to|above|below|over|under|reach(?:es)?) -?(\d{2,3})(?![\d/:%]|[.,]\d|[a-z]| (?:g|kg|ml|cl|l|cm|mm|oz|lbs?|inch(?:es)?|grams?|litres?|pieces?|portions?|slices?|balls?|times?)\b)/g

function tempsIn(text) {
  const out = []
  for (const m of text.matchAll(TEMP)) {
    const unit = (m[3] || m[4] || m[5] || '')[0] || '', values = [m[1], m[2]].filter(Boolean).map(Number)
    if (m[5] && values[0] < 20) continue   // 2 c flour
    out.push({ from: m.index, to: m.index + m[0].length, unit, values })
  }
  for (const m of text.matchAll(BARE_TEMP)) {
    const value = Number(m[1]), from = m.index + m[0].length - m[1].length
    if (value >= 40 && !out.some(t => from >= t.from && from < t.to)) out.push({ from, to: from + m[1].length, unit: '', values: [value] })
  }
  return out
}

// ── Held to the method ────────────────────────────────────

const EDGES = /^[\s"'.,;:(]+|[\s"'.,;:)]+$/g
const numbersIn = text => (text.match(/(?<![\d.])(?:\d+(?:\.\d+)?|\.\d+)(?!\d|st\b|nd\b|rd\b|th\b)/g) || []).map(Number)
/** The text with these stretches taken out. */
const without = (text, spans) => [...spans].sort((a, b) => b.from - a.from).reduce((t, s) => t.slice(0, s.from) + ' , ' + t.slice(s.to), text)

export function readMethod(method, more = '') {
  const text = plain(method), source = plain(method + '\n' + more)
  const known = new Set(timesIn(source).flatMap(t => t.secs)), warm = tempsIn(source), has = new Set(numbersIn(source))
  return {
    secs: new Set(timesIn(text).flatMap(t => t.secs)),
    /** Whether these words stand in the method, whole: "5 minutes" isn't in "25 minutes". Words left out with "..." may be. */
    says: quote => {
      const pieces = plain(quote).split(/\.{3,}/).map(p => p.replace(EDGES, '')).filter(Boolean)
      return pieces.length > 0 && pieces.every(p => re('(?<![a-z\\d/]|\\d[.,])' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z\\d])', '').test(text))
    },
    unsaid: words => {
      const said = plain(words), times = timesIn(said), temps = tempsIn(said).filter(t => !times.some(x => t.from >= x.from && t.from < x.to)), out = []
      for (const t of times) if (!t.secs.slice(0, t.single === false ? 2 : 1).every(x => known.has(x))) out.push(said.slice(t.from, t.to))
      for (const t of temps) if (!t.values.every(v => warm.some(w => w.values.includes(v) && (!w.unit || !t.unit || w.unit === t.unit)))) out.push(said.slice(t.from, t.to))
      for (const x of numbersIn(without(said, [...times, ...temps]))) if (x !== 1 && !has.has(x)) out.push(String(x))
      return [...new Set(out.map(x => x.trim()))]
    },
  }
}
export const saysIt = (quote, method) => readMethod(method).says(quote)
export const figuresNotSaid = (words, method, more) => readMethod(method, more).unsaid(words)
