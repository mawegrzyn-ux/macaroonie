// Texts (migration 444): the group's account, a venue's booking texts, a number
// that gets none, and a text in the log with its link (written here: a text
// comes from a booking, and nothing is sent in a fixture).
import { sql } from '../app.mjs'

export const order = 135
export const kinds = { textId: ['text_messages'], stopId: ['text_stops'] }

export async function fill(ctx) {
  const { V, mark, tenantId, step, put, post } = ctx
  await step('texts account', () => sql`
    INSERT INTO text_settings (tenant_id, account_id, auth_token, sender, hook_token)
    VALUES (${tenantId}, ${'AC' + tenantId.replaceAll('-', '')}, ${mark + '-token'}, 'Fixture', ${mark + '-hook'}) ON CONFLICT DO NOTHING`)
  await step('texts at a venue', () => put(`/api/texts/venues/${V}`, {
    made_on: false, made_to: 'no_email', made_words: mark + ' booked: {link}', day_on: false, day_at: '11:15', day_words: null, order_words: mark + ' {venue} {total}: {link}',
  }))
  await step('a number that gets no texts', () => post('/api/texts/stops', { phone: '07700 900' + (tenantId.charCodeAt(0) % 900 + 100) }))
  const [b] = await sql`SELECT id, starts_at FROM bookings WHERE tenant_id = ${tenantId} AND venue_id = ${V} ORDER BY created_at, id LIMIT 1`
  if (!b) return
  await sql`INSERT INTO text_messages (tenant_id, venue_id, kind, once_key, booking_id, for_start, to_phone, to_key, body, status, provider, sent_at)
    VALUES (${tenantId}, ${V}, 'booking_made', ${mark + ':fixture'}, ${b.id}, ${b.starts_at}, '+447700900999', '7700900999', ${mark + ' your table is booked: [link]'}, 'delivered', 'twilio', now()) ON CONFLICT DO NOTHING`
  await sql`INSERT INTO text_links (token_hash, tenant_id, venue_id, booking_id, phone_hash, ends) VALUES (${mark + '-hash'}, ${tenantId}, ${V}, ${b.id}, ${mark + '-number'}, '999') ON CONFLICT DO NOTHING`
}
