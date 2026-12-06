// src/routes/businessDetails.js
//
// Settings > Your business (migration 337, docs/BUSINESS_NAMES.md), mounted
// at /api/business-details: the group's Legal business name, privacy
// contact email, company number and registered office, and its newsletter
// sentence. One row per group in tenant_business_details, made on the first
// save. Settings module: reading needs View, saving Manage.
//
//   GET /   -> { details, inputs, names }
//              details: the five fields as saved (null when empty or never
//                saved), updated_by, updated_at
//              inputs:  { account_name, brand_name } the names come from
//              names:   the names rule's answer (shared/businessNames.js
//                businessNames()): account, brand, website, legal, values,
//                newsletter { text, own, filled }
//   PUT /   { legal_name, privacy_email, company_number, registered_office,
//             newsletter_text }  the whole card (rule 13: every field, null
//             or '' for empty) -> as GET
//             400 code <field>: a detail over its DETAIL_MAX, in words
//               (lengthProblem(), counted once trimmed)
//             400 code privacy_email: not an email address
//             400 code newsletter_text, problems: [words]: a misspelt
//               placeholder or over NEWSLETTER_MAX (wordingProblems())
//             Every limit is refused in words, never cut short; Zod's own
//             bound (RUNAWAY) only stops a runaway body.
//
// The names are read through the website area's loader
// (services/businessNamesSvc.js), the one reader of them on the server.

import { z } from 'zod'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { whoDid } from '../middleware/sharedDevice.js'
import { withTenant } from '../config/db.js'
import { loadBusinessNames } from '../services/businessNamesSvc.js'
import { wordingProblems, lengthProblem, cleanWording, NEWSLETTER_MAX } from '../../../shared/businessNames.js'

export const DETAIL_MAX = { legal_name: 200, privacy_email: 254, company_number: 40, registered_office: 400 }
const DETAIL_WHAT = {
  legal_name: 'The legal business name', privacy_email: 'The privacy contact email',
  company_number: 'The company number', registered_office: 'The registered office',
}

// Each field's own limit is checked in words below, once trimmed; this bound
// only stops a runaway body.
const RUNAWAY = 10000
const field = z.string().max(RUNAWAY).nullable()
const Body = z.object({
  legal_name:        field,
  privacy_email:     field,
  company_number:    field,
  registered_office: field,
  newsletter_text:   field,
})
const Email = z.string().email()

function view(n) {
  const { details, inputs, ...names } = n
  return { details, inputs, names }
}

export default async function businessDetailsRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/', { preHandler: requirePermission('settings', 'view') }, async req => {
    const n = await withTenant(req.tenantId, tx => loadBusinessNames(tx, req.tenantId))
    if (!n) throw httpError(404, 'This group no longer exists.')
    return view(n)
  })

  app.put('/', { preHandler: requirePermission('settings', 'manage') }, async (req, reply) => {
    const b = Body.parse(req.body)
    const v = {
      legal_name: cleanWording(b.legal_name),
      privacy_email: cleanWording(b.privacy_email),
      company_number: cleanWording(b.company_number),
      registered_office: cleanWording(b.registered_office),
      newsletter_text: cleanWording(b.newsletter_text),
    }
    for (const f of Object.keys(DETAIL_MAX)) {
      const long = lengthProblem(v[f], DETAIL_MAX[f], DETAIL_WHAT[f])
      if (long) throw httpError(400, long, { code: f })
    }
    if (v.privacy_email && !Email.safeParse(v.privacy_email).success) {
      throw httpError(400, 'The privacy contact email "' + v.privacy_email + '" isn\'t an email address. Check it and save again.', { code: 'privacy_email' })
    }
    const problems = wordingProblems(v.newsletter_text, { max: NEWSLETTER_MAX, what: 'The newsletter sentence' })
    if (problems.length) {
      throw httpError(400, problems.join(' And: '), { code: 'newsletter_text', problems })
    }
    const who = whoDid(req)
    const n = await withTenant(req.tenantId, async tx => {
      await tx`
        INSERT INTO tenant_business_details
          (tenant_id, legal_name, privacy_email, company_number, registered_office, newsletter_text, updated_by, updated_at)
        VALUES (${req.tenantId}, ${v.legal_name}, ${v.privacy_email}, ${v.company_number}, ${v.registered_office},
                ${v.newsletter_text}, ${who}, now())
        ON CONFLICT (tenant_id) DO UPDATE SET
          legal_name = EXCLUDED.legal_name, privacy_email = EXCLUDED.privacy_email,
          company_number = EXCLUDED.company_number, registered_office = EXCLUDED.registered_office,
          newsletter_text = EXCLUDED.newsletter_text, updated_by = EXCLUDED.updated_by, updated_at = now()
      `
      return loadBusinessNames(tx, req.tenantId)
    })
    return reply.send(view(n))
  })
}
