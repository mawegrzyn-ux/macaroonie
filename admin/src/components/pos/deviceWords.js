// The device pages of Store tech in words: Device status, Tills, Venue hub,
// Device updates, Printers, What prints where, Card machines, Remote access.
// Relative imports only, no React: api/test/till-device-pages.test.mjs reads
// this file. Whether a device is working is shared/techBoard.js's answer;
// here it is only said.

import { deviceOnline, printerState, onHub } from '../../../../shared/techBoard.js'
import { pullText } from '../../../../shared/pos/pullTimes.js'
import { endReasonText } from '../../../../shared/remote.js'

const unit = (n, one, many = one + 's') => Number(n).toLocaleString('en-GB') + ' ' + (Number(n) === 1 ? one : many)
/** "Till 1, Bar and Kiosk 2". */
export const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s)

// ── Time ──────────────────────────────────────────────

/** How old a moment is: { now } under a minute, { text: '3 hours' } under two days, else { day: '3 Nov' }. */
function age(iso, now) {
  const at = iso ? new Date(iso).getTime() : NaN
  if (!Number.isFinite(at)) return null
  const mins = Math.floor((now - at) / 60_000)
  if (mins < 1) return { now: true }
  if (mins < 60) return { text: unit(mins, 'minute') }
  if (mins < 48 * 60) return { text: unit(Math.floor(mins / 60), 'hour') }
  return { day: new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }
}

/** just now, 5 minutes ago, 3 hours ago, on 3 Nov; never. */
export function agoWords(iso, now = Date.now()) {
  const a = age(iso, now)
  return !a ? 'never' : a.now ? 'just now' : a.text ? a.text + ' ago' : 'on ' + a.day
}
/** For "hasn't been seen ...": for 3 hours, since 3 Nov. */
export function forWords(iso, now = Date.now()) {
  const a = age(iso, now)
  return !a || a.now ? 'for a moment' : a.text ? 'for ' + a.text : 'since ' + a.day
}
/** The board's short words written out: "4 min ago · 2 waiting" as "4 minutes ago, 2 waiting". */
export const longWords = s => String(s ?? '')
  .replace(/(\d+) min ago/g, (_, n) => unit(n, 'minute') + ' ago')
  .replace(/(\d+) h ago/g, (_, n) => unit(n, 'hour') + ' ago')
  .replace(/ · /g, ', ')

// ── A device: till, kitchen screen, kiosk, venue hub ──

/** What each kind (pos_devices.kind) is called, and what it runs on. */
export const DEVICE_WORDS = {
  terminal: { one: 'till', many: 'tills', on: 'tablet or PC' },
  kds: { one: 'kitchen screen', many: 'kitchen screens', on: 'screen' },
  kiosk: { one: 'kiosk', many: 'kiosks', on: 'kiosk' },
  display: { one: 'customer display', many: 'customer displays', on: 'display' },
  hub: { one: 'venue hub', many: 'venue hubs', on: 'mini PC' },
}
const CHECK = {
  terminal: 'Check it is switched on, has the till open and is on the internet. It still takes orders without the internet.',
  kds: 'Check it is switched on and on the internet.',
  kiosk: 'Check it is switched on and on the internet.',
  display: 'Check it is switched on and on the internet.',
  hub: 'Check the mini PC is switched on and on the network. The printers it prints for wait until it is back.',
}

/** One added before there is a device to link: the question in its Add window, what its window says, and what to do once it is added. */
export function laterWords(kind) {
  const w = DEVICE_WORDS[kind]
  return {
    ask: 'No ' + w.on + ' to link yet? Add the ' + w.one + ' now, with its name and settings.',
    waits: 'It waits here until you link the ' + (w.on === w.one ? 'real one' : w.on) + '.',
    then: name => 'When the ' + w.on + ' is there, tap Link a device beside ' + name + ' and type the code it shows.',
  }
}

/** How a device stands now: { word, tone } for its Chip and `todo`, what to do when it isn't working. */
export function deviceNow(d, now = Date.now()) {
  const w = DEVICE_WORDS[d.kind] || DEVICE_WORDS.terminal
  if (d.revoked_at) return { word: 'Taken off', tone: 'plain', todo: '' }
  if (!d.paired) return { word: 'Not linked', tone: 'due', todo: 'No ' + w.on + ' is using it. Link one to start.' }
  if (deviceOnline(d, now)) return { word: 'Working', tone: 'done', todo: '' }
  if (d.in_picture) return { word: 'Not open', tone: 'plain', todo: '' }
  if (!d.last_seen_at) return { word: 'Not seen yet', tone: 'due', todo: 'It hasn\'t been heard from since it was linked.' }
  return { word: 'Last seen ' + agoWords(d.last_seen_at, now), tone: 'late', todo: CHECK[d.kind] || CHECK.kds }
}

const standing = (d, now) => (!d.paired ? 'isn\'t linked' : !d.last_seen_at ? 'hasn\'t been heard from yet' : 'was last seen ' + agoWords(d.last_seen_at, now))

/** A page's sentence about its devices of one kind: "3 tills, 2 working. Bar was last seen 3 hours ago." */
export function devicesSentence(devices, kind, now = Date.now()) {
  const { one, many } = DEVICE_WORDS[kind]
  // One used from the live restaurant's picture isn't the venue's to look after.
  devices = devices.filter(d => !d.in_picture)
  const n = devices.length
  if (!n) return 'No ' + many + ' here yet.'
  const bad = devices.filter(d => deviceNow(d, now).tone !== 'done')
  if (!bad.length) return n === 1 ? devices[0].name + ' is working.' : (n === 2 ? 'Both ' : 'All ' + n + ' ') + many + ' are working.'
  const head = n === 1 ? '' : unit(n, one, many) + ', ' + (n - bad.length || 'none') + ' working. '
  return head + (bad.length > 2 ? bad.length + ' need a look.' : list(bad.map(d => d.name + ' ' + standing(d, now))) + '.')
}

/**
 * Store tech's setup with its devices and printers as the Device status page
 * last read them (`board`, every minute): the setup is read once as a page
 * opens, and a page left open would call a working till gone.
 */
export function withBoard(setup, board) {
  if (!setup || !board) return setup
  const over = (mine, fresh, keys) => mine.map(x => {
    const f = (fresh || []).find(y => y.id === x.id)
    return f ? { ...x, ...Object.fromEntries(keys.filter(k => f[k] !== undefined).map(k => [k, f[k]])) } : x
  })
  return {
    ...setup,
    devices: over(setup.devices, board.devices, ['paired', 'last_seen_at', 'app_version', 'info', 'info_at', 'update_requested_at']),
    printers: over(setup.printers, board.printers, ['status', 'status_at', 'jobs']),
  }
}

/** Why a code someone typed can't go on this kind of device, or null. found = POST /installer/lookup. */
export function codeProblem(found, kind) {
  if (found.status === 'linked') return 'That code has been used already. Type the one the device shows now.'
  if (found.status === 'expired') return 'That code has run out. Type the new one the device shows.'
  if (!found.kind || found.kind === kind) return null
  const [what, page] = { terminal: ['a till', 'Tills'], kds: ['a kitchen screen', 'Kitchen screens'], kiosk: ['a kiosk', 'Kiosks'], display: ['a customer display', 'Customer displays'], hub: ['a venue hub', 'Venue hub'], screen: ['a signage screen', 'Digital signage'] }[found.kind] || ['another kind of device', 'its own']
  return 'That code is on ' + what + ', not a ' + DEVICE_WORDS[kind].one + '. Add it on the ' + page + ' page.'
}

// ── Printers ──────────────────────────────────────────

// What a printer that isn't ready needs, by the board's word for it: [what is wrong, what to do].
const PRINTER_NEEDS = {
  'Hub down': ['can\'t print while the venue hub is off', 'Check the hub\'s mini PC is switched on and on the network.'],
  'No hub': ['has no venue hub to print through', 'Link one on the Venue hub page. Its tickets wait until then.'],
  Offline: ['isn\'t answering', 'Check it is switched on and its cable is in.'],
  'No paper': ['is out of paper', 'Put a new roll in.'],
  'Cover open': ['has its cover open', 'Close it.'],
  'Paper low': ['is running low on paper', 'Have a new roll ready.'],
}
// The board's text for a printer that isn't set up, as something to do.
const setUpWords = text => {
  const gone = /^(.*) was removed: pick another (hub|device)$/.exec(text)
  if (gone) return gone[1] + ', which it was plugged into, has been taken off. Pick another in its settings.'
  const notYet = /^Printed by (.*) \(not linked yet\)$/.exec(text)
  if (notYet) return notYet[1] + ', which it is plugged into, isn\'t linked yet.'
  return text + (/^Type|^Pick/.test(text) ? ' in its settings.' : '.')
}
const ticketsWords = n => unit(n, 'ticket') + ' didn\'t print today'
const AGAIN = 'Open its tickets on the Printers page to print them again.'

function printerNeeds(text, word, failed) {
  const known = PRINTER_NEEDS[word] || (word === 'Set up' ? ['isn\'t set up yet', setUpWords(text)] : null)
  if (known) return { does: known[0], todo: known[1] + (failed ? ' ' + ticketsWords(failed) + '.' : '') }
  return { does: 'didn\'t print ' + unit(failed, 'ticket') + ' today', todo: AGAIN }
}

/**
 * How a printer stands: { word, tone } for its Chip, `todo` when it needs
 * something, `says` when it doesn't, `does` after its name when it isn't Ready.
 */
export function printerNow(p, setup, now = Date.now()) {
  const [text, tone, word] = printerState(p, setup, now)
  if (word === 'Off') return { word: 'Switched off', tone: 'plain', todo: '', says: 'Nothing prints on it.' }
  const by = p.connection === 'device' && !onHub(p, setup) ? (setup.devices || []).find(d => d.id === p.device_id) : null
  if (tone === 'muted') {
    if (by) return { word: 'Not seen lately', tone: 'plain', todo: '', says: by.name + ' prints on it, and ' + standing(by, now) + '.', does: 'is plugged into ' + by.name + ', which ' + standing(by, now) }
    return { word: 'Not checked yet', tone: 'plain', todo: '', says: 'The venue hub checks it once a minute.', does: 'hasn\'t been checked yet' }
  }
  if (tone === 'ok') return { word: 'Ready', tone: 'done', todo: '', says: by ? by.name + ' prints on it, last seen ' + agoWords(by.last_seen_at, now) + '.' : 'Checked ' + agoWords(p.status_at, now) + '.' }
  const n = printerNeeds(text, word, 0)
  return { word: { 'Set up': 'Not set up', Offline: 'Not answering' }[word] || word, tone: tone === 'bad' ? 'late' : 'due', todo: (/hub/i.test(word) ? cap(n.does) + '. ' : '') + n.todo, says: '', does: n.does }
}

/** Where a printer is, in words. */
export function printerPlace(p, setup) {
  const on = (setup.devices || []).find(d => d.id === p.device_id)?.name
  if (onHub(p, setup)) return 'plugged into ' + (on || 'the venue hub')
  if (p.connection === 'device') return on ? 'plugged into ' + on : 'plugged into a device that isn\'t picked yet'
  return p.host ? 'on the network' : 'on the network, with no address yet'
}

/** What loses its printer if this one goes: "Till 1" prints its receipts there, "Grill" its dishes. */
export const printerUsers = (id, setup) => [
  ...(setup.devices || []).filter(d => !d.revoked_at && d.settings?.receipt_printer_id === id).map(d => d.name),
  ...(setup.kds_stations || []).filter(s => s.settings?.printer_id === id).map(s => s.name),
]

export function printersSentence(printers, setup, now = Date.now()) {
  const on = printers.filter(p => p.is_active)
  if (!printers.length) return 'No printers here yet.'
  if (!on.length) return 'Every printer is switched off.'
  const said = on.map(p => ({ p, ...printerNow(p, setup, now) }))
  const bad = said.filter(x => x.todo)
  const failed = on.reduce((n, p) => n + (p.jobs?.failed || 0), 0)
  const tail = failed ? ' ' + ticketsWords(failed) + '.' : ''
  if (bad.length === 1) return (on.length > 1 ? unit(on.length, 'printer') + '. ' : '') + bad[0].p.name + ' ' + bad[0].does + '.' + tail
  if (bad.length === on.length && bad.every(x => x.word === 'Hub down')) return unit(on.length, 'printer') + '. ' + (bad.length === 2 ? 'Neither' : 'None') + ' can print while the venue hub is off.' + tail
  if (bad.length) return unit(on.length, 'printer') + ', ' + bad.length + ' need a look.' + tail
  const unsure = said.filter(x => x.tone !== 'done')
  if (unsure.length) return unit(on.length, 'printer') + '. ' + (unsure.length === 1 ? unsure[0].p.name + ' ' + unsure[0].does + '.' : unsure.length + ' haven\'t been checked lately.') + tail
  return (on.length === 1 ? on[0].name + ' is ready.' : (on.length === 2 ? 'Both' : 'All ' + on.length) + ' printers are ready.') + tail
}

/** A ticket sent to a printer: [its word, its Chip's tone]. */
export const JOB_WORDS = {
  queued: ['Waiting to print', 'due'], printing: ['Printing', 'info'], printed: ['Printed', 'done'],
  failed: ['Didn\'t print', 'late'], cancelled: ['Cancelled', 'plain'],
}
/** Whether a test print worked, in a sentence with its tone. stands: printerNow() of it, which says why one is still waiting. */
export function testPrintWords(job, printer, stands = null) {
  if (!job || job.status === 'queued') {
    const why = stands?.todo && stands.word !== 'Paper low' ? stands.todo : stands?.tone === 'plain' ? stands.says : ''
    return why ? ['Sent, but it waits. ' + why, 'due'] : ['Sent. Waiting for ' + printer + ' to print it.', 'info']
  }
  if (job.status === 'printing') return [printer + ' is printing it now.', 'info']
  if (job.status === 'printed') return ['It worked: ' + printer + ' printed the test.', 'done']
  return ['The test didn\'t print' + (job.error ? ': ' + job.error : '') + '. Put that right, then print it again.', 'late']
}

// ── What prints where ─────────────────────────────────

/**
 * Where this venue's paper comes out: a row for each till, kiosk and kitchen
 * printer box. { key, what, where, ok (false: nothing prints it), to (the page it is changed on) }.
 */
export function printRows(setup) {
  const printer = id => (setup.printers || []).find(p => p.id === id)
  const rows = []
  for (const kind of ['terminal', 'kiosk']) {
    for (const d of (setup.devices || []).filter(x => x.kind === kind && !x.revoked_at)) {
      const p = printer(d.settings?.receipt_printer_id)
      rows.push({
        key: d.id, what: (kind === 'kiosk' ? 'Receipts from ' : 'Receipts and bills from ') + d.name,
        where: p ? 'print on ' + p.name : 'print through its own browser', ok: !p || p.is_active, off: !!p && !p.is_active, printer: !!p,
        to: kind === 'kiosk' ? '/pos/kiosks' : '/pos/tills?till=' + d.id,
      })
    }
  }
  for (const s of (setup.kds_stations || []).filter(x => x.kind === 'printer' && x.is_active !== false)) {
    const p = printer(s.settings?.printer_id)
    rows.push({
      key: s.id, what: 'Dishes sent to ' + s.name, where: p ? 'print on ' + p.name : 'don\'t print: no printer is picked',
      ok: !!p?.is_active, off: !!p && !p.is_active, printer: !!p, to: '/pos/kitchen-flow',
    })
  }
  return rows
}
export function printingSentence(rows) {
  if (!rows.length) return 'No tills, kiosks or kitchen printers here yet.'
  const lost = rows.filter(r => !r.ok)
  if (lost.length === 1) return lost[0].what + (lost[0].off ? ' go to a printer that is switched off.' : ' don\'t print: no printer is picked.')
  if (lost.length) return lost.length + ' of ' + rows.length + ' don\'t print: they have no printer that is in use.'
  const own = rows.filter(r => !r.printer).length
  if (!own) return 'Everything here prints on a printer.'
  if (own === rows.length) return 'Receipts print through each till\'s or kiosk\'s own browser.'
  return rows.length - own + ' of ' + rows.length + (rows.length - own === 1 ? ' prints' : ' print') + ' on a printer, the rest through the device\'s own browser.'
}

// ── Tills ─────────────────────────────────────────────

/** A till's row in words: how it is used, then where its paper and cards go. `machine` is its card machine's name. */
export function tillLines(d, setup, machine) {
  const s = d.settings || {}
  const own = s.till_layout && s.till_layout !== 'venue' ? s.till_layout : setup.settings?.till_layout_id
  const layout = (own !== 'standard' && (setup.till_layouts || []).find(l => l.id === own)?.name) || 'standard'
  const stream = (setup.revenue_streams || []).find(r => r.id === s.revenue_stream_id)?.name
  const p = (setup.printers || []).find(x => x.id === s.receipt_printer_id)
  const numbers = s.mode === 'counter' && s.order_numbers ? ', orders ' + s.order_numbers.from + ' to ' + s.order_numbers.to : ''
  return [
    (s.mode === 'counter' ? 'Counter' : 'Table service') + numbers + ', with the ' + layout + ' layout.' + (stream ? ' Sales count as ' + stream + '.' : ''),
    (p ? 'Receipts print on ' + p.name : 'Receipts print through its own browser') + (machine ? ', cards go to ' + machine : '') + '.',
  ]
}

// ── Venue hub ─────────────────────────────────────────

export function hubSentence(hubs, { needsHub, hubFirst } = {}, now = Date.now()) {
  if (!hubs.length) {
    return needsHub ? 'No venue hub yet, so the network printers here can\'t print.'
      : 'No venue hub here. You need one for network printers and to keep trading with the internet down.'
  }
  const ok = hubs.filter(h => deviceNow(h, now).tone === 'done')
  if (ok.length < hubs.length) return devicesSentence(hubs, 'hub', now)
  const it = hubs.length === 1 ? 'it' : 'one of them'
  return devicesSentence(hubs, 'hub', now) + (!hubFirst ? ' Orders go over the internet.'
    : hubs.every(h => h.hub_first_from) ? ' It prints, and needs an update before orders can go through it.'
      : ' Orders go through ' + it + ', so the venue keeps trading with the internet down.')
}

/** A hub's updates in words: [text, tone]. latest: the newest version there is. */
export function hubUpdate(d, latest) {
  const u = d.info?.update || {}
  if (!d.app_version) return ['It says which version it runs once it has been heard from.', 'plain']
  if (!latest || d.app_version === latest) return ['Up to date.', 'done']
  if (u.updates === 'manual') return ['A newer version is out. This copy is updated by hand: install it again on the mini PC.', 'due']
  if (u.state === 'failed') return ['The last update didn\'t work: ' + (u.error || 'it tries again in half an hour') + '.', 'late']
  if (u.state === 'held_back') return ['It went back to its old version, because the new one kept stopping. Update now tries it again.', 'late']
  if (d.update_requested_at) return ['It updates at the next quiet moment, when nothing is printing.', 'info']
  if (d.settings?.auto_update === false) return ['A newer version is out, and it doesn\'t update by itself.', 'due']
  return ['A newer version is out. It updates by itself at the next quiet moment.', 'info']
}

/**
 * Orders don't go through this hub until it is updated (hub_first_from: the
 * version it needs; hub_first_for 'vouchers' when gift vouchers are all it
 * lacks): what will update it. The cloud never asks for one by itself.
 */
export function hubFirstWait(d) {
  if (!d.hub_first_from) return null
  const why = d.hub_first_for === 'vouchers' ? ' Its version can\'t check gift vouchers.' : ''
  const u = d.info?.update || {}
  const how = u.updates === 'manual' ? 'Install it again on the mini PC'
    : d.update_requested_at ? 'It updates at its next quiet moment'
      : u.state === 'held_back' ? 'Update now tries the new version again'
        : d.settings?.auto_update === false ? 'It doesn\'t update by itself, so press Update now'
          : 'It updates by itself at its next quiet moment'
  return 'Orders don\'t go through this hub until it runs version ' + d.hub_first_from + ' or later.' + why + ' ' + how + '. Until then the devices use the internet, and it still prints.'
}

/** What the hub's own copy of the venue is doing, from its last report (`m` = info.mirror). */
export function hubTrading(m, on, now = Date.now()) {
  if (!on) return 'Orders go over the internet. This hub only prints.'
  if (!m.on) return 'Standing by: another hub takes the orders, or this one hasn\'t loaded the venue yet.'
  return 'Orders go through it from ' + unit(m.devices || 0, 'device') + '. '
    + (m.to_send ? unit(m.to_send, 'change') + ' still to send to Macaroonie' : 'Everything is sent to Macaroonie')
    + (m.last_upload_at ? ', last sent ' + agoWords(m.last_upload_at, now) : '') + '.'
}

// ── Device updates ────────────────────────────────────

/** every 3 minutes, every minute. */
export const everyWords = secs => 'every ' + pullText(secs).replace(/^1 (?=minute$|hour$)/, '')
export function updatesSentence(pull) {
  return 'Devices are told about a change at once, and check for any they missed ' + everyWords(pull.content) + '.'
}

// ── Card machines ─────────────────────────────────────

/** lost: approved payments on no check, `lostText` what they add up to. */
export function cardsSentence(readers, lost = 0, lostText = '') {
  const tail = lost ? ' ' + unit(lost, 'payment') + ' (' + lostText + ') ' + (lost === 1 ? 'isn\'t' : 'aren\'t') + ' on a check.' : ''
  if (!readers.length) return 'No card machines here yet.' + tail
  const idle = readers.filter(r => !r.devices.length)
  const head = unit(readers.length, 'card machine') + '. '
  if (!idle.length) return head + (readers.length === 1 ? list(readers[0].devices.map(d => d.name)) + (readers[0].devices.length === 1 ? ' uses it.' : ' use it.') : 'Each is used by a till or kiosk.') + tail
  return head + (idle.length === 1 ? 'No till or kiosk uses ' + (readers.length === 1 ? 'it' : idle[0].name) + ' yet.' : idle.length + ' aren\'t used by a till or kiosk yet.') + tail
}

// ── Remote access ─────────────────────────────────────

export function remoteSentence(agents) {
  if (!agents.length) return 'See and control a tablet or PC at the venue from here. No devices yet.'
  const busy = agents.find(a => a.session)
  const on = agents.filter(a => a.online).length
  const who = busy ? (busy.session.started_by_name || 'Someone') + (busy.session.state === 'asking' ? ' is asking to connect to ' : ' is connected to ') + busy.name + '.' : 'Nobody is connected.'
  if (agents.length === 1) return agents[0].name + (on ? ' is online. ' : ' isn\'t online. ') + who
  if (on === agents.length) return (on === 2 ? 'Both' : 'All ' + on) + ' devices are online. ' + who
  return (on || 'None') + ' of ' + agents.length + ' devices ' + (on === 1 ? 'is' : 'are') + ' online. ' + who
}

/** What someone did in a session of the record: watched or controlled it, or only tried to. */
export const sessionVerb = s => (s.accepted_at ? (s.view_only ? 'watched' : 'controlled') : (s.state === 'asking' ? 'is asking to ' : 'tried to ') + (s.view_only ? 'watch' : 'control'))
/** How a session in the record went: "2 minutes, stopped at the device". */
export function sessionOutcome(s) {
  if (s.state !== 'ended') return s.state === 'asking' ? 'asking now' : 'connected now'
  const why = endReasonText(s.end_reason).toLowerCase()
  if (!s.accepted_at || !s.ended_at) return why
  const m = Math.max(0, Math.round((new Date(s.ended_at) - new Date(s.accepted_at)) / 60_000))
  return (m < 1 ? 'under a minute' : unit(m, 'minute')) + ', ' + why
}

// ── Device status ─────────────────────────────────────

const TILE_KIND = { hub: 'hub', till: 'terminal', kitchen: 'kds', kiosk: 'kiosk' }

/** What a tile that needs someone says: { does (after its name), todo }; null when it needs nobody. */
export function tileNeeds(t, now = Date.now()) {
  if (t.tone !== 'bad' && t.tone !== 'warn') return null
  if (t.kind === 'printer') return printerNeeds(t.status.split(' · ')[0], t.word, t.count)
  if (t.kind === 'card') {
    const failed = t.word === 'Failed'
    return {
      does: failed ? 'couldn\'t take its last payment, ' + agoWords(t.seen_at, now) : 'declined its last payment, ' + agoWords(t.seen_at, now),
      todo: failed ? 'Try another payment. If it fails too, switch the card machine off and on.' : 'One declined card is the guest\'s bank. If every card is declined, switch the card machine off and on.',
    }
  }
  if (t.kind === 'screen' && t.tone === 'warn') {
    const problem = t.facts.find(f => f.label === 'Problem')?.value
    return { does: 'has a problem' + (problem ? ': ' + problem : ''), todo: 'Reload it on Digital signage. If it stays, switch it off and on.' }
  }
  if (t.tone === 'warn') return { does: 'hasn\'t been heard from since it was linked', todo: 'Open the ' + (DEVICE_WORDS[TILE_KIND[t.kind]]?.one || 'screen') + ' on it, or link it again.' }
  return { does: 'hasn\'t been seen ' + forWords(t.seen_at, now), todo: CHECK[TILE_KIND[t.kind]] || CHECK.kds }
}

/** A tile's state in a sentence. */
export function tileSays(t, now = Date.now()) {
  const need = tileNeeds(t, now)
  if (need) return cap(need.does) + '.'
  if (t.tone === 'ok') return t.kind === 'printer' ? 'Ready.' : t.kind === 'card' ? longWords(t.status) + '.' : 'Working.'
  if (t.linked === false) return 'Not linked yet.'
  if (t.kind === 'printer') return /^Printed by /.test(t.status) ? longWords(t.status) + '.' : 'Not checked yet.'
  if (t.kind === 'card') return t.word === 'Quiet' ? 'No payments in the last 30 days.' : longWords(t.status) + '.'
  return 'Linked, not heard from yet.'
}

/** The rest of what is known about a tile, for its details. */
export function tileFacts(t, now = Date.now()) {
  return t.facts.filter(f => f.label !== 'State')
    .map(f => ({ label: f.label, value: f.label === 'Last seen' ? cap(agoWords(t.seen_at, now)) : longWords(f.value) }))
}

/** Device status in a sentence: model = techModel() (shared/techBoard.js). */
export function boardSentence(model, now = Date.now()) {
  const n = model.tiles.length
  const down = model.health.platform?.tone
  const first = down === 'bad' ? 'Macaroonie isn\'t answering properly. ' : down === 'warn' ? 'Macaroonie is running slowly. ' : ''
  if (!n) return first + 'No devices here yet.'
  const need = model.attention
  const ok = model.health.counts.ok
  const muted = model.tiles.filter(t => t.tone === 'muted')
  const unlinked = muted.filter(t => t.linked === false).length
  const unsure = muted.length - unlinked
  const rest = [unlinked ? unlinked + (unlinked === 1 ? ' isn\'t' : ' aren\'t') + ' linked yet' : null, unsure ? unsure + (unsure === 1 ? ' hasn\'t' : ' haven\'t') + ' been checked yet' : null].filter(Boolean)
  const tail = rest.length ? ' ' + cap(list(rest)) + '.' : ''
  if (!need.length) {
    if (!ok) return first + cap(list(rest)) + '.'
    if (ok === n) return first + (n === 1 ? model.tiles[0].name + ' is working.' : (n === 2 ? 'Both' : 'All ' + n) + ' devices are working.')
    return first + ok + ' of ' + n + ' devices ' + (ok === 1 ? 'is' : 'are') + ' working.' + tail
  }
  const working = ok ? ' ' + ok + (ok === 1 ? ' is' : ' are') + ' working.' : ''
  if (need.length === 1) return first + '1 needs a look: ' + need[0].name + ' ' + tileNeeds(need[0], now).does + '.'
  return first + need.length + ' need a look' + (need.length === 2 ? ': ' + list(need.map(t => t.name)) : '') + '.' + working
}
