// Kiosk reports in words, redrawn (Counter step 6):
// admin/src/components/pos/kioskWords.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kioskSentence } from '../../admin/src/components/pos/kioskWords.js'

const w = { money: p => '£' + (p / 100).toFixed(2), dayLabel: d => d.slice(8) + ' Dec' }

test('kiosk reports: visits, then the orders and what they came to', () => {
  const at = { from: '2026-12-17', to: '2026-12-23', today: '2026-12-23', ...w }
  assert.equal(kioskSentence({ sessions: 0 }, at), 'No visits from 17 Dec to today.')
  assert.equal(kioskSentence({ sessions: 23, ordered: 14, revenue: 25825 }, at), '23 visits from 17 Dec to today. 14 orders, £258.25 in all.')
  assert.equal(kioskSentence({ sessions: 1, ordered: 0 }, { ...at, from: '2026-12-23' }), '1 visit today. Nobody ordered.')
  assert.equal(kioskSentence({ sessions: 2, ordered: 1, revenue: 900 }, { ...at, from: '2026-12-20', to: '2026-12-20' }), '2 visits on 20 Dec. 1 order, £9.00 in all.')
})
