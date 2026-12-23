// A stand-in for Stripe's API with Connect, in the shapes
// services/stripeConnect.js, paymentGateways/stripe.js and
// cardMachines/stripe.js expect: the platform's key ('sk_test_platform'),
// connected accounts made and checked by the platform, account links,
// payment method domains, PaymentIntents and refunds on a connected account
// (the Stripe-Account header), and Terminal locations, readers and a test
// card on one. The tests move payments along with the helpers it returns.
//
// A group's own Stripe account (own mode, migration 332): addOwnAccount()
// makes one with its own secret key. A call with that key (and no
// Stripe-Account header: an own key can't act for another account) is on
// that account: GET /v1/account answers it, webhook endpoints are made and
// deleted on it (POST /v1/webhook_endpoints answers a signing secret;
// `webhooks: false` stands for a restricted key without that permission, a
// 403), and its PaymentIntents, refunds and domains live there. Any other
// key is a 401.
//
// As Stripe: test and live are apart. A PaymentIntent is made in the mode of
// the key that made it (livemode; PLATFORM_KEY is a test key) and a
// key of the other mode doesn't find it (404), nor a webhook endpoint. One
// account can have several keys (addOwnAccount({ account }) adds a live key
// to a test account), a key can be rolled (rollOwnKey(): the old one is a
// 401 from then on), and a publishable key reads a PaymentIntent of its own
// account and mode with its client secret (as Stripe.js does), nothing else.
// The platform has a live key too (PLATFORM_LIVE_KEY), for a platform that
// swaps its test keys for live ones: its calls are then in live mode.
// As Stripe, an online PaymentIntent under the least charge (30p in pounds)
// is refused (amount_too_small); st.failNextIntent = true makes the next
// PaymentIntent fail once with a 500.
//
// Card holds (bookings wave 4): customers (POST /v1/customers), SetupIntents
// (create, read, cancel; succeedSetup() stands for the guest's card saved,
// with a payment method on the customer) and off-session PaymentIntents
// (customer, payment_method, off_session, confirm: charged at once).
// st.offSessionNext = 'requires_action' | 'decline' | 'timeout' |
// 'processing' makes the next one (timeout: charged, but answered with a
// 500; the same idempotency key answers it later) need the cardholder (Stripe's authentication_required, a 402 with the
// PaymentIntent left in requires_action) or be declined (card_declined).
import http from 'node:http'

export const PLATFORM_KEY = 'sk_test_platform_key_1234'
export const PLATFORM_LIVE_KEY = 'sk_live_platform_key_1234'

export async function startFakeStripe({ port = 0 } = {}) {
  const calls = []
  const st = { accounts: {}, pis: {}, refunds: [], domains: [], links: [], locations: {}, readers: {}, idem: {}, n: 0, own: {}, ownAccounts: {}, pks: {}, endpoints: {}, customers: {}, sis: {}, offSessionNext: null }
  // The guest's card saved on a SetupIntent: a payment method on its customer.
  const saveCard = si => {
    si.status = 'succeeded'
    si.payment_method = si.payment_method || 'pm_card_' + (++st.n)
    if (si.customer && st.customers[si.customer]) st.customers[si.customer].payment_methods.push(si.payment_method)
  }
  const liveKey = key => /_live_/.test(key || '')

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(body === undefined ? '' : JSON.stringify(body))
  }
  const formPairs = text => text.split('&').filter(Boolean).map(part => {
    const [k, v = ''] = part.split('=').map(x => decodeURIComponent(x.replace(/\+/g, ' ')))
    return [k, v]
  })
  const formParse = text => Object.fromEntries(formPairs(text))

  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', c => { raw += c })
    req.on('end', () => {
      const url = new URL(req.url, 'http://x')
      const p = url.pathname
      const acct = req.headers['stripe-account'] || null
      calls.push({ method: req.method, path: p, account: acct, auth: req.headers.authorization || '', body: raw, idem: req.headers['idempotency-key'] || null })
      // Test controls (the browser checks' Stripe.js stand-in pays through these).
      let t
      if ((t = /^\/__test\/(succeed|decline|enable)\/([^/]+)$/.exec(p))) {
        if (t[1] === 'enable' && st.accounts[t[2]]) Object.assign(st.accounts[t[2]], { charges_enabled: true, details_submitted: true, business_profile: { name: 'Zqx Thai Ltd' } })
        else if (t[1] === 'succeed' && st.pis[t[2]]) st.pis[t[2]].status = 'succeeded'
        else if (t[1] === 'succeed' && st.sis[t[2]]) saveCard(st.sis[t[2]])
        else if (t[1] === 'decline' && st.pis[t[2]]) st.pis[t[2]].last_payment_error = { message: 'Your card was declined.' }
        else return send(res, 404, { error: 'unknown' })
        return send(res, 200, { ok: true })
      }
      const auth = req.headers.authorization || ''
      // A publishable key reads a PaymentIntent of its own account and mode with its client secret, nothing else.
      const pk = st.pks[auth.replace(/^Bearer /, '')] || null
      if (pk) {
        const pm = /^\/v1\/(?:payment|setup)_intents\/([^/]+)$/.exec(p)
        if (!pm || req.method !== 'GET') return send(res, 401, { error: { message: 'This API call cannot be made with a publishable API key' } })
        const pi = st.pis[pm[1]] || st.sis[pm[1]]
        if (!pi || pi.account !== pk.account || pi.livemode !== pk.live || url.searchParams.get('client_secret') !== pi.client_secret) {
          return send(res, 404, { error: { message: 'No such payment_intent: \'' + pm[1] + '\'' } })
        }
        return send(res, 200, { id: pi.id, object: 'payment_intent', status: pi.status, amount: pi.amount, currency: pi.currency, livemode: pi.livemode, client_secret: pi.client_secret })
      }
      const own = Object.values(st.own).find(o => auth === 'Bearer ' + o.secret) || null
      const platform = auth === 'Bearer ' + PLATFORM_KEY || auth === 'Bearer ' + PLATFORM_LIVE_KEY
      if (!platform && !own) return send(res, 401, { error: { message: 'Invalid API Key provided' } })
      // The key's mode: test and live never see each other's objects.
      const live = liveKey(own ? own.secret : auth)
      // An account's own key acts on that account only (Stripe-Account is for Connect platforms).
      if (own && acct) return send(res, 403, { error: { message: 'Only Stripe Connect platforms can work with other accounts' } })
      const f = formParse(raw)
      const idem = req.headers['idempotency-key']
      if (idem && st.idem[idem]) return send(res, 200, st.idem[idem])
      const keep = body => { if (idem) st.idem[idem] = body; return body }
      if (acct && !st.accounts[acct]) return send(res, 403, { error: { message: 'The provided key does not have access to account ' + acct } })
      // The account the call is on: the connected one in the header, or the own key's.
      const on = own ? own.account.id : acct
      let m

      if (p === '/v1/account') return send(res, 200, own ? own.account : { id: 'acct_platform', object: 'account' })
      if (p === '/v1/webhook_endpoints' && req.method === 'POST') {
        if (!own) return send(res, 400, { error: { message: 'This stand-in makes endpoints on own accounts only' } })
        if (own.webhooks === false) return send(res, 403, { error: { message: 'The provided key does not have the required permissions for this endpoint' } })
        const id = 'we_' + (++st.n)
        const events = formPairs(raw).filter(([k]) => k === 'enabled_events[]').map(([, v]) => v)
        st.endpoints[id] = {
          id, object: 'webhook_endpoint', url: f.url, enabled_events: events, api_version: f.api_version || null,
          description: f.description || null, metadata: { tenant_id: f['metadata[tenant_id]'] || null },
          status: 'enabled', account: on, livemode: live, secret: 'whsec_own_' + id + '_' + Math.random().toString(36).slice(2, 10),
        }
        return send(res, 200, st.endpoints[id])
      }
      if ((m = /^\/v1\/webhook_endpoints\/([^/]+)$/.exec(p)) && req.method === 'DELETE') {
        const ep = st.endpoints[m[1]]
        if (!ep || ep.account !== on || ep.livemode !== live) return send(res, 404, { error: { message: 'No such webhook endpoint' } })
        delete st.endpoints[m[1]]
        return send(res, 200, { id: m[1], object: 'webhook_endpoint', deleted: true })
      }
      if (p === '/v1/accounts' && req.method === 'POST') {
        const id = 'acct_' + (++st.n)
        st.accounts[id] = {
          id, object: 'account', type: f.type, country: f.country, email: f.email || null,
          business_profile: { name: f['business_profile[name]'] || null }, metadata: { tenant_id: f['metadata[tenant_id]'] },
          charges_enabled: false, details_submitted: false,
        }
        return send(res, 200, keep(st.accounts[id]))
      }
      if ((m = /^\/v1\/accounts\/([^/]+)$/.exec(p))) {
        return st.accounts[m[1]] ? send(res, 200, st.accounts[m[1]]) : send(res, 404, { error: { message: 'No such account' } })
      }
      if (p === '/v1/account_links') {
        if (!st.accounts[f.account]) return send(res, 400, { error: { message: 'No such account' } })
        st.links.push(f)
        return send(res, 200, { object: 'account_link', url: 'https://connect.stripe.test/setup/' + f.account, expires_at: Math.floor(Date.now() / 1000) + 300 })
      }
      if (p === '/v1/payment_method_domains') {
        if (!on) return send(res, 400, { error: { message: 'Needs an account' } })
        const d = { id: 'pmd_' + (++st.n), domain_name: f.domain_name, account: on, enabled: true }
        st.domains.push(d)
        return send(res, 200, d)
      }

      // Customers and SetupIntents (card holds) live on the account the call is on.
      if (p === '/v1/customers' && req.method === 'POST') {
        const id = 'cus_' + (++st.n)
        st.customers[id] = { id, object: 'customer', account: on, livemode: live, email: f.email || null, name: f.name || null, payment_methods: [],
          metadata: Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith('metadata[')).map(([k, v]) => [k.slice(9, -1), v])) }
        return send(res, 200, keep(st.customers[id]))
      }
      if (p === '/v1/setup_intents' && req.method === 'POST') {
        if (f.customer && (!st.customers[f.customer] || st.customers[f.customer].account !== on || st.customers[f.customer].livemode !== live)) {
          return send(res, 400, { error: { message: 'No such customer: \'' + f.customer + '\'' } })
        }
        const id = 'seti_' + (++st.n)
        st.sis[id] = {
          id, object: 'setup_intent', account: on, livemode: live, status: 'requires_payment_method', client_secret: id + '_secret_' + st.n,
          customer: f.customer || null, usage: f.usage || null, payment_method: null, last_setup_error: null,
          automatic: f['automatic_payment_methods[enabled]'] === 'true', allow_redirects: f['automatic_payment_methods[allow_redirects]'] || null,
          description: f.description || null, metadata: Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith('metadata[')).map(([k, v]) => [k.slice(9, -1), v])),
        }
        return send(res, 200, keep(st.sis[id]))
      }
      if ((m = /^\/v1\/setup_intents\/([^/]+)\/cancel$/.exec(p))) {
        const si = st.sis[m[1]]
        if (!si || si.account !== on || si.livemode !== live) return send(res, 404, { error: { message: 'No such setupintent' } })
        if (si.status !== 'succeeded') si.status = 'canceled'
        return send(res, 200, si)
      }
      if ((m = /^\/v1\/setup_intents\/([^/]+)$/.exec(p))) {
        const si = st.sis[m[1]]
        if (!si || si.account !== on || si.livemode !== live) return send(res, 404, { error: { message: 'No such setupintent' } })
        return send(res, 200, si)
      }

      // PaymentIntents and refunds live on the account the call is on.
      if (p === '/v1/payment_intents' && req.method === 'POST' && f.off_session === 'true') {
        // An off-session charge to a saved card (a no-show fee): confirmed at once.
        const cus = st.customers[f.customer]
        if (!cus || cus.account !== on || cus.livemode !== live) return send(res, 400, { error: { message: 'No such customer: \'' + f.customer + '\'' } })
        if (!cus.payment_methods.includes(f.payment_method)) return send(res, 400, { error: { message: 'The payment method isn\'t attached to this customer' } })
        const id = 'pi_' + (++st.n)
        const pi = {
          id, object: 'payment_intent', account: on, livemode: live, status: 'succeeded', client_secret: id + '_secret_' + st.n,
          amount: Number(f.amount), currency: f.currency, customer: f.customer, payment_method: f.payment_method, off_session: true,
          description: f.description || null, metadata: Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith('metadata[')).map(([k, v]) => [k.slice(9, -1), v])),
          last_payment_error: null, latest_charge: 'ch_' + id, application_fee_amount: null,
        }
        st.pis[id] = pi
        const next = st.offSessionNext
        st.offSessionNext = null
        if (next === 'requires_action') {
          pi.status = 'requires_action'
          pi.last_payment_error = { code: 'authentication_required', message: 'This payment needs the cardholder to authenticate it.' }
          return send(res, 402, keep({ error: { type: 'card_error', code: 'authentication_required', message: 'This payment needs the cardholder to authenticate it.', payment_intent: pi } }))
        }
        // The charge made, but the answer lost (a timeout or Stripe's 5xx): the same key later answers it.
        if (next === 'timeout') { keep(pi); return send(res, 500, { error: { message: 'Something went wrong on Stripe\'s end' } }) }
        if (next === 'processing') { pi.status = 'processing'; return send(res, 200, keep(pi)) }
        if (next === 'decline') {
          pi.status = 'requires_payment_method'
          pi.last_payment_error = { code: 'card_declined', message: 'Your card was declined.' }
          return send(res, 402, keep({ error: { type: 'card_error', code: 'card_declined', message: 'Your card was declined.', payment_intent: pi } }))
        }
        return send(res, 200, keep(pi))
      }
      if (p === '/v1/payment_intents' && req.method === 'POST') {
        // st.failNextIntent: the next one fails as Stripe having a problem (a 500, once).
        if (st.failNextIntent) { st.failNextIntent = false; return send(res, 500, { error: { message: 'Something went wrong on Stripe\'s end' } }) }
        // As Stripe: an online payment under the currency's least charge (30p in pounds, 50 otherwise) is refused.
        const least = String(f.currency || '').toLowerCase() === 'gbp' ? 30 : 50
        if (f['automatic_payment_methods[enabled]'] === 'true' && Number(f.amount) < least) {
          return send(res, 400, { error: { code: 'amount_too_small', message: 'Amount must be at least ' + (least === 30 ? '\u00a30.30 gbp' : '0.50 ' + f.currency) } })
        }
        const id = 'pi_' + (++st.n)
        st.pis[id] = {
          id, object: 'payment_intent', account: on, livemode: live, status: 'requires_payment_method', client_secret: id + '_secret_' + st.n,
          amount: Number(f.amount), currency: f.currency, application_fee_amount: f.application_fee_amount ? Number(f.application_fee_amount) : null,
          automatic: f['automatic_payment_methods[enabled]'] === 'true', allow_redirects: f['automatic_payment_methods[allow_redirects]'] || null,
          receipt_email: f.receipt_email || null, payment_method_types: f['payment_method_types[]'] ? [f['payment_method_types[]']] : ['card'],
          description: f.description || null, metadata: Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith('metadata[')).map(([k, v]) => [k.slice(9, -1), v])),
          last_payment_error: null, latest_charge: null,
        }
        // Stripe takes an application fee only through Connect.
        if (own && f.application_fee_amount) {
          delete st.pis[id]
          return send(res, 400, { error: { message: 'application_fee_amount can only be used with Stripe Connect' } })
        }
        return send(res, 200, keep(st.pis[id]))
      }
      if ((m = /^\/v1\/payment_intents\/([^/]+)\/cancel$/.exec(p))) {
        const pi = st.pis[m[1]]
        if (!pi || pi.account !== on || pi.livemode !== live) return send(res, 404, { error: { message: 'No such payment_intent' } })
        if (pi.status !== 'succeeded') pi.status = 'canceled'
        return send(res, 200, pi)
      }
      if ((m = /^\/v1\/payment_intents\/([^/]+)$/.exec(p))) {
        const pi = st.pis[m[1]]
        if (!pi || pi.account !== on || pi.livemode !== live) return send(res, 404, { error: { message: 'No such payment_intent' } })
        return send(res, 200, pi)
      }
      if (p === '/v1/refunds') {
        const pi = st.pis[f.payment_intent]
        if (!pi || pi.account !== on || pi.livemode !== live) return send(res, 404, { error: { message: 'No such payment_intent' + (pi && pi.account === on ? ': a similar object exists in ' + (pi.livemode ? 'live' : 'test') + ' mode, but a ' + (live ? 'live' : 'test') + ' mode key was used to make this request' : '') } })
        if (own && f.refund_application_fee) return send(res, 400, { error: { message: 'refund_application_fee can only be used with Stripe Connect' } })
        const r = { id: 're_' + (++st.n), status: 'succeeded', amount: f.amount ? Number(f.amount) : pi.amount, payment_intent: pi.id, account: on, refund_application_fee: f.refund_application_fee === 'true' }
        st.refunds.push(r)
        return send(res, 200, keep(r))
      }

      // Terminal on the account the call is on.
      if (p === '/v1/terminal/locations' && req.method === 'GET') return send(res, 200, { data: Object.values(st.locations).filter(l => l.account === on) })
      if (p === '/v1/terminal/locations' && req.method === 'POST') {
        if (!f['address[line1]'] || !f['address[postal_code]']) return send(res, 400, { error: { message: 'Missing address' } })
        const id = 'tml_' + (++st.n)
        st.locations[id] = { id, display_name: f.display_name, account: on, address: { line1: f['address[line1]'], city: f['address[city]'], postal_code: f['address[postal_code]'], country: f['address[country]'] } }
        return send(res, 200, st.locations[id])
      }
      if (p === '/v1/terminal/readers' && req.method === 'GET') return send(res, 200, { data: Object.values(st.readers).filter(r => r.account === on) })
      if (p === '/v1/terminal/readers' && req.method === 'POST') {
        if (f.registration_code !== 'simulated-wpe') return send(res, 400, { error: { message: 'Invalid registration code' } })
        if (!st.locations[f.location] || st.locations[f.location].account !== on) return send(res, 400, { error: { message: 'No such location' } })
        const id = 'tmr_' + (++st.n)
        st.readers[id] = { id, account: on, label: f.label, status: 'online', device_type: 'simulated_wisepos_e', serial_number: 'SIM-' + id, location: f.location, action: null }
        return send(res, 200, st.readers[id])
      }
      if ((m = /^\/v1\/terminal\/readers\/([^/]+)\/process_payment_intent$/.exec(p))) {
        const r = st.readers[m[1]]
        if (!r || r.account !== on) return send(res, 404, { error: { message: 'No such reader' } })
        r.action = { type: 'process_payment_intent', status: 'in_progress', process_payment_intent: { payment_intent: f.payment_intent } }
        return send(res, 200, keep(r))
      }
      if ((m = /^\/v1\/terminal\/readers\/([^/]+)$/.exec(p))) {
        const r = st.readers[m[1]]
        return r && r.account === on ? send(res, 200, r) : send(res, 404, { error: { message: 'No such reader' } })
      }
      if ((m = /^\/v1\/test_helpers\/terminal\/readers\/([^/]+)\/present_payment_method$/.exec(p))) {
        const r = st.readers[m[1]]
        const pi = st.pis[r?.action?.process_payment_intent?.payment_intent]
        if (!pi || r.account !== on) return send(res, 400, { error: { message: 'No action' } })
        r.action = { ...r.action, status: 'succeeded' }
        pi.status = 'succeeded'
        pi.latest_charge = { id: 'ch_' + pi.id, payment_method_details: { card_present: { brand: 'visa', last4: '4242' } } }
        return send(res, 200, r)
      }
      return send(res, 404, { error: { message: 'Unknown ' + p } })
    })
  })
  await new Promise(r => server.listen(port, '127.0.0.1', r))
  const base = 'http://127.0.0.1:' + server.address().port

  return {
    base, calls, st,
    /** Stripe finished the group's sign-up. */
    enable(id) { Object.assign(st.accounts[id], { charges_enabled: true, details_submitted: true, business_profile: { name: 'Zqx Thai Ltd' } }) },
    /**
     * A Stripe account of a group's own, not linked to the platform: its secret
     * key opens it (webhooks: false, a restricted key that can't make webhook
     * endpoints). Returns { id, secret, publishable }.
     */
    addOwnAccount({ secret, publishable, name = 'Zqx Own Ltd', webhooks = true, charges_enabled = true, account = null } = {}) {
      // `account`: another key (a live one beside a test one) for an account made before.
      const id = account || 'acct_own' + (++st.n)
      const mode = /_live_/.test(secret || '') ? 'live' : 'test'
      const n = ++st.n
      const s = secret || 'sk_' + mode + '_own' + n + 'abcdefgh'
      const pub = publishable || 'pk_' + mode + '_own' + n + 'abcdefgh'
      st.ownAccounts[id] = st.ownAccounts[id] || { id, object: 'account', business_profile: { name }, charges_enabled, details_submitted: true, email: null, default_currency: 'gbp' }
      st.own[s] = { secret: s, webhooks, account: st.ownAccounts[id] }
      st.pks[pub] = { account: id, live: mode === 'live' }
      return { id, secret: s, publishable: pub }
    },
    /** The account's secret key rolled in its Stripe dashboard (expiring now): the old key is refused from here on. Returns the new key. */
    rollOwnKey(secret) {
      const o = st.own[secret]
      delete st.own[secret]
      const s = secret.replace(/^((?:sk|rk)_(?:test|live)_).*$/, '$1') + 'rolled' + (++st.n) + 'abcdefgh'
      st.own[s] = { ...o, secret: s }
      return s
    },
    /** Endpoints on an account (and mode). */
    endpointsOn(account, live = null) { return Object.values(st.endpoints).filter(e => e.account === account && (live === null || e.livemode === live)) },
    /** The guest's card went through (as Stripe.js confirmPayment would). */
    succeed(id) { st.pis[id].status = 'succeeded' },
    /** The guest's card saved on a SetupIntent (as Stripe.js confirmSetup would). */
    succeedSetup(id) { saveCard(st.sis[id]) },
    lastSi() { return Object.values(st.sis).at(-1) },
    decline(id) { st.pis[id].last_payment_error = { message: 'Your card was declined.' } },
    lastPi() { return Object.values(st.pis).at(-1) },
    close: () => new Promise(r => server.close(r)),
  }
}
