// src/services/whatsappErase.js: a customer's WhatsApp chats, for their erasure
// (ai/erase.js) and their data export (routes/customers.js). A file of its own
// that imports nothing: those two are reached from the chat's own modules, and
// importing services/whatsapp.js from them would close the circle.
//
// A chat is the customer's by the bookings made in it, by its phone (the last
// ten digits, phoneKey() in shared/phone.js, as WhatsApp writes 447700900111
// where the record has 07700 900111), or by their email or number written by
// the guest in it: someone may write from another number, or show none. A
// name alone isn't enough to delete a chat, which may be another guest's:
// eraseFromAi() takes the name out of the words instead.

const theirs = (tx, { phoneKeys = [], bookingIds = [], emails = [] }) => tx`(
  right(c.phone, 10) = ANY(${phoneKeys}::text[]) OR c.booking_ids && ${bookingIds}::uuid[]
  OR EXISTS (SELECT 1 FROM whatsapp_messages w WHERE w.chat_id = c.id AND w.direction = 'in'
              AND (EXISTS (SELECT 1 FROM unnest(${emails}::text[]) e WHERE position(lower(e) in lower(w.body)) > 0)
                   OR EXISTS (SELECT 1 FROM unnest(${phoneKeys}::text[]) k WHERE position(k in regexp_replace(w.body, '\\D', '', 'g')) > 0))))`

/** Deletes them whole, with the assistant's side (its conversations go with the chat). Returns how many. */
export async function eraseWhatsAppChats(tx, tenantId, who) {
  const gone = await tx`DELETE FROM whatsapp_chats c WHERE c.tenant_id = ${tenantId} AND ${theirs(tx, who)} RETURNING c.id`
  return gone.length
}

export const customerWhatsApp = (tx, tenantId, who) => tx`
  SELECT m.sent_at, m.direction, m.body FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id
   WHERE c.tenant_id = ${tenantId} AND ${theirs(tx, who)}
   ORDER BY m.sent_at, m.created_at, m.id`
