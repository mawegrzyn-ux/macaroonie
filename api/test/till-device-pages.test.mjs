// What Store tech's device pages say (admin/src/components/pos/deviceWords.js):
// the sentence under each page's name, how a device stands, what to do about
// one that isn't working, where things print. No database.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  agoWords, forWords, longWords, deviceNow, codeProblem, devicesSentence, withBoard, printerNow, printerPlace, printerUsers, printersSentence, testPrintWords,
  printRows, printingSentence, tillLines, hubSentence, hubUpdate, hubFirstWait, hubTrading, updatesSentence, cardsSentence, remoteSentence,
  sessionOutcome, sessionVerb, tileNeeds, tileSays, tileFacts, boardSentence,
} from '../../admin/src/components/pos/deviceWords.js'
import { techTiles, techModel } from '../../shared/techBoard.js'

const NOW = Date.parse('2026-12-23T12:00:00Z')
const ago = mins => new Date(NOW - mins * 60_000).toISOString()
const till = (name, mins, more = {}) => ({ id: name, name, kind: 'terminal', paired: true, last_seen_at: mins == null ? null : ago(mins), settings: {}, ...more })

test('times are written out', () => {
  assert.equal(agoWords(ago(0.5), NOW), 'just now')
  assert.equal(agoWords(ago(1), NOW), '1 minute ago')
  assert.equal(agoWords(ago(59.9), NOW), '59 minutes ago')
  assert.equal(agoWords(ago(180), NOW), '3 hours ago')
  assert.equal(agoWords(ago(60 * 24 * 10), NOW), 'on 13 Dec')
  assert.equal(agoWords(null, NOW), 'never')
  assert.equal(forWords(ago(180), NOW), 'for 3 hours')
  assert.equal(forWords(ago(60 * 24 * 10), NOW), 'since 13 Dec')
  assert.equal(longWords('Reported 1 min ago · copy uploaded 2 h ago'), 'Reported 1 minute ago, copy uploaded 2 hours ago')
})

test('how a device stands, and what to do', () => {
  assert.deepEqual(deviceNow(till('A', 1), NOW), { word: 'Working', tone: 'done', todo: '' })
  assert.equal(deviceNow(till('A', 180), NOW).word, 'Last seen 3 hours ago')
  assert.match(deviceNow(till('A', 180), NOW).todo, /switched on/)
  assert.equal(deviceNow(till('A', null), NOW).word, 'Not seen yet')
  assert.equal(deviceNow(till('A', null, { paired: false }), NOW).word, 'Not linked')
  assert.equal(deviceNow(till('A', 1, { revoked_at: ago(1) }), NOW).word, 'Taken off')
  // Used from the live restaurant: closed is as it should be, and it isn't one of the venue's tills.
  assert.deepEqual(deviceNow(till('Office till', 180, { in_picture: true }), NOW), { word: 'Not open', tone: 'plain', todo: '' })
  assert.equal(devicesSentence([till('Bar', 1), till('Office till', 180, { in_picture: true })], 'terminal', NOW), 'Bar is working.')
})

test('a code that can\'t be used says why', () => {
  assert.equal(codeProblem({ kind: 'terminal', status: 'waiting' }, 'terminal'), null)
  assert.equal(codeProblem({ kind: null, status: 'waiting' }, 'terminal'), null)
  assert.equal(codeProblem({ kind: 'screen', status: 'waiting' }, 'terminal'), 'That code is on a signage screen, not a till. Add it on the Digital signage page.')
  assert.match(codeProblem({ kind: 'terminal', status: 'linked' }, 'terminal'), /used already/)
  assert.match(codeProblem({ kind: 'terminal', status: 'expired' }, 'terminal'), /run out/)
})

test('a page says how its devices are', () => {
  const say = list => devicesSentence(list, 'terminal', NOW)
  assert.equal(say([]), 'No tills here yet.')
  assert.equal(say([till('Bar', 1)]), 'Bar is working.')
  assert.equal(say([till('Bar', 1), till('Front', 1)]), 'Both tills are working.')
  assert.equal(say([till('Bar', 1), till('Front', 1), till('Side', 2)]), 'All 3 tills are working.')
  assert.equal(say([till('Bar', 180), till('Front', 1), till('Side', null, { paired: false })]), '3 tills, 1 working. Bar was last seen 3 hours ago and Side isn\'t linked.')
  assert.equal(say([till('Bar', 180)]), 'Bar was last seen 3 hours ago.')
  assert.equal(say([till('A', 180), till('B', 180), till('C', 180)]), '3 tills, none working. 3 need a look.')
})

test('a page left open goes by what the board read last', () => {
  const setup = { devices: [till('Bar', 180), till('Gone', 180)], printers: [{ id: 'p', status: null, jobs: { waiting: 0, failed: 0 } }] }
  const fresh = withBoard(setup, { devices: [till('Bar', 1, { name: 'x' })], printers: [{ id: 'p', status: { online: true }, status_at: ago(1), jobs: { waiting: 1, failed: 0 } }] })
  assert.equal(fresh.devices[0].last_seen_at, ago(1))
  assert.equal(fresh.devices[0].name, 'Bar')
  assert.equal(fresh.devices[1].last_seen_at, ago(180))
  assert.equal(fresh.printers[0].jobs.waiting, 1)
  assert.equal(withBoard(setup, null), setup)
})

const hub = (mins, more = {}) => ({ id: 'h', name: 'Office hub', kind: 'hub', paired: true, last_seen_at: ago(mins), settings: {}, ...more })
const net = (more = {}) => ({ id: 'p1', name: 'Grill printer', connection: 'hub', host: '10.0.0.5', port: 9100, is_active: true, status: { online: true }, status_at: ago(2), jobs: { waiting: 0, failed: 0 }, ...more })

test('printers: what each needs', () => {
  const setup = { devices: [hub(1), till('Bar', 1)] }
  const now = (p, s = setup) => printerNow(p, s, NOW)
  assert.deepEqual([now(net()).word, now(net()).says], ['Ready', 'Checked 2 minutes ago.'])
  assert.equal(now(net({ status: { online: false } })).word, 'Not answering')
  assert.match(now(net({ status: { online: false } })).todo, /^Check it is switched on/)
  assert.match(now(net({ status: { online: true, paper_out: true } })).todo, /new roll/)
  assert.match(now(net({ host: null })).todo, /Type its address on the network in its settings\./)
  assert.match(now(net(), { devices: [] }).todo, /^Has no venue hub to print through\. .*Venue hub page/)
  assert.equal(now(net({ is_active: false })).word, 'Switched off')
  assert.equal(now(net({ status: null, status_at: null })).word, 'Not checked yet')
  const plugged = { ...net(), connection: 'device', device_id: 'Bar' }
  assert.equal(now(plugged).says, 'Bar prints on it, last seen 1 minute ago.')
  assert.equal(printerPlace(plugged, setup), 'plugged into Bar')
  assert.equal(printerPlace(net(), setup), 'on the network')
  assert.match(now(plugged, { devices: [till('Bar', 1, { revoked_at: ago(5) })] }).todo, /Bar, which it was plugged into, has been taken off/)
  assert.match(now(plugged, { devices: [till('Bar', null, { paired: false })] }).todo, /Bar, which it is plugged into, isn't linked yet/)
  // One on a till that has gone quiet is not Ready, and says who it waits for.
  assert.deepEqual([now(plugged, { devices: [till('Bar', 180)] }).word, now(plugged, { devices: [till('Bar', 180)] }).says], ['Not seen lately', 'Bar prints on it, and was last seen 3 hours ago.'])
  assert.equal(now(plugged, { devices: [till('Bar', null)] }).says, 'Bar prints on it, and hasn\'t been heard from yet.')
  // On a hub that is off, whatever the hub said last, plugged into it or on the network.
  assert.equal(now(net(), { devices: [hub(30)] }).word, 'Hub down')
  assert.match(now(net(), { devices: [hub(30)] }).todo, /^Can't print while the venue hub is off\. Check the hub's mini PC/)
  assert.equal(now({ ...net({ status: { online: true, paper_low: true } }), connection: 'device', device_id: 'h', local_id: 'usb1' }, { devices: [hub(30)] }).word, 'Hub down')
})

test('printers: the page\'s sentence', () => {
  const setup = { devices: [hub(1)] }
  assert.equal(printersSentence([], setup, NOW), 'No printers here yet.')
  assert.equal(printersSentence([net()], setup, NOW), 'Grill printer is ready.')
  assert.equal(printersSentence([net(), net({ id: 'p2', name: 'Bar printer', status: { online: true, paper_out: true } })], setup, NOW), '2 printers. Bar printer is out of paper.')
  assert.equal(printersSentence([net({ jobs: { waiting: 0, failed: 2 } })], setup, NOW), 'Grill printer is ready. 2 tickets didn\'t print today.')
  assert.equal(printersSentence([net({ is_active: false })], setup, NOW), 'Every printer is switched off.')
  assert.equal(printersSentence([net({ status: null, status_at: null })], setup, NOW), '1 printer. Grill printer hasn\'t been checked yet.')
  // The hub is off: never "ready", whatever it said last.
  const off = { devices: [hub(60 * 72)] }
  assert.equal(printersSentence([net()], off, NOW), 'Grill printer can\'t print while the venue hub is off.')
  assert.equal(printersSentence([net(), net({ id: 'p2' })], off, NOW), '2 printers. Neither can print while the venue hub is off.')
  assert.equal(printersSentence([net(), net({ id: 'p2', host: null })], off, NOW), '2 printers, 2 need a look.')
  assert.equal(printersSentence([{ ...net(), connection: 'device', device_id: 'Bar' }], { devices: [till('Bar', 180)] }, NOW), '1 printer. Grill printer is plugged into Bar, which was last seen 3 hours ago.')
})

test('a test print says whether it worked', () => {
  assert.equal(testPrintWords(null, 'Grill')[1], 'info')
  // One that can't print now says why it waits.
  const wait = devices => testPrintWords({ status: 'queued' }, 'Grill', printerNow(net(), { devices }, NOW))
  assert.deepEqual(wait([hub(1)]), ['Sent. Waiting for Grill to print it.', 'info'])
  assert.deepEqual(wait([hub(1, { last_seen_at: null })]), ['Sent, but it waits. Can\'t print while the venue hub is off. Check the hub\'s mini PC is switched on and on the network.', 'due'])
  assert.deepEqual(testPrintWords({ status: 'printed' }, 'Grill'), ['It worked: Grill printed the test.', 'done'])
  assert.deepEqual(testPrintWords({ status: 'failed', error: 'no paper' }, 'Grill'), ['The test didn\'t print: no paper. Put that right, then print it again.', 'late'])
})

test('what prints where', () => {
  const setup = {
    printers: [net({ id: 'bar', name: 'Bar printer' }), net({ id: 'old', name: 'Old', is_active: false })],
    devices: [till('Till 1', 1, { settings: { receipt_printer_id: 'bar' } }), till('Till 2', 1), { ...till('Kiosk 1', 1), kind: 'kiosk' }, till('Gone', 1, { revoked_at: ago(1) })],
    kds_stations: [{ id: 's', name: 'Grill box', kind: 'printer', settings: {} }, { id: 'k', name: 'Wok', kind: 'prep', settings: {} }],
  }
  const rows = printRows(setup)
  assert.deepEqual(rows.map(r => r.what + ' ' + r.where), [
    'Receipts and bills from Till 1 print on Bar printer', 'Receipts and bills from Till 2 print through its own browser',
    'Receipts from Kiosk 1 print through its own browser', 'Dishes sent to Grill box don\'t print: no printer is picked',
  ])
  assert.equal(printingSentence(rows), 'Dishes sent to Grill box don\'t print: no printer is picked.')
  assert.equal(printingSentence(rows.slice(0, 3)), '1 of 3 prints on a printer, the rest through the device\'s own browser.')
  assert.equal(printingSentence(rows.slice(0, 1)), 'Everything here prints on a printer.')
  assert.equal(printingSentence([]), 'No tills, kiosks or kitchen printers here yet.')
  setup.devices[0].settings.receipt_printer_id = 'old'
  assert.equal(printingSentence(printRows(setup).slice(0, 1)), 'Receipts and bills from Till 1 go to a printer that is switched off.')
  assert.deepEqual(printerUsers('old', setup), ['Till 1'])
})

test('a till in two lines', () => {
  const setup = { settings: { till_layout_id: 'l' }, till_layouts: [{ id: 'l', name: 'Bar screen' }], revenue_streams: [{ id: 'r', name: 'Eat in' }], printers: [net()] }
  assert.deepEqual(tillLines(till('A', 1), setup), ['Table service, with the Bar screen layout.', 'Receipts print through its own browser.'])
  assert.deepEqual(tillLines(till('A', 1, { settings: { mode: 'counter', till_layout: 'standard', order_numbers: { from: 100, to: 199 }, revenue_stream_id: 'r', receipt_printer_id: 'p1' } }), setup, 'Counter machine'),
    ['Counter, orders 100 to 199, with the standard layout. Sales count as Eat in.', 'Receipts print on Grill printer, cards go to Counter machine.'])
  // A layout deleted since draws the standard one.
  assert.match(tillLines(till('A', 1, { settings: { till_layout: 'gone' } }), setup)[0], /standard layout/)
})

test('the venue hub', () => {
  assert.match(hubSentence([], { needsHub: true }, NOW), /can't print/)
  assert.match(hubSentence([], {}, NOW), /You need one for/)
  assert.match(hubSentence([hub(1)], { hubFirst: true }, NOW), /^Office hub is working\. Orders go through it/)
  assert.match(hubSentence([hub(1, { hub_first_from: '1.4' })], { hubFirst: true }, NOW), /needs an update before orders/)
  assert.equal(hubSentence([hub(1)], { hubFirst: false }, NOW), 'Office hub is working. Orders go over the internet.')
  assert.equal(hubSentence([hub(180)], { hubFirst: true }, NOW), 'Office hub was last seen 3 hours ago.')
  const v = (info, more) => hubUpdate({ app_version: '1', info: { update: info }, ...more }, '2')
  assert.equal(hubUpdate({ app_version: '2' }, '2')[1], 'done')
  assert.match(v({ updates: 'manual' })[0], /install it again/)
  assert.equal(v({ state: 'failed', error: 'no space' })[1], 'late')
  assert.match(v({ state: 'held_back' })[0], /went back/)
  assert.match(v({}, { update_requested_at: ago(1) })[0], /next quiet moment/)
  assert.match(v({}, { settings: { auto_update: false } })[0], /doesn't update by itself/)
  assert.equal(hubFirstWait({}), null)
  assert.match(hubFirstWait({ hub_first_from: '1.4', hub_first_for: 'vouchers' }), /1\.4 or later\. Its version can't check gift vouchers\. It updates by itself/)
  assert.match(hubTrading({ on: true, devices: 2, to_send: 0 }, true, NOW), /from 2 devices\. Everything is sent/)
  assert.match(hubTrading({ on: true, devices: 1, to_send: 3 }, true, NOW), /3 changes still to send/)
  assert.match(hubTrading({ on: true }, false, NOW), /only prints/)
})

test('device updates, card machines and remote access', () => {
  assert.equal(updatesSentence({ content: 180 }), 'Devices are told about a change at once, and check for any they missed every 3 minutes.')
  assert.match(updatesSentence({ content: 3600 }), /missed every hour\.$/)
  assert.match(updatesSentence({ content: 5400 }), /missed every 1 hour 30 minutes\.$/)
  const reader = (name, ...devices) => ({ name, devices: devices.map(n => ({ name: n })) })
  assert.equal(cardsSentence([]), 'No card machines here yet.')
  assert.equal(cardsSentence([reader('Bar', 'Till 1')]), '1 card machine. Till 1 uses it.')
  assert.equal(cardsSentence([reader('Bar', 'Till 1'), reader('Front')], 1, '£12.00'), '2 card machines. No till or kiosk uses Front yet. 1 payment (£12.00) isn\'t on a check.')
  const agent = (name, online, session) => ({ name, online, session })
  assert.equal(remoteSentence([agent('Bar tablet', true)]), 'Bar tablet is online. Nobody is connected.')
  assert.equal(remoteSentence([agent('A', true), agent('B', false)]), '1 of 2 devices is online. Nobody is connected.')
  assert.equal(remoteSentence([agent('A', true, { started_by_name: 'Jo', state: 'connected' }), agent('B', true)]), 'Both devices are online. Jo is connected to A.')
  assert.equal(sessionOutcome({ state: 'ended', accepted_at: ago(10), ended_at: ago(8), end_reason: 'device' }), '2 minutes, stopped at the device')
  assert.equal(sessionOutcome({ state: 'ended', ended_at: ago(8), end_reason: 'declined' }), 'not allowed at the device')
  assert.deepEqual([{ accepted_at: ago(1), view_only: true }, { accepted_at: ago(1) }, { state: 'ended', view_only: true }, { state: 'asking' }].map(sessionVerb), ['watched', 'controlled', 'tried to watch', 'is asking to control'])
})

const board = more => ({ devices: [], printers: [], card_readers: [], screens: [], ...more })
const model = (b, light = 'up') => techModel(techTiles(b, { now: NOW }), { light })

test('device status: the sentence says whether everything works', () => {
  const say = (b, light) => boardSentence(model(b, light), NOW)
  assert.equal(say(board()), 'No devices here yet.')
  assert.equal(say(board({ devices: [till('A', 1)] })), 'A is working.')
  assert.equal(say(board({ devices: [till('A', 1), till('B', 1), hub(1)] })), 'All 3 devices are working.')
  assert.equal(say(board({ devices: [till('A', 1), till('Till 2', 180)] })), '1 needs a look: Till 2 hasn\'t been seen for 3 hours.')
  assert.equal(say(board({ devices: [till('A', 1), till('B', 180), till('C', null)] })), '2 need a look: B and C. 1 is working.')
  assert.equal(say(board({ devices: [till('A', 1), till('B', null, { paired: false })], card_readers: [{ id: 'c', name: 'Card' }] })),
    '1 of 3 devices is working. 1 isn\'t linked yet and 1 hasn\'t been checked yet.')
  assert.equal(say(board({ devices: [till('B', null, { paired: false })] })), '1 isn\'t linked yet.')
  assert.equal(say(board({ devices: [till('A', 1)] }), 'down'), 'Macaroonie isn\'t answering properly. A is working.')
})

test('device status: each thing that needs a look says what to do', () => {
  const b = board({
    devices: [till('A', 180), till('B', null), hub(30)],
    printers: [net(), net({ id: 'p2', jobs: { waiting: 0, failed: 2 }, status_at: ago(1) }), net({ id: 'p3', connection: 'device', device_id: 'h', local_id: 'u' })],
    card_readers: [{ id: 'c', name: 'Card', last_payment: { status: 'declined', at: ago(5), amount: 100, kind: 'sale' } }],
    screens: [{ id: 's', name: 'Left', paired: true, last_seen_at: ago(0.5), error: 'no board' }],
  })
  const m = model(b)
  const of = key => tileNeeds(m.tiles.find(t => t.key === key), NOW)
  assert.equal(of('till:A').does, 'hasn\'t been seen for 3 hours')
  assert.match(of('till:B').todo, /Open the till on it/)
  assert.match(of('hub:h').todo, /mini PC/)
  // Every printer the hub prints, on the network or plugged into it, waits for it.
  for (const k of ['p1', 'p2', 'p3']) assert.match(of('printer:' + k).does, /venue hub is off/, k)
  assert.match(of('printer:p2').todo, /2 tickets didn't print today\.$/)
  // With the hub on, only the one with tickets that didn't print.
  const on = model({ ...b, devices: [hub(1)] })
  const onOf = key => tileNeeds(on.tiles.find(t => t.key === key), NOW)
  assert.equal(onOf('printer:p1'), null)
  assert.equal(onOf('printer:p2').does, 'didn\'t print 2 tickets today')
  assert.equal(of('card:c').does, 'declined its last payment, 5 minutes ago')
  assert.equal(of('screen:s').does, 'has a problem: no board')
  for (const t of m.attention) {
    const n = tileNeeds(t, NOW)
    assert.ok(n.does && /\.$/.test(n.todo), t.key)
    assert.doesNotMatch(tileSays(t, NOW), /·|undefined| min ago/)
    for (const f of tileFacts(t, NOW)) assert.doesNotMatch(f.value, /·| min ago/)
  }
  // Plugged into a till that has gone quiet: grey, and it says since when.
  const quiet = model(board({ devices: [till('A', 180)], printers: [{ ...net(), connection: 'device', device_id: 'A' }] })).tiles.find(t => t.kind === 'printer')
  assert.equal(tileSays(quiet, NOW), 'Printed by A, seen 3 hours ago.')
})
