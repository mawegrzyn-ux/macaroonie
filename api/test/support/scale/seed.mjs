// A big group for timing the stock and costing pages (inventory.speed-at-scale,
// 26 Dec 2026): 30 venues, 1,500 items, 800 recipes on 4 menus, and two years of
// usage days, deliveries, counts, waste, transfers and returns, always the same for
// the same day. Written by SQL straight into the tables (through the API it would
// take a day), with the awkward cases in it: deliveries with an invoice price or no
// price, transfers part received and cancelled, returns credited, refused and
// waiting, days split by a count, late sales, merged items, a price per venue.
//
//   eval "$(scripts/test-env.sh scale | grep '^export ')" && cd api &&
//     node --import ./test/support/register.mjs test/support/scale/seed.mjs
//
// It empties the database it is given (resetAndSeed(): only one made for tests), and
// takes some minutes and about 5 GB. SCALE=0.2 makes a group a fifth as long in time.
// Then time.mjs beside this file times the pages and jobs on it.
import { as, ok, sql, closeApp } from '../app.mjs'
import { resetAndSeed, A } from '../seed.mjs'

const SCALE = Number(process.env.SCALE || 1)
const DAYS = Math.round(730 * SCALE)
const N = { venues: 30, items: 1500, recipes: 800, dishes: 640, suppliers: 12, used: 350, sold: 60 }
const t0 = Date.now()
const say = what => console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(5) + ' s  ' + what)

const { a: T } = await resetAndSeed()
const owner = as(A.owner, T)
// A number from 0 to 1 from words: the same every time, whatever order rows are made in.
const R = key => `((hashtext(${key}) & 2147483647) / 2147483648.0)`
const run = async (what, q) => { const r = await sql.unsafe(q); say(what + ' (' + (r.count ?? 0) + ')') }

await sql.begin(async tx => {
  const q = async (what, text) => { const r = await tx.unsafe(text); say(what + ' (' + (r.count ?? 0) + ')') }
  await tx.unsafe(`SELECT set_config('app.bypass_rls', 'on', true)`)
  await q('venues', `INSERT INTO venues (tenant_id, name, slug, timezone) SELECT '${T}', 'Venue ' || lpad(n::text, 2, '0'), 'scale-' || n, 'Europe/London' FROM generate_series(1, ${N.venues}) n`)
  await tx.unsafe(`CREATE TEMP TABLE v ON COMMIT PRESERVE ROWS AS SELECT id, row_number() OVER (ORDER BY name)::int AS n FROM venues WHERE tenant_id = '${T}'`)
  await q('categories', `INSERT INTO inv_categories (tenant_id, name, sort_order) SELECT '${T}', 'Category ' || n, n FROM generate_series(1, 12) n`)
  await q('items', `
    INSERT INTO inv_items (tenant_id, name, category_id, base_unit, storage, code)
    SELECT '${T}', 'Item ' || lpad(n::text, 4, '0'), (SELECT id FROM inv_categories WHERE tenant_id = '${T}' AND name = 'Category ' || (n % 12 + 1)),
           CASE WHEN n % 9 = 0 THEN 'each' WHEN n % 5 = 0 THEN 'ml' ELSE 'g' END, CASE n % 3 WHEN 0 THEN 'chilled' WHEN 1 THEN 'ambient' ELSE 'frozen' END, 'I' || n
      FROM generate_series(1, ${N.items}) n`)
  await tx.unsafe(`CREATE TEMP TABLE i AS SELECT id, base_unit, row_number() OVER (ORDER BY name)::int AS n FROM inv_items WHERE tenant_id = '${T}'; CREATE UNIQUE INDEX ON i (n); CREATE UNIQUE INDEX ON i (id)`)
  await q('suppliers', `INSERT INTO suppliers (tenant_id, name, delivery_days) SELECT '${T}', 'Supplier ' || lpad(n::text, 2, '0'), '{1,3,5}' FROM generate_series(1, ${N.suppliers}) n`)
  await tx.unsafe(`CREATE TEMP TABLE s AS SELECT id, name, row_number() OVER (ORDER BY name)::int AS n FROM suppliers WHERE tenant_id = '${T}'`)
  // Two suppliers for each item; packs of 5 kg or l, or 24.
  await q('prices', `
    INSERT INTO inv_quotes (tenant_id, item_id, supplier_id, supplier_code, pack_name, pack_count, pack_qty, pack_unit, pack_base_qty, price, vat_rate, created_at)
    SELECT '${T}', i.id, s.id, 'S' || s.n || '-' || i.n, 'Case', 1, CASE i.base_unit WHEN 'each' THEN 24 ELSE 5 END, CASE i.base_unit WHEN 'each' THEN 'each' WHEN 'ml' THEN 'l' ELSE 'kg' END,
           CASE i.base_unit WHEN 'each' THEN 24 ELSE 5000 END, round((5 + 40 * ${R(`'p' || i.n || '|' || k`)})::numeric, 2), CASE WHEN i.n % 4 = 0 THEN 20 ELSE 0 END, now() - interval '${DAYS} days'
      FROM i CROSS JOIN generate_series(0, 1) k JOIN s ON s.n = (i.n + k * 5) % ${N.suppliers} + 1`)
  await tx.unsafe(`CREATE TEMP TABLE q AS SELECT DISTINCT ON (item_id) id, item_id, supplier_id, supplier_code, pack_base_qty, price FROM inv_quotes WHERE tenant_id = '${T}' ORDER BY item_id, supplier_code; CREATE UNIQUE INDEX ON q (item_id)`)
  await q('price history', `INSERT INTO inv_price_history (tenant_id, quote_id, price, pack_base_qty, changed_at, source) SELECT '${T}', id, price, pack_base_qty, created_at, 'manual' FROM inv_quotes WHERE tenant_id = '${T}'`)
  await q('venue prices', `INSERT INTO inv_quote_venue_prices (tenant_id, quote_id, venue_id, price) SELECT '${T}', q.id, v.id, round(q.price * 1.05, 2) FROM q JOIN i ON i.id = q.item_id CROSS JOIN v WHERE i.n % 10 = 0 AND v.n % 6 = 0`)

  // Recipes: every fifth a prep recipe (each in up to four others), 9 lines each over the first 700 items.
  await q('recipes', `
    INSERT INTO recipes (tenant_id, name, kind, yield_qty, yield_unit, portions, status)
    SELECT '${T}', CASE WHEN n % 5 = 0 THEN 'Prep ' ELSE 'Dish ' END || lpad(n::text, 4, '0'), CASE WHEN n % 5 = 0 THEN 'prep' ELSE 'dish' END,
           CASE WHEN n % 5 = 0 THEN 5000 END, CASE WHEN n % 5 = 0 THEN 'g' END, CASE WHEN n % 5 = 0 THEN NULL ELSE 4 END, 'live'
      FROM generate_series(1, ${N.recipes}) n`)
  await tx.unsafe(`CREATE TEMP TABLE r AS SELECT id, kind, right(name, 4)::int AS n FROM recipes WHERE tenant_id = '${T}'`)
  await q('recipe lines', `
    INSERT INTO recipe_lines (tenant_id, recipe_id, sort_order, item_id, qty, unit)
    SELECT '${T}', r.id, k, i.id, CASE i.base_unit WHEN 'each' THEN 2 ELSE 50 + (r.n * k) % 400 END, i.base_unit
      FROM r CROSS JOIN generate_series(1, 9) k JOIN i ON i.n = (r.n * 7 + k * 61) % 700 + 1`)
  await q('prep in dishes', `
    INSERT INTO recipe_lines (tenant_id, recipe_id, sort_order, sub_recipe_id, qty, unit)
    SELECT '${T}', r.id, 20, p.id, 120, 'g' FROM r JOIN r p ON p.kind = 'prep' AND p.n = ((r.n * 3) % ${N.recipes / 5} + 1) * 5 WHERE r.kind = 'dish'`)

  // Menus: 160 dishes each in 10 sections, every one linked to its recipe.
  await q('menus', `INSERT INTO menus (tenant_id, name, slug, is_published, sort_order) SELECT '${T}', 'Menu ' || n, 'scale-menu-' || n, true, n FROM generate_series(1, 4) n`)
  await q('sections', `INSERT INTO menu_sections (tenant_id, menu_id, title, sort_order) SELECT '${T}', m.id, 'Section ' || n, n FROM menus m CROSS JOIN generate_series(1, 10) n WHERE m.tenant_id = '${T}'`)
  await tx.unsafe(`CREATE TEMP TABLE sec AS SELECT x.id, x.menu_id, x.title, m.name AS menu, row_number() OVER (ORDER BY m.sort_order, x.sort_order)::int AS n FROM menu_sections x JOIN menus m ON m.id = x.menu_id WHERE x.tenant_id = '${T}'`)
  await tx.unsafe(`CREATE TEMP TABLE d AS SELECT gen_random_uuid() AS id, r.id AS recipe_id, r.n AS rn, row_number() OVER (ORDER BY r.n)::int AS n FROM r WHERE r.kind = 'dish'`)
  await q('dishes', `INSERT INTO menu_items (id, tenant_id, section_id, name, price_pence, sort_order) SELECT d.id, '${T}', sec.id, 'Plate ' || lpad(d.n::text, 4, '0'), 700 + (d.n * 37) % 1500, d.n FROM d JOIN sec ON sec.n = (d.n - 1) % 40 + 1`)
  await q('links', `INSERT INTO recipe_links (tenant_id, dish_id, recipe_id) SELECT '${T}', d.id, d.recipe_id FROM d`)

  // Deliveries: five suppliers a week at each venue, thirty lines each.
  await tx.unsafe(`
    CREATE TEMP TABLE po AS
    SELECT gen_random_uuid() AS id, row_number() OVER (ORDER BY w, v.n, k)::int AS number, v.id AS venue_id, v.n AS vn, s.id AS supplier_id, s.n AS sn, w, k AS nth,
           date_trunc('day', now()) - make_interval(days => w * 7 + k) + interval '9 hours' + make_interval(mins => v.n) AS at
      FROM v CROSS JOIN generate_series(0, ${Math.floor(DAYS / 7) - 1}) w CROSS JOIN generate_series(1, 5) k JOIN s ON s.n = (w + k * 2 + v.n) % ${N.suppliers} + 1`)
  await q('deliveries', `INSERT INTO purchase_orders (id, tenant_id, number, venue_id, supplier_id, status, delivery_date, created_at, sent_at, received_at, received_by) SELECT id, '${T}', number, venue_id, supplier_id, 'received', at::date, at - interval '2 days', at - interval '1 day', at, 'scale' FROM po`)
  await q('delivery lines', `
    INSERT INTO purchase_order_lines (tenant_id, po_id, item_id, quote_id, item_name, base_unit, pack_label, pack_base_qty, price, vat_rate, qty, received_qty, receive_status, invoice_price, price_missing, sort_order)
    SELECT '${T}', po.id, i.id, q.id, 'Item ' || i.n, i.base_unit, 'Case', q.pack_base_qty, round((q.price * (0.9 + 0.2 * ${R(`'l' || po.number || '|' || k`)}))::numeric, 2), 0, c.packs, c.packs, 'ok',
           CASE WHEN (po.number + k) % 11 = 0 THEN round((q.price * 1.07)::numeric, 2) END, (po.number + k) % 97 = 0, k
      FROM po CROSS JOIN generate_series(0, 29) k JOIN i ON i.n = (po.sn * 53 + po.w * 17 + k * 23) % 700 + 1 JOIN q ON q.item_id = i.id
      CROSS JOIN LATERAL (SELECT 1 + floor(6 * ${R(`'c' || po.number || '|' || k`)})::int AS packs) c`)

  // A full count on every fourth Sunday night of the first 600 items, a key count of 25 on the others; one part way through a Monday's trade now and then.
  await tx.unsafe(`
    CREATE TEMP TABLE c AS
    SELECT gen_random_uuid() AS id, v.id AS venue_id, v.n AS vn, w, w % 4 = 0 AS is_full, (date_trunc('day', now()) - make_interval(days => w * 7 + 2))::date AS day,
           date_trunc('day', now()) - make_interval(days => w * 7 + 2) + CASE WHEN (w + v.n) % 9 = 0 THEN interval '15 hours' ELSE interval '23 hours 30 minutes' END AS at
      FROM v CROSS JOIN generate_series(0, ${Math.floor(DAYS / 7) - 1}) w`)
  await q('counts', `INSERT INTO stock_counts (id, tenant_id, venue_id, counted_at, created_at, kind, status, counted_by, approved_by, approved_at, submitted_at, first_submitted_at) SELECT id, '${T}', venue_id, at, at, CASE WHEN is_full THEN 'full' ELSE 'key' END, 'approved', 'scale', 'scale', at, at, at FROM c`)
  await q('count lines', `
    INSERT INTO stock_count_lines (tenant_id, count_id, item_id, qty_base, updated_at)
    SELECT '${T}', c.id, i.id, round((CASE i.base_unit WHEN 'each' THEN 60 ELSE 12000 END * ${R(`'n' || c.vn || '|' || c.w || '|' || i.n`)})::numeric, CASE i.base_unit WHEN 'each' THEN 0 ELSE 1 END), c.at
      FROM c JOIN i ON i.n <= CASE WHEN c.is_full THEN 600 ELSE 25 END`)
  await q('periods', `
    INSERT INTO stock_periods (tenant_id, venue_id, opening_count_id, closing_count_id, from_at, to_at)
    SELECT '${T}', a.venue_id, a.id, b.id, a.at, b.at FROM c a JOIN c b ON b.venue_id = a.venue_id AND b.w = a.w - 4 WHERE a.is_full AND b.is_full`)

  await q('waste', `
    WITH w AS (INSERT INTO stock_waste (tenant_id, venue_id, wasted_at, day, what, item_id, name, qty, unit, qty_base, reason, reason_kind)
      SELECT '${T}', v.id, d0 + interval '21 hours', d0::date, 'item', i.id, 'Item ' || i.n, 1, i.base_unit, CASE i.base_unit WHEN 'each' THEN 1 ELSE 250 END, 'Out of date', 'spoilage'
        FROM v CROSS JOIN generate_series(1, ${DAYS}) dd CROSS JOIN generate_series(1, 2) k CROSS JOIN LATERAL (SELECT date_trunc('day', now()) - make_interval(days => dd) AS d0) x
        JOIN i ON i.n = (dd * 13 + v.n * 7 + k * 31) % 600 + 1 RETURNING id, item_id, qty_base)
    INSERT INTO stock_waste_items (tenant_id, waste_id, item_id, qty_base, cost_per_base) SELECT '${T}', id, item_id, qty_base, NULL FROM w`)

  // Transfers: one a week from each venue to the next; some part received, some cancelled.
  await tx.unsafe(`
    CREATE TEMP TABLE t AS
    SELECT gen_random_uuid() AS id, row_number() OVER (ORDER BY w, a.n)::int AS number, a.id AS f, b.id AS g, w, a.n AS an,
           CASE (w * 3 + a.n) % 10 WHEN 0 THEN 'cancelled' WHEN 1 THEN 'sent' ELSE 'received' END AS status, date_trunc('day', now()) - make_interval(days => w * 7 + 3) + interval '10 hours' AS at
      FROM v a JOIN v b ON b.n = a.n % ${N.venues} + 1 CROSS JOIN generate_series(0, ${Math.floor(DAYS / 7) - 1}) w`)
  await q('transfers', `INSERT INTO stock_transfers (id, tenant_id, number, from_venue_id, to_venue_id, status, sent_at, sent_by, received_at, received_by, cancelled_at, cancelled_by) SELECT id, '${T}', number, f, g, status, at, 'scale', CASE WHEN status = 'received' THEN at + interval '1 day' END, CASE WHEN status = 'received' THEN 'scale' END, CASE WHEN status = 'cancelled' THEN at + interval '5 hours' END, CASE WHEN status = 'cancelled' THEN 'scale' END FROM t`)
  await q('transfer lines', `
    INSERT INTO stock_transfer_lines (tenant_id, transfer_id, item_id, sort_order, qty, unit, qty_base, received_qty, received_unit, received_base, cost_per_base)
    SELECT '${T}', t.id, i.id, k, z.q, i.base_unit, z.q, z.got, CASE WHEN z.got IS NULL THEN NULL ELSE i.base_unit END, z.got, CASE WHEN (t.number + k) % 13 = 0 THEN NULL ELSE round((0.002 + 0.004 * ${R(`'t' || t.number || '|' || k`)})::numeric, 6) END
      FROM t CROSS JOIN generate_series(1, 4) k JOIN i ON i.n = (t.number * 11 + k * 97) % 600 + 1
      CROSS JOIN LATERAL (SELECT CASE i.base_unit WHEN 'each' THEN 6 ELSE 1000 END AS q0) y
      CROSS JOIN LATERAL (SELECT y.q0 AS q, CASE WHEN t.status = 'received' THEN CASE WHEN k = 1 THEN y.q0 / 2 ELSE y.q0 END WHEN t.status = 'sent' AND k = 1 THEN y.q0 / 2 END AS got) z`)
  await tx.unsafe(`CREATE TEMP TABLE tr AS SELECT gen_random_uuid() AS id, t.id AS transfer_id, t.status, t.at + make_interval(hours => 24 - 12 * k) AS at, k FROM t CROSS JOIN generate_series(0, 1) k WHERE (t.status = 'received' AND (k = 0 OR t.number % 2 = 0)) OR (t.status = 'sent' AND k = 0)`)
  await q('receipts', `INSERT INTO stock_transfer_receipts (id, tenant_id, transfer_id, received_at, received_by, final) SELECT id, '${T}', transfer_id, at, 'scale', k = 0 AND status = 'received' FROM tr`)
  await q('receipt lines', `
    INSERT INTO stock_transfer_receipt_lines (tenant_id, receipt_id, line_id, qty, unit, qty_base)
    SELECT '${T}', tr.id, l.id, x.q, l.unit, x.q FROM tr JOIN stock_transfer_lines l ON l.transfer_id = tr.transfer_id AND l.tenant_id = '${T}' AND l.received_base IS NOT NULL
      CROSS JOIN LATERAL (SELECT l.received_base / (SELECT count(*) FROM tr x WHERE x.transfer_id = tr.transfer_id) AS q) x`)

  // Returns: a line of every fortieth delivery, waiting for its credit, credited in part, or refused.
  await tx.unsafe(`
    CREATE TEMP TABLE rt AS
    SELECT gen_random_uuid() AS id, row_number() OVER (ORDER BY po.number)::int AS number, po.id AS po_id, po.venue_id, po.supplier_id, po.at + interval '3 hours' AS at, (ARRAY['sent', 'credited', 'refused', 'cancelled'])[po.number / 40 % 4 + 1] AS status, l.id AS line_id
      FROM po JOIN LATERAL (SELECT id FROM purchase_order_lines l WHERE l.po_id = po.id AND NOT l.price_missing ORDER BY sort_order LIMIT 1) l ON true WHERE po.number % 40 = 0`)
  await q('returns', `INSERT INTO purchase_returns (id, tenant_id, number, venue_id, po_id, supplier_id, status, returned_at, created_by, credit_expected, credit_amount, sent_at, sent_via, credited_at, credit_note_number, refused_at, cancelled_at) SELECT rt.id, '${T}', rt.number, venue_id, rt.po_id, supplier_id, status, at, 'scale', l.price, CASE WHEN status = 'credited' THEN round(l.price * 0.8, 2) END, CASE WHEN status <> 'cancelled' THEN at END, CASE WHEN status <> 'cancelled' THEN 'driver' END, CASE WHEN status = 'credited' THEN at END, CASE WHEN status = 'credited' THEN 'CN' END, CASE WHEN status = 'refused' THEN at END, CASE WHEN status = 'cancelled' THEN at END FROM rt JOIN purchase_order_lines l ON l.id = rt.line_id`)
  await q('return lines', `INSERT INTO purchase_return_lines (tenant_id, return_id, po_line_id, item_id, item_name, pack_label, base_unit, pack_base_qty, qty, qty_base, price, credit_expected, reason) SELECT '${T}', rt.id, l.id, l.item_id, l.item_name, l.pack_label, l.base_unit, l.pack_base_qty, 1, l.pack_base_qty, l.price, l.price, 'damaged' FROM rt JOIN purchase_order_lines l ON l.id = rt.line_id`)

  // Pars and one order list for every venue.
  await q('order list', `INSERT INTO order_lists (tenant_id, name) VALUES ('${T}', 'Everything')`)
  await q('list venues', `INSERT INTO order_list_venues (tenant_id, list_id, venue_id) SELECT '${T}', l.id, v.id FROM order_lists l CROSS JOIN v WHERE l.tenant_id = '${T}'`)
  await q('list items', `INSERT INTO order_list_items (tenant_id, list_id, item_id, sort_order) SELECT '${T}', l.id, i.id, i.n FROM order_lists l CROSS JOIN i WHERE l.tenant_id = '${T}' AND i.n <= 500`)
  await q('pars', `INSERT INTO order_list_pars (tenant_id, list_item_id, venue_id, par_base) SELECT '${T}', li.id, v.id, CASE i.base_unit WHEN 'each' THEN 48 ELSE 10000 END FROM order_list_items li JOIN i ON i.id = li.item_id CROSS JOIN v WHERE li.tenant_id = '${T}'`)

  // Sales worked out for every trading day: marks, dishes sold and what they used.
  await tx.unsafe(`CREATE TEMP TABLE m AS SELECT v.id AS venue_id, v.n AS vn, dd, (date_trunc('day', now()) - make_interval(days => dd))::date AS day, date_trunc('day', now()) - make_interval(days => dd) + interval '22 hours' + make_interval(mins => (dd * 7 + v.n) % 50) AS at,
      (SELECT c.at - interval '20 minutes' FROM c WHERE c.venue_id = v.id AND c.day = (date_trunc('day', now()) - make_interval(days => dd))::date AND extract(hour FROM c.at) = 15) AS before_at FROM v CROSS JOIN generate_series(1, ${DAYS}) dd`)
  await q('days worked out', `INSERT INTO stock_usage_marks (tenant_id, venue_id, day, fingerprint, lines, uncosted_lines, last_sale_at, before_at, computed_at) SELECT '${T}', venue_id, day, 'scale', 200, 0, at, before_at, at + interval '5 minutes' FROM m`)
  await q('last runs', `INSERT INTO stock_usage_venues (tenant_id, venue_id, last_run_at) SELECT '${T}', id, date_trunc('day', now()) FROM v ON CONFLICT DO NOTHING`)
  await q('dishes sold', `
    INSERT INTO dish_cost_days (tenant_id, venue_id, day, channel, dish_id, name, section_id, section, menu_id, menu, recipe_id, recipe_name, qty, sales_pence, net_pence, cost, uncosted_qty, item_type, drink)
    SELECT '${T}', m.venue_id, m.day, 'till', d.id, 'Plate ' || d.n, sec.id, sec.title, sec.menu_id, sec.menu, d.recipe_id, 'Dish', x.q, x.q * 1200, x.q * 1000, x.q * 3.1, 0, 'food', false
      FROM m CROSS JOIN generate_series(1, ${N.sold}) k JOIN d ON d.n = (k * 11 + m.vn) % ${N.dishes} + 1 JOIN sec ON sec.n = (d.n - 1) % 40 + 1 CROSS JOIN LATERAL (SELECT 1 + (m.dd * k) % 9 AS q) x`)
})

// The big one, a venue at a time.
const venues = await sql`SELECT id FROM venues WHERE tenant_id = ${T} AND slug LIKE 'scale-%' ORDER BY name`
const usage = (id, vn) => `
  WITH it AS (SELECT id, base_unit, right(name, 4)::int AS n FROM inv_items WHERE tenant_id = '${T}')
  INSERT INTO stock_usage_days (tenant_id, venue_id, day, item_id, qty_base, cost_per_base, cost_how, channels, kinds, at, before_qty, before_at)
  SELECT '${T}', '${id}', m.day, it.id, x.q, CASE WHEN (it.n + ${vn}) % 23 = 0 THEN NULL ELSE 0.0034 END, 'average', jsonb_build_object('till', x.q), jsonb_build_object('food', x.q),
         m.last_sale_at, CASE WHEN m.before_at IS NOT NULL THEN round(x.q / 3, 1) END, m.before_at
    FROM stock_usage_marks m CROSS JOIN it CROSS JOIN LATERAL (SELECT round((CASE it.base_unit WHEN 'each' THEN 5 ELSE 900 END * (0.4 + ${R(`'u' || m.day || '|' || it.n || '|${vn}'`)}))::numeric, 1) AS q) x
   WHERE m.tenant_id = '${T}' AND m.venue_id = '${id}' AND it.n <= ${N.used}`
let n = 0
const worker = async () => { while (n < venues.length) { const k = n++; await sql.unsafe(usage(venues[k].id, k + 1)); if (k % 6 === 5) say('usage days, venue ' + (k + 1)) } }
await Promise.all([worker(), worker(), worker()])
await run('late sales', `
  WITH p AS (SELECT DISTINCT ON (venue_id) id, venue_id, from_at FROM stock_periods WHERE tenant_id = '${T}' ORDER BY venue_id, from_at),
       l AS (INSERT INTO stock_usage_late (tenant_id, venue_id, day, at, closed_period_id, net_pence, net_food_pence) SELECT '${T}', p.venue_id, (p.from_at + interval '2 days')::date, p.from_at + interval '2 days', p.id, 1000, 1000 FROM p RETURNING id)
  INSERT INTO stock_usage_late_items (tenant_id, late_id, item_id, qty_base, cost_per_base) SELECT '${T}', l.id, i.id, 120, 0.003 FROM l CROSS JOIN (SELECT id FROM inv_items WHERE tenant_id = '${T}' ORDER BY name LIMIT 5) i`)
// Three items made one with another, four months ago: one bought and used, one only counted, one never here.
await run('merged items', `
  UPDATE inv_items a SET merged_into = b.id, merged_at = now() - interval '120 days', merged_by = 'scale', is_active = false FROM inv_items b
   WHERE a.tenant_id = '${T}' AND b.tenant_id = '${T}' AND (a.name, b.name) IN (('Item 0340', 'Item 0005'), ('Item 0599', 'Item 0006'), ('Item 1400', 'Item 0007'))`)
for (const m of await sql`SELECT id FROM menus WHERE tenant_id = ${T}`) await ok(owner.post('/api/menus/' + m.id + '/publish', {}), 'publish')
say('menus published')
await sql.begin(async tx => { await tx.unsafe('SET LOCAL client_min_messages = error'); await tx.unsafe('ANALYZE') })
say('done')
await closeApp()
process.exit(0)
