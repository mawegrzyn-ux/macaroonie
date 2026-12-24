// A transfer being received, and what happened to it since its window was opened.
// What arrives is added to what had arrived (POST /api/stock/transfers/:id/receive),
// so a receipt sent again after a lost answer, or over somebody else's, would count
// the same stock twice. The window works on the transfer as it was when it opened and
// says so with each line (`of`): the API refuses once that has changed, and the window
// reads the transfer again and says which of the two it was.
// No React here: api/test/stock-page-words.test.mjs.
//
//   receiptBody(was, got, { note, final })   what the window sends: got is each line's { qty, unit }
//   noAnswer(error)              nobody knows whether it got there
//   sinceOpened(was, now, tries) null while it is as it was opened, else { how, receipts }: how is
//                                'ours' when one of the tries with no answer (receipt bodies) got
//                                there, 'closed' when somebody else received the last of it or it was
//                                cancelled, else 'changed'; receipts: what arrived since (ours: that one)
//   sinceWords(now, since, when) { title, text } for the window
//   keptFor(typed, was, now)     what was typed on the lines nothing happened to

import { linesWords } from './stockWords.js'

const same = (a, b) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.0001

export function receiptBody(was, got, { note = '', final = true } = {}) {
  return {
    // Closing it names every line (0: nothing more came); a part receipt only what came.
    lines: was.lines.filter(l => final || Number(got[l.id]?.qty) > 0)
      .map(l => ({ line_id: l.id, qty: Number(got[l.id]?.qty ?? 0), unit: got[l.id]?.unit, of: l.received_base || 0 })),
    note: note.trim() || null, final,
  }
}

export const noAnswer = error => !!error && !(error.status && error.status < 500)

const newReceipts = (was, now) => (now.receipts || []).filter(r => !(was.receipts || []).some(x => x.id === r.id))

/** Is this receipt what `body` sent: the same lines with the same quantities, the same note, closing it or not. */
function madeBy(receipt, body) {
  return !!receipt.final === !!body.final && (receipt.note || null) === (body.note || null)
    && receipt.lines.length === body.lines.length
    && body.lines.every(l => receipt.lines.some(r => r.line_id === l.line_id && same(r.qty, l.qty)))
}

export function sinceOpened(was, now, tries = []) {
  if (!was || !now) return null
  const receipts = newReceipts(was, now)
  const ours = receipts.filter(r => tries.some(body => madeBy(r, body)))
  if (ours.length) return { how: 'ours', receipts: ours }
  if (now.status !== 'sent') return { how: 'closed', receipts }
  const ids = t => t.lines.map(l => l.id).sort().join()
  return receipts.length || ids(was) !== ids(now) ? { how: 'changed', receipts } : null
}

/** What arrived, in words: "1 kg of Chicken and 2 l of Oil". */
function arrivedWords(now, receipts) {
  const lines = now.lines.map(l => ({
    ...l, qty_base: receipts.reduce((n, r) => n + r.lines.filter(x => x.line_id === l.id).reduce((m, x) => m + x.qty_base, 0), 0),
  }))
  return linesWords(lines.filter(l => l.qty_base > 0), 6)
}

/** when: writes a time. */
export function sinceWords(now, { how, receipts }, when) {
  const by = who => (who ? ' by ' + who : '')
  if (how === 'ours') {
    return {
      title: 'Your last try did get there',
      text: now.status === 'received' ? 'It is saved: ' + now.label + ' is received.' : 'It is saved: ' + arrivedWords(now, receipts) + ' arrived. The rest is still on its way.',
    }
  }
  if (how === 'closed') {
    const done = now.status === 'received'
    return {
      title: now.label + ' is ' + (done ? 'received' : 'cancelled') + ' already',
      text: 'It was ' + (done ? 'received ' + when(now.received_at) + by(now.received_by) : 'cancelled ' + when(now.cancelled_at) + by(now.cancelled_by)) + '.',
    }
  }
  const who = [...new Set(receipts.map(r => r.received_by).filter(Boolean))].join(' and ')
  return {
    title: 'This transfer has changed',
    text: (receipts.length
      ? arrivedWords(now, receipts) + ' was received' + by(who) + ' while you had this open.'
      : now.from_name + ' changed what is on it while you had this open.') + ' What you typed isn\'t saved yet.',
  }
}

export function keptFor(typed, was, now) {
  const before = new Map(was.lines.map(l => [l.id, l.received_base || 0]))
  const still = new Set(now.lines.filter(l => before.has(l.id) && same(before.get(l.id), l.received_base)).map(l => l.id))
  return Object.fromEntries(Object.entries(typed).filter(([id]) => still.has(id)))
}
