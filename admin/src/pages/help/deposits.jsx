// src/pages/help/deposits.jsx
// The Help page's "Deposits & Payments" section. Help.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, InfoBox } from './parts.jsx'

export const id = 'deposits'
export const label = 'Deposits & Payments'
export const order = 110

// ── DEPOSITS ────────────────────────────────────
export function Section() {
  return (
    <section id="deposits" data-help="">
      <H2>Deposits &amp; Payments</H2>
      <P>
        A venue can take a deposit when guests book online. The guest pays by card in the booking
        widget, and the money goes straight to your Stripe account (the one you set up for online
        orders). Bookings your staff add on the Timeline or the Bookings page take no deposit when they are made,
        but you can ask for one afterwards with a pay link (below). Instead of a deposit, a venue can hold the
        guest&apos;s card and charge only if they don&apos;t come.
      </P>

      <H3>Turning deposits on</H3>
      <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>
          Connect your Stripe account first: <strong>Online orders</strong> &gt; <strong>Online ordering setup</strong> &gt;{' '}
          <strong>Your Stripe account</strong> &gt; <strong>Connect Stripe</strong>. Guests can&apos;t pay a deposit
          until Stripe says your account can take payments. If the platform has set your group to use its own Stripe
          account, add that account&apos;s keys there instead (see Online Orders, Your own Stripe account): deposits are
          then paid to it in the same way, once Stripe says that account can take payments (with live keys; test keys
          take test deposits).
        </li>
        <li>Open <strong>Booking rules</strong>, pick the venue and tick <strong>Take a deposit with online bookings</strong>.</li>
        <li>Choose <strong>One amount per booking</strong> or <strong>An amount per guest</strong>, and type the amount in pounds (for example 10 or 7.50).</li>
        <li>
          Under <strong>Refunded when the guest cancels at least this many hours before</strong>, type the hours
          (for example 24). Leave it empty to keep the deposit whenever a guest cancels.
        </li>
        <li>Press <strong>Save deposit rules</strong>.</li>
      </ol>

      <H3>A deposit by party size or by sitting (bands)</H3>
      <P>
        Under the amount, <strong>Bands by party size and sitting</strong> lets the deposit depend on the booking.
        Press <strong>Add a band</strong> for each rule, for example:
      </P>
      <ul className="space-y-1 text-sm text-muted-foreground list-disc list-inside ml-2 mb-4">
        <li>Guests from 1 to 5, Asks: Nothing.</li>
        <li>Guests from 6 to 9, Asks: Per guest, 10.</li>
        <li>Guests from 10, to left empty (any size above), Asks: Per guest, 20.</li>
      </ul>
      <P>
        Give a band <strong>Times from</strong> and <strong>until</strong> to make it one sitting: for example
        dinner from 17:00 until 23:00, Per booking, 15. The bands are checked from the top, and the first one
        that fits the party (and the booking&apos;s time, when the band has times) sets the deposit, so put the most
        particular bands first. Drag a band by its grip to move it. A party no band fits pays the amount above it; with
        bands you can leave that amount empty, and they pay nothing. <strong>Try it</strong> under the bands shows
        what a party of that size at that time would pay. Nothing changes until you press{' '}
        <strong>Save deposit rules</strong>. In the widget the guest sees the deposit for their party and time once
        they pick the time; a party that pays nothing books as usual.
      </P>
      <InfoBox type="warn">
        While deposits are on and Stripe isn&apos;t connected (or not ready yet), the Booking rules page says so in
        amber, and guests can&apos;t book that venue online at all: the widget asks them to phone instead.
      </InfoBox>

      <H3>What the guest sees</H3>
      <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>The widget says a deposit is taken (for example &quot;A deposit of £5.00 a guest&quot;) when they choose the party size.</li>
        <li>They pick a date and time, then type their details. Email is needed for a deposit: Stripe sends the receipt there.</li>
        <li><strong>Continue to payment</strong> holds the table for 15 minutes while they pay with card, Apple Pay or Google Pay.</li>
        <li>Once Stripe confirms the payment, the booking is made and the confirmation page shows the deposit paid.</li>
        <li>If they go back or give up, the table is let go and nothing is charged.</li>
      </ol>
      <P>
        The booking is only made once Macaroonie has checked with Stripe that the money was taken; what the guest&apos;s
        browser says is never enough. If the payment goes through but the table was taken in the meantime (the guest
        waited far too long), the deposit is refunded straight away and the guest is asked to pick another time.
      </P>

      <H3>When a guest cancels</H3>
      <P>
        Guests can cancel from the link in their confirmation email. If they cancel at least the hours you set before
        the booking, the deposit goes back to their card by itself, and the page tells them so. Later than that (or if
        you left the hours empty), the deposit is kept, and the page says that before they confirm.
      </P>

      <H3>Asking for a deposit after booking (a pay link)</H3>
      <P>
        Any booking still ahead can be asked for a deposit, phone and walk-up bookings included. Open the booking
        (the drawer on the Timeline or Bookings page, or the booking on the phone) and press{' '}
        <strong>Ask for a deposit…</strong>. The amount comes from the venue&apos;s deposit rule (bands included); change
        it if you need to. Optionally set <strong>Pay by</strong> (the venue&apos;s time). With <strong>Email the link</strong>{' '}
        ticked the guest gets an email with a <strong>Pay your deposit</strong> button; you also see the link once, with
        <strong> Copy link</strong>, to send another way (a booking with no email gets only the link).
      </P>
      <ul className="space-y-1 text-sm text-muted-foreground list-disc list-inside ml-2 mb-4">
        <li>The link opens a page with the booking, the amount and the refund rule, and Stripe&apos;s card form. Once Stripe confirms the payment the booking shows <strong>Deposit</strong> paid, as a widget deposit does, and refunds work the same way.</li>
        <li>While it waits the booking shows <strong>Deposit asked</strong>. <strong>Send again</strong> emails a new link (the old one stops working); <strong>Cancel request</strong> (asked twice) stops it.</li>
        <li>If the pay-by time passes unpaid, the request is marked expired and the booking shows <strong>Deposit not paid</strong> in amber. The booking itself is never cancelled: call the guest, ask again, or cancel it yourself.</li>
        <li>A booking can have one request at a time. Cancelled or expired requests stay in the booking&apos;s history.</li>
      </ul>
      <P>
        The design of the email is the <strong>Deposit request</strong> email on the Guest emails page.
      </P>

      <H3>Holding a card instead (no-show fee)</H3>
      <P>
        On <strong>Booking rules</strong>, set <strong>Charge or hold the card</strong> to <strong>Hold a card (no-show fee)</strong>.
        The amount (and the bands) is then the fee for a no-show. Guests booking online see the policy words and tick
        that they agree before they give their card; nothing is charged. The words are kept with the booking, with
        when they agreed. A pay link asks for a card the same way.
      </P>
      <P>
        Under <strong>A cancel can be charged when it is less than this many hours before</strong>, type the hours (for
        example 24), or leave it empty to charge only a no-show. A cancel earlier than that is never charged.
      </P>
      <ol className="space-y-2 text-sm text-muted-foreground list-decimal list-inside ml-2 mb-4">
        <li>Mark the booking <strong>No-show</strong> (or it is cancelled late).</li>
        <li>Owners and admins see <strong>Charge no-show fee…</strong> (or <strong>Charge late cancel fee…</strong>) in the booking. The amount is the fee the guest agreed to; you can charge less, never more.</li>
        <li>Press <strong>Yes, charge it</strong>. The fee shows on the booking like a deposit and can be refunded the same way.</li>
        <li>If the booking says <strong>Charging the fee…</strong> (Stripe didn&apos;t answer, or the bank is still processing it), press <strong>Charge again</strong>: it checks first and never charges the card twice.</li>
      </ol>
      <InfoBox type="warn">
        Some banks want the cardholder to approve a charge themselves. A charge made after the visit can&apos;t ask them,
        so it fails, and the booking says so in words (nothing is charged): ask the guest to pay another way. A
        declined card is said the same way.
      </InfoBox>

      <H3>Refunding a deposit yourself</H3>
      <P>
        Open the booking (Timeline or Bookings). The <strong>Deposit</strong> part of the booking shows what was paid,
        anything refunded and the cancellation rule. Owners and admins see <strong>Refund…</strong>: leave the amount
        empty to refund all that is left, or type part of it (for example 5), then press <strong>Yes, refund</strong>.
        You can refund in several parts. The money goes back to the guest&apos;s card, usually within 5 to 10 working days.
        A deposit is refunded on the Stripe account it was paid to, even after you unlink it or connect another
        account. One paid before your group moved between Stripe Connect and its own Stripe account (or another
        account of its own, or a test deposit after changing to live keys) can&apos;t be refunded here, and the booking
        says to refund it in that account&apos;s Stripe dashboard.
      </P>
    </section>
  )
}
