// shared/pos/sequencer.js
//
// Puts a venue's till events in one order. The cloud runs it now
// (api/src/services/posSvc.js, Postgres); the venue hub will run the same
// code over SQLite (docs/POS.md). Each event is:
//   1. looked up by id: an event sent twice gets its first answer again
//   2. checked (shape, staff, permissions, the check rules in checks.js)
//      against the current state, so an event made offline on a check that
//      changed elsewhere is refused with a reason (a conflict for a manager)
//   3. numbered (seq) and given the trading day; a new check gets its
//      device's code (its number and order number come from the device
//      itself, numbers.js), and each device's highest numbers are kept
//   4. stored with the checks it changed and the print jobs it makes
//
// The store does the I/O. Every method may be async; `run(venueId, fn)` must
// run fn with the venue locked (one event at a time per venue) and inside
// one transaction:
//   findEvent(id)          -> stored event | null
//   findRejection(id)      -> { error, code } | null
//   reloadContext()        -> context() read again (optional): a store that caches its
//                             context for a batch, asked when the flow in use (or one a
//                             switch asks for) isn't in it, a flow made since the batch began
//   context()              -> { staffById, print (printing.js cfg), timezone, settings,
//                               kitchen (kitchen.js cfg: stations, flows [{ id, name, links }], ...),
//                               devices: { [id]: { short_code, kind, and for a kitchen
//                               screen name, can_switch_flow } } }
//   venueState()           -> { last_seq, numbers: { [deviceId]: numbers.js }, day | null,
//                               flow: { id, switched_at, switched_by } the kitchen flow in
//                               use as kept (id null: the first) }
//   openDay({ business_date, at }) -> day { id, business_date }
//   loadChecks(ids)        -> { [id]: check }
//   openChecksOnTables(tableIds) -> [check] the venue's open checks holding
//                             any of the tables, as their main table or a
//                             joined one (shared/pos/tables.js): asked for
//                             events that put a check on a table or join
//                             tables to it. A store without it skips the
//                             rules about tables another check holds.
//   openCheckCount(dayId)  -> number
//   saveEvent(event)       (event has seq and assigned)
//   saveChecks({ [id]: check }, event)
//   saveJobs(jobs, event)
//   saveRejection(event, error, code)
//   saveVenueState({ last_seq, numbers?, flow? })   numbers only when a device's changed,
//                          flow only when kitchen.flow_switched changed it
//   closeDay(day, event)   end the trading day (Z report)
// Kitchen screens (shared/pos/kitchen.js; context().kitchen.enabled when the
// venue has kitchen stations):
//   loadKitchenOrders(ids)               -> { [id]: kitchen order }
//   saveKitchenOrders({ [id]: order }, event)
//   saveKitchenLog(rows, event, orders)  speed of service (bumps, recalls, remakes)
// With a Splitter in the flow in use (migration 183), for events that send
// dishes to the kitchen:
//   loadOpenKitchenOrders()   -> { [id]: kitchen order } (still in the kitchen)
//   loadBalanceTurns()        -> { [boxId]: station id it picked last }
//   saveBalanceTurns({ [boxId]: station id })
// and with a Smart one (share_mode 'speed'), to measure each station's pace:
//   loadRecentKitchenOrders(minutes) -> { [id]: kitchen order } changed in
//                                       the last `minutes` (any status)
// Kitchen events (bump, recall, ...) come from kitchen screens, which nobody
// signs in to: they need no staff member and don't open a trading day.
// The kitchen flow in use (29 Nov 2026) is state, not context: every event is
// decided with withFlowInUse(context().kitchen, venueState().flow), and
// kitchen.flow_switched (decideFlowSwitch()) changes it, so a switch counts
// from the next event, at the venue hub (mirror.js) as in the cloud. A store
// that leaves flow out of venueState() routes every dish along the first flow.
// Kitchen printers in the flow (kitchenPrint.js, migration 191): after every
// kitchen change the changed orders print what has reached a printer; the
// jobs carry station_id and kitchen_order_id. kitchen.print_due (the minute
// sweep, when a dish's time has come) prints from loadOpenKitchenOrders().
// Card machine payments (shared/pos/cards.js, migration 193): an event that
// puts a card machine payment on a check, or refunds one, names its attempt;
//   loadCardPayment(id)            -> the attempt (pos_card_payments row) | null
//   useCardPayment(id, event)      the attempt is now on a check (used once)
// A store without them (the venue hub, offline) refuses such events: card
// machines need the internet anyway.
// Loyalty rewards (shared/loyalty.js, migration 211): a discount.applied
// that spends a reward names the redemption the server reserved;
//   loadLoyaltyRedemption(id)      -> the redemption (loyalty_redemptions row) | null
//   useLoyaltyRedemption(id, event) the redemption is now on a check (used once)
// Without them the event is refused the same way.
// Gift vouchers (shared/vouchers.js voucherNeed(), docs/VOUCHERS.md 6.4): a
// voucher sold (voucher.added), a gift voucher payment, an item voucher's
// discount and a sale refund name what the server reserved;
//   loadVoucher(need)              -> what voucherProblem() judges (voucherSvc.loadForEvent(),
//                                     the voucher's row locked first); for an item
//                                     voucher's hold also face_value_pence, which the
//                                     event keeps as assigned.voucher_face (R1)
//   useVoucher(need, event)        the hold used, the sale on the check, the
//                                  refunded vouchers cancelled (in this transaction)
// Without them the event is refused ('Gift vouchers need the internet').

import { applyEvent, checksTouched, eventProblem, CHECK_EVENTS } from './checks.js'
import { permissionProblem } from './permissions.js'
import { jobsForEvent } from './printing.js'
import { businessDate } from './reports.js'
import { cardNeed, cardProblem } from './cards.js'
import { loyaltyNeed, loyaltyProblem } from '../loyalty.js'
import { voucherNeed, voucherProblem } from '../vouchers.js'
import {
  KITCHEN_EVENTS, applyKitchenEvent, kitchenEventProblem, kitchenOrdersTouched,
  kitchenForCheckEvent, kitchenOrdersForCheckEvent, PACE_MINUTES,
  KITCHEN_FLOW_SWITCH, withFlowInUse, decideFlowSwitch,
} from './kitchen.js'
import { kitchenPrintJobs, hasPrinters } from './kitchenPrint.js'
import { noteNumbers } from './numbers.js'
import { tablesAsked, tableHolders } from './tables.js'

// Events that can send dishes through a Splitter.
const BALANCE_EVENTS = ['lines.sent', 'course.fired', 'kitchen.order_in']
const hasBalanceBox = k => !!k?.enabled && Object.values(k.stations || {}).some(s => s.kind === 'balance')
const hasSmartBox = k => Object.values(k.stations || {}).some(s => s.kind === 'balance' && s.settings?.share_mode === 'speed')

/**
 * The kitchen config with what a Splitter needs (the open orders, its last
 * picks, and for a Smart one the orders bumped lately), when it can matter.
 * The recent orders go back a while before the pace window, so its first
 * bumps have the bump before them.
 */
async function kitchenWithBalance(store, kitchen, event) {
  if (!hasBalanceBox(kitchen) || !BALANCE_EVENTS.includes(event.type) || !store.loadOpenKitchenOrders) return kitchen
  const recent = hasSmartBox(kitchen) && store.loadRecentKitchenOrders ? await store.loadRecentKitchenOrders(PACE_MINUTES * 2) : null
  return { ...kitchen, balance: { open: await store.loadOpenKitchenOrders(), recent, last: await store.loadBalanceTurns(), picks: {} } }
}

export function createSequencer(store) {
  async function submit(event, { now = new Date() } = {}) {
    return store.run(event.venue_id, async () => {
      const dup = await store.findEvent(event.id)
      if (dup) return { ok: true, duplicate: true, seq: dup.seq, event: dup, checks: {}, jobs: [] }
      const rej = await store.findRejection(event.id)
      if (rej) return { ok: false, duplicate: true, error: rej.error, code: rej.code }

      const refuse = async (error, code) => {
        await store.saveRejection(event, error, code)
        return { ok: false, error, code }
      }

      const isKitchen = KITCHEN_EVENTS.includes(event?.type)
      // A switch of the kitchen flow is decided at a venue whose kitchen is off too (Store tech can switch there).
      const isSwitch = event?.type === KITCHEN_FLOW_SWITCH
      const shape = isKitchen ? kitchenEventProblem(event) : eventProblem(event)
      if (shape) return refuse(shape, 'invalid')
      let ctx = await store.context()
      if (!isKitchen && !ctx.staffById[event.staff_id]) return refuse('Unknown staff member', 'staff')
      if (isKitchen && !isSwitch && !ctx.kitchen?.enabled) return refuse('Kitchen screens aren\'t set up at this venue', 'kitchen_off')

      const vs = await store.venueState()
      // A flow in use (or asked for) that a context the store cached for a
      // batch doesn't have: made since the batch began. The store loads it again.
      const knows = id => !id || !Array.isArray(ctx.kitchen?.flows) || ctx.kitchen.flows.some(f => f.id === id)
      if (store.reloadContext && (!knows(vs.flow?.id) || (isSwitch && !knows(event.payload?.flow_id)))) ctx = await store.reloadContext()
      // The kitchen as it is for this event: the links of the flow in use now.
      const kitchenNow = withFlowInUse(ctx.kitchen, vs.flow)
      let day = vs.day
      // What a guest enters on a customer display is no sale: after the Z it opens no new day.
      if (!day && !isKitchen && event.type !== 'check.guest_entry') {
        const settings = ctx.settings || {}
        day = await store.openDay({ business_date: businessDate(now, ctx.timezone, settings.day_starts_at), at: now })
      }
      const assigned = { day_id: day?.id ?? null }
      // A new check is numbered by its device (numbers.js): stamp the device's
      // code on it and remember the device's numbers for the trading day.
      const numbersBefore = vs.numbers || {}
      let numbers = numbersBefore
      if (event.type === 'check.opened') {
        const code = ctx.devices?.[event.device_id]?.short_code
        if (code) assigned.number_code = code
        if (Number.isInteger(event.payload?.number) && day) {
          numbers = noteNumbers(numbers, event.device_id, day.business_date, event.payload)
        }
      }
      const stored = { ...event, assigned, received_at: now.toISOString() }

      let changed = {}
      let before = {}
      let kitchen = {}
      let kitchenLog = []
      let kcfg = kitchenNow
      let kitchenJobs = null
      let card = null
      let reward = null
      let voucher = null
      let flowState = null
      let flowOut = null
      if (event.type === 'kitchen.print_due') {
        // Nothing to bump or change: only what a printer is waiting for.
        if (!hasPrinters(kitchenNow) || !store.loadOpenKitchenOrders) return { ok: true, nothing: true, checks: {}, jobs: [] }
        const open = await store.loadOpenKitchenOrders()
        const due = kitchenPrintJobs(open, kitchenNow, stored.received_at)
        if (!due.jobs.length) return { ok: true, nothing: true, checks: {}, jobs: [] }
        kitchen = Object.fromEntries(due.changed.map(id => [id, open[id]]))
        kitchenJobs = due.jobs
      } else if (isSwitch) {
        // Dishes from the next event on follow the flow put in use here.
        const r = decideFlowSwitch(stored, ctx, vs.flow)
        if (!r.ok) return refuse(r.error, r.code)
        flowState = r.state
        flowOut = r.flow
      } else if (isKitchen) {
        const orders = await store.loadKitchenOrders(kitchenOrdersTouched(stored))
        kcfg = await kitchenWithBalance(store, kitchenNow, stored)
        const r = applyKitchenEvent(orders, stored, kcfg)
        if (!r.ok) return refuse(r.error, r.code)
        kitchen = r.orders
        kitchenLog = r.log
      } else if (CHECK_EVENTS.includes(event.type)) {
        before = await store.loadChecks(checksTouched(event))
        card = cardNeed(stored, before)
        if (card) {
          if (!store.loadCardPayment) return refuse('Card machine payments need the internet', 'card')
          const why = cardProblem(stored, card, await store.loadCardPayment(card.id))
          if (why) return refuse(why, 'card')
        }
        reward = loyaltyNeed(stored, before)
        if (reward) {
          if (!store.loadLoyaltyRedemption) return refuse('Loyalty rewards need the internet', 'loyalty')
          const why = loyaltyProblem(stored, reward, await store.loadLoyaltyRedemption(reward.id))
          if (why) return refuse(why, 'loyalty')
        }
        voucher = voucherNeed(stored, before)
        if (voucher) {
          if (!store.loadVoucher) return refuse('Gift vouchers need the internet', 'voucher')
          const row = await store.loadVoucher(voucher)
          const why = voucherProblem(stored, voucher, row)
          if (why) return refuse(why, 'voucher')
          // An item voucher on dishes: what it was sold for goes on the
          // discount (the day's Item vouchers redeemed, R1); the till can't know it.
          if (voucher.discount && Number.isInteger(row?.face_value_pence)) assigned.voucher_face = row.face_value_pence
        }
        // Who holds the tables this event asks for (combined tables, tables.js).
        const asked = store.openChecksOnTables ? tablesAsked(stored, before) : []
        const holders = asked.length ? tableHolders(await store.openChecksOnTables(asked), asked, stored.check_id) : null
        const r = applyEvent(before, stored, holders ? { ...ctx, holders } : ctx)
        if (!r.ok) return refuse(r.error, r.code)
        changed = r.checks
        const kitchenIds = kitchenNow?.enabled ? kitchenOrdersForCheckEvent(stored) : []
        if (kitchenIds.length) {
          const orders = await store.loadKitchenOrders(kitchenIds)
          kcfg = await kitchenWithBalance(store, kitchenNow, stored)
          kitchen = kitchenForCheckEvent(stored, before, changed, orders, kcfg)
        }
      } else if (event.type === 'drawer.opened') {
        const why = permissionProblem(ctx.staffById, event, 'open_drawer')
        if (why) return refuse(why, 'permission')
      } else if (event.type === 'day.closed') {
        const why = permissionProblem(ctx.staffById, event, 'close_day')
        if (why) return refuse(why, 'permission')
        const open = await store.openCheckCount(day.id)
        if (open) return refuse(open === 1 ? 'A check is still open: close it first' : open + ' checks are still open: close them first', 'open_checks')
      }

      const jobs = jobsForEvent(stored, before, changed, ctx.print || {})
      // The kitchen's own printers: what has reached them now.
      if (!kitchenJobs && hasPrinters(kcfg) && Object.keys(kitchen).length) kitchenJobs = kitchenPrintJobs(kitchen, kcfg, stored.received_at).jobs
      if (kitchenJobs) jobs.push(...kitchenJobs)
      const seq = (Number(vs.last_seq) || 0) + 1
      stored.seq = seq
      await store.saveEvent(stored)
      if (Object.keys(changed).length) await store.saveChecks(changed, stored)
      if (card) await store.useCardPayment(card.id, stored)
      if (reward) await store.useLoyaltyRedemption(reward.id, stored)
      if (voucher) await store.useVoucher(voucher, stored)
      if (Object.keys(kitchen).length) await store.saveKitchenOrders(kitchen, stored)
      if (kitchenLog.length) await store.saveKitchenLog(kitchenLog, stored, kitchen)
      if (kcfg?.balance && Object.keys(kcfg.balance.picks).length) await store.saveBalanceTurns(kcfg.balance.picks)
      if (jobs.length) await store.saveJobs(jobs, stored)
      await store.saveVenueState({ last_seq: seq, ...(numbers !== numbersBefore ? { numbers } : {}), ...(flowState ? { flow: flowState } : {}) })
      if (event.type === 'day.closed') await store.closeDay(day, stored)
      return { ok: true, seq, event: stored, checks: changed, jobs, kitchen, ...(flowOut ? { flow: flowOut } : {}) }
    })
  }

  /** Submit events in order; each gets its own answer. */
  async function submitAll(events, opts) {
    const results = []
    for (const e of events) results.push({ id: e.id, ...(await submit(e, opts)) })
    return results
  }

  return { submit, submitAll }
}
