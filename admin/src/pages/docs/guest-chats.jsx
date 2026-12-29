// src/pages/docs/guest-chats.jsx
// The Docs page's "WhatsApp for guests" section. Docs.jsx gathers every file in
// this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'guest-chats'
export const label = 'WhatsApp for guests'
export const order = 341

export function Section() {
  return (
    <section id="guest-chats" data-doc="">
      <H2>WhatsApp for guests</H2>
      <P>
        Migration 434, 29 Dec 2026; the plan, the rules and their sources are <Mono>docs/WHATSAPP.md</Mono> (steps 1a and
        1b are built). A group connects its own number straight to Meta&apos;s Cloud API, with an app of its own, and the website
        chat&apos;s assistant answers on the channel <Mono>guest_whatsapp</Mono>.
      </P>

      <H3>Pieces</H3>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['shared/whatsapp.js', 'Pure: the limits, every fixed line (LINES), ALLERGY_LINE and when it is added (aboutAllergens()), someone ill now (reactionNow()), wantsPerson(), saysYes(), and how an answer becomes messages (answerMessages(), cardMessage(), doneLine()).'],
          ['services/whatsappApi.js', 'Meta: signatureOk(), readWebhook(), sendWhatsApp(), showTyping(), checkNumber(). A WhatsAppError\'s sent is false when the message can\'t have gone, null when nobody can tell.'],
          ['services/whatsapp.js', 'receive() stores; wake() answers in the background, 4 chats at a time a process; sweepWaiting() every 15 seconds finds chats left waiting over 30 seconds; answerChat() holds a chat (busy_until, 90 seconds, renewed) and answers until nothing waits; press() runs a button; holdAgain() a late Confirm.'],
          ['services/whatsappErase.js', 'A customer\'s chats for erasure and export. Imports nothing: ai/erase.js is reached from the chat\'s own modules.'],
          ['routes/guestChats.js', '/api/guest-chats (module guest_chats) and /webhooks/whatsapp/:token.'],
          ['ai/context.js guestGroup(ctx)', 'The one group a guest tool may read and book for. Only guest_mcp gets null (every group); any other channel is held to its context\'s tenant, and refused without one.'],
        ]}
      />

      <H3>A message&apos;s way</H3>
      <P>
        The webhook finds the number by the token in its address (system mode), checks <Mono>X-Hub-Signature-256</Mono> over the
        raw body with the number&apos;s sealed app secret, drops anything for a <Mono>phone_number_id</Mono> that isn&apos;t the group&apos;s, stores each message
        once (<Mono>wa_message_id</Mono> is unique) and answers 200. The work starts after that and needs no Redis: what waits is a row
        with no <Mono>handled_at</Mono>. Messages are gathered until the guest has been quiet for 3 seconds (10 at most).
      </P>
      <P>
        In order: older than 24 hours (kept for staff, never answered), someone ill now, pressed buttons, one guest&apos;s limits, the number
        switched off or its month used up, the greeting, voice notes and files, too long, a person asked for, a typed yes (the open card
        again), and only then the model through <Mono>runTurn()</Mono>. A conversation is carried on for 12 quiet hours. An error from the model is tried 3 times
        20 seconds apart, and so is any other fault: after that the message is left for staff, so it never holds up the next.
      </P>
      <P>
        What is said is written with status sending in the transaction that marks the guest&apos;s words handled, then sent. A new
        booking card closes the ones before it and lets their tables go; a late Confirm holds the table again only for the chat&apos;s newest
        booking card. An app at Meta has one address for all its numbers, so a call may be for another number of the same group with
        the same app secret.
      </P>

      <H3>Tables</H3>
      <DataTable
        head={['Table', 'What it holds', 'Limited to certain venues']}
        rows={[
          ['whatsapp_numbers', 'Meta\'s id, the sealed access_token and app_secret, hook_token, verify_word, is_on, monthly_messages', 'every (theirs, and those for every venue)'],
          ['whatsapp_chats', 'One per guest and number, by wa_user_id (WhatsApp\'s id for the person here) and else by phone; booking_ids made in it; needs_person_at', 'unknown (no venue: hidden)'],
          ['whatsapp_messages', 'Both ways, with status; author guest, assistant or fixed', 'parent'],
          ['ai_conversations.whatsapp_chat_id', 'The assistant\'s side, deleted with the chat', 'scope'],
        ]}
      />

      <H3>Routes</H3>
      <DataTable
        head={['Route', 'Level', 'What']}
        rows={[
          ['GET /api/guest-chats', 'view', '200 newest, the ones that need a person first; ?venue_id'],
          ['GET /api/guest-chats/:chatId', 'view', 'The chat, its last 300 messages, the bookings made in it'],
          ['POST /api/guest-chats/:chatId/dealt', 'use', 'Off the waiting list'],
          ['GET /api/guest-chats/numbers', 'view', 'The numbers and the month\'s use. Address, word and which keys are saved only with Manage; never a key'],
          ['POST, PATCH, DELETE /api/guest-chats/numbers[/:numberId]', 'manage', 'Connect, change, disconnect (its chats go with it)'],
          ['POST /api/guest-chats/numbers/:numberId/stop', 'use', 'is_on off'],
          ['POST /api/guest-chats/numbers/:numberId/check', 'manage', 'Asks Meta for the number with the saved key'],
          ['GET, POST /webhooks/whatsapp/:token', 'none', 'Meta\'s check of the address; its signed calls (4 MB at most, 1,200 a minute a number)'],
        ]}
      />
      <InfoBox>
        The allowance is its own: <Mono>chatUnitsLeft(tenantId, &apos;guest_whatsapp&apos;)</Mono> counts only that channel against{' '}
        <Mono>MONTHLY_UNITS</Mono> (1,000,000), so guests never use up the staff&apos;s. <Mono>WHATSAPP_API_URL</Mono> holds Meta&apos;s address
        with its version. Tests: <Mono>api/test/pepper-whatsapp.test.mjs</Mono> with <Mono>support/fake-whatsapp.mjs</Mono>,{' '}
        <Mono>shared/test/whatsapp.test.mjs</Mono>.
      </InfoBox>
    </section>
  )
}
