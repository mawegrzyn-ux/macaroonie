// src/components/testing/words.js
//
// The Tests tab's words for the registry's codes (scripts/testing/suites.json)
// and the small formatters its parts share. One place, so the list, a suite
// and a file name things the same way.

export const RUNS = {
  'every-pr': 'Every pull request',
  'some-prs': 'Pull requests on some paths',
  nightly: 'Nightly',
  deploy: 'On deploy',
  'by-hand': 'By hand',
  office: 'In the office',
}

export const NEEDS = {
  nothing: 'Nothing',
  'postgres-redis': 'Postgres and Redis',
  windows: 'Windows',
  'android-sdk': 'Android build tools',
  hardware: 'Real hardware',
  'paid-model': 'A paid model',
}

/** What a suite's rows are called, by its kind, singular and plural. */
const UNITS = {
  node: ['test', 'tests'],
  count: ['check', 'checks'],
  steps: ['check', 'checks'],
  simulator: ['check', 'checks'],
  tool: ['tool', 'tools'],
  office: ['action', 'actions'],
  trial: ['trial', 'trials'],
}

export const fmt = n => Number(n || 0).toLocaleString('en-GB')

export function unitOf(kind, n) {
  const [one, many] = UNITS[kind] || ['test', 'tests']
  return fmt(n) + ' ' + (Number(n) === 1 ? one : many)
}

export const plural = (n, one, many = one + 's') => fmt(n) + ' ' + (Number(n) === 1 ? one : many)

export const short = sha => (sha ? String(sha).slice(0, 7) : '')

/** "5 minutes ago", "3 hours ago", or the date. */
export function ago(when) {
  if (!when) return ''
  const t = new Date(when).getTime()
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return m + (m === 1 ? ' minute ago' : ' minutes ago')
  const h = Math.round(m / 60)
  if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago')
  return new Date(when).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export const day = when => (when ? new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** "14:20" on today's date, else the day and time. */
export function clock(when) {
  const d = new Date(when)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : day(when) + ', ' + time
}

/** The address of a suite, a file (its path after the suite), with the filters kept. */
export function suiteLink(suite, search = '') {
  return '/testing/tests/' + encodeURIComponent(suite) + search
}
export function fileLink(suite, file, search = '') {
  return '/testing/tests/' + encodeURIComponent(suite) + '/' + file.split('/').map(encodeURIComponent).join('/') + search
}

/** The filters the list, a suite and a file keep in their address. */
export const FILTER_KEYS = ['area', 'runs', 'needs', 'wipes']
export function filterQuery(params) {
  const q = new URLSearchParams()
  for (const k of FILTER_KEYS) if (params.get(k)) q.set(k, params.get(k))
  const s = q.toString()
  return s ? '?' + s : ''
}
