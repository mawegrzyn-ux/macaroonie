// Loyalty rules (shared/loyalty.js, migration 211): settings cleaned, points
// and stamps for a sale, what a reward takes off a basket or a till check,
// member numbers and card codes.
// Run: node --test shared/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normaliseProgramme, normaliseReward, normaliseStampCard, rewardProblems, stampCardProblems,
  pointsFor, stampsFor, stampProgress, rewardDiscount, tillDiscount, channelOn, spread,
  memberNo, validMemberNo, parseCardCode, cardCode, formatMemberNo, pointsText, rewardSummary, earnText,
  DEFAULT_TERMS, FEATURE_KEYS, DEFAULT_ACCOUNT_TERMS, accountsOpen, inProgramme, accountParts,
  signupWords, signupProblems, SIGNUP_BOXES,
} from '../loyalty.js'
import { businessNames, DEFAULT_NEWSLETTER } from '../businessNames.js'

const uuid = () => globalThis.crypto.randomUUID()

test('a programme: defaults, bounds and unknown keys dropped', () => {
  const d = normaliseProgramme({})
  assert.equal(d.name, 'Loyalty')
  assert.equal(d.points.per_pound, 1)
  assert.equal(d.points.expiry_months, null)
  assert.deepEqual(Object.keys(d.features).sort(), [...FEATURE_KEYS].sort())
  assert.equal(d.features.points, true)
  assert.equal(d.features.stamps, false)
  assert.equal(d.features.network, false, 'the Macaroonie-wide programme starts off')
  assert.deepEqual(d.channels.kiosk, { earn: true, redeem: true })
  assert.equal(d.venue_ids, null, 'every venue')
  assert.equal(d.signup.terms_text, '', 'no words of its own: guests see the default (signupWords())')
  const v = uuid()
  const p = normaliseProgramme({
    name: '  Thai Club ', points: { per_pound: 5000, min_spend_pence: -3, welcome: 50, expiry_months: 0 },
    features: { stamps: true, points: false, junk: true }, channels: { online: { earn: false } },
    venue_ids: [v, 'nope', v], card: { background: '#ABCDEF', text: 'red' }, extra: 1,
  })
  assert.equal(p.name, 'Thai Club')
  assert.equal(p.points.per_pound, 1000)
  assert.equal(p.points.min_spend_pence, 0)
  assert.equal(p.points.welcome, 50)
  assert.equal(p.points.expiry_months, 1)
  assert.equal(p.features.stamps, true)
  assert.equal(p.features.points, false)
  assert.equal('junk' in p.features, false)
  assert.deepEqual(p.channels.online, { earn: false, redeem: true })
  assert.deepEqual(p.venue_ids, [v])
  assert.equal(p.card.background, '#abcdef')
  assert.equal(p.card.text, null)
  assert.equal('extra' in p, false)
})

test('channelOn: the programme, the channel and the venue all count', () => {
  const v1 = uuid(), v2 = uuid()
  const prog = { enabled: true, settings: normaliseProgramme({ channels: { kiosk: { redeem: false } }, venue_ids: [v1] }) }
  assert.equal(channelOn(prog, 'till', 'earn', v1), true)
  assert.equal(channelOn(prog, 'kiosk', 'redeem', v1), false)
  assert.equal(channelOn(prog, 'till', 'earn', v2), false, 'a venue not taking part')
  assert.equal(channelOn({ ...prog, enabled: false }, 'till', 'earn', v1), false)
  assert.equal(channelOn(prog, 'phone', 'earn', v1), false)
})

test('rewards and stamp cards: cleaned, and their problems in words', () => {
  const r = normaliseReward({ kind: 'percent_off', value: 250, channels: ['kiosk', 'x'], points_cost: '300' })
  assert.equal(r.value, 100)
  assert.deepEqual(r.channels, ['kiosk'])
  assert.equal(r.points_cost, 300)
  const free = normaliseReward({ kind: 'free_item', item_ids: [] })
  assert.equal(free.value, null, 'a free dish is its price unless capped')
  assert.match(rewardProblems(free)[0], /Pick the dishes/)
  assert.deepEqual(rewardProblems(normaliseReward({ kind: 'amount_off', value: 300 })), [])
  assert.equal(normaliseReward({ kind: 'bogus' }).kind, 'amount_off')
  const c = normaliseStampCard({ stamps_needed: 1, earn: { per: 'item' } })
  assert.equal(c.stamps_needed, 2)
  assert.equal(stampCardProblems(c).length, 2)
  const visit = normaliseStampCard({ stamps_needed: 99, reward_id: uuid(), earn: { per: 'visit', item_ids: [uuid()] } })
  assert.equal(visit.stamps_needed, 50)
  assert.deepEqual(visit.earn.item_ids, [], 'a visit card earns on no dishes')
  assert.deepEqual(stampCardProblems(visit), [])
})

test('points for a spend: per pound, rounded down, a minimum spend', () => {
  const s = normaliseProgramme({ points: { per_pound: 10, min_spend_pence: 500 } })
  assert.equal(pointsFor(1299, s), 129)
  assert.equal(pointsFor(499, s), 0)
  assert.equal(pointsFor(-50, s), 0)
  assert.equal(pointsFor(1000, normaliseProgramme({})), 10)
})

test('stamps for a sale: per dish with meal parts, per visit, the cap', () => {
  const latte = uuid(), cake = uuid(), drinks = uuid()
  const card = normaliseStampCard({ stamps_needed: 8, reward_id: uuid(), earn: { per: 'item', item_ids: [latte], section_ids: [drinks] } })
  const sale = { spend_pence: 1500, lines: [
    { item_id: latte, qty: 2 },
    { item_id: cake, section_id: drinks, qty: 1 },
    { item_id: uuid(), qty: 3, parts: [{ item_id: latte }, { item_id: uuid() }] },
    { item_id: uuid(), qty: 5 },
  ] }
  assert.equal(stampsFor(card, sale), 2 + 1 + 3)
  assert.equal(stampsFor({ ...card, earn: { ...card.earn, max_per_sale: 4 } }, sale), 4)
  assert.equal(stampsFor({ ...card, is_active: false }, sale), 0)
  const visit = normaliseStampCard({ stamps_needed: 5, reward_id: uuid(), earn: { per: 'visit', min_spend_pence: 1000 } })
  assert.equal(stampsFor(visit, sale), 1)
  assert.equal(stampsFor(visit, { spend_pence: 900, lines: sale.lines }), 0)
  assert.deepEqual(stampProgress(card, 11), { count: 3, needed: 8, left: 5 })
})

test('spread: whole pence, never more than a line has', () => {
  assert.deepEqual(spread(100, [300, 100]), [75, 25])
  assert.deepEqual(spread(101, [100, 100, 100]).reduce((s, x) => s + x, 0), 101)
  assert.deepEqual(spread(50, [0, 0]), [0, 0])
  const out = spread(299, [100, 199])
  assert.deepEqual(out, [100, 199])
})

test('rewardDiscount: money off, percent off, a free dish, minimum spend', () => {
  const latte = uuid()
  const lines = [
    { item_id: latte, qty: 2, left_pence: 700 },
    { item_id: uuid(), qty: 1, left_pence: 1300 },
  ]
  const five = normaliseReward({ kind: 'amount_off', value: 500 })
  const r1 = rewardDiscount(five, lines)
  assert.equal(r1.discount_pence, 500)
  assert.equal(r1.lines.reduce((s, x) => s + x, 0), 500)
  assert.equal(rewardDiscount({ ...five, value: 5000 }, lines).discount_pence, 2000, 'never more than the basket')
  assert.equal(rewardDiscount(normaliseReward({ kind: 'percent_off', value: 10 }), lines).discount_pence, 200)
  const free = normaliseReward({ kind: 'free_item', item_ids: [latte] })
  const r3 = rewardDiscount(free, lines)
  assert.deepEqual(r3.lines, [350, 0], 'one latte free')
  const capped = rewardDiscount({ ...free, value: 300 }, lines)
  assert.equal(capped.discount_pence, 300)
  assert.match(rewardDiscount(free, [lines[1]]).error, /Add one of the dishes/)
  const min = normaliseReward({ kind: 'amount_off', value: 300, min_spend_pence: 2500 })
  assert.match(rewardDiscount(min, lines).error, /Spend £25.00/)
  assert.equal(rewardDiscount(five, [{ item_id: latte, qty: 1, left_pence: 0 }]).ok, false)
})

test('tillDiscount: the discount event a reward makes on a check', () => {
  const latte = uuid()
  const check = { lines: [{ id: 'L1', item_id: latte, qty: 2, unit_price: 350, modifiers: [] }, { id: 'L2', item_id: uuid(), qty: 1 }] }
  const totals = { net: 2000, lines: [{ id: 'L1', net: 700 }, { id: 'L2', net: 1300 }] }
  assert.deepEqual(tillDiscount(normaliseReward({ name: '£5 off', kind: 'amount_off', value: 500 }), check, totals).discount,
    { scope: 'check', line_ids: [], type: 'amount', value: 500, name: '£5 off' })
  assert.equal(tillDiscount(normaliseReward({ kind: 'amount_off', value: 9000 }), check, totals).discount.value, 2000)
  assert.equal(tillDiscount(normaliseReward({ kind: 'percent_off', value: 15 }), check, totals).discount.type, 'percent')
  const free = tillDiscount(normaliseReward({ name: 'Free latte', kind: 'free_item', item_ids: [latte] }), check, totals)
  assert.deepEqual(free.discount, { scope: 'line', line_ids: ['L1'], type: 'amount', value: 350, name: 'Free latte' })
  assert.equal(tillDiscount(normaliseReward({ kind: 'amount_off', value: 100 }), check, { net: 0, lines: [] }).ok, false)
})

test('member numbers carry a check digit; card codes are read from QR codes, links or typing', () => {
  const no = memberNo(1234)
  assert.equal(no.length, 9)
  assert.equal(validMemberNo(no), true)
  assert.equal(validMemberNo(no.slice(0, 8) + ((Number(no[8]) + 1) % 10)), false, 'a typo is caught')
  assert.equal(formatMemberNo('000012343'), '000 012 343')
  const token = 'aB3dE5fG7hJ9kL1mN3pQ5r'
  assert.deepEqual(parseCardCode(cardCode(token)), { token })
  assert.deepEqual(parseCardCode('https://thai.macaroonie.com/loyalty/c/' + token), { token })
  assert.deepEqual(parseCardCode(' ' + no.slice(0, 3) + ' ' + no.slice(3, 6) + '-' + no.slice(6) + ' '), { member_no: no })
  assert.equal(parseCardCode('ML1.short'), null)
  assert.equal(parseCardCode('hello'), null)
  assert.equal(parseCardCode(''), null)
})

test('words: points and reward summaries', () => {
  const s = normaliseProgramme({ points: { label: 'beans' } })
  assert.equal(pointsText(1250, s), '1,250 beans')
  assert.equal(pointsText(1, s), '1 bean')
  assert.equal(rewardSummary({ kind: 'amount_off', value: 500 }), '£5 off')
  assert.equal(rewardSummary({ kind: 'amount_off', value: 250 }), '£2.50 off')
  assert.equal(rewardSummary({ kind: 'percent_off', value: 20 }), '20% off')
  const id = uuid()
  assert.equal(rewardSummary({ kind: 'free_item', item_ids: [id], section_ids: [] }, { [id]: 'Latte' }), 'A free Latte')
})

test('earnText: how points are earned, one point or many', () => {
  assert.equal(earnText(normaliseProgramme({})), 'Earn 1 point for every £1 you spend.')
  assert.equal(earnText(normaliseProgramme({ points: { label: 'beans', per_pound: 10, welcome: 1 } })), 'Earn 10 beans for every £1 you spend, and 1 bean when you join.')
  assert.equal(earnText(normaliseProgramme({ points: { per_pound: 2, welcome: 1500 } })), 'Earn 2 points for every £1 you spend, and 1,500 points when you join.')
  assert.equal(earnText(null), '')
})

test('card looks: kept valid, at most eight, ids unique; a member\'s colours follow their look while it is offered', async () => {
  const { normaliseProgramme, memberCardColours, cardColours, MAX_CARD_THEMES, readableOn } = await import('../loyalty.js')
  const s = normaliseProgramme({ themes: [
    { id: 'A Look!', name: 'One', background: '#000000' },
    { id: 'a-look', name: 'Two', background: '#ffffff', accent: '#ff0000' },
    { name: '', background: '#123456' },
    { name: 'Bad', background: 'red' },
    ...Array.from({ length: 10 }, (_, i) => ({ name: 'More ' + i, background: '#111111' })),
  ] })
  assert.equal(s.themes.length, MAX_CARD_THEMES)
  assert.deepEqual(s.themes.slice(0, 3).map(t => t.id), ['alook', 'a-look', 'look-3'])
  assert.equal(new Set(s.themes.map(t => t.id)).size, s.themes.length, 'ids unique')
  assert.deepEqual(memberCardColours(s, {}, 'a-look'), { background: '#ffffff', text: '#111111', accent: '#ff0000' })
  assert.deepEqual(memberCardColours(s, { primary: '#336699' }, 'gone'), cardColours(s, { primary: '#336699' }))
  assert.equal(readableOn('#000000'), '#ffffff')
  assert.deepEqual(normaliseProgramme({}).themes, [])
})

// Guest accounts apart from the points programme (migration 325, docs/VOUCHERS.md section 3).
test('accounts: open while the programme is on or accounts are open; in the programme once joined', () => {
  assert.equal(accountsOpen(null), false)
  assert.equal(accountsOpen({ enabled: false, accounts_open: false }), false)
  assert.equal(accountsOpen({ enabled: true, accounts_open: false }), true, 'the programme on: accounts are open')
  assert.equal(accountsOpen({ enabled: false, accounts_open: true }), true, 'opened for vouchers with the programme off')
  assert.equal(inProgramme(null), false)
  assert.equal(inProgramme({ loyalty_joined_at: null }), false, 'an account only')
  assert.equal(inProgramme({ loyalty_joined_at: '2026-11-30T10:00:00Z' }), true)
})

// The joining words on the names rule (docs/BUSINESS_NAMES.md 2.4, pull request 5).
test('joining words: their own words or the default, the group\'s names filled in by the names rule', () => {
  const d = normaliseProgramme({})
  assert.deepEqual([d.signup.terms_text, d.signup.marketing_text, d.signup.account_terms_text], ['', '', ''], 'stored as typed: empty')
  assert.equal(normaliseProgramme({ signup: { account_terms_text: '  Keep my vouchers at {brand}.  ' } }).signup.account_terms_text, 'Keep my vouchers at {brand}.')
  assert.equal(normaliseProgramme({ signup: { terms_text: 'x'.repeat(900) } }).signup.terms_text.length, 900, 'never cut short: refused in words instead')
  // The rule's names: the Brand name, else the Account name; the Legal business name, else the Brand name.
  const thai = businessNames({ account_name: 'Thai Kitchen' })
  const w = signupWords(d, thai)
  assert.equal(w.terms_text, DEFAULT_TERMS)
  assert.equal(w.account_terms_text, 'I agree to make an account with Thai Kitchen. My name and email are used to keep my vouchers. I can delete my account at any time.')
  assert.match(DEFAULT_ACCOUNT_TERMS, /\{brand\}/)
  assert.equal(w.marketing_text, thai.newsletter.filled, 'the newsletter box empty: the group\'s sentence')
  assert.equal(w.marketing_text, DEFAULT_NEWSLETTER.replace('{brand}', 'Thai Kitchen'))
  // The group's own newsletter sentence (Settings > Your business) and a Legal business name.
  const ltd = businessNames({ account_name: 'Acct', brand_name: 'One Thai', legal_name: 'One Thai Restaurants Ltd', newsletter_text: 'News from {brand}, sent by {legal_name}.' })
  assert.equal(signupWords(d, ltd).marketing_text, 'News from One Thai, sent by One Thai Restaurants Ltd.')
  // Every box takes both names; a box's own words win over the group's sentence.
  const own = normaliseProgramme({ signup: {
    terms_text: 'I agree {legal_name} keeps my points.', marketing_text: 'Tell me about {brand} offers.', account_terms_text: '{brand} and {brand}',
  } })
  assert.deepEqual(signupWords(own, ltd), {
    terms_text: 'I agree One Thai Restaurants Ltd keeps my points.',
    marketing_text: 'Tell me about One Thai offers.',
    account_terms_text: 'One Thai and One Thai',
  })
  // No Legal business name: {legal_name} is the Brand name. Plain text: the page escapes it.
  const amp = businessNames({ account_name: 'Smith & Sons' })
  assert.equal(signupWords(own, amp).terms_text, 'I agree Smith & Sons keeps my points.')
  // Other placeholders are left alone.
  assert.equal(signupWords(normaliseProgramme({ signup: { terms_text: 'At {venue}, {brand}.' } }), thai).terms_text, 'At {venue}, Thai Kitchen.')
})

test('joining words: a misspelt placeholder and text over a box\'s limit are refused in words, under their box', () => {
  assert.deepEqual(signupProblems(normaliseProgramme({}).signup), {}, 'empty boxes are fine')
  assert.deepEqual(signupProblems({ terms_text: 'I agree with {brand} and {legal_name}.' }), {})
  const p = signupProblems({
    terms_text: 'I agree with {brnad}.',
    marketing_text: 'N'.repeat(SIGNUP_BOXES.marketing_text.max + 3),
    account_terms_text: 'Made in {year} by {legal name}.',
  })
  assert.deepEqual(p.terms_text, ['{brnad} isn\'t a name we can fill in: use {brand} or {legal_name}'])
  assert.deepEqual(p.marketing_text, ['The newsletter sentence is 403 characters long: the most is 400. Take 3 out.'])
  assert.deepEqual(p.account_terms_text, [
    '{year} isn\'t a name we can fill in: use {brand} or {legal_name}',
    '{legal name} isn\'t a name we can fill in: use {brand} or {legal_name}',
  ], '{year} is the footer\'s only')
  assert.deepEqual(Object.keys(signupProblems({ terms_text: 'x'.repeat(601) })), ['terms_text'])
  assert.match(signupProblems({ terms_text: 'x'.repeat(601) }).terms_text[0], /^What guests agree to is 601 characters long/)
})

test('accountParts: the card, points and wallet only in the programme; Join while on and not in it; vouchers while accounts are open', () => {
  const settings = normaliseProgramme({ features: { points: true, stamps: true, rewards: true, wallet_apple: true } })
  const on = { enabled: true, accounts_open: false, settings }
  const offOpen = { enabled: false, accounts_open: true, settings }
  const joined = { loyalty_joined_at: '2026-11-01T00:00:00Z' }
  const account = { loyalty_joined_at: null }
  const a = accountParts(on, joined)
  assert.deepEqual([a.card, a.points, a.stamps, a.rewards, a.wallet, a.join, a.vouchers], [true, true, true, true, true, false, false])
  const b = accountParts(on, account, { vouchers: true })
  assert.deepEqual([b.card, b.points, b.stamps, b.rewards, b.wallet, b.join], [false, false, false, false, false, true], 'an account only is asked to join')
  assert.equal(b.vouchers, true, 'the programme on also opens accounts')
  const c = accountParts(offOpen, joined, { vouchers: true })
  assert.deepEqual([c.card, c.points, c.join, c.vouchers], [false, false, false, true], 'the programme off: an account for everyone, no Join')
  assert.equal(accountParts(offOpen, account, { vouchers: false }).vouchers, false, 'vouchers off')
  assert.equal(accountParts({ enabled: false, accounts_open: false, settings }, joined, { vouchers: true }).vouchers, false, 'accounts closed')
  const noPoints = accountParts({ enabled: true, settings: normaliseProgramme({ features: { points: false, stamps: false } }) }, joined)
  assert.deepEqual([noPoints.card, noPoints.points, noPoints.stamps, noPoints.wallet], [true, false, false, false])
  assert.equal(accountParts(on, null).join, false, 'signed out: nothing to join yet')
})

