// What the Pepper page, For review and Done by Pepper say
// (admin/src/components/ai/pepperWords.js). No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  agoWords, cantAsk, doneSentence, doneState, doneWho, fromWords, noChat, outcomeOf, pepperSentence, reviewSentence, startsAgain, togetherWords, usedPct, waitsWords,
} from '../../admin/src/components/ai/pepperWords.js'

const status = { configured: true, enabled: true, can_chat: true }
const info = (used, limit = 2_000_000) => ({ settings: { monthly_token_limit: limit }, usage: { chat_units: used, month: '2026-12-01' } })

test('the Pepper page says what it may do and what the month has used', () => {
  assert.equal(pepperSentence(status, info(500_000)), 'Ask it anything, or tell it what to do. It asks you before it changes anything. 25% of this month\'s allowance is used.')
  assert.match(pepperSentence(status, info(0)), /None of this month's allowance is used yet\.$/)
  assert.equal(pepperSentence(status, info(2_000_000)), 'This month\'s allowance is used up, so the chat is paused until 1 January.')
  // An AI app asks nobody before a change: only the chat says it does.
  assert.equal(pepperSentence(status, info(500_000), { chat: false }), '25% of this month\'s allowance is used.')
  assert.equal(usedPct(1, 0), 100, 'no allowance at all')
  assert.equal(startsAgain('2026-06-01'), '1 July')
})

test('no chat says why, and where it is switched on', () => {
  assert.equal(noChat(status), null)
  assert.equal(noChat(undefined), null, 'not known yet')
  assert.match(noChat({ configured: false }).title, /isn't set up/)
  assert.equal(noChat({ configured: true, enabled: false }).settings, true)
  assert.match(noChat({ configured: true, enabled: true, can_chat: false }).title, /isn't in your role/)
  assert.equal(pepperSentence({ configured: true, enabled: false }, info(1)), 'Pepper is switched off.')
})

test('a note stays on For review while nothing can be asked, with why', () => {
  assert.equal(cantAsk(undefined), null, 'not known yet')
  assert.equal(cantAsk({ ...status, units_left: 10, share_left: null }), null, 'no share is no limit')
  assert.match(cantAsk({ configured: false, can_chat: false }), /isn't set up yet\. .*Ask Macaroonie support\./)
  assert.match(cantAsk({ ...status, units_left: 0 }), /allowance is used up/)
  assert.match(cantAsk({ ...status, units_left: 10, share_left: 0 }), /share for today/)
})

test('For review counts what waits, by kind', () => {
  const of = (...kinds) => ({ items: kinds.map(kind => ({ kind })) })
  assert.equal(reviewSentence(null), null)
  assert.equal(reviewSentence(of()), 'Nothing is waiting for you.')
  assert.equal(reviewSentence(of('card')), '1 change from Pepper waits for you.')
  assert.equal(reviewSentence(of('card', 'card', 'supplier_order', 'invoice', 'capture', 'capture')), '2 changes from Pepper, 1 supplier order, 1 invoice and 2 photos and notes wait for you.')
  assert.equal(waitsWords({}), '', 'only a card goes by itself')
  assert.match(waitsWords({ waits_until: '2026-12-30T09:30:00' }), /^It waits until Wed 30 Dec at 09:30\.$/)
})

test('a yes that did not go through is never called approved', () => {
  // A Confirm that failed answers 200, with the card failed among the chat's items.
  const items = [{ type: 'text', text: 'x' }, { type: 'action', id: 'a', status: 'failed', error: 'That dish is gone.' }, { type: 'action', id: 'b', status: 'done', result: 'Pad Thai is sold out.', undo_until: '2026-12-23T14:32:00' }]
  assert.deepEqual(outcomeOf('a', items), { ok: false, text: 'It didn\'t go through. That dish is gone.' })
  assert.deepEqual(outcomeOf('b', items), { ok: true, text: 'Approved. Pad Thai is sold out. You can undo it until 14:32, under Done by Pepper.' })
  assert.equal(outcomeOf('c', undefined).text, 'Approved. Done.')
  assert.equal(togetherWords([{ ok: true }, { ok: true }]), '2 approved.')
  assert.equal(togetherWords([{ ok: true }, { ok: false }]), '1 approved. One didn\'t go through: it says why below.')
  assert.equal(togetherWords([{ ok: false }, { ok: false }]), '0 approved. 2 didn\'t go through: each says why below.')
})

test('Done by Pepper: how many, how each stands, who for and when', () => {
  const at = '2026-12-23T14:05:00'
  const row = { at, mine: true, ok: true, channel: 'staff_chat', venue: 'Soho', class: 'reversible' }
  assert.equal(doneSentence([row], { day: '2026-12-23', today: '2026-12-23' }), 'Pepper made 1 change for you today.')
  assert.equal(doneSentence([row, { ...row, ok: false }], { everyone: true, venue: 'Soho' }), 'Pepper made 2 changes at Soho. One didn\'t go through.')
  assert.equal(doneSentence([], { day: '2026-12-22', today: '2026-12-23' }), 'Pepper has changed nothing for you on Tue 22 Dec.')
  assert.equal(doneSentence([], { everyone: true }), 'Pepper has changed nothing yet.')
  assert.deepEqual([doneState(row).label, doneState({ ...row, undone: true }).label, doneState({ ...row, ok: false }).label], ['Done', 'Undone', 'Didn\'t go through'])
  assert.equal(doneWho(row, { day: '2026-12-23' }), '14:05. You in the chat, at Soho.')
  assert.equal(doneWho(row), 'Wed 23 Dec at 14:05. You in the chat, at Soho.', 'every day\'s list says the day')
  assert.match(doneWho({ ...row, class: 'destructive' }), /Signed off with a typed word\.$/)
  assert.doesNotMatch(doneWho({ ...row, class: 'destructive', channel: 'staff_mcp' }), /typed word/, 'an AI app has no card to type on')
  assert.equal(doneWho({ ...row, mine: false, who: 'sam@x.y', channel: 'staff_mcp', venue: null }, { day: '2026-12-23' }), '14:05. sam@x.y from an AI app.')
})

test('a while ago in words', () => {
  const now = new Date('2026-12-23T14:00:00')
  assert.equal(agoWords('2026-12-23T13:59:30', now), 'just now')
  assert.equal(agoWords('2026-12-23T13:40:00', now), '20 minutes ago')
  assert.equal(agoWords('2026-12-23T11:00:00', now), '3 hours ago')
  assert.equal(agoWords('2026-12-21T09:15:00', now), 'Mon 21 Dec at 09:15')
  assert.equal(fromWords('guest_chat'), 'the website chat')
})
