// src/ai/tools/backlog.js
//
// Pepper reads the platform's own Backlog board (/backlog, table
// backlog_items, routes/backlog.js): Macaroonie's planned work, not a
// restaurant group's data. For platform admins only: the area is marked
// `platform`, so its tools are left out of every list and look-up for anyone
// else (tools/index.js: toolsFor(), findTool(), toolAllowed(); the staff
// connector, the chat and its tool search, the object registry), and each
// run() refuses anyone else too. Both read the board through the route as the
// person (callApi), so its requirePlatformAdmin stays the real gate.
//
//   list_backlog       the board's items in board order (column, then the
//                      board's own order), filtered by column, type,
//                      priority, label and words; Done left out unless asked
//                      for; counts per column; at most MAX_LIST items, with
//                      how many more matched                     read
//   get_backlog_item   one item by its title words (pickByName() over the
//                      board's titles, each once), with its whole
//                      description; every item when several have exactly
//                      that title (MAX_SAME at most)             read
//
// Read only: adding, moving and editing items stay on the board (outstanding).
// The model gets titles, never ids (rule 19). No prompt line: Pepper's prompt
// is shared by every staff member and cached, so what the model needs to know
// is in the two tools' descriptions.

import { z } from 'zod'
import { ToolError, callApi, isStaff, isPlatformAdminPerson } from '../context.js'
import { pickByName, plural } from './util.js'

// The board's columns, in its order (Backlog.jsx COLUMNS, the route's statuses).
export const COLUMNS = ['backlog', 'todo', 'in_progress', 'in_review', 'done']
const COLUMN_WORDS = { backlog: 'Backlog', todo: 'To do', in_progress: 'In progress', in_review: 'In review', done: 'Done' }
const TYPES = ['epic', 'story', 'task', 'bug', 'spike']
const PRIORITIES = ['critical', 'high', 'medium', 'low']

export const MAX_LIST = 50          // items in one list_backlog answer
export const DESCRIPTION_CLIP = 200 // characters of a description in a list
export const MAX_SAME = 10          // items with one title in one get_backlog_item answer

const BOARD = 'Macaroonie\'s own development backlog (the platform\'s Backlog board at /backlog: the planned work on the ' +
  'app itself, as epics, stories, tasks, bugs and spikes in the columns Backlog, To do, In progress, In review and Done), ' +
  'not a restaurant group\'s data. Platform admins only.'

/** Refuses anyone but a platform admin, before the route is asked. */
function platformAdminsOnly(ctx) {
  if (!isStaff(ctx) || !isPlatformAdminPerson(ctx.principal)) {
    throw new ToolError('Only Macaroonie\'s platform admins can read the platform backlog.', 403)
  }
}

/** The whole board in board order: every column in turn, each in its own order. */
async function boardItems(ctx) {
  const grouped = await callApi(ctx, 'GET', '/api/backlog')
  return COLUMNS.flatMap(c => (grouped?.[c] || []).map((row, i, list) => ({ ...row, column: c, place: i + 1, of: list.length })))
}

const day = v => (v ? new Date(v).toISOString().slice(0, 10) : null)
const clip = (text, n) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 3).trimEnd() + '...' : t
}
const words = text => String(text || '').toLowerCase().split(/\s+/).filter(Boolean)

/** An item as the model sees it: no id (rule 19). */
function itemOut(r, { full = false } = {}) {
  const description = full ? (r.description || '') : clip(r.description, DESCRIPTION_CLIP)
  return {
    title: r.title,
    column: r.column,
    type: r.type,
    priority: r.priority,
    ...(r.labels?.length ? { labels: r.labels } : {}),
    ...(r.story_points != null ? { story_points: r.story_points } : {}),
    ...(description ? { description } : {}),
    created: day(r.created_at),
    updated: day(r.updated_at),
  }
}

/** An item with its whole description and its place in its column. */
const wholeItem = r => ({ ...itemOut(r, { full: true }), place: r.place + ' of ' + r.of + ' in ' + COLUMN_WORDS[r.column] })

/** A title as two items are told apart by it: pickByName() matches in any case. */
const titleKey = r => String(r.title || '').trim().toLowerCase()

/** Why list_backlog lists nothing: the board is empty, nothing matches, or
 *  what matches is in Done (left out) or in other columns than the one asked
 *  for. Null when something is listed. */
function emptyNote(items, matched, listed, counts, column) {
  if (listed.length) return null
  if (!items.length) return 'The backlog board is empty.'
  if (!matched.length) return 'No item on the board matches.'
  if (column) {
    const elsewhere = COLUMNS.filter(c => c !== column && counts[c]).map(c => plural(counts[c], 'item') + ' in ' + COLUMN_WORDS[c])
    return 'Nothing in ' + COLUMN_WORDS[column] + ' matches. Matching items in other columns: ' + elsewhere.join(', ') +
      '. Ask with one of those columns, or without a column.'
  }
  return 'Only Done items match: ' + plural(counts.done, 'Done item') + '. Ask with column done or include_done to list them.'
}

const ColumnIn = z.enum(COLUMNS)

export const backlogTools = [
  {
    name: 'list_backlog',
    activity: 'Looked at the platform backlog',
    title: 'The platform backlog',
    description:
      BOARD + ' Lists the board\'s items in board order (column by column, each column in the board\'s own order), ' +
      'each with its title, column, type, priority, labels, story points, the start of its description and the days it ' +
      'was made and last changed. Filters: column, type, priority, label, and words (every word must be in the title or ' +
      'the description). Done items are left out unless column is done or include_done is true. counts gives how many ' +
      'items match the other filters in each column, Done included. At most ' + MAX_LIST + ' items come back; ' +
      'left_out says how many more matched, so narrow the filters rather than say the list is complete. ' +
      'get_backlog_item gives one item\'s whole description.',
    input: z.object({
      column: ColumnIn.optional().describe('Only this column: backlog, todo, in_progress, in_review or done'),
      type: z.enum(TYPES).optional().describe('Only this kind of item'),
      priority: z.enum(PRIORITIES).optional(),
      label: z.string().trim().min(1).max(50).optional().describe('Only items with this label (any case)'),
      words: z.string().trim().min(1).max(200).optional().describe('Words that must all be in the title or the description (any case)'),
      include_done: z.boolean().default(false).describe('List Done items too (counts always include them)'),
    }),
    readOnly: true,
    async run(ctx, input) {
      platformAdminsOnly(ctx)
      const items = await boardItems(ctx)
      const label = input.label?.toLowerCase()
      const want = words(input.words)
      const matched = items.filter(r =>
        (!input.type || r.type === input.type) &&
        (!input.priority || r.priority === input.priority) &&
        (!label || (r.labels || []).some(l => String(l).toLowerCase() === label)) &&
        (!want.length || want.every(w => (r.title + ' ' + (r.description || '')).toLowerCase().includes(w))))
      const counts = Object.fromEntries(COLUMNS.map(c => [c, matched.filter(r => r.column === c).length]))
      const listed = matched.filter(r =>
        input.column ? r.column === input.column : (input.include_done || r.column !== 'done'))
      const shown = listed.slice(0, MAX_LIST)
      const out = {
        counts,
        items: shown.map(r => itemOut(r)),
      }
      if (listed.length > shown.length) {
        out.left_out = listed.length - shown.length
        out.note = 'Only the first ' + MAX_LIST + ' of ' + listed.length + ' matching items are listed: ' +
          plural(out.left_out, 'more item') + ' matched. Narrow it with column, type, priority, label or words.'
      }
      const doneHidden = !input.column && !input.include_done && counts.done
      if (doneHidden) out.done_left_out = plural(counts.done, 'Done item') + ' not listed: ask with column done or include_done.'
      const empty = emptyNote(items, matched, listed, counts, input.column)
      if (empty) out.note = empty
      return out
    },
  },

  {
    name: 'get_backlog_item',
    activity: 'Looked at a backlog item',
    title: 'One platform backlog item',
    description:
      BOARD + ' One item by its title, in words (a few words of it are enough; Done items included), with its whole ' +
      'description, column and place in that column, type, priority, labels, story points and dates. When different ' +
      'titles match it names them: ask which, or call again with more of the title. When several items have exactly ' +
      'that title (an issue or a feature request promoted twice, a bug reopened as a new item), all of them come back ' +
      'in items, in board order, each with its column, place and whole description (same_title says how many): tell ' +
      'the person how they differ.',
    input: z.object({
      title: z.string().trim().min(2).max(300).describe('The item\'s title, or enough words of it'),
    }),
    readOnly: true,
    async run(ctx, input) {
      platformAdminsOnly(ctx)
      const items = await boardItems(ctx)
      // Titles aren't unique: pick a title (each once, so two items with one
      // title are never "more than one match"), then read every item with it.
      const seen = new Set()
      const titles = items.filter(r => !seen.has(titleKey(r)) && seen.add(titleKey(r)))
      const picked = pickByName(titles, input.title, x => x.title, 'backlog item', 'The backlog board is empty.')
      const same = items.filter(r => titleKey(r) === titleKey(picked))
      if (same.length === 1) return wholeItem(same[0])
      const shown = same.slice(0, MAX_SAME)
      return {
        title: picked.title,
        same_title: same.length,
        note: plural(same.length, 'item') + ' have exactly this title' +
          (same.length > shown.length ? ': the first ' + shown.length + ' in board order are below.' : ', all below in board order.') +
          ' Tell them apart by column, place, dates and description.',
        items: shown.map(wholeItem),
      }
    },
  },
]

export { backlogTools as tools }
export const order = 160
export const sections = {
  backlog: { label: 'Platform backlog: Macaroonie\'s own development board, for platform admins', platform: true },
}
