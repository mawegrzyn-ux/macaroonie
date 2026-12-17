// Kitchen screens: a screen linked from the installer, boxes (a station with
// extra time, the printer from hub.mjs with a slip ticket design of its own,
// a Splitter, a Sleeper, a Finish together Sleeper), a prep time set and the
// venue's learned again (kds_prep_times, migration 323), kitchen flows (the till from
// till.mjs as a "sent from" filter, one shared by every location), an order
// the station bumped (its kitchen dish times, migration 322), the
// GloriaFood orders on the screens (the link: cash.mjs), and two kitchen
// screen designs (kds_designs, migration 355): the default with colours, a
// section colour and course bands, and a copy the linked screen picks.
import { ok, getApp } from '../app.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../../../src/middleware/auth.js'
import { submitServerEvent } from '../../../src/services/kitchenSvc.js'
import { ulid } from '../../../../shared/pos/ids.js'

/** A call as a linked device (Device <id>.<secret>), as the kitchen screen makes it. */
async function asDevice(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { authorization: `Device ${d.id}.${d.secret}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, 'content-type': 'application/json' },
    payload: JSON.stringify(body),
  })
  if (res.statusCode !== 200) throw new Error(method + ' ' + url + ': ' + res.statusCode + ' ' + res.body)
  return res.json()
}

export const order = 160

export async function fill(ctx) {
  const { V, mark, ids, made, c, step, post, put, patch, get, tenantId } = ctx
  const { dish, printer, tillDevice, orderType } = made
  const screen = await step('linked kitchen screen', async () => {
    const shown = await ok(c.post('/pos-api/pairings', { app: 'kds', device: { width: 1280, height: 800 } }), 'device code')
    await ok(c.post('/api/installer/lookup', { code: shown.code }), 'installer lookup')
    const linked = await post(`/api/pos/venues/${V}/link`, { code: shown.code, name: mark + ' Pass screen' })
    return { id: linked.device.id, secret: shown.secret }
  })
  // Kitchen screen designs (migration 355): the tenant's first is its
  // default; saved whole with a colour, a section colour and course bands;
  // then a copy, which the linked screen picks. The sweep sends the other
  // tenant's design ids to /kds-designs/:id and in the device's settings (a
  // copy_from naming another tenant's is tested in kitchen-designs.test.mjs:
  // the sweep can't see a copied look).
  const passLook = await step('kitchen screen design', async () => {
    const d = await post('/api/pos/kds-designs', { name: mark + ' Pass look' })
    return put('/api/pos/kds-designs/' + d.id, {
      name: d.name,
      look: { colours: { states: { allergy: '#b91c1c' }, sections: [{ name: mark + ' Sides', colour: '#facc15' }] }, course_bands: true },
      version: d.version,
    })
  })
  const grillLook = passLook ? await step('kitchen screen design copy', () => post('/api/pos/kds-designs', { name: mark + ' Grill look', copy_from: passLook.id })) : null
  if (grillLook) ids.kdsDesign = grillLook.id
  // The screen draws the copy (T2: settings.kds_design_id, checked as the tenant's).
  if (screen && grillLook) await step('kitchen screen design pick', () => patch(`/api/pos/devices/${screen.id}`, { name: mark + ' Pass screen', settings: { kds_design_id: grillLook.id } }))
  // A prep station with extra time for a Finish together Sleeper (29 Nov 2026).
  const station = await step('kitchen station', () => post(`/api/pos/venues/${V}/kds-stations`, { name: mark + ' Wok', kind: 'prep', settings: { extra_mins: 1 } }))
  // A kitchen printer in the flow (migration 191), with a ticket design of
  // its own printing a slip for each dish (settings.design_id, 28 Nov 2026).
  // Made first with only the design, so the sweep's copy of that write
  // (another company's design id and nothing else of A's) must be refused.
  const slipDesign = await step('slip ticket design', () => post('/api/pos/print-designs', { kind: 'kitchen', name: mark + ' Slips', layout: { print_as: 'dish', blocks: [
    { id: 'tt', type: 'title', opts: {} }, { id: 'it', type: 'items', opts: {} },
  ] } }))
  const printerBox = printer ? await step('kitchen printer box', async () => {
    const box = await post(`/api/pos/venues/${V}/kds-stations`, { name: mark + ' Ticket printer', kind: 'printer', settings: { design_id: slipDesign?.id ?? null } })
    return patch(`/api/pos/kds-stations/${box.id}`, { name: mark + ' Ticket printer', kind: 'printer', settings: { printer_id: printer.id, design_id: slipDesign?.id ?? null } })
  }) : null
  // A Splitter (kind balance, migration 183) whose pieces name one of the tenant's dishes.
  if (dish) await step('balance box', () => post(`/api/pos/venues/${V}/kds-stations`, { name: mark + ' Wings', kind: 'balance', settings: { pieces: [{ kind: 'dish', id: dish.id, label: dish.name, qty: 8 }] } }))
  // A Sleeper (migration 200): holds dishes for its minutes.
  await step('sleeper', () => post(`/api/pos/venues/${V}/kds-stations`, { name: mark + ' Delivery wait', kind: 'sleeper', settings: { delay_mins: 10 } }))
  // A Sleeper set to Finish together, and a prep time typed for the dish at
  // the Wok, then the venue's times learned again (kds_prep_times, migration
  // 323). The sweep sends this tenant's station and dish ids to the other's venue.
  await step('finish together sleeper', () => post(`/api/pos/venues/${V}/kds-stations`, { name: mark + ' Together', kind: 'sleeper', settings: { hold_mode: 'together', delay_mins: 15 } }))
  if (station && dish) {
    await step('prep time', () => put(`/api/pos/venues/${V}/prep-times`, { times: [{ station_id: station.id, item_id: dish.id, set_secs: 270 }] }))
    await step('prep times learned', () => post(`/api/pos/venues/${V}/prep-times/learn`, {}))
  }
  // Kitchen flows (migration 177): the first comes with the setup page; a
  // second copied from it, renamed, put first and in use.
  const tillSetup = station ? await step('till setup', () => get(`/api/pos/venues/${V}/setup`)) : null
  const mainFlow = tillSetup?.kds_flows?.[0]
  if (station && mainFlow) {
    // An order the station bumped (kitchen dish times, migration 322), sent
    // while the flow has the station alone, so no kitchen printer prints it
    // (tests that collect print jobs would get its ticket). It comes in as an
    // online order does (submitServerEvent()); the bump is the kitchen
    // screen's own, through POST /pos-api/events, which writes its rows.
    await step('kitchen flow, the station alone', () => put(`/api/pos/kds-flows/${mainFlow.id}`, {
      links: [{ from: null, to: station.id, targets: [] }],
      layout: { start: { x: 28, y: 28 }, [station.id]: { x: 378, y: 28 } },
    }))
    if (screen) {
      await step('kitchen order bumped', async () => {
        const orderId = crypto.randomUUID()
        const kitchenId = 'web-' + orderId
        const item = { id: 'fx-' + orderId.slice(0, 8), item_id: dish?.id || null, section_id: made.menuSection?.id || null, name: dish?.name || mark + ' Pad thai', qty: 1 }
        const sent = await submitServerEvent(tenantId, V, 'kitchen.order_in', { order: { id: kitchenId, order_id: orderId, number: 'K1', items: [item] } })
        if (!sent.ok) throw new Error('kitchen order: ' + sent.error)
        const out = await asDevice(screen, 'POST', '/pos-api/events', { events: [{ id: ulid(), type: 'kitchen.bumped', client_at: new Date().toISOString(), payload: { order_id: kitchenId, station_id: station.id } }] })
        if (!out.results?.[0]?.ok) throw new Error('bump: ' + out.results?.[0]?.error)
        ids.kitchenOrder = kitchenId
        return out
      })
    }
    await step('kitchen flow', () => put(`/api/pos/kds-flows/${mainFlow.id}`, {
      links: [{ from: null, to: station.id, targets: [] }, ...(printerBox ? [{ from: null, to: printerBox.id, targets: [] }] : [])],
      layout: { start: { x: 28, y: 28 }, [station.id]: { x: 378, y: 28 } },
    }))
    const busy = await step('second kitchen flow', () => post(`/api/pos/venues/${V}/kds-flows`, { name: mark + ' Busy', copy_from: mainFlow.id }))
    if (busy) {
      await step('rename kitchen flow', () => patch(`/api/pos/kds-flows/${busy.id}`, { name: mark + ' Busy night' }))
      await step('kitchen flows order', () => put(`/api/pos/venues/${V}/kds-flows/order`, { ids: [busy.id, mainFlow.id] }))
      await step('kitchen flow in use', () => put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: busy.id }))
      // A "sent from" filter (migration 192) on the flow not in use: this
      // venue's till, by id; and the printer gets every dish but the till's
      // (an Except link, migration 204).
      if (tillDevice?.device) {
        await step('kitchen flow sent from', () => put(`/api/pos/kds-flows/${mainFlow.id}`, {
          links: [
            { from: null, to: station.id, targets: [{ kind: 'device', id: tillDevice.device.id }] },
            ...(printerBox ? [{ from: null, to: printerBox.id, targets: [{ kind: 'device', id: tillDevice.device.id }], exclude: true }] : []),
          ],
          layout: { start: { x: 28, y: 28 }, [station.id]: { x: 378, y: 28 } },
        }))
      }
    }
    // A flow shared by every location (migration 192): boxes by name, a dish
    // filter and a till by name. Hertford's setup page first, so it has a
    // flow of its own before any shared one exists.
    if (ids.venue2) await step('hertford till setup', () => get(`/api/pos/venues/${ids.venue2}/setup`))
    const sharedFlow = await step('shared kitchen flow', () => post(`/api/pos/venues/${V}/kds-flows`, { name: mark + ' Every site', shared: true }))
    if (sharedFlow) {
      const wokBox = crypto.randomUUID()
      const passBox = crypto.randomUUID()
      await step('shared kitchen flow links', () => put(`/api/pos/kds-flows/${sharedFlow.id}`, {
        boxes: [{ id: wokBox, name: station.name, kind: 'prep' }, { id: passBox, name: mark + ' Pass', kind: 'expo' }],
        links: [
          { from: null, to: wokBox, targets: [...(dish ? [{ kind: 'item', id: dish.id }] : []), { kind: 'device', name: mark + ' Till 1' }] },
          { from: wokBox, to: passBox, targets: [{ kind: 'device', name: mark + ' Bar till' }], exclude: true },
        ],
        layout: { start: { x: 28, y: 28 }, [wokBox]: { x: 378, y: 28 } },
      }))
    }
  }
  // GloriaFood's orders on the kitchen screens (migration 178).
  if (orderType) {
    await step('gloriafood kitchen settings', () => patch(`/api/pos/venues/${V}/settings`, {
      kds_gloriafood: true, kds_gloriafood_lead_mins: 25, kds_gloriafood_types: { pickup: orderType.id, delivery: null },
    }))
  }
}
