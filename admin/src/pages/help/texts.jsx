// src/pages/help/texts.jsx
// The Help page's "Texts" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'texts'
export const label = 'Texts'
export const order = 445

export function Section() {
  return (
    <section id="texts" data-help="">
      <H2>Texts</H2>
      <P>
        Text messages to your guests about their bookings: one when a booking is made, and one on the day that asks them
        to confirm. <strong>Texts</strong> is in the menu under Brand &amp; web. Nothing goes out until you connect an
        account and switch a text on.
      </P>

      <H3>Connect a texting account</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>Open an account at <strong>twilio.com</strong> in your restaurant&apos;s name, add a card and some credit. SendGrid belongs to the same company but only sends email: its key doesn&apos;t work here.</li>
        <li>In Twilio, under Messaging, Geo permissions, allow the United Kingdom and nothing else.</li>
        <li>On <strong>Texts</strong>, <strong>Set up</strong>, copy in the <strong>Account SID</strong> and the <strong>Auth Token</strong> from Twilio&apos;s first page.</li>
        <li>Type who the text is from: your name in 11 letters or digits. Twilio may ask for papers about your business first.</li>
        <li>Tap <strong>Connect</strong>, then send a test to your own phone. Under <strong>Sent</strong> it changes to <strong>Arrived</strong>.</li>
      </ol>
      <InfoBox type="tip">
        You pay Twilio for each text. One text holds 160 characters. An emoji, or a letter from another alphabet, makes it
        hold 70, and a longer one counts as two or three. The page counts as you type, and turns curly quotes and long
        dashes into plain ones by itself.
      </InfoBox>

      <H3>When a booking is made</H3>
      <P>
        Pick your venue in the bar, then switch it on under <strong>Bookings</strong>. It goes for bookings from your
        website, the chat and your team, but not for walk-ins. Choose <strong>Everyone</strong>, or <strong>Only guests with
        no email</strong> so that nobody is told twice. The words are yours: tap a field to put it in, and keep the link.
      </P>

      <H3>On the day, to confirm</H3>
      <P>
        Pick the time it goes, such as 10:00. The link opens the guest&apos;s booking with a button, <strong>Yes, we&apos;re
        coming</strong>, and ways to change or cancel it. Opening the link confirms nothing: they have to tap the button.
        A guest can&apos;t answer the text itself.
      </P>
      <P>
        On the Bookings page, the Timeline and the phone the booking then shows <strong>Asked to confirm</strong>, and
        <strong> Guest confirmed</strong> once they answer. Nothing is cancelled when they don&apos;t: ring them if you need to know.
        Move the booking and both marks go, as the answer was for the old time.
      </P>
      <P>
        It isn&apos;t sent to someone who booked or moved that same day, whose table is within the hour, or whom you marked
        Re-confirmed.
      </P>

      <H3>A link to pay for a phone order</H3>
      <P>
        Staff can take an order over the phone at the till and text the guest a link to pay for it. It needs this account and a
        switch under Online ordering setup. See Online Orders, <strong>Phone orders paid by a texted link</strong>. You
        write the words under <strong>Texts</strong>, <strong>Phone orders</strong>, for each venue: the guest&apos;s first name, the total and the time to
        pay by can go in, and the link and your venue&apos;s name have to stay.
      </P>

      <H3>When a text doesn&apos;t go</H3>
      <DataTable
        head={['Under Sent', 'What it means']}
        rows={[
          ['Sent', 'Twilio took it. It changes to Arrived once the phone has it.'],
          ['Arrived', 'It is on the guest\'s phone.'],
          ['Didn\'t arrive', 'The line below says why, such as a phone that is off.'],
          ['Not sent', 'Left out on purpose: the booking was cancelled or moved, the number asked for no texts, or a limit was reached.'],
          ['Not known', 'Twilio didn\'t answer in time. It isn\'t sent again, so nobody gets it twice.'],
        ]}
      />
      <P>Texts go to UK mobile numbers only. A landline or a number from abroad gets none, and nothing shows under Sent.</P>

      <H3>Limits</H3>
      <P>
        Under <strong>Set up</strong>: the most texts in a day over all your venues, 100 to begin with. One number gets at
        most 6 in a day, and one visitor to your website can only cause a few. So nobody can run up your bill.
      </P>

      <H3>Guests who don&apos;t want texts</H3>
      <P>
        The page a text opens has <strong>Don&apos;t text me again</strong> at the foot. When a guest tells you instead, add
        their number under <strong>Set up</strong>, <strong>Numbers that get no texts</strong>. Their emails go on.
      </P>
      <P>
        Numbers and words are kept for 90 days, and go at once when you erase a guest. Say in your privacy page that you
        text guests about their bookings, and that Twilio sends the texts. Keep offers out of them: a text that advertises needs the guest&apos;s
        agreement first.
      </P>
    </section>
  )
}
