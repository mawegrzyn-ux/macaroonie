// The Reports pages in words, and how a report is found by what somebody
// wants to know. Relative imports only: api/test reads this file.

import { searchTerms, searchWords, wordForms } from '../../../../shared/navSearch.js'

const count = (n, one, many = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
export const capital = s => (s ? s[0].toUpperCase() + s.slice(1) : s)

// ── The list ─────────────────────────────────────────────────

/** The sentence under Reports. data: GET /reports. */
export function reportsSentence(data) {
  const saved = data.reports || [], starters = data.starters || []
  const all = [...saved, ...starters]
  if (!all.length) return 'No reports yet.'
  const mine = saved.filter(r => r.mine).length
  const parts = [
    [mine, 'of your own'], [saved.length - mine, 'from your team'], [starters.length, 'that ' + (starters.length === 1 ? 'comes' : 'come') + ' with Macaroonie'],
  ].filter(([n]) => n)
  const shut = all.filter(r => !r.runs).length
  return count(all.length, 'report') + (parts.length === 1 ? ' ' + parts[0][1] : ': ' + list(parts.map(([n, what]) => n + ' ' + what))) + '.'
    + (shut ? ' ' + shut + (shut === 1 ? ' needs' : ' need') + ' access your role doesn\'t have.' : '')
}

/**
 * Who can open a saved report. Someone with Manage sees other people's
 * private reports too: those aren't "only you".
 */
export function sharedWords(r) {
  if (r.is_starter) return 'offered to the team'
  if (r.shared === 'private') return r.mine ? 'only you can open it' : 'not shared'
  return r.shared === 'roles' ? 'shared with some roles' : 'shared with everyone'
}

/** The small line under a report in the list: where it belongs, whose it is, who can open it. '' for nothing to say. */
export function reportLine(r, areaName) {
  const saved = r.kind === 'saved'
  return capital([
    areaName,
    r.report_kind === 'page' && 'several reports on one page',
    saved && !r.mine && r.owner_email && 'by ' + r.owner_email,
    saved && (r.mine || r.can_share) && sharedWords(r),
  ].filter(Boolean).join(', '))
}

/** What a report asks for that the person's role hasn't. */
export const needsWords = r => (r.needs ? 'Needs ' + r.needs : 'Not open to your role')

/** The parts of the business the reports are about: [{ key, label, count, examples, shut }], only those with a report. */
export function areasShown(areas, reports) {
  return (areas || []).map(a => {
    const own = reports.filter(r => r.area === a.key)
    const open = own.filter(r => r.runs)
    return { key: a.key, label: a.label, count: own.length, shut: open.length === 0, examples: (open.length ? open : own).slice(0, 3).map(r => r.name).join(', ') }
  }).filter(a => a.count > 0)
}

// ── Finding one ──────────────────────────────────────────────

// Words people use for what a report calls something else.
const SAME = {
  takings: ['sales'], revenue: ['sales'], turnover: ['sales'], sold: ['sales'], sell: ['sales'], earned: ['sales'], income: ['sales'],
  best: ['dish', 'dishes'], seller: ['dish', 'dishes'], bestseller: ['dish', 'dishes'], popular: ['dish', 'dishes'], selling: ['dish', 'dishes'],
  product: ['dish', 'item'], food: ['dish'], category: ['section'],
  busy: ['guests', 'hour'], busiest: ['guests', 'hour'], quiet: ['guests', 'hour'], quietest: ['guests', 'hour'],
  cover: ['guests'], reservation: ['bookings'], customer: ['guests'], head: ['guest'], guest: ['customers', 'members'], noshow: ['shows'],
  waiter: ['server'], waitress: ['server'], staff: ['person', 'server', 'rota'], team: ['person', 'server'], employee: ['person'], worked: ['hours'], shift: ['hours', 'rota'],
  wage: ['pay', 'labour'], salary: ['pay'], payroll: ['pay'], leave: ['off'], overtime: ['hours'],
  bill: ['check'], cheque: ['check'], tab: ['check'], paid: ['payments', 'payment'], card: ['tender', 'payment'], cash: ['tender'], gratuity: ['tips'], tax: ['vat'],
  cost: ['pay', 'labour', 'spend'], bought: ['spend'], buy: ['spend'], owed: ['outstanding', 'owes'], increase: ['changes'], discount: ['comps'], reduction: ['discounts'],
  deliveroo: ['channel', 'online'], login: ['sign'], logged: ['sign'],
  bin: ['waste'], binned: ['waste'], thrown: ['waste'], wastage: ['waste'], wasted: ['waste'],
  temperature: ['fridge', 'readings'], hygiene: ['safety'], stocktake: ['count'],
  complaint: ['reviews', 'remakes'], feedback: ['reviews'], comp: ['discounts'], till: ['tills'],
}
// Questions whose words are nothing like the report's name, each as the words of the report that answers it.
const ASKED = [
  [/no[\s-]?show/gi, 'noshow'],
  [/how (did|are|is) (we|it|i|things) (do|doing|go|going)\b/gi, 'sales'],
  [/(take|taken|took|taking|knock|knocked) (money |anything |something )?off( the)?( bills?| checks?)?\b/gi, 'discounts'],
  [/(throw|threw|thrown|throwing) (it |them |food )?(away|out)\b/gi, 'waste'],
  [/food (waste|wastage)\b/gi, 'waste'],
  [/how (did|do|have) (people|they|guests|customers) (pay|paid)\b/gi, 'payments tender'],
  [/(how much|what) (did|do|have|has) (we|i|they|it) (take|taken|make|made|earn|earned|bring in|brought in)\b/gi, 'sales'],
  [/days? of the week/gi, 'weekday'],
  [/who (has )?worked/gi, 'person worked'],
  [/(\b(dish(es)?|items?|products?|food) )?\b(sold|sells?|selling) (the )?best\b/gi, 'sales dish'],
  [/\b((best|top)[\s-]?sell(ers?|ing)|(most )?popular)\b( (dish(es)?|items?|products?|food)\b)?/gi, 'sales dish'],
  [/\b(sick(ness)?|ill(ness)?|holidays?|(on|annual|sick) leave|absen(t|ce|ces))\b/gi, 'time off'],
  [/cancelled (table )?bookings?|bookings? (were |was |got )?cancelled/gi, 'cancellations bookings'],
]
// Words about when: the dates are picked once a report is open.
const WHEN = new Set(['today', 'tonight', 'yesterday', 'tomorrow', 'last', 'week', 'weekend', 'weekly', 'month', 'monthly', 'year', 'yearly', 'daily', 'far', 'now', 'recent',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'])
// Words that say nothing about which report.
const FILLER = new Set(['report', 'reports', 'did', 'much', 'many', 'most', 'us', 'have', 'has', 'had', 'was', 'were', 'been', 'each', 'per', 'any', 'all', 'when', 'please', 'tell', 'me', 'give', 'list', 'about', 'not', 'no'])

const termsOf = q => {
  const asked = ASKED.reduce((words, [question, answer]) => words.replace(question, answer), String(q || ''))
  const all = searchTerms(asked)
  const kept = all.filter(w => !FILLER.has(w))
  return kept.length ? kept : all
}

// How a word meets a list of words: 1 as typed (a word may go on), 0.8 in another form, 0.5 by what a report calls it.
function meets(term, words) {
  if (words.some(w => w.startsWith(term))) return 1
  const forms = wordForms(term)
  if (words.some(w => wordForms(w).some(f => forms.includes(f)))) return 0.8
  return forms.some(f => (Object.hasOwn(SAME, f) ? SAME[f] : []).some(s => words.includes(s))) ? 0.5 : 0
}

/**
 * The reports a few words are about, best first: { found, near, when }.
 * A word in a report's name counts most, then its area and tags, then its
 * description. Every word has to be there; when no report has them all,
 * `near` says these come closest (they have the most of them). When the words
 * are only in descriptions, the reports with one in their name go before
 * those. `when`: the words spoke of a day or a week, which is picked on the
 * report itself.
 */
export function findReports(reports, q, areaNames = {}) {
  const said = byWords(reports, q, areaNames)
  // A name typed as it is written, in any alphabet, before what its words may ask for: somebody's own "Best
  // sellers" is that report, whatever else answers the question.
  const typed = asWritten(q)
  if (!typed) return said
  const named = reports.filter(r => holdsWritten(asWritten(r.name), typed))
  if (!named.length) return said
  const whole = named.filter(r => asWritten(r.name) === typed)
  const others = said.near ? [] : said.found
  const first = [...whole, ...named.filter(r => !whole.includes(r) && !others.includes(r))]
  return { found: [...first, ...others.filter(r => !first.includes(r))], near: false, when: said.when && !said.near }
}

const asWritten = s => String(s || '').normalize('NFKC').toLowerCase().replace(/['\u2019]/g, '').replace(/[\s-]+/g, ' ').trim()
/** Does a name hold what was typed: from the start of a word, or anywhere in writing that has no spaces between words (Thai). */
const holdsWritten = (name, typed) => (' ' + name).includes(' ' + typed) || (/[^\u0000-\u024f]/.test(typed) && name.includes(typed))

function byWords(reports, q, areaNames) {
  const terms = termsOf(q)
  if (!terms.length) return { found: [], near: false, when: false }
  const named = searchWords(q).join(' ')
  const rows = reports.map((r, i) => ({
    r, i, name: searchWords(r.name),
    area: searchWords([areaNames[r.area], ...(r.tags || [])].filter(Boolean).join(' ')), about: searchWords(r.description),
  }))
  const score = (row, t) => {
    const n = meets(t, row.name)
    if (n) return 4 * n
    if (WHEN.has(t)) return 0   // "last week" is about the name or about the dates, never the description
    const a = meets(t, row.area)
    return a ? 2 * a : meets(t, row.about)
  }
  const ranked = (wanted, needed) => rows
    .map(row => {
      const s = wanted.map(t => score(row, t))
      // Among names that hold the words, the one that says least else, and that starts with them.
      const whole = row.name.filter(w => wanted.some(t => w.startsWith(t))).length / (row.name.length || 1) + (row.name[0]?.startsWith(wanted[0]) ? 0.5 : 0)
      return { row, named: wanted.some((t, i) => s[i] >= 2), hits: s.filter(Boolean).length, sum: s.reduce((x, y) => x + y, 0) + whole + (row.name.join(' ') === named ? 100 : 0) }
    })
    .filter(x => x.hits >= needed)
    .sort((a, b) => b.hits - a.hits || b.sum - a.sum || (b.row.r.starred ? 1 : 0) - (a.row.r.starred ? 1 : 0) || (b.row.r.runs ? 1 : 0) - (a.row.r.runs ? 1 : 0) || a.row.i - b.row.i)
  const when = terms.some(t => WHEN.has(t))
  const what = terms.filter(t => !WHEN.has(t))
  // Every word, but only in descriptions: a report named after one of them is likelier the one.
  const withNamed = (rows, wanted) => {
    if (rows.some(x => x.named)) return rows
    const some = ranked(wanted, 1).filter(x => x.named)
    return [...some.filter(x => x.hits === some[0].hits), ...rows]
  }
  const full = ranked(terms, terms.length)
  if (full.length) return { found: withNamed(full, terms).map(x => x.row.r), near: false, when: false }
  if (when && what.length) {
    const less = ranked(what, what.length)
    if (less.length) return { found: withNamed(less, what).map(x => x.row.r), near: false, when: true }
  }
  const some = ranked(what.length ? what : terms, 1)
  const top = some[0]?.hits
  return { found: some.filter(x => x.hits === top).map(x => x.row.r), near: some.length > 0, when: when && what.length > 0 }
}

/** What the search came to, in a sentence. */
export function foundSentence({ found, near, when }, q) {
  if (!found.length) return 'No report is about “' + q.trim() + '”.'
  return (near ? 'No report has all of those words. ' + (found.length === 1 ? 'This one comes' : 'These come') + ' closest.' : count(found.length, 'report') + (found.length > 1 ? ', closest first.' : '.'))
    + (when ? ' You pick the dates when it is open.' : '')
}

// ── One report ───────────────────────────────────────────────

/** Whose the report is, who can open it (for those who can change that), and what somebody can do about changing it. */
export function whoseSentence(report, { canCustomise = false } = {}) {
  const by = report.mine ? 'you' : report.owner_email || 'someone in your team'
  const open = report.kind !== 'starter' && report.shared && (report.mine || report.can_share) ? ' ' + capital(sharedWords(report)) + '.' : ''
  if (report.report_kind === 'page') return 'Several reports on one page, put together by ' + by + '.' + open
  return (report.kind === 'starter' ? 'Starter report.' : report.mine ? 'Your own report.' : 'Made by ' + by + '.') + open
    + (canCustomise ? ' Customise makes your own from it.' : '')
}

const clock = iso => {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''
}

/** Under a result's period: how many rows, when they were read, what they are compared with. */
export function resultLine(result) {
  const meta = result.meta || {}
  const rows = meta.row_count ?? result.rows?.length ?? 0
  const at = clock(meta.cached_at || meta.generated_at)
  return count(rows, 'row') + (at ? ', read at ' + at : '') + '.' + (meta.compare?.text ? ' Compared with ' + meta.compare.text + '.' : '')
}

/** The three kinds of file, the most used first: what each is for. */
export const FILES = [
  { format: 'xlsx', label: 'Excel', hint: 'To sort, add up or chart it yourself.', keep: 'Keep an Excel file' },
  { format: 'pdf', label: 'PDF', hint: 'Laid out as it prints, to send or file.', keep: 'Keep a PDF' },
  { format: 'csv', label: 'CSV', hint: 'Plain rows, for another program to read.', keep: 'Keep a CSV file' },
]
