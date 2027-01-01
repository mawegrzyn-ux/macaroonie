// src/services/reconMapping.js
//
// What every "fill the cash-up from another system" link does the same way
// (GloriaFood, migration 159; Deliveroo and Just Eat, migration 448): which
// lines are mapped, tidying a mapping sent by the page, and what the cash-up
// holds now. isValid is the source's own isValidTerm().

import { MAPPING_GROUPS } from '../../../shared/gloriafood.js'

/** Mapped fields that still exist: [{ key, group, id, name, terms, source }]. */
export function mappedFields(fields, mappings, isValid) {
  const out = []
  for (const group of ['income', 'sc', 'takings']) {
    for (const row of fields[group]) {
      const terms = (mappings?.[group]?.[row.id] || []).filter(isValid)
      if (terms.length) out.push({ key: group + ':' + row.id, group, id: row.id, name: row.name, terms, source: row })
    }
  }
  return out
}

/** Keep only this venue's active fields and valid terms. */
export function cleanMappings(fields, body, isValid) {
  const mappings = {}
  for (const group of MAPPING_GROUPS) {
    const ids = new Set(fields[group].map(r => r.id))
    mappings[group] = {}
    for (const [fid, terms] of Object.entries(body?.[group] || {})) {
      if (!ids.has(fid)) continue
      const valid = terms.filter(isValid).map(t => ({
        sign: t.sign, kind: t.kind,
        ...(t.ref ? { ref: t.ref } : {}), ...(t.label ? { label: t.label } : {}),
      }))
      if (valid.length) mappings[group][fid] = valid
    }
  }
  return mappings
}

/** The values the cash-up has now for these days: { date: { report, values: { key: amount } } }. report has every <source>_filled_at / _by. */
export async function currentValues(tx, tenantId, venueId, dates) {
  const reports = await tx`
    SELECT id, report_date::text AS date, status, gloriafood_filled_at, gloriafood_filled_by, delivery_apps_filled_at, delivery_apps_filled_by
      FROM cash_daily_reports
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND report_date = ANY(${dates}::date[])
  `
  const out = Object.fromEntries(dates.map(d => [d, { report: null, values: {} }]))
  if (!reports.length) return out
  const ids = reports.map(r => r.id)
  const byId = Object.fromEntries(reports.map(r => [r.id, r.date]))
  for (const r of reports) out[r.date].report = r
  const [income, takings, sc] = await Promise.all([
    tx`SELECT report_id, source_id AS id, SUM(gross_amount)::float8 AS amount FROM cash_income_entries
        WHERE tenant_id = ${tenantId} AND report_id = ANY(${ids}::uuid[]) GROUP BY report_id, source_id`,
    tx`SELECT report_id, channel_id AS id, SUM(amount)::float8 AS amount FROM cash_takings_entries
        WHERE tenant_id = ${tenantId} AND report_id = ANY(${ids}::uuid[]) GROUP BY report_id, channel_id`,
    tx`SELECT report_id, source_id AS id, SUM(amount)::float8 AS amount FROM cash_sc_entries
        WHERE tenant_id = ${tenantId} AND report_id = ANY(${ids}::uuid[]) GROUP BY report_id, source_id`,
  ])
  for (const [group, rows] of [['income', income], ['takings', takings], ['sc', sc]]) {
    for (const r of rows) out[byId[r.report_id]].values[group + ':' + r.id] = r.amount
  }
  return out
}
