// The pages under Help in words: Report a problem, Feature requests and
// What's new; and where an item dropped on the Backlog board goes. Relative
// imports only: api/test reads this file (core-feedback-words.test.mjs).

const count = (n, one, many = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (n === 1 ? one : many)

/** "3 Dec 2026" from a moment. */
export const dayWords = at => (at ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(at)) : '')

// ── Problems ─────────────────────────────────────────────────

/** Where a problem stands: its word and the kit Chip's tone. */
export const PROBLEM_STATUS = {
  new:          { label: 'New',         tone: 'plain' },
  acknowledged: { label: 'Seen',        tone: 'info' },
  in_progress:  { label: 'In progress', tone: 'info' },
  resolved:     { label: 'Sorted',      tone: 'done' },
  closed:       { label: 'Closed',      tone: 'plain' },
}
/** What nobody has said yet reads as, under What became of it. */
const NO_ANSWER = {
  new: 'Nobody has looked at it yet.',
  acknowledged: 'It has been read. Nobody is working on it yet.',
  in_progress: 'Someone is working on it.',
  resolved: 'It is sorted. Nothing more was written about it.',
  closed: 'It was closed. Nothing more was written about it.',
}
export const answerWords = issue => issue.resolution_notes || NO_ANSWER[issue.status] || ''

/** How pressing it is (p1 to p4, worked out from how many it stops and how soon it is needed). */
export const PRIORITY = {
  p1: { label: 'Urgent', tone: 'late' },
  p2: { label: 'High priority', tone: 'due' },
  p3: { label: 'Normal priority', tone: 'plain' },
  p4: { label: 'Low priority', tone: 'plain' },
}
// The API works the priority out the same way (routes/issueLog.js); this says it before it is sent.
const PRIORITY_MATRIX = {
  critical: { critical: 'p1', high: 'p1', medium: 'p2', low: 'p2' },
  high:     { critical: 'p1', high: 'p2', medium: 'p2', low: 'p3' },
  medium:   { critical: 'p2', high: 'p2', medium: 'p3', low: 'p3' },
  low:      { critical: 'p3', high: 'p3', medium: 'p4', low: 'p4' },
}
export const priorityOf = (impact, urgency) => PRIORITY_MATRIX[impact]?.[urgency] ?? 'p4'

export const CATEGORIES = [
  { value: 'incident',        label: 'Something is broken' },
  { value: 'problem',         label: 'It keeps happening' },
  { value: 'change_request',  label: 'Something should work differently' },
  { value: 'service_request', label: 'I need help or access' },
]
export const IMPACTS = [
  { value: 'low',      label: 'Hardly anyone' },
  { value: 'medium',   label: 'A few people' },
  { value: 'high',     label: 'Most of us' },
  { value: 'critical', label: "Everyone, we can't trade" },
]
export const URGENCIES = [
  { value: 'low',      label: 'When you can' },
  { value: 'medium',   label: 'This week' },
  { value: 'high',     label: 'Today' },
  { value: 'critical', label: 'Now' },
]
export const wordOf = (list, value) => list.find(x => x.value === value)?.label ?? value

const FINISHED = new Set(['resolved', 'closed'])
export const isOpenProblem = issue => !FINISHED.has(issue.status)
/** view: open | done | all. */
export const problemsIn = (issues, view) => (view === 'all' ? issues : issues.filter(i => isOpenProblem(i) === (view === 'open')))

export function problemsSentence(issues) {
  if (!issues.length) return 'Tell us when something is wrong, and see here what became of it.'
  const open = issues.filter(isOpenProblem), done = issues.length - open.length
  const busy = open.filter(i => i.status === 'in_progress').length
  return (open.length ? open.length + ' still open' + (busy ? ', ' + busy + ' in progress' : '') + '.' : 'Nothing is open.')
    + (done ? ' ' + done + ' finished.' : '')
}

// ── Feature requests ─────────────────────────────────────────

export const REQUEST_STATUS = {
  submitted:    { label: 'New',             tone: 'plain' },
  under_review: { label: 'Being looked at', tone: 'info' },
  planned:      { label: 'Planned',         tone: 'info' },
  in_progress:  { label: 'In progress',     tone: 'info' },
  shipped:      { label: 'Built',           tone: 'done' },
  declined:     { label: 'Not going ahead', tone: 'plain' },
}
/** view: open | shipped | declined | all. */
export const requestsIn = (requests, view) => requests.filter(r => view === 'all' || (view === 'open' ? !['shipped', 'declined'].includes(r.status) : r.status === view))

export const voteWords = n => count(n || 0, 'vote')

export function requestsSentence(requests) {
  if (!requests.length) return 'Ask for something new, and vote for what others asked for.'
  const open = requestsIn(requests, 'open').length, built = requestsIn(requests, 'shipped').length
  return (open ? count(open, 'idea') + ' open.' : 'No open ideas.') + (built ? ' ' + built + ' built so far.' : '')
}

// ── What's new ───────────────────────────────────────────────

export const CHANGE_KINDS = {
  feature:     { label: 'New',               tone: 'done' },
  improvement: { label: 'Better',            tone: 'info' },
  fix:         { label: 'Put right',         tone: 'info' },
  breaking:    { label: 'Works differently', tone: 'due' },
  security:    { label: 'Security',          tone: 'plain' },
  maintenance: { label: 'Upkeep',            tone: 'plain' },
}
const shownAt = e => e.published_at || e.created_at

/** What is out, newest first, a month at a time: [{ month, entries }]. */
export function changesByMonth(entries) {
  const out = []
  for (const e of entries.filter(x => x.is_published).sort((a, b) => new Date(shownAt(b)) - new Date(shownAt(a)))) {
    const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(shownAt(e)))
    if (out.at(-1)?.month !== month) out.push({ month, entries: [] })
    out.at(-1).entries.push(e)
  }
  return out
}
export const draftsOf = entries => entries.filter(e => !e.is_published)

export function changesSentence(entries) {
  const latest = changesByMonth(entries)[0]?.entries[0]
  const drafts = draftsOf(entries).length
  return (latest ? 'The latest: ' + latest.title.replace(/[.\s]+$/, '') + ', ' + dayWords(shownAt(latest)) + '.' : 'What has changed in the app shows here.')
    + (drafts ? ' ' + count(drafts, 'draft') + ' not published.' : '')
}

/** An entry's words, cut into headings, paragraphs and lists: [{ kind: 'heading' | 'text' | 'list', text | items }]. */
export function blocksOf(body) {
  const out = []
  let line = null   // the paragraph being read
  for (const raw of String(body || '').split(/\r?\n/)) {
    const t = raw.trim()
    const heading = t.match(/^#{1,3} +(.+)$/), item = t.match(/^[-*] +(.+)$/)
    if (!t || heading || item) line = null
    if (heading) out.push({ kind: 'heading', text: heading[1] })
    else if (item) {
      if (out.at(-1)?.kind !== 'list') out.push({ kind: 'list', items: [] })
      out.at(-1).items.push(item[1])
    } else if (t && line) line.text += '\n' + t
    else if (t) { line = { kind: 'text', text: t }; out.push(line) }
  }
  return out
}
/** A line's bold and slanted words: [{ text, bold, slant }]. */
export function piecesOf(text) {
  return String(text).split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map(p => (
    /^\*\*[^*]+\*\*$/.test(p) ? { text: p.slice(2, -2), bold: true }
      : /^\*[^*\s][^*]*\*$/.test(p) ? { text: p.slice(1, -1), slant: true } : { text: p }))
}

// ── The Backlog board ────────────────────────────────────────

/**
 * The moves that put an item at `place` (0 is the top) of a column, for
 * PATCH /api/backlog/:id/move, in the order they are sent. The route moves
 * every other item at or after the number it is given down one, and items
 * often share a number (each starts at 0), so the number isn't the place:
 * between two that share one, their neighbours are moved round it too.
 * column: the column's items in board order.
 */
export function movesFor(column, id, place) {
  const others = column.filter(i => i.id !== id)
  const before = others.slice(0, place), after = others.slice(place)
  const last = others.at(-1)?.sort_order ?? -1
  if (!after.length) return [{ id, sort_order: Math.max(0, last + 1) }]
  const at = after[0].sort_order
  const tied = before.filter(i => i.sort_order === at)
  if (tied.length > after.length) return [id, ...after.map(i => i.id)].map((x, n) => ({ id: x, sort_order: last + 1 + n }))
  return [id, ...tied.reverse().map(i => i.id)].map(x => ({ id: x, sort_order: at }))
}

/** The board with the item where it was dropped, while the moves are sent. */
export function boardAfter(board, item, status, place) {
  const next = Object.fromEntries(Object.entries(board).map(([k, list]) => [k, list.filter(i => i.id !== item.id)]))
  next[status] = [...(next[status] || [])]
  next[status].splice(place, 0, { ...item, status })
  return next
}

export function backlogSentence(board) {
  const n = k => board[k]?.length || 0
  const going = n('in_progress') + n('in_review')
  const waiting = n('backlog') + n('todo')
  if (!going && !waiting && !n('done')) return 'Nothing on the board yet.'
  return going + ' in progress, ' + waiting + ' waiting, ' + n('done') + ' done.'
}
