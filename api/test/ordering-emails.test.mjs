// Online order emails on the guest email designer (Emails PR 2), through the
// worker end to end with SendGrid as a stand-in: processOrderEmailJob() for a
// placed, a ready and a cancelled order; the fields (the collection time on
// the venue's clock, from or at, the payment line per kind, the refund line),
// the order's lines and totals (options, a meal deal's parts counted, notes,
// a promotion, a charge, the tip, VAT shown and hidden by the design's
// details option), guest text escaped, a line with an empty field left out,
// the plain-text part first, email_log rows with the job type, the venue's
// own design, an order with no email skipped and another tenant's id refused,
// and each email once per order (a job run again sends nothing, a failed one
// goes again). The orders carry a fixed collection time: nothing here reads the clock.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { processOrderEmailJob } = await import('../src/jobs/orderEmailWorker.js')
const { KINDS } = await import('../../shared/emails/index.js')

const realFetch = globalThis.fetch
const sent = []
let ids, owner, V, number = 40

// Friday 15 May 2026, 17:30 UTC: 18:30 in London (summer time).
const PROMISED = new Date('2026-05-15T17:30:00Z')
const CHARGES = [{ name: 'bag', label: 'Bag', amount_pence: 50, vat_rate: 20, vat_pence: 8 }]

async function placeOrder(over = {}) {
  number += 1
  const [o] = await sql`
    INSERT INTO orders (tenant_id, venue_id, service_date, order_number, promised_at, is_asap, guest_name, guest_email,
                        subtotal_pence, tip_pence, charges, charges_pence, total_pence, payment_method, payment_status,
                        status, allergy_note, cancel_reason, refunded_pence)
    VALUES (${ids.a}, ${V}, '2026-05-15', ${number}, ${PROMISED}, ${over.is_asap ?? false}, ${over.guest_name ?? '<b>Bob</b> & Co'},
            ${'guest_email' in over ? over.guest_email : 'bob@guest.test'}, 3050, 200, ${sql.json(CHARGES)}, 50, 3100,
            ${over.payment_method ?? 'pay_at_venue'}, ${over.payment_status ?? 'unpaid'}, ${over.status ?? 'placed'},
            ${over.allergy_note ?? null}, ${over.cancel_reason ?? null}, ${over.refunded_pence ?? 0})
    RETURNING id, order_number`
  await sql`
    INSERT INTO order_items (order_id, tenant_id, name, options, qty, unit_price_pence, line_total_pence, vat_rate, vat_pence, note, sort_order, parts)
    VALUES (${o.id}, ${ids.a}, 'Pad thai', ${sql.json([{ label: 'Chicken' }, { label: '<i>Extra</i> spicy' }])}, 2, 950, 1900, 20, 317, 'No peanuts', 1, null),
           (${o.id}, ${ids.a}, 'Lunch deal', '[]', 1, 1150, 1150, 20, 192, null, 2,
            ${sql.json([{ name: 'Spring rolls' }, { name: 'Green curry', options: [{ label: 'Tofu' }] }, { name: 'Jasmine rice' }, { name: 'Jasmine rice' }])})`
  await sql`
    INSERT INTO order_promotions (order_id, tenant_id, name, code, discount_pence)
    VALUES (${o.id}, ${ids.a}, 'Lunch offer', 'LUNCH', 200)`
  return o
}

const send = async (orderId, type) => {
  const n = sent.length
  const res = await processOrderEmailJob({ data: { orderId, tenantId: ids.a, type }, log: () => {} })
  assert.equal(sent.length, n + 1, 'one email sent')
  assert.equal(res.provider, 'sendgrid')
  return sent.at(-1)
}
const htmlOf = mail => mail.content.find(c => c.type === 'text/html').value
const textOf = mail => mail.content.find(c => c.type === 'text/plain').value

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zqe Orders', slug: 'zqe-orders-em', timezone: 'Europe/London', currency: 'GBP' }), 'venue')).id
  await ok(owner.post('/api/website/config', { venue_id: V }))
  await ok(owner.patch(`/api/website/config?venue_id=${V}`, { address_line1: '1 High St', city: 'Ware', postcode: 'SG12 9AA', phone: '01920 000000' }))
  await ok(owner.put(`/api/orders/settings/${V}`, {
    is_enabled: true, hours: [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, windows: [{ open: '11:00', close: '22:00' }] })),
    lead_time_mins: 15, slot_interval_mins: 15, max_orders_per_slot: 10, max_days_ahead: 2,
    min_order_pence: 0, payment_methods: ['pay_at_venue'],
    collection_instructions: 'Come to the <window> on Church Street.', confirmation_note: null,
  }))
  // The venue's emails go through SendGrid, a stand-in: nothing leaves this process.
  await ok(owner.post(`/api/email-templates/settings/${V}`, { email_provider: 'sendgrid', provider_api_key: 'SG.em-test', from_name: 'Zqe Orders', from_email: 'orders@zqe.example' }))
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      sent.push({ to: body.personalizations[0].to[0].email, subject: body.subject, from: body.from, content: body.content })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
})
after(async () => {
  globalThis.fetch = realFetch
  await closeApp()
})

test('the three order kinds are registered per venue, with the job types they send for', () => {
  for (const id of ['order.confirmation', 'order.ready', 'order.cancelled']) {
    assert.equal(KINDS[id]?.area, 'ordering', id)
    assert.equal(KINDS[id].venue, true, id)
  }
})

test('order placed: subject, the collection time on the venue clock, lines, combo parts, totals with VAT, escaped guest text', async () => {
  const o = await placeOrder({ allergy_note: 'No <nuts>\nNo sesame' })
  const mail = await send(o.id, 'order_confirmation')
  assert.equal(mail.to, 'bob@guest.test')
  assert.equal(mail.subject, `Order #${o.order_number} confirmed – Zqe Orders`)
  assert.equal(mail.from.email, 'orders@zqe.example')
  // The plain-text part first, then the HTML.
  assert.deepEqual(mail.content.map(c => c.type), ['text/plain', 'text/html'])

  const html = htmlOf(mail)
  assert.match(html, /Thanks &lt;b&gt;Bob&lt;\/b&gt; &amp; Co, we have your order\./)
  assert.ok(!html.includes('<b>Bob</b>'), 'the guest name is escaped')
  assert.ok(!html.includes('&amp;amp;'), 'escaped once, never twice')
  assert.match(html, /Collect at 18:30, Friday 15 May\./)
  assert.match(html, /Come to the &lt;window&gt; on Church Street\./)
  assert.match(html, /Pad thai/)
  assert.match(html, /Chicken, &lt;i&gt;Extra&lt;\/i&gt; spicy/)
  assert.match(html, /Note: No peanuts/)
  assert.match(html, /Lunch deal/)
  assert.match(html, /2 x Jasmine rice/, 'a meal deal part picked twice is counted')
  assert.match(html, /Green curry \(Tofu\)/)
  for (const s of ['£19.00', '£11.50', 'Subtotal', '£30.50', 'Lunch offer (LUNCH)', '-£2.00', 'Bag', '£0.50', 'Tip', 'Total', '£31.00', 'Includes VAT at 20%', '£5.17']) {
    assert.ok(html.includes(s), 'the HTML has ' + s)
  }
  assert.match(html, /Please pay when you collect\./)
  assert.match(html, /Allergy note: No &lt;nuts&gt;/)
  assert.match(html, /View your order/)
  assert.match(html, /\/order\/status\/[0-9a-f-]{36}/)
  // The venue's address from its website details, in the footer.
  assert.match(html, /1 High St, Ware, SG12 9AA/)
  // No confirmation note set: its line is left out, not left empty.
  assert.ok(!/<p[^>]*>\s*<\/p>/.test(html), 'no empty paragraph')

  const text = textOf(mail)
  assert.match(text, /Thanks <b>Bob<\/b> & Co, we have your order\./, 'the text part has the name as typed')
  assert.match(text, /2 x Jasmine rice/)
  assert.match(text, /Includes VAT at 20%/)
  assert.match(text, /Allergy note: No <nuts>/)

  const log = await sql`SELECT template_type, status, recipient, subject, provider FROM email_log WHERE order_id = ${o.id}`
  assert.deepEqual(log.map(r => ({ ...r })), [{
    template_type: 'order_confirmation', status: 'sent', recipient: 'bob@guest.test',
    subject: `Order #${o.order_number} confirmed – Zqe Orders`, provider: 'sendgrid',
  }])
})

test('ASAP and paid online: collect from, the paid line; no allergy note means no allergy line', async () => {
  const o = await placeOrder({ is_asap: true, payment_method: 'stripe', payment_status: 'paid' })
  const html = htmlOf(await send(o.id, 'order_confirmation'))
  assert.match(html, /Collect from 18:30, Friday 15 May\./)
  assert.match(html, /Paid online\./)
  assert.ok(!html.includes('Please pay when you collect'))
  assert.ok(!html.includes('Allergy note'), 'the allergy line with an empty field is left out')
})

test('order ready: an unpaid order asks to pay at the counter, a paid one does not say paid', async () => {
  const unpaid = await placeOrder({ status: 'ready' })
  const mail = await send(unpaid.id, 'order_ready')
  assert.equal(mail.subject, `Order #${unpaid.order_number} is ready – Zqe Orders`)
  const html = htmlOf(mail)
  assert.match(html, /&lt;b&gt;Bob&lt;\/b&gt; &amp; Co, your order is ready to collect\./)
  assert.ok(!html.includes('&amp;amp;'), 'escaped once, never twice')
  assert.match(html, /Please pay when you collect\./)
  assert.match(html, /Come to the &lt;window&gt; on Church Street\./)
  assert.ok(!html.includes('Subtotal'), 'the ready email has no lines')

  const paid = await placeOrder({ status: 'ready', payment_method: 'stripe', payment_status: 'paid' })
  const paidHtml = htmlOf(await send(paid.id, 'order_ready'))
  assert.ok(!paidHtml.includes('Please pay'))
  assert.ok(!paidHtml.includes('Paid online'))

  const log = await sql`SELECT template_type, status FROM email_log WHERE order_id IN (${unpaid.id}, ${paid.id})`
  assert.deepEqual(log.map(r => r.template_type), ['order_ready', 'order_ready'])
})

test('order cancelled: the reason escaped and the refund line; without a refund the line goes', async () => {
  const o = await placeOrder({ status: 'cancelled', payment_method: 'stripe', payment_status: 'refunded', refunded_pence: 3100, cancel_reason: 'We have run out of <rice>.' })
  const mail = await send(o.id, 'order_cancelled')
  assert.equal(mail.subject, `Order #${o.order_number} cancelled – Zqe Orders`)
  const html = htmlOf(mail)
  assert.match(html, /Sorry &lt;b&gt;Bob&lt;\/b&gt; &amp; Co, we can(&#39;|'|&#x27;)t make your order this time\./)
  assert.ok(!html.includes('&amp;amp;'), 'escaped once, never twice')
  assert.match(html, /We have run out of &lt;rice&gt;\./)
  assert.match(html, /We have refunded £31\.00\. It can take a few days to reach your account\./)
  assert.match(textOf(mail), /We have run out of <rice>\./)

  const unpaid = await placeOrder({ status: 'rejected' })
  const plain = htmlOf(await send(unpaid.id, 'order_cancelled'))
  assert.ok(!plain.includes('We have refunded'))
  assert.ok(!plain.includes('Please pay'))

  const [log] = await sql`SELECT template_type, status FROM email_log WHERE order_id = ${o.id}`
  assert.deepEqual({ ...log }, { template_type: 'order_cancelled', status: 'sent' })
})

test("the venue's own design: VAT hidden by the details option, the note from the ordering settings", async () => {
  await ok(owner.put(`/api/orders/settings/${V}`, {
    is_enabled: true, hours: [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, windows: [{ open: '11:00', close: '22:00' }] })),
    lead_time_mins: 15, slot_interval_mins: 15, max_orders_per_slot: 10, max_days_ahead: 2,
    min_order_pence: 0, payment_methods: ['pay_at_venue'],
    collection_instructions: null, confirmation_note: 'Thanks for ordering with us!',
  }))
  const builtIn = KINDS['order.confirmation'].builtIn
  const design = structuredClone(builtIn.design)
  const details = design.blocks.find(b => b.type === 'details')
  details.data.options = { show_vat: false }
  const saved = await ok(owner.put('/api/email-templates/designs', {
    venue_id: V, kind: 'order.confirmation', subject: 'Your order {order_number} at {venue_name}', preheader: builtIn.preheader, design,
  }))
  try {
    const o = await placeOrder()
    const mail = await send(o.id, 'order_confirmation')
    assert.equal(mail.subject, `Your order ${o.order_number} at Zqe Orders`)
    const html = htmlOf(mail)
    assert.ok(!html.includes('Includes VAT'), 'VAT hidden')
    assert.ok(html.includes('£31.00'), 'the total still shows')
    assert.match(html, /Thanks for ordering with us!/)
    assert.ok(!html.includes('Church Street'), 'no collection instructions, no line')
    assert.ok(!textOf(mail).includes('Includes VAT'))
  } finally {
    await ok(owner.delete(`/api/email-templates/designs/${saved.id}`))
  }
})

test('no guest email: skipped with no log row; another tenant cannot send for the order; an unknown type throws', async () => {
  const o = await placeOrder({ guest_email: null })
  const n = sent.length
  assert.deepEqual(await processOrderEmailJob({ data: { orderId: o.id, tenantId: ids.a, type: 'order_confirmation' }, log: () => {} }), { status: 'skipped' })
  const theirs = await placeOrder()
  assert.deepEqual(await processOrderEmailJob({ data: { orderId: theirs.id, tenantId: ids.b, type: 'order_confirmation' }, log: () => {} }), { status: 'skipped' })
  assert.equal(sent.length, n, 'nothing sent')
  const [{ c }] = await sql`SELECT count(*)::int AS c FROM email_log WHERE order_id IN (${o.id}, ${theirs.id})`
  assert.equal(c, 0)
  await assert.rejects(processOrderEmailJob({ data: { orderId: theirs.id, tenantId: ids.a, type: 'order_paid' }, log: () => {} }), /Unknown order email type 'order_paid'/)
})

test('each email goes once per order: a job run again (a worker killed mid-job, the catch-up sweep) sends nothing; a failed one is sent again', async () => {
  const o = await placeOrder()
  await send(o.id, 'order_confirmation')
  const n = sent.length
  assert.deepEqual(await processOrderEmailJob({ data: { orderId: o.id, tenantId: ids.a, type: 'order_confirmation' }, log: () => {} }), { status: 'already_sent' })
  assert.equal(sent.length, n, 'not sent twice')
  // Another type for the same order still goes.
  await sql`UPDATE orders SET status = 'ready' WHERE id = ${o.id}`
  await send(o.id, 'order_ready')
  const logs = await sql`SELECT template_type, status FROM email_log WHERE order_id = ${o.id} ORDER BY created_at`
  assert.deepEqual(logs.map(l => l.template_type + ':' + l.status), ['order_confirmation:sent', 'order_ready:sent'])
  // An email that failed is no reason to skip: the provider refuses it once, then takes it.
  const failing = await placeOrder()
  const fetchBefore = globalThis.fetch
  globalThis.fetch = async (url, opts) => String(url).startsWith('https://api.sendgrid.com/')
    ? new Response('{"errors":[{"message":"busy"}]}', { status: 500 })
    : fetchBefore(url, opts)
  try {
    await assert.rejects(processOrderEmailJob({ data: { orderId: failing.id, tenantId: ids.a, type: 'order_confirmation' }, log: () => {} }))
  } finally {
    globalThis.fetch = fetchBefore
  }
  await send(failing.id, 'order_confirmation')
  const [{ c }] = await sql`SELECT count(*)::int AS c FROM email_log WHERE order_id = ${failing.id} AND status = 'sent'`
  assert.equal(c, 1)
})
