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
//   get_backlog_item   one item by its title words (pickByName()), with its
//                      whole description                         read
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
      if (!items.length) out.note = 'The backlog board is empty.'
      else if (!listed.length && !out.note) out.note = 'No item on the board matches.'
      return out
    },
  },

  {
    name: 'get_backlog_item',
    activity: 'Looked at a backlog item',
    title: 'One platform backlog item',
    description:
      BOARD + ' One item by its title, in words (a few words of it are enough; Done items included), with its whole ' +
      'description, column and place in that column, type, priority, labels, story points and dates. When several ' +
      'titles match it names them: ask which, or call again with more of the title.',
    input: z.object({
      title: z.string().trim().min(2).max(300).describe('The item\'s title, or enough words of it'),
    }),
    readOnly: true,
    async run(ctx, input) {
      platformAdminsOnly(ctx)
      const items = await boardItems(ctx)
      const r = pickByName(items, input.title, x => x.title, 'backlog item', 'The backlog board is empty.')
      return {
        ...itemOut(r, { full: true }),
        place: r.place + ' of ' + r.of + ' in ' + COLUMN_WORDS[r.column],
      }
    },
  },
]

export { backlogTools as tools }
export const order = 160
export const sections = {
  backlog: { label: 'Platform backlog: Macaroonie\'s own development board, for platform admins', platform: true },
}
