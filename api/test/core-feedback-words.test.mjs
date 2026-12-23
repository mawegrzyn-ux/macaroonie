// The office's Report a problem, Feature requests, What's new and Backlog,
// redrawn (Counter step 8): admin/src/components/platform/feedbackWords.js.
//   1  problems: the sentence, what became of one, the priority
//   2  requests: what counts as open
//   3  what's new: months, drafts, how an entry's text is read
//   4  the board: a dropped item lands where it was dropped, ties and all
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/platform/feedbackWords.js'

test('1: a problem says where it stands, and what nobody has said yet', () => {
  const list = [{ status: 'new' }, { status: 'in_progress' }, { status: 'resolved' }, { status: 'closed' }]
  assert.equal(w.problemsSentence(list), '2 still open, 1 in progress. 2 finished.')
  assert.equal(w.problemsSentence([{ status: 'closed' }]), 'Nothing is open. 1 finished.')
  assert.match(w.problemsSentence([]), /^Tell us/)
  assert.equal(w.problemsIn(list, 'open').length, 2)
  assert.equal(w.problemsIn(list, 'done').length, 2)
  assert.equal(w.problemsIn(list, 'all').length, 4)
  assert.equal(w.answerWords({ status: 'new', resolution_notes: null }), 'Nobody has looked at it yet.')
  assert.equal(w.answerWords({ status: 'resolved', resolution_notes: 'Done.' }), 'Done.')
})

test('1: the priority said before it is sent is the one the API works out', () => {
  assert.equal(w.priorityOf('critical', 'high'), 'p1')
  assert.equal(w.priorityOf('high', 'high'), 'p2')
  assert.equal(w.priorityOf('low', 'high'), 'p3')
  assert.equal(w.priorityOf('low', 'low'), 'p4')
  for (const p of ['p1', 'p2', 'p3', 'p4']) assert.ok(w.PRIORITY[p].label)
})

test('2: a request turned down or built is not open', () => {
  const list = [{ status: 'submitted' }, { status: 'planned' }, { status: 'shipped' }, { status: 'declined' }]
  assert.equal(w.requestsIn(list, 'open').length, 2)
  assert.equal(w.requestsIn(list, 'shipped').length, 1)
  assert.equal(w.requestsSentence(list), '2 ideas open. 1 built so far.')
  assert.equal(w.requestsSentence([{ status: 'submitted' }]), '1 idea open.')
})

const entry = (title, at, extra = {}) => ({ title, is_published: true, published_at: at, created_at: '2026-01-01T09:00:00Z', ...extra })

test('3: newest first by when it was published, a month at a time, drafts apart', () => {
  const list = [entry('Old', '2026-11-03T09:00:00Z'), entry('Newest.', '2026-12-20T09:00:00Z'), entry('Middle', '2026-12-02T09:00:00Z'), entry('Draft', null, { is_published: false })]
  assert.deepEqual(w.changesByMonth(list).map(m => [m.month, m.entries.map(e => e.title)]), [['December 2026', ['Newest.', 'Middle']], ['November 2026', ['Old']]])
  assert.equal(w.changesSentence(list), 'The latest: Newest, 20 Dec 2026. 1 draft not published.')
  assert.equal(w.changesSentence([]), 'What has changed in the app shows here.')
})

test("3: an entry's text is read whole: headings, lists, bold, and anything else as typed", () => {
  assert.deepEqual(w.blocksOf('On **Rota**,\npress Copy.\n\n## Left out\n- Holidays\n- Sick days\nThe end.'), [
    { kind: 'text', text: 'On **Rota**,\npress Copy.' }, { kind: 'heading', text: 'Left out' }, { kind: 'list', items: ['Holidays', 'Sick days'] }, { kind: 'text', text: 'The end.' },
  ])
  assert.deepEqual(w.piecesOf('On **Rota** and *then* 2 * 3'), [{ text: 'On ' }, { text: 'Rota', bold: true }, { text: ' and ' }, { text: 'then', slant: true }, { text: ' 2 * 3' }])
  assert.deepEqual(w.piecesOf('<b>x</b>'), [{ text: '<b>x</b>' }])
  assert.deepEqual(w.blocksOf(null), [])
})

/** The move route (routes/backlog.js), on a column in memory, in board order after. */
function board(column, moves) {
  let rows = column.map((r, n) => ({ ...r, made: n }))
  for (const m of moves) {
    rows = rows.map(r => (r.id !== m.id && r.sort_order >= m.sort_order ? { ...r, sort_order: r.sort_order + 1 } : r))
    rows = rows.map(r => (r.id === m.id ? { ...r, sort_order: m.sort_order } : r))
  }
  return rows.sort((a, b) => a.sort_order - b.sort_order || a.made - b.made).map(r => r.id)
}

test('4: an item dropped anywhere in a column lands there, whatever numbers the others hold', () => {
  const columns = [[0, 0, 0, 0, 0], [0, 1, 2, 3, 4], [0, 0, 3, 3, 9], [2, 2, 2, 5, 5]]
  for (const orders of columns) {
    const column = orders.map((sort_order, n) => ({ id: 'abcde'[n], sort_order }))
    for (const moved of column) {
      for (let place = 0; place < column.length; place++) {
        const want = column.map(r => r.id).filter(id => id !== moved.id)
        want.splice(place, 0, moved.id)
        const moves = w.movesFor(column, moved.id, place)
        assert.deepEqual(board(column, moves), want, JSON.stringify({ orders, moved: moved.id, place, moves }))
        assert.ok(moves.every(m => m.sort_order >= 0))
      }
    }
  }
})

test('4: into another column, and into an empty one', () => {
  const column = [{ id: 'a', sort_order: 0 }, { id: 'b', sort_order: 0 }]
  assert.deepEqual(w.movesFor([], 'x', 0), [{ id: 'x', sort_order: 0 }])
  assert.deepEqual(w.movesFor(column, 'x', 2), [{ id: 'x', sort_order: 1 }])
  const items = { todo: column, done: [{ id: 'x', status: 'done' }] }
  assert.deepEqual(w.boardAfter(items, items.done[0], 'todo', 1).todo.map(i => i.id), ['a', 'x', 'b'])
  assert.equal(w.boardAfter(items, items.done[0], 'todo', 1).done.length, 0)
})
