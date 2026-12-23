// The Platform page's words (Counter step 8):
// admin/src/components/platform/platformWords.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/platform/platformWords.js'

test('the groups in a sentence', () => {
  const g = (extra) => ({ is_active: true, plan: 'starter', venue_count: 1, user_count: 2, ...extra })
  assert.equal(w.platformSentence([g(), g({ plan: 'pro', venue_count: 3 }), g({ is_active: false })]), '2 restaurant groups switched on, with 5 venues and 6 logins in all. 1 on Pro or Enterprise.')
  assert.equal(w.platformSentence([g()]), '1 restaurant group switched on, with 1 venue and 2 logins in all. All on Starter.')
})

test('a fee and a limit are read as typed, or refused: an empty box is never 0', () => {
  assert.equal(w.feeOf('4.5'), 4.5)
  assert.equal(w.feeOf('4,5'), 4.5)
  assert.equal(w.feeOf('0'), 0)
  for (const bad of ['', ' ', '21', '-1', 'x', '1.2.3']) assert.equal(w.feeOf(bad), null, bad)
  assert.equal(w.limitOf('2,000,000'), 2_000_000)
  assert.equal(w.limitOf('0'), 0)
  for (const bad of ['', '1.5', '1000000001', 'x']) assert.equal(w.limitOf(bad), null, bad)
})

test('a saved key says who, when and its last four, never more', () => {
  assert.equal(w.savedWords({ hint: 'ab12', updated_by: 'jo@example.com', updated_at: null }), 'Saved here, ending ab12, by jo@example.com.')
  assert.equal(w.makerLine({ has_key: false }), 'No key.')
  assert.match(w.makerLine({ has_key: true, key_hint: 'zz99', updated_at: '2026-12-03T10:00:00Z', is_default: true }), /^Key ending zz99, saved on 3 Dec 2026\. Pepper's first choice\.$/)
})

test("a group's use: a limit of 0 stops its chats", () => {
  const t = { monthly_token_limit: 2_000_000, chat_units: 500_000, mcp_calls: 1, staff_enabled: true, guest_mcp_enabled: false, guest_chat_enabled: true, web_search: true }
  assert.equal(w.usedPct(t), 25)
  assert.equal(w.usageLine(t), '25% of the limit used: 500,000 chat units. 1 call from AI apps. On for staff, website chat, web search.')
  assert.match(w.usageLine({ ...t, monthly_token_limit: 0 }), /^The limit is 0, so chats are stopped/)
  assert.match(w.usageLine({ ...t, staff_enabled: false, guest_chat_enabled: false }), /Everything is off\.$/)
  assert.equal(w.monthWords('2026-12-01'), 'December 2026')
})

test('how often a job runs', () => {
  assert.equal(w.everyWords(null), 'When asked')
  assert.equal(w.everyWords(60), 'Every 60 seconds')
  assert.equal(w.everyWords(900), 'Every 15 minutes')
  assert.equal(w.everyWords(86400), 'Every 24 hours')
  assert.equal(w.interestLine({ sites: '1', created_at: '2026-12-03T10:00:00Z' }).startsWith('1 site. Sent 3 Dec 2026'), true)
})
