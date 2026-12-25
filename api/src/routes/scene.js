// src/routes/scene.js
//
// The restaurant scene (docs/RESTAURANT_SCENE.md): what a venue's floor drawn
// as pixel art needs to show the venue as it is now. Read only. /api/scene:
//
//   GET /venues/:venueId   the venue's tills, kiosks and kitchen screens
//                          (which are on), its menu screens (Screens view) and
//                          the kitchen's orders now with the last few minutes'
//                          finished ones: numbers and progress only, never a
//                          guest's name or what they ordered
//   GET /venues/:venueId/screens/:id   what a menu screen shows, as the
//                          screen itself is told (screenConfig()), with the
//                          order numbers when one of its boards shows them
//   POST /venues/:venueId/kitchen-link   a 12-hour link to watch the kitchen
//                          screens in frames; it can never bump, whoever asks

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, permissionLevels } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { kitchenLiveToken, readKitchenLiveToken, boardFor } from '../services/kitchenSvc.js'
import { screenConfig } from '../services/screenSvc.js'
import { deviceOrigin } from '../services/platformHost.js'
import { deviceOnline, seenState, SCREEN_ONLINE_MS } from '../../../shared/techBoard.js'

const UUID = z.string().uuid()
// How long a finished order still counts: long enough for its guest to walk out.
const DONE_MINS = 3

const pieces = items => (items || []).filter(i => !i.voided_at)
/** Every station the dish goes through has finished it. */
const made = i => Object.keys(i.route || {}).length > 0 && Object.keys(i.route).every(st => i.done?.[st])

export function sceneOrder(o) {
  const items = pieces(o.items)
  return {
    id: o.id, number: o.number || '', counter: !!o.counter, table: o.table || null, type: o.type_name || null,
    status: o.status, created_at: o.created_at, ready_at: o.ready_at || null,
    dishes: items.length, made: items.filter(made).length,
  }
}

export default async function sceneRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))
  const canWatch = requirePermission('pos_setup', 'view')

  app.get('/venues/:venueId', { preHandler: canWatch }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const levels = await permissionLevels(req, ['screens'])
    const canScreens = permissionAtLeast(levels.screens, 'view')
    return withTenant(req.tenantId, async tx => {
      const devices = await tx`
        SELECT id, kind, name, short_code, secret_hash, last_seen_at FROM pos_devices
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL
           AND kind IN ('terminal', 'kiosk', 'kds')
         ORDER BY kind, created_at`
      const screens = canScreens ? await tx`
        SELECT id, name, short_code, last_seen_at FROM screens
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
         ORDER BY sort_order, created_at` : []
      const orders = await tx`
        SELECT state FROM kds_orders
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
           AND ((status = 'active' AND updated_at > now() - interval '12 hours')
                OR (status IN ('ready', 'collected', 'cancelled') AND updated_at > now() - make_interval(mins => ${DONE_MINS})))
         ORDER BY created_at LIMIT 100`
      return {
        can_screens: canScreens,
        devices: devices.map(d => ({ id: d.id, kind: d.kind, name: d.name, short_code: d.short_code, online: deviceOnline(d) })),
        screens: screens.map(s => ({ id: s.id, name: s.name, short_code: s.short_code, online: seenState(s.last_seen_at, SCREEN_ONLINE_MS) === 'online' })),
        orders: orders.map(r => sceneOrder(r.state)),
        server_time: new Date().toISOString(),
      }
    })
  })

  app.get('/venues/:venueId/screens/:id', { preHandler: requirePermission('screens', 'view') }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const id = UUID.parse(req.params.id)
    const config = await withTenant(req.tenantId, async tx => {
      const [s] = await tx`SELECT 1 FROM screens WHERE id = ${id} AND venue_id = ${venueId} AND tenant_id = ${req.tenantId}`
      if (!s) throw httpError(404, 'Screen not found')
      return screenConfig(tx, req.tenantId, id)
    })
    const orders = config.needs_orders ? await boardFor(req.tenantId, venueId, { clearMins: 120 }) : null
    return { config, orders, server_time: new Date().toISOString() }
  })

  app.post('/venues/:venueId/kitchen-link', { preHandler: canWatch }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const token = await kitchenLiveToken({ tenantId: req.tenantId, venueId, canBump: false, by: req.user?.email || null })
    const { expiresAt } = await readKitchenLiveToken(token)
    return { url: deviceOrigin('kds') + '/?kitchen_live=' + encodeURIComponent(token) + '&watch=1', expires_at: expiresAt }
  })
}
