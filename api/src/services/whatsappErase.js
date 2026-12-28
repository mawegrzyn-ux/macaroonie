// src/services/whatsappErase.js: a customer's WhatsApp chats, for their erasure
// (ai/erase.js) and their data export (routes/customers.js). A file of its own
// that imports nothing: those two are reached from the chat's own modules, and
// importing services/whatsapp.js from them would close the circle.
//
// A chat is the customer's by the bookings made in it, or by its phone: the
// last ten digits (phoneKey(), shared/phone.js), as WhatsApp writes
// 447700900111 where the record has 07700 900111.

/** Deletes them whole, with the assistant's side (its conversations go with the chat). Returns how many. */
export async function eraseWhatsAppChats(tx, tenantId, { phoneKeys = [], bookingIds = [] }) {
  if (!phoneKeys.length && !bookingIds.length) return 0
  const gone = await tx`
    DELETE FROM whatsapp_chats WHERE tenant_id = ${tenantId}
       AND (right(phone, 10) = ANY(${phoneKeys}::text[]) OR booking_ids && ${bookingIds}::uuid[]) RETURNING id`
  return gone.length
}

export const customerWhatsApp = (tx, tenantId, { phoneKeys = [], bookingIds = [] }) => tx`
  SELECT m.sent_at, m.direction, m.body FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id
   WHERE c.tenant_id = ${tenantId} AND (right(c.phone, 10) = ANY(${phoneKeys}::text[]) OR c.booking_ids && ${bookingIds}::uuid[])
   ORDER BY m.sent_at, m.created_at, m.id`
