// src/pages/help/customer-displays.jsx
// The Help page's "Customer displays" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox, DataTable } from './parts.jsx'

export const id = 'customer-displays'
export const label = 'Customer displays'
export const order = 395

export function Section() {
  return (
    <section id="customer-displays" data-help="">
      <H2>Customer displays</H2>
      <P>
        A customer display is a screen that faces the guest. Linked to a till or a kiosk, it shows that
        order as it is made: the dishes, discounts, the total, what is left to pay, the change and a thank
        you. On its own it shows a welcome page: your pictures, a few words, or a form for the newsletter.
        If it is a touch screen, guests can type their email address, sign, or answer a question on it.
      </P>

      <H3>Adding a customer display</H3>
      <ol className="list-decimal ml-5 space-y-2 text-sm text-muted-foreground mb-4">
        <li>On the display itself, open <strong>customerdisplay.macaroonie.com</strong> in Chrome. Any tablet, small till display or computer screen will do. With Macaroonie Player, the Android app, pick <strong>Customer display</strong> instead (from version 1.5 of the app; an older one opens the address in Chrome). It shows a code.</li>
        <li>In Macaroonie go to Store tech &rarr; <strong>Customer displays</strong>, pick the venue at the top of the page and press <strong>Add a customer display</strong>. Type the code, or scan its QR code with a phone.</li>
        <li>Give it a name, choose the till or kiosk under <strong>Shows the order on</strong> (or none, and it works on its own), and choose its design.</li>
      </ol>
      <P>
        No display yet? <strong>Link it later</strong> adds it now with its settings; <strong>Link a
        device</strong> on its row does the rest when it is there. A till or kiosk can have more than one
        display. To change what a display follows or which design it shows, press <strong>Settings</strong> on
        its row.
      </P>

      <H3>Making a design</H3>
      <P>
        Store tech &rarr; <strong>Customer display designer</strong> holds the designs. They are shared by
        every venue, and a display shows the one picked in its settings, or the first. Press <strong>New
        design</strong>, name it and choose what to start from: a tablet beside the till, an upright tablet, a
        small till display or a newsletter sign-up.
      </P>
      <P>
        <strong>The screen.</strong> Under Screen, choose a size from the list, or type its width and height
        in pixels. <strong>Proportion</strong> (16:9, 4:3 and so on) changes the shape and keeps the longer
        side. <strong>Turn it</strong> swaps lying down and standing up. If a display&apos;s own screen is
        another shape, the whole design still shows, with bars at the sides, and the Customer displays page
        says so.
      </P>
      <P>
        <strong>The four pages.</strong> The tabs over the picture choose which page you are changing.
      </P>
      <DataTable
        head={['Page', 'When guests see it']}
        rows={[
          ['Welcome', 'Nobody is being served, or the display is on its own.'],
          ['Order', 'An order is on the till or kiosk.'],
          ['Paying', 'Pay is open on the till, or the guest is paying at the kiosk.'],
          ['Thank you', 'The order was paid. It goes back to Welcome after the seconds you set.'],
        ]}
      />
      <P>
        <strong>What is on a page.</strong> Add a zone, drag it where you want it, and drag its corner to make
        it bigger or smaller. Tap it to change its words, colours and text size. Two zones can&apos;t lie over
        each other: the designer tells you, and the design can&apos;t be saved until you move one. Nothing
        changes on the displays until you press <strong>Save</strong>; then they change by themselves.
      </P>
      <DataTable
        head={['Zone', 'What it does']}
        rows={[
          ['The order', 'The dishes with their prices, as staff add them.'],
          ['Totals', 'Discounts, charges, the total and what is paid.'],
          ['One big amount', 'The total, what is left to pay, or the change.'],
          ['Pictures', 'One picture from Media, or several taking turns.'],
          ['Words', 'A greeting or a note. {venue} and {order_no} are filled in.'],
          ['Clock', 'The time at the venue.'],
          ['QR code', 'A web address guests scan with their phone.'],
          ['Email box', 'A guest types their email address, for the receipt or for the newsletter.'],
          ['A question', 'A question with two to four answers to tap.'],
        ]}
      />

      <P>
        <strong>Colours and fonts.</strong> A new design starts in your brand&apos;s colours and fonts, from Brand
        &amp; theme. To put them on a design you have already, open it and press <strong>Use the brand</strong>{' '}
        under This design, check it, then save. Fonts you uploaded yourself work too: they are first in the font
        lists. A colour you picked for one zone stays, unless its words couldn&apos;t be read any more. When you
        change the brand later, a design keeps what it has until you press Use the brand again, there or for
        several designs at once on Brand &amp; theme &rarr; Other designs.
      </P>

      <H3>Asking the customer from the till</H3>
      <P>
        On a till with a display, open the order and press <strong>More</strong>, then <strong>Ask the
        customer</strong>. Choose their email address for the receipt, a signature, or one of the questions in
        the display&apos;s design. The display shows it straight away, and the till says when they have
        answered. You can carry on with the order meanwhile, or press <strong>Stop asking</strong>. The guest
        can always say No thanks.
      </P>
      <P>
        An email address typed before the order is paid is used when it is: the receipt goes by itself. A
        kiosk asks its own questions on its own screen, so its display only shows the order.
      </P>
      <InfoBox type="warning">
        A signature on the display is not a signature for a card payment. If a card needs one, the card
        machine asks for it. Use this for things like an account order or a delivery that someone signs for.
      </InfoBox>

      <H3>What guests entered, and how long it is kept</H3>
      <P>
        Open the check in Money &rarr; <strong>Till reports</strong>, Checks. <strong>From the customer
        display</strong> shows the signature and the answers. Anyone who manages Till reports can delete one.
      </P>
      <DataTable
        head={['What', 'How long']}
        rows={[
          ['Email for a receipt', 'Used to send the receipt, then forgotten.'],
          ['Email for the newsletter', 'On your Customers list, with when they agreed, until they leave the newsletter or you erase them.'],
          ['Signature', '90 days, then it is deleted by itself.'],
          ['An answer', '400 days, then it is deleted by itself.'],
        ]}
      />
      <P>
        Asking for a receipt never puts anyone on the newsletter. That needs a box of its own, or a tick the
        guest puts in themselves. What a guest types or draws is cleared when they send it, when they say No
        thanks, when the next order starts, and after a minute untouched. At a practice location no email is
        sent and nobody joins the newsletter.
      </P>
      <P>
        Anonymising a customer in Customers also deletes what they entered on a display, where Macaroonie
        knows it was them. A signature on an order with no customer named can&apos;t be found by a name: delete
        it from the check, or it goes after 90 days.
      </P>

      <H3>If a display doesn&apos;t show the order</H3>
      <P>
        Check on the Customer displays page that its row names the right till or kiosk. With no internet the
        display shows its Welcome page rather than an old total, and the till works as always. When the
        connection is back it catches up by itself. If a till is switched off in the middle of an order, its
        display goes back to Welcome after 15 minutes.
      </P>
    </section>
  )
}
