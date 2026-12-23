// src/pages/docs/booking-deposits.jsx
// The Docs page's "Booking deposits: bands and modes" section (bookings wave
// 4, 23 Dec 2026). The first deposit flow (migration 220) is in API, Booking
// deposits. Docs.jsx gathers every file in this folder (except parts.jsx)
// and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'booking-deposits'
export const label = 'Booking deposits: bands and modes'
export const order = 125

export function Section() {
  return (
    <section id="booking-deposits" data-doc="">
      <H2>Booking deposits: bands and modes</H2>
      <P>
        What a booking asks the guest for is one rule, <Mono>shared/deposits.js</Mono> (rule 12), read by the API
        (<Mono>services/depositSvc.js</Mono>) and the admin (the Booking rules page&apos;s Try it). The widget&apos;s
        deposit flow itself (hold, PaymentIntent, confirm, webhook, refunds) is in API, Booking deposits.
      </P>

      <H3>Bands by party size and by sitting (migration 390)</H3>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['deposit_rules.bands', "jsonb list (CHECK an array): { min_covers, max_covers (null = no top), from_time, until_time ('HH:MM' or null), type: none | fixed | per_cover, amount (pounds, null for none) }. Checked top to bottom; the first band that fits the party, and the booking's time when it names times (a sitting), wins; none fits = the rule's own deposit_type and deposit_amount. A deposit venue needs an amount of its own or at least one band (deposit_rules_amount_check, relaxed by 390): with bands the amount may be empty (parties no band fits pay nothing)."],
          ['depositPlan(rule, covers, time)', "shared/deposits.js: { pence, each_pence, type, band (index or null), collect, currency }. depositFor() is its pence. Times: from included, until not, from after until runs past midnight; a band with times never fits when no time is given. bandFits(), bandFor(), asksAnything(), bandProblems() (each problem { index, field, message }), cleanBand(), bandText(), timeOfDay(instant, tz) (the venue's clock), money()."],
          ['depositFor(rule, covers, time) / depositAt(rule, covers, startsAt, tz)', "services/depositSvc.js: the API's callers. startDeposit() and the widget's hold and free /confirm use depositAt() with the hold's starts_at on the venue's clock (venues.timezone)."],
          ['POST /api/venues/:id/deposit-rules', "The whole rule with bands (a save replaces them, rule 13), rules Manage. 422 'Band 2: ...' with problems from bandProblems(); 422 when deposits are on with no amount and no band. PATCH takes bands alone too."],
          ['GET /widget-api/venues/:id/deposit?time=HH:MM&covers=N', "depositQuote(): { pence, each_pence, type, currency, refund_hours_before } for that party at that time. The widget asks it on its details step (quoteKey(), needQuote() in reservations_widget.eta); pence 0 books free."],
          ['GET /widget-api/venues/:id', "deposit (depositPublic()) adds banded: with bands type and amount_pence are null (the amount depends on the party and time); required is asksAnything(). The reservations page (siteRenderer.js) reads bands the same way."],
          ['Admin', "Rules.jsx Deposit card: DepositBands.jsx (components/bookings): a row per band with a grip (@dnd-kit, Pointer and Touch sensors), guests from and to, times from and until, Asks (Nothing, An amount a booking, An amount a guest), Amount, a two-tap Remove; Add a band; Try it (guests and a time, depositPlan()). The bands are sent with Save deposit rules (bandsToSend())."],
        ]}
      />

      <H3>Test or live mode on holds (migration 390)</H3>
      <P>
        <Mono>booking_holds.stripe_livemode</Mono> is stored by <Mono>startDeposit()</Mono> with the PaymentIntent (from
        its <Mono>livemode</Mono>, else <Mono>stripeFor().livemode</Mono>), as <Mono>payments</Mono> and{' '}
        <Mono>voucher_sales</Mono> keep theirs. <Mono>cancelDepositIntent(tenantId, hold)</Mono> and{' '}
        <Mono>confirmDeposit()</Mono> pass it to <Mono>stripeForAccount()</Mono>: after the group&apos;s or the platform&apos;s
        keys moved between test and live, Stripe is not asked. The cancel answers <Mono>{'{ words }'}</Mono> (
        <Mono>stripeRefusal()</Mono>, logged by both DELETE hold routes), the confirm a 409{' '}
        <Mono>stripe_elsewhere</Mono> (call the restaurant), and asking for the payment form again makes a new
        PaymentIntent in the mode used now and leaves the old one alone. A hold from before 390 has no mode and isn&apos;t
        checked.
      </P>
    </section>
  )
}
