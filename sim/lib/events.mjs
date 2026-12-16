// Till and kitchen events as a device sends them (docs/SIMULATOR.md D7, D12):
// envelopes with a ULID, the real client_at and the staff member; lines as
// pos/src/lib/checkOps.js addItem() builds them; one POST /pos-api/events per
// step, as the till's outbox does, with every answer put in the ledger.

import { ulid } from '../../shared/pos/ids.js'
import { posTax } from '../../shared/pos/pricing.js'
import { recordResults } from './ledger.mjs'

export { ulid }

export function event(type, { check_id = null, staff_id = null, payload = {} } = {}) {
  return {
    id: ulid(), type,
    ...(check_id ? { check_id } : {}),
    ...(staff_id ? { staff_id } : {}),
    client_at: new Date().toISOString(),
    payload,
  }
}

/**
 * A line for a dish on a check. item: the till config's dish (id, section,
 * names, tax settings); price: the scenario's price, the independent truth
 * (A1 checks the till's price is the same). VAT from posTax(), as the till.
 */
export function lineFor(item, qty, price, check, config) {
  const tax = posTax(item, check, config)
  return {
    id: ulid(), item_id: item.id, section_id: item.section_id, name: item.name, kitchen_name: item.kitchen_name || null,
    qty, unit_price: price, modifiers: [], combo: null, seat: null, course_id: null, note: null, allergies: [],
    vat_rate: tax.vat_rate, tax_rate_id: tax.tax_rate_id, revenue_stream_id: check.revenue_stream_id,
  }
}

export class Refused extends Error {
  constructor(entries) {
    const bad = entries.filter(e => !e.ok)
    super('Refused: ' + bad.map(e => `${e.type} (${e.code || '?'}: ${e.error || ''})`).join('; '))
    this.entries = bad
  }
}

/**
 * Sends a batch from a device. A network failure is retried with the same
 * ids (the server answers duplicate: true); a refusal is recorded and thrown,
 * never resent (D12).
 */
export async function send(ledger, device, events) {
  if (events.length > 200) throw new Error('At most 200 events a batch')
  const { data } = await device.post('/pos-api/events', { events }, { retry: true })
  const entries = recordResults(ledger, device.name, events, data)
  if (entries.some(e => !e.ok)) throw new Refused(entries)
  return entries
}
