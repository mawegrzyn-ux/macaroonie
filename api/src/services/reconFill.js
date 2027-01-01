// src/services/reconFill.js
//
// Writes figures from a till system into a Cash Recon day: income sources,
// payment channels (takings) and service charge sources. Used by the
// Loyverse fill (routes/loyverse.js), the GloriaFood fill
// (routes/gloriafood.js), the Deliveroo and Just Eat fill
// (routes/deliveryApps.js) and the Macaroonie till's Z report
// (services/posSvc.js), so all fill a day the same way:
//   - the day's report row is created if missing; a submitted day is skipped
//   - each mapped field's entry is replaced, keeping its notes
//   - income is split into net and VAT like the day view does
//   - the day records who filled it and when (<source>_filled_at / _by)
//   - each field's amount is kept in cash_fill_values (migration 260), so
//     the scheduled fill (keepHandEdits) can tell a figure someone changed
//     by hand since the last fill, and leave it alone

const round2 = n => Math.round(n * 100) / 100

/** An income amount (gross, pounds) split into net and VAT like the day
 *  view: { gross, vat, net }. source: { vat_rate, vat_inclusive }. */
export function splitIncome(amount, source) {
  const gross = round2(Number(amount) || 0)
  const rate = Number(source?.vat_rate || 0) / 100
  let vat = 0, net = gross
  if (rate > 0) {
    if (source?.vat_inclusive) { net = gross / (1 + rate); vat = gross - net }
    else vat = gross * rate
  }
  return { gross, vat: round2(vat), net: round2(net) }
}

const STAMPS = {
  loyverse:   ['loyverse_filled_at', 'loyverse_filled_by'],
  pos:        ['pos_filled_at', 'pos_filled_by'],
  gloriafood: ['gloriafood_filled_at', 'gloriafood_filled_by'],
  delivery_apps: ['delivery_apps_filled_at', 'delivery_apps_filled_by'],
}

/** The amount a day's field holds now, or null when it has no entry. */
async function currentAmount(tx, tenantId, reportId, group, id) {
  const [row] = group === 'income'
    ? await tx`SELECT gross_amount::float8 AS amount FROM cash_income_entries
                WHERE tenant_id = ${tenantId} AND report_id = ${reportId} AND source_id = ${id}`
    : group === 'takings'
      ? await tx`SELECT amount::float8 AS amount FROM cash_takings_entries
                  WHERE tenant_id = ${tenantId} AND report_id = ${reportId} AND channel_id = ${id}`
      : await tx`SELECT amount::float8 AS amount FROM cash_sc_entries
                  WHERE tenant_id = ${tenantId} AND report_id = ${reportId} AND source_id = ${id}`
  return row ? row.amount : null
}

/**
 * Whether a field holds a figure changed by hand: not empty or zero, and not
 * what the last fill wrote (or never filled). Zero counts as empty: the day
 * view saves every field, so an untouched one holds 0.
 */
export function changedByHand(current, lastFilled) {
  if (current == null || Math.abs(current) < 0.005) return false
  return lastFilled == null || Math.abs(current - lastFilled) >= 0.005
}

/**
 * fields: [{ group: 'income' | 'takings' | 'sc', id, amount (pounds),
 *            source: { vat_rate, vat_inclusive } for income }]
 * keepHandEdits: leave a field changed by hand since the last fill as it is
 * (the scheduled fill); a person's own fill writes every field.
 * Returns { filled: true, kept: [{ group, id }] } or { skipped: 'submitted' }.
 */
export async function fillReconDay(tx, { tenantId, venueId, date, fields, source, by, keepHandEdits = false }) {
  await tx`
    INSERT INTO cash_daily_reports (tenant_id, venue_id, report_date)
    VALUES (${tenantId}, ${venueId}, ${date}::date)
    ON CONFLICT (tenant_id, venue_id, report_date) DO NOTHING
  `
  const [report] = await tx`
    SELECT id, status FROM cash_daily_reports
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND report_date = ${date}::date
     FOR UPDATE
  `
  if (report.status === 'submitted') return { skipped: 'submitted' }

  const lastFilled = new Map((await tx`
    SELECT field_group, field_id, amount::float8 AS amount FROM cash_fill_values
     WHERE tenant_id = ${tenantId} AND report_id = ${report.id}`).map(r => [r.field_group + ':' + r.field_id, r.amount]))
  const kept = []
  for (const f of fields) {
    const amount = round2(Number(f.amount) || 0)
    if (keepHandEdits) {
      const now = await currentAmount(tx, tenantId, report.id, f.group, f.id)
      if (changedByHand(now, lastFilled.get(f.group + ':' + f.id))) { kept.push({ group: f.group, id: f.id }); continue }
    }
    await tx`
      INSERT INTO cash_fill_values (tenant_id, report_id, field_group, field_id, amount, source)
      VALUES (${tenantId}, ${report.id}, ${f.group}, ${f.id}, ${amount}, ${source})
      ON CONFLICT (report_id, field_group, field_id)
        DO UPDATE SET amount = EXCLUDED.amount, source = EXCLUDED.source, filled_at = now()`
    if (f.group === 'income') {
      const { vat, net } = splitIncome(amount, f.source)
      const [old] = await tx`
        DELETE FROM cash_income_entries
         WHERE tenant_id = ${tenantId} AND report_id = ${report.id} AND source_id = ${f.id}
        RETURNING notes`
      await tx`
        INSERT INTO cash_income_entries (tenant_id, report_id, source_id, gross_amount, vat_amount, net_amount, notes)
        VALUES (${tenantId}, ${report.id}, ${f.id}, ${amount}, ${vat}, ${net}, ${old?.notes ?? null})`
    } else if (f.group === 'takings') {
      const [old] = await tx`
        DELETE FROM cash_takings_entries
         WHERE tenant_id = ${tenantId} AND report_id = ${report.id} AND channel_id = ${f.id}
        RETURNING notes`
      await tx`
        INSERT INTO cash_takings_entries (tenant_id, report_id, channel_id, amount, notes)
        VALUES (${tenantId}, ${report.id}, ${f.id}, ${amount}, ${old?.notes ?? null})`
    } else if (f.group === 'sc') {
      const [old] = await tx`
        DELETE FROM cash_sc_entries
         WHERE tenant_id = ${tenantId} AND report_id = ${report.id} AND source_id = ${f.id}
        RETURNING notes`
      await tx`
        INSERT INTO cash_sc_entries (tenant_id, report_id, source_id, amount, notes)
        VALUES (${tenantId}, ${report.id}, ${f.id}, ${amount}, ${old?.notes ?? null})`
    }
  }

  const [atCol, byCol] = STAMPS[source] || STAMPS.loyverse
  await tx`
    UPDATE cash_daily_reports
       SET ${tx(atCol)} = now(), ${tx(byCol)} = ${by ?? null}, updated_at = now()
     WHERE id = ${report.id} AND tenant_id = ${tenantId}
  `
  return { filled: true, kept }
}

/** A venue's active Cash Recon fields: { income, sc, takings }. */
export async function reconFields(tx, tenantId, venueId) {
  const [income, sc, takings] = await Promise.all([
    tx`SELECT id, name, vat_rate::float8 AS vat_rate, vat_inclusive FROM cash_income_sources
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active = true ORDER BY sort_order, name`,
    tx`SELECT id, name FROM cash_sc_sources
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active = true ORDER BY sort_order, name`,
    tx`SELECT id, name FROM cash_payment_channels
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active = true ORDER BY sort_order, name`,
  ])
  return { income, sc, takings }
}
