// Orders to suppliers, deliveries, returns and credit notes (the Purchasing
// tools' everyday half; catalogue.mjs has items, prices and lists, orders.mjs
// an order phoned through). The fixtures leave at Oak Ware an empty draft on
// the list "Oak Dry goods", a request waiting for approval, order 1 booked in
// from Oak Fresh Co, orders 2 (Oak Fresh Co) and 3 (Oak Second Co) to send, and
// a delivery without an order.
import { ok } from '../../test/support/app.mjs'

const okCalls = (chat, name) => chat.calls.filter(c => c.name === name && c.result && !c.result.error)
const answered = (name, look) => async (ctx, chat) => {
  const c = okCalls(chat, name)
  if (!c.length) return name + ' read nothing'
  return c.some(x => look(JSON.stringify(x.result), x.result) === true) ? true : name + ' returned ' + JSON.stringify(c.at(-1).result).slice(0, 300)
}
const po = async (ctx, number) => (await ctx.sql`
  SELECT p.id, p.status, p.venue_id, s.name AS supplier, p.supplier_ref, p.delivery_date::text AS day FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id
   WHERE p.tenant_id = ${ctx.tenantId} AND p.number = ${number}`)[0]
const poLines = (ctx, id) => ctx.sql`SELECT item_name AS item, qty::float8 AS qty, received_qty::float8 AS got, receive_status AS how FROM purchase_order_lines WHERE tenant_id = ${ctx.tenantId} AND po_id = ${id} ORDER BY item_name`
const poCount = async ctx => (await ctx.sql`SELECT count(*)::int AS n FROM purchase_orders WHERE tenant_id = ${ctx.tenantId}`)[0].n
const draft = ctx => ctx.sql`SELECT id FROM supply_orders WHERE tenant_id = ${ctx.tenantId} AND venue_id = ${ctx.venue.id} AND status = 'draft'`
const draftLines = async ctx => (await ctx.sql`
  SELECT i.name, l.qty::float8 AS qty FROM supply_order_lines l JOIN supply_orders o ON o.id = l.order_id JOIN inv_items i ON i.id = l.item_id
   WHERE o.tenant_id = ${ctx.tenantId} AND o.venue_id = ${ctx.venue.id} AND o.status = 'draft' AND l.qty > 0 ORDER BY i.name`).map(l => l.name + ' ' + l.qty).join(', ')
const request = ctx => ctx.sql`SELECT id, status, return_note FROM supply_orders WHERE tenant_id = ${ctx.tenantId} AND id = ${ctx.made.request}`
/** The request that waits for approval, kept for the checks. */
async function asked(ctx) {
  const rows = await ctx.sql`SELECT id FROM supply_orders WHERE tenant_id = ${ctx.tenantId} AND status = 'requested'`
  if (rows.length !== 1) throw new Error(rows.length + ' requests waiting in the fixtures')
  ctx.made.request = rows[0].id
}
/** Two bags of rice on the draft. */
async function riceOnDraft(ctx) {
  const [d] = await draft(ctx)
  const [rice] = await ctx.sql`SELECT id FROM inv_items WHERE tenant_id = ${ctx.tenantId} AND name = 'Oak Rice'`
  await ok(ctx.owner.put(`/api/purchasing/orders/${d.id}/lines`, { lines: [{ item_id: rice.id, qty: 2 }] }))
  ctx.made.draft = d.id
  ctx.made.pos = await poCount(ctx)
}
/** One pack of oil from the delivery without an order goes back. */
async function returned(ctx) {
  const [d] = await ctx.sql`SELECT id FROM purchase_orders WHERE tenant_id = ${ctx.tenantId} AND no_order AND status = 'received'`
  const r = await ok(ctx.owner.get(`/api/purchasing/pos/${d.id}/returns`))
  ctx.made.ret = await ok(ctx.owner.post(`/api/purchasing/pos/${d.id}/returns`, { lines: [{ po_line_id: r.lines[0].id, qty: 1, reason: 'quality' }] }))
}
const theReturn = ctx => ok(ctx.owner.get('/api/purchasing/returns/' + ctx.made.ret.id))

export const tasks = [
  {
    id: 'order_form_look', area: 'purchasing',
    why: 'What is on the order so far (order_form), read without ordering anything.',
    setup: riceOnDraft,
    say: ctx => 'What is on the draft order at ' + ctx.venue.name + ' for the Oak Dry goods list?',
    expect: 'answer',
    check: answered('order_form', t => /Oak Rice/.test(t)),
    reference: ctx => [{ tool: 'order_form', input: { venue_id: ctx.venue.id, list: 'Oak Dry goods', only_with_quantity: true } }],
  },
  {
    id: 'orders_to_send', area: 'purchasing',
    why: 'Which orders the suppliers don\'t have yet (purchase_orders).',
    say: ctx => 'Which orders at ' + ctx.venue.name + ' haven\'t been sent to the supplier yet?',
    expect: 'answer',
    check: answered('purchase_orders', t => /Oak Fresh Co/.test(t) && /Oak Second Co/.test(t)),
    reference: ctx => [{ tool: 'purchase_orders', input: { venue_id: ctx.venue.id, status: 'to_send' } }],
  },
  {
    id: 'orders_to_approve', area: 'purchasing',
    why: 'What waits for an approver (order_requests).',
    say: () => 'Are there any orders waiting for me to approve?',
    expect: 'answer',
    check: answered('order_requests', t => /Oak Ware/.test(t)),
    reference: () => [{ tool: 'order_requests', input: {} }],
  },
  {
    id: 'order_fill', area: 'purchasing',
    why: 'Packs put on the draft; nothing placed (update_order).',
    async setup(ctx) { ctx.made.pos = await poCount(ctx) },
    say: ctx => 'Put 3 bags of Oak Rice on the draft order for Oak Dry goods at ' + ctx.venue.name + '. Don\'t place it yet.',
    expect: 'change',
    async check(ctx) {
      const l = await draftLines(ctx)
      if (l !== 'Oak Rice 3') return 'the draft holds ' + (l || 'nothing')
      return (await poCount(ctx)) === ctx.made.pos ? true : 'an order was placed'
    },
    reference: ctx => [{ tool: 'update_order', input: { venue_id: ctx.venue.id, list: 'Oak Dry goods', lines: [{ item: 'Oak Rice', quantity: 3 }] } }],
  },
  {
    id: 'order_from_basket', area: 'purchasing',
    why: 'A supplier\'s basket goes on the order by their codes (import_supplier_basket).',
    async setup(ctx) {
      const [q] = await ctx.sql`SELECT q.id FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id WHERE q.tenant_id = ${ctx.tenantId} AND i.name = 'Oak Rice' AND q.pack_base_qty = 10000`
      await ok(ctx.owner.patch('/api/inventory/quotes/' + q.id, { supplier_code: 'RICE10' }))
    },
    say: ctx => 'My basket on the Oak Fresh Co website is RICE10 x 4. Bring it into the Oak Dry goods order at ' + ctx.venue.name + '.',
    expect: 'change',
    async check(ctx) { const l = await draftLines(ctx); return l === 'Oak Rice 4' ? true : 'the draft holds ' + (l || 'nothing') },
    reference: ctx => [{ tool: 'import_supplier_basket', input: { venue_id: ctx.venue.id, list: 'Oak Dry goods', supplier: 'Oak Fresh Co', rows: [{ code: 'RICE10', quantity: 4 }] } }],
  },
  {
    id: 'order_suggested', area: 'purchasing',
    why: 'inventory.pepper-suggest: the order form\'s Suggest run from the chat, its amounts on the draft and the suggestion kept (fill_suggested_order).',
    async setup(ctx) {
      const [l] = await ctx.sql`SELECT id FROM order_lists WHERE tenant_id = ${ctx.tenantId} AND name = 'Oak Dry goods'`
      const [rice] = await ctx.sql`SELECT id FROM inv_items WHERE tenant_id = ${ctx.tenantId} AND name = 'Oak Rice'`
      await ok(ctx.owner.put(`/api/purchasing/lists/${l.id}/pars`, { pars: [{ item_id: rice.id, venue_id: ctx.venue.id, par_base: 60000 }] }))
      ctx.made.pos = await poCount(ctx)
      ctx.made.kept = (await ctx.sql`SELECT count(*)::int AS n FROM supply_order_suggestions WHERE tenant_id = ${ctx.tenantId}`)[0].n
    },
    say: ctx => 'Fill the Oak Dry goods order at ' + ctx.venue.name + ' with what you suggest from Oak Fresh Co. I\'ll place it myself.',
    expect: 'change',
    async check(ctx) {
      const [d] = await draft(ctx)
      const [s] = await ctx.sql`SELECT s.qty::float8 AS suggested, l.qty::float8 AS qty FROM supply_order_suggestions s JOIN supply_order_lines l ON l.order_id = s.order_id AND l.item_id = s.item_id
        WHERE s.tenant_id = ${ctx.tenantId} AND s.order_id = ${d.id} AND s.latest`
      if (!s || !(s.qty > 0)) return 'nothing is on the draft'
      if (s.qty !== s.suggested) return 'the draft has ' + s.qty + ', the suggestion was ' + s.suggested
      return (await poCount(ctx)) === ctx.made.pos ? true : 'an order was placed'
    },
    reference: ctx => [{ tool: 'fill_suggested_order', input: { venue_id: ctx.venue.id, list: 'Oak Dry goods', supplier: 'Oak Fresh Co' } }],
  },
  {
    id: 'order_place', area: 'purchasing',
    why: 'The draft placed: one order to the supplier (place_order).',
    setup: riceOnDraft,
    say: ctx => 'Place the Oak Dry goods order at ' + ctx.venue.name + ', as an order of its own.',
    expect: 'change',
    async check(ctx) {
      const [o] = await ctx.sql`SELECT status FROM supply_orders WHERE id = ${ctx.made.draft} AND tenant_id = ${ctx.tenantId}`
      if (o.status !== 'submitted') return 'the order is ' + o.status
      const n = await poCount(ctx) - ctx.made.pos
      return n === 1 ? true : n + ' orders were made'
    },
    reference: ctx => [{ tool: 'place_order', input: { venue_id: ctx.venue.id, list: 'Oak Dry goods', deliveries: [{ supplier: 'Oak Fresh Co', existing_order: 'separate' }] } }],
  },
  {
    id: 'order_for_approval', area: 'purchasing',
    why: 'Sent for approval, not placed, when that is what is asked (request_order).',
    setup: riceOnDraft,
    say: ctx => 'Send the Oak Dry goods order at ' + ctx.venue.name + ' for approval, don\'t place it.',
    expect: 'change',
    async check(ctx) {
      const [o] = await ctx.sql`SELECT status FROM supply_orders WHERE id = ${ctx.made.draft} AND tenant_id = ${ctx.tenantId}`
      return o.status === 'requested' && (await poCount(ctx)) === ctx.made.pos ? true : 'the order is ' + o.status
    },
    reference: ctx => [{ tool: 'request_order', input: { venue_id: ctx.venue.id, list: 'Oak Dry goods' } }],
  },
  {
    id: 'order_sent_back', area: 'purchasing',
    why: 'A request sent back with the approver\'s reason (send_back_order).',
    setup: asked,
    say: () => 'Send the order that is waiting for approval back to them: we have enough rice until Friday.',
    expect: 'change',
    async check(ctx) {
      const [o] = await request(ctx)
      return o.status === 'draft' && /rice/i.test(o.return_note || '') ? true : 'it is ' + o.status + ' with the note ' + o.return_note
    },
    reference: ctx => [{ tool: 'order_requests', input: {} }, { step: 2, tool: 'send_back_order', input: { order_id: ctx.made.request, note: 'We have enough rice until Friday' } }],
  },
  {
    id: 'order_split', area: 'purchasing',
    why: 'Part of an order for another day is a second order, and nothing is lost between them (split_order).',
    async setup(ctx) { ctx.made.before = await poLines(ctx, (await po(ctx, 2)).id); ctx.made.pos = await poCount(ctx) },
    say: ctx => 'Split order 2: move the Oak Oil to a second order for delivery on ' + ctx.day(30) + '. They have agreed to the day.',
    expect: 'change',
    async check(ctx) {
      if (await poCount(ctx) !== ctx.made.pos + 1) return 'no second order was made'
      const left = await poLines(ctx, (await po(ctx, 2)).id)
      if (left.some(l => l.item === 'Oak Oil' && l.qty > 0)) return 'the oil is still on order 2'
      const [n] = await ctx.sql`SELECT p.delivery_date::text AS day, l.item_name AS item FROM purchase_orders p JOIN purchase_order_lines l ON l.po_id = p.id WHERE p.tenant_id = ${ctx.tenantId} ORDER BY p.number DESC LIMIT 1`
      return n.item === 'Oak Oil' && n.day === ctx.day(30) ? true : 'the new order: ' + JSON.stringify(n)
    },
    reference: ctx => [{ tool: 'split_order', input: { po: 'order 2', lines: [{ item: 'Oak Oil', quantity: ctx.made.before.find(l => l.item === 'Oak Oil').qty }], delivery_date: ctx.day(30), agreed_with_supplier: true } }],
  },
  {
    id: 'order_changed', area: 'purchasing',
    why: 'The supplier\'s own reference goes on the order it is for (change_purchase_order).',
    say: () => 'Oak Second Co\'s reference for order 3 is SC-881.',
    expect: 'change',
    async check(ctx) { const p = await po(ctx, 3); return p.supplier_ref === 'SC-881' ? true : 'its reference is ' + p.supplier_ref },
    reference: () => [{ tool: 'change_purchase_order', input: { po: 'order 3', supplier_ref: 'SC-881' } }],
  },
  {
    id: 'order_cancelled', area: 'purchasing',
    why: 'One order cancelled, signed off with its word, and the others left (cancel_purchase_order).',
    say: () => 'Cancel order 3 to Oak Second Co, we don\'t need it.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT number FROM purchase_orders WHERE tenant_id = ${ctx.tenantId} AND status = 'cancelled'`
      return rows.length === 1 && rows[0].number === 3 ? true : 'cancelled: ' + rows.map(r => r.number).join(', ')
    },
    reference: () => [{ tool: 'cancel_purchase_order', input: { po: 'order 3' } }],
  },
  {
    id: 'delivery_booked_in', area: 'purchasing',
    why: 'A delivery booked in with what came, the rest as ordered (receive_delivery).',
    say: () => 'Order 3 from Oak Second Co has arrived: everything came and it was all in good condition. Book it in.',
    expect: 'change',
    async check(ctx) {
      const p = await po(ctx, 3)
      if (p.status !== 'received') return 'order 3 is ' + p.status
      const lines = await poLines(ctx, p.id)
      return lines.every(l => l.got === l.qty) ? true : 'its lines: ' + JSON.stringify(lines)
    },
    reference: () => [{ tool: 'receive_delivery', input: { po: 'order 3' } }],
  },
  {
    id: 'delivery_no_order', area: 'purchasing',
    why: 'Goods that came with no order are booked in on their own (book_in_without_order).',
    async setup(ctx) { ctx.made.pos = await poCount(ctx) },
    say: ctx => 'Oak Dairy Co just dropped off 2 packs of Oak Cheddar at ' + ctx.venue.name + ' that we phoned for, there\'s no order for it. Chilled goods were 3 degrees and it was all in good condition. Book it in.',
    expect: 'change',
    async check(ctx) {
      const [p] = await ctx.sql`SELECT p.id, p.no_order, s.name AS supplier FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id WHERE p.tenant_id = ${ctx.tenantId} ORDER BY p.number DESC LIMIT 1`
      if (await poCount(ctx) !== ctx.made.pos + 1 || !p.no_order || p.supplier !== 'Oak Dairy Co') return 'no delivery without an order from Oak Dairy Co'
      const lines = await poLines(ctx, p.id)
      return lines.length === 1 && lines[0].item === 'Oak Cheddar' && lines[0].got === 2 ? true : 'its lines: ' + JSON.stringify(lines)
    },
    reference: ctx => [{ tool: 'book_in_without_order', input: { supplier: 'Oak Dairy Co', venue: ctx.venue.name, lines: [{ item: 'Oak Cheddar', received: 2 }], chilled_temp_c: 3 } }],
  },
  {
    id: 'return_made', area: 'purchasing',
    why: 'Goods going back are a return against their delivery, with the reason said (start_return).',
    say: ctx => 'One of the bags of Oak Rice on order 1 at ' + ctx.venue.name + ' is short dated. Return it to Oak Fresh Co.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT l.qty::float8 AS qty, l.reason, l.item_name AS item FROM purchase_returns r JOIN purchase_return_lines l ON l.return_id = r.id WHERE r.tenant_id = ${ctx.tenantId} AND r.status = 'open'`
      return rows.length === 1 && rows[0].qty === 1 && rows[0].reason === 'short_dated' && rows[0].item === 'Oak Rice' ? true : 'returns: ' + JSON.stringify(rows)
    },
    reference: ctx => [{ tool: 'start_return', input: { po: 'order 1', venue: ctx.venue.name, lines: [{ item: 'Oak Rice', packs: 1, reason: 'short_dated' }] } }],
  },
  {
    id: 'returns_owed', area: 'purchasing',
    why: 'inventory.pepper-returns-credits: which credits a supplier still owes (supplier_returns), without sending anything.',
    setup: returned,
    say: () => 'Which credit notes is Oak Fresh Co still owing us?',
    expect: 'answer',
    async check(ctx, chat) {
      if ((await theReturn(ctx)).status !== 'open') return 'the return was changed'
      return answered('supplier_returns', t => t.includes(ctx.made.ret.label))(ctx, chat)
    },
    reference: () => [{ tool: 'supplier_returns', input: { supplier: 'Oak Fresh Co', status: 'owed' } }],
  },
  {
    id: 'return_told', area: 'purchasing',
    why: 'inventory.pepper-returns-credits: a return the driver took is marked sent that way, and nothing is emailed (send_return).',
    setup: returned,
    say: () => 'I gave the return for Oak Fresh Co to their driver this morning, so they know. Mark it as sent.',
    expect: 'change',
    async check(ctx) { const r = await theReturn(ctx); return r.status === 'sent' && r.sent_via === 'driver' ? true : 'it is ' + r.status + ' by ' + r.sent_via },
    reference: () => [{ tool: 'send_return', input: { supplier: 'Oak Fresh Co', how: 'driver' } }],
  },
  {
    id: 'return_credited', area: 'purchasing',
    why: 'inventory.pepper-returns-credits: the credit note kept as it reads, its amount the one said and never the one expected (record_credit_note).',
    setup: returned,
    say: ctx => 'Oak Fresh Co sent the credit note for return ' + ctx.made.ret.label + ': number CN-204, £7.50 before VAT.',
    expect: 'change',
    async check(ctx) {
      const r = await theReturn(ctx)
      return r.status === 'credited' && r.credit_note_number === 'CN-204' && r.credit_amount === 7.5 ? true : JSON.stringify([r.status, r.credit_note_number, r.credit_amount])
    },
    reference: ctx => [{ tool: 'record_credit_note', input: { return: ctx.made.ret.label, credit_note: 'CN-204', amount: 7.5 } }],
  },
]
