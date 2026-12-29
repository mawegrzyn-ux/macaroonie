// src/pages/help/guest-chats.jsx
// The Help page's "Guest chats (WhatsApp)" section. Help.jsx gathers every
// file in this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'guest-chats'
export const label = 'Guest chats (WhatsApp)'
export const order = 361

export function Section() {
  return (
    <section id="guest-chats" data-help="">
      <H2>Guest chats (WhatsApp)</H2>
      <P>
        Guests can write to your restaurant on WhatsApp and get an answer at once, day and night. The
        assistant that answers is the one from the chat on your website: it knows your menus, your
        opening times and your free tables. You read every chat under <strong>Guest chats</strong>.
      </P>

      <H3>What a guest can do</H3>
      <DataTable
        head={['A guest asks', 'What happens']}
        rows={[
          ['About the menu, diets or allergies', 'It answers from your published menus, and only from the allergens you have set on the dishes. A line asking the guest to tell your staff about any allergy is always added.'],
          ['When you are open', 'Your opening times, with the closed days and holidays set in Booking hours.'],
          ['To book a table', 'It checks what is free, holds the table and sends the details with a Confirm booking button. Nothing is booked until the guest presses it. Writing "yes" only shows the button again.'],
          ['To change or cancel a booking', 'It asks for the reference and email, and sends a code to that email first, as on your website.'],
          ['To order food', 'It gives the link to your ordering page, when you have one.'],
          ['For a person', 'It gives your phone number and puts the chat under Needs a person. You can\'t answer in the chat yet.'],
        ]}
      />
      <P>
        If a guest writes that someone is having an allergic reaction, they are told to call 999 at once
        and given your number, and the chat goes to the top of your list. It can&apos;t catch every way of saying it, so the number for a person must be one
        that is answered.
      </P>
      <P>
        Voice notes, pictures and files can&apos;t be read: the guest is asked to type instead. The first
        message to every guest says it is an AI assistant, how to reach a person and, once you have set it, where your
        privacy page is.
      </P>

      <H3>Reading the chats</H3>
      <P>
        Chats that need a person come first. Open one to read it, see what was booked in it and call the
        guest. Press <strong>Dealt with</strong> when you have, and it goes back to the others. A message
        that didn&apos;t reach the guest says so in red.
      </P>

      <H3>Stopping the assistant</H3>
      <P>
        <strong>Stop the assistant</strong> is at the top of the page: say yes, and it works at once. Guests who write
        are then given your phone number, once a day. Someone who can change numbers switches it on again
        under <strong>Numbers</strong>.
      </P>

      <H3>Connecting a number</H3>
      <P>You need these from Meta, the company behind WhatsApp:</P>
      <ol className="list-decimal pl-5 space-y-1 text-sm mb-4">
        <li>A phone number that isn&apos;t on WhatsApp yet and can take a call or a text. Your present WhatsApp number can&apos;t be used yet.</li>
        <li>A Meta business account in your restaurant&apos;s own name, and in it an app with WhatsApp added.</li>
        <li>From that app: the <strong>Phone number ID</strong>, a permanent <strong>access token</strong> and the <strong>App secret</strong>.</li>
      </ol>
      <P>
        On the <strong>Numbers</strong> tab press <strong>Connect a number</strong> and fill them in. Then copy
        the <strong>Callback URL</strong> and the <strong>Verify token</strong> shown there into your app at Meta
        (WhatsApp, Configuration), and subscribe to <strong>messages</strong>. Press{' '}
        <strong>Check the key with Meta</strong>, switch <strong>The assistant answers</strong> on, press Save,
        and write to the number yourself.
      </P>
      <InfoBox type="warn">
        Never send these keys to anyone in a message. They are kept sealed here and are never shown again.
      </InfoBox>
      <InfoBox type="warn">
        Before guests use it, check the allergens on every dish: the assistant&apos;s answers are only as good as they are.
      </InfoBox>

      <H3>What it costs, and the limits</H3>
      <P>
        Meta charges your business for each message sent after the first 1,000 a month, on the card in your Meta
        account. Set the most you want to send in a month on the number. When that is reached, or the assistant&apos;s
        own allowance for the month is used up, guests are given your phone number until the next month. One guest who
        sends a great many messages is answered with your number until they slow down.
      </P>

      <H3>How long chats are kept</H3>
      <P>
        As long as Pepper&apos;s chats: set it on the Pepper page, under Settings (90 days unless you change it). Erasing a customer
        on the Customers page deletes their WhatsApp chats too, and exporting their data includes them. Disconnecting a
        number deletes all its chats; the bookings stay.
      </P>

      <H3>Who can see it</H3>
      <P>
        Under <strong>Roles and access</strong>, Guest chats at View reads the chats, Use can also stop the assistant and mark a
        chat as dealt with, and Manage connects and changes numbers. Someone limited to certain venues reads the chats of numbers
        that belong to those venues, and can&apos;t stop a number.
      </P>
    </section>
  )
}
