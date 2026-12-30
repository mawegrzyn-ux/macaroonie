// Digital signage (shared/signage.js, docs/SIGNAGE.md): times past midnight, what shows
// when nothing is on, the parts that fill themselves in, messages, the starting points.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blockLive, emptyBlocks, fillBlocks, hoursRows, messageHtml, messageNow, offerNow, openNow, qrAddress, reviewNow } from '../signage.js'
import { BLOCK_DEFAULTS, BLOCK_HINTS, BLOCK_LABELS, BLOCK_TYPES, boardContext, boardOnAt, itemsOnAt, normalizeBoard, renderBlockInner, renderBoardHtml, venuesShowing } from '../screenLayout.js'
import { BOARD_STARTS, startBoard } from '../screenBoards.js'

const at = (date, dow, hhmm) => ({ date, dow, minutes: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) })
const WED = '2026-12-30'

test('a time past midnight is the evening before\'s: its weekday and its date', () => {
  const s = { from: WED, until: WED, times: [{ days: [3], start: '22:00', end: '02:00' }] }
  assert.equal(boardOnAt(s, at(WED, 3, '21:59')), false)
  assert.equal(boardOnAt(s, at(WED, 3, '22:00')), true)
  assert.equal(boardOnAt(s, at(WED, 3, '01:00')), false, 'that is Tuesday\'s night')
  assert.equal(boardOnAt(s, at('2026-12-31', 4, '01:59')), true)
  assert.equal(boardOnAt(s, at('2026-12-31', 4, '02:00')), false)
  assert.equal(boardOnAt(s, at('2026-12-31', 4, '23:00')), false)
  assert.equal(boardOnAt({ from: null, until: null, times: [{ days: [3], start: '11:00', end: '15:00' }] }, at(WED, 3, '15:00')), false, 'the end isn\'t in it')
})

test('what shows when nothing is on, and a turn within its own times', () => {
  const day = (start, end) => ({ times: [{ days: [0, 1, 2, 3, 4, 5, 6], start, end }] })
  const items = [{ id: 'a', schedule: day('12:00', '15:00') }, { id: 'b', schedule: day('13:00', '20:00'), within: day('18:00', '23:00') }, { id: 'f', fallback: true }]
  const on = t => itemsOnAt(items, at(WED, 3, t)).map(i => i.id).join()
  assert.deepEqual([on('12:30'), on('14:00'), on('19:00'), on('21:00')], ['a', 'a', 'b', 'f'])
})

const HOURS = [1, 2, 3, 4, 5].flatMap(d => [{ day_of_week: d, opens_at: '12:00', closes_at: '15:00' }, { day_of_week: d, opens_at: '18:00', closes_at: '01:00' }])
test('opening times: the week from today on, with the days that differ', () => {
  const live = { hours: HOURS, special: [{ date: '2027-01-01', hours: [], usual: false }, { date: '2026-12-31', hours: [{ opens_at: '12:00', closes_at: '16:00' }], usual: false }, { date: WED, hours: [], usual: true }] }
  live.special = live.special.filter(s => s.date !== WED)
  const rows = hoursRows(live, { date: WED, dow: 3 })
  assert.deepEqual(rows.map(r => r.day), ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])
  const by = Object.fromEntries(rows.map(r => [r.day, r]))
  assert.deepEqual([by.Wednesday.today, by.Wednesday.times], [true, '12:00 to 15:00, 18:00 to 01:00'])
  assert.deepEqual([by.Thursday.times, by.Thursday.note], ['12:00 to 16:00', '31 December'])
  assert.deepEqual([by.Friday.closed, by.Friday.note], [true, '1 January'])
  assert.deepEqual([by.Monday.date, by.Saturday.closed], ['2027-01-04', true])
  const now = (date, dow, t) => openNow(live, at(date, dow, t))
  assert.equal(now(WED, 3, '11:00'), 'Opens at 12:00')
  assert.equal(now(WED, 3, '12:00'), 'Open until 15:00')
  assert.equal(now(WED, 3, '16:00'), 'Opens at 18:00')
  assert.equal(now(WED, 3, '23:59'), 'Open until 01:00')
  assert.equal(now('2026-12-31', 4, '00:30'), 'Open until 01:00', 'still Wednesday\'s evening')
  assert.equal(now('2026-12-31', 4, '17:00'), 'Closed now')
  assert.equal(now('2027-01-01', 5, '12:30'), 'Closed today')
  // Past midnight after an evening that was closed, and a day with only its covers changed.
  assert.equal(now('2027-01-02', 6, '00:30'), 'Closed today')
  assert.equal(openNow({ hours: HOURS, special: [{ date: WED, hours: [{ opens_at: '12:00', closes_at: '13:00' }], usual: true }] }, at(WED, 3, '14:00')), 'Open until 15:00')
})

test('the offer that is on, and the review whose turn it is', () => {
  const offers = [{ id: 'p', name: 'Lunch', schedule: { times: [{ days: [3], start: '12:00', end: '15:00' }] } }, { id: 'q', name: 'Gone', schedule: { until: '2026-01-01' } }]
  assert.equal(offerNow({ offers }, at(WED, 3, '13:00')).id, 'p')
  assert.equal(offerNow({ offers }, at(WED, 3, '16:00')), null)
  const both = { offers: [{ id: 'o', online_only: true }, { id: 't' }] }
  assert.deepEqual([null, 'o'].map(offer_id => blockLive({ type: 'offer', opts: { offer_id } }, both).offers.map(p => p.id)), [['t'], ['o']])
  const reviews = [{ text: 'a' }, { text: 'b' }]
  assert.deepEqual([0, 19_999, 20_000, 40_000].map(t => reviewNow({ reviews }, t, 20).text), ['a', 'a', 'b', 'a'])
  assert.equal(reviewNow({ reviews: [] }, 0), null)
})

const INFO = {
  venue: { name: 'Ware <b>', address: ['1 Star Street'], phone: '01920', website: 'x.test' }, links: { website: 'https://x.test', review: null },
  hours: HOURS, special: [], reviews: [{ rating: 5, text: 'Lovely', name: 'Jo' }, { rating: 3, text: 'So so', name: 'Al' }], offers: [{ id: 'p', name: 'Two for one', text: 'Mains', terms: '', schedule: {} }],
}
const layoutOf = (type, opts = {}) => ({ blocks: [{ id: 'x', type, x: 0, y: 0, w: 600, h: 500, opts: { ...BLOCK_DEFAULTS[type].opts, ...opts } }] })
const draw = (layout, data = {}) => { const ctx = boardContext(layout, { now: new Date('2026-12-30T13:00:00Z'), ...data }); return renderBlockInner(ctx.board.blocks[0], ctx) }

test('a part draws what its venue has; filled in on a screen as in the designer, never an example there', () => {
  const says = { qr: '<svg', opening_times: 'Open until 15:00', venue_details: 'Ware &lt;b&gt;', review: 'Lovely', offer: 'Two for one' }
  for (const [type, words] of Object.entries(says)) {
    const sent = draw(fillBlocks(layoutOf(type), INFO))
    assert.ok(sent.includes(words), type)
    assert.equal(sent, draw(layoutOf(type), { info: INFO }), type + ': the designer and the screen agree')
    assert.ok(!sent.includes('data-sample'))
    assert.ok(draw(layoutOf(type)).includes('data-sample="tag"'), type + ': with no venue it is marked as an example')
    const none = { venue: {}, links: {}, hours: [], special: [], reviews: [], offers: [] }
    assert.equal(draw(fillBlocks(layoutOf(type), none)), '', type + ': nothing to show, nothing drawn')
  }
  assert.deepEqual(blockLive({ type: 'review', opts: { min_rating: 5 } }, INFO).reviews.map(r => r.name), ['Jo'])
  assert.deepEqual(blockLive({ type: 'offer', opts: { offer_id: 'other' } }, INFO).offers, [])
  const filled = fillBlocks(layoutOf('review'), INFO)
  assert.ok(!('live' in emptyBlocks(filled).blocks[0].opts) && 'live' in filled.blocks[0].opts)
})

test('a QR code leads only to a web address', () => {
  assert.equal(qrAddress({ url: 'https://x.test/jobs' }), 'https://x.test/jobs')
  for (const url of ['javascript:alert(1)', '/jobs', '']) assert.equal(qrAddress({ url }), null)
  assert.equal(qrAddress({ to: 'review', url: 'https://typed.test' }, { url: null }), null)
  assert.ok(draw(layoutOf('qr', { to: 'address', url: 'https://x.test', label: 'Scan <me>' })).includes('Scan &lt;me&gt;'))
  assert.equal(draw(layoutOf('qr', { to: 'address', url: 'https://x.test/' + 'a'.repeat(3000) })), '', 'longer than a code holds')
})

test('the message on now is the newest that isn\'t over, its words as words', () => {
  const m = [{ id: 'old', ends_at: '2026-12-30T12:00:00Z' }, { id: 'now', ends_at: '2026-12-30T14:00:00Z' }, { id: 'always', ends_at: null }]
  const on = iso => messageNow(m, Date.parse(iso))?.id
  assert.deepEqual([on('2026-12-30T11:00:00Z'), on('2026-12-30T12:00:00Z'), on('2026-12-30T14:00:00Z')], ['old', 'now', 'always'])
  assert.equal(messageNow(undefined, 0), null)
  for (const look of ['strip', 'full']) assert.ok(messageHtml({ words: '<i>Hi</i>', look }, 1920, 1080).includes('&lt;i&gt;Hi'))
  const size = words => Number(/font-size:(\d+)px/.exec(messageHtml({ words, look: 'full' }, 1920, 1080))[1])
  assert.ok(size('x'.repeat(200)) < size('Closed') && size('x'.repeat(200)) >= 48)
})

test('every starting point is a board as it is saved, inside its edges, at any shape', () => {
  const menu = { id: '11111111-1111-4111-8111-111111111111', sections: [{ id: 's', title: 'Mains', items: [{ id: 'i', name: 'Soup', price_pence: 500 }] }] }
  for (const [width, height] of [[1920, 1080], [1080, 1920], [3840, 2160], [720, 1280], [1000, 1000]]) {
    for (const { key } of BOARD_STARTS) {
      const layout = startBoard(key, { width, height, menu, look: { background: '#112233', accent_color: '#ff0000' } })
      const board = normalizeBoard(layout, width, height)
      assert.equal(board.background, '#112233')
      assert.equal(board.blocks.length, layout.blocks.length)
      assert.equal(new Set(board.blocks.map(b => b.id)).size, board.blocks.length)
      assert.equal(!!board.blocks.length, key !== 'empty', key)
      for (const b of board.blocks) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= width + 1 && b.y + b.h <= height + 1, `${key} ${width}x${height}: ${b.type} ${JSON.stringify(b)}`)
      assert.ok(renderBoardHtml(boardContext(layout, { width, height, menus: [menu], info: INFO })))
    }
  }
  for (const t of BLOCK_TYPES) assert.ok(BLOCK_LABELS[t] && BLOCK_HINTS[t] && BLOCK_DEFAULTS[t], t)
})

test('a venue\'s own playlist in the group\'s playlist shows at that venue', () => {
  const [V, W] = [{ id: 'v', name: 'V' }, { id: 'w', name: 'W' }]
  const lists = {
    venues: [V, W], walls: [], screens: [{ venue_id: 'v', playlist_id: 'g' }, { venue_id: 'w', playlist_id: 'g' }],
    playlists: [{ id: 'g', items: [{ venue_turn: true }], fallback_design_id: 'quiet' }, { id: 'own', venue_id: 'v', in_turn: true, items: [{ design_id: 'quiz' }] }],
  }
  const at2 = m => venuesShowing(m, lists).map(v => v.id)
  assert.deepEqual([at2({ designId: 'quiz' }), at2({ playlistId: 'own' }), at2({ designId: 'quiet' }), at2({ designId: 'no' })], [['v'], ['v'], ['v', 'w'], []])
})
