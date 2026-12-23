// src/pages/docs/booking-deposits.jsx
// The Docs page's "Booking deposits: bands and modes" section (bookings wave
// 4, 23 Dec 2026: bands, test or live holds, deposit links, card holds). The first deposit flow (migration 220) is in API, Booking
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
          ['Admin', "Rules.jsx Deposit card: DepositBands.jsx (components/bookings): a row per band with a grip (@dnd-kit, Pointer and Touch sensors), guests from and to, times from and until, Asks (Nothing, Per booking, Per guest), Amount, a two-tap Remove; Add a band; Try it (guests and a time, depositPlan()). The bands are sent with Save deposit rules (bandsToSend())."],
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

      <H3>Deposit links (migration 391)</H3>
      <P>
        Staff ask for a deposit (or a card, by the venue&apos;s <Mono>collect</Mono>) on any booking still ahead, staff
        bookings too. <Mono>services/depositRequestSvc.js</Mono> keeps a <Mono>deposit_requests</Mono> row (forced RLS)
        with only the sha256 of the link&apos;s token (<Mono>randomBytes(24)</Mono>, base64url, 32 characters): the link
        is answered once, and Send again makes a new one.
      </P>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['deposit_requests', "kind deposit | card_hold, source link | widget, amount_pence, currency, token_hash (unique), status open | paid | card_held | charged | expired | cancelled, pay_by, expired_at, refund_hours_before and cancel_charge_hours (the rule when asked), policy and agreed_at (card holds), stripe_account / stripe_livemode / stripe_pi_id / stripe_si_id / stripe_customer / stripe_payment_method, payment_id, charge_error, charge_tries, emailed_at, email_error. One live request a booking (deposit_requests_one_live: status not cancelled or expired). Report decision: out (bookings catalogue), the money is the payments subject."],
          ['GET /api/deposit-requests?booking_id=', "bookings View: { request (the latest, requestView(): no token), quote (quoteFor(): the rule's kind and amount for the booking's party and time), online (stripeFor().ready), why (can't ask, words), email }."],
          ['POST /api/deposit-requests', "bookings Manage: { booking_id, amount_pence?, pay_by?, send_email? } -> 201 { request, link, emailing }. 422 for a closed or started booking, one with a payment, no amount when the rule asks nothing, under 30p, a pay_by past or after the booking; 409 request_exists. The email is sent after the commit (sendRequestEmail(): the booking.deposit_request kind, email_log template_type deposit_request) and its result kept on the request."],
          ['POST /api/deposit-requests/:requestId/resend | /cancel', "bookings Manage. Resend: a new token (the old link 404s), emailed again. Cancel: open or card_held -> cancelled, its PaymentIntent or SetupIntent cancelled (best effort, in its mode)."],
          ['GET /manage/pay/:token', "The guest's page (routes/depositLink.js, views/bookings/pay.eta; registered at /manage/pay beside the manage page, on the group's site from guestManageOrigin()): the booking, the amount, the refund words or the policy words with an I agree tick, Stripe's Payment Element. Closed states in words (paid, card saved, cancelled, expired, booking closed). no-store, no-referrer."],
          ['POST /manage/pay/:token/start', "startRequest(): a PaymentIntent (metadata kind deposit, request_id, booking_id, tenant_id, venue_id; allow_redirects never) or, for a card hold once agreed (422 code agree before), a Stripe customer and a SetupIntent (usage off_session), on stripeFor(); the request's own reused while payable on the same account and mode."],
          ['POST /manage/pay/:token/confirm', "{ intent }: read back from Stripe in the request's mode, then settleRequestIntent(): one per PaymentIntent (advisory lock), a payments row (kind deposit, refund_hours_before from the request) and status paid; a SetupIntent sets card_held with its payment method. A payment on a cancelled request or a booking already paid is refunded (409 refunded). 202 while processing, 402 failed."],
          ['Webhook', "depositWebhook() takes payment_intent.succeeded and setup_intent.succeeded (stripeEvent() hands SetupIntents with metadata kind deposit too; OWN_EVENTS adds setup_intent.succeeded: an own endpoint made before gets it when the keys are saved again). metadata request_id, or a SetupIntent, goes to requestEvent()."],
          ['Expiry', "sweepRequests() in the minute hold sweep (jobs/hold-sweep.js): open requests past pay_by -> expired (expired_at), open ones of a closed or started booking -> cancelled; their intents cancelled; the booking broadcast. The pay page marks one past pay_by itself. Never cancels the booking."],
          ['Staff rows', "staffRows() in routes/bookings.js adds payment_kind and deposit_request ({ id, kind, status, amount_pence, currency, pay_by, charge_error }, the latest). The payments join is the booking's newest payment (LATERAL)."],
          ['Admin', "components/bookings/DepositRequestPanel.jsx (the drawer and the phone sheet): Ask for a deposit (amount from quote, Pay by on the venue's clock with venueInstantIso(), Email the link), Copy link, Send again, Cancel request (twice), Charge no-show / late cancel fee (owner or admin, twice, up to the fee). DepositChip: Deposit asked, Deposit not paid (amber), Card held, on the drawer, the Bookings list and the phone sheet."],
        ]}
      />

      <H3>Card holds and the no-show fee (migration 391)</H3>
      <DataTable
        head={['Part', 'What it does']}
        rows={[
          ['deposit_rules.collect, cancel_charge_hours', "collect charge | card_hold; cancel_charge_hours (>= 1, null = only a no-show). The amount the rule works out (bands included) is the fee. depositPublic() adds collect and cancel_charge_hours; depositQuote() adds collect and policy (cardPolicyText())."],
          ['Widget', "startDeposit() at a card hold venue calls startCardHold(): first { mode: setup, needs_agreement, policy } (nothing made), then with agreed true a customer and a SetupIntent; the hold keeps stripe_si_id, card_policy and card_agreed_at. .../deposit/confirm takes setup_intent: confirmCardHold() reads it, settleCardHold() books the hold (confirm_hold(..., allow_expired)) with a card_hold request (source widget, status card_held). A table gone meanwhile: 409, nothing charged. reservations_widget.eta: renderAgree() (the words, the tick, Agree and add my card), then confirmSetup()."],
          ['POST /api/deposit-requests/:requestId/charge', "Owner or admin + bookings Manage, { amount_pence? } up to the fee. chargeHeldCard(): the booking No-show (kind no_show) or cancelled with lateCancel(cancel_charge_hours, starts_at, cancelled_at) (kind late_cancel); an off-session PaymentIntent (customer, payment_method, off_session, confirm; idempotency per try); success -> payments row of that kind and status charged. requires_action or authentication_required -> 422 charge_failed in words (ACTION_WORDS), a decline in Stripe's words; kept in charge_error. 409 once charged."],
          ['Fix round (review)', "chargeHeldCard() claims the request (card_held -> charging, guarded; 409 code charging while the claim is under a minute old), keeps charge_key per request and amount (new only after a card's refusal or requires_action), keeps the claim on a timeout or 5xx (502 charge_unknown: Charge again repeats the same call), stores charge_pi_id for processing (202; Charge again reads it back; the webhook settles metadata charge via requestEvent()). recordCharge() writes with ON CONFLICT DO NOTHING. settleRequestIntent() refunds (REFUNDED_WORDS) a payment on a request not open, a closed or started booking, or a booking already paid; closeRequestsFor() on a cancel; closedFor() lets an expired link's payment go; a webhook's account must be the row's, else stripeFor().account_id. booking_holds.card_currency and card_cancel_hours carry the agreed terms. payments_one_fee_per_booking is on no_show and late_cancel only; staffRows() reads the newest payment."],
          ['bookings.cancelled_at', "Set by the trigger trg_bookings_cancelled_at when the status becomes cancelled (any path), cleared when it leaves it."],
          ['payments.kind', "deposit | no_show | late_cancel. Refunds as any deposit (POST /api/payments/:id/refund). The manage page's deposit line shows deposits only."],
        ]}
      />
    </section>
  )
}
