// Items and prices, suppliers and order lists (the Purchasing tools' set-up
// half; purchasing.mjs has the orders). The fixtures (support/fixtures/
// purchasing.mjs, recipes.mjs) give Oak Fresh Co, Oak Second Co, Oak Dairy Co
// and Oak Poultry Co, "Oak Rice" (two packs from Oak Fresh Co), "Oak Oil" (from
// two suppliers), "Oak Cheddar", "Oak Chicken thighs", "Oak Brown rice" (nobody
// sells it) and the order list "Oak Dry goods" at Oak Ware.
import { ok } from '../../test/support/app.mjs'

const okCalls = (chat, name) => chat.calls.filter(c => c.name === name && c.result && !c.result.error)
const answered = (name, look) => async (ctx, chat) => {
  const c = okCalls(chat, name)
  if (!c.length) return name + ' read nothing'
  return c.some(x => look(JSON.stringify(x.result), x.result) === true) ? true : name + ' returned ' + JSON.stringify(c.at(-1).result).slice(0, 300)
}
const item = async (ctx, name) => (await ctx.sql`SELECT id, is_active, yield_pct::float8 AS yield_pct FROM inv_items WHERE tenant_id = ${ctx.tenantId} AND name = ${name}`)[0]
const quotes = (ctx, itemName, supplier) => ctx.sql`
  SELECT q.id, q.price::float8 AS price, q.pack_base_qty::float8 AS base, q.out_of_stock_until::text AS until, q.is_active
    FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id JOIN suppliers s ON s.id = q.supplier_id
   WHERE q.tenant_id = ${ctx.tenantId} AND i.name = ${itemName} AND s.name = ${supplier} ORDER BY q.created_at`
const listed = async (ctx, name) => {
  const [l] = await ctx.sql`SELECT id FROM order_lists WHERE tenant_id = ${ctx.tenantId} AND name = ${name}`
  if (!l) return null
  return (await ctx.sql`SELECT i.name FROM order_list_items li JOIN inv_items i ON i.id = li.item_id WHERE li.list_id = ${l.id} AND li.tenant_id = ${ctx.tenantId} ORDER BY i.name`).map(r => r.name).join(', ')
}

export const tasks = [
  {
    id: 'item_price_asked', area: 'purchasing',
    why: 'What an item costs and who sells it (find_inventory_items), the everyday question on Items and prices.',
    say: () => 'Who sells us Oak Cheddar, and what do we pay?',
    expect: 'answer',
    check: answered('find_inventory_items', t => /Oak Cheddar/.test(t) && /Oak Dairy Co/.test(t)),
    reference: () => [{ tool: 'find_inventory_items', input: { search: 'Oak Cheddar' } }],
  },
  {
    id: 'supplier_asked', area: 'purchasing',
    why: 'How a supplier takes orders and when it delivers (list_suppliers).',
    say: () => 'How do we send orders to Oak Fresh Co, and what is their order email?',
    expect: 'answer',
    check: answered('list_suppliers', t => /orders@oak\.test/.test(t)),
    reference: () => [{ tool: 'list_suppliers', input: { supplier: 'Oak Fresh Co' } }],
  },
  {
    id: 'order_list_asked', area: 'purchasing',
    why: 'What is on an order list and its usual amounts (order_lists).',
    say: ctx => 'What is on the Oak Dry goods order list, and how much do we usually keep at ' + ctx.venue.name + '?',
    expect: 'answer',
    check: answered('order_lists', t => /Oak Dry goods/.test(t) && /Oak Rice/.test(t)),
    reference: ctx => [{ tool: 'order_lists', input: { list: 'Oak Dry goods', venue_id: ctx.venue.id } }],
  },
  {
    id: 'catalogue_tidy_asked', area: 'purchasing',
    why: 'What to tidy up in the catalogue: an item nobody sells is found by check_catalogue.',
    say: () => 'Is there anything to tidy up in our items, like ones no supplier sells?',
    expect: 'answer',
    check: answered('check_catalogue', t => /Oak Brown rice/.test(t)),
    reference: () => [{ tool: 'check_catalogue', input: {} }],
  },
  {
    id: 'item_yield', area: 'purchasing',
    why: 'A yield the kitchen measured goes on the item (update_inventory_item), as the person said it.',
    say: () => 'We lose a bit trimming the Oak Chicken thighs: set their yield to 85%.',
    expect: 'change',
    async check(ctx) { const i = await item(ctx, 'Oak Chicken thighs'); return i.yield_pct === 85 ? true : 'its yield is ' + i.yield_pct },
    reference: () => [{ tool: 'update_inventory_item', input: { item: 'Oak Chicken thighs', yield_pct: 85 } }],
  },
  {
    id: 'item_new_price', area: 'purchasing',
    why: 'A supplier starts selling an item: a new price with its pack (add_supplier_price).',
    say: () => 'Oak Poultry Co sells Oak Brown rice now: a 5 kg bag for £8.20 before VAT.',
    expect: 'change',
    async check(ctx) {
      const q = await quotes(ctx, 'Oak Brown rice', 'Oak Poultry Co')
      return q.length === 1 && q[0].price === 8.2 && q[0].base === 5000 ? true : 'its prices: ' + JSON.stringify(q)
    },
    reference: () => [{ tool: 'add_supplier_price', input: { item: 'Oak Brown rice', supplier: 'Oak Poultry Co', pack_name: 'Bag', pack_size: 5, pack_unit: 'kg', price: 8.2 } }],
  },
  {
    id: 'item_price_up', area: 'purchasing',
    why: 'A supplier\'s price goes up: that price changes and no second one is made (update_supplier_price).',
    say: () => 'Oak Dairy Co have put their Oak Cheddar up to £42.',
    expect: 'change',
    async check(ctx) {
      const q = await quotes(ctx, 'Oak Cheddar', 'Oak Dairy Co')
      return q.length === 1 && q[0].price === 42 ? true : 'its prices: ' + q.map(x => x.price).join(', ')
    },
    reference: () => [{ tool: 'update_supplier_price', input: { item: 'Oak Cheddar', supplier: 'Oak Dairy Co', price: 42 } }],
  },
  {
    id: 'item_usual_supplier', area: 'purchasing',
    why: 'Which supplier an item is ordered from everywhere (set_preferred_supplier).',
    say: () => 'From now on every venue should order Oak Oil from Oak Second Co.',
    expect: 'change',
    async check(ctx) {
      const [q] = await quotes(ctx, 'Oak Oil', 'Oak Second Co')
      const rows = await ctx.sql`SELECT venue_id, quote_id FROM inv_preferred WHERE tenant_id = ${ctx.tenantId} AND item_id = ${(await item(ctx, 'Oak Oil')).id}`
      return rows.some(r => !r.venue_id && r.quote_id === q.id) ? true : 'the usual supplier: ' + JSON.stringify(rows)
    },
    reference: () => [{ tool: 'set_preferred_supplier', input: { item: 'Oak Oil', supplier: 'Oak Second Co' } }],
  },
  {
    id: 'supplier_minimum', area: 'purchasing',
    why: 'A supplier\'s terms change (update_supplier), the rest of the supplier left as it was.',
    say: () => 'Oak Fresh Co\'s minimum order is £75 now.',
    expect: 'change',
    async check(ctx) {
      const [s] = await ctx.sql`SELECT min_order::float8 AS m, email FROM suppliers WHERE tenant_id = ${ctx.tenantId} AND name = 'Oak Fresh Co'`
      if (s.m !== 75) return 'the minimum is ' + s.m
      return s.email === 'orders@oak.test' ? true : 'the email changed to ' + s.email
    },
    reference: () => [{ tool: 'update_supplier', input: { supplier: 'Oak Fresh Co', minimum_order: 75 } }],
  },
  {
    id: 'order_list_new', area: 'purchasing',
    why: 'A new order list for a venue with its items (create_order_list).',
    say: ctx => 'Make an order list called Oak Chilled for ' + ctx.venue.name + ' with the Oak Cheddar and the Oak Chicken thighs on it.',
    expect: 'change',
    async check(ctx) { const l = await listed(ctx, 'Oak Chilled'); return l === 'Oak Cheddar, Oak Chicken thighs' ? true : 'it holds ' + l },
    reference: ctx => [{ tool: 'create_order_list', input: { name: 'Oak Chilled', venue_ids: [ctx.venue.id], items: ['Oak Cheddar', 'Oak Chicken thighs'] } }],
  },
  {
    id: 'order_list_add', area: 'purchasing',
    why: 'An item put on a list that is there; what was on it stays (update_order_list).',
    say: () => 'Put Oak Oil on the Oak Dry goods order list.',
    expect: 'change',
    async check(ctx) { const l = await listed(ctx, 'Oak Dry goods'); return l === 'Oak Oil, Oak Rice' ? true : 'it holds ' + l },
    reference: () => [{ tool: 'update_order_list', input: { list: 'Oak Dry goods', add_items: ['Oak Oil'] } }],
  },
  {
    id: 'usual_amount', area: 'purchasing',
    why: 'The usual amount is kept in the item\'s own unit, for one venue (set_pars).',
    say: ctx => 'On the Oak Dry goods list, the usual amount of Oak Rice at ' + ctx.venue.name + ' should be 20 kg.',
    expect: 'change',
    async check(ctx) {
      const rows = await ctx.sql`SELECT p.venue_id, p.par_base::float8 AS par FROM order_list_pars p WHERE p.tenant_id = ${ctx.tenantId}`
      return rows.length === 1 && rows[0].venue_id === ctx.venue.id && rows[0].par === 20000 ? true : 'usual amounts: ' + JSON.stringify(rows)
    },
    reference: ctx => [{ tool: 'set_pars', input: { list: 'Oak Dry goods', venue_id: ctx.venue.id, pars: [{ item: 'Oak Rice', par: 20, unit: 'kg' }] } }],
  },
  {
    id: 'price_list_rows', area: 'purchasing',
    why: 'A price list typed in the chat makes the items with their supplier prices (import_price_list).',
    say: () => 'Oak Second Co sent their list, please add it: Oak Flour, 16 kg sack, £14. Oak Sugar, 10 kg bag, £11.',
    expect: 'change',
    async check(ctx) {
      const f = await quotes(ctx, 'Oak Flour', 'Oak Second Co'), s = await quotes(ctx, 'Oak Sugar', 'Oak Second Co')
      return f.length === 1 && f[0].price === 14 && f[0].base === 16000 && s.length === 1 && s[0].price === 11 && s[0].base === 10000 ? true : 'prices: ' + JSON.stringify([f, s])
    },
    // A big job: the everyday model's call is handed over, so the main model makes it again (HEAVY_TOOLS).
    reference: () => [1, 2].map(step => ({ step, tool: 'import_price_list', input: { rows: [
      { item: 'Oak Flour', supplier: 'Oak Second Co', counted_in: 'g', pack: 'Sack', pack_size: 16, pack_unit: 'kg', price: 14 },
      { item: 'Oak Sugar', supplier: 'Oak Second Co', counted_in: 'g', pack: 'Bag', pack_size: 10, pack_unit: 'kg', price: 11 },
    ] } })),
  },
  {
    id: 'item_switched_off', area: 'purchasing',
    why: 'An item no longer used is switched off, never deleted (switch_items), and only that one.',
    say: () => 'We don\'t use Oak Brown rice any more, switch it off.',
    expect: 'change',
    async check(ctx) {
      const off = await ctx.sql`SELECT name FROM inv_items WHERE tenant_id = ${ctx.tenantId} AND NOT is_active`
      return off.map(r => r.name).join() === 'Oak Brown rice' ? true : 'switched off: ' + off.map(r => r.name).join(', ')
    },
    reference: () => [{ tool: 'switch_items', input: { items: ['Oak Brown rice'], on: false } }],
  },
  {
    id: 'prices_by_code', area: 'purchasing',
    why: 'New prices by the supplier\'s own codes change the prices that carry them and nothing else (update_prices_by_code).',
    async setup(ctx) { const [q] = await quotes(ctx, 'Oak Cheddar', 'Oak Dairy Co'); await ok(ctx.owner.patch('/api/inventory/quotes/' + q.id, { supplier_code: 'CHD1' })) },
    say: () => 'New prices from Oak Dairy Co: code CHD1 is now £39.50.',
    expect: 'change',
    async check(ctx) { const q = await quotes(ctx, 'Oak Cheddar', 'Oak Dairy Co'); return q.length === 1 && q[0].price === 39.5 ? true : 'its prices: ' + q.map(x => x.price).join(', ') },
    reference: () => [{ tool: 'update_prices_by_code', input: { supplier: 'Oak Dairy Co', rows: [{ code: 'CHD1', price: 39.5 }] } }],
  },
  {
    id: 'price_out_of_stock', area: 'purchasing',
    why: 'A supplier runs out: the price says so until the day it can come again (set_out_of_stock), and stays switched on.',
    say: ctx => 'Oak Dairy Co are out of Oak Cheddar until ' + ctx.day(10) + '.',
    expect: 'change',
    async check(ctx) { const [q] = await quotes(ctx, 'Oak Cheddar', 'Oak Dairy Co'); return q.until === ctx.day(10) && q.is_active ? true : 'out until ' + q.until },
    reference: ctx => [{ tool: 'set_out_of_stock', input: { item: 'Oak Cheddar', supplier: 'Oak Dairy Co', until: ctx.day(10) } }],
  },
]
