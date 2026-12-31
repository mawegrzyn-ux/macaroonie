// src/pages/docs/kiosks.jsx
// The Docs page's "Self-order kiosks" section. Docs.jsx gathers every file in this
// folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'kiosks'
export const label = 'Self-order kiosks'
export const order = 280

// ── SELF-ORDER KIOSKS ──────────────────────────────
export function Section() {
  return (
    <section id="kiosks" data-doc="">
      <H2>Self-order kiosks</H2>
      <P>
        Migration 172. Design in <Mono>docs/POS.md</Mono> section 10. A kiosk is a till device of kind{' '}
        <Mono>kiosk</Mono> (<Mono>pos_devices</Mono>, short code KS1, KS2 ...), linked by the code it shows
        like a till. The same app at <Mono>pos.&lt;domain&gt;</Mono> boots{' '}
        <Mono>pos/src/kiosk/KioskApp.jsx</Mono> (lazy) when the device's kind is <Mono>kiosk</Mono>, or with{' '}
        <Mono>?kiosk_preview=&lt;signed link&gt;</Mono> for the design editor's preview. A kiosk order is a
        counter check made from the till's own events, so it reaches the Counter list, the kitchen, Till
        reports and Cash-up with no special case; the kiosk is its server (<Mono>server_id</Mono> = the
        device id).
      </P>
      <H3>Orders: the till's events, the kiosk rules</H3>
      <P>
        <Mono>shared/kiosk.js</Mono> is the one place for what the kiosk app, the API and the admin share.{' '}
        <Mono>kioskOrder(config, basket, opts)</Mono> turns a basket into events, checked with{' '}
        <Mono>replay()</Mono> (the sequencer's rules): <Mono>check.opened</Mono> (counter, the kiosk's
        stream, the order type, <Mono>tab_name</Mono>, <Mono>tent</Mono>, the kiosk's own <Mono>number</Mono> and <Mono>order_no</Mono>), one{' '}
        <Mono>line.added</Mono> per entry (<Mono>kioskLine()</Mono>: <Mono>priceItem()</Mono> and{' '}
        <Mono>posTax()</Mono>), <Mono>promotions.set</Mono> when <Mono>checkOffers()</Mono>{' '}
        (<Mono>shared/pos/offers.js</Mono>: automatic combos and automatic till promotions) finds any, then
        for a card payment <Mono>payment.added</Mono> (<Mono>card_external</Mono>, the whole total),{' '}
        <Mono>lines.sent</Mono> and <Mono>check.closed</Mono>; with a gift voucher held for the order
        (<Mono>opts.voucher</Mono>, K1) first <Mono>payment.added</Mono> <Mono>gift_voucher</Mono> with its{' '}
        <Mono>voucher_hold_id</Mono>, <Mono>id</Mono> = the hold&apos;s payment id and the held amount, then the card
        for what is still due (none when the voucher covers it); for pay at the counter{' '}
        <Mono>lines.sent</Mono> only when <Mono>checkout.send_counter</Mono> is on (else staff send it when
        they take payment).
      </P>
      <P>
        The sequencer knows each kiosk as <Mono>kioskStaff(device)</Mono>{' '}
        (<Mono>{'{ kiosk: true, permissions: {} }'}</Mono>, in <Mono>staffById</Mono> next to the staff,{' '}
        <Mono>services/posSvc.js</Mono>). <Mono>kioskProblem()</Mono> in <Mono>shared/pos/checks.js</Mono>{' '}
        refuses (code <Mono>kiosk</Mono>) anything but <Mono>KIOSK_EVENTS</Mono>, approvals, events sent by
        another device in the kiosk's name, table orders, other servers' checks, lines not from the menu
        (price override, open item) and payments other than a card (<Mono>card_external</Mono>,{' '}
        <Mono>card_integrated</Mono>) or a <Mono>gift_voucher</Mono> with a <Mono>voucher_hold_id</Mono> (K1), each
        without tip or tendered cash. The shape check runs before it, so a gift voucher with a tip comes back as{' '}
        <Mono>invalid</Mono>; the voucher&apos;s own check (<Mono>voucherNeed()</Mono> / <Mono>voucherProblem()</Mono>{' '}
        in <Mono>shared/vouchers.js</Mono>) then judges the hold.
      </P>
      <H3>API</H3>
      <DataTable
        head={['Route', 'What it does']}
        rows={[
          ['GET /pos-api/config (kiosk)', 'kioskConfig() in services/kioskSvc.js: venue, settings, the kiosk\'s stream and its order types (ask_name / ask_tent), all order types, tax rates, menus / items / section_items (tillMenuData guest view: a section\'s item_ids leave out dishes isPriced() in shared/orderPricing.js says can\'t be priced, as online ordering does; they stay in items and section_items for combos), option groups with their kiosk fields, guest-visible dietary tags, the allergen notice, automatic till promotions, the design (normalised), translations for the design\'s languages, the device, loyalty (deviceLoyalty()), vouchers (K1: deviceVouchers() in services/voucherSvc.js, null while Vouchers is off, else { spend }, true when a money design on sale or retired may be spent on kiosks at this venue; payMethods() offers Gift voucher with the design\'s checkout.pay_voucher). No staff, no PINs. version = a hash of it; then sold_out and the prices stamp (liveFields(), not in the version, also in an unchanged reply; GET /pos-api/live sends just those).'],
          ['Kiosk device routes', 'A kiosk may only call GET /pos-api/me, GET /pos-api/config, GET /pos-api/live, POST /pos-api/events, its card machine routes (POST /pos-api/card/payments takes total with check_id from a kiosk, K1: see Gift vouchers below), POST /pos-api/kiosk/journeys, POST /pos-api/kiosk/receipts, the loyalty look-up and redemptions, and the gift voucher look-up, hold, release and keep (KIOSK_ROUTES); anything else is 403 code kiosk.'],
          ['POST /pos-api/kiosk/receipts', 'Kiosks only (migration 209, services/receiptSvc.js kioskReceipt()). { check_id, email? }: the order must be one this kiosk placed at its venue (pos_checks.server_id = the kiosk, else 404). Makes the order\'s pos_receipts row once (token: 24 random bytes, base64url) -> { url (deviceOrigin(\'kiosk\') + /receipt/<token>), sent_to }. With email (isEmail() in shared/kiosk.js, else 400): 422 for a void check, 429 after MAX_EMAILS (3), counted before sending. A paid check: the receipt (the guest email kind kiosk.receipt, built with buildGuestEmail() inside the transaction) is drawn and sent with its plain-text part through the venue\'s provider (mailFrom(): its email settings, else the platform\'s) after the transaction, the kiosk waiting; 422 when the provider refuses; only emailHint() (first letter and domain) and emailed_at are stored; sent_to is the hint. An open check (to pay at the counter, migration 210): the address is kept sealed until the till takes payment (sendWaitingReceipts()), -> will_send_to (the hint), sent_to null. 60 a minute.'],
          ['GET /receipt/:token', 'No login, device hosts only (pos., kitchen., kiosk.; else 404), served by routes/posSite.js (\'/receipt/\' in PASS_PREFIXES; the pos app\'s service worker leaves it to the network). receiptPage(): the token found in system mode (rows under 400 days), then the check in its tenant, drawn with billOps() in the kiosk receipt design (printConfig().layouts.kiosk_receipt) and previewHtml() at DEFAULT_COLS; an open check is a bill with a Not paid yet note. Cache-Control no-store, Referrer-Policy no-referrer, X-Robots-Tag noindex, a CSP of its own. Counts views. 120 a minute.'],
          ['GET /pos-api/kiosk-preview?token=', 'The preview\'s config: kioskConfig() with previewDevice() (the editor\'s stream and design, the test card reader) and the token\'s menu version (m: \'draft\' = the menus with changes not published yet; menu_version in the config). The token is the key: readPreviewToken(), HMAC with platform_secrets kiosk_preview_key, 12 hours.'],
          ['GET /api/pos/kiosk-designs', 'pos_setup view. Normalised settings.'],
          ['POST /api/pos/kiosk-designs', 'pos_setup manage. { name, settings, copy_from? } (copy_from: another design of the tenant). Up to 50 per tenant. With neither a copy nor settings.brand the design starts in the group\'s brand: brandedDesign() (services/kioskSvc.js: brandSite() and brandKit() through kioskBrandFromKit(), with tenant_site\'s logo; ours when the group has set no colour or font). A kiosk whose group has no design is drawn the same way (standardDesign(), the venue\'s own brand when it has one). The design editor\'s Save as sends the editor\'s normalised draft as settings (unsaved changes included); the new row has no share.'],
          ['PUT /api/pos/kiosk-designs/:id', 'pos_setup manage. { name, settings }, stored as ownDesign(settings) (services/kioskSvc.js: normaliseDesign(), then only the tenant\'s own sections (left off, section tiles, banner and tile links), dishes (links, "Anything else?") and order types (type buttons) are kept; another tenant\'s ids are dropped, a link becomes none). POST does the same. Each save that changes the name or settings leaves a copy in kiosk_design_versions (a trigger; Kiosk reports & journeys). Broadcasts pos.config to every venue with a kiosk (kiosksChanged()).'],
          ['DELETE /api/pos/kiosk-designs/:id', 'pos_setup manage. Refused (422, names the kiosks) while a kiosk picks it.'],
          ['POST /api/ai/kiosk-designs/:id/words', 'Pepper writes the design\'s words (17 Dec 2026; routes/kioskAssistAi.js, services/kioskAssistAi.js, see Pepper writes the words below). pos_setup manage and ai_assistant view. { name?, settings (the designer\'s draft, saved or not), scope box | design, box? (a box\'s path, for box), brief (1 to BRIEF_MAX 500), fill_empty? } -> { proposal { settings }, changed [{ ref, path, name, translations }], notes, problems }. Nothing is saved. 400 a bad body, an empty brief, no box, a draft past DESIGN_CHARS_MAX; 404 a design not the group\'s; 503 no AI key, 403 Pepper off (pepperOn()); 422 code box, nothing, too_long or unchanged (with notes), and the model\'s refusal or a cut-off answer; 429 the allowance; 502 an unreadable answer; 503 the model busy. 10 a minute.'],
          ['POST /api/pos/kiosk-designs/:id/preview', 'pos_setup view. { venue_id, revenue_stream_id?, menu? \'live\' | \'draft\' } (both the tenant\'s, the stream at that venue) -> { token, url (deviceOrigin(\'kiosk\') + ?kiosk_preview=), menu, menus_changed [{ id, name }], unpriced [{ id, name, menu }] } (menuChanges() in services/kioskSvc.js: the menus this preview shows, published or draft, whose draft differs from what is published, contentKey() from shared/menuDiff.js; unpricedDishes(): the dishes the kiosk leaves off for having no price, shown above the editor\'s preview as kd-unpriced).'],
          ['PUT /api/pos/kiosk-designs/:id/share', 'pos_setup manage. Migrations 187, 188: a lasting link for people outside the group. { venue_id, revenue_stream_id?, menu? \'live\' | \'draft\' (kiosk_designs.share_menu, absent = live), expires_on? } (the tenant\'s venue, a stream at it, a date after today). Makes the token once (24 random bytes, base64url, kiosk_designs.share_token, unique), then only moves it. -> share { url (deviceOrigin(\'kiosk\') + ?kiosk_share=), venue_id, revenue_stream_id, menu, expires_at, expired, views, last_viewed_at, created_at, created_by }. GET /kiosk-designs carries share on each design; the setup snapshot carries shared.'],
          ['POST /api/pos/kiosk-designs/:id/share/new-link', 'pos_setup manage. A new token (the old link stops), views back to 0. 422 when not shared.'],
          ['DELETE /api/pos/kiosk-designs/:id/share', 'pos_setup manage. Clears every share column.'],
          ['GET /pos-api/kiosk-share?token=', 'No login: the token is the key, looked up in system mode, then kioskConfig() in the design\'s tenant with previewDevice() (the share\'s stream, the test card reader) and the share\'s menu version, plus share { design, venue, company, expires_at, menu }. company is the group\'s Brand name, read live through loadBusinessNames() (services/businessNamesSvc.js, the names rule in shared/businessNames.js): the Account name while no Brand name is set, never a location\'s own Site name (docs/BUSINESS_NAMES.md decision 11). 404 when unknown or the venue is gone, 410 when past its end. Counts the view.'],
          ['GET /api/menus/translations?lang=', 'menus view. lang optional (the first kiosk language besides the menu\'s own). -> { lang, source, designs, languages [{ code, name, on_a_kiosk }], sources [{ key, group, context, text }], texts, builtin (the kiosk\'s own words and standard allergen names in that language), ai }.'],
          ['PUT /api/menus/translations', 'menus manage. { lang, texts: { key: text | \'\' } }: upserts, \'\' deletes; keys must match KEY_PATTERN. -> { saved, removed }.'],
          ['POST /api/menus/translations/ai', 'menus manage. { lang, source, keys?, skip? } -> { texts, left }: Claude\'s suggestions for words without a translation, AI_BATCH (120) a call, structured output (json_schema), counted in the tenant\'s monthly AI allowance. Nothing is saved.'],
        ]}
      />
      <P>
        A kiosk itself always gets the published menu: <Mono>kioskConfig()</Mono> takes{' '}
        <Mono>menuVersion: 'draft'</Mono> only together with <Mono>preview</Mono>, and passes it to{' '}
        <Mono>tillMenuData()</Mono> / <Mono>tillMenus()</Mono> (<Mono>services/posSvc.js</Mono>,{' '}
        <Mono>loadMenuVersions(&#123; version &#125;)</Mono>). Option groups and their pictures are tenant-wide
        and live in every version, so only dish and section changes (photos, prices, names, new dishes) differ.
        The design editor's preview toolbar has <strong>Published menu</strong> / <strong>Menu with unpublished
        changes</strong> (remembered in <Mono>maca_kiosk_preview_menu</Mono>), a note naming{' '}
        <Mono>menus_changed</Mono>, and Reload (a new preview link, so the frame loads the menu again).{' '}
        <Mono>routes/posSite.js</Mono> lets a <Mono>?kiosk_preview=</Mono> page be framed by the platform's
        own hosts (<Mono>frame-ancestors</Mono>, no <Mono>X-Frame-Options</Mono>); the app's service worker
        leaves those pages to the network. Media changes need Website, Menus, Menu screens or Store tech
        manage (<Mono>routes/media.js</Mono>); kiosk pictures use scope <Mono>kiosk</Mono>. Till reports'
        checks list, check history, refused changes and day names show the kiosk's name (a{' '}
        <Mono>pos_devices</Mono> join on the server / staff id).
      </P>
      <H3>Gift vouchers on the kiosk (K1)</H3>
      <P>
        Gift vouchers step K1, no migration (<Mono>docs/VOUCHERS.md</Mono> 6.6; the server side is step V6&apos;s
        holds, in the Gift vouchers docs). <Mono>payMethods(design, kioskSettings, vouchers)</Mono> offers{' '}
        <Mono>voucher</Mono> when <Mono>checkout.pay_voucher</Mono> is on (<Mono>normaliseDesign()</Mono>: on
        unless false), the config&apos;s <Mono>vouchers.spend</Mono> is true and a card or the counter is offered too,
        so a voucher is never the only way to pay. The pay screen&apos;s Gift voucher tile opens{' '}
        <Mono>pos/src/kiosk/Voucher.jsx</Mono>: the kiosk&apos;s scanner types the code and Enter (a window{' '}
        <Mono>keydown</Mono> listener, <Mono>useScanner()</Mono>, on both the scan view and the held view, so a
        second voucher scanned over the first swaps them; one busy flag covers scan, remove and Back), <Mono>QrScan</Mono> where the device has a camera, or{' '}
        <Mono>CodeKeyboard</Mono> (<Mono>parts.jsx</Mono>). The code is shown inside <Mono>data-jprivate</Mono>,
        so the journey never records it, and the kiosk never sees a name or the whole code.
      </P>
      <DataTable
        head={['In pos/src/kiosk/store.js', 'What it does']}
        rows={[
          ['orderCheckId()', 'The order\'s check id (a ULID), made once per order and shared with loyalty\'s rewards; restart() clears it. Holds are reserved for it before the order exists.'],
          ['voucherScan(raw, total)', 'POST /pos-api/vouchers/lookup { code, order_type_id, total } (a kiosk gets the spendable facts only). Not can_spend or take_pence 0: voucherRefusal() gives the words (a printed card voucher_card "Use this card at the counter", an item voucher voucher_at_counter, voucher_used, voucher_expired, else voucher_cant); 404 not_found, 429 tries. Then POST /pos-api/vouchers/holds { code, check_id, payment_id (a new ULID), amount: take_pence } (the lesser of what is available and the total; 30 minutes, HOLD_MINUTES.kiosk). One voucher an order: a new one releases the one held first, and if that release fails the new one isn\'t taken (why voucher_remove_failed). state.voucher { hold_id, payment_id, amount, hint, left_after, total, label }. A preview never looks up.'],
          ['voucherRemove()', 'Awaits the release (Remove my voucher, Back, the total changing): ok, 404 or 409 clears state.voucher and returns { ok: true }; anything else keeps the voucher and returns { ok: false } (the screen says voucher_remove_failed), so a hold is never left reserved behind a screen that shows none.'],
          ['voucherPay()', 'The voucher covers the order: POST /pos-api/vouchers/holds/:id/keep first (to KEEP_HOURS 24 from when it was reserved); 409 or 404 means it was put back (voucher_released, scan again); then placeOrder(\'voucher\').'],
          ['leftToPay(total)', 'cardLeft(total, state.voucher.amount) (shared/kiosk.js, the rule kioskOrder() pays the card by): what the card screen asks for (AmountDue, k-card-voucher) and the Pay £x by card button.'],
          ['cardStart(paymentId, amount, { check_id, total })', 'Every kiosk card attempt sends the order\'s check id and total; startSale() in services/cardSvc.js then allows at most the total less kioskHeldPence() (the kiosk\'s reserved money holds for that check), else 409 code amount. A kiosk check_id without total is 422.'],
          ['placeOrder(method)', 'counter: releases the hold (the till takes the voucher; the done screen says voucher_show) and takes no voucher. card with a voucher: asks keep again, fire and forget (the server already kept it on approval). kioskOrder() gets opts.voucher { hold_id, payment_id, amount, label }: payment.added gift_voucher first (only when the total is above 0), then the card for cardLeft(total, amount). An order refused at once is kept in the outbox only when a card was charged (paid = method card); a voucher-only refusal goes to the Failed screen with voucher_not_used (state.method voucher) and the hold is released by restart(). No answer at all: card or voucher waits in the outbox like before (the hold kept to 24 hours).'],
          ['restart()', 'Start again and the idle timeout release a hold whose order never went (no result.check); a release that fails lapses after 30 minutes.'],
        ]}
      />
      <P>
        On the server: <Mono>writeResult()</Mono> in <Mono>services/cardSvc.js</Mono> calls{' '}
        <Mono>keepKioskHolds(tx, tenantId, {'{ check_id, device_id }'})</Mono> (<Mono>services/voucherSvc.js</Mono>)
        when a sale with a check id is approved, after its update has committed and never failing the card&apos;s
        answer: each reserved kiosk hold of that check and device is kept to 24 hours under its voucher&apos;s row lock
        (<Mono>lockHold()</Mono>, then <Mono>keepRow()</Mono>, split out of <Mono>keepHold()</Mono>). A till&apos;s
        check has no kiosk holds. The sequencer judges the <Mono>gift_voucher</Mono> payment against its hold
        (<Mono>voucherProblem()</Mono>); a paid order resent after its hold was released or ran out is refused (put
        back), the check stays open and the refusal lands in <Mono>pos_event_rejections</Mono> (Till reports, Refused
        changes) with no code in it; sent again, the same event id is a duplicate and no second row is written. The
        done screen shows the voucher and card parts from the check (<Mono>k-done-voucher</Mono>), with what is
        left on the voucher, and <Mono>voucher_show</Mono> after Pay at the counter. Tests:{' '}
        <Mono>api/test/kiosk-vouchers.test.mjs</Mono>, the K1 tests in <Mono>shared/test/kiosk.test.mjs</Mono>.
      </P>

      <H3>Shared preview links</H3>
      <P>
        Migration 187. Each design can have one lasting link (Share a preview in the design editor:{' '}
        <Mono>ShareDialog</Mono> in <Mono>KioskDesigner.jsx</Mono>, with a QR code from <Mono>shared/qr.js</Mono>).{' '}
        <Mono>?kiosk_share=&lt;token&gt;</Mono> on the kiosk address opens <Mono>pos/src/kiosk/SharePage.jsx</Mono>:
        the kiosk in a frame at the design's screen size (upright or turned: <Mono>share.screen</Mono> in{' '}
        <Mono>kiosk.ready</Mono>, 1080 x 1920 until it arrives), scaled to fit, with Upright / Wide, Start again
        (postMessage <Mono>kiosk.restart</Mono> to its own origin) and Full screen (the frame's own address).
        The frame (<Mono>&amp;frame=1</Mono>) runs <Mono>KioskApp</Mono> with <Mono>shareToken</Mono>:{' '}
        <Mono>bootShare()</Mono> in <Mono>pos/src/kiosk/store.js</Mono> is <Mono>bootPreview()</Mono>'s twin
        (both <Mono>bootPreviewFrom()</Mono>) that ignores <Mono>kiosk.design</Mono> messages, so the page shows
        the design as saved, and posts <Mono>kiosk.ready</Mono> with the names (or an error) to the share page.
        Nothing is sent from either: it is a preview. Neither registers for app updates; the service worker
        leaves both to the network.
      </P>
      <P>
        The preview notice (<Mono>previewBand</Mono> in <Mono>KioskApp.jsx</Mono>): in a frame
        (<Mono>window.parent !== window</Mono>: the design editor, the share page) the kiosk shows none, since the
        page around it says orders aren't sent (the editor's toolbar line, the share page's footer). Opened in its own
        tab (Full screen, or a preview link pasted into the address bar), <Mono>.k-preview-band</Mono> (30 px,
        kiosk.css) runs along the top and <Mono>.k-root.k-has-preview-band</Mono> starts <Mono>.k-frame</Mono> (and
        the reach band, with reach on: <Mono>calc(30px + 38%)</Mono> for the frame) below it. It used to be a pill
        absolutely positioned at the top right, over the top bar's running price and language button.
      </P>
      <H3>Screens of another shape or size</H3>
      <P>
        A design is made for one screen: <Mono>design.screen</Mono> = <Mono>{'{ short, long, shape, bars }'}</Mono>{' '}
        (<Mono>normaliseDesign()</Mono>: its size upright in CSS px, 320 to 7680, swapped if given the wrong way
        round, default 1080 x 1920; <Mono>shape</Mono> <Mono>keep</Mono> | <Mono>fill</Mono>; <Mono>bars</Mono>{' '}
        <Mono>black</Mono> | <Mono>page</Mono>; presets <Mono>KIOSK_SCREENS</Mono>). Two pure rules in{' '}
        <Mono>shared/kiosk.js</Mono>, both unit-tested:
      </P>
      <DataTable
        head={['Function', 'What it gives']}
        rows={[
          ['kioskBox(w, h, screen)', 'Where the kiosk sits on a w x h window: { x, y, w, h, portrait, bars }. Portrait when h >= w (the design upright, else turned). keep and more than SHAPE_SLACK (3%) off the shape: the shape as big as fits, centred; else the whole window.'],
          ['kioskZoom(w, h, screen)', 'The page scale for a screen of w x h CSS px before any zoom: min(box / design size) for the box kioskBox() gives there, 1 within ZOOM_SLACK (10%) of the design, else rounded down to 3 decimals, between ZOOM_MIN 0.1 and ZOOM_MAX 4. The same either way round (a turned screen swaps both sides).'],
          ['screenSize(w, h, screen)', 'The design\'s size the way round a window is ({ w, h }).'],
        ]}
      />
      <P>
        The kiosk (<Mono>pos/src/kiosk/viewport.js</Mono>): <Mono>useKioskViewport(design.screen)</Mono> (a layout
        effect in <Mono>KioskApp</Mono>, top window only, once the design is known) reads <Mono>window.screen</Mono>{' '}
        and sets <Mono>meta[name=viewport]</Mono>: zoomed out{' '}
        <Mono>width=device-width, initial-scale=k, minimum-scale=k, maximum-scale=k, user-scalable=no, viewport-fit=cover</Mono>,
        zoomed in the same with <Mono>width=round(screen.width / k)</Mono> (with <Mono>device-width</Mono> the layout
        viewport would stay the screen's width, wider than what shows), at 1 the tag from <Mono>pos/index.html</Mono>.
        The browser lays the page out at the visible size / k: a 412 x 915 phone with the Full HD design is laid out
        1081 wide at 0.381; a 768 x 1024 tablet 1441 x 1921 at 0.533; an 810 x 1440 tablet 1080 x 1920 at 0.75; a
        1440 x 2560 screen 1080 x 1920 at 1.333. Where the browser takes the tag, never a CSS transform or zoom (vh / vw / container units, fixed
        positions and touches must match the page). A resize (turned, a folding phone opened) applies again. Every way
        out of the kiosk reloads or leaves the page, which brings the original tag back; the cleanup puts it back too.
        Frames (the design editor, a shared page, a replay) are never zoomed: they keep the shape at the size they are given.
      </P>
      <P>
        A computer&apos;s browser (Chrome in kiosk mode on Windows) ignores the tag. <Mono>useKioskViewport()</Mono>{' '}
        looks 60 ms and 500 ms after setting it whether the page is laid out about <Mono>screen.width / k</Mono> wide
        (never <Mono>visualViewport.scale</Mono>, which a pinch changes); if not it sets a CSS <Mono>zoom</Mono> on
        the page&apos;s root element, <Mono>kioskZoom()</Mono> of the window, not the screen, so a page the browser
        already scales (Chrome&apos;s own zoom, Desktop site) isn&apos;t scaled twice. It returns the zoom in use,{' '}
        <Mono>{'{ zoom, by: \'tag\' | \'css\' | null }'}</Mono> (outside React: <Mono>kioskZoomNow()</Mono>). With{' '}
        <Mono>by: &apos;css&apos;</Mono> the kiosk&apos;s styles, container units, <Mono>offsetWidth</Mono>, scroll places and{' '}
        <Mono>ResizeObserver</Mono> are in the zoomed layout&apos;s pixels, but <Mono>innerWidth</Mono>,{' '}
        <Mono>getBoundingClientRect()</Mono> and <Mono>clientX</Mono> are the window&apos;s: kiosk code reads those through{' '}
        <Mono>layoutWindow()</Mono>, <Mono>layoutRect(el)</Mono> and <Mono>layoutPoint(x, y)</Mono> (the flight, scrolling
        into view, a visit&apos;s touches and window size).
      </P>
      <P>
        <Mono>useKioskBox(screen, fixed)</Mono> (every window, frames included) places <Mono>.k-root</Mono>: its
        style gets <Mono>left / top / width / height</Mono> from <Mono>kioskBox()</Mono> of <Mono>layoutWindow()</Mono>{' '}
        (re-read on resize) and <Mono>--k-unit</Mono> (a hundredth of the box's short side), with{' '}
        <Mono>data-boxed</Mono>; with bars, a fixed <Mono>.k-bars</Mono> (<Mono>k-bars</Mono>) behind it in black or
        the design's Page colour. <Mono>.k-root</Mono> is <Mono>container-type: size</Mono>, and kiosk.css and the
        kiosk's Tailwind classes size from the box (<Mono>cqmin</Mono>, <Mono>cqh</Mono>, <Mono>cqw</Mono>; they
        used vmin / vh / vw, the window's); the root's own font size uses <Mono>--k-unit</Mono>, since container units
        on the container itself read a container outside it. Code that sizes from the screen in JS (the honeycombs'
        target size in <Mono>Menu.jsx</Mono> and <Mono>displays.jsx</Mono>) uses <Mono>boxShort()</Mono>. Pop-up
        sheets are absolute in the root, so they cover the kiosk and not the bars. <Mono>container-type</Mono> does
        not make the root the containing block for fixed elements in Chrome: the flying picture
        (<Mono>fly.js</Mono>, <Mono>position: fixed</Mono>) stays in window coordinates. Media queries on orientation
        still work: the box always has the window's orientation. The staff panel's Screen line
        (<Mono>k-staff-screen</Mono>) gives the screen's size, the design's, the zoom and where the bars are; its Card
        machine line (<Mono>k-staff-card</Mono>) names <Mono>config.card_machine</Mono>.
      </P>
      <P>
        The design editor's preview frame is the design's size (upright or turned); See it on, under Preview options{' '}
        (<Mono>kd-preview-options</Mono>, <Mono>kd-try-on</Mono>, <Mono>TRY_ON</Mono> in <Mono>KioskDesigner.jsx</Mono>, remembered in{' '}
        <Mono>maca_kiosk_preview_screen</Mono>) draws a frame of the window that screen would lay out (its size /{' '}
        <Mono>kioskZoom()</Mono>), in which the kiosk boxes itself, with a note (<Mono>kd-try-note</Mono>). The share
        page frames the kiosk at <Mono>share.screen</Mono> from <Mono>kiosk.ready</Mono>. A visit's{' '}
        <Mono>vp</Mono> events carry the box (<Mono>b</Mono>, below), and a replay uses it rather than working it out
        again (<Mono>useReplayBox()</Mono>), so a playback matches what the guest saw even after the design's screen
        changed.
      </P>
      <H3>Designs</H3>
      <P>
        <Mono>normaliseDesign()</Mono> fills every default and checks every value (unknown keys dropped,
        colours hex, numbers clamped, ids checked); the API stores only its output and the kiosk and the
        editor run it again. Empty words mean the kiosk's own words (<Mono>shared/kioskText.js</Mono>{' '}
        <Mono>UI_TEXT</Mono>, 140 words in 9 languages); typed words are translated under{' '}
        <Mono>{"TK.design(id, path)"}</Mono>. <Mono>designProblems(design, kiosk?)</Mono> lists what stops a
        design taking orders (no way to pay; a kiosk without a card reader and no pay at the counter).
      </P>
      <DataTable
        head={['Part', 'Fields']}
        rows={[
          ['brand', 'logo_url, colors { background, surface, text, muted, primary, primary_text, accent, accent_text, bar, bar_text, rail, rail_text }, font_heading / font_body (System or KIOSK_FONTS: the website fonts plus Oswald, Bebas Neue, Anton, Barlow Condensed, Archivo Black), radius 0-32, heading_case upper | normal, text_sizes { body, headings, buttons, prices } (24 Nov 2026: whole percentages in steps of 5 (TEXT_SIZE_STEP), 80-150, buttons 90-150 (TEXT_SIZE_PARTS), anything else 100; textSizes() cleans them and kioskTextVars(design) turns them into --k-fs-body (multiplies .k-root\'s font size) and --k-fs-head / --k-fs-button / --k-fs-price (each part over the body\'s, the zoom of .k-head, .k-btn and .k-price / .k-hex-price in kiosk.css; a heading or price inside a button keeps the button\'s). KioskApp\'s useDesignStyle() spreads them, so the kiosk and the designer\'s preview draw the same). bar / bar_text / rail / rail_text (PART_COLORS) are the bottom bar\'s and the side menu\'s own colours: a colour code, else null (not set: never See-through); see Bottom bar and side menu colours below.'],
          ['layout', 'tiles (dishes: the menu, section tiles, the dish\'s photo, basket thumbs) and option_tiles (choices: option groups and combo steps; a group can have its own, groupLook()), each cards | round | oval | hexagon | plain (TILE_STYLES; plain = No frame: the picture whole and as it is, object-fit contain, no card, corners, shadow or background, for PNGs on a see-through background; a picked plain choice gets a drop-shadow glow in --k-primary, its name in that colour and the tick; option_tiles defaults to tiles when not set). hero beside | stacked (HERO_LAYOUTS: the top of a dish\'s page, Builder.jsx Hero; stacked puts the photo on top, min(64%, 560px) wide) with hero_image_align and hero_text_align left | center | right (HERO_ALIGNS, default center; on a wide screen the photo is always above the words in its own column and only hero_text_align applies there, also to a combo\'s pages, which draw the same Hero: heroTextAlign()). Hexagon dishes also give the whole kiosk the hexagon look. header (the bar along the top; default on), icon_buttons (Back and Start again as icons), option_pictures (default on; off = choices show only their words, in option_tiles\' shape; the split photo still uses the pictures), option_align left | center (OPTION_ALIGNS: a grid or honeycomb of choices and its heading). hero_backdrop (default on; data-hero-backdrop on the root: kiosk.css gives .k-hero-img and the order line\'s .k-thumb var(--k-shade), No frame ones the design\'s corners, and off clears the split photo\'s shade there too). combo_build (default on; data-combo-build on the root: a meal deal\'s picture from its picks, bundleParts() / bundleLayout() / BundlePhoto, see below). fly_to_order (default on; data-fly-to-order on the root: Add to order\'s picture flies into the order button, fly.js below). The editor sets tiles in the Menu panel, option_tiles, option_pictures and option_align in the Choices panel, and the rest in the Layout panel.'],
          ['start', 'layout split | full, media [{ id, type image | video, url, fit }] (8; fit: see Fitting pictures below), media_secs 3-30, headline, question, type_cards { [orderTypeId]: { label, icon eat_in | take_away | delivery | none, image_url } }, show_allergens'],
          ['see-through pictures', 'Not a setting: pos/src/kiosk/clear.js useClear(src) draws a picture at 48 x 48 on a canvas once per session and reports whether any pixel has alpha under 250 (another origin is loaded with crossOrigin anonymous; a picture that can\'t be read counts as opaque). Every kiosk picture of a dish, choice, section or pick goes through Pic in parts.jsx (Photo, SplitPhoto, CornerPicks, HexTile, the rail, bundle step tabs), which adds .k-clear and data-clear="1": kiosk.css then drops the picture\'s background, shows it whole (object-fit contain) and, for .k-corner-pick, drops the badge (radius, ring, clip) for a drop-shadow on the outline. Banners, featured tiles, start screen and reach media go through FitPicture (see Fitting pictures below), which uses the same check for Automatic; its inline object-fit wins over img.k-clear, so Fill crops a see-through picture when asked. The logo is left as it is.'],
          ['languages', 'source, enabled (KIOSK_LANGUAGES: en es ca fr de it pt nl pl; the source always on)'],
          ['menu', 'home, banners [{ id, type image | video (BANNER_TYPES), image_url (the picture, or a video\'s still), video_url (video only, else null), title, link { kind none | item | section, id }, fit }] (10; one without what it shows is left out), banner_secs 3-20 (how long a picture banner shows), banner_shape wide | short | tall | picture | own (BANNER_SHAPES, BANNER_RATIOS), banner_ratio { w, h } (whole numbers 1 to BANNER_SIDE_MAX 10000, default 16 x 7: the shape when banner_shape is own), featured [{ id, image_url, title, subtitle, size normal | wide, link, fit }] (12), rail images | text | none (RAIL_KINDS), section_tiles [{ section_id, image_url, title, size normal | wide }] (rail none: the tiles page order, deduped, 200), columns auto | 2-4, show_calories, show_descriptions, show_tags, quick_add, hidden_section_ids'],
          ['options', 'group_looks [{ group_id, display, tiles, pictures, entrance }] (option groups this design shows their own way, each part null = not set here; groupLook(), see Menus > Option group looks and types), entrance none | appear | slide | bubble | deal (CHOICE_ENTRANCES; the root\'s data-enter, a group\'s own on its choices: kiosk.css animates each grid / honeycomb / list / slider choice in turn, --k-ei from nth-child times --k-enter-step, backwards fill so the slider\'s own scale comes back, the wheel whole, off under prefers-reduced-motion; set in the Choices panel), display grid | list | slider | wheel (where a group or step has none), level_icon flame | star | dot, wheel_spin (the Spin button; default on), wheel_spin_picks (a spin stops on a choice that can be picked and picks it) (picks on the dish\'s photo are set per option group and combo step since migration 201, not in the design)'],
          ['checkout', 'pay_card, pay_counter, send_counter, counter_note, upsell, upsell_title, upsell_item_ids (8), number_kind tent | table (what the number asked for when the stream\'s ask_tent is on is called: tent_number / tent_hint and the Done screen\'s tent_done line, or table_number / table_hint; the value goes as check.tent either way), receipt off | ask | always, thanks'],
          ['done', 'The order done screen (migration 209\'s change; see The order done screen and receipts below): main auto | number | tent | name (DONE_MAIN; auto = the tent when one was typed, else the order number), lines (DONE_LINES number | tent | name | type, in order; default [number, tent]; [] is no lines), message, types [{ order_type_id, main, lines, message }] (50; each part null = as for every type; another tenant\'s order types dropped by ownDesign()), receipt_qr, receipt_email.'],
          ['behaviour', 'idle_secs 20-600, warn_secs 5-60, done_secs 5-120, reach, reach_media [{ id, type image | video, url, fit }] (up to 4: filling .k-reach-band while reach mode has slid the kiosk down, with Start.jsx Media taking turns every start.media_secs and k-reach-back at the foot; empty = the brand colour and the reach sign; pictures kept offline by configImages())'],
        ]}
      />
      <H3>Pepper writes the words</H3>
      <P>
        The Pepper in the designers spec, 2.2 (17 Dec 2026, no migration). <Mono>designWords(design, {'{ typeIds }'})</Mono>{' '}
        in <Mono>shared/kiosk.js</Mono> lists a design's word boxes with their paths and limits (<Mono>WORD_MAX</Mono>,
        the same limits <Mono>normaliseDesign()</Mono> cuts to), in the designer's order; <Mono>translationSources()</Mono>{' '}
        makes the design's translation keys from the same list, so a box's key is <Mono>{"TK.design(id, path)"}</Mono>.
        The rule is <Mono>shared/kioskAssist.js</Mono> (pure, unit-tested): <Mono>kioskBoxes()</Mono> gives each box a
        ref (H headline, Q question, T1.. a type button, B1.. a banner, F1 / F1s a featured tile's title and second
        line, S1.. a section tile, C the counter note, U the upsell heading, K thanks, D the done message, D1.. a
        type's own) and what an empty box shows now (the kiosk's own words, with the source language's{' '}
        <Mono>ui:</Mono> overrides, the order type's or section's name, the every-type message, or nothing);{' '}
        <Mono>boxesToWrite()</Mono> picks the refs (a box: that one, empty or not; the design: boxes with words, and
        the empty ones with <Mono>fill_empty</Mono>) and the token budget (<Mono>tokenBudget()</Mono>, too_long past
        it); <Mono>kioskData()</Mono> is what the model is sent: refs, names and words, never an id or a price;{' '}
        <Mono>applyKioskWords()</Mono> is the keep rule (<Mono>applyBoxes()</Mono> in{' '}
        <Mono>shared/pepperAssist.js</Mono>: empty, past the limit, a new address, phone number or amount, a new
        allergen or diet word from <Mono>kioskClaims()</Mono>, the 14 allergens in English and in the design's
        language and the group's tag labels), setting only the written paths on a copy of the draft;{' '}
        <Mono>translationNotes()</Mono> names the languages whose saved translations still hold the old words.
      </P>
      <P>
        <Mono>services/kioskAssistAi.js</Mono>: <Mono>kioskWordsTarget()</Mono> reads, in the tenant's transaction,
        the design (404), the group's order types, the sections and dishes the draft names, the dietary tag labels,
        the design's saved translations in other languages, the source language's <Mono>ui:</Mono> overrides and the
        Brand name (<Mono>loadBusinessNames()</Mono>); only the group's own order types and sections become boxes.{' '}
        <Mono>writeKioskWords()</Mono> makes one <Mono>askForJson()</Mono> call after the transaction (use{' '}
        <Mono>kiosk_designer</Mono>, counted in the AI allowance; one box on the fast model at low effort, the
        whole design on the main model at medium; max tokens the budget), with the design as data and the person's
        brief after it. Nothing is saved: the designer loads <Mono>proposal.settings</Mono> into its draft through{' '}
        <Mono>usePepperProposal()</Mono> (<Mono>components/ai/PepperAssist.jsx</Mono>) as unsaved changes with Undo,
        locks the settings while it waits (Stop waiting drops the answer) and only Save stores it. After a save
        whose changed boxes had translations, the designer shows a line with a link to Menus &gt; Menu translations.
        The buttons show with Store tech manage and Pepper view when <Mono>/ai/status</Mono> says the person can
        chat; the shared preview and the demo designer have none.
      </P>
      <H3>The order done screen and receipts</H3>
      <P>
        What the screen after paying shows comes from three rules in <Mono>shared/kiosk.js</Mono> (unit-tested in{' '}
        <Mono>shared/test/kiosk.test.mjs</Mono>): <Mono>doneLook(design, orderTypeId)</Mono> (the type's row in{' '}
        <Mono>done.types</Mono> part by part, else <Mono>done</Mono>), <Mono>doneInfo(design, {'{ orderTypeId, number, tent, name, type }'})</Mono>{' '}
        (<Mono>{'{ main, value, lines: [{ key, value }], message }'}</Mono>: auto is the tent when one was typed,
        else the order number; a value the order hasn't got falls back to the first of number, tent, name it has;
        lines leave out the big one and empty ones) and <Mono>doneGaps(design, orderType)</Mono> (what a type's
        screen would show that its stream never asks for: <Mono>ask_name</Mono> / <Mono>ask_tent</Mono>{' '}
        <Mono>off</Mono>, <Mono>{'[{ key, big }]'}</Mono>; auto never counts). <Mono>Done</Mono> in{' '}
        <Mono>pos/src/kiosk/Checkout.jsx</Mono> draws it: <Mono>k-done-caption</Mono> (order_number, tent_number
        or table_number, order_for), <Mono>k-done-main</Mono> with <Mono>data-key</Mono>, <Mono>k-done-put</Mono>{' '}
        under a big tent (tent_put / table_put), a <Mono>k-done-line</Mono> each (order_line, tent_done / table_done,
        name_line, the type's name), <Mono>k-done-note</Mono> (paid_pending; card: none when a tent was typed,
        paid_note_name with the name big, else paid_note; counter: the design's counter note or counter_note(_sent)),{' '}
        <Mono>k-done-message</Mono> (<Mono>TK.design(id, 'done_message')</Mono> or{' '}
        <Mono>'done_message:' + typeId</Mono>). The countdown stops in a replay, for the editor's example
        (<Mono>state.doneHold</Mono>) and while the email sheet is open or sending, and starts again after.
      </P>
      <P>
        Receipts: <Mono>ReceiptQr</Mono> asks <Mono>receiptLink()</Mono> (store.js; a preview gets an example
        address and never calls the server) and draws <Mono>qrSvg()</Mono> (<Mono>k-receipt-qr</Mono>,{' '}
        <Mono>data-state</Mono> waiting | ready | failed); <Mono>EmailSheet</Mono> takes the address on{' '}
        <Mono>EmailKeyboard</Mono> (<Mono>parts.jsx</Mono>: digits, lower case, @ once, endings such as
        @gmail.com) inside <Mono>data-jprivate</Mono>, and <Mono>emailReceipt()</Mono> sends it. Neither is
        offered for an order still in the outbox (<Mono>result.pending</Mono>). Email is offered whatever the
        payment: a card order's reply has <Mono>sent_to</Mono>; a counter order's has{' '}
        <Mono>will_send_to</Mono> instead, and the screen says it goes once paid (<Mono>receipt.sent</Mono>{' '}
        = <Mono>waiting</Mono>, words <Mono>receipt_waiting</Mono>; the sheet's <Mono>receipt_email_hint_counter</Mono>).
        The visit's record (journey.js) keeps the sheet's state and the address's length
        (<Mono>receipt.mail</Mono>, <Mono>receipt.sent</Mono>, <Mono>receipt.mail_len</Mono>), never the
        address or its hint; a playback shows dots. The designer's <Mono>DonePanel</Mono> lists the preview
        stream's order types with their asks and <Mono>doneGaps()</Mono> notes (<Mono>kd-done-type</Mono>,{' '}
        <Mono>kd-done-gap</Mono>); <Mono>Show</Mono> and the toolbar's <Mono>kd-show-done</Mono> post{' '}
        <Mono>{"{ type: 'kiosk.show', screen: 'done', order_type_id }"}</Mono> to the frame, which shows an
        example order (<Mono>showDoneExample()</Mono>: Sam and tent 12 only where the type asks).
      </P>
      <P>
        <Mono>pos_receipts</Mono> (migration 209, RLS forced): one row per order whose receipt was asked for
        (<Mono>UNIQUE (tenant_id, check_id)</Mono>), its token, the kiosk, <Mono>emails</Mono>,{' '}
        <Mono>email_hint</Mono>, <Mono>emailed_at</Mono>, <Mono>views</Mono>, <Mono>last_viewed_at</Mono>. The
        page is drawn from the check as it is when opened, so a counter order paid later shows its receipt.
        The hourly AI clean-up job also runs <Mono>cleanUpReceipts()</Mono> (rows after 400 days). Tests:{' '}
        <Mono>api/test/kiosk-receipts.test.mjs</Mono> (a real kiosk order through the device routes, the page,
        a stand-in SendGrid, refusals, clean-up, counter orders paid at the till, cancelled, unpaid, refused
        by the provider, another tenant's sweep; the email's plain-text part, its lines in the printer's
        columns, a location's own design and a typed name escaped) and the receipt page in <Mono>system-paths.test.mjs</Mono>.
      </P>
      <P>
        Counter orders (migration 210): <Mono>kioskReceipt()</Mono> on an open check counts the email,
        stores the address sealed (<Mono>pos_receipts.email_to</Mono>, <Mono>seal()</Mono> in{' '}
        <Mono>services/vault.js</Mono>, in its <Mono>SEALED</Mono> list) with <Mono>email_hint</Mono> and{' '}
        <Mono>email_wanted_at</Mono>, and answers <Mono>{'{ url, sent_to: null, will_send_to }'}</Mono>; a
        later address replaces it. <Mono>sendWaitingReceipts({'{ tenantId, venueId, log }'})</Mono> runs after{' '}
        <Mono>POST /pos-api/events</Mono> whenever a changed check isn't open (not awaited) and from the
        minute hold sweep with no venue. In system mode it claims up to 25 rows whose check isn't open
        (<Mono>email_claimed_at</Mono>, <Mono>FOR UPDATE OF w SKIP LOCKED</Mono>, a claimed row waits 2
        minutes per failed try), then per row: a void check, a missing one or one with no active line
        clears it (<Mono>email_error</Mono> 'Order cancelled'); else <Mono>unseal()</Mono>, send through the
        venue's provider outside any transaction, and clear <Mono>email_to</Mono> with{' '}
        <Mono>emailed_at</Mono>. A failure counts <Mono>email_tries</Mono> and keeps the claim; at{' '}
        <Mono>MAX_TRIES</Mono> (6) the address goes. The sweep first clears addresses older than{' '}
        <Mono>WAIT_HOURS</Mono> (24, 'Not paid within a day'). A void check can't ask (422), and a direct
        send on a paid check clears any address still waiting for it. Partial index{' '}
        <Mono>pos_receipts_waiting</Mono>.
      </P>
      <P>
        The receipt email (the email designer&apos;s PR 5) is the kind <Mono>kiosk.receipt</Mono> in{' '}
        <Mono>shared/emails/kiosk.js</Mono>: per venue, details required (one <Mono>pre</Mono> part), its own
        field <Mono>receipt_link</Mono> (a link, recommended) with the location&apos;s fields
        (<Mono>venueValues()</Mono>) and the common ones. <Mono>fieldsFor({'{ venue, receiptLink }'})</Mono>{' '}
        fills them; <Mono>detailsFor({'{ ops }'})</Mono> turns the receipt&apos;s print operations
        (<Mono>billOps()</Mono> in the kiosk receipt design, the same as the page) into the printer&apos;s
        lines with <Mono>toText(ops, DEFAULT_COLS)</Mono> (<Mono>shared/pos/tickets.js</Mono>, the till&apos;s,
        called, not copied), leaving out the <Mono>cut</Mono> and <Mono>drawer</Mono> operations: a QR code
        shows as its text, a logo not at all. In <Mono>receiptSvc.js</Mono>, <Mono>mailParts()</Mono> reads the
        receipt, the venue with its <Mono>website_config</Mono> contact details and its{' '}
        <Mono>venue_email_settings</Mono> and calls <Mono>buildGuestEmail()</Mono>
        (<Mono>services/guestEmails.js</Mono>: the venue&apos;s design, else the group&apos;s, else the
        built-in, with the look and the brand) inside the tenant&apos;s transaction; <Mono>sendMail()</Mono>{' '}
        then calls <Mono>renderGuestEmail()</Mono> (soft) and <Mono>sendEmail()</Mono> with the subject, HTML
        and plain text and <Mono>mailFrom(settings, venue name)</Mono>. The built-in keeps the old words
        (Your receipt from the venue, View it online). &ldquo;We don&apos;t keep your email address once
        this is sent&rdquo; is the <Mono>pre</Mono> part&apos;s <Mono>caption</Mono>{' '}
        (<Mono>PRIVACY</Mono> in <Mono>shared/emails/kiosk.js</Mono>, drawn under the receipt by{' '}
        <Mono>shared/emailMjml.js</Mono>), not a text block, so no design and no rewrite drops it.
        The old <Mono>receiptEmail()</Mono> HTML is gone. Kiosk receipts are still not in{' '}
        <Mono>email_log</Mono> (the address isn&apos;t kept). The sample in the designer is the till&apos;s
        default receipt (<Mono>receipt()</Mono>) at a fixed time.
      </P>

      <H3>Bottom bar and side menu colours</H3>
      <P>
        <Mono>partColours(colors)</Mono> (<Mono>shared/kiosk.js</Mono>) is the one rule for what the bottom bar
        (every <Mono>.k-bar</Mono>: the menu, the order, details, paying, the allergens screen) and the sections
        down the side (<Mono>.k-rail</Mono> in <Mono>Menu.jsx</Mono>) are drawn in: each of{' '}
        <Mono>bar</Mono> / <Mono>bar_text</Mono> / <Mono>rail</Mono> / <Mono>rail_text</Mono> as set, else what
        it follows (<Mono>PART_FOLLOWS</Mono>): the bar follows <Mono>text</Mono> and the side menu{' '}
        <Mono>surface</Mono> (See-through when the cards are), and words not set take whichever of{' '}
        <Mono>background</Mono> and <Mono>text</Mono> has the higher contrast on their part
        (<Mono>contrast()</Mono> from <Mono>shared/themeKit.js</Mono>; a see-through part counts as the page; a
        tie keeps what each used before, Page on the bar and Text on the side menu). With nothing set it gives
        exactly the look from before these existed (bar in Text with Page words, side menu in Cards with Text
        words). <Mono>KioskApp.jsx</Mono> turns it into <Mono>--k-bar</Mono>, <Mono>--k-bar-text</Mono>,{' '}
        <Mono>--k-rail</Mono> and <Mono>--k-rail-text</Mono>; kiosk.css draws <Mono>.k-bar</Mono> and{' '}
        <Mono>.k-rail</Mono> with them, Back on a bar (<Mono>.k-bar .k-btn-back</Mono>) solid in the words colour
        with the bar colour for its words, the outlined bar buttons (<Mono>.k-btn-onbar</Mono>, the hexagon
        tint) from the words colour, and the picked section with <Mono>--k-rail-on</Mono> (12% of the Buttons
        colour on the side menu&apos;s colour). A dish&apos;s own page (<Mono>AddBar</Mono>, the combo bar) keeps
        its bar in Cards, and the top bar stays in Cards.
      </P>
      <P>
        The designer (Brand card) lists them under the main colours (<Mono>ColourPicker</Mono>{' '}
        <Mono>optional</Mono>, placeholder Same as Text / Same as Cards / Automatic, <Mono>fallback</Mono> = the
        colour in use for the colour box, Reset), warns on <Mono>PART_PAIRS</Mono> only once either colour of a
        pair is set (and on the side menu only when the design has one), and the Brand summary says own bottom
        bar / own side menu. The colour sets and <Mono>kioskBrandFromKit()</Mono> (the theme maker, Use the
        brand) don&apos;t carry them, so they follow the new colours. Not part of any menu release.
      </P>
      <H3>Fitting pictures</H3>
      <P>
        Each home page banner, featured tile, start screen picture or video and reach picture carries a{' '}
        <Mono>fit</Mono>, read by <Mono>pictureFit()</Mono> (<Mono>shared/kiosk.js</Mono>):{' '}
        <Mono>{"{ mode auto | cover | contain, focus, size, bg }"}</Mono>. <Mono>mode</Mono>{' '}
        (<Mono>PICTURE_FITS</Mono>, default auto) is cover (fill the space, cropped, <Mono>focus</Mono> kept
        in view), contain (the whole picture, <Mono>size</Mono> % of the space, placed at <Mono>focus</Mono>,
        on <Mono>bg</Mono>) or auto (contain for a picture with a see-through background, cover for anything
        else, so a design saved before this looks as it did, a see-through featured picture included).{' '}
        <Mono>focus</Mono> is one of <Mono>PICTURE_FOCUS</Mono> (the nine CSS object-position keywords, default
        center), <Mono>size</Mono> 30-100 (<Mono>PICTURE_SIZE_MIN</Mono>, default 100; only for a whole
        picture), <Mono>bg</Mono> none | surface | primary | accent | text (<Mono>PICTURE_BGS</Mono>, a design
        colour behind a whole picture; none lets the page show through).{' '}
        <Mono>fitLayout(fit, clear)</Mono> turns it into styles: <Mono>whole</Mono>, <Mono>box</Mono> (flex
        alignment for the focus), <Mono>media</Mono> (width and height as %, object-fit, object-position) and{' '}
        <Mono>bg</Mono>. <Mono>FitPicture</Mono> in <Mono>pos/src/kiosk/parts.jsx</Mono> draws it (an absolute
        box over its parent, the picture or video inside, <Mono>useClear()</Mono> for Automatic,{' '}
        <Mono>--k-surface</Mono> / <Mono>--k-primary</Mono> / <Mono>--k-accent</Mono> / <Mono>--k-text</Mono>{' '}
        behind it; <Mono>data-whole</Mono> and <Mono>data-focus</Mono> for tests). Banners, featured tiles
        (<Mono>Menu.jsx</Mono>), start screen media and the reach band (<Mono>Media</Mono> in{' '}
        <Mono>Start.jsx</Mono>, used by both) all use it; its inline object-fit beats{' '}
        <Mono>img.k-clear</Mono>&apos;s contain, so Fill crops a see-through picture when asked.
      </P>
      <P>
        <Mono>menu.banner_shape</Mono> (<Mono>BANNER_SHAPES</Mono>, default wide) sets the banner&apos;s
        width to height, worked out only by <Mono>bannerRatio(menu, measured)</Mono> in{' '}
        <Mono>shared/kiosk.js</Mono>: <Mono>BANNER_RATIOS</Mono> wide 16/7 (as before), short 3, tall 16/9;
        picture (each banner the ratio of its own picture or video, measured on load in <Mono>Banners</Mono>{' '}
        from naturalWidth / videoWidth; wide until it loads); or own (<Mono>menu.banner_ratio</Mono>{' '}
        <Mono>w / h</Mono>, kept between <Mono>BANNER_RATIO_MIN</Mono> 1 (square) and{' '}
        <Mono>BANNER_RATIO_MAX</Mono> 10). The banner keeps its <Mono>max-h-[36cqh]</Mono> cap (a third of the
        kiosk&apos;s box), so on a wide screen it is usually the cap that sets the height and the fit decides
        how the picture sits in the wider box. The designer
        (<Mono>KioskDesigner.jsx</Mono>) has <Mono>PictureFit</Mono> under each banner, featured tile with a
        picture, start screen and reach item (a Fit summary, <Mono>fitSummary()</Mono>, that opens the mode,
        a 3 x 3 position grid, Size and Behind it), and the Banner shape row in the Menu group once there is a
        banner; the Menu group&apos;s line names a shape other than wide (<Mono>groupSays()</Mono>). Not part of any menu release; old designs read
        as auto and wide.
      </P>
      <P>
        Video banners (6 Nov 2026): a banner of <Mono>type</Mono> video is drawn by <Mono>Banners</Mono>{' '}
        (<Mono>Menu.jsx</Mono>) as <Mono>FitPicture video</Mono> (muted, autoPlay, playsInline, the still as
        its poster, <Mono>loop</Mono> only when it is the only banner). Banners take turns by a timeout per
        banner, not an interval: a picture waits <Mono>banner_secs</Mono>, a video moves on at{' '}
        <Mono>onEnded</Mono>; a video that fires <Mono>onError</Mono> is marked failed for that visit to the
        home page and drawn as its still (or nothing) for the picture seconds. The banner button carries{' '}
        <Mono>data-type</Mono>; its tap passes the <Mono>img, video</Mono> inside to <Mono>linkTo()</Mono>,
        and <Mono>flyToBasket()</Mono> flies a video as a canvas of the frame it shows (<Mono>videoFrame()</Mono>{' '}
        in <Mono>fly.js</Mono>, the video&apos;s classes and styles copied so it is cropped the same way), never
        a second video element. Banner videos are in <Mono>configVideos()</Mono>, so the kiosk keeps them with
        the start screen&apos;s and reach band&apos;s (<Mono>MAX_SAVED_VIDEOS</Mono> 22). Designer:{' '}
        <Mono>BannerList</Mono> has a Picture / Video switch per banner (<Mono>kd-banner-type</Mono>), Pick a
        video from Media (<Mono>MediaLibraryModal kind=&quot;video&quot;</Mono>, <Mono>kd-banner-video</Mono>)
        with an optional still picture (<Mono>kd-banner-still</Mono>); the Banner shape chips (
        <Mono>kd-banner-shape</Mono>, <Mono>data-shape</Mono>) with <Mono>BannerRatioEdit</Mono> for Set your
        own (Width and Height boxes, a sketch <Mono>kd-banner-ratio-sketch</Mono> drawn with{' '}
        <Mono>bannerRatio()</Mono>, notes <Mono>kd-banner-ratio-note</Mono> when clamped); the Menu summary
        from <Mono>bannersText()</Mono>. Designs saved before read every banner as a picture and the ratio as
        16 x 7. Tests: the banner tests in <Mono>shared/test/kiosk.test.mjs</Mono>, the video banner test in{' '}
        <Mono>api/test/kiosk-design.test.mjs</Mono>.
      </P>
      <H3>Menus</H3>
      <P>
        <Mono>menu_variant_groups</Mono> gains <Mono>kiosk_display</Mono> (NULL = the design's),{' '}
        <Mono>scale_low</Mono> / <Mono>scale_high</Mono>; <Mono>menu_variant_options</Mono> gains{' '}
        <Mono>image_url</Mono>, <Mono>description</Mono>, <Mono>level</Mono> (0-5). Like the rest of the
        group library they change straight away, not per publish. An option's <Mono>sort_order</Mono> in
        the group body is now optional (left out = its place in the list; a default of 0 had sorted new
        groups by name). A combo step has <Mono>display</Mono>; a typed-in choice has{' '}
        <Mono>image_url</Mono> and <Mono>description</Mono> (<Mono>normaliseCombo()</Mono>,{' '}
        <Mono>stepChoices()</Mono> passes them, and a dish choice its own photo and description).{' '}
        <Mono>comboItemIds()</Mono> lists every dish a combo can hold: the kiosk shows a combo's allergens as
        the strongest level of each over all of them ("Depends on what you choose"), and the order page the
        allergens of what was picked.
      </P>
      <H3>Allergens and diets a guest picks</H3>
      <P>
        <Mono>shared/kiosk.js</Mono> holds the rules: <Mono>dishLevels()</Mono>, <Mono>mergeLevels()</Mono>,{' '}
        <Mono>itemLevels(config, item, ctx)</Mono> (moved from the kiosk store), <Mono>cleanPrefs()</Mono>,{' '}
        <Mono>prefsOn()</Mono>, <Mono>guestFit(config, item, prefs, ctx)</Mono> and{' '}
        <Mono>countFits(config, itemIds, prefs, ctx)</Mono>. <Mono>guestFit()</Mono> returns null with no
        picks, else <Mono>{'{ ok, avoid: [{ code, level }], removable, missing, some }'}</Mono>: a dish is
        judged on its own tags (contains and may contain don't suit; removable suits, with a note; a diet it
        isn't tagged with doesn't suit). A combo: its own tags, then each step with <Mono>min &gt; 0</Mono> and
        no <Mono>when</Mono> needs a choice, not sold out, that suits (a typed-in choice has no tags: fine for
        allergens, never a diet); a diet also needs such a step or the combo's own tag; its avoid list is the
        guest's allergens on any dish it can hold, and <Mono>some</Mono> is true when it suits anyway.{' '}
        <Mono>countFits()</Mono> counts the kiosk's dishes once each, sold out ones left out. The picks are
        the kiosk's state only (never sent, never stored); the menu reads them through{' '}
        <Mono>fitOf()</Mono> / <Mono>countFor()</Mono> in <Mono>store.js</Mono>. Words: <Mono>avoid_title</Mono>,{' '}
        <Mono>diet_title</Mono>, <Mono>tap_all</Mono>, <Mono>pick_prompt</Mono>, <Mono>suits_count</Mono>,{' '}
        <Mono>suits_one</Mono>, <Mono>suits_none</Mono>, <Mono>marked_note</Mono>, <Mono>see_menu</Mono>,{' '}
        <Mono>clear_all</Mono>, <Mono>marked_for_you</Mono>, <Mono>change</Mono>, <Mono>not_marked</Mono>,{' '}
        <Mono>some_choices_contain</Mono>, <Mono>check_this</Mono> in nine languages (the old free_from,
        show_all, no_dishes and allergens_intro are gone).
      </P>
      <P>
        A meal deal's picture from its picks (<Mono>design.layout.combo_build</Mono>, default on):{' '}
        <Mono>bundleParts(config, item, picks, own)</Mono> in <Mono>shared/kiosk.js</Mono> lists the parts in step
        order: every step's picks with a picture (the choice's <Mono>photo_url</Mono>, else the picked dish's photo or a
        typed-in choice's <Mono>image_url</Mono>; none = left out), then the deal's own option groups' picks where the group
        has <Mono>kiosk_pick_photo</Mono>. Sizes: the first step with a picture that isn't <Mono>pick_photo: 'corner'</Mono>{' '}
        gives <Mono>main</Mono>; corner steps and every corner pick (a picked dish's own and the deal's) <Mono>small</Mono>;
        the rest <Mono>side</Mono>. A picked dish keeps its own split picks on its picture (<Mono>pickImages()</Mono>).
        Each part's <Mono>sig</Mono> changes with its picture; at most <Mono>BUNDLE_MAX</Mono> (8); none = the deal's own
        photo. <Mono>bundleLayout(parts, bundleBox(tiles, square))</Mono> gives each part a square: mains in the middle of
        a row, sides in the order picked taking turns left then right (the first left, the second right, the third
        further left, the fourth further right) at 0.72 of the main's size, overlapping by 28% of the narrower, each
        step out <Mono>BUNDLE_DEPTH</Mono> (8% of the main) further back up and behind; smalls (0.36) in front under
        the mains, in the order picked. Across, the middle of the main(s) is the middle of the box (no main: the
        middle of the whole), so the scale comes from the wider half (<Mono>halfW</Mono>: with one side, the picture
        is as big as with one each way); top to bottom the whole is centred; all as big as fits the box
        (<Mono>bundleBox()</Mono>: the dish picture style's shape, 4:3, round 1:1,
        hexagon .866, and the share kept clear at the edges, round and oval 15%, hexagon 17%, cards 3%, No frame 0).{' '}
        <Mono>BundlePhoto</Mono> (<Mono>parts.jsx</Mono>) draws each part with <Mono>PickPhoto</Mono> keyed by its{' '}
        <Mono>sig</Mono> (cut-outs as they are with a drop shadow, photos in a small frame: <Mono>.k-bundle-pic</Mono>); with{' '}
        <Mono>seen</Mono> (a ref <Mono>ComboBuilder</Mono> keeps across its pages, sig to when first shown) a part first
        shown under 900 ms ago gets <Mono>k-bundle-new</Mono> (a pop; none with reduced motion) while the others slide
        over (a transition on left / top / width / height). Used by <Mono>HeroPhoto</Mono> on the deal's pages (a picked
        dish's options page shows that dish) and by the order line (square, no pop). On a wide screen the combo's
        picture sits in a sticky <Mono>k-combo-photo</Mono> block at the top of the side column, the hero's words under it
        (<Mono>Hero photo={'{false}'}</Mono>), and the steps rail brings the active step into the space below it, no
        further than needed, also after a pick changes the tab's size.
      </P>
      <P>
        Picks on the dish's photo (migration 201, replacing 185's on / off switch and the design's{' '}
        <Mono>options.pick_photos</Mono>): <Mono>menu_variant_groups.kiosk_pick_photo</Mono> (NULL | split |
        corner; live like the rest of the library, in <Mono>kioskConfig()</Mono>'s groups) and a combo
        step's <Mono>pick_photo</Mono> (in <Mono>menu_items.combo</Mono>, published with the menu; the Zod{' '}
        <Mono>ComboStep</Mono> takes it, <Mono>cleanCombo()</Mono> stores it only when set and the
        editor's <Mono>comboPayload()</Mono> sends it only when set, so steps without it don't read
        as changed; <Mono>normaliseCombo()</Mono> fills <Mono>null</Mono>). The migration gave groups and
        steps that had the switch on <Mono>corner</Mono> where every kiosk design of the tenant said corner,
        else <Mono>split</Mono>, rewrote release snapshots the same way (re-hashed at start) and dropped{' '}
        <Mono>pick_photos</Mono> from designs.{' '}
        <Mono>pickImages(config, item, selection)</Mono> in <Mono>shared/kiosk.js</Mono> is the one
        rule, returning <Mono>{'{ split: [src], corner: [{ src, scale }] }'}</Mono>: steps (a choice's <Mono>photo_url</Mono>, else a picked dish's photo or a typed-in choice's picture), then groups
        (the library option's <Mono>photo_url</Mono>, else its <Mono>image_url</Mono>), each into the list its group or step names, in pick order, an option once, at most <Mono>SPLIT_MAX</Mono> (6) each; both empty = the dish's photo.
        Two pictures per choice (migration 199): <Mono>image_url</Mono> is the choice's own tile (every
        display, the bundle's step tabs), <Mono>photo_url</Mono> the one on the dish's photo
        (<Mono>menu_variant_options.photo_url</Mono>, in <Mono>loadVariantGroups()</Mono>, the group POST / PATCH
        (a PATCH without it clears it, the editor always sends it), the copy route and <Mono>kioskConfig()</Mono>'s groups;
        a combo choice's <Mono>photo_url</Mono> in <Mono>menu_items.combo</Mono>, any type but section, stored only when set
        by <Mono>cleanCombo()</Mono>, <Mono>normaliseCombo()</Mono> and <Mono>comboPayload()</Mono>, passed on by{' '}
        <Mono>stepChoices()</Mono>). <Mono>configImages()</Mono> keeps both on the kiosk. Admin: <Mono>OptionPicture</Mono>{' '}
        (Tile / On dish / On meal) in <Mono>VariantGroupsManager.jsx</Mono>, used by <Mono>ComboEditor.jsx</Mono>.{' '}
        <Mono>PickPhoto</Mono> (<Mono>parts.jsx</Mono>, prop <Mono>picks</Mono>) draws both: the split ones
        as one picture in place of the photo or, two or more, with <Mono>SplitPhoto</Mono>; then the corner
        ones with <Mono>CornerPicks</Mono> on top of whatever that is (<Mono>.k-corner-main</Mono>) with the pictures small (<Mono>.k-corner-pick</Mono>, the choices' picture
        style, lined up along the bottom keeping their own shape) along its bottom right, in the middle of the bottom on a
        round, oval or hexagon photo. Their size (migration 205): <Mono>menu_variant_groups.kiosk_pick_scale</Mono>{' '}
        and a combo step's <Mono>pick_scale</Mono> (a whole % of the photo's width, 10 to 70, kept only with corner:
        the group routes null it otherwise, <Mono>cleanCombo()</Mono> and <Mono>comboPayload()</Mono> store it only when
        set; <Mono>pickScale()</Mono> and <Mono>PICK_SCALE_MIN</Mono> / <Mono>MAX</Mono> in <Mono>shared/combos.js</Mono>);
        NULL = automatic. <Mono>cornerWidths(corner)</Mono> in <Mono>shared/kiosk.js</Mono> turns them into widths along the
        strip (92% of the photo, 2% gaps): a size is scale / 0.92, automatic min(26, 92 / n - 3), and when they
        don't fit all shrink by one factor with the gaps kept. Admin: <Mono>PickScale</Mono> in{' '}
        <Mono>components/menus/shared.jsx</Mono> (Automatic / Set a size, slider, - / +, a sketch of the photo),
        under Small in the corner in <Mono>VariantGroupsManager.jsx</Mono> and each <Mono>ComboEditor.jsx</Mono> step. <Mono>SplitPhoto</Mono>: every picture covers the whole box
        (object-fit cover) and is clipped to its part with a percent <Mono>polygon()</Mono>; the tears are
        seeded jagged lines (the same for the same number of parts), the parts overlap 0.4% under a paper
        band of 0.44% to 1.45% with a drop shadow, so no gap shows. Used on the dish page's photo, a
        combo's photo (and its review page when upright) and the order line's thumbnail.
      </P>
      <P>
        <Mono>menu_translations</Mono> (tenant, lang, key, text) holds the menu's words in other languages.
        Keys come from <Mono>TK</Mono> (item / variant / section / group / option / combo step and choice /
        order type / tag / notice / design / ui) and point at stable ids, so a translation follows its dish
        through edits and publishes. <Mono>translationSources()</Mono> lists every word a kiosk can show
        (from the drafts, so a new dish can be translated before it is published).
      </P>
      <H3>The kiosk app (pos/src/kiosk)</H3>
      <DataTable
        head={['File', 'What it does']}
        rows={[
          ['store.js', 'State (section: a section id, \'home\', or \'tiles\' for the section tiles page; startOrder() opens the tiles when the design has no rail); bootKiosk() (IndexedDB kiosk_config, kiosk_outbox), bootPreview() (listens for kiosk.design, kiosk.restart, kiosk.show { screen: menu } from the parent window, then posts kiosk.ready); loadConfig() with version (fetchConfig(): true when the server answered, a 4xx counts, 5xx and no reply don\'t); the connection: createDeviceLink() (shared/pos/deviceLink.js, below), state.link up | checking | down, state.online = not down (down pauses ordering); its reach() is the config or, hub first, the hub\'s ping; socket pos.config reloads, pos.revoked forgets; placeOrder() (sendOrder(): once more after 700 ms on a 502 / 503 / 504, the same events); the outbox for orders paid but not taken (createOrderOutbox(), shared/pos/orderOutbox.js, below: sent again until taken; the guest gets the order number at once: the kiosk numbers its own orders, takeNumbers() with tradingDay from the config\'s trading_day); textsFor() (translations, then UI_TEXT, money with narrowSymbol); allergen levels (itemLevels(): a combo is the union of its dishes).'],
          ['fly.js', 'flyToBasket(from): Add to order\'s flight. A copy of the picture (from.cloneNode(true): the dish page\'s .k-hero-img, a card\'s .k-item-img, a hexagon\'s .k-hex without its band, marks and fit badge, an upsell card\'s photo) goes into .k-root (so the root\'s picture style classes and --k-* colours still apply) as .k-fly, fixed, its place and size inline, then animates (Web Animations, FLY_MS 700) to the middle of the first visible [data-fly-target=basket] (the menu\'s View order, the order page\'s Checkout): a small lift, then faster and smaller into it (end scale about the button\'s icon), fading to 0.55; on landing it is removed and the button found again (the bar may have been drawn again) gets a scale(1.12) bounce. Returns false (no flight) without a picture, a target or animate(), with prefers-reduced-motion or the design\'s layout.fly_to_order off (data-fly-to-order on the root). Callers pass the result to addToBasket(entry, key, { flew }), which then leaves the order button\'s own k-bump (state.added) to the landing. Wired in DishBuilder and ComboBuilder (heroPicture(), not when editing: builder.key), tapItem(item, ..., { from }) for + and plain dishes in Menu.jsx (and banners / featured tiles that add a dish), and the order page\'s "Anything else?". A video (a video banner) flies as a canvas of the frame it is showing (videoFrame(): its classes and inline styles copied), so no second video starts.'],
          ['photos.js', 'savePhotos(config, report): every picture the config can show (configImages() in shared/kiosk.js: logo, start pictures (not videos), every image_url / logo_url / photo_url, on the kiosk\'s origin and on others, each once, at most MAX_SAVED_PICTURES) that the kiosk-images cache (service worker, StaleWhileRevalidate, 2000 entries, a year) doesn\'t have yet, loaded as <img> three at a time (a fetch() wouldn\'t match the picture rule); counted again from the cache after. Pictures on another origin (cloud storage) go through saveCloud(): fetch() with mode cors, no credentials and cache reload (the browser may hold a copy without the CORS header, from an <img>), a 200 image put in the kiosk-cloud-images cache, which the service worker\'s cross-origin image route reads first (CacheFirst, statuses [200] so an opaque reply is never stored, ignoreVary because S3 answers Vary: Origin); ones no longer on the menu are deleted. Run after each config change, at boot and when the link comes back; previews never run it. state.photos { total, saved, busy, elsewhere } for the staff panel (saved null = no service worker; elsewhere = the storage answers but refuses to be read, asked with a no-cors HEAD after the failure: its CORS setting). Then saveVideos(config, report): the design\'s videos (configVideos(): start screen, reach band and home page banners, any origin, at most MAX_SAVED_VIDEOS 22) downloaded whole with fetch() one at a time (status 200 and a video type only, 10 minute limit; one bigger than videoRoom(), what is left of MAX_SAVED_VIDEO_BYTES 1 GB and of navigator.storage.estimate() less SPARE_STORAGE_BYTES 200 MB, stops at its headers and counts as big) into the kiosk-videos cache; the service worker\'s video route (request.destination video, CacheFirst, rangeRequests, cacheableResponse 200, matchOptions ignoreVary) slices the Range requests a video element makes out of the saved file, and a video not saved plays from the network. A cloud video goes through that route only when asked for with crossorigin, which FitPicture sets once videoKept(src) (its element is made again then): Chromium stops a video for good when opaque parts from the network and parts of the saved copy meet. Videos the design no longer plays are deleted. state.videos for the staff panel.'],
          ['KioskApp.jsx', 'The design as CSS variables (--k-*), fonts, the idle warning and restart, reach, wake lock (not in the preview), the small-screen zoom (useKioskViewport(), viewport.js), the staff panel (Screen and Card machine lines among others), screens. Root classes k-tiles-<style> (data-tiles) and k-icons drive the layout options in kiosk.css; data-option-pictures and data-option-align say how choices show (for tests; the displays read the design themselves).'],
          ['Start / Menu / Builder / OptionGroup / Checkout / Allergens', 'Start screen; menu with rail (or SectionTiles: the home page above a tile per section, the design\'s order first; a section opened from it gets Back in the order bar), home page and dish cards (ItemHex in a HexGrid for hexagons); TopBar (logo and LanguageButton, none with layout.header off: the language button moves to the bottom bar), RestartButton (Start again with its confirm sheet, after Back in the bottom bars of the menu, basket, name / table number and pay; not on the card reader or in the builder); the dish and combo builder (the Add / Continue button points at the first choice still missing; Hero: the dish page\'s top, beside or stacked with the photo SELF-aligned and the words in a k-align-<left|center|right> column, data-hero / data-image-align / data-text-align / data-item, props price (undefined = the dish\'s priceLabel(), null = none, or a node) and note (k-hero-note); a combo draws one Hero per page from its subject (a part page: the picked dish with its own pickImages() and the note ui(\'in_deal\'); else the combo with the steps\' picks), in the page upright, in the side column above the step tabs on a wide screen, and shows the running price once: the TopBar, or with the header off the combo hero\'s k-combo-price, or k-combo-head (the combo\'s name and price) above a picked dish\'s hero; a combo: the step page\'s heading is the step name right above its choices (no ruleText line; a step with max > 1 shows got/max beside it, k-step-picked), Step n of N (k-step-count, the big button\'s 1.2em / 700) beside Continue but not on the review page, and a done step\'s tab (data-picked) shows pickedOf(): its picks\' pictures (k-opt-thumb k-step-thumb, up to three, overlapping) with the names under them upright or beside them on a wide screen; a part or own-options page shows its groups\' picks the same way (groupPicks())); one option group in its display; basket, upsell, name and table number (keyboard / number pad), pay, test card reader, order number; the allergens screen (Allergens.jsx, below).'],
          ['Allergens.jsx / fit.jsx', 'The allergens screen: the allergen notice (noticeOf(config.allergen_notice), TK.notice words), TagPicks for the allergens to avoid (every allergen tag) and the diets (dietary tags some kiosk dish carries), the count from countFor() (k-fit-result, data-fits / data-total), Clear all, See the menu (go(\'menu\') when ordering, else the order type sheet, or startOrder() with one type; hidden while ordering is paused, orderingClosed() in Start.jsx). The picks are state.prefs { avoid, diet } (setPrefs(), cleared by restart()). fit.jsx: needsCheck(fit), FitMark (the yellow mark, k-fit-mark / k-fit-badge), FitNote (Contains / May contain / Some choices contain / Can be removed / Not marked, names in mark.k-fit-hl), PrefsStrip (top of the menu, Change), tagName(). Menu.jsx passes fitOf(config, item) to ItemCard / ItemHex (data-fit check | ok); Builder.jsx: AllergenLine highlights prefs.avoid, HeroFit on the dish page and a combo\'s side column, step choices carry mark / note / check for the displays (data-fit on each option).'],
          ['displays.jsx', 'GridDisplay (a compact HexGrid of HexOption when the choices\' style, layout.option_tiles, is hexagon), ListDisplay, SliderDisplay (sorted by level when a scale shows), WheelDisplay (up to 16 on the wheel, the rest in a grid below; Spin only with wheel.spin; with wheel.picks a spin turns to a random choice that can be picked and calls onTap when it stops, the card under the pointer hidden while it spins); the same props (plus wheel), so any group or step can use any. choiceLook(design, group) gives every display tiles and pictures (groupLook(): the design\'s look for the group, else the group\'s own, else layout.option_tiles / option_pictures) and center (layout.option_align === \'center\'); OptionGroup and Builder spread it into the display and centre their heading with it. Without pictures a card is a Face (name, level marks, description) above the price, round / oval / hexagon cards draw the face in that shape (.k-opt-face in kiosk.css), a hexagon grid uses HexTile words (.k-hex-words: no photo, the name in the middle), and the list, slider and wheel leave their thumbnails and photos out. Centred: the compact HexGrid takes center (justify-content), cards wrap in a centred flex row of fixed-width cards instead of the grid.'],
          ['parts.jsx / kiosk.css', 'Sheets (close on a click of the backdrop), number pad, level marks, photos; :where(.k-root) button keeps button colour inheritance at the lowest weight. BackButton: every screen\'s way back, a solid button (.k-btn-back: the text colour on a light bar, the page colour on the dark .k-bar) first in the screen\'s bottom bar; no screen has a Back at the top (the builder\'s top bar is the item name and a combo\'s price). Back and Start again put their words in .k-btn-label with aria-label (.k-icons hides the label and makes them square). SplitPhoto / PickPhoto (the split photo). HexGrid: measured width, n columns (a number or as many as fit at about target px), positions from hexLayout() in shared/kiosk.js (half-hexagon columns; every other row moved over half a hexagon, a row only moved by whole hexagons): dishes fill the width with rows of n and n - 1; compact (choices) makes two rows from three hexagons on (3 = 2 + 1, 4 = 2 + 2, 5 = 3 + 2) while they fit, else rows of n and n - 1 with the last one centred, cells at most maxCell px in fixed columns; cells w wide and w / 0.866 high with -h/4 bottom margin so rows lock together; HexTile: a clip-path hexagon (the ring in the button colour when picked) with the photo, a band of words, marks at the top and extra buttons outside the shape. Round / oval / hexagon in kiosk.css, on two root classes: .k-tiles-<style> for dishes (.k-item, .k-item-img, .k-thumb in the basket, .k-hero-img, .k-rail-img) and .k-opts-<style> for choices (.k-opt, .k-opt-img, .k-opt-thumb in the list and wheel, .k-opt-tick / .k-opt-less): no card behind, photos in a circle, ellipse or hexagon; hexagon dishes also give buttons, chips and cards hexagon ends, round buttons and badges flat hexagons, and a faint honeycomb behind the screens (a masked ::before).'],
        ]}
      />
      <P>
        <strong>Paid orders waiting to be sent</strong> (<Mono>shared/pos/orderOutbox.js</Mono>, 23 Dec 2026):{' '}
        <Mono>orderOutcome(events, results)</Mono> says what the answers to an order mean: <Mono>taken</Mono>,{' '}
        <Mono>refused</Mono> (for good: it leaves the list and is in Not saved) or <Mono>wait</Mono> (an event
        with no answer, or refused with <Mono>retry: true</Mono>, also beside one refused for good: the payment may be
        the one waiting). <Mono>createOrderOutbox()</Mono> keeps the list: every pass goes through all of it, an order
        that waits never holds up the next, one added during a pass isn&apos;t lost, and passes that get nothing
        through come 3, 5, 10, 20 then 30 s apart (15 s while offline, at once when the link is back). The venue hub
        sets <Mono>retry: true</Mono> on <Mono>NEEDS_INTERNET</Mono> and <Mono>HUB_BUSY</Mono> (
        <Mono>hub/src/venue.js</Mono>); for a kiosk it also holds the order&apos;s later events on that check
        with the same answer (all but the <Mono>lines.sent</Mono> of an order that carries a payment, so the kitchen has the dishes), as the close decided
        without the payment would be refused for good, and answers within 2 s (<Mono>KIOSK_CLOUD_MS</Mono>). An order
        tried at the counter and then paid for keeps the try&apos;s events (<Mono>kioskOrderAgain()</Mono>, its{' '}
        <Mono>start</Mono>) while they come to the same total, so its dishes go on once.
        Tests: <Mono>shared/pos/test/orderOutbox.test.mjs</Mono>, <Mono>hub/test/kiosk-orders.test.mjs</Mono>.
      </P>
      <P>
        <strong>The connection</strong> (<Mono>shared/pos/deviceLink.js</Mono> <Mono>createDeviceLink()</Mono>, the one
        implementation for tills, kitchen screens and kiosks, 23 Dec 2026): the live link (<Mono>/ws</Mono>), its
        heartbeat (a ping every 15 s, 6 s for the pong, only once the server&apos;s connected message says{' '}
        <Mono>heartbeat: true</Mono>) and the state <Mono>up | checking | down</Mono>. <Mono>trouble()</Mono> (a dropped
        or silent link, a request with no reply, the browser&apos;s offline event) makes two quick tries with{' '}
        <Mono>reach()</Mono>, after 1 s and 2 s more, then down, then a try every 5 s; <Mono>ok()</Mono> (any answer)
        is up at once, and from down calls <Mono>onBack()</Mono>. On tills and kitchen screens{' '}
        <Mono>reach()</Mono> is <Mono>GET /pos-api/me</Mono> at the cloud, never the hub: their{' '}
        <Mono>state.online</Mono> means the cloud answers. The test bench and the live kitchen view don&apos;t start it.
        Tests: <Mono>shared/pos/test/deviceLink.test.mjs</Mono>.
      </P>
      <P>
        A pay-at-counter order whose reply is lost keeps its events: Try again sends the very same ones,
        the server skips event ids it already has and returns the order number for the duplicate, so the
        till never gets the order twice.
      </P>
      <H3>Admin</H3>
      <P>
        Store tech → Kiosks: <Mono>components/pos/KiosksSection.jsx</Mono> (a row a kiosk, <Mono>DeviceRow</Mono>{' '}
        and the linking windows from <Mono>TillsSection.jsx</Mono>; what stops one, <Mono>problemsOf()</Mono>;{' '}
        <Mono>?kiosk=&lt;id&gt;</Mono> opens its settings; <Mono>kioskDesign()</Mono>). Store tech →
        Kiosk designer (<Mono>/pos/kiosk-designs</Mono>, <Mono>KioskDesignsSection</Mono> in the same
        file, since migration 241): the designs, each start screen drawn small (<Mono>DesignPicture</Mono>),
        with copy / delete. Their words, no React: <Mono>kioskSetupWords.js</Mono> (tested by{' '}
        <Mono>api/test/kiosk-setup-pages.test.mjs</Mono>). Design editor:{' '}
        <Mono>pages/KioskDesigner.jsx</Mono>{' '}
        (<Mono>/pos/kiosk-designs/:id</Mono>): groups over the raw draft (text) and the normalised design
        (everything else), one open at a time, the preview frame at 1080 x 1920 or 1920 x 1080 scaled to fit, the design posted
        to the frame's own origin after <Mono>kiosk.ready</Mono>, view only. The row at the top is{' '}
        <Mono>DesignerBar</Mono> with <Mono>useUndo()</Mono> (<Mono>components/layout/designer.jsx</Mono>, see
        Navigation, The designers&apos; top row).
        Save as a new design (<Mono>SaveAsDialog</Mono>, manage only): <Mono>POST /api/pos/kiosk-designs</Mono> with the
        typed name and the normalised draft, so the same <Mono>ownDesign()</Mono> checks and 50-design limit
        apply; <Mono>savedAs()</Mono> puts the new row into the <Mono>['kiosk-designs']</Mono> query, resets
        the save mutation and the leave confirm, and navigates to it. The editor stays mounted across the id
        change: its load effect keys on the row id (<Mono>loadedFor</Mono>), so the draft, the saved copy and
        the dirty check move to the new design, and the preview link is made again (its query key has the
        id). The original keeps its saved settings and its share.
        Groups (<Mono>GROUPS</Mono>): Colours, logo and fonts, Start screen, Menu (rail with <Mono>SectionTilesList</Mono> for none: every section the kiosk shows,
        drag order, picture, words, width), Choices (display, wheel spin, level marks), Paying, Order done,
        Languages; and, set once, Layout (<Mono>LayoutPanel</Mono>), Screen, Timing and access.
        Translations: <Mono>pages/MenuTranslations.jsx</Mono> (<Mono>/menus/translations</Mono>, nav link
        from migration 172). Option groups: <Mono>components/menus/VariantGroupsManager.jsx</Mono>; combo
        steps: <Mono>components/menus/ComboEditor.jsx</Mono> (both with a Picks on the dish's photo choice: No, Split the photo, Small in the corner); pictures in those rows:{' '}
        <Mono>components/media/PicturePick.jsx</Mono> (pick from Media or drop a file).
      </P>
    </section>
  )
}
