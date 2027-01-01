// src/routes/customers.js
//
// Customer profile management + GDPR endpoints.
//
// Routes:
//   GET  /customers                  search / list recent
//   GET  /customers/:id              detail + booking history
//   PATCH /customers/:id             update name / phone / notes
//   POST /customers/:id/anonymise    GDPR right to erasure (anonymises, never deletes;
//                                    also their loyalty memberships and their own
//                                    details on gift vouchers, by their emails)
//   GET  /customers/:id/export       GDPR data export (JSON download)
//   DELETE /customers/:id            delete for good (owners; test and demo data):
//                                    the row goes, their bookings, online orders and
//                                    loyalty membership stay without the link
//                                    (ON DELETE SET NULL), keeping the guest's details
//                                    written on them. For a real guest's erasure use
//                                    anonymise.
//
// upsertCustomer() is exported and called from bookings.js on every
// booking confirm so the customer DB grows automatically.

import { z } from 'zod'
import { withTenant, sql } from '../config/db.js'
import { atPracticeLocation } from '../services/practice.js'
import { requireAuth, requirePermission, requireRole } from '../middleware/auth.js'
import { eraseFromAi, lockErasing, phoneKeysOf, emailsOf, customerWhatsApp } from '../ai/erase.js'
import { forgetPersonalFiles, removeStored } from '../reports/fileErasure.js'
import { CustomInput, customValues, writeCustom, loadDefinitions } from '../services/customFields.js'
import { importColumns, importValues } from '../../../shared/customFields.js'
import { phoneKey, phoneSearch } from '../../../shared/phone.js'
import { addressLine } from '../../../shared/delivery.js'

// Customers permission: view reads (including the booking screens' guest
// search), manage changes, anonymise and export.
const PERM = {
  view:   requirePermission('customers', 'view'),
  manage: requirePermission('customers', 'manage'),
}

function httpError(code, msg) {
  const e = new Error(msg)
  e.statusCode = code
  return e
}

// ── Shared helper — call from inside an existing withTenant transaction ────────
// Upserts a customer by email (case-insensitive).
// Returns the customer UUID, or null when there is no email (a booking with
// no email makes no customer).
// Public (areas.json): bookings, online orders, loyalty and gift vouchers
// (a website buyer, docs/VOUCHERS.md D26) make their guests customers here.
//   phone      a number sets it; none (undefined, null or empty) keeps the one
//              on file: a guest who gave no number this time hasn't taken it back
//   marketing  true: the guest's own newsletter tick, recorded with `source`
//              (where they gave it) unless they had opted in already. Not
//              ticking is never an unsubscribe (ordering.md).
export async function upsertCustomer(tx, tenantId, { name, email, phone, marketing = false, source = null }) {
  if (!email || await atPracticeLocation(tenantId)) return null

  const [existing] = await tx`
    SELECT id FROM customers
     WHERE tenant_id     = ${tenantId}
       AND lower(email)  = lower(${email})
       AND is_anonymised = false
  `

  let id
  if (existing) {
    await tx`
      UPDATE customers
         SET name       = ${name},
             phone      = COALESCE(${phone || null}, phone),
             updated_at = now()
       WHERE id = ${existing.id}
    `
    id = existing.id
  } else {
    const [created] = await tx`
      INSERT INTO customers (tenant_id, name, email, phone)
      VALUES (${tenantId}, ${name}, ${email}, ${phone || null})
      RETURNING id
    `
    id = created.id
  }
  if (marketing) {
    await tx`
      UPDATE customers
         SET marketing_opt_in_at = CASE WHEN marketing_opt_in THEN marketing_opt_in_at ELSE now() END,
             marketing_opt_in_source = CASE WHEN marketing_opt_in THEN marketing_opt_in_source ELSE ${source} END,
             marketing_opt_in = true, updated_at = now()
       WHERE id = ${id} AND tenant_id = ${tenantId}
    `
  }
  return id
}

// ── The customer a staff booking is linked to (BK2 R8) ─────────────────────────
// Public (areas.json): the staff booking routes (POST /bookings,
// /admin-override, PATCH /:id/guest). Returns a customer id or null.
//   email, no relink   upsertCustomer(): found or made by email, its name
//                      refreshed; a booking with no phone keeps the stored one
//   email, relink      the customer with that email linked and left unchanged
//                      (the booking's name may be TBC or Walk In); none: made
//   an email nobody    goes to the customer this guest already is by phone, when
//   has                they have no email: `own` (the booking's own customer) or
//                      the one with the number and the same name. Otherwise a
//                      guest who gave a number first would be two customers
//   no email           a phone of 7 digits or more links the one customer with
//                      the same phone key (its last 10 digits, shared/phone.js),
//                      left unchanged; none has it: made, under the name on the
//                      booking (23 Dec 2026, outstanding 747: a regular who books
//                      by phone can have a note, and their details can be erased);
//                      several have it: the one with the same name, else none
// upsertCustomer() itself is unchanged (orders, loyalty, vouchers and the
// widget call it; no guest booking is linked by phone).
// What stands where a name would be: a walk-in with none (WALK_IN_NAME), a hold still being typed.
const NOT_A_NAME = new Set(['walk in', 'walk-in', 'tbc'])

/** The customers with a phone number, one booking at a time: two taken together make one customer. */
async function withNumber(tx, tenantId, key) {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId + ':phone:' + key}, 0))`
  return tx`
    SELECT id, name, email FROM customers
     WHERE tenant_id = ${tenantId} AND is_anonymised = false AND phone IS NOT NULL
       AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${key}
     ORDER BY created_at
  `
}
const sameName = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
/** The only one in a list that passes, or undefined. */
const onlyOne = (list, test) => { const hit = list.filter(test); return hit.length === 1 ? hit[0] : undefined }

export async function linkCustomer(tx, tenantId, { name, email, phone }, { relink = false, own = null } = {}) {
  // A guest's record is never made or changed at the practice location.
  if (await atPracticeLocation(tenantId)) return null
  if (email) {
    const [existing] = await tx`
      SELECT id FROM customers
       WHERE tenant_id = ${tenantId} AND lower(email) = lower(${email}) AND is_anonymised = false
       ORDER BY created_at LIMIT 1
    `
    if (existing) return relink ? existing.id : upsertCustomer(tx, tenantId, { name, email, phone: phone || undefined })
    const numberKey = phoneKey(phone)
    const mine = numberKey ? (await withNumber(tx, tenantId, numberKey)).filter(c => !c.email) : []
    const known = mine.find(c => c.id === own) ?? onlyOne(mine, c => sameName(c.name, name))
    if (known) {
      await tx`UPDATE customers SET email = ${email}, updated_at = now() WHERE id = ${known.id} AND tenant_id = ${tenantId}`
      return known.id
    }
    if (!relink) return upsertCustomer(tx, tenantId, { name, email, phone: phone || undefined })
    const [created] = await tx`
      INSERT INTO customers (tenant_id, name, email, phone)
      VALUES (${tenantId}, ${name}, ${email}, ${phone || null})
      RETURNING id
    `
    return created.id
  }
  const key = phoneKey(phone)
  if (!key) return null
  const found = await withNumber(tx, tenantId, key)
  if (found.length) return (found.length === 1 ? found[0] : onlyOne(found, c => sameName(c.name, name)))?.id ?? null
  const who = String(name ?? '').trim()
  if (!who || NOT_A_NAME.has(who.toLowerCase())) return null
  const [created] = await tx`
    INSERT INTO customers (tenant_id, name, phone) VALUES (${tenantId}, ${who}, ${phone}) RETURNING id
  `
  return created.id
}

/**
 * The customer of a booking with no email whose phone was changed (PATCH
 * /:id/guest). A mistyped number made its own customer when the booking was
 * taken: nobody else has the right number, so that customer is given it.
 * Otherwise the booking goes to whoever has the new number, or to a new
 * customer. A number taken off keeps the link.
 */
export async function relinkByPhone(tx, tenantId, booking, { name, phone }) {
  if (await atPracticeLocation(tenantId)) return null
  const key = phoneKey(phone)
  if (!key || (booking.customer_id && key === phoneKey(booking.guest_phone))) return booking.customer_id
  if (booking.customer_id && !(await withNumber(tx, tenantId, key)).length) {
    const [fixed] = await tx`
      UPDATE customers c SET phone = ${phone}, updated_at = now()
       WHERE c.id = ${booking.customer_id} AND c.tenant_id = ${tenantId} AND c.is_anonymised = false
         AND c.email IS NULL AND c.created_at >= ${booking.created_at}
         AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id AND b.tenant_id = ${tenantId} AND b.id <> ${booking.id})
      RETURNING c.id
    `
    if (fixed) return fixed.id
  }
  return linkCustomer(tx, tenantId, { name, email: null, phone })
}

// ── Route plugin ───────────────────────────────────────────────────────────────
export default async function customersRoutes(app) {
  // Require a valid Auth0 JWT on every route in this plugin
  app.addHook('preHandler', requireAuth)

  // ── POST /customers ───────────────────────────────────────
  // Manually create a customer record.
  app.post('/', { preHandler: PERM.manage}, async (req, reply) => {
    const body = z.object({
      name:        z.string().min(1).max(200),
      email:       z.string().email().nullable().optional(),
      phone:       z.string().max(30).nullable().optional(),
      notes:       z.string().max(2000).nullable().optional(),
      visit_count: z.number().int().min(0).optional(),
      custom:      CustomInput.optional(),
    }).parse(req.body)

    const created = await withTenant(req.tenantId, async tx => {
      const values = await customValues(tx, req.tenantId, 'guests.customers', body.custom, { create: true })
      const [row] = await tx`
        INSERT INTO customers (tenant_id, name, email, phone, notes, visit_count)
        VALUES (${req.tenantId}, ${body.name}, ${body.email ?? null}, ${body.phone ?? null}, ${body.notes ?? null}, ${body.visit_count ?? 0})
        RETURNING id
      `
      await writeCustom(tx, req.tenantId, 'guests.customers', row.id, values)
      const [out] = await tx`SELECT id, name, email, phone, notes, visit_count, is_anonymised, custom, created_at, updated_at
                               FROM customers WHERE id = ${row.id} AND tenant_id = ${req.tenantId}`
      return out
    })
    return reply.code(201).send(created)
  })

  // ── POST /customers/import ─────────────────────────────────
  // Bulk create/update customers from a CSV upload.
  // Each row: upsert by email (if provided); skip walk-in/TBC emails.
  // Processed in batches of 500 to avoid one giant transaction.
  // Returns { created, updated, skipped, errors[], notes[], custom_set, required_missing[] }.
  // Own fields (step 9d): each row's `custom` is { column heading: value }; a
  // heading equal to an own field's label (any case) fills it, checked by
  // shared/customFields.js (a bad value is noted and left out, the row still
  // imports); other headings are ignored. An import never requires a required
  // own field: new customers without one are counted in required_missing.
  app.post('/import', { preHandler: PERM.manage}, async (req, reply) => {
    const body = z.object({
      customers: z.array(z.object({
        name:        z.string().min(1).max(200),
        email:       z.string().email().nullable().optional(),
        phone:       z.string().max(30).nullable().optional(),
        notes:       z.string().max(2000).nullable().optional(),
        visit_count: z.number().int().min(0).optional(),
        custom:      z.record(z.string().max(80), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()]))
          .refine(o => Object.keys(o).length <= 40, 'Too many columns').optional(),
      })).min(1).max(50_000),
    }).parse(req.body)

    const BATCH_SIZE = 500
    let created = 0, updated = 0, skipped = 0, customSet = 0
    const errors = []
    const notes = []
    const missingCount = new Map()
    const defs = await withTenant(req.tenantId, tx => loadDefinitions(tx, req.tenantId, 'guests.customers'))

    // Process in chunks so no single DB transaction handles the full file
    for (let i = 0; i < body.customers.length; i += BATCH_SIZE) {
      const batch = body.customers.slice(i, i + BATCH_SIZE)

      await withTenant(req.tenantId, async tx => {
        for (const c of batch) {
          try {
            const heads = Object.keys(c.custom || {})
            const own = importValues(defs, importColumns(defs, heads), heads.map(h => c.custom[h]))
            for (const p of own.problems) notes.push({ name: c.name, note: p + ' (left out)' })
            let id = null, isNew = false

            const visits = c.visit_count ?? 0

            if (c.email) {
              // Upsert by email
              const [existing] = await tx`
                SELECT id FROM customers
                 WHERE tenant_id    = ${req.tenantId}
                   AND lower(email) = lower(${c.email})
                   AND is_anonymised = false
              `
              if (existing) {
                await tx`
                  UPDATE customers
                     SET name        = ${c.name},
                         phone       = COALESCE(${c.phone ?? null}, phone),
                         notes       = COALESCE(${c.notes ?? null}, notes),
                         visit_count = GREATEST(visit_count, ${visits}),
                         updated_at  = now()
                   WHERE id = ${existing.id} AND tenant_id = ${req.tenantId}
                `
                id = existing.id
                updated++
              } else {
                ;[{ id }] = await tx`
                  INSERT INTO customers (tenant_id, name, email, phone, notes, visit_count)
                  VALUES (${req.tenantId}, ${c.name}, ${c.email}, ${c.phone ?? null}, ${c.notes ?? null}, ${visits})
                  RETURNING id
                `
                isNew = true
                created++
              }
            } else {
              // No email — always insert (can't deduplicate)
              ;[{ id }] = await tx`
                INSERT INTO customers (tenant_id, name, email, phone, notes, visit_count)
                VALUES (${req.tenantId}, ${c.name}, null, ${c.phone ?? null}, ${c.notes ?? null}, ${visits})
                RETURNING id
              `
              isNew = true
              created++
            }
            if (Object.keys(own.values).length) {
              await writeCustom(tx, req.tenantId, 'guests.customers', id, own.values)
              customSet++
            }
            if (isNew) for (const label of own.missing) missingCount.set(label, (missingCount.get(label) || 0) + 1)
          } catch (e) {
            errors.push({ name: c.name, error: e.message })
          }
        }
      })
    }

    return reply.send({
      created, updated, skipped, errors, notes, custom_set: customSet,
      required_missing: [...missingCount].map(([label, rows]) => ({ label, rows })),
    })
  })

  // ── GET /customers?q=&limit=50&offset=0&sort=name&dir=asc ──
  // Paginated list mode (when offset param is present):
  //   returns { rows: [...], total: N } for infinite scroll
  // Legacy search mode (no offset — used by booking-form suggestion dropdowns):
  //   returns plain array
  app.get('/', { preHandler: PERM.view}, async (req) => {
    const { q = '', limit = '50', offset: rawOffset, sort: rawSort, dir: rawDir } = req.query
    const paginate = rawOffset !== undefined
    const lim = Math.min(parseInt(limit, 10) || 50, 200)
    const off = Math.max(0, parseInt(rawOffset, 10) || 0)

    // Whitelist column names — ORDER BY uses sql.unsafe because postgres.js
    // does not parameterise identifiers, but both col and dir are hardcoded here.
    const SORT_MAP = { name: 'name', email: 'email', visit_count: 'visit_count', visits: 'visits', created_at: 'created_at', updated_at: 'updated_at' }
    const col  = SORT_MAP[rawSort] ?? (q.length >= 2 ? 'name' : 'updated_at')
    const dir  = rawDir === 'asc' ? 'ASC' : 'DESC'
    const nulls = (col === 'name' || col === 'email') ? ' NULLS LAST' : ''
    const orderSQL = `${col} ${dir}${nulls}`

    // A number finds the same digits however either was written (shared/phone.js).
    const find = phoneSearch(q)
    const byPhone = find ? sql`OR regexp_replace(coalesce(phone,''), '\\D', '', 'g') LIKE ${'%' + find + '%'}` : sql``

    if (paginate) {
      // ?newsletter=1 lists only customers subscribed to the newsletter
      // (migration 125). visits: the bookings they came to, and the visits
      // counted before Macaroonie (visit_count), as the customer's page says.
      const search = q.length >= 2
        ? sql`AND (lower(name)               LIKE lower(${'%' + q + '%'})
                OR lower(coalesce(email,'')) LIKE lower(${'%' + q + '%'})
                OR       coalesce(phone,'')  LIKE ${'%' + q + '%'}
                ${byPhone})`
        : sql``
      const news = req.query.newsletter === '1' ? sql`AND marketing_opt_in` : sql``
      return withTenant(req.tenantId, async tx => {
        const [countRow] = await tx`
          SELECT COUNT(*)::int AS total FROM customers
           WHERE tenant_id = ${req.tenantId} AND is_anonymised = false ${search} ${news}
        `
        const rows = await tx`
          SELECT id, name, email, phone, visit_count, is_anonymised, marketing_opt_in, created_at, updated_at,
                 visit_count + (SELECT count(*)::int FROM bookings b
                                 WHERE b.customer_id = customers.id AND b.tenant_id = ${req.tenantId}
                                   AND b.status NOT IN ('cancelled', 'no_show') AND b.starts_at <= now()) AS visits
            FROM customers
           WHERE tenant_id = ${req.tenantId} AND is_anonymised = false ${search} ${news}
           ORDER BY ${sql.unsafe(orderSQL)}
           LIMIT ${lim} OFFSET ${off}
        `
        return { rows, total: countRow.total }
      })
    }

    // ── Legacy: no offset → plain array (booking-form search dropdowns) ──
    if (q.length < 2) {
      return withTenant(req.tenantId, tx => tx`
        SELECT id, name, email, phone, visit_count, is_anonymised, created_at, updated_at
          FROM customers
         WHERE tenant_id = ${req.tenantId}
           AND is_anonymised = false
         ORDER BY updated_at DESC
         LIMIT ${lim}
      `)
    }

    return withTenant(req.tenantId, tx => tx`
      SELECT id, name, email, phone, visit_count, is_anonymised, created_at, updated_at
        FROM customers
       WHERE tenant_id = ${req.tenantId}
         AND is_anonymised = false
         AND (lower(name)               LIKE lower(${'%' + q + '%'})
           OR lower(coalesce(email,'')) LIKE lower(${'%' + q + '%'})
           OR       coalesce(phone,'')  LIKE ${'%' + q + '%'}
           ${byPhone})
       ORDER BY name
       LIMIT ${lim}
    `)
  })

  // ── GET /customers/:id ─────────────────────────────────────
  // Returns the customer + their full booking history.
  app.get('/:id', { preHandler: PERM.view}, async (req) => {
    const [customer] = await withTenant(req.tenantId, tx => tx`
      SELECT id, name, email, phone, notes, visit_count, is_anonymised, anonymised_at, created_at, updated_at, custom,
             marketing_opt_in, marketing_opt_in_at, marketing_opt_in_source, marketing_opt_out_at
        FROM customers
       WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
    `)
    if (!customer) throw httpError(404, 'Customer not found')

    const bookings = await withTenant(req.tenantId, tx => tx`
      SELECT b.id, b.reference, b.starts_at, b.ends_at, b.covers, b.status,
             b.guest_notes, b.operator_notes, b.created_at,
             v.name                        AS venue_name,
             v.timezone                    AS venue_timezone,
             COALESCE(tc.name, t.label)    AS table_label
        FROM bookings b
        JOIN venues v ON v.id = b.venue_id
        LEFT JOIN tables t ON t.id = b.table_id
        LEFT JOIN table_combinations tc ON tc.id = b.combination_id
       WHERE b.customer_id = ${req.params.id} AND b.tenant_id = ${req.tenantId}
       ORDER BY b.starts_at DESC
    `)

    return { ...customer, bookings }
  })

  // ── PATCH /customers/:id ───────────────────────────────────
  app.patch('/:id', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({
      name:        z.string().min(1).max(200).optional(),
      email:       z.string().email().nullable().optional(),
      phone:       z.string().max(30).nullable().optional(),
      notes:       z.string().max(2000).nullable().optional(),
      visit_count: z.number().int().min(0).optional(),
      custom:      CustomInput.optional(),
    }).parse(req.body)

    const [updated] = await withTenant(req.tenantId, async tx => {
      const values = await customValues(tx, req.tenantId, 'guests.customers', body.custom)
      const rows = await tx`
      UPDATE customers
         SET name        = COALESCE(${body.name ?? null}, name),
             email       = CASE WHEN ${body.email !== undefined} THEN ${body.email ?? null} ELSE email END,
             phone       = CASE WHEN ${body.phone !== undefined} THEN ${body.phone ?? null} ELSE phone END,
             notes       = CASE WHEN ${body.notes !== undefined} THEN ${body.notes ?? null} ELSE notes END,
             visit_count = CASE WHEN ${body.visit_count !== undefined} THEN ${body.visit_count ?? 0} ELSE visit_count END,
             updated_at  = now()
       WHERE id        = ${req.params.id}
         AND tenant_id = ${req.tenantId}
         AND is_anonymised = false
      RETURNING id, name, email, phone, notes, visit_count, updated_at
    `
      if (rows[0]) {
        await writeCustom(tx, req.tenantId, 'guests.customers', rows[0].id, values)
        const [c] = await tx`SELECT custom FROM customers WHERE id = ${rows[0].id} AND tenant_id = ${req.tenantId}`
        rows[0].custom = c.custom
      }
      return rows
    })
    if (!updated) throw httpError(404, 'Customer not found or already anonymised')
    return updated
  })

  // ── POST /customers/:id/unsubscribe ────────────────────────
  // Takes the customer off the newsletter (migration 125). There is no
  // staff "subscribe": only the guest can opt in, at checkout.
  app.post('/:id/unsubscribe', { preHandler: PERM.manage}, async (req) => {
    const [row] = await withTenant(req.tenantId, tx => tx`
      UPDATE customers
         SET marketing_opt_in = false, marketing_opt_out_at = now(), updated_at = now()
       WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId} AND is_anonymised = false
      RETURNING id, marketing_opt_in, marketing_opt_out_at
    `)
    if (!row) throw httpError(404, 'Customer not found or already anonymised')
    return row
  })

  // ── DELETE /customers/:id ──────────────────────────────────
  app.delete('/:id', { preHandler: [PERM.manage, requireRole('owner')] }, async (req) => {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) throw httpError(404, 'Customer not found')
    return withTenant(req.tenantId, async tx => {
      const [kept] = await tx`
        SELECT (SELECT count(*)::int FROM bookings WHERE customer_id = ${id.data} AND tenant_id = ${req.tenantId}) AS bookings,
               (SELECT count(*)::int FROM orders   WHERE customer_id = ${id.data} AND tenant_id = ${req.tenantId}) AS orders`
      const [row] = await tx`DELETE FROM customers WHERE id = ${id.data} AND tenant_id = ${req.tenantId} RETURNING id`
      if (!row) throw httpError(404, 'Customer not found')
      return { deleted: row.id, bookings_kept: kept.bookings, orders_kept: kept.orders }
    })
  })

  // ── POST /customers/:id/anonymise ──────────────────────────
  // GDPR right to erasure. Does NOT delete the row — replaces all PII
  // with anonymised values and sets is_anonymised=true.
  // Also anonymises all linked booking guest fields + regenerates references.
  app.post('/:id/anonymise', { preHandler: PERM.manage}, async (req, reply) => {
    // Deterministic anon ID derived from the customer UUID (stable across calls)
    const suffix   = req.params.id.replace(/-/g, '').slice(0, 12)
    const anonEmail = `anon-${suffix}@deleted.local`

    const files = await withTenant(req.tenantId, async tx => {
      await lockErasing(tx, req.tenantId)
      const [customer] = await tx`
        SELECT id, name, email, phone FROM customers
         WHERE id = ${req.params.id}
           AND tenant_id = ${req.tenantId}
           AND is_anonymised = false
      `
      if (!customer) throw httpError(404, 'Customer not found or already anonymised')
      // Every way their details were written on bookings and orders, for
      // Pepper's chats and audit (ai/erase.js), before they're overwritten.
      const linked = await tx`
        SELECT guest_name AS name, guest_email AS email, guest_phone AS phone FROM bookings
         WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}
        UNION
        SELECT guest_name, guest_email, guest_phone FROM orders
         WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      const identifiers = [customer, ...linked].flatMap(r => [r.name, r.email, r.phone])

      // Wipe the customer record
      await tx`
        UPDATE customers
           SET name          = 'Anonymised',
               email         = ${anonEmail},
               phone         = null,
               notes         = null,
               custom        = '{}'::jsonb,
               marketing_opt_in = false,
               marketing_opt_in_at = null,
               marketing_opt_in_source = null,
               marketing_opt_out_at = null,
               is_anonymised = true,
               anonymised_at = now(),
               updated_at    = now()
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `

      // Wipe every booking linked to this customer
      await tx`
        UPDATE bookings
           SET guest_name  = 'Anonymised',
               guest_email = ${anonEmail},
               guest_phone = null,
               guest_notes = null,
               reference   = 'ANON-' || upper(substring(gen_random_uuid()::text, 1, 8))
         WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `

      // And every web order (migration 122). Order lines, totals and
      // payments stay for the accounts; nothing personal does.
      await tx`
        UPDATE orders
           SET guest_name   = 'Anonymised',
               guest_email  = ${anonEmail},
               guest_phone  = null,
               notes        = null,
               allergy_note = null,
               delivery     = NULL,
               basket       = NULL,
               consent      = '{}'::jsonb
         WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      await tx`
        UPDATE order_items SET note = null
         WHERE tenant_id = ${req.tenantId}
           AND order_id IN (SELECT id FROM orders
                             WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId})
      `
      // Pepper: chats that mention them are redacted and closed, the audit redacted.
      const made = await tx`SELECT id FROM bookings WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      await eraseFromAi(tx, req.tenantId, identifiers, { bookingIds: made.map(b => b.id) })
      // Texts (migration 444): the number and the words of every text to them.
      const { eraseTexts } = await import('../services/textSvc.js')
      await eraseTexts(tx, req.tenantId, { phoneKeys: phoneKeysOf(identifiers), bookingIds: made.map(b => b.id) })
      // Customer displays (migration 440): signatures and answers, found by their memberships, so before those go.
      const { eraseEntriesOfCustomer } = await import('../services/displaySvc.js')
      await eraseEntriesOfCustomer(tx, req.tenantId, req.params.id, [customer.email, ...linked.map(l => l.email)])
      // Loyalty (migration 211): their memberships are erased too.
      const { eraseMembersOfCustomer } = await import('../services/loyaltySvc.js')
      await eraseMembersOfCustomer(tx, req.tenantId, req.params.id, [customer.email, ...linked.map(l => l.email)])
      // Gift vouchers (step V2): their own details on vouchers they bought
      // or were given, found by their emails' hashes. The other person on
      // each voucher keeps theirs, and the vouchers keep working.
      const { forgetVoucherPerson, emailHash: voucherEmailHash } = await import('../services/voucherSvc.js')
      const emails = [customer.email, ...linked.map(l => l.email)]
        .filter(e => e && !/@deleted\.local$/i.test(e))
      for (const hash of new Set(emails.map(voucherEmailHash))) {
        for (const role of ['buyer', 'recipient']) await forgetVoucherPerson(tx, req.tenantId, { role, email_hash: hash })
      }
      // Kept report files with people's details in them (migration 250) go too.
      return forgetPersonalFiles(tx, req.tenantId)
    })
    await removeStored(files)

    return reply.code(204).send()
  })

  // ── GET /customers/:id/export ──────────────────────────────
  // GDPR data export — returns a JSON file download.
  app.get('/:id/export', { preHandler: PERM.manage}, async (req, reply) => {
    const [customer] = await withTenant(req.tenantId, tx => tx`
      SELECT id, name, email, phone, notes, visit_count, created_at, updated_at, is_anonymised,
             marketing_opt_in, marketing_opt_in_at, marketing_opt_in_source, marketing_opt_out_at
        FROM customers
       WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
    `)
    if (!customer) throw httpError(404, 'Customer not found')

    const bookings = await withTenant(req.tenantId, tx => tx`
      SELECT b.reference, b.starts_at, b.ends_at, b.covers, b.status,
             b.guest_notes, b.created_at,
             v.name                      AS venue_name,
             COALESCE(tc.name, t.label)  AS table_label
        FROM bookings b
        JOIN venues v ON v.id = b.venue_id
        LEFT JOIN tables t ON t.id = b.table_id
        LEFT JOIN table_combinations tc ON tc.id = b.combination_id
       WHERE b.customer_id = ${req.params.id} AND b.tenant_id = ${req.tenantId}
       ORDER BY b.starts_at DESC
    `)

    const orders = await withTenant(req.tenantId, tx => tx`
      SELECT o.id, o.order_number, o.service_date::text AS service_date, o.status, o.fulfilment,
             o.guest_name, o.guest_email, o.guest_phone, o.delivery, o.notes, o.allergy_note,
             o.marketing_opt_in, o.data_consent_at, o.consent,
             o.total_pence, o.currency, o.created_at, v.name AS venue_name,
             COALESCE((SELECT json_agg(json_build_object('name', i.name, 'qty', i.qty, 'options', i.options, 'note', i.note)
                                       ORDER BY i.sort_order)
                         FROM order_items i WHERE i.order_id = o.id), '[]'::json) AS items
        FROM orders o
        JOIN venues v ON v.id = o.venue_id
       WHERE o.customer_id = ${req.params.id} AND o.tenant_id = ${req.tenantId}
       ORDER BY o.created_at DESC
    `)

    // Their WhatsApp chats (migration 434), found as an erasure finds them.
    const { textsOf } = await import('../services/textSvc.js')
    let texts = []   // and the texts sent to them (migration 444)
    const whatsapp = await withTenant(req.tenantId, async tx => {
      const phones = await tx`
        SELECT guest_phone AS phone, guest_email AS email FROM bookings WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}
        UNION SELECT guest_phone, guest_email FROM orders WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      const made = await tx`SELECT id FROM bookings WHERE customer_id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      texts = await textsOf(tx, req.tenantId, { phoneKeys: phoneKeysOf([customer.phone, ...phones.map(p => p.phone)]), bookingIds: made.map(b => b.id) })
      return customerWhatsApp(tx, req.tenantId, { phoneKeys: phoneKeysOf([customer.phone, ...phones.map(p => p.phone)]),
        emails: emailsOf([customer.email, ...phones.map(p => p.email)]), bookingIds: made.map(b => b.id) })
    })

    const payload = {
      exported_at:  new Date().toISOString(),
      customer: {
        name:        customer.name,
        email:       customer.email,
        phone:       customer.phone,
        notes:       customer.notes,
        visit_count: customer.visit_count,
        created_at:  customer.created_at,
      },
      bookings: bookings.map(b => ({
        reference:  b.reference,
        venue:      b.venue_name,
        table:      b.table_label,
        date:       b.starts_at,
        ends_at:    b.ends_at,
        covers:     b.covers,
        status:     b.status,
        notes:      b.guest_notes,
        booked_at:  b.created_at,
      })),
      newsletter: {
        subscribed:      customer.marketing_opt_in,
        opted_in_at:     customer.marketing_opt_in_at,
        opted_in_via:    customer.marketing_opt_in_source,
        unsubscribed_at: customer.marketing_opt_out_at,
      },
      orders: orders.map(o => ({
        venue:            o.venue_name,
        date:             o.service_date,
        order_number:     o.order_number,
        status:           o.status,
        name:             o.guest_name,
        email:            o.guest_email,
        phone:            o.guest_phone,
        fulfilment:       o.fulfilment,
        delivery:         o.delivery ? { address: addressLine(o.delivery), instructions: o.delivery.instructions } : null,
        notes:            o.notes,
        allergy_note:     o.allergy_note,
        items:            o.items,
        total_pence:      o.total_pence,
        currency:         o.currency,
        newsletter_opt_in: o.marketing_opt_in,
        consent:          o.consent,
        placed_at:        o.created_at,
      })),
      texts: texts.map(m => ({ at: m.at, message: m.body, status: m.status })),
      whatsapp: whatsapp.map(m => ({ at: m.sent_at, from: m.direction === 'in' ? 'guest' : 'restaurant', message: m.body })),
    }

    const filename = `customer-${(customer.name ?? 'export').replace(/[^a-z0-9]/gi, '-').toLowerCase()}.json`
    reply
      .header('Content-Type', 'application/json')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
    return reply.send(JSON.stringify(payload, null, 2))
  })
}
