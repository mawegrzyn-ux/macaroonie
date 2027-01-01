// src/reports/catalogue/online.js
//
// Online ordering in the report catalogue.
//
//   online.orders      your own online ordering's orders, in detail
//   online.items       the dishes on them
//   online.promotions  the promotions and meal deal savings they used
//   online.sales       every online order whatever it came through (your
//                      own ordering and GloriaFood), with its tender: the
//                      Online orders page's Transactions list as a subject
//
// What counts as a sale, which day a GloriaFood order is on and how an
// order was paid are the rules of services/onlineSalesSvc.js
// (onlineTransactions()), written here as SQL from that file's own lists.
// api/test/reports-online.test.mjs holds the two against each other.

import { subject, text, number, money, percent, yesno, choice, moment, duration, sum, avg, count, countDistinct, ratio, one, many } from './define.js'
import { TENDERS, SOURCES, OWN_STATUS, OWN_COUNTED, OWN_FULFILMENT, ownTenderKey } from '../../services/onlineSalesSvc.js'
import { listGateways, gatewayLabels } from '../../services/paymentGateways/index.js'
import { orderDay, refundedOn } from '../../services/deliveryAppsSvc.js'
import { TYPE_LABELS } from '../../../../shared/gloriafood.js'

// Lists from code become SQL only as plain words (letters, digits, _ : and spaces).
const word = v => {
  const s = String(v)
  if (!/^[A-Za-z0-9_: ]+$/.test(s)) throw new Error('Report catalogue: "' + s + '" can\'t be written into SQL')
  return "'" + s + "'"
}
const inList = list => '(' + [...list].map(word).join(', ') + ')'

const COUNTED_LIST = inList(OWN_COUNTED)
const COUNTED = '{t}.status IN ' + COUNTED_LIST
const ORDER_COUNTED = '{order}.status IN ' + COUNTED_LIST
const LISTED = "{t}.status NOT IN ('pending_payment', 'expired')"

// How an order was paid: its biggest successful payment's method as a
// tender (ownTenderKey()); none yet = unpaid. `o` is the order's alias.
const strip = key => key.replace(/^other:/, '')
function ownTender(o) {
  const keys = [...new Set(['cash', 'card_terminal', 'demo', ...listGateways().map(g => g.key)])]
  const cases = keys.map(k => 'WHEN ' + word(k) + ' THEN ' + word(strip(ownTenderKey(k)))).join(' ')
  return `COALESCE((SELECT CASE p.gateway ${cases} ELSE p.gateway END
                      FROM order_payments p
                     WHERE p.order_id = ${o}.id AND p.tenant_id = ${o}.tenant_id
                       AND p.status IN ('succeeded', 'partially_refunded', 'refunded')
                     ORDER BY p.amount_pence DESC, p.created_at
                     LIMIT 1), 'unpaid')`
}
// A GloriaFood payment as a tender (gfTenderKey()).
const GF_TENDER = `(CASE upper(regexp_replace(btrim(COALESCE(g.payment, '')), '[[:space:]-]+', '_', 'g'))
                      WHEN 'CASH' THEN 'cash' WHEN 'CARD' THEN 'card_counter'
                      WHEN 'CARD_PHONE' THEN 'card_phone' WHEN 'CARD_BY_PHONE' THEN 'card_phone'
                      WHEN 'ONLINE' THEN 'online' WHEN 'PAID_ONLINE' THEN 'online'
                      WHEN '' THEN 'unknown' ELSE btrim(g.payment) END)`

const TENDER_LABELS = { ...TENDERS, unknown: 'Unknown' }
// What a guest can pick at checkout, as the Ordering setup page names it,
// and Gift voucher for an order gift vouchers paid in full (O1).
const PAY_LABELS = gatewayLabels()
const STATUS_LABELS = { ...OWN_STATUS, missed: 'Missed', pending: 'Pending', refunded: 'Refunded', unknown: 'Not a status we know' }
const TYPE_ALL = { ...OWN_FULFILMENT, ...TYPE_LABELS }

// A GloriaFood order's day: the venue's link says whether it goes by the
// accepted or the fulfil time, and when the trading day starts.
const GF_AT = "(CASE WHEN l.day_basis = 'accepted' THEN g.accepted_at ELSE g.fulfill_at END)"
const GF_DAY = `((${GF_AT} AT TIME ZONE COALESCE(v.timezone, 'Europe/London')) - COALESCE(NULLIF(l.day_starts_at, ''), '00:00')::interval)::date`

const ALL_SALES = `(
  SELECT o.id, o.tenant_id, o.venue_id, 'web'::text AS source, o.service_date AS day,
         COALESCE(o.placed_at, o.created_at) AS at, o.promised_at AS ready_at,
         o.order_number::text AS number, o.fulfilment AS type, o.status,
         (o.status IN ${COUNTED_LIST}) AS counted, ${ownTender('o')} AS tender,
         o.total_pence, o.tip_pence, o.discount_pence, 0 AS fees_pence, o.vat_pence AS tax_pence, o.refunded_pence
    FROM orders o
   WHERE o.status NOT IN ('pending_payment', 'expired')
  UNION ALL
  SELECT g.id, g.tenant_id, g.venue_id, 'gloriafood'::text AS source, ${GF_DAY} AS day,
         COALESCE(g.accepted_at, ${GF_AT}) AS at, g.fulfill_at AS ready_at,
         g.gf_order_id::text AS number, g.order_type AS type,
         (CASE WHEN g.status IN ('canceled', 'cancelled') THEN 'cancelled' ELSE g.status END) AS status,
         (g.status = 'accepted' AND g.source IS DISTINCT FROM 'admin') AS counted, ${GF_TENDER} AS tender,
         g.total_pence, g.tip_pence, g.discount_pence,
         (COALESCE(g.delivery_fee_pence, 0) + COALESCE(g.service_fee_pence, 0)) AS fees_pence, g.tax_pence, 0 AS refunded_pence
    FROM gloriafood_orders g
    JOIN venues v ON v.id = g.venue_id AND v.tenant_id = g.tenant_id
    LEFT JOIN gloriafood_venue_links l ON l.venue_id = g.venue_id AND l.tenant_id = g.tenant_id
  UNION ALL
  SELECT d.id, d.tenant_id, d.venue_id, d.source, ${orderDay('d', 'l', 'v')} AS day,
         d.placed_at AS at, NULL::timestamptz AS ready_at, d.order_number AS number,
         (CASE WHEN d.service ~* 'collect|pick ?up|take ?away' THEN 'pickup' ELSE 'delivery' END) AS type,
         (CASE d.kind WHEN 'sale' THEN 'completed' ELSE d.kind END) AS status, (d.kind = 'sale') AS counted,
         (CASE WHEN d.payment ~* 'cash' THEN 'cash' ELSE 'online' END) AS tender,
         (CASE WHEN d.source = 'deliveroo' THEN COALESCE(d.subtotal_pence, d.total_pence) ELSE d.total_pence END) AS total_pence,
         0 AS tip_pence, abs(COALESCE(d.discount_pence, 0)) AS discount_pence,
         (COALESCE(d.delivery_fee_pence, 0) + COALESCE(d.service_fee_pence, 0)) AS fees_pence, 0 AS tax_pence, ${refundedOn('d')} AS refunded_pence
    FROM delivery_app_orders d
    JOIN venues v ON v.id = d.venue_id AND v.tenant_id = d.tenant_id
    LEFT JOIN delivery_app_links l ON l.venue_id = d.venue_id AND l.tenant_id = d.tenant_id
)`

/** Where these subjects come in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 30

/**
 * This area's tables that no subject reads, and why (decisions.js gathers
 * them): settings (how something is set up) and out ({ reason: [tables] }).
 */
export const decisions = {
  // address_lookup_settings (migration 436): the group's Ideal Postcodes key and its daily limit.
  settings: ['ordering_settings', 'address_lookup_settings'],
  out: {
    'Counts shown on their own page': ['address_lookup_days'],
  },
}

export const subjects = [
  subject({
    key: 'online.orders',
    label: 'Online orders',
    one: 'online order',
    area: 'online',
    module: 'web_orders',
    about: 'Orders placed through your own online ordering, on the day they were for. An order counts as a sale once it is placed; rejected and cancelled orders are listed but not counted. Unpaid and expired checkouts are left out.',
    from: 'orders',
    where: LISTED,
    name: 'number',
    venue: 'venue_id',
    open: { page: '/orders?order=:id', module: 'web_orders' },
    date: { sql: '{t}.service_date', label: 'Day', about: 'The day the order was for, at the venue.' },
    fields: {
      number: text({ sql: '{t}.order_number::text' }, { label: 'Order' }),
      status: choice('status', OWN_STATUS),
      counted: yesno({ sql: '(' + COUNTED + ')' }, { label: 'Counts as a sale' }),
      fulfilment: choice('fulfilment', OWN_FULFILMENT, { label: 'Type' }),
      tender: choice({ sql: ownTender('{t}') }, TENDER_LABELS, { label: 'Paid by' }),
      payment_status: choice('payment_status', { unpaid: 'Not paid', pending: 'Payment started', paid: 'Paid', failed: 'Payment failed', partially_refunded: 'Partly refunded', refunded: 'Refunded' }, { label: 'Payment' }),
      asap: yesno('is_asap', { label: 'As soon as possible' }),
      placed_at: moment('placed_at', { label: 'Placed' }),
      accepted_at: moment('accepted_at', { label: 'Accepted' }),
      promised_at: moment('promised_at', { label: 'Promised for' }),
      ready_at: moment('ready_at', { label: 'Ready' }),
      completed_at: moment('completed_at', { label: 'Collected or sent out' }),
      cancelled_at: moment('cancelled_at', { label: 'Cancelled' }),
      cancel_reason: text('cancel_reason', { label: 'Why cancelled' }),
      time_to_accept: duration({ sql: 'EXTRACT(EPOCH FROM ({t}.accepted_at - {t}.placed_at))' }, { label: 'Placed to accepted' }),
      time_to_ready: duration({ sql: 'EXTRACT(EPOCH FROM ({t}.ready_at - {t}.accepted_at))' }, { label: 'Accepted to ready' }),
      time_to_collect: duration({ sql: 'EXTRACT(EPOCH FROM ({t}.completed_at - {t}.ready_at))' }, { label: 'Ready to collected' }),
      guest_name: text('guest_name', { label: 'Guest name', pii: true }),
      guest_email: text('guest_email', { label: 'Guest email', pii: true }),
      guest_phone: text('guest_phone', { label: 'Guest phone', pii: true }),
      subtotal: money('subtotal_pence', { label: 'Dishes', about: 'Before discounts, charges and tips.' }),
      discount: money('discount_pence'),
      charges: money('charges_pence', { about: 'Everything added to the dishes: a bag, a deposit, and the delivery charge.' }),
      delivery_charge: money('delivery_fee_pence', { label: 'Delivery charge', about: 'What the guest paid for delivery. It is part of the charges.' }),
      delivery_area: text({ sql: "({t}.delivery->>'area_name')" }, { label: 'Delivery area', about: 'The area of Ordering setup the postcode was in.' }),
      delivery_postcode: text({ sql: "({t}.delivery->>'postcode')" }, { label: 'Delivery postcode', pii: true }),
      tip: money('tip_pence'),
      total: money('total_pence'),
      vat: money('vat_pence', { label: 'VAT' }),
      refunded: money('refunded_pence'),
      net: money({ sql: '({t}.total_pence - {t}.refunded_pence)' }, { label: 'Net', about: 'Total less refunds.' }),
      platform_fee: money('platform_fee_pence', { label: 'Platform fee' }),
      platform_fee_rate: percent('platform_fee_percent', { label: 'Platform fee rate' }),
      paid: money('paid_pence', { label: 'Paid' }),
      gift_vouchers: money('voucher_pence', { label: 'Paid by gift voucher', about: 'What gift vouchers paid of the order at checkout; the card or the counter paid the rest.' }),
      channel: choice('channel', { web: 'The website', pos: 'A till', table_qr: 'A table\'s QR code', phone: 'The phone' }, { label: 'Ordered through' }),
      chose_to_pay: choice('payment_method', PAY_LABELS, { label: 'Chose to pay by', about: 'What the guest picked at checkout. Paid by says how the order was paid in the end.' }),
      requested_for: moment('requested_for', { label: 'Asked for' }),
      note: text('notes', { label: 'Order note', pii: true }),
      allergy_note: text('allergy_note', { label: 'Allergy note', pii: true }),
      joined_newsletter: yesno('marketing_opt_in', { label: 'Joined the newsletter' }),
    },
    measures: {
      orders: count({ label: 'Orders', where: COUNTED, about: 'Orders that count as sales: placed, and not rejected or cancelled.' }),
      sales: sum('total_pence', { type: 'money', label: 'Sales', where: COUNTED, about: 'Order totals: tips included, discounts taken off.',
        synonyms: ['online sales', 'web sales', 'collection sales', 'online revenue'],
        instructions: 'Your own online orders only; GloriaFood and every source together are in Online sales, every source.' }),
      refunded_total: sum('refunded_pence', { type: 'money', label: 'Refunded', where: COUNTED, about: 'Money refunded on orders that count as sales.' }),
      net_sales: sum({ sql: '({t}.total_pence - {t}.refunded_pence)' }, { type: 'money', label: 'Net sales', where: COUNTED, about: 'Sales less refunds.' }),
      dishes_total: sum('subtotal_pence', { type: 'money', label: 'Dishes before discounts', where: COUNTED, about: 'The dishes at full price, on orders that count as sales.' }),
      discounts: sum('discount_pence', { type: 'money', label: 'Discounts', where: COUNTED, about: 'What meal deals, promotions and loyalty rewards took off orders that count as sales.' }),
      charges_total: sum('charges_pence', { type: 'money', label: 'Charges', where: COUNTED, about: 'Charges on orders that count as sales (a bag, a cup deposit, delivery).' }),
      deliveries: count({ label: 'Deliveries', where: COUNTED + " AND {t}.fulfilment = 'delivery'", about: 'Orders that count as sales and were delivered.', synonyms: ['delivery orders'] }),
      delivery_charges: sum('delivery_fee_pence', { type: 'money', label: 'Delivery charges', where: COUNTED, about: 'What guests paid for delivery, on orders that count as sales. Part of Charges.', synonyms: ['delivery fees'] }),
      tips: sum('tip_pence', { type: 'money', label: 'Tips', where: COUNTED, about: 'Tips on orders that count as sales.',
        synonyms: ['online tips', 'gratuities online'] }),
      vat_total: sum('vat_pence', { type: 'money', label: 'VAT', where: COUNTED, about: 'The VAT in orders that count as sales.' }),
      platform_fees: sum('platform_fee_pence', { type: 'money', label: 'Platform fees', where: COUNTED, about: 'Macaroonie\'s fee on orders that count as sales.' }),
      gift_voucher_total: sum('voucher_pence', { type: 'money', label: 'Paid by gift vouchers', where: COUNTED, about: 'What gift vouchers paid of orders that count as sales.',
        synonyms: ['gift voucher payments online', 'vouchers spent online'] }),
      average_order: ratio('sales', 'orders', { type: 'money', label: 'Average order', about: 'Sales divided by the orders that count as sales.' }),
      refunded_orders: count({ label: 'Orders refunded', where: COUNTED + ' AND {t}.refunded_pence > 0', about: 'Orders that count as sales with any of their money refunded.' }),
      not_counted: count({ label: 'Rejected or cancelled', where: 'NOT (' + COUNTED + ')', about: 'Orders rejected or cancelled (not counted as sales).' }),
      average_accept: avg({ sql: 'EXTRACT(EPOCH FROM ({t}.accepted_at - {t}.placed_at))' }, { type: 'duration', label: 'Average placed to accepted', where: COUNTED, about: 'How long orders waited to be accepted, on average.' }),
      average_ready: avg({ sql: 'EXTRACT(EPOCH FROM ({t}.ready_at - {t}.accepted_at))' }, { type: 'duration', label: 'Average accepted to ready', where: COUNTED, about: 'How long orders took from accepted to ready, on average.' }),
    },
    links: {
      customer: one('guests.customers', 'customer_id', { label: 'Customer', needs: 'customers' }),
      order_type: one('till.order_types', 'order_type_id', { label: 'Order type' }),
      stream: one('till.streams', 'revenue_stream_id', { label: 'Revenue stream' }),
      items: many('online.items', 'order_id', { label: 'Dishes ordered' }),
      promotions: many('online.promotions', 'order_id', { label: 'Promotions used' }),
    },
    list: ['date', 'number', 'venue.name', 'status', 'fulfilment', 'tender', 'total', 'refunded', 'placed_at'],
    sort: [{ by: 'placed_at', dir: 'desc' }],
    skip: [
      'loyalty_member_id',
      // The guest's link to their order, and what they agreed to when ordering.
      'public_token', 'consent', 'data_consent_at',
      // A phone order's own workings: what the till sent, until when it can be paid, the unpaid one it replaced.
      'basket', 'pay_by', 'replaces_id', 'guest_change',
      // Charges and flows in full (their total is the Charges field); bookkeeping.
      'charges', 'flows', 'currency', 'created_at', 'updated_at', 'loyalty_settled_key', 'voucher_settled_key',
    ],
  }),

  subject({
    key: 'online.items',
    label: 'Dishes ordered online',
    one: 'dish ordered online',
    area: 'online',
    module: 'web_orders',
    about: 'Each dish on an online order, on the order\'s day. Dishes on rejected and cancelled orders are left out of the figures.',
    from: 'order_items',
    where: "{order}.status NOT IN ('pending_payment', 'expired')",
    name: 'name',
    venue: { sql: '{order}.venue_id' },
    open: 'order',
    date: { sql: '{order}.service_date', label: 'Day' },
    fields: {
      name: text('name', { label: 'Dish' }),
      qty: number('qty', { label: 'Quantity', adds: true, decimals: 0 }),
      unit_price: money('unit_price_pence', { label: 'Price each', adds: false }),
      line_total: money('line_total_pence', { label: 'Line total', about: 'Before discounts.' }),
      discount: money('discount_pence'),
      vat: money('vat_pence', { label: 'VAT' }),
      note: text('note'),
      vat_rate: percent('vat_rate', { label: 'VAT rate' }),
      from_flow: yesno({ sql: '({t}.flow IS NOT NULL)' }, { label: 'Added by an order flow' }),
    },
    measures: {
      qty_sold: sum('qty', { label: 'Quantity sold', where: ORDER_COUNTED, about: 'How many were sold, on orders that count as sales.' }),
      gross_sales: sum('line_total_pence', { type: 'money', label: 'Sales before discounts', where: ORDER_COUNTED, about: 'The dishes at their price with their options, on orders that count as sales.' }),
      discounts: sum('discount_pence', { type: 'money', label: 'Discounts', where: ORDER_COUNTED, about: 'What meal deals, promotions and loyalty rewards took off these dishes, on orders that count as sales.' }),
      net_sales: sum({ sql: '({t}.line_total_pence - {t}.discount_pence)' }, { type: 'money', label: 'Net sales', where: ORDER_COUNTED, about: 'The dishes after discounts, on orders that count as sales.' }),
      orders: countDistinct('order_id', { label: 'Orders', where: ORDER_COUNTED, about: 'How many different orders these dishes were on.' }),
    },
    links: {
      order: one('online.orders', 'order_id', { label: 'Order' }),
      item: one('menu.dishes', 'menu_item_id', { label: 'Menu dish' }),
    },
    list: ['date', 'order.number', 'name', 'qty', 'line_total', 'discount', 'note'],
    sort: [{ by: 'date', dir: 'desc' }],
    // A dish's options and a meal deal's parts are lists inside the row.
    skip: ['options', 'parts', 'sort_order'],
  }),

  subject({
    key: 'online.promotions',
    label: 'Promotions used online',
    one: 'promotion used',
    area: 'online',
    module: 'web_orders',
    about: 'Each promotion or meal deal saving on an online order, with the discount it gave.',
    from: 'order_promotions',
    where: "{order}.status NOT IN ('pending_payment', 'expired')",
    name: 'name',
    venue: { sql: '{order}.venue_id' },
    open: 'order',
    date: { sql: '{order}.service_date', label: 'Day' },
    fields: {
      name: text('name', { label: 'Promotion' }),
      code: text('code', { label: 'Code used' }),
      kind: choice({ sql: "(CASE WHEN {t}.combo_item_id IS NOT NULL THEN 'combo' ELSE 'promotion' END)" }, { promotion: 'Promotion', combo: 'Meal deal' }),
      discount: money('discount_pence'),
    },
    measures: {
      times_used: count({ label: 'Times used', where: ORDER_COUNTED, about: 'How many times the promotion was used, on orders that count as sales.' }),
      discount_given: sum('discount_pence', { type: 'money', label: 'Discount given', where: ORDER_COUNTED, about: 'What the promotion took off, on orders that count as sales.' }),
      orders: countDistinct('order_id', { label: 'Orders', where: ORDER_COUNTED, about: 'How many different orders used the promotion.' }),
    },
    links: {
      order: one('online.orders', 'order_id', { label: 'Order' }),
      promotion: one('online.promotion_list', 'promotion_id', { label: 'Promotion as set up', needs: 'promotions' }),
      combo: one('menu.dishes', 'combo_item_id', { label: 'Meal deal dish' }),
    },
    list: ['date', 'order.number', 'name', 'kind', 'code', 'discount'],
    sort: [{ by: 'date', dir: 'desc' }],
    skip: ['created_at'],
  }),

  subject({
    key: 'online.order_events',
    label: 'Online order history',
    one: 'change to an online order',
    area: 'online',
    module: 'web_orders',
    about: 'Every change to an online order, in order: each status it moved through, payments, refunds and new ready times, with who made the change (a staff member\'s email, the guest or the system).',
    from: 'order_events',
    where: "{order}.status NOT IN ('pending_payment', 'expired')",
    venue: { sql: '{order}.venue_id' },
    open: 'order',
    date: { sql: '{order}.service_date', label: 'Day', about: 'The day the order was for, at the venue.' },
    fields: {
      type: choice('type', { status: 'Status changed', payment: 'Payment', refund: 'Refund', time: 'Time changed', note: 'Note' }, { label: 'Change' }),
      from_status: choice('from_status', STATUS_LABELS, { label: 'From' }),
      to_status: choice('to_status', STATUS_LABELS, { label: 'To' }),
      by: text({ sql: "(CASE WHEN {t}.actor IN ('guest', 'system') THEN initcap({t}.actor) ELSE {t}.actor END)" }, { label: 'By', about: 'The staff member\'s email, or Guest or System.', pii: true }),
      at: moment('created_at', { label: 'Time' }),
    },
    measures: {
      changes: count({ label: 'Changes' }),
      orders: countDistinct('order_id', { label: 'Orders', about: 'How many different orders the changes were on.' }),
      by_staff: count({ label: 'By staff', where: "{t}.actor NOT IN ('guest', 'system')", about: 'Changes a member of staff made.' }),
    },
    links: {
      order: one('online.orders', 'order_id', { label: 'Order' }),
    },
    list: ['at', 'order.number', 'type', 'from_status', 'to_status', 'by'],
    sort: [{ by: 'at', dir: 'desc' }],
    // What changed in detail (amounts, old and new times) stays with the order.
    skip: ['detail'],
  }),

  subject({
    key: 'online.sold_out',
    label: 'Dishes sold out now',
    one: 'dish sold out',
    area: 'online',
    module: 'web_orders',
    about: 'The dishes marked sold out at each venue right now (from the Online orders board or a till), with until when. A dish put back is gone from the list.',
    from: 'ordering_item_availability',
    where: '({t}.sold_out_until IS NULL OR {t}.sold_out_until > now())',
    id: { sql: "({t}.venue_id::text || ':' || {t}.item_id::text)" },
    idType: 'text',
    venue: 'venue_id',
    fields: {
      until: moment('sold_out_until', { label: 'Until', about: 'Empty: until someone puts it back.' }),
      until_put_back: yesno({ sql: '({t}.sold_out_until IS NULL)' }, { label: 'Until put back' }),
      since: moment('updated_at', { label: 'Marked sold out' }),
    },
    measures: {
      dishes: count({ label: 'Dishes sold out' }),
    },
    links: {
      item: one('menu.dishes', 'item_id', { label: 'Dish' }),
    },
    list: ['item.name', 'venue.name', 'since', 'until'],
    sort: [{ by: 'since', dir: 'desc' }],
  }),

  subject({
    key: 'online.promotion_list',
    label: 'Promotions',
    one: 'promotion',
    area: 'online',
    module: 'promotions',
    about: 'The promotions set up on the Promotions page, for online ordering and the tills: what kind each is, how it is applied and what it takes off.',
    from: 'promotions',
    name: 'name',
    fields: {
      name: text('name'),
      kind: choice('kind', { basket: 'Order discount', item: 'Dish discount', bogo: 'Buy X get Y', free_item: 'Free dish', bundle: 'Meal deal', tiered: 'Spend more, save more' }, { label: 'Kind of offer' }),
      applied: choice('apply_mode', { auto: 'Automatic', manual: 'Tap to apply', code: 'With a code' }, { label: 'How it is applied' }),
      code: text('code'),
      percent_off: percent({ sql: "(CASE WHEN {t}.discount_type = 'percent' AND {t}.kind IN ('basket', 'item') THEN {t}.discount_value END)" }, { label: 'Percent off' }),
      amount_off: money({ sql: "(CASE WHEN {t}.discount_type = 'amount' AND {t}.kind IN ('basket', 'item') THEN {t}.discount_value END)" }, { label: 'Money off', adds: false }),
      deal_price: money('bundle_price_pence', { label: 'Meal deal price', adds: false }),
      min_spend: money('min_subtotal_pence', { label: 'Smallest order', adds: false }),
      max_discount: money('max_discount_pence', { label: 'Most it takes off', adds: false }),
      max_uses: number('max_uses', { label: 'Uses allowed', decimals: 0 }),
      exclusive: yesno('exclusive', { label: 'Not with other offers' }),
      online: yesno({ sql: "('online' = ANY({t}.channels))" }, { label: 'Online ordering' }),
      tills: yesno({ sql: "('pos' = ANY({t}.channels))" }, { label: 'Tills' }),
      active: yesno('is_active', { label: 'Switched on' }),
      created_at: moment('created_at', { label: 'Added' }),
    },
    measures: {
      promotions: count({ label: 'Promotions', where: '{t}.is_active', about: 'Promotions switched on.' }),
    },
    links: {
      uses: many('online.promotions', 'promotion_id', { label: 'Times used online' }),
    },
    list: ['name', 'kind', 'applied', 'code', 'active'],
    sort: [{ by: 'name', dir: 'asc' }],
    // Which dishes, venues and times it covers, how it is shown, and its parts: the Promotions page.
    skip: ['description', 'badge_text', 'item_ids', 'section_ids', 'buy_qty', 'get_qty', 'get_percent', 'required_item_ids', 'schedule', 'venue_ids', 'sort_order', 'updated_at', 'bundle', 'tiers', 'show_in_box', 'box_bg', 'box_text', 'box_image_url'],
  }),

  subject({
    key: 'online.sales',
    label: 'Online sales, every source',
    one: 'online sale',
    area: 'online',
    module: 'web_orders',
    about: 'Every online order whatever it came through: your own online ordering, GloriaFood, Deliveroo and Just Eat, each with how it was paid. Deliveroo and Just Eat orders sit on the trading day they were placed; neither sends VAT, and Deliveroo\'s total is its subtotal, without fees. GloriaFood orders sit on the trading day their link to the cash-up puts them on. The same list as Online orders, Transactions.',
    from: { sql: ALL_SALES, tables: ['orders', 'order_payments', 'gloriafood_orders', 'gloriafood_venue_links', 'delivery_app_orders', 'delivery_app_refunds', 'delivery_app_links'] },
    name: 'number',
    venue: 'venue_id',
    open: { page: '/orders?order=:id', module: 'web_orders', id: { sql: "(CASE WHEN {t}.source = 'web' THEN {t}.id END)" }, label: 'Open the order' },
    date: { sql: '{t}.day', label: 'Day' },
    fields: {
      source: choice('source', SOURCES, { label: 'Source' }),
      number: text('number', { label: 'Order' }),
      type: choice('type', TYPE_ALL),
      status: choice('status', STATUS_LABELS),
      counted: yesno('counted', { label: 'Counts as a sale' }),
      tender: choice('tender', TENDER_LABELS, { label: 'Paid by' }),
      at: moment('at', { label: 'Time' }),
      ready_at: moment('ready_at', { label: 'Ready for' }),
      total: money('total_pence'),
      tip: money('tip_pence'),
      discount: money('discount_pence'),
      fees: money('fees_pence', { label: 'Delivery and fees' }),
      tax: money('tax_pence', { label: 'VAT or tax' }),
      refunded: money('refunded_pence'),
      net: money({ sql: '(CASE WHEN {t}.counted THEN {t}.total_pence - {t}.refunded_pence ELSE 0 END)' }, { label: 'Net' }),
    },
    measures: {
      orders: count({ label: 'Orders', where: '{t}.counted', about: 'Orders that count as sales: your own orders placed and not rejected or cancelled, GloriaFood orders accepted (test orders left out), and Deliveroo and Just Eat orders not cancelled, rejected or refunded.' }),
      sales: sum('total_pence', { type: 'money', label: 'Sales', where: '{t}.counted', about: 'Order totals, tips included, on orders that count as sales.' }),
      refunded_total: sum('refunded_pence', { type: 'money', label: 'Refunded', where: '{t}.counted', about: 'Money refunded on orders that count as sales.' }),
      net_sales: sum({ sql: '({t}.total_pence - {t}.refunded_pence)' }, { type: 'money', label: 'Net sales', where: '{t}.counted', about: 'Sales less refunds.' }),
      tips: sum('tip_pence', { type: 'money', label: 'Tips', where: '{t}.counted', about: 'Tips on orders that count as sales.' }),
      discounts: sum('discount_pence', { type: 'money', label: 'Discounts', where: '{t}.counted', about: 'Discounts on orders that count as sales.' }),
      fees_total: sum('fees_pence', { type: 'money', label: 'Delivery and fees', where: '{t}.counted', about: 'Delivery and other fees on orders that count as sales.' }),
      tax_total: sum('tax_pence', { type: 'money', label: 'VAT or tax', where: '{t}.counted', about: 'The VAT or tax in orders that count as sales.' }),
      average_order: avg('total_pence', { type: 'money', label: 'Average order', where: '{t}.counted', about: 'The average total of the orders that count as sales (every source). A Just Eat or Deliveroo order sent with no amount is left out.' }),
      not_counted: count({ label: 'Not counted', where: 'NOT {t}.counted', about: 'Orders that don\'t count as sales: your own rejected or cancelled orders, and GloriaFood orders not accepted or sent as tests.' }),
    },
    list: ['date', 'at', 'source', 'number', 'type', 'status', 'tender', 'total', 'refunded', 'net'],
    sort: [{ by: 'at', dir: 'desc' }],
  }),
]
