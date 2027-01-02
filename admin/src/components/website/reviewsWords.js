// The Reviews page in words, with no React in it
// (api/test/website-reviews-words.test.mjs). Relative imports only.

export const SITES = [
  { value: 'google', label: 'Google' }, { value: 'tripadvisor', label: 'TripAdvisor' }, { value: 'justeat', label: 'Just Eat' },
  { value: 'deliveroo', label: 'Deliveroo' }, { value: 'glovo', label: 'Glovo' }, { value: 'manual', label: 'Told to us' },
]

/** Where a review was left, in a few words: "on Google", "told to us". */
export function siteWords(key) {
  if (key === 'manual') return 'told to us'
  if (key === 'csv') return 'from a file'
  return 'on ' + (SITES.find(s => s.value === key)?.label || key)
}

// Counts come from the database as text.
const n = v => Number(v) || 0
const stars = v => Number(v) + (Number(v) === 1 ? ' star' : ' stars')

/** The sentence under the page's name. stats: GET /reviews/stats; place: the venue's name, or null for every venue. */
export function reviewsSentence(stats, place = null) {
  if (!stats) return ' '
  const total = n(stats.total), waiting = n(stats.to_check), shown = n(stats.approved)
  if (!total) return place ? 'No reviews of ' + place + ' yet.' : 'No reviews yet.'
  const on = shown === total ? (total === 1 ? 'It is on the website' : 'All ' + total + ' are on the website')
    : !shown ? 'None of the ' + total + ' ' + (total === 1 ? 'is' : 'are') + ' on the website'
    : shown + ' of ' + total + ' ' + (shown === 1 ? 'is' : 'are') + ' on the website'
  return (waiting ? waiting + ' to check. ' : '') + on + (stats.avg_rating ? ', ' + stars(stats.avg_rating) + ' on average.' : '.')
}

/** The filter's choices with how many each holds. */
export function filterTabs(stats) {
  const count = v => (stats && n(v) ? ', ' + n(v) : '')
  return [
    { value: 'all', label: 'All' },
    { value: 'check', label: 'To check' + count(stats?.to_check) },
    { value: 'shown', label: 'On the website' },
    { value: 'off', label: 'Not on it' },
  ]
}

/** Sent with a delivery app's report with no words: nobody had to look at it, and nobody did. */
const starsOnly = r => r.source === 'push' && !r.review_text && !r.checked_by

/** How a review stands: its chip. */
export function reviewState(r) {
  if (r.is_approved) return { label: 'On the website', tone: 'done' }
  if (starsOnly(r)) return { label: 'Stars only', tone: 'plain' }
  return r.checked_at ? { label: 'Kept off', tone: 'plain' } : { label: 'To check', tone: 'due' }
}

/** The question before every review in the list goes on the website, or null when they all are. */
export function putAllQuestion(reviews) {
  const off = reviews.filter(r => !r.is_approved)
  if (!off.length) return null
  const kept = off.filter(r => r.checked_at && !starsOnly(r)).length, low = off.filter(r => r.rating && r.rating <= 3).length, sent = off.filter(r => r.source === 'push').length
  const each = off.length === 1 ? 'this review' : 'these ' + off.length + ' reviews'
  const also = [
    kept && (kept === off.length ? 'Someone chose to keep ' + (kept === 1 ? 'it' : 'them') + ' off.' : kept + ' of them someone chose to keep off.'),
    sent && (sent === off.length ? (sent === 1 ? 'It was' : 'They were') : sent + (sent === 1 ? ' was' : ' were')) + ' sent by a delivery app\'s report: check that Deliveroo and Just Eat let you show their reviews.',
    low && (low === off.length ? (low === 1 ? 'It has' : 'They have') : low + (low === 1 ? ' has' : ' have')) + ' 3 stars or fewer.',
  ].filter(Boolean)
  return {
    ids: off.map(r => r.id),
    button: 'Put ' + each + ' on the website',
    title: 'Put ' + each + ' on the website?',
    text: also.length ? also.join(' ') : 'Guests see ' + (off.length === 1 ? 'it' : 'them') + ' wherever a page has the Reviews block.',
  }
}

/** What a refused fetch from Google says. */
export const fetchProblem = message => (/apify/i.test(String(message || '')) ? 'Fetching from Google isn\'t set up yet. Ask Macaroonie support to switch it on.' : String(message || 'It didn\'t start. Try again.'))

/**
 * The line about the last fetch from Google, or null: while it runs, when it
 * failed, and for a day after it worked. `when` writes a time.
 */
export function fetchLine(job, when, now = Date.now()) {
  if (!job) return null
  const at = job.venue_name ? ' for ' + job.venue_name : ''
  if (job.status === 'pending' || job.status === 'running') return { tone: 'info', busy: true, text: 'Fetching reviews from Google' + at + '. New ones come up under To check, in a minute or two.' }
  if (job.status === 'failed') return { tone: 'late', text: 'Reviews couldn\'t be fetched from Google' + at + (job.finished_at ? ', ' + when(job.finished_at) : '') + '. ' + (/apify/i.test(String(job.error_message || '')) || !job.error_message ? 'Try again in a while.' : job.error_message) }
  if (!job.finished_at || now - new Date(job.finished_at).getTime() > 24 * 3600_000) return null
  const got = n(job.result_count)
  return { tone: 'done', text: (got ? got + (got === 1 ? ' review' : ' reviews') : 'No reviews') + ' fetched from Google' + at + ', ' + when(job.finished_at) + '.' }
}
