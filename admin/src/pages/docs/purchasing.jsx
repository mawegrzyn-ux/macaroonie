// src/pages/docs/purchasing.jsx
// The Docs page's "Purchasing" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'purchasing'
export const label = 'Supplier orders'
export const order = 250

// ── PURCHASING ────────────────────────────────
export function Section() {
  return (
    <section id="purchasing" data-doc="">
      <H2>Supplier orders</H2>
      <P>
        Ordering from suppliers (migration 153), replacing order sheets (their tables and data were
        dropped: pre-prod, start fresh). Modelled on the COGS tool's inventory: an item never stores a
        cost; what it costs comes from its supplier quotes. Three API files, every query filtering{' '}
        <Mono>tenant_id</Mono> itself: <Mono>routes/inventory.js</Mono> (<Mono>/api/inventory</Mono>:
        categories, items, quotes, venue prices, preferred quotes, price history, import),{' '}
        <Mono>routes/suppliers.js</Mono> (<Mono>/api/suppliers</Mono>) and{' '}
        <Mono>routes/purchasing.js</Mono> (<Mono>/api/purchasing</Mono>: lists, orders, purchase
        orders, receiving). Shared logic in <Mono>services/purchasingSvc.js</Mono>; the pack maths,
        quote choice, totals and delivery dates in <Mono>shared/procurement.js</Mono>, used by the API
        and the admin alike.
      </P>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['inv_categories', 'Tenant-wide, reorderable. 12 defaults (migration 153 for existing tenants, seedInventoryCategories() for new ones).'],
          ['inv_items', 'name, category, base_unit (g | ml | each), storage (ambient | chilled | frozen), code, notes, is_active. No price.'],
          ['suppliers', 'Contact, email + cc_emails, account_ref, send_method (email | print | excel | pdf), email_attachment (none | pdf | excel), cutoff_time, lead_days, delivery_days int[] (0 = Sunday), min_order, delivery_charge, ref_required (migration 233: marking an order sent needs their supplier_ref).'],
          ['supplier_venues', 'Per-venue account_ref, delivery_days, cutoff_time, lead_days (migration 233, 0-30); null = the supplier\'s own. Delivery details that exist only per venue (migration 233): delivery_phone, driver_instructions, slot_from / slot_to (time; either may be null, from < to).'],
          ['inv_quotes', 'An item as one supplier sells it: supplier_code, product_name (the supplier\'s own name or brand, migration 197; copied onto PO lines and printed on the supplier\'s copy), pack_name, pack_count x pack_qty pack_unit, pack_base_qty (base units per pack, computed by packBaseQty()), price per pack ex VAT, vat_rate, min_qty, order_multiple, is_active. Several per supplier allowed (two brands = two quotes).'],
          ['inv_quote_venue_prices', 'A venue\'s own price for a quote.'],
          ['inv_price_history', 'Every price a quote had (venue_id null = company price), source manual | import | invoice; po_id for a change made from a delivery\'s invoice (migration 197); pack_base_qty, the pack it was for (migration 315: a pack change is a row of its own; recordPrice(..., packBaseQty)). Every route that writes a price calls priceChanged() after its row (inventory phase 7b, Docs: Price creep and cost alerts).'],
          ['inv_preferred', 'Chosen quote per item: venue_id null = company default, else per venue. Partial unique indexes.'],
          ['order_lists / order_list_venues / order_list_items / order_list_pars', 'Mixed-supplier lists, the venues on each, items in order, par per venue in BASE units (so a pack change keeps it).'],
          ['supply_orders / supply_order_lines', 'A venue filling in a list: draft, requested (waiting for approval, migration 180) or submitted. requested_by / requested_at, requested_lines ({ item_id: { qty, quote_id } }: what was asked for), supplier_options ({ supplier_id: { delivery_date, notes } } wanted), returned_by / returned_at / return_note (last sent back), split_from, added_to_po_ids uuid[] (open purchase orders its lines were added to when placed, migration 233). Lines keep qty in packs of quote_id (null = the resolved choice).'],
          ['purchase_orders', 'One per supplier per submitted order. number (per tenant: order 12 on a screen, by orderNo() / orderNoIn() / itsName() / itsNo(); PO-00012 on paper, emails and files, by poNumberLabel(); all in shared/procurement.js), status to_send | sent | received | cancelled, delivery_date, totals, sent_at/by/via/to, send_error, received_at/by, is_generated; requested_by (who asked, when it went through approval), amended_at / amended_by (changed after sending: a split), split_from (migration 180); supplier_ref (the supplier\'s own order reference, migration 233, indexed on lower()); sent_via email | print | excel | pdf | phone | website | other.'],
          ['purchase_order_lines', 'Copies of name, category, storage, product_name, pack label, pack_base_qty, price, VAT at ordering time; qty; received_qty, receive_status, receive_note. Migration 197: invoice_id, invoice_name, invoice_code, invoice_pack, invoice_price (per pack ex VAT), invoice_vat_rate (what the invoice said); invoice_qty (packs charged) and invoice_idxs (which lines of the reading), migration 411; price_missing (booked in with nobody knowing its price: null cost on the ledger until PUT /pos/:id/prices); added_on_receipt (arrived but not ordered: qty 0, the qty CHECK allows 0 only for these); pack_spec { name, count, qty, unit } (the pack as invoiced, for adding it to the price list).'],
          ['purchasing_settings', 'One row per tenant (migration 238, forced RLS; no row = defaults): receive_without_order off | anyone | approvers, place_up_to (migration 408), updated_by / updated_at.'],
          ['no_order_rules', 'Migration 411 (forced RLS): a venue\'s or a supplier\'s own answer (venue_id or supplier_id, who off | anyone | approvers), read by noOrderWho() in shared/procurement.js: the supplier\'s, else the venue\'s, else the group\'s.'],
          ['purchase_order_emails', 'One row for each time an order was asked to be emailed (migration 408, forced RLS): status waiting | sending | sent | failed | unsure | dropped, asked_by / _at, claimed_at, finished_at, sent_to, error.'],
          ['purchase_orders.no_order', 'Migration 238: made when a delivery was booked in without an order. Received from the start, never sent; its lines are what arrived (qty = received_qty), its totals at the prices paid, delivery_date the day it arrived.'],
          ['purchase_invoices', 'An invoice read by Pepper while booking in (migration 197, forced RLS; po_id NULL with venue_id + supplier_id for a delivery without an order until it is saved, migration 238): po_id, files [{ name, key, media_type, bytes }] (private, services/privateStore.js; the key never leaves the API), kind invoice | credit_note and return_id (migration 411), supplier_name, invoice_number, invoice_date, prices_include_vat, subtotal, vat, delivery_charge, total, lines (jsonb, toInvoice() output), notes, read_by / read_at, applied_by / applied_at (set when a receive uses it).'],
          ['fs_delivery_checks.purchase_order_id', 'The H&S delivery check written by receiving (unique per PO).'],
        ]}
      />
      <H3>Which quote is ordered</H3>
      <P>
        <Mono>chooseQuote(quotes, venueId, preferred)</Mono>: the venue's preferred quote, else the
        company default, else the cheapest per base unit at that venue (<Mono>quotePrice()</Mono>: a
        venue price wins over the company price). Only active quotes of active suppliers count
        (<Mono>loadItemQuotes()</Mono>). A draft line can pin another quote (<Mono>quote_id</Mono>);
        <Mono> resolveQuotes()</Mono> does the rest.
      </P>
      <P>
        <Mono>GET /api/purchasing/lists?venue_id=</Mono> gives each list the suppliers its items would come
        from there, by the same rule, with their next delivery, soonest first (<Mono>suppliers</Mono>:{' '}
        <Mono>id, name, next_delivery, cutoff_time, lead_days</Mono>; no prices), and the venue&apos;s{' '}
        <Mono>timezone</Mono>. Without <Mono>venue_id</Mono> it is the set-up page&apos;s list of lists.
      </P>
      <H3>Lines stay on their price (migration 232)</H3>
      <P>
        A line with a quantity on a draft or requested order is always pinned to a quote:{' '}
        <Mono>PUT /orders/:id/lines</Mono> stores the <Mono>quote_id</Mono> given, else the one the line
        already has, else the venue's usual one at that moment (migration 232 pinned lines saved before
        this the same way: the venue's preferred quote, the company's, then the cheapest per base unit).
        A later change of preferred quote never moves it. When the pinned quote, its supplier or the item
        is switched off, <Mono>loadOrder()</Mono> gives the line{' '}
        <Mono>{"gone: { why: 'price_off' | 'supplier_off', quote } | { why: 'item_off' }"}</Mono> (the old
        quote from <Mono>loadQuotesById()</Mono>, any state) and <Mono>quote: null</Mono>;{' '}
        <Mono>orderLines()</Mono> (submit, request, split) refuses with 422 code{' '}
        <Mono>order_lines</Mono> and <Mono>gone_items</Mono> / <Mono>off_items</Mono> /{' '}
        <Mono>missing_items</Mono>. The order is never placed on another price by itself. Deleting a
        quote, or a supplier with quotes, that an open order has a quantity on is a 409 code{' '}
        <Mono>on_open_order</Mono> naming the venues (<Mono>openOrderVenues()</Mono>); an item on any
        order (a PO line, or an open line with a quantity), in a recipe, or in stock (a{' '}
        <Mono>stock_count_lines</Mono> or <Mono>stock_adjustments</Mono> row, which cascade with the item) is switched
        off instead (<Mono>{'{ archived: true }'}</Mono>).
      </P>
      <P>
        Changing a quote's pack size (<Mono>PATCH /inventory/quotes/:id</Mono>, or the import matching a
        quote by supplier code) runs <Mono>keepOpenAmounts()</Mono>: open lines on it, and requests'{' '}
        <Mono>requested_lines</Mono>, are converted with <Mono>convertQty()</Mono> (the same amount or
        more in whole new packs, then <Mono>fitQty()</Mono> to the new minimum and steps); the import
        reports <Mono>order_lines_converted</Mono>. The order form does the same when a line is switched to
        another supplier or pack (<Mono>setQuote()</Mono>), and the switch window says what the quantity
        becomes. The import takes <Mono>Minimum order</Mono> and <Mono>Order in steps of</Mono> columns
        (aliases min qty, minimum, step, steps, order multiple; in packs, above 0; blank keeps the stored
        value). The quantity stepper (<Mono>QtyStepper</Mono> with <Mono>min</Mono>) goes from 0 straight
        to the minimum and below it back to 0.
      </P>
      <H3>Delivery days</H3>
      <P>
        One rule, <Mono>deliveryDayProblem(settings, date, now, name)</Mono> in{' '}
        <Mono>shared/procurement.js</Mono>, used by the screens and the API: <Mono>past</Mono> (before the
        venue's today), <Mono>closed</Mono> (<Mono>supplierClosedOn()</Mono>: one of the supplier&apos;s{' '}
        <Mono>supplier_closures</Mono>, or a bank holiday when <Mono>suppliers.no_bank_holidays</Mono>, migration 407;
        the holidays are <Mono>bankHolidayOn()</Mono> in <Mono>shared/holidays.js</Mono>, the sales forecast&apos;s
        rule), <Mono>not_delivery_day</Mono> (the supplier lists delivery days and this isn't
        one) or <Mono>late</Mono> (the order deadline has passed: <Mono>orderDeadline()</Mono> = the date
        minus <Mono>lead_days</Mono>, at the cutoff, or the end of that day without one; at the cutoff
        minute it has passed). <Mono>deadlineText()</Mono> words it ("order by 18:00 today"); a shared test
        checks that <Mono>nextDeliveryDate()</Mono> is always the first day from today with no problem.
        The API's <Mono>checkDeliveryDay()</Mono> (<Mono>routes/purchasing.js</Mono>) runs on submit
        (each supplier's day, a request's wanted day included), <Mono>PATCH /pos/:id</Mono> (a new date),
        and both splits: a past day is always refused; the others pass when the body says{' '}
        <Mono>agreed: true</Mono> (per supplier in <Mono>suppliers</Mono>, at the top level on PO routes),
        else 422 code <Mono>delivery_day</Mono> with <Mono>problem</Mono>, <Mono>supplier_id</Mono>,{' '}
        <Mono>delivery_date</Mono>. What was agreed is kept on the purchase order (<Mono>day_agreed_by</Mono>,{' '}
        <Mono>day_agreed_at</Mono>, <Mono>day_agreed_with</Mono> from <Mono>agreed_with</Mono>, and{' '}
        <Mono>day_agreed_for</Mono>, the problem&apos;s words) and cleared when it moves to an ordinary day.{' '}
        <Mono>nextDeliveryDate()</Mono> and <Mono>deliveryDateChoices()</Mono> skip days the supplier is closed
        (<Mono>deliversOn()</Mono>); <Mono>bankHolidayNote()</Mono> only warns where the switch is off.{' '}
        <Mono>PUT /api/suppliers/:id/closures</Mono> <Mono>{'{ closures: [{ date_from, date_to, note }] }'}</Mono>{' '}
        replaces the list (Supplier orders setup Manage). <Mono>/request</Mono> only refuses past days (the approver decides).
        Orders and PO detail carry <Mono>timezone</Mono> (and POs <Mono>cutoff_time</Mono> /{' '}
        <Mono>lead_days</Mono>) so the admin's <Mono>DayCheck</Mono> can show the same result before
        anything is sent; Pepper's place, split and change tools take <Mono>agreed_with_supplier</Mono>.
      </P>
      <H3>Placing an order</H3>
      <P>
        <Mono>POST /orders</Mono> reuses an open draft for the same venue and list. Lines save through{' '}
        <Mono>PUT /orders/:id/lines</Mono> (autosave, changed lines only; leaving <Mono>quote_id</Mono>{' '}
        out keeps the stored one). The form&apos;s <Mono>useOrderSaver()</Mono> sends one save at a time, keeps the
        lines of one that failed, and its <Mono>flush()</Mono> says whether all is saved: Review, Suggest, a
        basket and splitting stop on false, since the server reads the saved lines.
        Submit and <Mono>/request</Mono> also take <Mono>{'lines: [{ item_id, qty, quote_id }]'}</Mono>, what the review showed: 409{' '}
        <Mono>order_changed</Mono>, and nothing is done, when the order holds something else (<Mono>asShown()</Mono> in{' '}
        <Mono>shared/procurement.js</Mono>). <Mono>POST /orders/:id/submit</Mono> groups the lines with a quantity
        by their supplier, rounds each up with <Mono>fitQty()</Mono> (minimum and step), and creates one
        purchase order per supplier via <Mono>createPurchaseOrder()</Mono> (number from{' '}
        <Mono>nextPoNumber()</Mono> under an advisory lock) for the delivery date sent, else{' '}
        <Mono>nextDeliveryDate()</Mono>: at or past the cutoff counts as ordering tomorrow, then lead days,
        then the next delivery day (venue override first). The review offers the next four
        delivery days as one-tap choices (<Mono>deliveryDateChoices()</Mono> in{' '}
        <Mono>shared/procurement.js</Mono>, starting from <Mono>next_delivery</Mono>) next to the date
        button for any other date from today on. Suppliers
        with <Mono>send_method = email</Mono> get theirs in the background (Order emails, below); a failure is kept
        in <Mono>send_error</Mono> and the PO stays <Mono>to_send</Mono>. <Mono>orderLines()</Mono>{' '}
        (lines with a quantity, each with its quote, grouped by supplier) and <Mono>askForEmails()</Mono>{' '}
        (a row for each email, in the transaction) are shared by submit, request and split.
      </P>
      <H3>Approval (migration 180)</H3>
      <P>
        Module <Mono>purchasing_approve</Mono> (Order approval; owner, admin and operator manage by
        default; the migration gave every role with its own Purchasing level the same level here).{' '}
        <Mono>POST /orders/:id/submit</Mono> needs it. Without it, <Mono>POST /orders/:id/request</Mono>{' '}
        (<Mono>canDraft</Mono>: Supplier orders Use or more since 29 Nov 2026, draft only) sets status{' '}
        <Mono>requested</Mono> with <Mono>requested_lines</Mono>, <Mono>supplier_options</Mono> (days must not
        be past), the note (<Mono>notes</Mono>) and <Mono>requested_by</Mono>: the PIN person on a shared device
        (<Mono>stockPerson()</Mono>, carried as <Mono>accessOf()</Mono>&apos;s <Mono>by</Mono>; the withdraw check
        compares <Mono>requested_by</Mono> with its <Mono>ids</Mono>), else the account&apos;s email.
        A request changes only through an approver: <Mono>assertEditable()</Mono> on{' '}
        <Mono>PUT /orders/:id/lines</Mono>, <Mono>PATCH</Mono>, line and order <Mono>DELETE</Mono>,{' '}
        <Mono>/suggest</Mono> and <Mono>/reconcile</Mono> (draft: Supplier orders Use or more; requested: Order
        approval; the routes&apos; guard is <Mono>canDraftOrApprove</Mono>, and <Mono>POST /orders</Mono> is{' '}
        <Mono>canDraft</Mono>). <Mono>POST /orders/:id/return</Mono>{' '}
        (approval, a reason is required) makes it a draft with <Mono>return_note</Mono>;{' '}
        <Mono>POST /orders/:id/withdraw</Mono> (the person who asked, or an approver) makes it a draft
        without one. An approver changes a request&apos;s days and notes without placing it with{' '}
        <Mono>PATCH /orders/:id</Mono> <Mono>suppliers</Mono> (<Mono>changedOptions()</Mono>; the flag is{' '}
        <Mono>can_details</Mono>): a new day is checked by <Mono>checkDeliveryDay()</Mono> as placing is, and the option
        keeps <Mono>asked_date</Mono> (the day asked for, while the day is another one), <Mono>day_set_by</Mono>,{' '}
        <Mono>day_set_at</Mono> and <Mono>agreed</Mono>. A suggestion made before <Mono>day_set_at</Mono> no longer says
        which day the order is for (<Mono>suggestedDays()</Mono>). Placing a request starts from its <Mono>supplier_options</Mono> (the body's days
        and notes win) and copies <Mono>requested_by</Mono> onto the POs. <Mono>orderActions()</Mono>{' '}
        puts <Mono>can_edit</Mono>, <Mono>can_request</Mono>, <Mono>can_place</Mono>,{' '}
        <Mono>can_return</Mono>, <Mono>can_split</Mono>, <Mono>can_withdraw</Mono>,{' '}
        <Mono>can_delete</Mono> on every order the API returns; the admin shows only those. On a shared device
        with nobody switched in (<Mono>accessOf()</Mono>&apos;s <Mono>pinNext</Mono>, core&apos;s{' '}
        <Mono>nobodySwitchedIn()</Mono>) <Mono>can_withdraw</Mono> is offered on a request to anyone who orders,
        when the request was sent from that device (<Mono>supply_orders.requested_device_id</Mono>, core&apos;s{' '}
        <Mono>askingDevice()</Mono>); the withdraw is made with that PIN and judged on them.{' '}
        <Mono>RequestPanel</Mono> shows Take it back beside an approver account&apos;s Send back there too, and{' '}
        <Mono>ReviewModal</Mono> follows the order as read now both ways (Order from, or Send for approval).{' '}
        <Mono>GET /orders?status=requested</Mono> lists them oldest first; <Mono>/meta</Mono> has{' '}
        <Mono>can_draft</Mono> (Supplier orders Use or more: the Order tab&apos;s Start, Carry on and Order other items),{' '}
        <Mono>can_order</Mono> (Supplier orders Manage: the purchase-order side) and <Mono>can_approve</Mono>. On POs: <Mono>PUT /pos/:id/lines</Mono>, <Mono>/cancel</Mono> and{' '}
        <Mono>/split</Mono> need approval; <Mono>PATCH /pos/:id</Mono> (date, notes),{' '}
        <Mono>/send</Mono>, <Mono>/mark-sent</Mono> and <Mono>/receive</Mono> take Supplier orders or
        Order approval (manage).
      </P>
      <H3>Placing without approval, up to a value (migration 408)</H3>
      <P>
        <Mono>purchasing_settings.place_up_to</Mono> (ex VAT, delivery charges apart; null, the default: nobody).{' '}
        <Mono>mayPlace()</Mono> in <Mono>routes/purchasing.js</Mono>: Supplier orders Manage without approval places a
        draft whose value (<Mono>orderValue()</Mono>, after minimums and steps) is not over it.{' '}
        <Mono>POST /orders/:id/submit</Mono> works it out again and counts an open purchase order it would add to
        (403 <Mono>needs_approval</Mono>, no amounts in the words). <Mono>PUT /settings</Mono> leaves it alone when
        the field is missing, and refuses a change to it (403) without Order approval. A notice (<Mono>tellPeople()</Mono> in <Mono>services/notices.js</Mono>, after the
        reply, never awaited) goes to the venue&apos;s approvers when a request comes in, and to the person who
        asked when it is placed or sent back; quiet hours are theirs.{' '}
        <Mono>GET /venues/:venueId/orders-due</Mono> lists the suppliers to order from today for Today&apos;s tasks.
      </P>
      <H3>Splitting (migration 180)</H3>
      <P>
        <Mono>POST /orders/:id/split</Mono> (a request only; approval):{' '}
        <Mono>{'{ lines: [{ item_id, qty }], suppliers: { [supplier_id]: { delivery_date, notes? } } }'}</Mono>,
        a day for every supplier of a moved line, not past and not the first order's day (its{' '}
        <Mono>supplier_options</Mono> date, else <Mono>next_delivery</Mono>). Refuses moving more than a
        line holds or the whole order, and (<Mono>splitProblem()</Mono>, 422 code{' '}
        <Mono>split_qty</Mono>) a move that would leave either part of a line below the quote's minimum
        or between its steps. A line may carry <Mono>of</Mono>, the quantity the page showed on it as its window
        opened: 409 <Mono>changed_meanwhile</Mono> when it has another now, so a split sent again after a lost
        answer isn&apos;t made twice (the same on <Mono>/pos/:id/split</Mono> and <Mono>/pos/:id/move</Mono>). The new days go through <Mono>checkDeliveryDay()</Mono>. The moved
        quantities become a new <Mono>requested</Mono> order
        (same list, notes, <Mono>requested_by</Mono> / <Mono>_at</Mono>, <Mono>split_from</Mono>); both
        orders' <Mono>requested_lines</Mono> are split the same way. <Mono>POST /pos/:id/split</Mono>{' '}
        (<Mono>to_send</Mono> or <Mono>sent</Mono>; approval): <Mono>{'{ lines: [{ id, qty }], delivery_date }'}</Mono>{' '}
        makes a new PO (new number, same supplier, supply order, notes, delivery charge,{' '}
        <Mono>requested_by</Mono>, the lines' copied prices, <Mono>split_from</Mono>) and takes the
        quantities off the original (a line moved in full is deleted); both totals are recalculated. A{' '}
        <Mono>sent</Mono> original goes back to <Mono>to_send</Mono> with <Mono>amended_at</Mono> /{' '}
        <Mono>amended_by</Mono>, and when the supplier takes email both are emailed in the background
        (<Mono>results</Mono>). <Mono>poChangeNotes()</Mono> puts "Amended ... replaces any earlier copy"
        and "Split off PO-..." on the HTML, PDF and Excel copies; <Mono>sendPoEmail()</Mono>'s subject says
        Amended order. <Mono>GET /pos/:id</Mono> adds <Mono>delivery_choices</Mono>,{' '}
        <Mono>split_from_po</Mono> and <Mono>split_into</Mono>.
      </P>
      <H3>Moving part to another supplier (inventory wave 8)</H3>
      <P>
        <Mono>GET /pos/:id/other-suppliers</Mono> (who else sells its lines at the venue, with their price, pack and
        delivery days) and <Mono>POST /pos/:id/move</Mono>{' '}
        <Mono>{'{ supplier_id, lines: [{ id, qty }], delivery_date, notes?, agreed?, agreed_with?, separate?, tell_first? }'}</Mono>,
        both Order approval. The packs are converted (<Mono>convertQty()</Mono>, up to the new supplier&apos;s minimum; <Mono>leftProblem()</Mono> judges what stays), the new order takes the
        supplier&apos;s own prices and notes, <Mono>split_from</Mono> joins the two, and the first goes back to{' '}
        <Mono>to_send</Mono> as amended when its supplier had it. It is emailed only with <Mono>tell_first</Mono>.
        409 <Mono>po_exists</Mono> as in placing, 422 for the whole order. The amended copy lists what changed since
        the copy the supplier has (<Mono>sinceSent()</Mono> on <Mono>purchase_orders.sent_details</Mono>).
      </P>
      <H3>Order emails (migration 408)</H3>
      <P>
        <Mono>services/poEmailSvc.js</Mono>. Each time someone asks for an order to be emailed,{' '}
        <Mono>queuePoEmail()</Mono> writes a <Mono>purchase_order_emails</Mono> row in the same transaction (one open
        row an order: a second tap gets 409 <Mono>email_on_its_way</Mono>), and <Mono>kickPoEmails()</Mono> puts a{' '}
        <Mono>po_email</Mono> job on the notification queue after the commit, not awaited.{' '}
        <Mono>runPoEmail()</Mono> claims the row (<Mono>waiting</Mono> to <Mono>sending</Mono>) and commits before it
        sends: a row is claimed once, so a job run twice, two workers or the sweep can&apos;t email it again.
      </P>
      <DataTable
        head={['Status', 'When']}
        rows={[
          ['sent', 'The provider took it; the order is marked sent in the same transaction.'],
          ['late', 'Not stored: what the API answers for one still waiting after LATE_MINUTES (3), emailStatus(). Shown as not gone yet, and Home lists the order.'],
          ['failed', 'It surely didn\'t go (it never connected, the sign-in or the message was refused; nodemailer\'s command CONN alone proves nothing: neverLeft()), or it waited over two hours. send_error says why.'],
          ['unsure', 'Cut off after the message may have left, or its process died (claimed over 10 minutes ago). Never sent again by itself.'],
          ['dropped', 'Marked sent by hand or cancelled before it went.'],
        ]}
      />
      <P>
        <Mono>jobs/supplier-emails.js</Mono> sweeps every minute, from its queue and from a plain timer in each process (the queue&apos;s repeat needs Redis): rows Redis never got, and stuck ones. Lines, day,
        split, cancel and mark sent answer 409 <Mono>email_sending</Mono> while a row is <Mono>sending</Mono>.{' '}
        <Mono>GET /pos/:id</Mono> has <Mono>email</Mono>, the list <Mono>email_status</Mono>. Tests:{' '}
        <Mono>purchasing-wave8.test.mjs</Mono> (<Mono>sendPoEmails()</Mono> in <Mono>test/support/poEmails.mjs</Mono>{' '}
        runs the queue for a test).
      </P>
      <H3>Sending and documents</H3>
      <P>
        <Mono>sent_details</Mono> keeps the account, phone, slot and lines the supplier was sent;{' '}
        <Mono>loadPo()</Mono> shows them over today&apos;s settings once an order is sent. The files take{' '}
        <Mono>{'{ prices }'}</Mono>: <Mono>GET /pos/:id/file</Mono> leaves money out for someone without Supplier orders
        setup view, the emailed copy always has it. <Mono>ref_also_on</Mono> lists the supplier&apos;s other orders
        with the same reference; <Mono>similarOrders()</Mono> (shared) compares an order with those coming.
      </P>
      <P>
        <Mono>poFile(tenantId, poId, format)</Mono> renders the same document as HTML (print, through a
        hidden iframe in the admin), Excel (<Mono>xlsx</Mono> package) or PDF (<Mono>services/pdfDoc.js</Mono>,
        a small dependency-free writer with the standard Helvetica fonts), or the supplier's quick order as a CSV
        (<Mono>csv</Mono>: code, name, qty, no prices). <Mono>GET /pos/:id/file?format=</Mono> (anything else is the PDF).
        Emails go through the venue's provider (<Mono>venue_email_settings</Mono>,{' '}
        <Mono>emailCredentials()</Mono>); <Mono>sendEmail()</Mono> now takes <Mono>cc</Mono> and{' '}
        <Mono>attachments</Mono> for every provider (SES switches to a raw MIME message when there are
        attachments). <Mono>POST /pos/:id/mark-sent</Mono> records print / PDF / Excel / phone / website
        sends, with the supplier's reference and an earlier send time (below).
      </P>
      <P>
        <strong>The name on the supplier's copy</strong> (business names, 6 Dec 2026; docs/BUSINESS_NAMES.md
        decision 4). <Mono>supplierDocumentName(tx, tenantId)</Mono> in <Mono>purchasingSvc.js</Mono> is the
        website area's <Mono>loadBusinessNames()</Mono> <Mono>legal.name</Mono>: the Legal business name
        (<Mono>tenant_business_details.legal_name</Mono>, Settings, Your business), else the Brand name, else the
        Account name (<Mono>tenants.name</Mono>). Both <Mono>documentData()</Mono>s (the purchase order's and the
        return's in <Mono>purchaseReturnsSvc.js</Mono>) read it each time a copy is made and pass it as{' '}
        <Mono>company</Mono>: the top line of <Mono>poHtml()</Mono> / <Mono>returnHtml()</Mono> (escaped; the
        emails' tables are the same), <Mono>poPdf()</Mono> / <Mono>returnPdf()</Mono> (cut with ... before the
        DELIVERY / RETURNED label) and the Excel's From row. A group with no name at all prints no line. Nothing
        is stored on the order, so a rename shows on the next copy. Test:{' '}
        <Mono>purchasing-returns.test.mjs</Mono> (the supplier's copies).
      </P>
      <H3>Delivery details, the duplicate guard and sent tracking (migration 233)</H3>
      <P>
        <Mono>supplierForVenue(supplier, venueRow)</Mono> (<Mono>shared/procurement.js</Mono>) gives the
        venue's <Mono>lead_days</Mono> before the supplier's, so <Mono>nextDeliveryDate()</Mono>,{' '}
        <Mono>deliveryDayProblem()</Mono> and the order form follow a venue that needs more (or less)
        notice, and adds <Mono>delivery_phone</Mono>, <Mono>driver_instructions</Mono>,{' '}
        <Mono>slot_from</Mono> / <Mono>slot_to</Mono> (HH:MM). <Mono>slotText()</Mono> words the slot
        ("07:00-10:00", "from 07:00", "by 10:00"). <Mono>loadSuppliersForVenue()</Mono> and{' '}
        <Mono>loadPo()</Mono> carry them (the PO with the venue's details as they are now);{' '}
        <Mono>poHtml()</Mono> / <Mono>poXlsx()</Mono> / <Mono>poPdf()</Mono> and the email print the slot,
        the delivery phone (<Mono>deliveryPhone()</Mono>: the venue row's, else the venue's own phone from
        its website settings) and "Your ref". <Mono>GET /pos/:id</Mono> adds <Mono>deliver_to</Mono>{' '}
        (name, address lines, city, postcode, phone from <Mono>loadVenue()</Mono>) for{' '}
        <Mono>checkoutText(po, venue)</Mono>: Account, Deliver to, Delivery (day, slot), Phone, Instructions
        (the PO's notes, else the driver instructions), Our order, one per line.
      </P>
      <P>
        <strong>Notes.</strong> On submit a supplier whose options (the request's, then the body's) have no{' '}
        <Mono>notes</Mono> key gets the venue's <Mono>driver_instructions</Mono>; a key set to empty stays
        empty. <Mono>/request</Mono> stores the key only when the body sends it, so a cleared note survives
        approval. The admin's review starts the note the same way (<Mono>noteFor()</Mono> in <Mono>orderReview.jsx</Mono>).
      </P>
      <P>
        <strong>Duplicate guard.</strong> Per supplier, after <Mono>checkDeliveryDay()</Mono>,{' '}
        <Mono>openPoFor()</Mono> takes an advisory lock on venue + supplier and looks for a{' '}
        <Mono>to_send</Mono> or <Mono>sent</Mono> PO for that day (<Mono>to_send</Mono> first, then the
        lowest number). Without an answer in <Mono>suppliers[id].existing</Mono> nothing is placed: 409 code{' '}
        <Mono>po_exists</Mono> with <Mono>{'conflicts: [{ supplier_id, po_id, po_number, po_status, delivery_date }]'}</Mono>{' '}
        for every such supplier. <Mono>existing: 'separate'</Mono> places a new PO as before;{' '}
        <Mono>'add'</Mono> runs <Mono>addToPo()</Mono> (422 code <Mono>po_sent</Mono> once that PO has
        gone): a quote already on it (not <Mono>added_on_receipt</Mono>) is topped up to{' '}
        <Mono>fitQty(qty + added)</Mono>, others are new lines copied like{' '}
        <Mono>createPurchaseOrder()</Mono>, the note is appended unless already there, totals recalculated;
        its id goes into the order's <Mono>added_to_po_ids</Mono> and the reply's <Mono>added_to</Mono>, and
        it is emailed whole after commit when the supplier takes email. <Mono>poList()</Mono> by supply
        order and <Mono>GET /orders</Mono>'s <Mono>po_count</Mono> include the POs added to.{' '}
        <Mono>loadOrder()</Mono> returns <Mono>open_pos</Mono> (the venue's <Mono>to_send</Mono> /{' '}
        <Mono>sent</Mono> POs from today for the order's suppliers) so the window asks before placing
        (<Mono>openPoOn()</Mono>, <Mono>OpenPoChoice</Mono>: Add to / Separate order for one not sent,
        Place a second order for one sent; Place waits for an answer and refetches the order on a 409).
      </P>
      <P>
        <strong>Sent tracking.</strong> <Mono>POST /pos/:id/mark-sent</Mono> takes{' '}
        <Mono>supplier_ref</Mono> (422 code <Mono>supplier_ref</Mono> without it when the supplier is{' '}
        <Mono>ref_required</Mono>) and <Mono>sent_at</Mono> (ISO with offset; 422 code <Mono>sent_at</Mono>{' '}
        when over 5 minutes ahead, older than <Mono>SENT_AT_DAYS</Mono> 14, or before the minute the order
        was made); <Mono>via</Mono> may be <Mono>website</Mono>. <Mono>PATCH /pos/:id</Mono> sets or clears{' '}
        <Mono>supplier_ref</Mono> on any status but cancelled. <Mono>GET /pos?q=</Mono> finds POs by part of
        the reference (case-insensitive) or the number (order 12, PO-00012 or 12); <Mono>order=asc</Mono> lists
        soonest delivery first. <Mono>poList()</Mono> rows carry <Mono>venue_timezone</Mono>,{' '}
        <Mono>supplier_ref</Mono>, <Mono>ref_required</Mono> and the effective <Mono>cutoff_time</Mono> /{' '}
        <Mono>lead_days</Mono> / <Mono>delivery_days</Mono> at the venue, so the admin's{' '}
        <Mono>poLateness()</Mono> marks a card Past their cut-off (<Mono>to_send</Mono> and{' '}
        <Mono>deadlinePassed()</Mono>, the same rule as the <Mono>late</Mono> day problem) or Not booked in
        (<Mono>sent</Mono>, delivery day before the venue's today).
      </P>
      <P>
        Admin: <Mono>items/SupplierDrawer.jsx</Mono>, whose Venues part has a window for each venue (notice as the rest or
        its own, delivery phone, slot with <Mono>OptionalTime</Mono> selects, driver instructions; Save waits while a slot
        ends before it starts) and whose Orders part has the <Mono>ref_required</Mono> tick;{' '}
        <Mono>ReviewModal</Mono> (<Mono>DeliveryDetails</Mono>, <Mono>OpenPoChoice</Mono>),{' '}
        <Mono>PlacedView</Mono> (added to), <Mono>PoDetail</Mono> (<Mono>PoDeliveryDetails</Mono>,{' '}
        <Mono>SupplierRefRow</Mono> with its own Save, <Mono>CheckoutCopyModal</Mono> with Copy all and a
        copy button per line, <Mono>copyText()</Mono> falling back to a selected text box),{' '}
        <Mono>MarkSentModal</Mono> (Send it another way: how it reaches them, with the files, lines and codes that takes, the
        reference, Just now / Earlier with a day and a time and <Mono>sentAtProblem()</Mono>), <Mono>Deliveries</Mono> search box. Pepper: <Mono>order_form</Mono>{' '}
        shows each supplier's slot, phone, instructions and open orders; <Mono>place_order</Mono>{' '}
        takes <Mono>deliveries[].existing_order</Mono> (<Mono>add_to_it</Mono> | <Mono>separate</Mono>) and
        notes (the instructions by default), checking the day before the open order;{' '}
        <Mono>send_purchase_order</Mono> takes <Mono>supplier_ref</Mono> and <Mono>sent_on</Mono> /{' '}
        <Mono>sent_time</Mono> (venue time, refused for an email); <Mono>change_purchase_order</Mono> sets{' '}
        <Mono>supplier_ref</Mono>; <Mono>purchase_orders</Mono> finds by <Mono>supplier_ref</Mono> and lists{' '}
        <Mono>late</Mono> ones; the day briefing has <Mono>orders_running_late</Mono>. A new location copies{' '}
        <Mono>supplier_venues</Mono> without the account number, delivery phone and driver instructions.
        Tests: <Mono>api/test/purchasing-delivery.test.mjs</Mono>, <Mono>shared/test/procurement.test.mjs</Mono>.
      </P>
      <P>
        The order&apos;s page (<Mono>PoDetail</Mono> in <Mono>components/purchasing/onePo.jsx</Mono>, the office&apos;s and the
        phone&apos;s; 23 Dec 2026): the header says its state (<Mono>orderSays()</Mono>) and holds the one next step
        (<Mono>nextStep()</Mono>: <Mono>po-email-it</Mono>, <Mono>po-send</Mono> or <Mono>po-book</Mono>) and More
        (<Mono>po-menu</Mono>, the window <Mono>po-menu-panel</Mono>: <Mono>po-change</Mono>, <Mono>po-add-items</Mono>,{' '}
        <Mono>po-split</Mono>, <Mono>po-move-supplier</Mono>, <Mono>po-again</Mono>, <Mono>po-print</Mono>, <Mono>po-pdf</Mono>,{' '}
        <Mono>po-excel</Mono>, <Mono>po-quick-order</Mono>, <Mono>po-checkout</Mono>, <Mono>po-correct</Mono> once received for
        can_order / can_approve, <Mono>po-history</Mono>, <Mono>po-cancel</Mono>). Under it the email&apos;s line
        (<Mono>EmailState</Mono>, words by <Mono>emailSays()</Mono>), then the delivery day (<Mono>DateButton</Mono> while
        open), <Mono>SupplierRefRow</Mono> and <Mono>{'<PoStatusBadge big />'}</Mono>, then the lines: <Mono>LineHead</Mono> and{' '}
        <Mono>LineRow</Mono> (<Mono>LineCells</Mono> inside a tap target) in <Mono>deliveryParts.jsx</Mono>, the item, the quantity, the
        unit, the price of one and the total in the same columns wherever an order, a delivery or a return is read (28 Dec 2026).{' '}
        <Mono>PoHistoryModal</Mono> has asked for (<Mono>requested_by</Mono>), ordered (<Mono>created_at</Mono>,{' '}
        <Mono>created_by</Mono>), sent (<Mono>sent_at</Mono>, <Mono>sent_via</Mono>, <Mono>sent_to</Mono>), changed after
        sending, booked in (<Mono>received_at</Mono>, <Mono>received_by</Mono>), cancelled, then the account, phone,{' '}
        <Mono>PoDeliveryDetails</Mono>, the note and the split orders.
      </P>
      <H3>Supplier codes and the quick order (1 Nov 2026, no migration)</H3>
      <P>
        <strong>Searching.</strong> <Mono>GET /purchasing/venues/:id/catalog?search=</Mono> matches the item's
        name (anywhere), our item code (from its start) and, through an <Mono>EXISTS</Mono> over the item's
        active quotes (of <Mono>supplier_id</Mono> when given), a supplier's code or product name anywhere.
        Items whose code or a quote's code equals the search come first (<Mono>exact</Mono>, made with{' '}
        <Mono>COALESCE(..., false)</Mono>: a NULL would sort before true under <Mono>DESC</Mono>), then by
        name. When a supplier's code was typed in whole, the item carries <Mono>matched_quote_id</Mono> (that
        quote): Add an item, Add items on a PO and Pepper add on that quote, not the item's usual one.{' '}
        <Mono>GET /pos?q=</Mono> also finds a PO with a line whose <Mono>supplier_code</Mono> equals{' '}
        <Mono>q</Mono> (case-insensitive, whole code). The admin's order form filters with{' '}
        <Mono>matchesSearch()</Mono> (name, our code, any quote's code or product name), and Items and prices
        the same.
      </P>
      <P>
        <strong>Mistyped codes.</strong> <Mono>GET /venues/:venueId/catalog?near=1</Mono>, asked for when a search found nothing, gives
        items whose supplier code is a slip or two from it (<Mono>nearCodes()</Mono>), each with <Mono>near_quote_id</Mono>, for a person to
        pick (<Mono>nearCodes.jsx</Mono>); it is never a <Mono>matched_quote_id</Mono>.
      </P>
      <P>
        <strong>Quick order.</strong> <Mono>quickOrder(lines, {'{ sep }'})</Mono> in{' '}
        <Mono>shared/procurement.js</Mono> takes <Mono>{'[{ code, name, qty }]'}</Mono> and returns{' '}
        <Mono>{'{ text, coded, noCode }'}</Mono>: <Mono>CODE:QTY</Mono> per code (the same code without
        regard to case summed once, the first spelling kept), joined by <Mono>sep</Mono> (comma, or a new
        line); lines without a code go to <Mono>noCode</Mono>, lines without a quantity above 0 are left out.{' '}
        A supplier with a layout of its own (<Mono>suppliers.quick_order</Mono>, migration 425; null = the usual) gets{' '}
        <Mono>supplierQuickOrder(lines, layout)</Mono>, which every screen, file and Pepper call: columns in order, a separator, headings,{' '}
        every cell harmless to a spreadsheet whatever it splits on; checked by <Mono>quickLayoutProblem()</Mono>, edited in{' '}
        <Mono>items/QuickLayout.jsx</Mono> on <Mono>GET /suppliers/:id/quick-order-sample</Mono> (their latest order, no prices).{' '}
        <Mono>quickOrderCsv(lines)</Mono> is the same as <Mono>code,name,qty</Mono> rows with CRLF, cells quoted
        when needed and a leading <Mono>= + - @</Mono> made harmless with an apostrophe.{' '}
        <Mono>GET /pos/:id/file?format=csv</Mono> (<Mono>poFile()</Mono>) is that CSV of the PO's lines (not{' '}
        <Mono>added_on_receipt</Mono> ones, as on every supplier's copy; name = product name, else the item's).
        Quantities are packs as ordered. Admin: <Mono>QuickOrderModal</Mono> in{' '}
        <Mono>components/purchasing/sendPo.jsx</Mono> (groups per supplier, On one line / One on each line in
        localStorage <Mono>maca_quick_order_sep</Mono>, Copy via <Mono>copyText()</Mono>, CSV from the file
        route on the PO page or <Mono>saveBlob()</Mono> on the order form, the lines without a code), opened by
        Codes for quick order on <Mono>PoDetail</Mono> and Codes for their website on <Mono>OrderForm</Mono>, behind More (its
        fitted quantities per supplier). <Mono>CodeTag</Mono> (<Mono>components/purchasing/shared.jsx</Mono>) shows a
        code next to the pack on every ordering screen and in the Items and prices table and drawer.
      </P>
      <P>
        <strong>Pepper.</strong> <Mono>find_inventory_items</Mono> matches suppliers' codes and product names
        (an exact code first); an order line, a PO line (<Mono>pickPoLine()</Mono>), a product to add to a PO
        and a line in <Mono>split_order</Mono> / <Mono>receive_delivery</Mono> can be named by a supplier's
        code; on an order, a code names that quote (<Mono>findOrderItem()</Mono>'s <Mono>codeQuote</Mono>,
        which <Mono>planOrder()</Mono> switches the line to). <Mono>order_form</Mono> gives each supplier's{' '}
        <Mono>quick_order</Mono> and each item's <Mono>supplier_code</Mono>; <Mono>purchase_orders</Mono> with{' '}
        <Mono>po</Mono> gives <Mono>quick_order</Mono> and <Mono>not_in_quick_order</Mono>, and{' '}
        <Mono>product_code</Mono> lists the POs with that code on a line. <Mono>update_supplier</Mono>'s venue
        settings take <Mono>days_notice</Mono>, <Mono>delivery_phone</Mono>, <Mono>driver_instructions</Mono> and{' '}
        <Mono>delivery_slot_from</Mono> / <Mono>_to</Mono>, and send every other venue's row back whole
        (<Mono>venueSettings()</Mono>): <Mono>PUT /suppliers/:id/venues</Mono> replaces every venue, and before
        this the tool dropped other venues' delivery details. <Mono>needs_their_reference</Mono> sets{' '}
        <Mono>ref_required</Mono>. Tests: <Mono>api/test/purchasing-codes.test.mjs</Mono>,{' '}
        <Mono>shared/test/procurement.test.mjs</Mono>.
      </P>
      <H3>Catalogue tidy-up (1 Nov 2026, no migration)</H3>
      <P>
        <strong>One code, one product.</strong> Among a supplier's live prices (the quote and its item both{' '}
        <Mono>is_active</Mono>) a <Mono>supplier_code</Mono> (trimmed, any case) is on one quote only.
        In <Mono>services/purchasingSvc.js</Mono>: <Mono>lockSupplierCodes(tx, supplierId)</Mono> (an advisory
        lock on <Mono>'inv-code:' + supplierId</Mono>, so two saves of one code can't both pass),{' '}
        <Mono>codeTaken(tx, tenantId, supplierId, code, {'{ except }'})</Mono> (the live quote holding it, with its
        item and supplier names, or null) and <Mono>codeTakenError()</Mono> (409, code <Mono>duplicate_code</Mono>,{' '}
        <Mono>quote_id</Mono>, <Mono>item_id</Mono>); <Mono>itemCodeConflicts(tx, tenantId, itemIds)</Mono> (the
        codes of switched-off items' live quotes that another live price of the supplier has) and{' '}
        <Mono>itemCodesError()</Mono> (409 <Mono>duplicate_code</Mono> with <Mono>conflicts</Mono>). Checked by{' '}
        <Mono>POST /inventory/items/:id/quotes</Mono>, <Mono>PATCH /inventory/quotes/:id</Mono> (only when the
        code or supplier changes, or the quote is switched on: a shared code left from before can still have its
        price edited), <Mono>PATCH /inventory/items/:id</Mono> switching an item on, the bulk switch, the import
        (before any write of the row; a refused row adds nothing) and an invoice's price list
        (<Mono>POST /purchasing/pos/:id/price-list</Mono>, a new product with a code). Switched-off prices and
        items may keep a code that is live elsewhere. Codes shared before this stay until someone changes them;
        the catalogue check lists them.
      </P>
      <P>
        <strong>Routes</strong> (<Mono>routes/inventory.js</Mono>). <Mono>GET /inventory/check</Mono>{' '}
        (Supplier orders setup view, <Mono>catalogueCheck()</Mono>): <Mono>duplicate_codes</Mono> (per supplier and
        code, the quotes with item name and <Mono>pack_label</Mono>), <Mono>duplicate_names</Mono> (items in use
        whose trimmed lower-case names match, each with its category and number of active prices),{' '}
        <Mono>no_price</Mono> (items in use with no active quote of a supplier switched on, up to 500) and{' '}
        <Mono>no_code</Mono> (per supplier switched on, live quotes without a code: count and up to 8 item names).{' '}
        <Mono>POST /inventory/items/bulk</Mono> (manage) takes <Mono>ids</Mono> (up to 1000) and{' '}
        <Mono>is_active</Mono> / <Mono>category_id</Mono> / <Mono>storage</Mono>, now with{' '}
        <Mono>dry_run</Mono>: <Mono>{'{ updated, unchanged, on_open_orders, code_conflicts }'}</Mono>.{' '}
        <Mono>on_open_orders</Mono> (switching off; <Mono>openOrderItems()</Mono>: drafts and requests with a
        quantity, per item the venues) and <Mono>code_conflicts</Mono> (switching on) are said, not refused, in a
        dry run; a real switch on with conflicts is 409. Lines of an item switched off show as{' '}
        <Mono>gone: item_off</Mono> on their order (step 1).
      </P>
      <P>
        <Mono>POST /inventory/price-update</Mono> (manage; <Mono>{'{ supplier_id, file | text | rows, dry_run }'}</Mono>,
        exactly one of file (base64 CSV or Excel), text (lines <Mono>code, price</Mono>, also <Mono>:</Mono>,{' '}
        <Mono>;</Mono>, a tab or a space, an optional £, a first line of headings left out) or rows (Pepper), up to
        5000): <Mono>runPriceUpdate()</Mono> matches each code to the supplier's quotes (any case); one live
        quote = a change (<Mono>pct</Mono> to one decimal, <Mono>big</Mono> at 20% or more or from £0) or{' '}
        <Mono>unchanged</Mono>; none = <Mono>unknown</Mono>; only switched-off ones ={' '}
        <Mono>switched_off</Mono>; more than one live = <Mono>ambiguous</Mono>; a bad price, an unreadable line or
        a code twice = <Mono>errors</Mono>. Applying writes <Mono>inv_quotes.price</Mono> and an{' '}
        <Mono>inv_price_history</Mono> row with source <Mono>import</Mono>; packs, codes and venue prices are not
        touched. A file's headings are matched by <Mono>PRICE_HEADERS</Mono> (Code, Supplier code, SKU, Ref ...;
        Price, Price delivery, Cost ...); a Price collection column is left out (<Mono>collection_ignored</Mono>);
        a file without headings is read as code then price. <Mono>GET /inventory/price-update/template?supplier_id=</Mono>{' '}
        (view) is the supplier's coded live prices now as <Mono>Code,Price,Item,Product,Pack</Mono> (cells
        through <Mono>csvCell()</Mono> from <Mono>shared/procurement.js</Mono>).
      </P>
      <P>
        <strong>Reading files.</strong> <Mono>readSheet()</Mono> (<Mono>services/sheetRead.js</Mono>; the import,
        the price update and a supplier's basket) reads a CSV that is valid UTF-8 as text (<Mono>TextDecoder</Mono>{' '}
        with <Mono>fatal</Mono>), else (Excel, or a CSV saved as Windows-1252) as bytes, with <Mono>raw: true</Mono>{' '}
        both ways. Before, a CSV without a byte order mark was read as Windows-1252 (£ came out as Â£, Crème as
        CrÃ¨me) and codes like <Mono>12-04</Mono> were turned into dates. <Mono>fileText()</Mono> beside it gives a
        text file's text (UTF-8 when valid, else Windows-1252) and null for an Excel file (by its first bytes).
      </P>
      <P>
        <strong>Admin.</strong> <Mono>components/purchasing/catalogue.jsx</Mono>: <Mono>CatalogueCheckModal</Mono>{' '}
        (Check for mistakes: each item opens; fetched fresh each time: <Mono>staleTime: 0, gcTime: 0</Mono>),{' '}
        <Mono>SwitchItemsModal</Mono> (the dry run, also fresh each time, then the switch; it names the items) and{' '}
        <Mono>PriceUpdateModal</Mono> (supplier, typed lines or a file, the CSV of their prices now, See what changes, then
        Update; the boxes stay shut while a check runs, and Update answers nothing in its first moments, so what is saved is what
        was shown). They open from <Mono>MoreWindow</Mono> behind the page&apos;s one More button (<Mono>inv-more</Mono>;{' '}
        <Mono>inv-check</Mono> with view, <Mono>inv-price-update</Mono> and <Mono>inv-select</Mono> with manage);
        selecting turns rows into tick boxes with a bar (<Mono>inv-select-bar</Mono>: n picked,
        Pick all shown, Switch off, Switch on, Done), and <Mono>ItemForm</Mono> warns of another item with the
        same name (<Mono>inv-twin-name</Mono>, Open it). Pepper: <Mono>check_catalogue</Mono>,{' '}
        <Mono>switch_items</Mono>, <Mono>update_prices_by_code</Mono>, and the price and item change tools refuse
        a code another live product of the supplier has (<Mono>liveCodeOwner()</Mono>, <Mono>codeClash()</Mono>).
        Tests: <Mono>api/test/purchasing-catalogue.test.mjs</Mono>.
      </P>
      <H3>Two items made one (inventory wave 9, migration 410)</H3>
      <P>
        <Mono>POST /inventory/items/:id/merge</Mono> <Mono>{'{ from_item_id, dry_run, stamp }'}</Mono> keeps <Mono>:id</Mono>{' '}
        (<Mono>services/itemMergeSvc.js</Mono>). It needs <Mono>purchasing_setup</Mono> and <Mono>recipes</Mono> at Manage, the dry run too
        (403 <Mono>needs_recipes</Mono>), but doesn&apos;t ask for <Mono>recipes</Mono> in a group that has it switched off. The dry run is the real run rolled back; the real one needs its{' '}
        <Mono>stamp</Mono> (409 <Mono>changed_meanwhile</Mono> when it would now do something else) and is refused with{' '}
        <Mono>merge_refused</Mono> and <Mono>problems</Mono> while something stands in the way. Prices (with history, venue prices and
        allergens), usual suppliers, own units, recipe lines and <Mono>recipe_versions</Mono>, option rules, order lists and pars, storage
        areas, key lists, substitutes, open restaurant orders and purchase orders not booked in move. The other item keeps{' '}
        <Mono>inv_items.merged_into</Mono>, <Mono>merged_at</Mono>, <Mono>merged_by</Mono> and <Mono>merged_uses</Mono> and can&apos;t be changed or switched on again (409{' '}
        <Mono>merged</Mono>).
      </P>
      <P>
        Recorded stock isn&apos;t rewritten: <Mono>mergeMoves()</Mono> in <Mono>services/stockSvc.js</Mono> works out what was left at the
        merge from both ledgers each time, as <Mono>merged_out</Mono> and <Mono>merged_in</Mono> moves at what was paid, and what is recorded for the
        old item after the merge (a return, a late transfer) counts for the kept one. <Mono>services/itemMerges.js</Mono> is what any
        reader of an item&apos;s history uses (<Mono>itemMerges()</Mono>, <Mono>withMerged()</Mono>, <Mono>nowItem()</Mono>): receipts, the
        usage forecast, the import by name. Sales, voids and waste from before the merge
        are broken in with the recipes as they named items then (<Mono>ctxBefore()</Mono>, from <Mono>merged_uses</Mono>), and a count dated before it is
        refused (422 <Mono>merged_since</Mono>). Price creep hears it as the source <Mono>merge</Mono>. Tests:{' '}
        <Mono>api/test/purchasing-merge.test.mjs</Mono>.
      </P>
      <P>
        <Mono>POST /inventory/price-update</Mono> finds a row with no code by name (<Mono>quotesNamed()</Mono>: the supplier&apos;s name for the
        product, else the item&apos;s, whole names only; another pack or product name in the row is another product). The file of their prices now lists every live price.
      </P>
      <H3>A supplier&apos;s basket (1 Nov 2026, no migration)</H3>
      <P>
        What someone ordered on a supplier's own website, brought into an order by the supplier's product codes.
        The rules are in <Mono>shared/procurement.js</Mono>: <Mono>basketFromText(text)</Mono> reads the quick
        order's pairs (<Mono>MEA161:20,POR106:7</Mono>, split on <Mono>,</Mono> / <Mono>;</Mono> when the line has
        a <Mono>:</Mono>), one a line (<Mono>MEA161 20</Mono>, <Mono>MEA161, 20</Mono>, <Mono>MEA161 x 20</Mono>,{' '}
        <Mono>20 x MEA161</Mono>; two numbers either side of an x are refused as either way round), and a pasted
        table (a first line naming a code and a quantity column, a first line of words, or three columns or
        more) through <Mono>basketFromSheet(rows)</Mono>, the delimiter guessed from the first line (a tab, else{' '}
        <Mono>;</Mono> when it has no comma, else a comma; quoted cells allowed). Headings are matched by{' '}
        <Mono>BASKET_HEADINGS</Mono> (code: Code, SKU, Ref, Product code, Stock code ...; qty: Qty, Quantity,
        Cases, Packs ...; name: Description, Product ...); without headings the first column is the code and the
        second the quantity; headings naming neither give <Mono>{'{ error }'}</Mono>. Each row is{' '}
        <Mono>{'{ row, code, qty, name? }'}</Mono> or <Mono>{'{ row, code?, text, error }'}</Mono> with its line
        number. <Mono>mergeBasket()</Mono> adds up a code's quantities (any case, the first spelling kept).{' '}
        <Mono>basketDiff({'{ basket, quotes, lines, supplierId, removeMissing }'})</Mono> gives{' '}
        <Mono>{'{ added, changed, removed, unchanged, unknown, switched_off, ambiguous, errors }'}</Mono>: a code is
        matched to the supplier's quotes with that code (one live quote, else unknown / switched_off /
        ambiguous); a second code of an item already matched is an error (one line per item); the quantity is{' '}
        <Mono>fitQty()</Mono> of the basket's (<Mono>basket_qty</Mono> and <Mono>qty_problem</Mono> when that
        changed it); a line on another quote says where it was (<Mono>from</Mono>); a basket quantity of 0 takes
        the line off; with <Mono>removeMissing</Mono> the order's other lines on this supplier's quotes are taken
        off. <Mono>BASKET_MAX_ROWS</Mono> is 2000.
      </P>
      <P>
        <strong>By name, and from a saved email</strong> (26 Dec 2026). A row may have a name in place of a code, or an unknown code:{' '}
        <Mono>basketDiff()</Mono> fills in only the one live price with exactly that name (<Mono>by: &apos;name&apos;</Mono>), and puts
        anything less sure in <Mono>unknown</Mono> with a <Mono>key</Mono> and <Mono>near</Mono>, the prices it may be. The person&apos;s
        choice goes back as <Mono>{'picks: [{ key, quote_id }]'}</Mono> with the same basket (<Mono>by: &apos;pick&apos;</Mono>;{' '}
        <Mono>picked</Mono> when it changes nothing). An order&apos;s line such a row may mean is <Mono>kept</Mono>, not taken off. A dry
        run&apos;s <Mono>stamp</Mono> sent when applying answers 409 <Mono>changed_meanwhile</Mono> if the changes are others by then.{' '}
        <Mono>services/basketFile.js</Mono> reads a file: CSV, text, Excel, or a saved email (.eml) or page (.html), by those of its tables
        whose headings name a quantity and a code or product. Nothing is fetched from a website. Tests:{' '}
        <Mono>api/test/purchasing-basket-names.test.mjs</Mono>.
      </P>
      <P>
        <strong>Routes</strong> (<Mono>routes/purchasing.js</Mono>). <Mono>GET /venues/:venueId/suppliers</Mono>{' '}
        (read): the suppliers switched on with a live price, and <Mono>codes</Mono> (how many of those prices have
        a product code). <Mono>POST /orders/:id/reconcile</Mono> (Supplier orders Use or Order approval Manage, then{' '}
        <Mono>assertEditable()</Mono>; body limit 6 MB):{' '}
        <Mono>{'{ supplier_id, text | file | rows, remove_missing (default true), dry_run }'}</Mono>, exactly one
        source (400): pasted text, a file (base64, up to 4 MB, <Mono>basketFromFile()</Mono>) or rows (<Mono>{'[{ code?, name?, pack?, qty }]'}</Mono>, Pepper). 422 for nothing read, a
        layout without code and quantity columns, more than 2000 lines or a supplier switched off; 404 for
        another group's supplier or order. The quotes are the supplier's, live = quote and item
        switched on; the order's lines with a quantity come with the quote they are pinned to (else the venue's
        usual one). A dry run returns the diff; applying upserts added and changed lines pinned to the basket's
        quote at the fitted quantity, sets removed lines to 0 and returns the diff with <Mono>order</Mono> (as{' '}
        <Mono>loadOrder()</Mono>). Applying the same basket again changes nothing.
      </P>
      <P>
        <strong>Admin.</strong> <Mono>components/purchasing/basket.jsx</Mono>: <Mono>BasketModal</Mono>, opened by
        Bring in a supplier&apos;s basket (<Mono>order-basket</Mono>, behind More) on <Mono>OrderForm</Mono> when the order is
        editable (after the autosave is flushed). The supplier is picked when the order's lines are all one supplier's
        (<Mono>likelySupplier()</Mono>); a file (up to 2.9 MB) or pasted
        text; the Take off toggle; See what would change (dry run, <Mono>basket-result</Mono> scrolled into view), Make n changes,
        Change the basket. A code not found offers Add it to people with Supplier orders setup
        (<Mono>meta.can_setup</Mono>): <Mono>AddCodeModal</Mono> picks the item
        (<Mono>ItemPickModal</Mono>), then gives one of the supplier's prices for it the code
        (<Mono>PATCH /inventory/quotes/:id</Mono>) or makes a new price (<Mono>POST /inventory/items/:id/quotes</Mono>{' '}
        with <Mono>PackFields</Mono>), and checks again. Pepper: <Mono>import_supplier_basket</Mono> (rows up to
        300 or <Mono>attached_file</Mono>, a CSV or text file attached in the chat; <Mono>keep_missing</Mono>; the
        card is the dry run, refused when nothing would change; pins the order and the supplier). Tests:{' '}
        <Mono>api/test/purchasing-basket.test.mjs</Mono>, the basket tests in{' '}
        <Mono>shared/test/procurement.test.mjs</Mono>.
      </P>
      <H3>Out of stock until a date (migration 234)</H3>
      <P>
        <Mono>inv_quotes.out_of_stock_until</Mono> (date) is the first day the price can be delivered again;{' '}
        <Mono>out_of_stock_note</Mono> (up to 500), <Mono>out_of_stock_by</Mono> and{' '}
        <Mono>out_of_stock_at</Mono> say what the supplier said, who marked it and when. A date that has passed
        means back in stock; nothing clears it. It is company-wide (one row per quote) and changes nothing else:
        the price stays the usual one, lines stay on it, placing isn't refused. The one rule is{' '}
        <Mono>outOfStock(quote, date)</Mono> in <Mono>shared/procurement.js</Mono> (<Mono>{'{ until, note }'}</Mono>{' '}
        when <Mono>date</Mono> is before <Mono>until</Mono>, else null) with <Mono>outOfStockText()</Mono>{' '}
        ("Out of stock at Brakes until Fri 6 Nov").
      </P>
      <P>
        <Mono>PUT /purchasing/quotes/:id/stock</Mono> (<Mono>{'{ until: "YYYY-MM-DD" | null, note }'}</Mono>; Use or
        more on <Mono>purchasing</Mono> since 26 Dec 2026, or Manage on <Mono>purchasing_approve</Mono> or{' '}
        <Mono>purchasing_setup</Mono>, also on orders the person can't change): <Mono>until</Mono> must be after today in London and at most{' '}
        <Mono>STOCK_DAYS_MAX</Mono> (366) days ahead (422, code <Mono>stock_until</Mono>; a day that doesn't exist
        is 400); null clears all four columns; <Mono>updated_at</Mono> is left alone (it isn't a price change).{' '}
        <Mono>GET /purchasing/meta</Mono> has <Mono>can_mark_stock</Mono>. The date reaches the screens through{' '}
        <Mono>loadItemQuotes()</Mono> / <Mono>loadQuotesById()</Mono> / <Mono>quoteView()</Mono> (order form items),{' '}
        <Mono>loadPoLines()</Mono> (purchase order lines) and <Mono>QUOTE_COLS</Mono> in{' '}
        <Mono>routes/inventory.js</Mono>, always as <Mono>::text</Mono>.
      </P>
      <DataTable
        head={['Screen', 'Judged against']}
        rows={[
          ['Order form lines, Add an item', 'The supplier\'s next delivery (order.suppliers[id].next_delivery), else today'],
          ['The review (StockNote review-stock)', 'The date picked for that supplier'],
          ['Splitting a request or a purchase order (split-stock)', 'The second order\'s day'],
          ['Purchase order lines, Add items', 'The order\'s delivery_date'],
          ['The Items and prices table and an open item', 'Today'],
        ]}
      />
      <P>
        <strong>Admin.</strong> <Mono>components/purchasing/stock.jsx</Mono>: <Mono>StockBadge</Mono> (the amber
        line), <Mono>StockNote</Mono> (a delivery's lines out of stock on its day, with the first day they are all
        back) and <Mono>StockControl</Mono> (the state with Back in stock and Change, or Out of stock?; a form with
        the date, Tomorrow / In a week / In 2 weeks / In 4 weeks and a note). On the order form a line out of
        stock shows <Mono>order-line-stock</Mono> with Pick another price; the pack opens the switch window for
        anyone who can switch or mark (<Mono>ItemModal</Mono>: Order it from when they can pick, Who sells it
        when they can&apos;t, a <Mono>StockControl</Mono> on each price). An open item has a{' '}
        <Mono>StockControl</Mono> under More on each live price, and always on one out of stock. Pepper: <Mono>set_out_of_stock</Mono> (by item name or
        supplier code, supplier and pack; <Mono>until</Mono> or <Mono>back_in_stock</Mono>; card titled Mark it out
        of stock? / back in stock?, pins the quote); <Mono>order_form</Mono> items and other choices,{' '}
        <Mono>find_inventory_items</Mono> prices say it; <Mono>place_order</Mono> and <Mono>request_order</Mono>{' '}
        cards warn about lines out of stock for their day (<Mono>stockWarnings()</Mono>). Tests:{' '}
        <Mono>api/test/purchasing-stock.test.mjs</Mono>.
      </P>
      <H3>Substitutes and who is told (inventory wave 9, migration 410)</H3>
      <P>
        <Mono>inv_substitutes</Mono> (<Mono>item_id</Mono>, <Mono>substitute_item_id</Mono>, <Mono>sort_order</Mono>; RLS forced),
        saved whole by <Mono>PUT /inventory/items/:id/substitutes</Mono> (Supplier orders setup Manage; 422{' '}
        <Mono>substitute_unit</Mono> for another base unit). <Mono>loadOrder()</Mono> gives each item its{' '}
        <Mono>substitutes</Mono>, only those somebody can deliver for the order&apos;s day (<Mono>standInQuote()</Mono>:
        the venue&apos;s usual price, else the first other in stock).{' '}
        <Mono>POST /purchasing/orders/:id/swap</Mono> <Mono>{'{ item_id, to_item_id, qty }'}</Mono> moves the line&apos;s amount
        with <Mono>convertQty()</Mono>, keeps what it replaced in <Mono>supply_order_lines.instead_of</Mono>, and answers with the order and{' '}
        <Mono>was</Mono>, both lines as they were (Put it back sends them to{' '}
        <Mono>PUT /lines</Mono> with <Mono>shown</Mono>, the lines after the swap: 409 when somebody changed them since). A quantity that isn&apos;t the one
        shown is refused (409 <Mono>order_changed</Mono>). <Mono>PUT /quotes/:id/stock</Mono> tells the people with Supplier orders Use at
        each venue with an order it catches (<Mono>outOfStockHits()</Mono>, <Mono>tellPeople()</Mono>), once for a day.
      </P>
      <H3>Changing an order not yet sent</H3>
      <P>
        <Mono>PUT /pos/:id/lines</Mono> (approval; <Mono>to_send</Mono> only, else 409):{' '}
        <Mono>{'{ lines: [{ id, qty }], add: [{ quote_id, qty }] }'}</Mono>. <Mono>lines</Mono> sets
        quantities (0 deletes the line; a changed one is stored as <Mono>fitQty()</Mono> against the
        quote's minimum and steps today, which <Mono>loadPoLines()</Mono> returns as{' '}
        <Mono>min_qty</Mono> / <Mono>order_multiple</Mono> only while the quote is still for the line's
        pack, else null; an unchanged quantity is left alone). <Mono>add</Mono> takes only active prices of active suppliers
        (<Mono>loadItemQuotes()</Mono>) from the PO's own supplier (422 otherwise, also for another
        tenant's or a switched-off price) and refuses an item switched off in the inventory (422). A new
        line copies the item and the quote like <Mono>createPurchaseOrder()</Mono> does (name, category,
        storage, base unit, code, product name, pack label and base quantity,{' '}
        <Mono>quotePrice(q, venue)</Mono>, VAT) at <Mono>fitQty(qty)</Mono>, after the lines already
        there. A product already on the order (same quote, not added on receipt, after the{' '}
        <Mono>lines</Mono> changes) tops its line up to <Mono>fitQty(qty + added)</Mono> instead of
        making a second line; the same product twice in one add counts twice. An order left with no lines
        is refused (cancel it instead). Totals are recalculated; nothing is marked amended (the supplier
        hasn't had it). <Mono>GET /venues/:id/catalog?supplier_id=</Mono> lists only items that supplier
        sells (<Mono>all</Mono> is ignored with it), each with all its active quotes, so callers filter
        the quotes to the supplier.
      </P>
      <P>
        Admin: Change quantities and Add items behind More on <Mono>PoDetail</Mono> (approvers, To send) open one edit
        mode (<Mono>editQty</Mono>, only the lines changed, <Mono>added</Mono> = <Mono>{'{ item, quote, qty }'}</Mono>).
        While it is open the next step and More are hidden, leaving asks, and with prices the totals come from the draft
        (<Mono>orderTotals()</Mono>) with the saved total as "Before these changes".{' '}
        <Mono>AddPoItemsModal</Mono> lists one row per quote of the supplier, shows quotes already on the
        order as not pickable and toggles picks; a new line starts at <Mono>fitQty(1)</Mono>, steps by{' '}
        <Mono>order_multiple</Mono> and warns with <Mono>qtyProblem()</Mono>. Save changes sends the changed{' '}
        <Mono>lines</Mono> and <Mono>add</Mono> together. Pepper's <Mono>change_purchase_order</Mono>{' '}
        searches with <Mono>supplier_id</Mono> and its card says when an add tops up a line already on
        the order. Tests: <Mono>api/test/po-add-items.test.mjs</Mono>.
      </P>
      <H3>Receiving</H3>
      <P>
        <Mono>POST /pos/:id/receive</Mono> (also on a received PO, to correct it): received quantity and
        status per line (<Mono>receiveStatusFor()</Mono> when not given; <Mono>missing</Mono>, Not delivered, is received 0 whatever
        quantity is sent, as the stock ledger adds what was received), packaging / damage / quality,
        a chilled and a frozen probe reading (required when such goods arrived;{' '}
        <Mono>DELIVERY_TEMP_MAX</Mono> 8 / -15°C), accepted, corrective action. <Mono>stamp</Mono> is what the form
        was opened on (<Mono>GET /pos/:id</Mono> gives it: <Mono>bookedStamp()</Mono>, made from the lines, what was booked in
        and the check): 409 <Mono>booked_in</Mono> or <Mono>changed_meanwhile</Mono> when somebody booked it in, corrected it
        or changed the order since (<Mono>assertAsOpened()</Mono>; <Mono>{'{ corrected, by, at, own }'}</Mono>), and theirs stays (<Mono>own</Mono> when the caller did: a last try whose answer was lost). Pepper&apos;s card pins it. Without a stamp it corrects what is there. A delivery without an order has nothing to stamp: after a try with no answer the form looks for what it sent first (<Mono>madeAlready()</Mono> in <Mono>components/purchasing/receiveAgain.js</Mono>). It upserts the
        venue's <Mono>fs_delivery_checks</Mono> row by <Mono>purchase_order_id</Mono> (a correction changes the
        answers, keeps the day, the time and who took it in, unless <Mono>received_date</Mono> is sent, and adds
        Corrected by, who and when, to the notes; when nothing had arrived before it, the correction is when the goods
        came, and the check is its): vendor, items
        (name, qty received, pack, category, ordered, status, temp_c by storage),{' '}
        <Mono>product_temp_c</Mono> = chilled else frozen, <Mono>temp_ok</Mono>, and a notes summary, so
        the Food safety page, the H&S status tiles and the AI tools see it like any other delivery.
      </P>
      <H3>Invoices on receiving (migration 197)</H3>
      <P>
        <Mono>POST /api/ai/invoices/read</Mono> (<Mono>routes/documentRead.js</Mono>; Supplier orders or
        Order approval manage + <Mono>ai_assistant</Mono> view, Pepper on) takes the PO and up to 6
        photos / PDFs. <Mono>services/invoiceReadAi.js</Mono> sends them to the main model with the
        order's lines as refs <Mono>L1..</Mono> and the supplier's other active quotes as{' '}
        <Mono>C1..</Mono> (up to 300), structured output <Mono>INVOICE_SCHEMA</Mono>, through{' '}
        <Mono>askForJson()</Mono> (<Mono>services/aiJson.js</Mono>: allowance and daily share checked,
        usage counted). <Mono>toInvoice()</Mono> turns refs back into ids (a ref not on the lists is
        ignored), matches lines Pepper left unmatched by supplier code then exact name, converts prices
        to ex VAT when the invoice includes it, and gives each line <Mono>qty_packs</Mono> /{' '}
        <Mono>price_pack</Mono> in the matched pack. The files are stored and the reading saved in{' '}
        <Mono>purchase_invoices</Mono>; the response hides prices without <Mono>purchasing_setup</Mono>{' '}
        view (<Mono>invoiceView()</Mono>).
      </P>
      <P>
        The receive body gains <Mono>invoice_id</Mono>, per line <Mono>invoice_idx</Mono> (null clears the
        invoice fields) and <Mono>invoice_price</Mono> (taken only from people who see prices; otherwise
        the reading's price is used), and <Mono>add[]</Mono>: <Mono>{'{ item_id, quote_id | pack, received_qty, invoice_idx, invoice_price, status, note }'}</Mono>,
        lines with ordered qty 0 (<Mono>added_on_receipt</Mono>). An added line booked in again with 0 is
        deleted. Ordered prices and PO totals never change. The PO detail returns{' '}
        <Mono>invoices</Mono> (applied, without lines) and, for price viewers, <Mono>price_list</Mono>{' '}
        (<Mono>priceListRows()</Mono>: kind <Mono>price</Mono> = the line's quote differs from the invoice
        at this venue, <Mono>new</Mono> = no quote, <Mono>product</Mono> = a substitute whose code or name
        differs from the ordered quote's). <Mono>POST /pos/:id/price-list</Mono> (Supplier orders setup manage):{' '}
        <Mono>company</Mono> sets the quote's price, <Mono>venue</Mono> the venue price,{' '}
        <Mono>add</Mono> makes a quote for the line's item (product name, code, pack from the body, else
        the invoice, else the ordered quote's pack; refused if the supplier already has it) and points
        the line at it, <Mono>usual</Mono> venue | company sets <Mono>inv_preferred</Mono>; history source{' '}
        <Mono>invoice</Mono> with <Mono>po_id</Mono>. The supplier's copy (<Mono>documentData()</Mono>)
        leaves added lines out. Admin: <Mono>components/purchasing/invoice.jsx</Mono> (InvoiceReader,
        readingToForm(), ExtrasSection, PriceListModal, InvoiceList) used by ReceiveForm and PoDetail;{' '}
        <Mono>GET /purchasing/venues/:id/catalog?all=1</Mono> also lists items without a supplier price.
        Tests: <Mono>api/test/invoice-reading.test.mjs</Mono>.
      </P>
      <H3>Invoice files and what an invoice owes (inventory wave 9, migration 411)</H3>
      <P>
        An invoice&apos;s photos and PDFs are private: <Mono>services/invoiceFiles.js</Mono> keeps them in the private store, and the only way to
        one is <Mono>GET /purchasing/invoices/:id/files/:n</Mono> (<Mono>routes/purchaseInvoices.js</Mono>; any purchasing view and
        supplier prices, 403 otherwise; <Mono>no-store</Mono>). The job <Mono>invoice-files</Mono> (daily, and as the API starts) runs{' '}
        <Mono>sweepInvoiceFiles()</Mono>: readings never applied go after <Mono>KEEP_DAYS</Mono> 45 with their files, files no row points
        at after a day, and files kept at <Mono>/uploads</Mono> before migration 411 are moved in and their public copy deleted.
      </P>
      <P>
        <Mono>invoiceMatch()</Mono> in <Mono>shared/invoiceMatch.js</Mono> compares a reading with the lines booked in with it:{' '}
        <Mono>sums</Mono> (its lines against its subtotal, subtotal and VAT against its total; null when it isn&apos;t printed) and{' '}
        <Mono>credits</Mono> (<Mono>short</Mono>, <Mono>overcharged</Mono> less what is going back, <Mono>charge</Mono>, and <Mono>not_ordered</Mono>, which is only{' '}
        <Mono>maybe</Mono>: in no sum, unticked). <Mono>chargedFor()</Mono> says what several lines of a reading charged in the order&apos;s packs;
        a quantity that wasn&apos;t converted (<Mono>qty_known</Mono>), VAT with no rate and a delivery charge of 0 are never compared. The PO detail carries it as{' '}
        <Mono>invoice_checks</Mono> (<Mono>services/invoiceMatchSvc.js</Mono>; without prices only what was charged for and didn&apos;t come, no
        money). <Mono>POST /purchasing/pos/:id/claims</Mono> <Mono>{'{ invoice_id, items: [{ key, net }], note }'}</Mono> (Supplier orders or Order
        approval Manage, and prices) works them out again under the order&apos;s lock and makes a <Mono>purchase_returns</Mono> row of kind{' '}
        <Mono>claim</Mono>: 409 <Mono>changed_meanwhile</Mono> for one asked for already or a net that isn&apos;t the one shown. An open request that no longer says what is owed is in the check&apos;s{' '}
        <Mono>wrong</Mono>, a line it names can&apos;t be taken off (422 <Mono>returned</Mono>), and its file needs prices (403). It makes no stock
        move. An overcharge credited comes off the delivery&apos;s own cost in <Mono>deliveryMoves()</Mono>, so the average paid follows. Admin:{' '}
        <Mono>components/purchasing/invoiceCheck.jsx</Mono>. Tests: <Mono>shared/test/invoiceMatch.test.mjs</Mono>,{' '}
        <Mono>api/test/purchasing-invoices.test.mjs</Mono>.
      </P>
      <H3>Deliveries without an order (migration 238)</H3>
      <P>
        <Mono>purchasing_settings</Mono> (one row per tenant, forced RLS; no row = off) holds{' '}
        <Mono>receive_without_order</Mono> <Mono>off | anyone | approvers</Mono>:{' '}
        <Mono>GET /api/purchasing/settings</Mono> (any purchasing view), <Mono>PUT</Mono> (Supplier orders setup
        manage, keeps <Mono>updated_by</Mono>). <Mono>mayReceiveWithoutOrder(setting, levels)</Mono> in{' '}
        <Mono>services/purchasingSvc.js</Mono> is the one rule (anyone = Supplier orders or Order approval
        manage, approvers = Order approval manage); <Mono>GET /meta</Mono> returns{' '}
        <Mono>receive_without_order</Mono> and <Mono>can_receive_without_order</Mono>.
      </P>
      <P>
        <Mono>POST /api/purchasing/venues/:venueId/deliveries</Mono>{' '}
        <Mono>{'{ supplier_id, received_date?, supplier_ref?, notes?, invoice_id?, lines: [arrived line], check }'}</Mono>{' '}
        (lines as the receive body&apos;s <Mono>add[]</Mono>, at least one; the supplier switched on; the day
        not after today and at most 31 days back, venue time) makes a purchase order with{' '}
        <Mono>no_order = true</Mono>, number from <Mono>nextPoNumber()</Mono>, delivery date = the day it
        arrived, never sent, then runs <Mono>receiveInto()</Mono>, the receive route&apos;s body moved into a
        function. For a <Mono>no_order</Mono> PO it differs: added lines get <Mono>qty = received_qty</Mono>{' '}
        and <Mono>added_on_receipt = false</Mono>; a correction sets each line&apos;s qty to what arrived and
        deletes lines at 0 (422 when none would be left); only OK or damaged (422 otherwise); a new{' '}
        <Mono>received_date</Mono> is checked and moves the PO&apos;s day and the delivery check&apos;s; the PO
        totals are recomputed as received × (invoice price ?? price), VAT at the invoice&apos;s rate ?? the
        line&apos;s; the delivery check&apos;s items have no <Mono>ordered</Mono> and its notes say booked in
        without an order. A price typed by a price viewer is stored as the line&apos;s{' '}
        <Mono>invoice_price</Mono>, so <Mono>priceListRows()</Mono> offers it. The order documents (
        <Mono>GET /pos/:id/file</Mono>) answer 409; send, mark sent, change, split and cancel already refuse a
        received PO. The order form&apos;s last order leaves <Mono>no_order</Mono> POs out.
      </P>
      <P>
        An invoice can be read before there is an order: <Mono>POST /api/ai/invoices/read</Mono> with{' '}
        <Mono>venue_id</Mono> + <Mono>supplier_id</Mono> instead of <Mono>po_id</Mono> (the same setting
        checked) sends no order lines and every active quote of the supplier as <Mono>C</Mono> refs, and
        stores <Mono>purchase_invoices</Mono> with <Mono>po_id</Mono> NULL (now nullable, with{' '}
        <Mono>venue_id</Mono> / <Mono>supplier_id</Mono> and a check that one or the other is set). The
        deliveries route takes it only while it has no PO and is the venue&apos;s and supplier&apos;s, then sets
        its <Mono>po_id</Mono>. <Mono>GET /purchasing/venues/:id/suppliers?all=1</Mono> also lists
        switched-on suppliers with no live price, with <Mono>prices</Mono> (how many).
      </P>
      <P>
        Admin: <Mono>components/purchasing/noOrder.jsx</Mono> (<Mono>PurchasingSettingsButton</Mono> in the
        Deliveries tab&apos;s tools, <Mono>NoOrderSupplierModal</Mono>, <Mono>noOrderPo()</Mono> = the PO the form
        works on until saved), the Deliveries tab&apos;s <Mono>no-order-start</Mono> button (then{' '}
        <Mono>?tab=deliveries&amp;new=&lt;supplier id&gt;</Mono>), ReceiveForm with{' '}
        <Mono>po.no_order</Mono> (When it came with the day and their reference, a stepper on each line and no ticks),
        ExtrasSection&apos;s <Mono>onAdd</Mono> and hand-added lines (
        <Mono>manualExtra()</Mono>, <Mono>ManualLine</Mono>, <Mono>priceTyped()</Mono> in{' '}
        <Mono>invoice.jsx</Mono>; ItemPickModal&apos;s <Mono>newLabel</Mono> may be a function of the
        supplier&apos;s packs), <Mono>NoOrderBadge</Mono> on cards and the PO page (no documents, Arrived, delivery 21
        for order 21). Pepper&apos;s <Mono>purchase_orders</Mono> says <Mono>no_order</Mono>, and{' '}
        <Mono>book_in_without_order</Mono> books one in through the same route (confirmed first). Prices added later:{' '}
        <Mono>GET /purchasing/venues/:venueId/to-price</Mono> and <Mono>PUT /purchasing/pos/:id/prices</Mono>{' '}
        <Mono>{'{ lines: [{ id, price, vat_rate? }] }'}</Mono>, once a line (409 <Mono>changed_meanwhile</Mono>), with price creep told. Tests: <Mono>api/test/purchasing-no-order.test.mjs</Mono>; the fixtures switch it
        on and book one in for the tenant sweep.
      </P>
      <H3>Units and yield (migration 298, inventory phase 1)</H3>
      <P>
        <Mono>inv_items.yield_pct</Mono> (numeric(5,2), 1 to 100, default 100: the usable share after trimming),{' '}
        <Mono>recipe_unit</Mono> and <Mono>count_unit</Mono> (nullable text: a standard unit of the item&apos;s kind
        or one of its own units, checked by <Mono>checkUsualUnits()</Mono> against <Mono>unitChoices()</Mono>, 422{' '}
        <Mono>unit_unknown</Mono>), and <Mono>inv_item_units</Mono> (item, <Mono>name</Mono> unique per item by{' '}
        <Mono>lower(btrim(name))</Mono>, <Mono>base_qty</Mono> &gt; 0 in the item&apos;s base unit; forced RLS).
        Routes in <Mono>routes/inventory.js</Mono>, Supplier orders setup manage: <Mono>POST /items/:id/units</Mono>{' '}
        <Mono>{'{ name, base_qty }'}</Mono> (a standard unit of the same kind or a name it has is refused by{' '}
        <Mono>unitNameProblem()</Mono>, 422 <Mono>unit_name</Mono>), <Mono>PATCH /units/:unitId</Mono> (a new name
        is written into the item&apos;s <Mono>recipe_lines.unit</Mono> and its usual units in the same transaction),{' '}
        <Mono>DELETE /units/:unitId</Mono> (409 <Mono>unit_in_use</Mono> with <Mono>recipes</Mono> while a recipe
        line gives the item in it). <Mono>loadItems()</Mono> returns <Mono>units</Mono>, <Mono>yield_pct</Mono>,{' '}
        <Mono>recipe_unit</Mono>, <Mono>count_unit</Mono> and <Mono>recipe_count</Mono>. An item in a recipe is
        switched off instead of deleted (<Mono>recipe_lines.item_id</Mono> has a plain foreign key), and its base
        unit can&apos;t change while it has own units or recipe lines. When it does change, a stored{' '}
        <Mono>recipe_unit</Mono> or <Mono>count_unit</Mono> of the old kind is cleared (one sent in the same PATCH is
        checked against the new kind), and received order lines in the old unit stop counting for Last paid and
        Average paid (<Mono>loadReceipts()</Mono>). The rules are <Mono>toBase()</Mono>,{' '}
        <Mono>unitChoices()</Mono> and <Mono>unitNameProblem()</Mono> in <Mono>shared/costing.js</Mono> (see
        Recipes and costing). Admin: <Mono>components/purchasing/units.jsx</Mono> (<Mono>UnitsCard</Mono>, an open
        item&apos;s Units and yield). The report subject Stock items offers the yield.
      </P>
      <H3>Barcodes and stock on hand (migration 287, Pepper-first 8B3)</H3>
      <P>
        <Mono>inv_items.barcode</Mono> and <Mono>inv_quotes.barcode</Mono>: a GTIN-8, 12, 13 or 14, its check digit
        checked by <Mono>barcodeProblem()</Mono> (<Mono>shared/catalogue.js</Mono>, the rule dishes use) in{' '}
        <Mono>ItemBody</Mono> / <Mono>QuoteBody</Mono> (<Mono>Barcode</Mono> in <Mono>routes/inventory.js</Mono>);
        the own code stays <Mono>code</Mono> / <Mono>supplier_code</Mono>. <Mono>GET /venues/:id/catalog?search=</Mono>{' '}
        matches a whole barcode (item or live price; a price&apos;s barcode gives <Mono>matched_quote_id</Mono>);{' '}
        <Mono>quoteView()</Mono> carries <Mono>barcode</Mono>; Pepper&apos;s <Mono>pickItem()</Mono> and{' '}
        <Mono>find_inventory_items</Mono> match it.
      </P>
      <P>
        Stock on hand and counts (migration 287) moved to the stock area in inventory phase 4a (27 Nov 2026,
        migrations 305 to 307): the tables, <Mono>routes/stock.js</Mono>, <Mono>services/stockSvc.js</Mono>, the
        report subject (now <Mono>stock.on_hand</Mono>) and Pepper&apos;s stock tools are described under Stock.
        What stays here: <Mono>countToBase()</Mono> and <Mono>stockLow()</Mono> in <Mono>shared/procurement.js</Mono>{' '}
        (which re-exports <Mono>stockOnHand()</Mono> from <Mono>shared/stock.js</Mono>), and deliveries as the
        ledger&apos;s first move source (<Mono>received_qty</Mono> x the line&apos;s own <Mono>pack_base_qty</Mono>).
      </P>
      <P>
        Step 9b and 9c (no migration): <Mono>GET /stock/venues/:venueId</Mono> adds each item&apos;s{' '}
        <Mono>par_base</Mono> (the highest par on the venue&apos;s active order lists), <Mono>low</Mono>{' '}
        (<Mono>stockLow(onHand, par)</Mono> in <Mono>shared/procurement.js</Mono>; test id <Mono>stock-low</Mono>) and{' '}
        <Mono>quote_barcodes</Mono>. Pepper (in <Mono>ai/tools/stock.js</Mono> since phase 4a): <Mono>stock_on_hand</Mono> (read; items by name, code or barcode via{' '}
        <Mono>pickItem()</Mono>, or <Mono>low</Mono>; figures from that route, never recomputed) and{' '}
        <Mono>count_stock</Mono> (consequential; <Mono>countPlan()</Mono> checks units with <Mono>countToBase()</Mono>,
        then <Mono>POST /stock/venues/:venueId/counts</Mono>); <Mono>add_supplier_price</Mono> /{' '}
        <Mono>update_supplier_price</Mono> take <Mono>barcode</Mono> (<Mono>checkBarcode()</Mono>). Imports: the
        inventory import&apos;s <Mono>HEADERS</Mono> map Barcode, GTIN, EAN, UPC to <Mono>barcode</Mono> (the
        quote&apos;s on a row with a supplier, else the item&apos;s) and Item barcode to <Mono>item_barcode</Mono>;
        the price update&apos;s <Mono>PRICE_HEADERS</Mono> and <Mono>rows[].barcode</Mono> give{' '}
        <Mono>barcodes</Mono> (set on apply). A bad barcode (<Mono>fileBarcode()</Mono>) goes to{' '}
        <Mono>notes</Mono>, never <Mono>errors</Mono>: the row still imports. Pepper&apos;s{' '}
        <Mono>import_price_list</Mono> and <Mono>update_prices_by_code</Mono> pass <Mono>barcode</Mono> through.
      </P>
      <H3>Permissions and prices</H3>
      <P>
        Module group <Mono>purchasing</Mono>: <Mono>purchasing</Mono> (Use: fill in orders, send them for
        approval and start returns; Manage: also send purchase orders and book deliveries in; operators
        manage by default), <Mono>purchasing_approve</Mono> (place orders and change, split or
        cancel them; see Approval) and <Mono>purchasing_setup</Mono> (inventory, suppliers, order
        lists; owner/admin). Restaurant staff see prices only with <Mono>purchasing_setup</Mono> view:
        the order form, PO list and detail strip <Mono>price</Mono> and totals otherwise (
        <Mono>showPrices()</Mono>, <Mono>hideMoney()</Mono>). The PO files always carry prices: they
        are the supplier's document. <Mono>GET /purchasing/meta</Mono> tells the admin what the
        person can do.
      </P>
      <H3>Import</H3>
      <P>
        <Mono>POST /inventory/import</Mono> takes a base64 CSV or Excel file (route body limit 6 MB, up
        to 5000 rows) with the template's headings (<Mono>GET /inventory/import-template</Mono>; aliases
        in <Mono>HEADERS</Mono>). Items match by item code, else name; suppliers by name; quotes by
        supplier code, else pack name and size. Each row is checked in full before anything is written,
        so a bad row adds nothing. <Mono>dry_run</Mono> runs everything and rolls back.
      </P>
      <H3>Admin</H3>
      <DataTable
        head={['Page', 'File']}
        rows={[
          ['/inventory', 'Items and prices, pages/Inventory.jsx: the table (items/ItemTable.jsx: a row for each supplier price, the one ordered first on top) and, in components/purchasing/items/, ItemDrawer (Prices: Sellers.jsx with PriceWindows.jsx; About it: ItemForm.jsx; Units and yield), MoreWindow, ImportModal, Categories. In the address: ?item=<id> or new, &part=about or units, ?q= the search; ?tab=stock goes to /stock.'],
          ['/suppliers', 'pages/Suppliers.jsx: the list, and items/SupplierDrawer.jsx with Orders, Closed days, Venues (one venue at a time in a window; the others are sent back whole), Contact and Items. ?supplier=<id> or new.'],
          ['/purchasing/lists', 'pages/OrderLists.jsx: the lists (drag) beside the open one, its items by category (drag within a category, saved at once), the usual amount for each venue in packs with a Save of its own, name and venues in a window. ?list=<id>.'],
          ['/purchasing, /mobile/purchasing', 'pages/Purchasing.jsx, pages/mobile/MobilePurchasing.jsx around PurchasingApp in components/purchasing/ordering.jsx (the tabs Order, Deliveries and Returns). Order: orderHome.jsx, orderForm.jsx, orderRow.jsx, orderReview.jsx (ReviewModal mode request / place, SplitRequestModal, SendBackModal, PlacedView), orderSaver.js, suggest.jsx, basket.jsx, stock.jsx. Deliveries: deliveries.jsx, onePo.jsx (PoDetail), changePo.jsx, sendPo.jsx, moveSupplier.jsx, receive.jsx, receiveKeep.js, invoice.jsx, returns.jsx, noOrder.jsx, orderEmail.jsx. In the address: ?order=, ?po= (&book=1 to book it in), ?tab=deliveries (&new=<supplier> for one with no order) or returns, ?return=. An order opened from a link takes the page to its venue (onVenue); another venue picked closes it.'],
        ]}
      />
      <P>
        What those three pages say is <Mono>components/purchasing/itemWords.js</Mono> (test{' '}
        <Mono>api/test/purchasing-item-words.test.mjs</Mono>): <Mono>sellers(item)</Mono> puts an item&apos;s prices in order (the
        one <Mono>chooseQuote()</Mono> picks for no one venue, the others from the cheapest, the ones switched off) and marks the
        cheapest; <Mono>deliverySays()</Mono> is a supplier&apos;s delivery rule as a sentence; <Mono>packWords()</Mono> and{' '}
        <Mono>perWords()</Mono> are a pack and its price per kg, litre or each. A form over a stored row uses{' '}
        <Mono>useEdits()</Mono> (<Mono>items/parts.jsx</Mono>), which holds only what was changed.
      </P>
      <P>
        Shared UI in <Mono>components/purchasing/shared.jsx</Mono> (<Mono>NumInput</Mono>, read by <Mono>numberFrom()</Mono> in <Mono>orderWords.js</Mono>,{' '}
        <Mono>useOpenOrders()</Mono>, <Mono>LoadFailed</Mono> (what couldn&apos;t be read, and Try again, in place of a page that needs
        it), <Mono>QtyStepper</Mono>, <Mono>DayPicker</Mono>, <Mono>DateButton</Mono>, <Mono>Drawer</Mono>,{' '}
        <Mono>printHtml()</Mono>). The test data tool's past orders are now purchase orders (see Test Data Tools).
      </P>
      <H3>The Order tab and the order form</H3>
      <P>
        <Mono>OrderHome</Mono> (<Mono>orderHome.jsx</Mono>) lists what waits (requests, orders still to send from{' '}
        <Mono>useOpenOrders()</Mono>, drafts with something on them) and then the lists that have no draft, each with the{' '}
        <Mono>suppliers</Mono> of <Mono>GET /purchasing/lists?venue_id=</Mono> (<Mono>listDeliveries()</Mono>). What the tab,
        the form, the bar, the review and Ordered say is <Mono>orderWords.js</Mono> (test{' '}
        <Mono>api/test/purchasing-order-words.test.mjs</Mono>); each open part puts its name, sentence and tools in the page&apos;s
        header through <Mono>OrdersHead</Mono> (<Mono>head.jsx</Mono>: drawn in place on the phone, only the tools in a form sheet).
      </P>
      <P>
        <Mono>OrderForm</Mono> (<Mono>orderForm.jsx</Mono>) holds only what was changed over the order as read, so a line
        nobody touched follows the server. <Mono>useOrderSaver(orderId)</Mono> (<Mono>orderSaver.js</Mono>) saves the
        quantities 700 ms after typing, one request at a time (<Mono>PUT /orders/:id/lines</Mono>), writes them into the
        query&apos;s copy, sends a refused batch again line by line to find the one refused, keeps what failed and sends it again
        with the next change, on Try again, when the connection is back and on leaving. <Mono>flush()</Mono> answers whether
        everything is saved: the review, a basket, Suggest, a split and sending back stop when it isn&apos;t. The review&apos;s days
        and notes are kept by the form (<Mono>answers</Mono>), so Go back loses none.
      </P>
      <P>
        Each <Mono>OrderRow</Mono> (<Mono>orderRow.jsx</Mono>) shows the item with what is known about it in one line
        (<Mono>itemFacts()</Mono>), the usual amount as a button (<Mono>packsToPar()</Mono>), the pack with its size and price
        (<Mono>PackLabel</Mono>: <Mono>pack_name</Mono> and <Mono>pack_size</Mono>, from <Mono>packParts()</Mono> in{' '}
        <Mono>shared/procurement.js</Mono> via <Mono>quoteView()</Mono>) and the quantity. The pack opens{' '}
        <Mono>ItemModal</Mono>: the supplier switch, out of stock, and the working of the kept suggestion. More holds how the
        items are put together and what each shows, stored per device in <Mono>maca_purchasing_show</Mono>{' '}
        (<Mono>{'{ price, supplier, code, last, last_qty }'}</Mono>; only the price is on to start with, and is offered only
        when the order has <Mono>show_prices</Mono>). Below <Mono>sm</Mono> the usual amount and Take off sit beside the item&apos;s name.
      </P>
      <H3>Asking the central kitchen (migration 420)</H3>
      <P>
        <Mono>routes/purchasingKitchen.js</Mono> and <Mono>components/purchasing/kitchenAsk.jsx</Mono>; the tables, the rule and the
        kitchen&apos;s side are under Stock, The central kitchen. <Mono>loadOrder()</Mono> gives a line{' '}
        <Mono>kitchen_name</Mono> and no par when a kitchen supplies the item, and <Mono>supplierLines()</Mono> leaves it out of
        Suggest.
      </P>
      <H3>Suggest (inventory phase 9a, migration 320)</H3>
      <P>
        <Mono>POST /api/purchasing/orders/:id/suggest</Mono> <Mono>{'{ supplier_id, delivery_date?, item_ids?, dry_run?, stamp? }'}</Mono>{' '}
        (<Mono>SuggestBody</Mono>, strict): Supplier orders Use or Order approval Manage, the order editable by the caller
        (<Mono>assertEditable()</Mono>: 409 once placed) and Stock view (403 without: it reads on hand). The supplier
        and the items must be the group&apos;s (404), the items lines of the order on that supplier&apos;s price (422{' '}
        <Mono>suggest_items</Mono>), the day today or later (422 <Mono>delivery_date</Mono>); left out, the day the
        order already asks the supplier for, else its next delivery. <Mono>supplierLines()</Mono> takes the list&apos;s
        active items and the lines added, each on the price it is pinned to or the venue&apos;s usual one (a line whose
        pinned price is switched off is left out), with the list&apos;s par at the venue; the stock area&apos;s{' '}
        <Mono>suggestFor()</Mono> (<Mono>services/stockForecastSvc.js</Mono>, the rule <Mono>shared/forecast.js</Mono>)
        works each out, the order&apos;s own purchase orders left out of what is on its way. Every suggestion (forecast
        or par) is a row of <Mono>supply_order_suggestions</Mono> (migration 407): <Mono>qty</Mono> (packs of{' '}
        <Mono>quote_id</Mono>), <Mono>qty_base</Mono>, <Mono>basis</Mono>, <Mono>forecast_base</Mono>,{' '}
        <Mono>supplier_id</Mono>, <Mono>delivery_date</Mono>, <Mono>window_from</Mono> / <Mono>window_to</Mono>, the{' '}
        <Mono>working</Mono> (jsonb), <Mono>suggested_at</Mono> / <Mono>suggested_by</Mono> (the stock
        area&apos;s <Mono>stockPerson()</Mono>, the PIN person on a shared device); the last on a line is{' '}
        <Mono>latest</Mono> (one a line, a unique index), and the same answer asked again the same day replaces it. The
        order&apos;s lines are never touched. Placing keeps <Mono>supply_order_lines.placed_base</Mono> (after <Mono>fitQty()</Mono>), and <Mono>addToPo()</Mono> keeps what it added to a line
        in <Mono>purchase_order_lines.added_qty</Mono> (a split shares it out), so the report tells each order&apos;s part.
        The reply is sent after the transaction commits.
      </P>
      <P>
        <Mono>loadOrder()</Mono> gives each line its kept <Mono>suggestion</Mono> (<Mono>keptSuggestion()</Mono>:
        qty, base, basis, the delivery after next, when, by whom, summary, words) only with Stock view. The form
        (<Mono>components/purchasing/suggest.jsx</Mono>: <Mono>SuggestModal</Mono>, <Mono>SuggestMark</Mono>,{' '}
        <Mono>SuggestWorking</Mono>, <Mono>orderSuppliers()</Mono>; <Mono>OrderForm</Mono>&apos;s{' '}
        <Mono>suggested</Mono> map in <Mono>orderForm.jsx</Mono>, <Mono>{'{ item_id: { qty, before } }'}</Mono> by{' '}
        <Mono>waitSuggestions()</Mono> in <Mono>shared/forecast.js</Mono>) flushes the autosave, asks, puts each
        suggestion that differs from its line on the line marked (<Mono>data-suggested</Mono>, not saved), and saves it
        only on OK, OK all or a change (<Mono>setQty()</Mono> takes the mark off, with what the line had before; so do{' '}
        <Mono>setQuote()</Mono>, which saves the amount on another price, and the server&apos;s lines after a basket or
        a split), as Pepper&apos;s quantities are kept; Put back restores the quantities before
        (<Mono>putBackQuantities()</Mono>), which the server has. A kept suggestion&apos;s Use is in the line&apos;s
        own packs (<Mono>suggestionPacks()</Mono>: the suggestion was in packs of its <Mono>quote_id</Mono>).
        The Suggest modal names the day the server works out for: the order&apos;s asked delivery day when today or
        later, else the next delivery. Placing and sending for approval wait while any is marked. The report subject{' '}
        <Mono>stock.suggestions</Mono> reads the kept rows (see Stock). <Mono>loadOrder()</Mono>&apos;s{' '}
        <Mono>suggested_for</Mono> (supplier id to the day last suggested for, today or later) is where the review
        starts and what submit, a request and Pepper take when no day is given (<Mono>orderDay()</Mono>); its lines&apos; <Mono>stock.on_order</Mono> is what arrives before the delivery after the line&apos;s day
        (<Mono>loadIncoming()</Mono> with <Mono>arrivingBefore()</Mono>, transfers in included) and{' '}
        <Mono>on_order_later</Mono> the rest: up to par takes only the first off.
      </P>
      <H3>The Deliveries tab and booking in</H3>
      <P>
        <Mono>Deliveries</Mono> (<Mono>deliveries.jsx</Mono>) reads the open orders through <Mono>useOpenOrders()</Mono> and lists
        them by <Mono>deliveryGroups()</Mono>: due today, late, to send, on their way; Past orders asks for{' '}
        <Mono>status=received,cancelled</Mono> only once it is opened. Every sentence on this side is{' '}
        <Mono>components/purchasing/deliveryWords.js</Mono> (test <Mono>api/test/purchasing-delivery-words.test.mjs</Mono>); the
        row, search box and end bar are <Mono>deliveryParts.jsx</Mono>.
      </P>
      <P>
        <Mono>ReceiveForm</Mono> (<Mono>receive.jsx</Mono>) is a page in the order&apos;s place, at <Mono>?po=&lt;id&gt;&amp;book=1</Mono>{' '}
        (Back closes it). Each ordered line is ticked, one by one or all at once; <Mono>bookingLeft()</Mono> is what still stops it,
        and Book it in goes to the first of them rather than being disabled. A line counted by hand (<Mono>changed</Mono>, and
        every line of a delivery booked in before) keeps its count when an invoice is read, and takes only that another product came,
        with its note (<Mono>readOver()</Mono>), when it has no word of its own. Not delivered sets the line to 0.
      </P>
      <P>
        What is typed is kept in <Mono>localStorage</Mono> (<Mono>receiveKeep.js</Mono>, <Mono>maca_booking_in:&lt;po id&gt;</Mono>{' '}
        or <Mono>new:&lt;venue&gt;:&lt;supplier&gt;</Mono>, a week) until it is saved, with the reading; the order&apos;s page and the
        list offer Carry on. A save goes out at once also with no connection (<Mono>networkMode: 'always'</Mono>), and again by itself
        when the connection is back while the form is open. What was sent is kept with it: after a save with no answer the next try
        first reads the order (or the supplier&apos;s deliveries of that day), since posting <Mono>add[]</Mono> or a delivery without
        an order twice would book it in twice. <Mono>gotIn()</Mono> (<Mono>receiveAgain.js</Mono>) tells whether an order&apos;s got
        there: not while the order still has the <Mono>stamp</Mono> it was sent on, and otherwise when the lines, the food safety
        check, the invoice and the day are what was sent. <Mono>madeAlready()</Mono> looks for a delivery without an order by its
        lines and notes, also after Start again. What was changed after the try that got there is not saved, and the page, the order
        and the list say so (<Mono>later</Mono>). When the device can&apos;t keep anything, leaving the page asks instead.
      </P>
      <P>
        Only lines somebody ticked or changed are kept, with how many were ordered then and the order&apos;s <Mono>stamp</Mono>. Once
        somebody else has booked it in or corrected it, <Mono>keptFor()</Mono> gives nothing and the order&apos;s page says so once; an
        order only changed since keeps what was typed, and its changed lines are to be ticked again. The form and the windows that take
        part of an order (<Mono>SplitPoModal</Mono>, <Mono>SplitRequestModal</Mono>, <Mono>MoveSupplierModal</Mono>,{' '}
        <Mono>StartReturnModal</Mono>) work on the order as it was when they opened, which is where <Mono>stamp</Mono> and{' '}
        <Mono>of</Mono> come from. After a 409 the order is read again and the only way on is to close them
        (<Mono>ChangedMeanwhile</Mono>, <Mono>deliveryParts.jsx</Mono>).
      </P>
      <H3>Returns and credit notes (inventory phase 9b, migration 321)</H3>
      <P>
        Goods sent back to the supplier from a delivery that was booked in (a purchase order <Mono>received</Mono>,
        with or without an order). The rule is <Mono>shared/returns.js</Mono>; the routes{' '}
        <Mono>routes/purchaseReturns.js</Mono> (mounted at <Mono>/api/purchasing</Mono> by{' '}
        <Mono>src/areas/purchasing.js</Mono>); loading, the supplier&apos;s copy and the email{' '}
        <Mono>services/purchaseReturnsSvc.js</Mono>; the stock move the stock area&apos;s <Mono>returnMoves</Mono>{' '}
        (<Mono>MOVE_SOURCES</Mono>, see Stock). Both tables have RLS enabled and forced.
      </P>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['purchase_returns', 'number (per tenant, RT-00012: returnNumberLabel()), kind return | claim (a credit asked for on an invoice: invoice_id, no stock move; migration 411), venue_id, po_id, supplier_id (RESTRICT, as purchase orders), status open | sent | credited | refused | cancelled, note (for the supplier, 500), returned_at (the stock move\'s moment: now, or up to RETURN_BACK_DAYS 14 back, never before the delivery was booked in), created_by (stockPerson(): the PIN person on a shared device), credit_expected / credit_vat (the lines\' lineAmounts() before VAT and the VAT), sent_at / sent_by / sent_via (email | driver | phone | website | print | other) / sent_to / send_error, send_started_at (claimed while it is emailed), send_tries / send_next_at / send_asked_by (tried again), chased_at / chased_by, credit_note_number (required when credited), credit_note_date, credit_amount (before VAT; null when recorded by someone who doesn\'t see prices), credited_at / credited_by, refused_at / refused_by / refuse_note, cancelled_at / cancelled_by / cancel_note, history ([{ action, by, at, note }]: emailed, marked_sent, credited, credit_changed, refused, cancelled).'],
          ['purchase_return_lines', 'return_id, po_line_id (the delivery\'s line; UNIQUE per return; null on a claim\'s line that is for none), claim_key (what of the invoice a claim\'s line is, UNIQUE per claim), item_id (SET NULL), copies of item_name, product_name, supplier_code, pack_label, base_unit, pack_base_qty (the line\'s own pack); qty (packs) and qty_base; price and vat_rate paid (paidPrice() / paidVatRate(): the invoice\'s where read, else the order\'s); credit_expected (qty x price, rounded); reason damaged | wrong_item | short_dated | quality | other; note (Other needs one).'],
        ]}
      />
      <DataTable
        head={['Route', 'What it does']}
        rows={[
          ['GET /pos/:id/returns', 'Any purchasing view. The delivery\'s returns (returnView()s) and, once received, its returnable lines (returnableLines(): received_qty over 0, an item still, returned_qty from returns not cancelled, left), each with returnPrefill() (a damaged line as damaged, a substituted one as wrong_item, all that is left, the receive note) and the price paid with prices; can_start, can_approve, show_prices.'],
          ['POST /pos/:id/returns', 'Supplier orders Use or Order approval Manage (canStart). StartBody { lines: [{ po_line_id, qty, reason, note, of? }], note, returned_at? }; of is how many the page showed could go back (409 changed_meanwhile when it is another number now). Locks the purchase order FOR UPDATE; 409 not_received unless received; 422 returned_at (returnedAtProblem()), 422 lines (returnLinesProblem(): a line of this delivery once, qty above 0 and no more than left, a reason, Other with a note). Number under an advisory lock (nextReturnNumber()). 201 with the view, sent after the transaction commits.'],
          ['GET /returns', 'Any purchasing view. ?venue_id (another group\'s venue is refused by the venue middleware) &supplier_id &po_id &status (csv) &owed=1 (open or sent) &overdue=1 (owed and returned_at at least the supplier\'s credit_days, else CREDIT_OVERDUE_DAYS 14, before `at`, default now) &at &limit (500). { returns, can_start, can_approve, show_prices, overdue_days }.'],
          ['GET /returns/:id, GET /returns/:id/file?format=pdf | html', 'Any purchasing view. The file is the supplier\'s copy (returnPdf() through pdfDoc.js, returnHtml()): it always carries the prices, as a purchase order\'s file does, and the name the group trades under with suppliers at the top (supplierDocumentName(): the Legal business name, else the Brand name, else the Account name).'],
          ['POST /returns/:id/send', 'Order approval Manage. Checked in one transaction (can_email: open or sent), then emailReturn() after it commits: the venue\'s email provider, the supplier\'s email and cc list, the PDF attached; an open return becomes sent (sent_via email); a failure keeps send_error and answers 422 email_failed; no email address 422 no_email. It is claimed first (409 email_sending); one that never left because the provider couldn\'t be reached is tried again after RETRY_MINUTES 5, 15, 60 and 240 by sweepReturnEmails() (job supplier-emails, every minute); one that may have gone (outcomeOf() unsure) never is.'],
          ['POST /suppliers/:id/chase-credits', 'Order approval Manage. { venue_id, return_ids }: one email for the credits of returns and claims the supplier was sent, marked chased_at first; 409 changed_meanwhile for one not waiting any more or chased in the last 12 hours. { count, to }.'],
          ['POST /returns/:id/mark-sent', 'Order approval Manage. MarkSentBody { via, sent_at? } (not in the future, the last 14 days, not before returned_at): an open return only (409 otherwise).'],
          ['POST /returns/:id/credit', 'Order approval Manage. CreditBody { credit_note_number, credit_note_date? (not after today at the venue), credit_amount?, reading_id? (what POST /api/ai/credit-notes/read kept for this return) }: open, sent, refused or credited (a correction; credit_changed in the history). An amount from someone without purchasing prices is 403 prices; left out, the stored amount stays.'],
          ['POST /returns/:id/refuse', 'Order approval Manage. RefuseBody { note } (required): open or sent. The stock move stays.'],
          ['POST /returns/:id/cancel', 'canStart. CancelBody { note? }: an open return by whoever may start one; a sent one only with Order approval (403 approval); never credited or refused (409). Its moves are gone (status cancelled is left out of returnMoves).'],
        ]}
      />
      <P>
        What may be done is <Mono>returnActions(ret, {'{ canStart, canApprove }'})</Mono> (can_email, can_mark_sent,
        can_credit, can_refuse, can_cancel), on every view and checked by each route (<Mono>mustAllow()</Mono>, 409{' '}
        <Mono>return_status</Mono>). Money (each line&apos;s price, vat_rate and credit_expected, the return&apos;s credit
        expected, VAT, total, credit_amount and credit_difference) is left out of <Mono>returnView()</Mono> without
        purchasing prices. <Mono>receiveInto()</Mono> (Correct the delivery) refuses 422 <Mono>returned</Mono> when a
        line would be booked in below what its returns not cancelled take back (<Mono>returnedOnPo()</Mono>). The{' '}
        <Mono>purchasing</Mono> module has a Use level since this phase (starting returns). Since 29 Nov 2026 Use
        also fills in orders and sends them for approval (<Mono>canDraft</Mono>, <Mono>canDraftOrApprove</Mono>;
        see Approval); sending purchase orders, booking deliveries in and the rest of the purchase-order side
        still need Manage, and Today&apos;s purchasing tasks need Manage too (<Mono>taskLevel()</Mono> in{' '}
        <Mono>services/opsToday.js</Mono>). Today&apos;s <Mono>credit_overdue</Mono> (the purchasing source, through{' '}
        <Mono>GET /returns?overdue=1</Mono>) belongs to Order approval (<Mono>moduleOf()</Mono>). Admin:{' '}
        <Mono>components/purchasing/returns.jsx</Mono> (lazy from <Mono>ordering.jsx</Mono> and <Mono>onePo.jsx</Mono>): <Mono>PoReturns</Mono>{' '}
        under a booked-in delivery&apos;s lines, <Mono>StartReturnModal</Mono>, <Mono>ReturnModal</Mono>,{' '}
        <Mono>ReturnsTab</Mono> (<Mono>?tab=returns&amp;return=</Mono>; the nav record&apos;s tabs order, deliveries,
        returns). Pepper: <Mono>start_return</Mono> (consequential, needs Use, through these routes), <Mono>supplier_returns</Mono>,{' '}
        <Mono>send_return</Mono> and <Mono>record_credit_note</Mono> (<Mono>ai/tools/purchasingReturns.js</Mono>, Order approval). Reports:{' '}
        <Mono>purchasing.returns</Mono>, <Mono>purchasing.return_lines</Mono>, the starter Credits still owed.
      </P>
    </section>
  )
}
