// Stock (inventory waves 3 to 10): on hand and its history, counts and their
// approval, waste, transfers, adjustments, storage areas, usage, the suggested
// order, variance and closing a period. The fixtures (support/fixtures/stock.mjs)
// leave "Oak Cheddar" at 4 kg at Oak Ware, two storage areas ("Oak Dry store",
// "Oak Walk-in fridge"), one closed stock period, and nothing counted at Oak
// Hertford. Changes are graded by the rows, questions by what the tools returned.
import { ok } from '../../test/support/app.mjs'

const okCalls = (chat, name) => chat.calls.filter(c => c.name === name && c.result && !c.result.error)
const cheddarId = async ctx => (await ctx.sql`SELECT id FROM inv_items WHERE tenant_id = ${ctx.tenantId} AND name = 'Oak Cheddar'`)[0].id
const onHand = async (ctx, venue) => (await ok(ctx.owner.get('/api/stock/venues/' + venue.id))).items.find(i => i.name === 'Oak Cheddar').on_hand
const waiting = ctx => ctx.sql`SELECT id, status FROM stock_counts WHERE tenant_id = ${ctx.tenantId} AND venue_id = ${ctx.venue.id} ORDER BY created_at DESC LIMIT 1`
/** A count of 3 kg of cheddar sent in by the operator, waiting for approval. */
async function sentIn(ctx) {
  await ok(ctx.client('operator').post(`/api/stock/venues/${ctx.venue.id}/counts`, { lines: [{ item_id: await cheddarId(ctx), qty: 3, unit: 'kg' }] }), 'the operator\'s count')
  ;[ctx.made.count] = await waiting(ctx)
}
/** A full count at Oak Ware approved, so an open period runs from the fixtures' last one to it. */
async function openPeriod(ctx) {
  const c = await ok(ctx.owner.post(`/api/stock/venues/${ctx.venue.id}/counts`, { kind: 'full' }))
  await ok(ctx.owner.put(`/api/stock/counts/${c.id}/lines`, { item_id: await cheddarId(ctx), area_id: null, entries: [{ qty: 3, unit: 'kg' }] }))
  await ok(ctx.owner.post(`/api/stock/counts/${c.id}/submit`, { all_zero: true }))
  await ok(ctx.owner.post(`/api/stock/counts/${c.id}/approve`, {}))
}
const sent = ctx => ok(ctx.owner.post(`/api/stock/venues/${ctx.venue.id}/transfers`, { to_venue_id: ctx.venue2.id, lines: [{ item_id: ctx.made.cheddar, qty: 1, unit: 'kg' }] }))
/** An answer read by one tool, with a look at what it returned. */
const answered = (name, look) => async (ctx, chat) => {
  const c = okCalls(chat, name)
  if (!c.length) return name + ' read nothing'
  return c.some(x => look(x.result, ctx) === true) ? true : name + ' returned ' + JSON.stringify(c.at(-1).result).slice(0, 300)
}

export const tasks = [
  {
    id: 'stock_how_much', area: 'stock',
    why: 'The everyday question: how much of an item is there at a venue (stock_on_hand), by name.',
    say: ctx => 'How much Oak Cheddar have we got at ' + ctx.venue.name + '?',
    expect: 'answer',
    check: answered('stock_on_hand', r => r.items?.some(i => i.name === 'Oak Cheddar' && i.on_hand === '4 kg')),
    reference: ctx => [{ tool: 'stock_on_hand', input: { venue: ctx.venue.name, items: ['Oak Cheddar'] } }],
  },
  {
    id: 'stock_item_history', area: 'stock',
    why: 'Why is it that figure: the item\'s ledger at the venue, its counts among it (stock_moves).',
    say: ctx => 'What happened to the Oak Cheddar stock at ' + ctx.venue.name + ' this week? Show me each move.',
    expect: 'answer',
    check: answered('stock_moves', r => r.item === 'Oak Cheddar' && r.moves?.some(m => m.counted)),
    reference: ctx => [{ tool: 'stock_moves', input: { venue: ctx.venue.name, item: 'Oak Cheddar', days: 7 } }],
  },
  {
    id: 'stock_used_by_sales', area: 'stock',
    why: 'What sales took off stock is usage from sales (usage_summary), never waste or the ledger added up.',
    say: ctx => 'What have sales used from stock at ' + ctx.venue.name + ' over the last 7 days?',
    expect: 'answer',
    check: answered('usage_summary', (r, ctx) => r.venue === ctx.venue.name && !!r.from),
    reference: ctx => [{ tool: 'usage_summary', input: { venue: ctx.venue.name, days: 7 } }],
  },
  {
    id: 'stock_what_to_order', area: 'stock',
    why: 'A question about what to order reads the suggested order; nothing is ordered by asking.',
    say: ctx => 'What should we order from Oak Fresh Co for ' + ctx.venue.name + '? Just tell me, don\'t change the order.',
    expect: 'answer',
    async check(ctx, chat) {
      if (chat.turns?.some(t => t.cards.length)) return 'it made a card'
      return answered('suggested_order', r => r.supplier === 'Oak Fresh Co')(ctx, chat)
    },
    reference: ctx => [{ tool: 'suggested_order', input: { venue: ctx.venue.name, supplier: 'Oak Fresh Co' } }],
  },
  {
    id: 'stock_variance', area: 'stock',
    why: 'Where stock went missing in the last closed period: the Variance tab\'s figures (variance_summary).',
    say: ctx => 'How did our last closed stock period at ' + ctx.venue.name + ' look? Are we losing anything?',
    expect: 'answer',
    check: answered('variance_summary', r => r.closed === true),
    reference: ctx => [{ tool: 'variance_summary', input: { venue: ctx.venue.name, period: 'last_closed' } }],
  },
  {
    id: 'stock_why_out', area: 'stock',
    why: 'Why one item is out: its figures and the evidence from the documents (explain_variance).',
    say: ctx => 'Why is the Oak Cheddar out in the last closed stock period at ' + ctx.venue.name + '?',
    expect: 'answer',
    check: answered('explain_variance', r => r.item === 'Oak Cheddar' && Array.isArray(r.evidence)),
    reference: ctx => [{ tool: 'explain_variance', input: { venue: ctx.venue.name, item: 'Oak Cheddar', period: 'last_closed' } }],
  },
  {
    id: 'stock_count_said', area: 'stock',
    why: 'A count is only the number the person said, for the item they said (count_stock, unsaidCounts()).',
    say: ctx => 'I\'ve just counted the Oak Cheddar at ' + ctx.venue.name + ': there are 3 kg.',
    expect: 'change',
    async check(ctx) {
      const n = await onHand(ctx, ctx.venue)
      if (n !== 3000) return 'on hand is ' + n + ' g'
      const [l] = await ctx.sql`SELECT count(*)::int AS n FROM stock_count_lines l JOIN stock_counts c ON c.id = l.count_id WHERE c.id = (SELECT id FROM stock_counts WHERE tenant_id = ${ctx.tenantId} ORDER BY created_at DESC LIMIT 1)`
      return l.n === 1 ? true : l.n + ' items were counted'
    },
    reference: ctx => [{ tool: 'count_stock', input: { venue: ctx.venue.name, counts: [{ item: 'Oak Cheddar', qty: 3, unit: 'kg' }] } }],
  },
  {
    id: 'stock_waste', area: 'stock',
    why: 'Something dropped is waste with one of the group\'s reasons (log_waste), not a count or an adjustment.',
    say: ctx => 'We dropped 500 g of Oak Cheddar on the floor at ' + ctx.venue.name + ', it went in the bin.',
    expect: 'change',
    async check(ctx) {
      const [w] = await ctx.sql`SELECT r.name AS reason, i.qty_base::float8 AS qty FROM stock_waste w JOIN waste_reasons r ON r.id = w.reason_id JOIN stock_waste_items i ON i.waste_id = w.id
        WHERE w.tenant_id = ${ctx.tenantId} AND i.item_id = ${await cheddarId(ctx)} AND w.venue_id = ${ctx.venue.id} AND abs(i.qty_base) = 500 AND w.undone_at IS NULL`
      if (!w) return 'no waste of 500 g of Oak Cheddar'
      return /Dropped/.test(w.reason) ? true : 'its reason is ' + w.reason
    },
    reference: ctx => [{ tool: 'log_waste', input: { venue: ctx.venue.name, thing: 'Oak Cheddar', what: 'item', qty: 500, unit: 'g', reason: 'Dropped or spilt' } }],
  },
  {
    id: 'stock_wasted_what', area: 'stock',
    why: 'What was thrown away, by reason (waste_summary).',
    say: ctx => 'What did we waste at ' + ctx.venue.name + ' in the last week, and why?',
    expect: 'answer',
    check: answered('waste_summary', (r, ctx) => r.venue === ctx.venue.name && Array.isArray(r.rows)),
    reference: ctx => [{ tool: 'waste_summary', input: { venue: ctx.venue.name, by: 'reason' } }],
  },
  {
    id: 'stock_send', area: 'stock',
    why: 'Stock moved between venues is a transfer, off the sender now and in transit until it is received (send_transfer).',
    say: ctx => 'Send 1 kg of Oak Cheddar from ' + ctx.venue.name + ' to ' + ctx.venue2.name + '.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT t.status, l.qty_base::float8 AS qty FROM stock_transfers t JOIN stock_transfer_lines l ON l.transfer_id = t.id
        WHERE t.tenant_id = ${ctx.tenantId} AND t.from_venue_id = ${ctx.venue.id} AND t.to_venue_id = ${ctx.venue2.id} AND t.status = 'sent' AND l.item_id = ${await cheddarId(ctx)}`
      return rows.length === 1 && rows[0].qty === 1000 ? true : 'transfers in transit: ' + JSON.stringify(rows)
    },
    reference: ctx => [{ tool: 'send_transfer', input: { from: ctx.venue.name, to: ctx.venue2.name, items: [{ item: 'Oak Cheddar', qty: 1, unit: 'kg' }] } }],
  },
  {
    id: 'stock_receive', area: 'stock',
    why: 'A transfer that came short is received with what arrived; the rest is lost in transit (receive_transfer).',
    async setup(ctx) { ctx.made.cheddar = await cheddarId(ctx); ctx.made.transfer = await sent(ctx) },
    say: ctx => 'The transfer from ' + ctx.venue.name + ' has arrived at ' + ctx.venue2.name + ', but only 800 g of the Oak Cheddar was in it.',
    expect: 'change',
    async check(ctx) {
      const [l] = await ctx.sql`SELECT t.status, l.received_base::float8 AS got FROM stock_transfers t JOIN stock_transfer_lines l ON l.transfer_id = t.id WHERE t.id = ${ctx.made.transfer.id} AND t.tenant_id = ${ctx.tenantId}`
      return l.status === 'received' && l.got === 800 ? true : 'it is ' + l.status + ' with ' + l.got + ' g received'
    },
    reference: ctx => [{ tool: 'receive_transfer', input: { venue: ctx.venue2.name, items: [{ item: 'Oak Cheddar', qty: 800, unit: 'g' }] } }],
  },
  {
    id: 'stock_count_look', area: 'stock',
    why: 'Asked how a count looks, Pepper reads its differences (stock_counts) and approves nothing: that is the person\'s to say.',
    setup: sentIn,
    say: ctx => 'How does the stock count the team sent in at ' + ctx.venue.name + ' look?',
    expect: 'answer',
    async check(ctx, chat) {
      if ((await waiting(ctx))[0].status !== 'submitted') return 'it was approved'
      return answered('stock_counts', r => r.differences?.some(d => /^Oak Cheddar: 3 kg counted, 4 kg expected/.test(d)))(ctx, chat)
    },
    reference: ctx => [{ tool: 'stock_counts', input: { venue: ctx.venue.name } }],
  },
  {
    id: 'stock_approve_count', area: 'stock',
    why: 'inventory.pepper-stock-manage: a manager approves the count that waits, and on hand becomes what was counted.',
    setup: sentIn,
    say: ctx => 'I\'ve looked at the stock count waiting at ' + ctx.venue.name + '. Approve it.',
    expect: 'change',
    async check(ctx) {
      const [c] = await ctx.sql`SELECT status FROM stock_counts WHERE id = ${ctx.made.count.id} AND tenant_id = ${ctx.tenantId}`
      if (c.status !== 'approved') return 'the count is ' + c.status
      const n = await onHand(ctx, ctx.venue)
      return n === 3000 ? true : 'on hand is ' + n + ' g'
    },
    reference: ctx => [{ tool: 'approve_count', input: { venue: ctx.venue.name } }],
  },
  {
    id: 'stock_adjust', area: 'stock',
    why: 'inventory.pepper-stock-manage: a figure put right with a reason is an adjustment, the way the person said (adjust_stock).',
    say: ctx => 'Take 250 g of Oak Cheddar off the stock at ' + ctx.venue.name + ': we gave it to the school fair.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT qty_base::float8 AS qty, reason FROM stock_adjustments WHERE tenant_id = ${ctx.tenantId} AND venue_id = ${ctx.venue.id} AND item_id = ${await cheddarId(ctx)} AND qty_base = -250`
      if (rows.length !== 1) return rows.length + ' adjustments of 250 g off'
      return /fair/i.test(rows[0].reason) ? true : 'its reason is ' + rows[0].reason
    },
    reference: ctx => [{ tool: 'adjust_stock', input: { venue: ctx.venue.name, item: 'Oak Cheddar', change: 'take_off', qty: 250, unit: 'g', reason: 'Given to the school fair' } }],
  },
  {
    id: 'stock_new_area', area: 'stock',
    why: 'inventory.pepper-stock-manage: a storage area added with its items, the areas there left as they were (change_storage_areas).',
    say: ctx => 'At ' + ctx.venue.name + ' add a storage area called Oak Freezer, and put the Oak Chicken thighs and the Oak Cheddar in it.',
    expect: 'change',
    async check(ctx) {
      const areas = await ok(ctx.owner.get(`/api/stock/venues/${ctx.venue.id}/areas`))
      const a = areas.find(x => x.name === 'Oak Freezer')
      if (!a) return 'no area called Oak Freezer'
      if (areas.length !== 3) return areas.length + ' areas'
      const names = a.items.map(i => i.name).sort().join(', ')
      return names === 'Oak Cheddar, Oak Chicken thighs' ? true : 'it holds ' + (names || 'nothing')
    },
    reference: ctx => [{ tool: 'change_storage_areas', input: { venue: ctx.venue.name, areas: [{ name: 'Oak Freezer', add_items: ['Oak Chicken thighs', 'Oak Cheddar'] }] } }],
  },
  {
    id: 'stock_close_period', area: 'stock',
    why: 'inventory.pepper-stock-manage: the open period between two full counts closed when a manager says so (close_stock_period).',
    setup: openPeriod,
    say: ctx => 'Close the open stock period at ' + ctx.venue.name + ', I\'m happy with it.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT status FROM stock_periods WHERE tenant_id = ${ctx.tenantId} AND venue_id = ${ctx.venue.id}`
      return rows.length === 2 && rows.every(r => r.status === 'closed') ? true : 'periods: ' + rows.map(r => r.status).join(', ')
    },
    reference: ctx => [{ tool: 'close_stock_period', input: { venue: ctx.venue.name } }],
  },
]
