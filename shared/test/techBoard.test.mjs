import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEVICE_ONLINE_MS, SCREEN_ONLINE_MS, seenState, deviceOnline, agoText, printerState, deviceState,
  techTiles, techModel, techHealth, screenTiles, seenText, TECH_KINDS, TONES, TONE_MARKS, TONE_LABELS, hubCopy, mutedWords,
  ageTiles, nextTileChange, copyFresh, screenState,
} from '../techBoard.js'

const now = Date.parse('2026-11-22T12:00:00Z')
const ago = ms => new Date(now - ms).toISOString()

test('online: seen within the cut-off; never seen or not linked is neither', () => {
  assert.equal(seenState(ago(60_000), DEVICE_ONLINE_MS, { now }), 'online')
  assert.equal(seenState(ago(DEVICE_ONLINE_MS + 1), DEVICE_ONLINE_MS, { now }), 'offline')
  assert.equal(seenState(null, DEVICE_ONLINE_MS, { now }), 'never')
  assert.equal(seenState(ago(1000), DEVICE_ONLINE_MS, { linked: false, now }), 'never', 'not linked')
  assert.equal(seenState(ago(149_000), SCREEN_ONLINE_MS, { now }), 'online')
  assert.equal(seenState(ago(151_000), SCREEN_ONLINE_MS, { now }), 'offline', 'screens have the shorter cut-off')
  assert.equal(deviceOnline({ paired: true, last_seen_at: ago(1000) }, now), true)
  assert.equal(deviceOnline({ paired: false, last_seen_at: ago(1000) }, now), false)
  assert.equal(deviceOnline({ secret_hash: 'x', last_seen_at: ago(1000) }, now), true, 'a raw row: linked by its secret')
})

test('how long ago, in words', () => {
  assert.equal(agoText(null, now), 'never')
  assert.equal(agoText(ago(20_000), now), 'just now')
  assert.equal(agoText(ago(4 * 60_000), now), '4 min ago')
  assert.equal(agoText(ago(2 * 3600_000), now), '2 h ago')
  assert.equal(agoText(ago(3 * 86400_000), now), '19 Nov')
  // Whole ones gone by, as the list beside it says "1 hour".
  assert.equal(agoText(ago(100 * 60_000), now), '1 h ago')
  assert.equal(agoText(ago(46.6 * 60_000), now), '46 min ago')
})

// A venue's board as GET /api/tech-board/venues/:venueId gives it.
function board() {
  const hub = { id: 'h1', kind: 'hub', name: 'Hub', paired: true, last_seen_at: ago(30_000), app_version: '2.1', last_action: { at: ago(60_000), what: 'report' }, copy_on: true, copy_at: ago(3 * 60_000) }
  return {
    devices: [
      hub,
      { id: 't1', kind: 'terminal', name: 'Till 1', paired: true, last_seen_at: ago(20 * 60_000), last_action: null },
      { id: 't2', kind: 'terminal', name: 'Till 2', paired: true, last_seen_at: ago(10_000), app_version: '1.4', last_action: { at: ago(60_000), what: 'event' } },
      { id: 't3', kind: 'terminal', name: 'Till 3', paired: false, last_seen_at: null, last_action: null },
      { id: 'k1', kind: 'kds', name: 'Grill', paired: true, last_seen_at: null, last_action: null },
      { id: 'q1', kind: 'kiosk', name: 'Kiosk', paired: true, last_seen_at: ago(5000), last_action: { at: ago(9 * 60_000), what: 'order' } },
    ],
    printers: [
      { id: 'p1', name: 'Kitchen', is_active: true, connection: 'hub', host: '10.0.0.9', status: { online: true }, status_at: ago(60_000), jobs: { waiting: 1, failed: 3 }, last_job: { at: ago(120_000), status: 'failed', error: 'Paper jam' } },
      { id: 'p2', name: 'Bar', is_active: true, connection: 'hub', host: '10.0.0.8', status: { online: false, error: 'ECONNREFUSED 10.0.0.8' }, status_at: ago(4 * 60_000), jobs: { waiting: 0, failed: 0 }, last_job: null },
      { id: 'p3', name: 'Old', is_active: false, connection: 'hub', host: '10.0.0.7', jobs: { waiting: 0, failed: 0 } },
    ],
    card_readers: [
      { id: 'c1', name: 'Card A', model: 'S700', serial: 'SER-1', last_payment: { at: ago(60_000), kind: 'payment', status: 'approved', amount: 1250 } },
      { id: 'c2', name: 'Card B', model: null, serial: null, last_payment: null },
    ],
    screens: [
      { id: 's1', name: 'Menu', short_code: 'AB12', paired: true, state: 'online', last_seen_at: ago(30_000), app_version: '1.5.0', error: null, showing: 'Lunch' },
      { id: 's2', name: 'Board', short_code: null, paired: true, state: 'offline', last_seen_at: ago(30 * 60_000), error: null },
    ],
  }
}

test('tiles: each piece of kit with its tone, its word and where it is set up', () => {
  const tiles = techTiles(board(), { now })
  const t = Object.fromEntries(tiles.map(x => [x.key, x]))
  assert.equal(tiles.length, 12, 'the switched-off printer is left out')
  assert.deepEqual([t['till:t1'].tone, t['till:t1'].word], ['bad', 'Offline'])
  assert.deepEqual([t['till:t2'].tone, t['till:t2'].word], ['ok', 'Online'])
  assert.deepEqual([t['till:t3'].tone, t['till:t3'].word], ['muted', 'Not linked'])
  assert.deepEqual([t['kitchen:k1'].tone, t['kitchen:k1'].word], ['warn', 'Waiting'], 'linked, never heard from')
  assert.equal(t['kiosk:q1'].detail, 'Last order 9 min ago')
  // Failed tickets today: a printer that reports Ready needs a look, with the number.
  assert.deepEqual([t['printer:p1'].tone, t['printer:p1'].word, t['printer:p1'].count], ['warn', '3 failed', 3])
  assert.match(t['printer:p1'].status, /3 failed today/)
  assert.deepEqual([t['printer:p2'].tone, t['printer:p2'].word], ['bad', 'Offline'])
  assert.deepEqual([t['card:c1'].tone, t['card:c1'].word], ['ok', 'Working'])
  assert.deepEqual([t['card:c2'].tone, t['card:c2'].word], ['muted', 'Quiet'])
  assert.deepEqual([t['screen:s1'].tone, t['screen:s2'].tone], ['ok', 'bad'])
  assert.equal(t['screen:s1'].name, 'Menu (AB12)')
  assert.equal(t['till:t2'].link, '/pos/tills')
  assert.equal(t['screen:s1'].link, '/screens')
  // The detail panel's facts.
  const facts = x => Object.fromEntries(x.facts.map(f => [f.label, f.value]))
  assert.equal(facts(t['till:t2'])['App version'], '1.4')
  assert.equal(facts(t['printer:p1'])['Failed today'], '3')
  assert.match(facts(t['card:c1'])['Last payment'], /approved, £12\.50/)
  // The hub's copy for trading offline: 3 of 15 minutes old.
  assert.deepEqual(t['hub:h1'].ring, hubCopy(board().devices[0], now))
  assert.equal(t['hub:h1'].ring.fresh, 0.8)
  assert.equal(hubCopy({ copy_on: false }, now), null, 'Hub first off: no ring')
})

test('a printer reads the same on the Printers page and the board', () => {
  const b = board()
  const setup = { devices: b.devices }
  assert.deepEqual(printerState(b.printers[1], setup, now), ['Not answering: ECONNREFUSED 10.0.0.8 (4 min ago)', 'bad', 'Offline'])
  assert.deepEqual(printerState({ is_active: true, connection: 'hub', host: '' }, setup, now), ['Type its address on the network', 'warn', 'Set up'])
  assert.deepEqual(printerState({ is_active: true, connection: 'hub', host: 'x' }, { devices: [] }, now).slice(1), ['warn', 'No hub'], 'no hub to print through')
  assert.deepEqual(printerState({ is_active: false }, setup, now), ['Switched off', 'muted', 'Off'])
  assert.deepEqual(deviceState({ paired: true, last_seen_at: ago(10_000), app_version: '3' }, now), ['Online · 3', 'ok', 'Online'])
  assert.deepEqual(deviceState({ paired: true, last_seen_at: ago(3600_000), in_picture: true }, now), ['Used from the live restaurant, not open now', 'muted', 'Not open'])
})

test('a printer on a venue hub that is down says Hub down, not Set up or the hub\'s stale Paper low', () => {
  const hub = { id: 'h9', kind: 'hub', name: 'Office hub', paired: true, last_seen_at: ago(40 * 60_000) }
  const unlinked = { id: 'h8', kind: 'hub', name: 'New hub', paired: false, last_seen_at: null }
  const printer = (extra = {}) => ({
    id: 'p9', name: 'Pass', is_active: true, connection: 'device', device_id: 'h9', local_id: 'usb-1',
    status: { online: true, paper_low: true }, status_at: ago(41 * 60_000), jobs: { waiting: 0, failed: 0 }, last_job: null, ...extra,
  })
  const setup = { devices: [hub, unlinked] }
  const [text, tone, word] = printerState(printer(), setup, now)
  assert.deepEqual([tone, word], ['warn', 'Hub down'])
  assert.match(text, /^Office hub is offline \(seen 40 min ago\)$/)
  assert.deepEqual(printerState(printer({ device_id: 'h8' }), setup, now).slice(1), ['warn', 'No hub'], 'its hub isn\'t linked yet')
  assert.deepEqual(printerState(printer({ local_id: null }), setup, now).slice(1), ['warn', 'Set up'], 'pick which printer: a set-up job')
  // The tile, the attention strip and a menu screen get the same word, failed tickets or not.
  const tiles = techTiles({ devices: [hub], printers: [printer({ jobs: { waiting: 2, failed: 3 } })] }, { now })
  const t = tiles.find(x => x.kind === 'printer')
  assert.deepEqual([t.tone, t.word, t.count], ['warn', 'Hub down', 3])
  assert.match(t.status, /3 failed today/)
  assert.equal(screenTiles(tiles).find(x => x.kind === 'printer').word, 'Hub down')
  // Back online and reporting: the hub's own words again.
  const back = { ...hub, last_seen_at: ago(20_000) }
  assert.deepEqual(printerState(printer({ status_at: ago(30_000) }), { devices: [back] }, now).slice(1), ['warn', 'Paper low'])
})

test('a printer on the network is Ready only while a venue hub is there to print on it', () => {
  const hub = (extra = {}) => ({ id: 'h1', kind: 'hub', name: 'Office hub', paired: true, last_seen_at: ago(3 * 86400_000), ...extra })
  const net = { id: 'p1', name: 'Grill', is_active: true, connection: 'hub', host: '10.0.0.9', status: { online: true }, status_at: ago(3 * 86400_000), jobs: {} }
  const state = (...devices) => printerState(net, { devices }, now)
  assert.deepEqual(state(hub()), ['Office hub is offline (seen 19 Nov)', 'warn', 'Hub down'], 'not the Ready it said three days ago')
  assert.deepEqual(state(hub({ last_seen_at: null })), ['Office hub hasn\'t been heard from yet', 'warn', 'Hub down'])
  assert.deepEqual(state(hub({ paired: false })).slice(1), ['warn', 'No hub'])
  assert.deepEqual(state(hub({ revoked_at: ago(1) })).slice(1), ['warn', 'No hub'])
  assert.deepEqual(state(hub({ last_seen_at: ago(1000) })).slice(1), ['ok', 'Ready'])
  // Any hub of the venue takes its tickets: one of two is enough, and the last one to go counts.
  const spare = hub({ id: 'h2', name: 'Spare', last_seen_at: ago(4 * 60_000) })
  assert.deepEqual(state(hub(), spare).slice(1), ['ok', 'Ready'])
  const gone = hub({ id: 'h3', name: 'Unlinked', paired: false, last_seen_at: ago(1000) })
  const tile = techTiles({ devices: [hub(), spare, gone], printers: [net] }, { now }).find(t => t.kind === 'printer')
  assert.deepEqual([tile.until, tile.then], [new Date(now + 60_000).toISOString(), { tone: 'warn', word: 'Hub down' }])
  // Not set up is still that first.
  assert.equal(printerState({ ...net, host: '' }, { devices: [hub()] }, now)[2], 'Set up')
})

test('a printer plugged into a till that has gone quiet isn\'t called Ready', () => {
  const p = { id: 'p1', name: 'Bar', is_active: true, connection: 'device', device_id: 't1', jobs: {} }
  const state = last_seen_at => printerState(p, { devices: [{ id: 't1', kind: 'terminal', name: 'Till 1', paired: true, last_seen_at }] }, now)
  assert.deepEqual(state(ago(60_000)), ['Printed by Till 1, seen 1 min ago', 'ok', 'Ready'])
  assert.deepEqual(state(ago(3 * 3600_000)), ['Printed by Till 1, seen 3 h ago', 'muted', 'Not checked'])
  assert.deepEqual(state(null), ['Printed by Till 1, not heard from yet', 'muted', 'Not checked'])
})

test('groups: one per kind of kit, in the board\'s order, worst first, with a badge', () => {
  const m = techModel(techTiles(board(), { now }), { light: 'up' })
  assert.deepEqual(m.groups.map(g => g.key), ['hub', 'till', 'kitchen', 'kiosk', 'printer', 'card', 'screen'])
  const tills = m.groups.find(g => g.key === 'till')
  assert.deepEqual(tills.tiles.map(x => x.name), ['Till 1', 'Till 2', 'Till 3'], 'down first, not linked last')
  assert.equal(tills.badge, '1 of 2 up', 'not linked is not counted')
  assert.equal(tills.tone, 'bad')
  assert.equal(m.groups.find(g => g.key === 'card').badge, '1 of 1 up')
  assert.deepEqual(m.attention.map(x => x.name), ['Bar', 'Board', 'Till 1', 'Grill', 'Kitchen'], 'down then needs a look, by name')
  assert.ok(m.groups.every(g => TECH_KINDS.some(k => k.key === g.key && k.colour === g.colour && k.line === g.line)))
})

test('health: the worst tone, the counts in words, the platform\'s light', () => {
  const tiles = techTiles(board(), { now })
  const h = techHealth(tiles, 'up')
  assert.equal(h.tone, 'bad')
  assert.deepEqual(h.counts, { ok: 5, warn: 2, bad: 3, muted: 2 })
  // Till 3 isn't linked; Card B is linked but has had no payments: not checked, never "not linked".
  assert.equal(h.words, '5 up, 3 down, 2 to check, 1 not linked, 1 not checked')
  assert.equal(h.unlinked, 1)
  assert.equal(h.title, '3 down')
  const fine = tiles.filter(x => x.tone === 'ok')
  assert.deepEqual([techHealth(fine, 'up').tone, techHealth(fine, 'up').title, techHealth(fine, 'up').words], ['ok', 'All working', '5 up'])
  assert.equal(techHealth(fine, 'degraded').tone, 'warn', 'the platform running slow makes the venue need a look')
  assert.deepEqual([techHealth(fine, { state: 'down' }).tone, techHealth(fine, 'down').title], ['bad', 'Macaroonie down'])
  assert.deepEqual([techHealth([]).title, techHealth([]).tone], ['No kit yet', 'muted'])
})

test('linked kit with nothing to judge is not checked, not "not linked"', () => {
  const quiet = techTiles({
    card_readers: [{ id: 'c1', name: 'Card', last_payment: null }],
    printers: [{ id: 'p1', name: 'Bar', is_active: true, connection: 'hub', host: '10.0.0.8', status: null, status_at: null, jobs: {}, last_job: null }],
    devices: [{ id: 'h1', kind: 'hub', name: 'Hub', paired: true, last_seen_at: ago(10_000) }, { id: 't1', kind: 'terminal', name: 'New till', paired: false }],
    screens: [{ id: 's1', name: 'Menu', paired: true, state: 'never', last_seen_at: null }, { id: 's2', name: 'Spare', paired: false, state: 'never', last_seen_at: null }],
  }, { now })
  const t = Object.fromEntries(quiet.map(x => [x.key, x]))
  assert.deepEqual([t['card:c1'].tone, t['card:c1'].word, t['card:c1'].linked], ['muted', 'Quiet', true])
  assert.deepEqual([t['printer:p1'].tone, t['printer:p1'].word, t['printer:p1'].linked], ['muted', 'Not checked', true])
  assert.deepEqual([t['till:t1'].word, t['till:t1'].linked], ['Not linked', false])
  assert.deepEqual([t['screen:s1'].word, t['screen:s1'].status, t['screen:s1'].linked], ['Not seen', 'Linked, not heard from yet', true], 'a paired screen not heard from')
  assert.deepEqual([t['screen:s2'].word, t['screen:s2'].linked], ['Not linked', false])
  const m = techModel(quiet, { light: 'up' })
  const badge = k => m.groups.find(g => g.key === k).badge
  assert.equal(badge('card'), '1 not checked', 'an idle card machine is not called not linked')
  assert.equal(badge('printer'), '1 not checked')
  assert.equal(badge('till'), '1 not linked')
  assert.equal(badge('screen'), '1 not linked, 1 not checked')
  assert.equal(m.health.words, '1 up, 2 not linked, 3 not checked')
  assert.deepEqual(mutedWords(quiet.filter(x => x.kind === 'card')), ['1 not checked'])
  assert.equal(techHealth(quiet.filter(x => x.kind === 'card')).title, 'Not checked yet')
  assert.equal(techHealth(quiet.filter(x => x.kind === 'till')).title, 'Nothing linked')
  // The words agree with the key.
  assert.match(TONE_LABELS.muted, /not linked/i)
  assert.match(TONE_LABELS.muted, /not checked/i)
  // A menu screen's tiles say which are linked, so the block words them the same.
  assert.equal(techModel(screenTiles(quiet)).health.words, m.health.words)
})

test('every tone has its own mark', () => {
  assert.deepEqual(TONES, ['bad', 'warn', 'ok', 'muted'])
  const marks = TONES.map(t => TONE_MARKS[t])
  assert.ok(marks.every(Boolean))
  assert.equal(new Set(marks).size, TONES.length, 'no two tones share a mark')
})

test('a menu screen gets the words to draw and nothing else', () => {
  const tiles = techTiles(board(), { now })
  const pub = screenTiles(tiles)
  assert.equal(pub.length, tiles.length)
  for (const p of pub) assert.deepEqual(Object.keys(p).sort(), ['count', 'kind', 'linked', 'name', 'ring', 'seen_at', 'then', 'tone', 'until', 'word'])
  const text = JSON.stringify(pub)
  for (const secret of ['10.0.0', 'SER-1', 'S700', 'ECONNREFUSED', 'Paper jam', '1.5.0', 'h1', 't1', 'p1', 'c1', 's1']) {
    assert.ok(!text.includes(secret), 'no ' + secret)
  }
  // The block builds the same model from them, its keys by place.
  const m = techModel(pub, { light: 'up' })
  assert.deepEqual(m.health.counts, techHealth(tiles).counts)
  assert.ok(m.tiles.every(t => t.key))
  assert.equal(seenText(m.tiles.find(t => t.name === 'Till 1'), now), 'seen 20 min ago')
  assert.equal(seenText(m.tiles.find(t => t.name === 'Bar'), now), 'checked 4 min ago')
  assert.equal(seenText(m.tiles.find(t => t.name === 'Till 2'), now), '', 'only offline tiles say when')
  // On the hexagon itself the short form (the long one ran past its sides).
  assert.equal(seenText(m.tiles.find(t => t.name === 'Bar'), now, { short: true }), '4 min ago')
})

// 28 Nov 2026: the Store status block matching the Tech board. A menu screen
// reads the kit every 45 s (and keeps the last answer offline); the page works
// the tiles out again every 30 s. Each tile says when its state runs out.
function liveBoard() {
  return {
    devices: [
      { id: 'h1', kind: 'hub', name: 'Hub', paired: true, last_seen_at: ago(4 * 60_000), copy_on: true, copy_at: ago(5 * 60_000) },
      { id: 't1', kind: 'terminal', name: 'Till 1', paired: true, last_seen_at: ago(4 * 60_000 + 30_000) },
      { id: 't2', kind: 'terminal', name: 'Till 2', paired: true, last_seen_at: ago(20 * 60_000) },
      { id: 't3', kind: 'terminal', name: 'Till 3', paired: false, last_seen_at: null },
      { id: 'k1', kind: 'kds', name: 'Grill', paired: true, last_seen_at: null },
    ],
    printers: [
      { id: 'p1', name: 'Pass', is_active: true, connection: 'device', device_id: 'h1', local_id: 'usb-1', status: { online: true }, status_at: ago(60_000), jobs: { waiting: 0, failed: 0 } },
      { id: 'p2', name: 'Kitchen', is_active: true, connection: 'device', device_id: 'h1', local_id: 'usb-2', status: { online: true }, status_at: ago(60_000), jobs: { waiting: 0, failed: 2 } },
      { id: 'p3', name: 'Receipts', is_active: true, connection: 'device', device_id: 't2', status: null, jobs: {} },
      { id: 'p4', name: 'Bar', is_active: true, connection: 'hub', host: '10.0.0.8', status: { online: true }, status_at: ago(30_000), jobs: {} },
    ],
    card_readers: [{ id: 'c1', name: 'Card', last_payment: { at: ago(60_000), kind: 'payment', status: 'approved', amount: 500 } }],
    screens: [
      { id: 's1', name: 'Menu', paired: true, state: 'online', last_seen_at: ago(2 * 60_000) },
      { id: 's2', name: 'Board', paired: true, state: 'online', last_seen_at: ago(10_000), error: 'Video failed' },
    ],
  }
}
const words = tiles => tiles.map(t => [t.kind, t.name, t.tone, t.word].join('/'))

test('each tile says when its state runs out and what it becomes', () => {
  const t = Object.fromEntries(techTiles(liveBoard(), { now }).map(x => [x.key, x]))
  // An online till goes offline 5 minutes after it last called in.
  assert.deepEqual([t['till:t1'].tone, t['till:t1'].until, t['till:t1'].then], ['ok', new Date(now + 30_000).toISOString(), { tone: 'bad', word: 'Offline' }])
  // Already offline, never heard from or not linked: nothing runs out.
  for (const k of ['till:t2', 'till:t3', 'kitchen:k1', 'card:c1']) assert.deepEqual([t[k].until, t[k].then], [null, null], k)
  // A printer on the hub says Hub down when the hub does, failed tickets or not.
  assert.deepEqual([t['printer:p1'].until, t['printer:p1'].then], [new Date(now + 60_000).toISOString(), { tone: 'warn', word: 'Hub down' }])
  assert.deepEqual([t['printer:p2'].word, t['printer:p2'].then], ['2 failed', { tone: 'warn', word: 'Hub down' }])
  // On the network the venue's hub prints it too. Plugged into a till already quiet: nothing runs out.
  assert.deepEqual([t['printer:p4'].word, t['printer:p4'].until, t['printer:p4'].then], ['Ready', new Date(now + 60_000).toISOString(), { tone: 'warn', word: 'Hub down' }])
  assert.deepEqual([t['printer:p3'].word, t['printer:p3'].until], ['Not checked', null])
  // Menu screens have the shorter cut-off; one with a problem goes offline too.
  assert.deepEqual([t['screen:s1'].until, t['screen:s1'].then], [new Date(now + 30_000).toISOString(), { tone: 'bad', word: 'Offline' }])
  assert.deepEqual([t['screen:s2'].word, t['screen:s2'].then.word], ['Problem', 'Offline'])
  assert.equal(nextTileChange(screenTiles(Object.values(t)), now), now + 30_000)
  assert.equal(nextTileChange(screenTiles(Object.values(t)), now + 30_000), now + 60_000, 'the next one after')
  assert.equal(nextTileChange([], now), null)
})

test('a menu screen ageing what it read says what the Tech board says at the same moment', () => {
  const b = liveBoard()
  const read = screenTiles(techTiles(b, { now }))
  // Every 15 s for 10 minutes after the read, with nothing new heard.
  for (let at = now; at <= now + 10 * 60_000; at += 15_000) {
    assert.deepEqual(words(ageTiles(read, at)), words(techTiles(b, { now: at })), 'at +' + (at - now) / 1000 + ' s')
  }
  // Read late, a tile already past its moment is drawn as it is now.
  const late = ageTiles(read, now + 5 * 60_000)
  const till = late.find(x => x.name === 'Till 1')
  assert.deepEqual([till.tone, till.word, till.until, till.then], ['bad', 'Offline', null, null])
  assert.equal(seenText(till, now + 5 * 60_000), 'seen 9 min ago', 'when it was last heard (9 and a half minutes), from the screen\'s clock')
  // The hub's inner ring empties as its copy gets older.
  const ring = at => ageTiles(read, at).find(x => x.kind === 'hub').ring.fresh
  assert.deepEqual([ring(now), ring(now + 5 * 60_000), ring(now + 10 * 60_000)], [copyFresh(ago(5 * 60_000), now), 0.33, 0])
  assert.equal(ring(now), techTiles(b, { now }).find(x => x.kind === 'hub').ring.fresh)
  // Example tiles (no until, a ring without a time) are left as they are.
  const sample = [{ kind: 'hub', name: 'Hub', tone: 'ok', word: 'Online', ring: { fresh: 0.9 } }]
  assert.deepEqual(ageTiles(sample, now + 3600_000), sample)
  // A then with a tone that doesn't exist is ignored.
  assert.equal(ageTiles([{ kind: 'till', name: 'X', tone: 'ok', word: 'Online', until: ago(1), then: { tone: 'nope', word: 'Gone' } }], now)[0].tone, 'ok')
})

test('the page\'s setup, read once, never makes a working hub look down', () => {
  // Store tech reads its setup when it opens; the board every minute. The
  // hub was last seen 10 min ago in the setup, 20 s ago on the board.
  const hub = { id: 'h1', kind: 'hub', name: 'Hub', paired: true, last_seen_at: ago(20_000) }
  const stale = { ...hub, last_seen_at: ago(10 * 60_000) }
  const removed = { id: 'h0', kind: 'hub', name: 'Old hub', paired: true, revoked_at: ago(86400_000), last_seen_at: ago(86400_000) }
  const printer = (id, device) => ({ id, name: id, is_active: true, connection: 'device', device_id: device, local_id: 'usb', status: { online: true }, status_at: ago(30_000), jobs: {} })
  const board = { devices: [hub], printers: [printer('Pass', 'h1'), printer('Back', 'h0')] }
  const setup = { devices: [stale, removed] }
  const t = Object.fromEntries(techTiles(board, { now, setup }).map(x => [x.name, x]))
  assert.deepEqual([t.Pass.tone, t.Pass.word], ['ok', 'Ready'], 'judged by the board\'s hub')
  // The setup still says what the board leaves out: a printer on a removed hub.
  assert.deepEqual([t.Back.word, t.Back.status], ['Set up', 'Old hub was removed: pick another hub'])
  // The menu screen (no setup) draws the same words.
  assert.deepEqual(words(screenTiles(techTiles(board, { now }))), words(Object.values(t)))
})

test('a menu screen\'s state is judged at the moment asked, not when the board was read', () => {
  const s = { paired: true, state: 'online', last_seen_at: ago(3 * 60_000) }
  assert.deepEqual(screenState(s, now).slice(1), ['bad', 'Offline'], 'its heartbeat is 3 min old: offline, whatever the board said')
  assert.deepEqual(screenState({ paired: true, last_seen_at: ago(60_000), error: 'x' }, now).slice(1), ['warn', 'Problem'])
  assert.deepEqual(screenState({ paired: true, last_seen_at: null }, now).slice(1), ['muted', 'Not seen'])
  assert.deepEqual(screenState({ paired: false, last_seen_at: ago(1000) }, now).slice(1), ['muted', 'Not linked'])
})
