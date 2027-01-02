// src/pages/docs/texts.jsx
// The Docs page's "Text messages" section. Docs.jsx gathers every file in
// this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable, InfoBox } from './parts.jsx'

export const id = 'texts'
export const label = 'Text messages'
export const order = 342

export function Section() {
  return (
    <section id="texts" data-doc="">
      <H2>Text messages</H2>
      <P>
        Migration 444, 31 Dec 2026; the design is <Mono>docs/TEXT_MESSAGES.md</Mono> (steps 1 and 2 are built). Each group sends
        from its own Twilio account. A text is a row in <Mono>text_messages</Mono> first; a job sends it.
      </P>

      <H3>Pieces</H3>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['shared/texts.js', 'Pure: KINDS (standard words), fillWords(), plainWords(), measure() (characters and texts charged), nameForText(), wordsProblem(), senderProblem(). ukMobile() is in shared/phone.js.'],
          ['services/textSvc.js', 'queueText() writes the row, wake() asks the job, sendText() claims and sends one, sweepTexts() every minute, readReport(), the account, the numbers that get none, eraseTexts() and textsOf().'],
          ['services/bookingTexts.js', 'textNewBooking() after a booking\'s commit, askToConfirm() on the day, stillRight() as a text leaves, afterText() (the booking\'s mark follows the text).'],
          ['services/textLinks.js', 'The 12 character link: only its hash is kept; it ends two days after the booking.'],
          ['services/textProviders/', 'problem(), check(), send(), readReport(). twilio.js; TWILIO_API_URL points at a stand-in in tests (api/test/support/fake-twilio.mjs).'],
          ['jobs/text-messages.js', 'The queue: send (one text, now) and minute (who is asked now, then all that waits).'],
          ['confirmByGuest(), canConfirm()', 'services/guestBookingSvc.js: the guest\'s Confirm on the manage page.'],
        ]}
      />

      <H3>Routes</H3>
      <DataTable
        head={['Route', 'What']}
        rows={[
          ['GET, PUT, PATCH, DELETE /api/texts/account', 'Module texts. The account (its last four characters, never the token), used { today, month, last_month }. PUT checks it with the provider; checked false when it didn\'t answer.'],
          ['POST /api/texts/test', '{ venue_id, to }: sent while the person waits.'],
          ['GET, PUT /api/texts/venues/:venueId', '{ made_on, made_to, made_words, day_on, day_at, day_words, order_words }; words null: the standard ones. order_words (migration 453) left out stays as it is.'],
          ['GET /api/texts/log', '?venue_id= &before=<id>, 100 at a time.'],
          ['GET, POST /api/texts/stops, DELETE /api/texts/stops/:stopId', 'Numbers that get no texts.'],
          ['POST /webhooks/texts/:token/:textId', 'The provider\'s report, checked by its signature.'],
          ['POST /manage/:token/confirm, /no-texts', 'Forms on the guest\'s page. confirm takes starts_at as the page showed it: 409 when the booking moved meanwhile.'],
        ]}
      />

      <H3>A text&apos;s states</H3>
      <P>
        <Mono>queued</Mono>, <Mono>sending</Mono> (claimed), then <Mono>sent</Mono> and <Mono>delivered</Mono>, or <Mono>failed</Mono>,
        <Mono> skipped</Mono> (left out on purpose, with a <Mono>reason</Mono>) or <Mono>unsure</Mono>. Unsure is never sent again: the provider may have taken it.
      </P>
      <InfoBox type="tip">
        <Mono>bookings.confirm_asked_at</Mono> and <Mono>guest_confirmed_at</Mono> are cleared by a trigger when <Mono>starts_at</Mono> changes,
        whatever changes it, and <Mono>time_set_at</Mono> says when the booking got the time it has.
      </InfoBox>
    </section>
  )
}
