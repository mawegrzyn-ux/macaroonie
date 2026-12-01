// src/routes/stripe.js
//
// The group's Stripe account (services/stripeConnect.js), used by online
// ordering's Card (Stripe) payment method, booking deposits, gift vouchers
// sold on the website and Store tech's Stripe card machines in connect mode.
// Linked with Stripe Connect (migration 215), or, when a platform admin set
// the group to its own Stripe account (tenants.stripe_mode 'own', migration
// 332, the Platform page), the group's own keys.
//
//   GET    /api/stripe            what Stripe last said: stripeView() (view on
//                                 Ordering setup, Store tech or Gift vouchers)
//   POST   /api/stripe/refresh    ask Stripe again, register the site's
//                                 addresses for Apple Pay / Google Pay
//   POST   /api/stripe/connect    { return_url } -> { url }: Stripe's sign-up
//                                 page (Connect only)
//   DELETE /api/stripe            unlink the connected account here (the
//                                 account itself stays at Stripe)
//   PUT    /api/stripe/own        { secret, publishable }: the group's own
//                                 account's keys (own mode only), checked with
//                                 Stripe, a webhook endpoint made on it;
//                                 answers stripeView() (hints only)
//   DELETE /api/stripe/own        remove them (and their endpoint)
//   Changes: owner / admin with Manage on Ordering setup, Till setup or Gift
//   vouchers (a group that sells only vouchers never opens Ordering setup).
//
//   GET    /api/platform/stripe   the platform's keys: where each comes from
//                                 and its last four (platform admins)
//   PUT    /api/platform/stripe   { secret?, publishable?, webhook? }: save
//                                 (the secret key is checked with Stripe),
//                                 null removes, left out keeps
//   The group's mode itself: PUT /api/platform/tenants/:id/stripe-mode
//   (routes/platform.js, platform admins).

import { z } from 'zod'
import { requireAuth, requireRole, requireAnyPermission, requirePlatformAdmin } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { whoDid } from '../middleware/sharedDevice.js'
import {
  tenantStripe, stripeView, refreshAccount, onboardingLink, forgetAccount, safeReturnUrl,
  platformKeysInfo, savePlatformKeys, saveOwnKeys, removeOwnKeys,
} from '../services/stripeConnect.js'

const MODULES = ['web_ordering_setup', 'pos_setup', 'vouchers']
const PERM = {
  view:   requireAnyPermission(MODULES, 'view'),
  manage: [requireRole('admin', 'owner'), requireAnyPermission(MODULES, 'manage')],
}

const ConnectBody = z.object({ return_url: z.string().url().max(500) })
const KeysBody = z.object({
  secret:      z.string().trim().max(300).nullable().optional(),
  publishable: z.string().trim().max(300).nullable().optional(),
  webhook:     z.string().trim().max(300).nullable().optional(),
})
const OwnKeysBody = z.object({
  secret:      z.string().trim().min(1, 'Type the secret key').max(300),
  publishable: z.string().trim().min(1, 'Type the publishable key').max(300),
})

// Who did it: the person switched in on a shared device, else the account (whoDid()).
const byOf = req => whoDid(req)

export default async function stripeRoutes(app) {
  app.get('/api/stripe', { preHandler: [requireAuth, PERM.view] }, async (req) =>
    stripeView(await tenantStripe(req.tenantId)))

  app.post('/api/stripe/refresh', {
    preHandler: [requireAuth, PERM.view],
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async (req) => refreshAccount(req.tenantId))

  app.post('/api/stripe/connect', {
    preHandler: [requireAuth, ...PERM.manage],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (req) => {
    const { return_url } = ConnectBody.parse(req.body)
    const back = safeReturnUrl(return_url)
    if (!back) throw httpError(400, 'Stripe can only send you back to this admin')
    const join = (u, flag) => { const x = new URL(u); x.searchParams.set('stripe', flag); return x.toString() }
    const link = await onboardingLink(req.tenantId, {
      email: req.user?.email || null,
      returnUrl: join(back, 'return'),
      refreshUrl: join(back, 'refresh'),
    })
    req.log.info({ tenant: req.tenantId, by: req.user?.email }, 'Stripe sign-up link made')
    return link
  })

  app.delete('/api/stripe', { preHandler: [requireAuth, ...PERM.manage] }, async (req) => {
    req.log.info({ tenant: req.tenantId, by: req.user?.email }, 'Stripe account unlinked')
    return forgetAccount(req.tenantId)
  })

  // The group's own Stripe account (own mode, migration 332).
  app.put('/api/stripe/own', {
    preHandler: [requireAuth, ...PERM.manage],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (req) => {
    const body = OwnKeysBody.parse(req.body || {})
    return saveOwnKeys(req.tenantId, body, { by: byOf(req), log: req.log })
  })

  app.delete('/api/stripe/own', { preHandler: [requireAuth, ...PERM.manage] }, async (req) =>
    removeOwnKeys(req.tenantId, { by: byOf(req), log: req.log }))

  const admin = { preHandler: [requireAuth, requirePlatformAdmin] }
  app.get('/api/platform/stripe', admin, async () => platformKeysInfo())
  app.put('/api/platform/stripe', {
    ...admin,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (req) => {
    const body = KeysBody.parse(req.body)
    const values = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === '' ? undefined : v]).filter(([, v]) => v !== undefined))
    return savePlatformKeys(values, req.user?.email)
  })
}
