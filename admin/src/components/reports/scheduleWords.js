// Reports that email themselves, and what was run before, in words. Relative
// imports only: api/test reads this file.

import { conditionText, normaliseCondition, normaliseDelivery, normaliseTiming, timingText } from '../../../../shared/reports/schedule.js'

const count = (n, one, many = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const lowerFirst = s => (s ? s[0].toLowerCase() + s.slice(1) : '')

// ── When ─────────────────────────────────────────────────────

export const browserZone = (() => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null } catch { return null }
})()

/** A time zone's place name: "London" for Europe/London. */
export const zoneName = tz => String(tz || '').split('/').pop().replace(/_/g, ' ')

/**
 * A moment as people read it, on a clock: "Mon 16 Nov at 08:00", with the
 * year when it isn't this year, and the place when the clock isn't the
 * browser's ("Mon 16 Nov at 08:00, London time").
 */
export function whenText(at, tz, { now = new Date(), zone: here = browserZone } = {}) {
  if (!at) return null
  const d = at instanceof Date ? at : new Date(at)
  if (!Number.isFinite(d.getTime())) return null
  const opts = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  let zone = tz || undefined
  let parts
  try { parts = new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: zone }).formatToParts(d) } catch {
    zone = undefined
    parts = new Intl.DateTimeFormat('en-GB', opts).formatToParts(d)
  }
  const get = (from, t) => from.find(p => p.type === t)?.value || ''
  let year = ''
  try {
    const today = new Intl.DateTimeFormat('en-GB', { year: 'numeric', timeZone: zone }).formatToParts(now)
    if (get(today, 'year') !== get(parts, 'year')) year = ' ' + get(parts, 'year')
  } catch { /* the year then stays off */ }
  const text = get(parts, 'weekday') + ' ' + get(parts, 'day') + ' ' + get(parts, 'month') + year + ' at ' + get(parts, 'hour') + ':' + get(parts, 'minute')
  return zone && here && zone !== here ? text + ', ' + zoneName(zone) + ' time' : text
}

/** "1st", "22nd", "13th". */
export const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th')

/** When it goes, inside a sentence: "every Monday at 07:30", "on Mondays and Fridays at 08:00", "on the 1st of every month at 08:00". */
export function timeWords(timing) {
  const text = timingText(normaliseTiming(timing))
  if (/^(Every|On|No) /.test(text)) return lowerFirst(text)
  return 'on ' + (/^Week(days|ends) /.test(text) ? lowerFirst(text) : text)
}

// ── Who ──────────────────────────────────────────────────────

/** Names in a line: "you", "you and Ann", "you, Ann and 3 others". */
export function namesText(names, max = 3) {
  if (names.length <= max) return list(names)
  return names.slice(0, max - 1).join(', ') + ' and ' + count(names.length - max + 1, 'other')
}

/** Who a schedule goes to, as the list from the server has them. */
export const recipientsText = recipients => namesText((recipients || []).map(r => r.name || r.email || 'someone who left the team'))

// ── One schedule ─────────────────────────────────────────────

const HOLDS = { csv: 'a CSV file', xlsx: 'an Excel file', pdf: 'a PDF' }

/**
 * Who gets what, when, in one sentence:
 *
 *   "Emails Sales by day to you and Ann, every Monday at 07:30, when there
 *    are rows, with an Excel file."
 *
 * names: who gets it; figure: the value a condition watches ({ label, type }).
 */
export function scheduleSentence({ report, names = [], timing, condition, delivery, figure = null, currency = null, posts = false }) {
  const d = normaliseDelivery(delivery)
  const what = report || 'this report'
  const file = d.attach === 'none' ? '' : HOLDS[d.attach]
  const does = !names.length
    ? (posts ? 'Posts ' + what + ' to your web address' : d.today ? 'Puts a task for ' + what + ' on Today' : 'Emails ' + what + ' to nobody yet')
    : 'Emails ' + (d.in_message || !file ? what : what + ' as ' + file) + ' to ' + namesText(names)
  const c = normaliseCondition(condition)
  const when = c.when === 'always' ? '' : c.when === 'rows' ? ', when there are rows to show' : ', ' + lowerFirst(conditionText(c, figure, currency))
  const extras = [
    names.length && d.in_message && file ? 'with ' + file : '',
    names.length && posts ? 'and posts it to a web address' : '',
    d.today && (names.length || posts) ? 'and puts a task on Today' : '',
  ].filter(Boolean)
  return does + ', ' + timeWords(timing) + when + (extras.length ? ', ' + extras.join(', ') : '') + '.'
}

/** A saved schedule in one sentence. `mine`: the person looking gets it, so say you. */
export function savedSentence(s, meEmail = null) {
  const names = (s.recipients || []).map(r => (meEmail && r.email === meEmail ? 'you' : r.name || r.email || 'someone who left the team'))
  const you = names.indexOf('you')
  if (you > 0) names.unshift(...names.splice(you, 1))
  // The condition's own words name its figure: only the server knows the report's labels.
  const plain = scheduleSentence({ report: s.report?.name, names, timing: s.timing, condition: { when: 'always' }, delivery: s.delivery, posts: !!s.push_url })
  return s.condition?.when && s.condition.when !== 'always' ? plain.slice(0, -1) + ', ' + lowerFirst(s.condition_text) + '.' : plain
}

/** The sentence under Schedules. */
export function schedulesSentence(schedules, { everyone = false } = {}) {
  if (!schedules.length) return everyone ? 'No report is sent by itself yet.' : 'None of your reports is sent by itself yet.'
  const on = schedules.filter(s => s.enabled)
  const failing = schedules.filter(s => s.last_status === 'failed').length
  const next = on.filter(s => s.next_run_at).sort((a, b) => (a.next_run_at < b.next_run_at ? -1 : 1))[0]
  const paused = schedules.length - on.length
  return [
    count(on.length, 'report is', 'reports are') + ' sent by ' + (on.length === 1 ? 'itself' : 'themselves') + '.',
    next ? 'The next goes ' + whenText(next.next_run_at, next.time_zone) + '.' : '',
    paused ? paused + (paused === 1 ? ' is paused.' : ' are paused.') : '',
    failing ? failing + ' didn\'t send last time.' : '',
  ].filter(Boolean).join(' ')
}

export const LAST = {
  sent: { tone: 'done', word: 'Sent' },
  partly: { tone: 'due', word: 'Sent to some' },
  failed: { tone: 'late', word: 'Not sent' },
  not_met: { tone: 'plain', word: 'Skipped', why: 'its condition wasn\'t met' },
  skipped: { tone: 'plain', word: 'Skipped' },
}

// ── Past runs ────────────────────────────────────────────────

const FORMATS = { csv: 'CSV', xlsx: 'Excel', pdf: 'PDF', print: 'Print' }

/** What was done with a report. */
export function whatText(r) {
  if (r.what === 'ran') return 'Ran on screen'
  if (r.what === 'printed') return 'Printed'
  if (r.what === 'scheduled') return 'Sent by a schedule'
  if (r.what === 'skipped') return 'Skipped by a schedule'
  if (r.what === 'emailed') return 'Emailed'
  if (r.what === 'link') return 'Read by a data link'
  const f = FORMATS[r.format] || 'a file'
  return r.what === 'kept' ? 'Kept a file (' + f + ')' : 'Downloaded (' + f + ')'
}

/** The sentence under Past runs, from the runs on the page. */
export function runsSentence(runs, { everyone = false, filesOnly = false, more = false } = {}) {
  if (!runs.length) return filesOnly ? 'No kept files here.' : 'Nothing here yet.'
  const files = runs.filter(r => r.file && !r.file.removed && r.file.mine).length
  const failed = runs.filter(r => r.error).length
  return [
    (more ? 'The last ' : '') + count(runs.length, filesOnly ? 'run with a kept file' : 'run', filesOnly ? 'runs with a kept file' : 'runs') + (everyone ? ' by everyone' : '') + ', newest first.',
    files ? count(files, 'file') + ' to download.' : '',
    failed ? failed + ' went wrong.' : '',
  ].filter(Boolean).join(' ')
}

/** How big a file is. */
export function sizeText(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return n + ' bytes'
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB'
  return (Math.round(n / (1024 * 1024) * 10) / 10) + ' MB'
}

const seconds = ms => (ms < 1000 ? 'under a second' : (Math.round(ms / 100) / 10) + ' seconds')

/** The quiet line of a run: what it was run for, how many rows and how long it took. */
export function runFacts(r) {
  const facts = [
    r.rows != null ? count(r.rows, 'row') : '',
    r.ms != null ? 'in ' + seconds(r.ms) : '',
    r.opened_up ? 'with rows opened up' : '',
  ].filter(Boolean)
  return facts.length ? facts.join(' ').replace(' with rows', ', with rows') + '.' : ''
}

/** What a report was asked for: "Period: Last week. Venues: Ware." */
export const choicesText = choices => (choices || []).map(c => c.label + ': ' + c.text + '.').join(' ')

/** Under a kept file's name. dayText(iso) writes a day. */
export function fileSays(file, dayText) {
  return [
    sizeText(file.bytes),
    file.rows != null ? count(file.rows, 'row') : '',
    file.downloads ? 'downloaded ' + (file.downloads === 1 ? 'once' : file.downloads + ' times') : '',
    file.removed ? (file.removed_at ? 'no longer kept since ' + dayText(file.removed_at) : 'no longer kept') : 'kept until ' + dayText(file.expires_at),
  ].filter(Boolean).join(', ') + '.'
}

/** How an email went: { status, head }. */
export function sentHead(r) {
  const d = r.sent
  if (r.what === 'skipped' || d.not_met) return { status: 'not_met', head: 'Nothing was sent: its condition wasn\'t met.' + (d.why ? ' ' + d.why + '.' : '') }
  if (d.not_run) return { status: 'not_run', head: 'Nothing was sent: the report couldn\'t be run.' }
  if (!d.sent) return { status: 'failed', head: 'Nothing was sent.' }
  if (d.failed || d.held) return { status: 'partly', head: 'Sent to ' + d.sent + ' of ' + d.to + '.' }
  return { status: 'sent', head: 'Sent to ' + count(d.sent, 'person', 'people') + '.' }
}
