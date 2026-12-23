// src/routes/officeLook.js
//
// The office's look for the whole group (migration 401, docs/OFFICE_UI.md 9),
// mounted at /api/office-look. It is read with GET /api/me (office_look), as
// every page needs it.
//
//   PUT /   { colour, rail } -> { colour, rail }
//           colour: '#rrggbb', or null for the standard one
//           rail:   'colour' (the menu down the left takes the colour) or 'dark'

import { z } from 'zod'
import { sql } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'

const Look = z.object({
  colour: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, 'A colour is # and six characters, such as #630812').nullable(),
  rail:   z.enum(['colour', 'dark']),
})

export default async function officeLookRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.put('/', { preHandler: requirePermission('settings', 'manage') }, async req => {
    const { colour, rail } = Look.parse(req.body)
    // tenants is the platform's own table: the row is the caller's group, by id.
    const [row] = await sql`
      UPDATE tenants SET office_colour = ${colour}, office_rail = ${rail}, updated_at = now()
       WHERE id = ${req.tenantId} RETURNING office_colour AS colour, office_rail AS rail`
    return row
  })
}
