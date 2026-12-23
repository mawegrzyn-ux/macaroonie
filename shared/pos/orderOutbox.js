// shared/pos/orderOutbox.js
//
// The orders a self-order kiosk has been paid for (by card, or by a gift
// voucher whose hold is kept) and that haven't reached the till yet. The
// money has moved, so an order leaves this list only once whoever decides it
// (the venue hub or the cloud) has answered every event of it for good.
//
// An order is sent whole and always as it was (the same events, the same
// ids): one that did arrive is answered as a duplicate, so sending it again
// never makes it twice. orderOutcome() says what the answers mean:
//
//   taken    every event is in: off the list
//   refused  an event is refused for good and nothing is left to decide: off
//            the list (it is in the managers' Refused changes; sent again it
//            would only get the same answer)
//   wait     an event wasn't decided: the venue hub turned it away for now
//            (`retry: true`: the internet down for a card, voucher or loyalty
//            event, or the hub still sending the order), or gave no answer.
//            The order stays and is sent again, also when another event of it
//            was refused for good: the payment may be the one still waiting.
//
// Each pass goes through the whole list, so an order that has to wait (a gift
// voucher with the internet down) never holds back the ones behind it, and an
// order added while one is being sent is never lost. Passes that get nothing
// through come further and further apart (OUTBOX_WAITS_MS).
//
// Used by the kiosk (pos/src/kiosk/store.js), and by the hub's tests with the
// real hub answering. No clock or storage of its own: the caller gives both.

/** The wait before the next pass, by how many in a row got nothing through. */
export const OUTBOX_WAITS_MS = [3000, 5000, 10000, 20000, 30000]
/** Between passes while the kiosk has no connection (it sends at once when it is back). */
export const OUTBOX_OFFLINE_MS = 15000

/** A refusal that stands only for now: the same event sent again may be taken. */
export const forNow = r => !!r && !r.ok && r.retry === true

/**
 * What the answers (results: [{ id, ok, error, code, retry }]) to an order's
 * events mean for it: { outcome: 'taken' | 'refused' | 'wait', error, code }.
 * An event with no answer counts as not decided. A refusal given again (a
 * duplicate) is still a refusal.
 */
export function orderOutcome(events, results) {
  const answers = new Map((results || []).filter(r => r?.id).map(r => [r.id, r]))
  let waiting = null
  let refused = null
  for (const e of events || []) {
    const r = answers.get(e.id)
    if (r?.ok) continue
    if (!r || forNow(r)) waiting = waiting || r || { error: null, code: null }
    else refused = refused || r
  }
  const why = waiting || refused
  return {
    outcome: waiting ? 'wait' : refused ? 'refused' : 'taken',
    error: why?.error || null, code: why?.code || null,
  }
}

const keyOf = entry => entry?.events?.[0]?.id || null

/**
 * The list and its sending. opts:
 *   send(events)      -> the answers to one order's events ([{ id, ok, ... }]); throws when there is no
 *                        answer (err.offline) or an error one (err.status)
 *   save(entries)     keep the list on the device (after every change)
 *   changed(entries)  the list changed (for the screens)
 *   taken(entry)      an order arrived
 *   refused(entry, outcome)  an order was refused for good, and left the list
 *   failed(err)       a send that threw
 *   online()          whether the kiosk has a connection (no: OUTBOX_OFFLINE_MS)
 *   setTimer, clearTimer  setTimeout and clearTimeout, for tests
 * An entry is { at, order_no, events, error }: error is why it still waits.
 */
export function createOrderOutbox({
  send, save = async () => {}, changed = () => {}, taken = () => {}, refused = () => {}, failed = () => {}, online = () => true,
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = t => clearTimeout(t),
}) {
  let entries = []
  let started = false
  let timer = null
  let running = null
  let quiet = 0          // passes in a row that got nothing through

  function set(next) {
    entries = next
    changed(entries)
    return save(entries)
  }

  function schedule(ms) {
    clearTimer(timer)
    timer = started ? setTimer(() => { timer = null; flush() }, ms) : null
  }

  async function pass() {
    let moved = false
    for (const key of entries.map(keyOf)) {
      const entry = entries.find(x => keyOf(x) === key)
      if (!entry) continue
      let r
      try {
        r = orderOutcome(entry.events, await send(entry.events))
      } catch (err) {
        failed(err)
        // Nobody answered (or this kiosk was removed): the next ones wouldn't get through either.
        if (err?.offline || err?.status === 401) break
        continue
      }
      // From here on the list as it is now: an order may have been added while this one was sent.
      if (r.outcome === 'wait') {
        if (entry.error !== r.error) await set(entries.map(x => (keyOf(x) === key ? { ...x, error: r.error } : x)))
        continue
      }
      moved = true
      await set(entries.filter(x => keyOf(x) !== key))
      if (r.outcome === 'taken') taken(entry)
      else refused(entry, r)
    }
    return moved
  }

  /** Send the list now (one pass at a time: a call while one runs waits for it). */
  function flush() {
    if (running) return running
    if (!entries.length) return Promise.resolve()
    clearTimer(timer)
    timer = null
    running = pass().then(moved => {
      quiet = moved ? 0 : quiet + 1
    }).finally(() => {
      running = null
      if (entries.length) schedule(online() ? OUTBOX_WAITS_MS[Math.min(quiet, OUTBOX_WAITS_MS.length - 1)] : OUTBOX_OFFLINE_MS)
    })
    return running
  }

  return {
    /** What was kept on the device before a restart. Changes and saves nothing. */
    load(list) { entries = Array.isArray(list) ? list.filter(keyOf) : [] },
    start() { started = true; schedule(0) },
    stop() { started = false; clearTimer(timer); timer = null },
    /** Another paid order to send: kept first, then sent. Resolves once it is kept. */
    async add(entry) {
      quiet = 0
      const kept = set([...entries, entry])
      schedule(OUTBOX_WAITS_MS[0])
      await kept
    },
    /** Send soon (0: now), as when the connection comes back. */
    soon(ms = 0) { quiet = 0; schedule(ms) },
    flush,
    get entries() { return entries },
  }
}
