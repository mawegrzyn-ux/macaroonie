// src/pages/docs/web-ordering.jsx
// The Docs page's "Web Ordering" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'web-ordering'
export const label = 'Web Ordering'
export const order = 320

export function Section() {
  return (
    <section id="web-ordering" data-doc="">
      <H2>Web Ordering</H2>
      <P>
        Collection and delivery orders from the tenant website (migrations 122 and 433) with pluggable payment
        gateways. Modules <Mono>web_orders</Mono> (board, actions, sold out, pause) and{' '}
        <Mono>web_ordering_setup</Mono> (settings), group <Mono>web_ordering</Mono>. The{' '}
        <Mono>orders</Mono> table has a <Mono>channel</Mono> column (<Mono>web</Mono> |{' '}
        <Mono>pos</Mono> | <Mono>table_qr</Mono>) so the POS and table ordering can reuse it.
      </P>
      <H3>Tables</H3>
      <DataTable
        head={['Table', 'Notes']}
        rows={[
          ['ordering_settings', "One row per venue (PK venue_id): is_enabled, is_paused + pause_message, hours jsonb [{ day 0-6 (0 = Sunday), windows: [{ open, close }] }], menu_ids uuid[] (which menus are online, written by Menus > Menu times since migration 230; the column menu_schedules went with that migration, see Menu times online below), allow_asap, lead_time_mins, slot_interval_mins, max_orders_per_slot (NULL = no limit), max_days_ahead, min_order_pence, auto_accept, order_type_ids jsonb { collection, delivery, eat_in } + revenue_stream_id (migration 170: the sale context for tax and the kitchen; a fulfilment with no type uses the tenant's type of that name, fillOrderTypes() in loadSettings()), tips_enabled + tip_percents int[], payment_methods text[] (gateway keys, checkout order), collection_instructions, confirmation_note, hours_extension jsonb (migration 223: today's hours later than usual, see Collection slots). No row = defaults (disabled); GET fills hours from loadOpeningHours()."],
          ['ordering_item_availability', "Per-venue sold out: (venue_id, item_id, sold_out_until). NULL until = until turned back on. item_id has no FK because menu saves re-insert items (with the same ids since migration 121)."],
          ['orders', "service_date (venue-local collection day) + order_number (1, 2, 3 per venue per day, UNIQUE) under pg_advisory_xact_lock on venue + day. public_token is the guest key (status page, like manage_token). status: pending_payment, placed, accepted, preparing, ready, completed, rejected, cancelled, expired. promised_at is the ready time (ASAP or the chosen slot). Money in pence: subtotal, tip, total, vat (VAT-inclusive), paid, refunded; payment_status unpaid | pending | paid | failed | partially_refunded | refunded."],
          ['order_items', "Copies name, options [{ group, label, price_pence, mode }], unit and line totals, vat_rate and vat_pence at the time of ordering. menu_item_id is a plain uuid (no FK), for reports only."],
          ['order_events', "Status history and audit: type status | payment | refund | time | note, from/to status, detail jsonb, actor (staff email, guest, system)."],
          ['order_payments', "One row per payment attempt: gateway (a gateway key, or cash / card_terminal for counter payments), gateway_ref (UNIQUE per gateway), amount, refunded, status, raw jsonb."],
          ['platform fee', "tenants.ordering_fee_percent (0-20, platform admin only: Platform page, PATCH /api/platform/tenants/:id). Each order stores platform_fee_percent and platform_fee_pence = subtotal x percent (tips excluded) when it is created. Shown in the report. The Stripe gateway will pass it as application_fee_amount on online payments; pay-at-counter fees are for invoicing."],
          ['menu additions', "menu_items.is_orderable, min_order_qty (migration 133: NULL or 2-99; loaded as item.min_qty by loadOrderingMenu(); priceBasket() adds a min_qty error per dish when the qty over all its lines is below it; the guest page's openItem() starts at the shortfall and changeQty() removes a line rather than go below); menu_variant_groups.price_mode (base | extra), min_select, max_select. email_log.order_id."],
        ]}
      />
      <H3>Delivery and days with their own times (migration 433)</H3>
      <P>
        <Mono>shared/delivery.js</Mono> is the one rule for postcodes and areas: the server, the guest page
        (served at <Mono>/order-api/delivery.js</Mono>) and Ordering setup all call it. A whole postcode beats its
        sector, a sector its district. The shape is checked, not whether the postcode exists.
      </P>
      <DataTable
        head={['Part', 'Notes']}
        rows={[
          ['ordering_settings.collection_enabled', "Whether guests can order to collect (migration 435, default true). With delivery_enabled it makes Collection only, Delivery only or Both; a CHECK and the PUT refuse neither (is_enabled stops every order). collectsFrom(settings) reads it. The guest page gets ordering.collection, and is_paused true when a delivery is all there is and nobody can pay for one. createOrder() refuses a collection with 422 collection_off. A location opened like another one starts on collection only."],
          ['ordering_settings', "delivery_enabled, delivery_areas jsonb [{ id, name, postcodes, fee_pence, min_order_pence | null }], delivery_travel_mins, max_deliveries_per_slot, delivery_pay_on_arrival, delivery_instructions, special_days jsonb [{ date, name, windows: [{ open, close }], early }]. PUT /api/orders/settings/:venueId refuses delivery on with no areas, a postcode in two areas and a day twice, and drops days gone by."],
          ['orders', "fulfilment 'delivery', delivery jsonb { line1, line2, town, postcode, instructions, area_id, area_name, travel_mins } (NULL after anonymise; in the customer export), delivery_fee_pence (also a line of charges and part of charges_pence)."],
          ['GET /order-api/venues/:id', "ordering.delivery { areas, note, payment_methods } or null (off, no areas, or no way to pay), ordering.special_days [{ date, name, open }], ordering.dates with the early days. A dish whose VAT differs on a delivery carries vat_rate_delivery."],
          ['GET /order-api/venues/:id/slots?how=delivery', "computeSlots({ fulfilment }): times are when the food arrives. The first is opening + travel, the lead time has the travel on top, and max_deliveries_per_slot counts deliveries alone."],
          ['POST /quote, POST /orders', "fulfilment and postcode (quote) or delivery { line1, ... } (order). The area, charge and minimum are found from the postcode on the server. 422 codes: delivery_off, delivery_area, delivery_address, min_order, slot_unavailable."],
          ['POST /order-api/venues/:id/postcode', "{ postcode } gives { state: 'found' | 'retired' | 'unknown' | null }: whether the postcode exists (services/postcodeCheck.js asks postcodes.io, POSTCODES_API_URL, sending only the postcode). Only a whole postcode in one of the areas is asked about, never BT; null is anything else, a slow or failed answer included. The page only asks the guest to look again: createOrder() never reads it. Answers are kept in Redis (mac:postcode:<postcode>, found 60 days, the others 1 day), and one visitor can cause 20 asks an hour (mayAsk(), counted under a hash of their address)."],
          ['POST /order-api/venues/:id/addresses', "{ postcode } gives { addresses: [{ line1, line2, town }] } or { off: 'unavailable' | 'visitor' | 'limit' } (services/addressLookup.js, migration 436): Ideal Postcodes GET /postcodes/:postcode on the group's key, one credit when it has addresses, none otherwise. Asked only when the guest taps, for a postcode in an area, while orders aren't paused. A visitor has 5 an hour and 12 a day; the group's daily limit is taken before the call and given back when nothing was charged. Never an error: with off the guest types. ordering.delivery.find_address says whether the page offers it (a key is saved, and it wasn't refused in the last 15 minutes)."],
          ['GET, PUT, DELETE /api/orders/address-lookup', "The key (web_ordering_setup): { saved, key_hint, daily_limit, problem: 'key' | 'credit' | 'limit' | null, used: { today, month, last_month } }, never the key. PUT { api_key?, daily_limit? } checks a key with GET /keys/:key (free); checked false when the service didn't answer."],
          ['address_lookup_settings, address_lookup_days', "One row per group: api_key (sealed), key_hint, daily_limit (50), problem and problem_at. Lookups paid for each UK day. No address is stored."],
          ['priceBasket({ delivery: { fee_pence } })', "Adds the charge { kind: 'delivery' } after promotions, at the highest VAT rate among the order's dishes."],
          ['orderGateways(settings, ctx, fulfilment)', "A delivery is paid online, or on arrival when delivery_pay_on_arrival is on."],
          ['dayWindows(), orderingDates()', "A special day's windows replace the week's (none: closed); early days are ordered for past max_days_ahead."],
          ['KITCHEN_AHEAD_HOURS (kitchenSvc.js)', "An accepted order more than 10 hours ahead is not sent to the kitchen; catchUpOnlineOrders() sends it when it is near (index orders_due_in_kitchen_idx). The kitchen's promised_at is the order's less travel_mins."],
          ['GET /api/orders', "later [{ date, orders, fresh, newest }]: the open orders for days after today, whatever day is asked for. opsToday's online_orders makes a task a day from it."],
          ['Emails', "order.delivery in place of order.confirmation, order.sent when a delivery is completed (no order_ready for a delivery)."],
          ['Reports', "online.orders: Delivery charge, Delivery area, Delivery postcode (personal), Deliveries and Delivery charges."],
        ]}
      />
      <H3>Menu times online (migrations 130, 230)</H3>
      <P>
        Which menus are online and when each is on are set on Menus &gt; Menu times (see Menus &gt;
        Menu times), not here. <Mono>loadSettings()</Mono> fills <Mono>settings.menu_schedules</Mono>{' '}
        from <Mono>webSchedules(tx, venueId)</Mono> (<Mono>services/menuTimesSvc.js</Mono>):{' '}
        <Mono>{'{ menuId: schedule }'}</Mono> for the menus whose Website cell gives them times
        (the menu&apos;s own, or the website&apos;s own); a menu with none is on whenever ordering is
        open. The <Mono>ordering_settings.menu_schedules</Mono> column was dropped by migration 230,
        which moved its schedules into <Mono>menu_times</Mono> rows (the menu&apos;s times, the website
        following them, kiosks and tills at any time, as they were). A schedule is{' '}
        <Mono>shared/menuSchedule.js</Mono>&apos;s:{' '}
        <Mono>{'{ from, until, times: [{ days: [0-6], start, end }] }'}</Mono> (0 = Sunday). No
        times = all day on its dates; no schedule = always on. <Mono>menuOnAt()</Mono> includes a
        window&apos;s end minute (a 15:00 slot is in 11:00–15:00, like ordering hours), windows that
        only touch don&apos;t overlap, and a window must end after it starts (no overnight). Two online
        menus on at once are allowed now (both are listed); Menu times shows them as a note.{' '}
        <Mono>GET /api/orders/settings/:venueId</Mono> returns <Mono>online_menus</Mono>{' '}
        <Mono>[{'{ id, name, times }'}]</Mono> (in <Mono>menu_ids</Mono> order, the times in words or
        null) and leaves <Mono>menu_ids</Mono> out of <Mono>settings</Mono>;{' '}
        <Mono>PUT /settings/:venueId</Mono> no longer takes menus, so an older copy of the page
        can&apos;t put a menu back online.
      </P>
      <P>
        <Mono>loadOrderingMenu(tx, venue, settings, {'{ dates, now }'})</Mono>: with dates (the
        ordering dates) a menu on none of them is left out; each menu carries{' '}
        <Mono>schedule</Mono> (scheduleLabel() text or null) and <Mono>on_now</Mono>. It always
        returns <Mono>itemMenus</Mono> (dish id to menu ids). <Mono>createOrder()</Mono> calls{' '}
        <Mono>itemOffAt()</Mono> at the promised time and returns 422{' '}
        <Mono>slot_unavailable</Mono> naming the dish. The guest page opens on the first menu on
        now, shows the schedule under the menu tabs, passes the basket to /slots, and resets a
        picked time that is no longer offered.
      </P>
      <H3>Prices: one implementation</H3>
      <P>
        <Mono>shared/orderPricing.js</Mono> (itemChoices, priceLine, priceBasket, vatIncluded)
        prices every basket. The server runs it in <Mono>orderSvc.createOrder()</Mono> against
        the live menu; the guest page imports the same file from{' '}
        <Mono>/order-api/pricing.js</Mono> only to show totals. A dish's choices: its ad-hoc
        variants (one required base choice, option ids <Mono>v:label</Mono> because variant
        rows are re-inserted on every menu save) plus attached option groups. Unit price =
        chosen base options (or the dish's own price when none) + chosen extras. A base option
        with no price counts as the dish's own price. The menu's variant display settings apply
        via <Mono>variantRules(menu)</Mono>, passed to <Mono>itemChoices()</Mono> by{' '}
        <Mono>loadOrderingMenu()</Mono>: <Mono>hide_unpriced_variants</Mono> drops null/£0
        options from the choices (so the server rejects them too),{' '}
        <Mono>hide_zero_priced_variants</Mono> sets <Mono>hide_zero_price</Mono> on each choice
        and <Mono>optionPriceText()</Mono> shows no price for £0 options. Kiosks follow the same
        settings, and so do the tills (1 Nov 2026; until then tills showed staff every option):{' '}
        <Mono>tillMenuData()</Mono> puts the menu's <Mono>variant_rules</Mono> on each dish for every device
        (guest loads add only the pictures and words) and <Mono>posChoices()</Mono> passes them to{' '}
        <Mono>itemChoices()</Mono>. VAT comes from the dish's
        tax levels (dish, section, menu) resolved by <Mono>taxFor()</Mono> (<Mono>shared/tax.js</Mono>)
        for the order's context, <Mono>orderContext(venueId, settings, fulfilment)</Mono>: the order
        type Online ordering setup gives that fulfilment and its revenue stream. <Mono>loadOrderingMenu()</Mono>{' '}
        sets each item's <Mono>vat_rate</Mono>; orders store <Mono>order_type_id</Mono> and{' '}
        <Mono>revenue_stream_id</Mono>. Tips are a percentage from{' '}
        <Mono>tip_percents</Mono>, outside VAT.
      </P>
      <H3>GDPR consent (migration 125)</H3>
      <P>
        Checkout has a required "order-only use of my details" box (it covers allergy notes,
        which are health data) and an optional, unticked newsletter box.{' '}
        <Mono>loadPrivacy(tx, tenantId)</Mono> in <Mono>orderSvc.js</Mono> owns the wording and
        finds the privacy policy link through <Mono>privacyPagePath()</Mono> (<Mono>businessNamesSvc.js</Mono>):
        the page the live site serves, from the published snapshot while the site is switched on (slug{' '}
        <Mono>privacy</Mono>, else a legal page whose slug contains "privacy"), never the draft rows.{' '}
        <Mono>GET /order-api/venues/:id</Mono> returns it as <Mono>privacy</Mono> for the page to
        show; <Mono>createOrder()</Mono> records the same text. <Mono>OrderBody.data_consent</Mono>{' '}
        must be <Mono>true</Mono> (400 otherwise).
      </P>
      <P>
        The names come from the business names rule (<Mono>docs/BUSINESS_NAMES.md</Mono>, decisions 6
        and 8), through <Mono>loadBusinessNames()</Mono> (<Mono>services/businessNamesSvc.js</Mono>,
        website, public); <Mono>tenants.name</Mono> is never read here (the group has no Site name of its
        own: <Mono>tenant_site.site_name</Mono> was dropped by migration 338). The order sentence is fixed,{' '}
        <Mono>ORDER_CONSENT</Mono> ("I agree that {'{legal_name}'} uses my details..."), filled
        by <Mono>fillNames()</Mono> (<Mono>shared/businessNames.js</Mono>) with the Legal business name
        (empty: the Brand name, then the Account name). The newsletter sentence is the group's (<Mono>tenant_business_details.newsletter_text</Mono>, Settings, Your business, else{' '}
        <Mono>DEFAULT_NEWSLETTER</Mono>), filled the same way (<Mono>names.newsletter.filled</Mono>). Both
        are read live: a change shows at once, with no Publish.
      </P>
      <DataTable
        head={['Part', 'Notes']}
        rows={[
          ['privacy (GET /order-api/venues/:id)', "{ business (the Brand name), policy_url | null, data_text, marketing_text, fingerprint }. fingerprint: wordsFingerprint(data_text, marketing_text) and policy_url: privacyPagePath(), both in businessNamesSvc.js (the one fingerprint and the one Privacy page look-up, which the gift voucher shop uses too)."],
          ['OrderBody.consent_words', "Optional: the fingerprint of the words the page showed (ordering.eta sends privacy.fingerprint). createOrder() works the words out again before anything is taken or stored; when they differ, 409 code words_changed, error WORDS_CHANGED_WORDS and privacy (today's words): nothing is stored (no customer, no newsletter tick, no order). The page shows the new words with both ticks cleared. Without it (a page loaded before it), the order records the words worked out at that moment."],
        ]}
      />
      <DataTable
        head={['Column', 'Notes']}
        rows={[
          ['orders.data_consent_at', "When the guest agreed to the order-only use (order creation time)."],
          ['orders.consent', "jsonb { data: { text, at }, marketing: { text, at } | null, policy_url } as shown at checkout. Cleared to {} on anonymise."],
          ['customers.marketing_opt_in (+ _at, _source, marketing_opt_out_at)', "Newsletter status. Set on order creation when the box is ticked (source web_order); an unticked box never clears it. Cleared by POST /customers/:id/unsubscribe or anonymise. GET /customers?offset=…&newsletter=1 lists subscribers."],
        ]}
      />
      <H3>Ordering page and block (migration 126)</H3>
      <P>
        <Mono>website_pages.system_key</Mono> (<Mono>'order'</Mono>, unique per tenant, tenant-level; also{' '}
        <Mono>'loyalty'</Mono> since migration 214, see Loyalty)
        marks the built-in ordering page. Migration 126 seeds one per tenant with a website;{' '}
        <Mono>ensureTenantSite()</Mono> calls <Mono>ensureSystemPages()</Mono> (<Mono>services/systemPages.js</Mono>) for new sites. The
        pages API ignores slug / kind / is_published changes on it and refuses to delete it,
        unpublish it or make it a modal (422). <Mono>publishSvc</Mono> includes{' '}
        <Mono>system_key</Mono> in the snapshot. The <Mono>online_ordering</Mono> block picks its
        venue from: the route&apos;s <Mono>orderView</Mono>, then <Mono>data.venue_id</Mono>, then the
        location page&apos;s venue, then the only ordering venue, else a location picker, using{' '}
        <Mono>ordering_venues</Mono>, which <Mono>loadOrRender404()</Mono> attaches to every site
        bundle. Block data: <Mono>heading</Mono>, <Mono>hide_title</Mono> (hides the venue name),
        <Mono> venue_id</Mono>, plus the display options below. One per page: the app&apos;s script finds <Mono>#mo-app</Mono> by id.
        LinkPicker, sitemap and llms.txt link the page as <Mono>/order</Mono>.
      </P>
      <H3>Online ordering block options</H3>
      <P>
        <Mono>blocks/online_ordering.eta</Mono> turns the block data into{' '}
        <Mono>orderOptions</Mono> for <Mono>shared/ordering.eta</Mono>, which has a default for each
        (the status page passes none). Colours are theme role names mapped to{' '}
        <Mono>var(--c-*)</Mono>; ordering.eta only lets a <Mono>var(--c-x)</Mono> or #hex through.
        Layout switches are classes on <Mono>#mo-root</Mono> (<Mono>mo--modal-basket</Mono>,{' '}
        <Mono>mo--static-basket</Mono>, <Mono>mo--static-nav</Mono>); values are CSS variables on{' '}
        <Mono>.mo</Mono> and <Mono>.mo-sheet-back</Mono> (<Mono>--mo-offset</Mono>,{' '}
        <Mono>--mo-basket-bg</Mono>, <Mono>--mo-basket-fg</Mono>), so the pop-ups appended to body get
        them too. The sticky element is <Mono>.mo-basket-col</Mono> (the grid item), not the basket
        inside it, and the search box and tabs share one sticky <Mono>.mo-nav</Mono>. Search typing
        redraws only <Mono>#mo-nav-tabs</Mono> and <Mono>#mo-menu-body</Mono> so the box keeps focus.
        Category jumps and the scroll highlight use <Mono>barBottom()</Mono> (offset + bar height).
      </P>
      <DataTable
        head={['Block data', 'Default', 'Effect']}
        rows={[
          ['title_text, subtitle_text, hide_subtitle', "'' / '' / false", '{venue} and {address} are filled in; a new line in the subtitle becomes a line break.'],
          ['basket_mode', "'side'", "'modal': no basket column; the floating basket bar shows at every width."],
          ['basket_sticky', 'true', 'Sticky basket column (side mode), max-height with its own scroll.'],
          ['basket_bg, basket_text', "''", 'Theme roles. With a text colour the basket gets .mo-fg: muted text inherits and buttons invert to the basket colours.'],
          ['show_vat', 'true', 'Includes VAT under the basket subtotal and the checkout total.'],
          ['sticky_nav, sticky_offset', 'true, 0', 'Sticky .mo-nav at top: --mo-offset; the basket column sticks at offset + 16. sticky_offset > 0 sets --mo-offset; at 0 the page script measures the site header (findTopBars(): header, nav, .mc-header and body children that are sticky/fixed at top 0-8px, at least half the screen wide, under 40% of its height) and re-measures on resize (ResizeObserver).'],
          ['show_search', 'false', 'Accent-insensitive match on name, native name and description across all menus.'],
          ['search_style', "'bar'", "bar | icon_phone | icon. Icon: .mo-navrow with an absolute .mo-search-btn over the tab strip (tabs padded past it, ::before/::after mask what scrolls under); data-open-search swaps the row for .mo-search--open (state.searchOpen) via redrawNav(); data-close-search / Escape run closeSearch(). icon_phone = max-width 900px (phoneMq), re-rendered when the width crosses it."],
          ['highlight_favourites, favourite_label', "false, ''", 'is-fav card class and badge (default text House favourite) from the item featured flag.'],
          ['favourite_bg, favourite_text', "'', ''", 'Theme roles for the is-fav card: --mo-fav-bg / --mo-fav-fg; a text colour adds mo--fav-fg so the badge and description inherit it.'],
          ['item_notes', 'true', 'false hides the per-dish note field in the dish sheet.'],
        ]}
      />
      <P>
        Sticky only works because <Mono>head.eta</Mono> sets <Mono>overflow-x: clip</Mono> on{' '}
        <Mono>html, body</Mono>. With <Mono>hidden</Mono> on both, body became a scroll container and no
        sticky element on a tenant site worked, including the header block&apos;s sticky header.
      </P>
      <P>
        Dish cards already in the basket get <Mono>is-in</Mono> (primary outline) and a{' '}
        <Mono>.mo-in-basket</Mono> badge with the quantity summed over every basket line for that dish
        (<Mono>inBasket()</Mono> in <Mono>itemCardHtml()</Mono>). Every basket change calls{' '}
        <Mono>draw()</Mono>, so the cards update with it; no option, always on.
      </P>
      <P>
        Add in the dish sheet flies the dish&apos;s picture into the basket: <Mono>pictureSpot()</Mono>{' '}
        takes the sheet&apos;s <Mono>.mo-hero</Mono> while more than 30% of it shows in the sheet, else a
        square (at most 160 px) over the Add button (a combo&apos;s last page has no picture), measured
        before the sheet closes; after <Mono>draw()</Mono>, <Mono>flyToBasket(src, from)</Mono> puts an{' '}
        <Mono>img.mo-fly</Mono> (fixed, on <Mono>document.body</Mono>) there and animates it (Web
        Animations, 700 ms) to <Mono>basketSpot()</Mono>: the words of the side basket&apos;s{' '}
        <Mono>.mo-basket-title</Mono> (a Range around its text, not the whole heading) or the{' '}
        <Mono>.mo-bar .mo-btn</Mono> on phones and in pop-up basket mode, whichever shows in the
        window; on landing the copy goes and the spot gets a <Mono>scale(1.08)</Mono> bounce (the title
        from its left edge). No dish picture, no spot in sight or <Mono>prefers-reduced-motion</Mono>:
        no flight.
      </P>
      <H3>Collection slots</H3>
      <P>
        Computed, never stored (<Mono>computeSlots()</Mono>): slot times every{' '}
        <Mono>slot_interval_mins</Mono> across each window (close time included), available
        when at least <Mono>lead_time_mins</Mono> away and under{' '}
        <Mono>max_orders_per_slot</Mono>. Orders count against the first slot at or after
        their promised time; active statuses plus unpaid orders under 30 minutes old.
        ASAP: today, while a window is open (or opens within the lead time), promised at the
        later of now + lead time and the opening, rounded up to 5 minutes. Venue-local times
        go through <Mono>zonedToUtc()</Mono> / <Mono>localParts()</Mono> (Intl, DST-safe).
      </P>
      <P>
        A day&apos;s windows come only from <Mono>dayWindows(settings, date)</Mono> (sorted,{' '}
        <Mono>HH:MM</Mono>). Migration 223&apos;s <Mono>ordering_settings.hours_extension</Mono>{' '}
        (<Mono>{'{ date, until, open, by, at }'}</Mono>, set by <Mono>POST /api/orders/hours/:venueId</Mono>{' '}
        from the board&apos;s clock button) applies on its date only: the last window closes at{' '}
        <Mono>until</Mono>, or a day with no windows opens at <Mono>open</Mono> (when it was set,
        to 5 minutes) until <Mono>until</Mono>. <Mono>extensionFor()</Mono> checks a new one (later
        than now and than the usual close, a real time up to 23:59: windows don&apos;t cross
        midnight); a stored value that isn&apos;t a real time is ignored. Nothing clears it the next
        day: another date simply doesn&apos;t match. <Mono>todayHours()</Mono> is the board&apos;s{' '}
        <Mono>ordering.hours_today</Mono> (<Mono>usual</Mono>, <Mono>windows</Mono>,{' '}
        <Mono>extended</Mono>); Online ordering setup&apos;s save leaves the column alone. Admin:{' '}
        <Mono>HoursButton</Mono> / <Mono>HoursModal</Mono> / <Mono>HoursNotice</Mono> in{' '}
        <Mono>components/orders/shared.jsx</Mono>.
      </P>
      <H3>Payment gateways</H3>
      <P>
        <Mono>api/src/services/paymentGateways/</Mono>. The order flow only calls the gateway
        interface, documented in <Mono>index.js</Mono>: <Mono>start()</Mono> returns{' '}
        <Mono>none</Mono> (pay later), <Mono>succeeded</Mono> or <Mono>pending</Mono> with a
        public <Mono>client</Mono> object for the browser; optional{' '}
        <Mono>confirmFromClient()</Mono>, <Mono>parseWebhook()</Mono> (route{' '}
        <Mono>POST /webhooks/payments/:gateway</Mono>, raw body for signature checks),{' '}
        <Mono>refund()</Mono>, <Mono>cancel()</Mono>, <Mono>isAvailable(ctx)</Mono>. Shipping:{' '}
        <Mono>pay_at_venue</Mono>, <Mono>stripe</Mono> (below) and <Mono>demo</Mono> (a pretend card payment
        for pre-production; it trusts the browser, which a real gateway must never do). The context a gateway
        sees comes only from <Mono>paymentContext(venue)</Mono> in <Mono>index.js</Mono>
        ({'{ tenant: { id, stripe_account_id, stripe_ready, stripe } }'}, stripe being{' '}
        <Mono>stripeFor()</Mono>&apos;s credentials, below): <Mono>createOrder()</Mono>,{' '}
        <Mono>startPayment()</Mono> (a retry) and <Mono>GET /order-api/venues/:id</Mono>{' '}
        (<Mono>checkoutGateways()</Mono>) all load it, so a method guests can&apos;t use is never offered or
        started (422 &quot;That payment method is not available now&quot;).
      </P>
      <H3>Card payments with Stripe (Stripe Connect)</H3>
      <P>
        Migration 215. One Stripe platform account (Macaroonie&apos;s); each restaurant group connects its own
        Stripe account (Standard, country GB) and charges are <em>direct charges</em> on it: the group is the
        merchant of record, Stripe&apos;s fees are on its account, and the platform&apos;s online ordering fee
        (<Mono>orders.platform_fee_pence</Mono>, <Mono>tenants.ordering_fee_percent</Mono>) is taken as{' '}
        <Mono>application_fee_amount</Mono> (never the whole total). Every call is the platform&apos;s key with a{' '}
        <Mono>Stripe-Account</Mono> header (<Mono>stripeCall()</Mono> in{' '}
        <Mono>services/stripeConnect.js</Mono>, base <Mono>STRIPE_API_URL</Mono>, Stripe-Version 2024-06-20;
        network errors and 5xx are 502).
      </P>
      <DataTable
        head={['Piece', 'What']}
        rows={[
          ['Platform keys', "platform_secrets stripe_secret_key, stripe_publishable_key, stripe_webhook_secret (sealed with vault seal(); env fallback STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_CONNECT_WEBHOOK_SECRET; the saved key wins). platformKeys() caches 15 s per process; savePlatformKeys() checks the secret with GET /v1/account, the publishable key's shape and that both are the same mode, then saves (null removes). platformReady() = a secret (sk_ / rk_) and a publishable key of the same mode. Platform page > Payments tab (components/platform/StripeKeysCard.jsx), GET/PUT /api/platform/stripe (platform admins); the reply never holds a key, only hints, the mode and the webhook address (officeOrigin() + /webhooks/payments/stripe)."],
          ['The group\'s account', "tenants.stripe_account_id + stripe_charges_enabled, stripe_details_submitted, stripe_account_name, stripe_checked_at, stripe_domains. POST /api/stripe/connect { return_url } (owner/admin + manage on web_ordering_setup or pos_setup): makes the account the first time (POST /v1/accounts, idempotency key per tenant per minute, so a double click makes one but connecting again after Unlink makes a new one) and returns an account link (account_onboarding); return_url must be https on the root domain (localhost outside production, safeReturnUrl()). GET /api/stripe (view, stripeView()), POST /api/stripe/refresh (GET /v1/accounts/:id; 403 / 404 = the account was disconnected: charges off, 422), DELETE /api/stripe (forget the link; nothing is deleted at Stripe, and payments taken on the account are still read and refunded on it with the platform's key: stripeForAccount())."],
          ['Apple Pay / Google Pay', "refreshAccount() registers the group's site addresses (subdomain, staging, a verified custom domain) with POST /v1/payment_method_domains on the account once charges are on, recorded in stripe_domains so each goes once."],
          ['Gateway', "paymentGateways/stripe.js: isAvailable = tenant.stripe_ready (account linked and charges_enabled, platform ready). start() makes a PaymentIntent on the account (automatic_payment_methods, metadata.order_id / tenant_id / venue_id / order_number, application fee) and returns client { type: 'stripe', publishable_key, account, client_secret, amount_pence, currency }. confirmFromClient() reads the PaymentIntent back (never the browser's word; an order_id that differs = failed). piStatus(): succeeded, canceled -> cancelled, requires_payment_method with last_payment_error -> failed, else pending. refund() with refund_application_fee and an idempotency key per payment, refunded so far and amount; cancel() cancels the intent."],
          ['Webhook', "Connect endpoint on the platform account, address POST /webhooks/payments/stripe, events payment_intent.succeeded / payment_failed / canceled, account.updated, account.application.deauthorized. parseWebhook() checks Stripe-Signature (t=, v1= HMAC-SHA256 of t.body with the webhook secret, 300 s tolerance; verifySignature()), applies account events to the tenant (applyAccountEvent()), hands booking deposits (metadata.kind deposit) to depositWebhook() in services/depositSvc.js, and passes only PaymentIntents with metadata.order_id on as order payments (card machine sales come to the same endpoint). applyPaymentResult() is idempotent, so a webhook after the page confirmed does nothing."],
          ['Guest page', "views/site/shared/ordering.eta: when the payment's client.type is stripe, draw() hands over to showStripe(), which loads https://js.stripe.com/v3/ once (loadStripeJs()), mounts the Payment Element once per payment (draw() never redraws it, or what the guest typed is lost) with colorPrimary from --c-primary, and confirmPayment({ redirect: 'if_required', return_url: status page ?pay=<payment id> }). Success or processing: POST .../payments/:id/confirm, then the status page. A bank redirect comes back to the status page, which confirms the ?pay= payment, cleans the address and loads. The status page offers the same form while an order is still pending_payment."],
          ['Admin', "components/orders/StripeAccountCard.jsx (useStripeAccount(); Connect / Continue on Stripe, Check again (automatic when over 5 minutes old and after ?stripe=return), Stripe dashboard, Unlink with a confirm; the platform-not-ready note): in Online ordering setup under Payment, in Store tech > Card machines' account window and (migration 332) in Gift vouchers > Settings (public in areas.json for it). In own mode it draws OwnAccount (below)."],
        ]}
      />
      <H3>A group&apos;s own Stripe account (own mode)</H3>
      <P>
        Migration 332 (1 Dec 2026). A platform admin can set a group to take card payments on a Stripe account of its
        own that isn&apos;t linked to the platform (<Mono>tenants.stripe_mode</Mono> <Mono>&apos;connect&apos;</Mono>, the
        default, or <Mono>&apos;own&apos;</Mono>). Every payment path reads one function,{' '}
        <Mono>stripeFor(tenantId)</Mono> in <Mono>services/stripeConnect.js</Mono>, which returns the group&apos;s
        credentials now: {"{ mode, ready, publishable_key, account, key, account_id, livemode, fee_allowed, via, problem }"}. Connect:{' '}
        <Mono>account</Mono> is the Stripe-Account header, <Mono>key</Mono> null (the platform&apos;s), the fee
        allowed. Own: <Mono>account</Mono> null, <Mono>key</Mono> the group&apos;s secret, no fee (Stripe takes an
        application fee only through Connect). <Mono>account_id</Mono> is the account payments go to in either mode and is
        stored with each payment (<Mono>voucher_sales.stripe_account</Mono>, <Mono>booking_holds</Mono> /{' '}
        <Mono>payments.stripe_account</Mono>, <Mono>order_payments.raw.account</Mono>), and so is{' '}
        <Mono>livemode</Mono> (test or live: <Mono>voucher_sales.stripe_livemode</Mono>,{' '}
        <Mono>payments.stripe_livemode</Mono> from the PaymentIntent, <Mono>order_payments.raw.livemode</Mono>);{' '}
        <Mono>via</Mono> ({"{ account, key }"}) is spread into <Mono>stripeCall()</Mono>. A payment already taken is
        read, cancelled and refunded with <Mono>stripeForAccount(tenantId, storedAccount, livemode)</Mono> (the rule is{' '}
        <Mono>reach()</Mono>): in own mode the group&apos;s key, for a payment on its own account in the same mode as
        the saved keys; in connect mode the platform&apos;s key with the payment&apos;s account in the Stripe-Account
        header, for any account the group connected (the current one, or one it unlinked or replaced by connecting
        again: Unlink only clears our row, the account stays connected at Stripe, which refuses the call itself if the
        link is gone), never one in <Mono>tenants.stripe_own_accounts</Mono> (every account the group saved own keys
        for, kept on the way back to Connect: the platform&apos;s key can&apos;t reach those). Otherwise null, and{' '}
        <Mono>mustStripeForAccount()</Mono> turns that into a 409 (<Mono>stripe_elsewhere</Mono>) in words:{' '}
        <Mono>ELSEWHERE_WORDS</Mono> (refund it in that account&apos;s Stripe dashboard), or{' '}
        <Mono>otherModeWords(livemode, mode)</Mono> for a test payment under live keys (or the other way round),
        naming whose keys changed: the group&apos;s own in own mode, the platform&apos;s in connect mode (a group on
        Connect has no keys of its own);{' '}
        <Mono>stripeRefusal()</Mono> gives the same words for a page. A payment stored without a mode (before 332)
        isn&apos;t checked for it; one without an account counts as the connected account&apos;s.
      </P>
      <DataTable
        head={['Piece', 'What']}
        rows={[
          ['Columns', "tenants.stripe_mode (CHECK connect | own), stripe_own_secret (sealed, vault.js SEALED) + stripe_own_secret_hint, stripe_own_publishable (public by design, never sent by a route but as the publishable key Stripe.js needs), stripe_own_account_id / _account_name / _livemode / _charges_enabled / _checked_at, stripe_own_key_refused_at (Stripe refused the saved secret key on Check again; kept apart from _charges_enabled, which is what Stripe says of the account), stripe_own_webhook_id, stripe_own_webhook_secret (sealed), stripe_own_webhook_hash (sha256 of the endpoint's token, unique), stripe_own_domains, stripe_own_set_by / _set_at, stripe_own_accounts (text[]: every own account the group saved keys for, never cleared). voucher_sales.stripe_livemode and payments.stripe_livemode (null before 332). Report decision: tenants is a settings table (catalogue/group.js); no subject reads these."],
          ['The mode', "PUT /api/platform/tenants/:id/stripe-mode { mode } (routes/platform.js, requireAuth + requirePlatformAdmin) -> setStripeMode(): to own keeps the Connect link (unused); back to connect clears every stripe_own_* column and removes the endpoint at Stripe (best effort, logged). The Platform page's tenant edit card, Card payments (Stripe) (StripeModeSection in pages/Platform.jsx, its own Save, a confirm when going back to Connect); the tenants list sends stripe_mode, the own account's name and stripe_own_ready, and marks the row Own Stripe. Tenant rows from platform routes go through safeTenant() (never a stored secret or the hash)."],
          ['Saving the keys', "PUT /api/stripe/own { secret, publishable } (owner/admin + manage on web_ordering_setup, pos_setup or vouchers; own mode only, else 409 not_own) -> saveOwnKeys(): ownKeysProblem() (sk_ / rk_ and pk_, both test or both live, in words), the platform's own key refused, GET /v1/account with the key (401: not accepted; 403: a restricted key without the permission, in words naming what it needs), checkPublishable() (a PaymentIntent of 100 in the account's default currency made with the secret key, metadata kind key_check, read back with the publishable key and its client_secret as Stripe.js does, then cancelled in a finally: 401 or a miss is a 422 in words, so keys of two accounts or modes are refused before anything is made), then POST /v1/webhook_endpoints with the key (url officeOrigin() + /webhooks/payments/stripe-own/<token>, token 24 random bytes base64url, only its hash kept; enabled_events OWN_EVENTS: payment_intent.succeeded / payment_failed / canceled, charge.dispute.created / closed; api_version 2024-06-20; metadata tenant_id). Saved under the row lock in system mode (the new endpoint removed if the save fails; the account added to stripe_own_accounts; stripe_own_key_refused_at cleared), the old keys' endpoint removed (best effort, removeEndpoint(keys, id) tries each key in turn: on the same account and mode the new key first, since keys are usually changed because one was rolled and a rolled key is a 401; else only the old key), then refreshOwn(): GET /v1/account and the site's addresses registered with POST /v1/payment_method_domains on the key (stripe_own_domains). DELETE /api/stripe/own -> removeOwnKeys(). The reply is stripeView(): own { saved, account_id, account_name, mode, secret_hint, publishable_hint, webhook_ready, charges_enabled, charges_off, key_refused, key_refused_at, checked_at, set_by, set_at }, never a key."],
          ['Ready', "own: the keys saved (ownSaved(): the key readable, the publishable key, the account id, the endpoint and its signing secret), the key not refused (stripe_own_key_refused_at empty, in either mode), and with live keys Stripe's charges_enabled (ownReady(); own.charges_off when Stripe says no: the card says so, and with live keys nothing is offered until Check again finds it on; test keys are ready whatever it says); connect: as before. stripeFor().problem says why own mode isn't ready: key_refused, charges_off or keys (ownProblem()); ownProblemWords(problem, where) words it for the office and ownNotReadyError(s, where) makes it a 422 with that code (own_keys for keys), used by cardSetup.js's add route and cardSvc.js cardAccount(), so Store tech's check and a till's card payment or refund say the same. POST /api/stripe/connect answers 409 own_mode in own mode."],
          ['A refused key', "stripeCall() answers keyed: true for a call made with a key the caller gave (a group's own). stripeMust() words a 401 on such a call OWN_KEY_REFUSED_WORDS (add your keys again in Your Stripe account, code key_refused), the platform's key's refusal as before. refreshOwn() (Check again, and the card's own check after 5 minutes) uses the same words and stores the refusal as stripe_own_key_refused_at, for that key only (its sealed value compared), never as charges off: what Stripe last said of the account stays. Not ready from then (own.key_refused; the card's headline Stripe doesn't accept your saved secret key and a note to add the keys again, the charges-off note left out); saving keys again, or a Check again that Stripe answers, clears it. A 401 on a payment or refund doesn't store it."],
          ['Payments', "Orders: createOrder() records platform_fee_percent / _pence 0 when fee_allowed is false; the gateway's start() uses s.via, sends no application_fee_amount, keeps raw { account: account_id, mode, livemode }, and hands the browser publishable_key and account (null in own mode). Deposits (depositSvc.js startDeposit(), confirmDeposit(), refundDeposit(), cancelDepositIntent(tenantId, hold)), voucher sales (voucherSales.js startPurchase() with fee 0 in own mode, readIntent/cancelIntent(tenantId, ...), refundUnsold(), refundSale(), expireSales(), givePurchaseUp(), all with the sale's stripe_livemode; withRefundAccount() puts stripeRefusal()'s words in a sale's refund_problem, with refund_elsewhere), card machines (cardSvc.js cardAccount(): settings.connect = through the group's account, the own key and no header in own mode, ownNotReadyError() while it isn't ready; cardSetup.js checks stripeFor().ready the same way). refund_application_fee only where there is an account header. Stripe.js is made with stripeAccount only when the payment's account is set (ordering.eta, reservations_widget.eta, voucherApp.js)."],
          ['Own webhook', "POST /webhooks/payments/stripe-own/:token (paymentWebhookRoutes in routes/orderApi.js, raw body): ownWebhookTenant(token) finds the group in system mode by the token's hash (404 for none), verifySignature() with its unsealed signing secret (400), stripeEvent(event, own account id) (paymentGateways/stripe.js, shared with the Connect endpoint's parseWebhook()), then handlePaymentEvent() with own = that group: depositWebhook(), voucherWebhook(), voucherDispute() and order payments (looked up with tenant_id = own) each act only when eventAccepted(tenantId, own) says so: an own endpoint for its own group's payments, the Connect endpoint only for a group in connect mode (an own-mode group's event there is left alone, 200)."],
        ]}
      />
      <H3>Flow</H3>
      <DataTable
        head={['Step', 'Code']}
        rows={[
          ['Guest places order', "POST /order-api/venues/:venueId/orders (OrderBody). createOrder(): settings, the privacy words against consent_words (409 words_changed), gateway, slot check and order number under the advisory lock, server pricing, min order, customer upsert, INSERT as pending_payment. Then startPayment() outside the transaction (the gateway may call a provider)."],
          ['Payment result', "none: placeOrder() at once. pending: order_payments row + client action. applyPaymentResult() is idempotent; a second success for an already-paid order (a retry and a late earlier attempt both going through) is refunded automatically, never counted twice. A failed payment leaves the order pending_payment; POST /orders/:token/pay starts a new attempt."],
          ['Placed', "placed (or accepted when auto_accept). WS broadcast order.created to the venue's orders room (orders:<venueId>, staff with Online orders at View); order_confirmation email; accepted orders to the kitchen (kitchenOnOnlineOrder()). These run after the commit (afterPlaced(); afterStatus() for staff changes): applyPaymentResult() is commitPaymentResult() (the transaction) then those steps, and a repeated webhook stops at the succeeded payment, so a worker killed in between is caught up by the minute sweep, not by the repeat."],
          ['Catch-up', "catchUpOnlineOrders() (jobs/online-catch-up.js, every 60 s, system mode; 19 Dec 2026, migration 366's indexes): for orders placed to ready, each step between CATCH_UP_GRACE_SECS (30) and CATCH_UP_MINS (15) after its own time, decided by catchUpSteps(): the kitchen ticket and the kitchen's ready / collected moves (see Kitchen screens), and the order_confirmation (from placed_at) and order_ready (status ready, from ready_at) emails email_log has no sent row for, queued unless a job with their id is already there. The board needs nothing: it polls every 30 s; loyalty has its own sweep. Not caught up: order_cancelled emails and the refund after a cancel (changeStatus() refunds after its commit), a duplicate payment's refund (refundDuplicate())."],
          ['Staff', "changeStatus() with TRANSITIONS; accept can push promised_at by prep minutes. Reject/cancel of a paid order refunds through refundOrder(). markPaid() records cash / card_terminal. refundOrder() refunds online payments through their gateway and records counter refunds."],
          ['Expiry', "expireStaleOrders() runs with the hold sweep (jobs/hold-sweep.js, every 60 s): pending_payment older than 30 minutes becomes expired, pending payments are cancelled through the gateway."],
          ['Emails', "notificationQueue job order_email -> processOrderEmailJob() (jobs/orderEmailWorker.js). The job types order_confirmation, order_ready and order_cancelled send the guest email designer's kinds order.confirmation, order.ready and order.cancelled (KIND_OF_JOB in shared/emails/ordering.js), per venue. Inside one withTenant transaction it reads the order, its order_items and order_promotions, the venue with its website_config contact details, venue_email_settings, ordering_settings (collection_instructions, confirmation_note) and tenant_site, then buildGuestEmail() (services/guestEmails.js) with fieldsFor() and detailsFor(): the venue's design, else the group's, else the built-in. After it, renderGuestEmail() (MJML, soft) and sendEmail() with the plain-text part through mailFrom() (the venue's provider, else the platform's). An order without guest_email is skipped, and so is one email_log already has a sent (not failed) row of the type for ({ status: 'already_sent' }): each type goes once per order, also when its job runs again. queueEmail() adds the job with the one id orderEmailJobId(orderId, type) = order_email-<type>-<orderId> (BullMQ keeps one job per id; the queue keeps finished jobs), so adding it twice queues it once. Logged to email_log with order_id and template_type = the job type, sent or failed (a failure is thrown again for the retry). A worker killed between the send and the email_log row can still send it twice."],
        ]}
      />
      <H3>Routes</H3>
      <DataTable
        head={['Route', 'Notes']}
        rows={[
          ['GET /order-api/venues/:id', "Menu (publicItem: prepared choices, no raw variant rows; keeps vat_rate so the page can show Includes VAT, and featured = menu_items.is_featured), ordering settings, dates, payment methods. 404 when ordering is off."],
          ['GET /order-api/venues/:id/slots?date=&items=', "computeSlots(). items (the basket's dish ids, comma separated) drops times when a dish is not on any of its menus (isOn predicate from itemOffAt()); off_menu counts the dropped times, and ASAP is off when its promised time is dropped."],
          ['POST /order-api/venues/:id/quote', "priceBasket() for display."],
          ['POST /order-api/venues/:id/voucher', "The checkout's Gift voucher box (O1, migration 358): the quote body plus codes (1 or 2). Prices the basket on the server, then quoteVouchers(): { vouchers: [{ code_hint, take_pence, note? }], voucher_pence, due_pence, card_minimum_pence? }. payment_method (optional) names the gateway whose least charge applies (leastCharge(key, currency): the gateway's minimumPence, Stripe's cardMinimum() 30 in GBP, else 50; 0 for none or Pay when you collect); card_minimum_pence is there only when leaveMinimum() lowered a take. note: part of the voucher is held for an order waiting for payment (waitingWords()). Route limit 20 a minute, on top of 10 wrong codes an hour per address (voucher_tries, key order-ip:<hmac>). 404 voucher_unknown, 409 voucher (spendProblem's words, with code_hint), 422 vouchers_off, 429 tries."],
          ['POST /order-api/venues/:id/orders', "Place an order; returns token, status and the payment client action."],
          ['GET /order-api/orders/:token; POST .../pay; POST .../payments/:id/confirm', "Guest status, retry, browser confirmation."],
          ['/api/orders (admin)', "GET / (board: venue + day), GET /:id (events, payments), POST /:id/status | promised | mark-paid | refund, GET|PUT /settings/:venueId, POST /pause/:venueId (web_orders manage, no setup rights needed), POST /hours/:venueId ({ until: 'HH:MM' | null }, web_orders manage: today's hours later than usual, migration 223), GET|PUT /availability/:venueId[/:itemId], GET /report, GET /transactions[.csv] (see Transactions below), GET /gateways."],
          ['Site', "/order (sole ordering venue, or a location picker) and /locations/:slug/order render the tenant's built-in ordering page (website_pages.system_key = 'order', migration 126) through page.eta, passing orderView/orderVenue(s); its online_ordering block (blocks/online_ordering.eta) includes shared/ordering.eta. Sites published before 126 use DEFAULT_ORDER_PAGE (services/systemPages.js) until republished. /p/<slug> of that page redirects to /order. /order/status/:token still renders each template's order.eta around shared/ordering.eta."],
        ]}
      />
      <H3>Gift vouchers at checkout (O1, migration 358)</H3>
      <P>
        Money vouchers pay all or part of an online order (<Mono>docs/VOUCHERS.md</Mono> 6.7, 7, 13).
        The service is <Mono>api/src/services/orderVouchers.js</Mono> (ordering, public); the voucher
        rules it calls are the vouchers area&apos;s: <Mono>reserveHold()</Mono>, <Mono>addHistory()</Mono>,{' '}
        <Mono>findByCode()</Mono>, <Mono>behindTries()</Mono> in <Mono>voucherSvc.js</Mono> and{' '}
        <Mono>spendProblem()</Mono> in <Mono>shared/vouchers.js</Mono> (channel online: printed cards and
        item vouchers are refused in its words). Migration 358 adds <Mono>orders.voucher_pence</Mono>{' '}
        (what the vouchers were planned to pay; lowered if a hold is gone at placement) and{' '}
        <Mono>orders.voucher_settled_key</Mono> (status:payment_status:refunded when last settled).
      </P>
      <DataTable
        head={['Step', 'Code']}
        rows={[
          ['Placing', "OrderBody.voucher_codes (up to 2, deduped); payment_method optional when they cover the total. checkOrderCodes() counts wrong codes first, in a transaction that commits. In createOrder()'s transaction, under the venue day's advisory lock, after server pricing and the promotion locks (lockUses): planOrderVouchers() locks each voucher FOR UPDATE, then its reserved holds, and takes min(available, still due), then leaveMinimum(takes, due, leastCharge(gateway, currency)) so the card part is never 1p under the gateway's least charge (the last voucher takes less; takes of 0 are left out). A voucher held only by orders waiting for payment is refused in waitingWords() (held for an order waiting for payment, free again at about HH:MM: waitingHolds(), the latest hold's expiry less HOLD_AFTER_EXPIRY_MINUTES - 1). Covered: the order's gateway is gift_voucher; not covered and no method: 422 voucher_short. The online fee is on the food less the vouchers. holdOrderVouchers() then reserves a hold per voucher (channel online, order_id, expires_at = now + 30 + 15 minutes) and an order_payments row (gateway gift_voucher, gateway_ref = hold id, pending)."],
          ['Card for the rest', "The gateways charge onlinePart(order) = total_pence - voucher_pence (stripe.js, demo.js); Stripe's application fee is capped below it. A card success adds its amount to paid_pence; payment_status turns paid only when paid_pence >= total_pence. When startPayment() throws after the order has committed, createOrder() calls giveUpUnstarted(): the order (still pending_payment, nothing paid) turns expired with cancel_reason, its holds released and payments cancelled by settleOrderVouchers() at once, then the error goes on; a retry places afresh instead of meeting its own holds."],
          ['Placed', "placeWithVouchers() in orderSvc.js, in the placing transaction (startPayment none or success, applyPaymentResult): useOrderVouchers() turns each reserved hold used (used_event_id order:<id>) with a redeem history row (source hold, once), its payment succeeded; a hold gone since fails its payment, lowers voucher_pence and adds an order note (take the amount at collection). Then placeOrder(). A second webhook or confirm finds the order placed and the holds used: nothing twice."],
          ['Ended unplaced, rejected, cancelled', "settleOrderVouchers(): reserved holds released (release reason in the guest's words), pending voucher payments cancelled, voucher_settled_key set. Called from changeStatus() and expireStaleOrders(), and by sweepOrderVouchers() from the vouchers minute job (jobs/vouchers.js) for any order of the last 60 days whose key differs, which covers a crash in between."],
          ['Refunds', "refundOrder() takes payments newest first, so the card goes back before the voucher. The gift_voucher gateway (paymentGateways/giftVoucher.js, kept out of GATEWAYS: getGateway() and gatewayLabels() find it) refunds by voucherSvc creditVoucher() (the one credit rule, the till's too), source refund with id payment:refunded_before:amount, so a retry credits once; a voucher expired or cancelled since gets the credit and then an expire (source expiry) or cancel of the same amount. orderEmailWorker sums the gift_voucher payments' refunded_pence (voucher_refunded_pence, voucher_refunds) so refundLine() says the card part and the voucher part apart."],
          ['Shown', "publicOrder() adds voucher_pence and paid_pence; the guest page, the order emails (paymentLine, refundLine, detailsFor in shared/emails/ordering.js), the admin order panel, Transactions (tender Gift voucher) and the online orders report (Paid by gift voucher, gift_voucher_total) read them. Still due is total_pence - paid_pence on a placed order, whatever the method (a voucher that failed at placement leaves it all due). The voucher row reads held until paid on pending_payment, let go on expired (guest page and admin panel), else Paid by gift voucher; the admin's Take £X line only while the order is open."],
        ]}
      />
      <P>
        Locks go order, then voucher, then its holds. Sales figures still count the order&apos;s whole
        total; treating the voucher part as not new money (and its VAT) is the vouchers reporting
        step&apos;s (outstanding 374).
      </P>
      <H3>Admin</H3>
      <P>
        <Mono>pages/OrderingSettings.jsx</Mono> (Online ordering setup, Counter step 8): four parts in the address
        (<Mono>?part=</Mono> hours, payment, messages; <Mono>?stripe=</Mono>, the way back from Stripe, opens
        payment), one Save. <Mono>components/orders/setupWords.js</Mono> says what stops a guest
        (<Mono>whatStops()</Mono>), what a save would be refused for (<Mono>setupProblem()</Mono>) and what is sent:{' '}
        <Mono>PUT /settings/:venueId</Mono> replaces the whole row, so Save reads it again and{' '}
        <Mono>keepChanges()</Mono> puts only this page&apos;s changes on top (a pause made on the board meanwhile
        stays). Tests: <Mono>api/test/ordering-setup-words.test.mjs</Mono>.
      </P>
      <P>
        <Mono>pages/Orders.jsx</Mono> (board, report, transactions) and{' '}
        <Mono>pages/mobile/MobileOrders.jsx</Mono> are built on{' '}
        <Mono>components/orders/shared.jsx</Mono>: OrderBoard, OrderDetailModal,
        AvailabilityModal, PauseButton, useRealtimeOrders (the venue&apos;s orders room, /ws?venue=&amp;topic=orders: order.*, ordering.availability and ordering.settings refetch the board; Online orders at View, not retried after 4003; Services, WebSocket server), printTicket
        (80mm browser print). Menus.jsx sends is_orderable / vat_rate_* in its save payload;
        VariantGroupsManager sends price_mode / min_select / max_select. A base option's price comes
        only from <Mono>basePrice()</Mono> in <Mono>shared/orderPricing.js</Mono>: empty or £0 = none, the
        dish's own price stands (used by <Mono>priceChoiceSet()</Mono>, <Mono>fromPrice()</Mono>,{' '}
        <Mono>priceVaries()</Mono> (only when the base prices differ), <Mono>isPriced()</Mono>,{' '}
        <Mono>optionPriceText()</Mono>, the till's <Mono>priceChoices()</Mono> and the menu screens'{' '}
        <Mono>dishPriceText()</Mono>).
        <Mono> components/orders/ScheduleEditor.jsx</Mono> (date range + times of day) is shared by
        Menu times, Promotions and the menu screens&apos; playlists.
      </P>
      <P>
        What the board says is <Mono>components/orders/orderWords.js</Mono>, with no React in it (
        <Mono>api/test/ordering-office-pages.test.mjs</Mono> reads it): <Mono>boardSentence()</Mono> under the
        page&apos;s name, <Mono>dueWords()</Mono> (how far off an order is; late only while it is still to be
        made), <Mono>hoursWords()</Mono>, <Mono>daySales()</Mono>, <Mono>stillDue()</Mono>,{' '}
        <Mono>refundAmount()</Mono> (never more than is left) and <Mono>eventWords()</Mono>. The page also reads
        today&apos;s board whatever day is shown, so a new order is said on every tab. When a refetch fails the
        board keeps its last answer under a note (<Mono>orders-stale</Mono>). POST /:id/status answers 200 with{' '}
        <Mono>refund.error</Mono> when an order was rejected or cancelled but its money didn&apos;t go back:
        OrderDetailModal says it (<Mono>order-not-refunded</Mono>).
      </P>
      <P>
        Collected with <Mono>stillDue()</Mono> money asks first (<Mono>TakeFirst</Mono>, <Mono>order-take-first</Mono>,
        on the card and in the window): Paid cash and Paid card send POST /:id/mark-paid and then the status, one
        mutation (<Mono>status</Mono> with <Mono>take</Mono>), so a move that fails after the payment leaves the
        order paid and still Ready. A collected order that was never paid is still due and keeps the two buttons
        (mark-paid takes any order not rejected, cancelled, expired or awaiting payment). The answer to a step goes
        into the board&apos;s list at once, and <Mono>useStepGuard()</Mono> (<Mono>src/hooks</Mono>) then ignores
        taps on every card for 600 ms, because the next card has slid under the finger. The two order windows and
        the Publish window use the same guard for a main button that changes its job in place.
      </P>
      <P>
        GloriaFood orders (migration 159) join the board list when the venue&apos;s GloriaFood link has{' '}
        <Mono>show_on_board</Mono> on: same shape with <Mono>source: &apos;gloriafood&apos;</Mono>, a
        GloriaFood label, our own board status only (never paid, refunded or told to GloriaFood). On days
        before today, orders imported from GloriaFood&apos;s export (migration 162) come too, marked{' '}
        <Mono>imported</Mono>, in Done and view only. See Cash-up, GloriaFood. A board move
        to ready / completed also reaches the kitchen screens, and the kitchen moves the board status
        (migration 178, see Kitchen screens → GloriaFood orders).
      </P>
      <H3>Transactions: online sales with tender</H3>
      <P>
        <Mono>services/onlineSalesSvc.js</Mono> is the one implementation of the online sales list:{' '}
        <Mono>onlineTransactions(tx, {'{ tenantId, venue, from, to, source, tender, countedOnly }'})</Mono>{' '}
        reads <Mono>orders</Mono> + <Mono>order_payments</Mono> (succeeded / partially_refunded /
        refunded) and <Mono>gloriafood_orders</Mono> for one venue, and{' '}
        <Mono>transactionsCsv(report)</Mono> writes the same rows as CSV. Routes in{' '}
        <Mono>routes/orders.js</Mono>, both <Mono>web_orders</Mono> view, venue checked by{' '}
        <Mono>venueOf()</Mono>, at most 366 days (<Mono>MAX_DAYS</Mono>), at most 20,000 rows per
        source (<Mono>truncated</Mono>). Admin: <Mono>components/orders/TransactionsReport.jsx</Mono>{' '}
        (the Transactions tab in <Mono>pages/Orders.jsx</Mono>), which only shows what the route returns.
      </P>
      <DataTable
        head={['Part', 'Rule']}
        rows={[
          ['GET /api/orders/transactions?venue_id&from&to[&source=web|gloriafood|deliveroo|just_eat&tender=<key>&counted=1]', "{ venue, currency, from, to, gloriafood: { day_basis, day_starts_at } | null, totals { orders, not_counted, sales_pence, refunded_pence, net_pence, tip_pence, discount_pence, fees_pence, tax_pence, average_pence }, by_tender [{ key, label, orders, sales_pence, refunded_pence, net_pence, web { orders, net_pence }, gloriafood { ... } }], by_source, tenders, sources, rows, truncated }. tenders / sources list the whole range whatever the filters (the page's pickers); totals and rows follow the filters."],
          ['GET /api/orders/transactions.csv', "Same query, text/csv, filename online-sales-<venue>-<from>-to-<to>.csv. Columns Date, Time, Ready for, Source, Order, Type, Status, Counted, Tender, Tender detail, Total, Tips, Discounts, Delivery and fees, VAT / tax, Refunded, Net; pounds with two decimals; times at the venue; text cells starting with = + - @ get a leading ' so spreadsheets don't run them."],
          ['Days', "Own orders by service_date. GloriaFood orders by the venue's GloriaFood link: day_basis fulfill (fulfill_at) or accepted (accepted_at), each trading day from day_starts_at (tradingDay() from loyverseSvc.js, dayOf() binary search), so a day matches Cash-up's Fill from GloriaFood."],
          ['Counted', "Own: placed / accepted / preparing / ready / completed; rejected and cancelled listed as not counted; pending_payment and expired left out. GloriaFood: countsInRecon() (accepted, source not admin); cancelled and test orders listed as not counted. Sales = counted totals (tips in, discounts off); net = total - refunded (GloriaFood refunded is always 0: refunds stay in GloriaFood)."],
          ['Tenders', "One list for both sources (TENDERS): cash, card_counter, card_phone, online, test, unpaid, plus other:<raw>. Own orders: the largest successful payment's gateway (ownTenderKey(): cash, card_terminal, demo, a gateway with online = true), several payments named in tender_detail; no payment = unpaid with the order's payment method as detail. GloriaFood: gfTenderKey(payment) (CASH, CARD, CARD_PHONE, ONLINE; export wording kept as other:<wording>), detail = split methods, card type, Imported."],
          ['Privacy', "No guest names, emails, phones or addresses in the rows or the CSV."],
        ]}
      />
      <H3>Promotions (migration 131)</H3>
      <P>
        Module <Mono>promotions</Mono> (group <Mono>web_ordering</Mono>), page{' '}
        <Mono>pages/Promotions.jsx</Mono> (<Mono>/promotions</Mono>), API{' '}
        <Mono>routes/promotions.js</Mono> (<Mono>/api/promotions</Mono>: GET list with uses and
        discount given, GET /catalog, POST, PUT /:id, PATCH /:id/active, PATCH /reorder, DELETE).
        The discount rules are one file, <Mono>shared/promotions.js</Mono>:{' '}
        <Mono>priceBasket(itemsById, lines, {'{ tipPercent, promos, promoCtx }'})</Mono> calls{' '}
        <Mono>applyPromotions()</Mono>, so the server (<Mono>createOrder()</Mono>, the quote
        route) and the guest page (served as <Mono>/order-api/promotions.js</Mono>, which imports{' '}
        <Mono>/order-api/menuSchedule.js</Mono>) take off exactly the same amounts.
      </P>
      <P>
        The page&apos;s words are <Mono>components/orders/promotionWords.js</Mono>: <Mono>offerWords()</Mono> and{' '}
        <Mono>promoWords()</Mono> (the offer, and with when it runs), <Mono>howWords()</Mono>,{' '}
        <Mono>usesWords()</Mono>, <Mono>promoStatus(p, at)</Mono> (off, used, ended, scheduled, waiting, active,
        by the browser&apos;s clock: each venue&apos;s own decides when an order is placed) and{' '}
        <Mono>scheduleWords()</Mono>, which ScheduleEditor hands on to Menu times. Guests&apos; words stay{' '}
        <Mono>promoSummary()</Mono> and <Mono>promoTerms()</Mono> in the shared file.
      </P>
      <DataTable
        head={['Table / column', 'Notes']}
        rows={[
          ['promotions', "Tenant-wide. kind basket | item | bogo | free_item | bundle | tiered (132); discount_type percent | amount + discount_value (% or pence); item_ids + section_ids (item/bogo scope, both empty = every dish); buy_qty, get_qty, get_percent (bogo); min_subtotal_pence, required_item_ids (any one), max_discount_pence; apply_mode auto | manual | code + code (unique per tenant, case-insensitive); max_uses; schedule jsonb (menu schedule shape); venue_ids (empty = all); exclusive; sort_order = priority; badge_text, description."],
          ['bundle, bundle_price_pence, tiers (migration 132)', "bundle jsonb [{ label, item_ids, section_ids, qty }] (max 8) + bundle_price_pence for meal deals; tiers jsonb [{ min_pence, value }] (max 10, stored sorted, distinct min_pence) for tiered offers, value in discount_type. routes/promotions.js clean() clears the fields a kind doesn't use (e.g. discount_value = 0 for bogo / free_item / bundle / tiered)."],
          ['order_promotions', "One row per promotion an order used: promotion_id (SET NULL on delete), copied name and code, discount_pence."],
          ['orders.discount_pence, order_items.discount_pence', "subtotal_pence stays the full price; total = subtotal - discount + tip. Line VAT is on line_total - line discount. The tip % and the platform fee are on the discounted subtotal; the minimum order is checked on the full subtotal."],
        ]}
      />
      <DataTable
        head={['Rule', 'Where / how']}
        rows={[
          ['In play', "Automatic ones; manual ones in promoCtx.chosen (OrderBody.promo_ids); code ones in promoCtx.unlocked (ids found from OrderBody.promo_codes by findByCode()). Each must pass isLiveAt(): is_active, venue_ids, menuOnAt(schedule, at) with at = venue-local time of ordering."],
          ['Conditions', "unmet(): min_subtotal (before discounts), required_item, no_items (item/bogo with no covered dish), bogo_qty (fewer than buy + get covered units)."],
          ['Order', "sort_order ascending. Each promotion discounts what is left on each line (rem[]). Exclusive: applies only when nothing has yet, then closes the list; skipped ones get a not_combinable notice."],
          ['New kinds (132)', "free_item: the get_qty cheapest covered units (item_ids / section_ids) are get_percent off; its min spend excludes the value of those units (freeUnits()); none covered = free_item_missing. bundle: bundleFill() forms as many complete deals as the basket allows, each part filled with the dearest matching units not used yet; each deal's discount = its units' value - bundle_price_pence, spread over its units; nothing formed = bundle_missing with missing: [{ index, label, qty }] (no_items when no unit matches any part). tiered: tierFor() picks the highest tier with min_pence <= the full subtotal, applied like a basket discount; below the first tier, or after applying with a higher tier left = next_tier { short_pence, value, discount_type }. Auto promotions nudge on min_subtotal, bogo_qty, free_item_missing, bundle_missing, next_tier (NUDGES)."],
          ['Rounding', "Fractional per-unit discounts (bogo, free_item, bundle) go through settle(): the total is rounded once and split by allocate(), so a £15 meal deal costs exactly £15.00 (rounding each line separately could take a penny too many)."],
          ['Maths', "basket: % of the remaining total, or min(amount, remaining), spread over lines by allocate() (largest remainder, whole pence). item: per covered line, % of remaining or amount x qty. bogo: covered units sorted dearest first, in each group of buy + get the get cheapest are get_percent off. max_discount_pence scales the lines down with allocate()."],
          ['Guest feedback', "offers (manual ones that would apply, with saving_pence), notices (min_subtotal with short_pence, bogo_qty with more, required_item, no_items, not_now, not_combinable). Automatic ones only produce min_subtotal / bogo_qty notices. noticeText() words them."],
          ['Tenant scoping', "Every promotions query filters tenant_id itself (as well as RLS, forced since migration 176): listPromotions(tx, tenantId), venuePromotions(tx, venue, today) (uses venue.tenant_id), lockUses(tx, tenantId, ids), codeTaken(tx, tenantId, ...), and /catalog's menus, sections, dishes and venues. Update, switch, reorder and delete add AND tenant_id, so another tenant's id is a 404. orders.js venueOf() checks the venue belongs to the tenant (current_setting('app.tenant_id'))."],
          ['Dish picker (admin)', "DishPicker shows the chosen dishes and sections as removable chips plus a Choose dishes / Change the dishes button; the menu tree is DishPickerModal (the kit\'s Modal, above the editor), which edits a copy: Done writes it back, Cancel drops it. Names come from the catalog; ids no longer on a menu show as Removed dish / Removed section."],
          ['Uses', "Orders not rejected / cancelled / expired (promoSvc FREE_STATUSES). venuePromotions() drops used-up and ended ones; createOrder() calls lockUses() (FOR UPDATE on limited promotions, then a count) inside its transaction and returns 422 code promo_invalid when one has just run out. An unknown code is also 422 promo_invalid."],
        ]}
      />
      <DataTable
        head={['Route', 'Notes']}
        rows={[
          ['GET /order-api/venues/:id', "Adds promotions (running, non-code, publicPromotion(): no code) and has_promo_codes."],
          ['POST /order-api/venues/:id/promo-code', "{ code } -> { promotion } including its code, or 404 \"That code isn't valid\". The page keeps unlocked promotions and chosen offer ids in localStorage maca_promos_<venueId> and re-checks saved codes on load."],
          ['POST .../quote, POST .../orders', "promo_codes (max 5) and promo_ids (max 20) in the body."],
          ['GET /order-api/orders/:token, admin order detail and board', "promotions: [{ name, code, discount_pence }] (loadOrderPromotions())."],
          ['GET /api/orders/report', "totals.discount_pence, days[].discount_pence, promotions: [{ name, orders, discount_pence }]."],
        ]}
      />
      <P>
        Guest page (<Mono>shared/ordering.eta</Mono>): discount rows in the basket, checkout and
        status page; offers with Apply; notices (free_item_missing and bundle_missing carry a
        Choose / Add &lt;part&gt; button, data-promo-dish + data-part, handled by showPromoDish():
        one matching dish opens its sheet, several jump to the first one&apos;s section, switching
        menu tab if needed; coversIds() is exported for this); the promo code box; badge_text on
        dishes an item / bogo / free_item / bundle promotion covers (<Mono>promoBadges()</Mono>, live ones only); the promo box
        (migration 134: <Mono>promotions.show_in_box</Mono>, <Mono>box_bg</Mono> / <Mono>box_text</Mono> theme role or #hex,{' '}
        <Mono>box_image_url</Mono>; never for code promotions, forced off by <Mono>clean()</Mono> and{' '}
        <Mono>publicPromotion()</Mono>). <Mono>boxPromos()</Mono> / <Mono>promoCardHtml()</Mono> /{' '}
        <Mono>promoBoxHtml()</Mono> draw it twice, <Mono>.mo-promos--side</Mono> at the top of the basket column
        (the column then stops sticking and the basket sticks inside it, <Mono>.has-promos</Mono>) and{' '}
        <Mono>.mo-promos--top</Mono> under the title (phones, pop-up basket); one card at a time in a
        scroll-snap track with dot buttons, both kept on <Mono>state.promoIdx</Mono> by{' '}
        <Mono>syncPromoBoxes()</Mono>. Automatic text colour reads the role's real colour and picks dark
        text on a light background (<Mono>isLight()</Mono>). Card actions: Apply offer / Remove (manual),
        Applied −£x or the promotion's notice, See dishes / Start your deal (<Mono>showPromoDish()</Mono>).
        The Online ordering block's <Mono>show_promo_box</Mono> (default on) hides it. The old offers strip
        under the title is gone. Deep links: <Mono>?promo=CODE</Mono> checks and applies a code,{' '}
        <Mono>?offer=&lt;id&gt;</Mono> chooses a manual offer; both are then removed from the
        address. On a <Mono>promo_invalid</Mono> error the page re-reads the venue&apos;s
        promotions and re-checks its codes. Staff: the order detail, printed ticket and
        confirmation email show one line per promotion.
      </P>
      <H3>Promo block (promo_cta)</H3>
      <P>
        <Mono>blocks/promo_cta.eta</Mono>, editor <Mono>PromoCtaEditor.jsx</Mono>, canvas{' '}
        <Mono>PromoCtaCanvas</Mono> in <Mono>canvas/dataBlocks.jsx</Mono> (same markup; keep in
        step). Data: promo_id, heading, text, show_code, show_terms, button_text, button_link,
        style banner | card, bg / fg (theme roles), container. <Mono>loadOrRender404()</Mono>{' '}
        attaches <Mono>site_promotions</Mono> (<Mono>sitePromotions()</Mono> in siteRenderer.js:
        running today per <Mono>promoRunning()</Mono>, with summary, terms and link from{' '}
        <Mono>promoSummary()</Mono> / <Mono>promoTerms()</Mono> / <Mono>promoLink()</Mono>). Live
        data, not in the published snapshot, so the block hides as soon as the promotion stops.
        A one-venue promotion links to <Mono>/locations/:slug/order</Mono> when there are several
        ordering venues. The site bundle now carries <Mono>tenant_id</Mono> for this.
      </P>

      <H3>Phone orders (migration 445)</H3>
      <P>
        An online order with <Mono>orders.channel = 'phone'</Mono>, taken on a till and paid through a texted link. The design is
        section 5 of <Mono>docs/TEXT_MESSAGES.md</Mono>.
      </P>
      <DataTable
        head={['Piece', 'What it does']}
        rows={[
          ['services/phoneOrderSvc.js', 'What the till asks for and does, the pay page, the text. The order itself is createOrder({ phone }), its payment startPayment() and applyPaymentResult(), as a website order.'],
          ['/pos-api/phone-orders', 'Tills only: GET (today\'s), GET /menu, GET /slots, POST /quote, POST /addresses, POST / (key: sent twice, one order; replaces: the unpaid order it takes the place of), POST /:id/send, POST /:id/cancel. Till permission phone_orders, or approved_by.'],
          ['/manage/order/:token', 'The guest\'s page, POST /start and POST /confirm. /manage/:token sends an order\'s link here.'],
          ['/manage/order/:token/change', 'The guest changes it before paying (migration 446): GET the page, GET ../menu (orderingPage() of routes/orderApi.js, also with the website off) and ../slots, POST { order, lines?, when?, delivery?, notes?, allergy_add? }; what is left out stays. changeByGuest() makes a new order in the old one\'s place and moves the links and texts to it. 409 closed: paid, over, changed since, or not allowed.'],
          ['views/orders/change.eta', 'That page: views/site/shared/ordering.eta with orderChange, in the group\'s published look.'],
          ['orders', 'pay_by (when the link ends), taken_by, basket (what was ordered, to change or repeat it), replaces_id, guest_change { n, what, from_pence }.'],
          ['ordering_settings', 'phone_orders, phone_pay_mins, phone_guest_may (dishes, time, address, notes).'],
          ['pos/src/screens/PhoneOrders.jsx', 'The till\'s page; pos/src/lib/phoneOrders.js asks for the list every 10 seconds and says when one is paid.'],
        ]}
      />
    </section>
  )
}
