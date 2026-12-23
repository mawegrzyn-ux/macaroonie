// The office's Loyalty page, redrawn (Counter step 7): how the programme
// stands and what stops it working (components/loyalty/loyaltyWords.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../../admin/src/components/loyalty/loyaltyWords.js'

test('the page says whether it is on, and who joined', () => {
  const say = (enabled, figures) => words.loyaltySentence({ programme: { enabled }, figures })
  assert.equal(say(false, { members: 0 }), 'Loyalty is off: nobody can join, earn or spend.')
  assert.equal(say(false, { members: 1240 }), 'Loyalty is off: nobody can join, earn or spend. Your 1,240 members are kept.')
  assert.equal(say(true, { members: 0 }), 'Loyalty is on. Nobody has joined yet.')
  assert.equal(say(true, { members: 12, joined_30d: 1 }), '12 members. 1 person joined in the last 30 days.')
})

test('what stops it working is said, with where to put it right', () => {
  const wallet = { apple: { available: false }, google: { available: true } }
  const programme = features => ({ settings: { features, points: { label: 'stars' } } })
  const base = { rewards: [], stamp_cards: [], wallet }
  assert.deepEqual(words.toSortOut({ ...base, programme: programme({ points: true, rewards: true }) }).map(x => x.tab), ['rewards'])
  assert.match(words.toSortOut({ ...base, programme: programme({ points: true, rewards: true }) })[0].text, /bought with stars yet/)
  assert.deepEqual(words.toSortOut({ ...base, programme: programme({ wallet_apple: true }) }).map(x => x.tab), ['wallet'])
  assert.deepEqual(words.toSortOut({ ...base, programme: programme({ wallet_google: true }) }), [])
  const broken = { is_active: true, name: 'Free tea', problems: ['Its dish is gone'], points_cost: 50 }
  assert.deepEqual(words.toSortOut({ ...base, rewards: [broken], programme: programme({ points: true, rewards: true }) }),
    [{ what: 'The reward "Free tea"', text: 'Its dish is gone.', tab: 'rewards' }])
  // One switched off can't stop anything, and can't be bought either.
  assert.deepEqual(words.toSortOut({ ...base, rewards: [{ ...broken, is_active: false }], programme: programme({ points: true, rewards: true }) }).map(x => x.what), ['Rewards'])
})

test('a reward and a stamp card in a line', () => {
  assert.equal(words.rewardLine({ summary: '£5 off', points_cost: 1200 }, 'points'), '£5 off, for 1,200 points')
  assert.equal(words.rewardLine({ summary: 'A free dish' }, 'points'), 'A free dish, from a stamp card or staff only')
  assert.equal(words.stampCardLine({ stamps_needed: 5, earn: { per: 'item' } }, 'Free coffee'), '5 stamps, one for each dish. A full card gives Free coffee.')
  assert.equal(words.stampCardLine({ stamps_needed: 1, earn: { per: 'visit' } }), '1 stamp, one for each visit. A full card gives nothing yet.')
})

test('an action with no answer may have been done; one that was refused was not', () => {
  assert.equal(words.lostAnswer(new TypeError('Failed to fetch')), true)
  assert.equal(words.lostAnswer({ status: 504 }), true)
  assert.equal(words.lostAnswer({ status: 422 }), false)
  assert.equal(words.lostAnswer(null), false)
})
