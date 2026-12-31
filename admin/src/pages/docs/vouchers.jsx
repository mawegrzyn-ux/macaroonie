// src/pages/docs/vouchers.jsx
// The Docs page's "Gift vouchers" section. Docs.jsx gathers every file in
// this folder (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'vouchers'
export const label = 'Gift vouchers'
export const order = 335

export function Section() {
  return (
    <section id="vouchers" data-doc="">
      <H2>Gift vouchers</H2>
      <P>
        Migration 327 (gift vouchers step V1; the design and every later step are in <Mono>docs/VOUCHERS.md</Mono>).
        Money vouchers (a value, spent over several visits, multi-purpose: no VAT at sale) and item vouchers (a set
        dish or experience, used once, single-purpose: VAT at sale). The rules are <Mono>shared/vouchers.js</Mono>{' '}
        (no I/O); the service is <Mono>api/src/services/voucherSvc.js</Mono>, which from V2 is the only place a
        balance changes. Admin: <Mono>pages/Vouchers.jsx</Mono> (<Mono>/vouchers</Mono>, tabs Vouchers, Sales, Designs, Printed cards and Settings;{' '}
        <Mono>components/vouchers/</Mono>; the page&apos;s words, with no React, are <Mono>voucherWords.js</Mono>:{' '}
        <Mono>vouchersSentence()</Mono> and <Mono>voucherFigures()</Mono> on <Mono>GET /summary</Mono>,{' '}
        <Mono>valueLine()</Mono>, <Mono>whoseLine()</Mono>, <Mono>priceLine()</Mono>, <Mono>emailState()</Mono>; tested by{' '}
        <Mono>api/test/vouchers-office-pages.test.mjs</Mono>). Module <Mono>vouchers</Mono> (view, use, manage; group{' '}
        <Mono>vouchers</Mono>; owner and admin manage, operator use, viewer none; migration 327 gave custom roles
        their loyalty level).
      </P>

      <H3>Voucher tables</H3>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['voucher_settings', 'One row per tenant (tenant_id key): enabled (starts false), settings (normaliseVoucherSettings(): accounts, validity_months, terms_text, tender_label, site, email, send_hour, consent_text), voucher_seq (the number sequence).'],
          ['voucher_designs', 'What is sold: name, kind money | item, status draft | on_sale | retired, product (normaliseProduct()), layout (the card: normaliseVoucherLayout(), step V3), sort_order.'],
          ['vouchers', 'Each voucher: voucher_no, design_id (RESTRICT), kind, form digital | card, status inactive | pending | active | frozen | used | expired | cancelled, code_hash / code_hint / code_secret (sealed), page_token_hash, face and balance in pence, uses_left, currency, rules (rulesAtIssue()), vat_kind and vat_rate, the sale, the people (emails as hash, hint and sealed copy; from_name, message), deliver_on / deliver_at, guest accounts, dates.'],
          ['voucher_history', 'Every movement and note: kind (issue, redeem, credit, expire, reinstate, adjust, cancel move value; extend, resend, reissue, recipient, printed, viewed, shortfall, frozen, unfrozen, forgotten move nothing), amount_pence (the balance is their sum), uses, lost_pence (shortfall only), source_kind / source_id, venue, channel, created_by, note. A unique index on (voucher_id, kind, source_id) for hold, refund, check, order, sale, payment and dispute sources: each moves a voucher once.'],
          ['voucher_sales', 'A website or office purchase: channel, status, venue, items, money (total, VAT, platform fee, refunds, disputes, gateway_ref unique), the buyer (email sealed, customer_id, account_id), office paid_by and reference, consent ({ terms { text, at }, marketing { text, at } or null, policy_url }: the words the buyer was shown, business names).'],
          ['voucher_batches', 'Migration 328 (step V4): a run of printed cards. design_id (RESTRICT), name, count 1-1000, value_pence (null: set at the sale), status made | cancelled, made_by, made_at, downloads ([{ by, at, what: pdf | sheet | csv, part }]), cancelled_at, cancelled_by, cancel_reason. vouchers.batch_id has its foreign key (RESTRICT) and a check that only a form card has one; an index on (tenant_id, batch_id, voucher_no). Report decision: out (its cards are vouchers).'],
          ['voucher_emails', 'Migration 329 (step V5): one email to send, or sent: kind buyer | recipient | resend, to_role buyer | recipient (whose address: a forget clears by it), to_secret (the address, sealed, cleared once sent, given up or forgotten), to_hint, due_at, sent_at, tries, last_error, failed_at (given up), sale_id, created_by. A partial index on due_at WHERE sent_at IS NULL. The code is never stored here.'],
          ['voucher_holds', 'Migration 330 (step V6): a spend reserved on a voucher for a device\'s event: kind money | item, amount_pence (money: the payment; item: what the discount takes off), uses (1 for item), channel till | kiosk | online, venue, check_id and payment_id (one live hold per payment of a check, a unique index), line_ids (item), order_id (O1), device_id, staff_id, status reserved | used | released, used_event_id, reserved_at, expires_at, kept_at, used_at, released_at, release_reason.'],
          ['voucher_issues', 'Migration 330 (step V6): a voucher sale reserved on a till check: voucher_id (a digital voucher made pending, or a printed card taken from inactive), kind, form, amount_pence, vat_rate (the sale\'s; the till\'s voucher.added must match), venue, check_id, device_id, staff_id, copy_to_buyer, status reserved | on_check | done | released, event_id, expires_at, done_at, released_at, release_reason.'],
          ['voucher_tries', 'Migration 330 (step V6): wrong or unknown codes, key (tenant_id, key): \'device:<id>\' for tills and kiosks (W1 and W3 add theirs; an address is addressKey()\'s keyed hash from the W3 review fixes), failures in the window from window_from, locked_until. A window ends when it passes or its lock is over; the minute job\'s sweepTries() deletes rows with no live lock whose window started over TRIES_KEEP_HOURS (24) ago.'],
        ]}
      />
      <P>
        Every table forces RLS with the standard policy. The sealed columns (<Mono>vouchers.code_secret</Mono>,{' '}
        <Mono>buyer_email_secret</Mono>, <Mono>recipient_email_secret</Mono>,{' '}
        <Mono>voucher_sales.buyer_email_secret</Mono>, <Mono>voucher_emails.to_secret</Mono>) are in{' '}
        <Mono>vault.js</Mono> SEALED. Report decisions are in <Mono>api/src/reports/catalogue/vouchers.js</Mono>{' '}
        (settings; voucher_emails, voucher_holds and voucher_issues left out as working state, voucher_tries as
        tokens and codes; the rest planned for the vouchers area; subjects come in P1). The menu link sits after
        Loyalty.
      </P>

      <H3>Codes and voucher numbers</H3>
      <P>
        A code is 16 characters of Crockford base32 (0-9 A-Z without I L O U): 15 random (75 bits, from{' '}
        <Mono>crypto.randomBytes</Mono> in <Mono>newCode()</Mono>, made again on a hash clash or when digits only) and
        a Luhn mod 32 check character (<Mono>checkChar()</Mono>). <Mono>normaliseCode()</Mono> reads O as 0 and I or L
        as 1 and drops spaces and dashes; <Mono>formatCode()</Mono> shows K7QD-2M9X-HV4T-8RWC; the QR carries{' '}
        <Mono>MV1.</Mono> + the code (<Mono>qrText()</Mono>, <Mono>parseVoucherCode()</Mono>, which never takes a
        loyalty <Mono>ML1.</Mono> card, a member number or a barcode). Codes are stored as sha256 (look-up), sealed
        (display) and their last 4 (lists). A voucher number is V + 7 sequence digits + a Luhn digit (
        <Mono>nextVoucherNo()</Mono>, <Mono>validVoucherNo()</Mono>), for staff and receipts, never accepted to spend.
      </P>

      <H3>The voucher rule</H3>
      <P>
        <Mono>rulesAtIssue(design, settings, venue)</Mono> is the snapshot a voucher keeps for life (kind, venues,
        spend channels, item cover, vat mpv | spv with its rate, validity, terms, currency).{' '}
        <Mono>expiryFor(rules, activatedAt, deliverAt, {'{ tz }'})</Mono> runs the validity from the later of
        activation and delivery, in calendar months of the selling venue&apos;s time zone (<Mono>addMonths(at, n, tz)</Mono>{' '}
        on the local date, through <Mono>localDateTime()</Mono> and <Mono>zonedInstant()</Mono> of{' '}
        <Mono>shared/localInfo.js</Mono>; London unless told), so a voucher sold just after local midnight never
        loses a day. It runs to the end of that local day (<Mono>dayEnd()</Mono>), the day the office shows and prints
        as the last it can be spent, as an extended voucher does (V2 review fixes).{' '}
        <Mono>voucherState()</Mono> works out expired from expires_at before the sweep writes it.{' '}
        <Mono>available(v, holds, at, {'{ except }'})</Mono> is the balance (or uses) less reserved holds, judged by
        status, leaving out the named hold. <Mono>spendProblem()</Mono> checks, in order: a card not sold, pending,
        frozen, used, expired, cancelled, the currency, a printed card or an item voucher off the till, the
        design&apos;s channels and venues, an item voucher&apos;s order types, then the amount.{' '}
        <Mono>itemCoverProblem()</Mono> holds an item voucher to covered dishes, each line once (a line id sent
        twice is refused, or it would pay for units the line hasn&apos;t got), its units, not comped or typed in,
        and at most those units&apos; own price. Its parts are exported so the till and the check&apos;s rules use the
        same ones (T2 review fixes): <Mono>itemCovers(rules, line)</Mono> (the line&apos;s dish or section is
        covered) and <Mono>voucherLineProblem(check, line)</Mono> (missing, voided, comped, another discount on it, or
        a typed price), which <Mono>applyEvent()</Mono> runs on an item voucher&apos;s discount and the till&apos;s
        Use on this check list runs before offering a dish. <Mono>saleDesignProblem(design, &#123; channel, venue_id &#125;)</Mono>{' '}
        is the design part of <Mono>saleProblem()</Mono> (pick a design, on sale, sold on the channel, valid at the
        venue): <Mono>tillVoucherConfig()</Mono> lists only the designs it passes.
      </P>

      <H3>Voucher designs and their VAT</H3>
      <P>
        <Mono>saveDesign()</Mono> is a whole-tree save (name, kind, status, product, layout). Every id the product
        names (dishes, sections, order types, venues) must be the tenant&apos;s, or 422 (venues 404 earlier, from{' '}
        <Mono>refuseOtherTenantsVenues</Mono>). <Mono>productProblems()</Mono> refuses wrong values always and what a
        design lacks only when it goes on sale. For an item design <Mono>itemVat()</Mono> works the rate out as
        the till rings it up: each venue&apos;s till menus and dishes (<Mono>tillMenuData()</Mono> on the till
        channel, the live versions, as <Mono>tillConfig()</Mono> builds them), each revenue stream&apos;s menus and
        order types by the till&apos;s own rule (<Mono>streamMenus()</Mono> and <Mono>streamTypes()</Mono> in{' '}
        <Mono>shared/pos/streams.js</Mono>: a stream whose named menus aren&apos;t live there shows every menu), the
        order types the design allows, and <Mono>posTax()</Mono> for every covered dish. One rate is stored in{' '}
        <Mono>product.item.vat_rate</Mono> (a sent rate is ignored), more than one refuses the design with{' '}
        <Mono>itemVatText()</Mono> naming dishes and places. A design with vouchers
        keeps its kind (409 kind_locked) and can&apos;t be deleted (409 has_vouchers).
      </P>

      <H3>The voucher card and its designer</H3>
      <P>
        Step V3 (no migration). <Mono>shared/voucherLayout.js</Mono> (public) is the one renderer of a card, used by
        the designer, the design editor&apos;s preview and, from later steps, the print files (V4), the guest&apos;s
        page (V5) and the shop block (W2). It builds strings, no DOM, on the print grid of{' '}
        <Mono>shared/printGrid.js</Mono> (<Mono>cardGeometry()</Mono> is <Mono>pageGeometry()</Mono> for the
        layout), so the API refuses exactly what the designer clamps.
      </P>
      <DataTable
        head={['Part', 'What it is']}
        rows={[
          ['layout', '{ size card | A6 | DL | A4, orientation, margin_mm 0-20, cols 6 | 12 | 24, row_mm 2 | 2.5 | 5 | 10, bleed_mm 0 | 3, font_body, font_heading (shared/fonts.js), ink_color, accent_color, front, back | null }. A face is { background { color, picture { media_id, url } | null, fit cover | contain, opacity? (D2) }, blocks [{ id, type, x, y, w, h, opts }] } in whole grid cells, 60 blocks a face.'],
          ['Block types', 'logo, image, text (placeholders {value} {item} {recipient} {from} {message} {expiry} {number} {valid_at}), value, item, code, qr, number, expiry, recipient, from, message, valid_at, terms, line, panel. opts per type: align, font, size_pt 5-96, weight, color, text, prefix (the words before it), picture, fit, style, direction, a qr block\'s background (#rrggbb or transparent; white when unset, D1), and an image or logo block\'s opacity (a whole percent 10 to 99; unset solid, D2). A panel keeps only text and size_pt (its look is fixed in VOUCHER_LAYOUT_CSS). A font is isCardFontName(): a font name by shared/fonts.js isFontName(), a Google font or one of the group\'s own (brand fonts); only isCardFont() names (an own name of FONT_WEIGHTS, never constructor, toString or __proto__, which every object has and which would break the whole Google Fonts stylesheet) go into the Google address.'],
          ['normaliseVoucherLayout(raw, kind)', 'The full shape. No front ({} or a design from before V3): defaultVoucherLayout(kind), the standard card (money shows the value in 8 x 6 squares, item what it buys in 8 x 7, two lines at its standard 14 pt since the D1 second fixes; a new What it buys block from the tray is 14 mm high too). Unknown values go to their defaults and blocks are clamped inside the card: it only tidies what is drawn.'],
          ['layoutProblems(raw)', 'What a save refuses, in words, on what was sent: a block outside the card or not on whole cells (fitsGrid()), an unknown block, size, font or colour, an id twice, a picture without a Media library id. {} and null are the standard card.'],
          ['contextFor(voucher, design, site, { tz, value_pence })', 'The words for a real voucher (its code unsealed by the caller): value (moneyShort(); empty on an inactive card, whose face_value_pence is the column\'s 0, unless value_pence gives its batch\'s fixed value), item, code (formatCode()), qr (qrText()), number, expiry (dayText() on the venue\'s calendar), months, recipient, from (from_name, else buyer_name), message, valid_at (site.venues names), terms, brand.'],
          ['sampleContext(design, site, { amount, at, tz })', 'The designer\'s and proofs\' words: the real brand, the amount picked (else the first amount or an item voucher\'s price, else the lowest typed amount, else SAMPLE_PENCE, 5000, as a stand-in), with amount_from picked | first | lowest | stand_in so the design editor\'s caption (The card) and the designer\'s sample chips can say when the £50 is only standing in (only when showsValue(layout) finds a value block or {value} in a text block: the standard item card shows what it buys); SAMPLE_CODE (digits only, never a voucher), sample names, sample: true.'],
          ['renderFaceHtml(layout, ctx, face, { bleed, scale, shop, pictures })', 'One face as HTML: background, blocks, a Sample mark on a sample. bleed draws the sheet with its bleed round the trim; scale wraps it smaller; shop leaves panels out (a real voucher never draws them; only a sample does); pictures ({ url: data URI }) draws pictures from that map only, so a print file fetches nothing (the QR is inline SVG from shared/qr.js). Built on faceStyle(), contentStyle(), blockStyle(), blockClass(), renderBlockInner(), backgroundHtml().'],
          ['layoutForKind(layout, from, to)', 'The card after a kind change: a standard card of the old kind (isStandardLayout()) becomes the new kind\'s, and on a designed card each face\'s Value block becomes What it buys (and back), in place, unless the face has one already. saveDesign() runs it whenever the kind changes.'],
          ['standardLayouts(kind), isStandardLayout(layout, kind)', 'D1 third fixes: every standard card a kind has had, the current one first (item: What it buys 8 x 7, and 8 x 6 as it was before the D1 second fixes; money: the one), and whether a card is one of them, never designed. A design stores its standard card in full, so a design made before a standard changed holds the old one: layoutForKind() compared with defaultVoucherLayout() alone and took such an item card for a designed one on a switch to money. A change to a standard card adds the card it replaces to the list.'],
          ['standardBack(layout, kind)', 'The standard back on this layout\'s page and grid (regridLayout() from the standard card), for the designer\'s Add a back.'],
          ['backgroundHtml(face, layout, { bleed, pictures })', 'Fit inside (contain) fits the trim, with or without the bleed drawn; Fill (cover) covers the sheet with its bleed, and drawn without the bleed the same box sits the bleed out past the edges, so the trimmed card shows the same crop everywhere.'],
          ['panelNotes(layout)', 'Each scratch-off panel\'s face and box in mm from the trimmed card\'s top left, with words, for a print shop (V4).'],
          ['Others', 'newBlockSize(), regridLayout() (page setup keeps blocks in place in mm), layoutFonts() / layoutFontsUrl(), layoutPictures() / mapPictures(), fillPlaceholders() (every word escaped), VOUCHER_LAYOUT_CSS (every property set, two-class selectors against Tailwind\'s preflight, print-color-adjust in both forms).'],
        ]}
      />
      <P>
        <Mono>saveDesign()</Mono> refuses a layout with <Mono>layoutProblems()</Mono> (422 code layout, every problem
        in <Mono>problems</Mono>), stores <Mono>normaliseVoucherLayout()</Mono>, and runs{' '}
        <Mono>cardPictures()</Mono>: every picture&apos;s <Mono>media_id</Mono> must be one of the tenant&apos;s{' '}
        <Mono>media_items</Mono> pictures (422 code picture), and the stored <Mono>url</Mono> is the library&apos;s,
        whatever address was sent. A kind change runs <Mono>layoutForKind()</Mono>. <Mono>designView()</Mono> returns
        the layout normalised, with each picture&apos;s address read again from <Mono>media_items</Mono> by its id (
        <Mono>libraryPictures()</Mono>, one query for <Mono>loadDesigns()</Mono> and <Mono>loadDesign()</Mono>): a
        file replaced by the library&apos;s editor (<Mono>POST /api/media/items/:id/replace</Mono>, same id, new
        address) shows its new address, and a picture deleted from the library is left off the card and counted in{' '}
        <Mono>missing_pictures</Mono>, so the design as loaded always saves. Media uploads (
        <Mono>routes/media.js</Mono>) take vouchers manage as well as website, menus, screens or pos_setup.{' '}
        <Mono>brand()</Mono> gives the designer the group&apos;s name (the Brand name by the names rule,{' '}
        <Mono>loadBusinessNames()</Mono> of <Mono>services/businessNamesSvc.js</Mono>: Brand name, else the Account
        name), <Mono>tenant_site.logo_url</Mono>,{' '}
        <Mono>brandColours()</Mono> (<Mono>themeColours.js</Mono>), the website&apos;s heading and body fonts when{' '}
        <Mono>shared/fonts.js</Mono> has them, the settings&apos; terms, and <Mono>names</Mono> (the rule&apos;s brand,
        legal, values and newsletter). The emails, the voucher&apos;s page and title and the stand-alone{' '}
        <Mono>/vouchers</Mono> page take the name from it. The print files carry it in the card&apos;s context
        (<Mono>cardSite()</Mono>), but the card never draws it: <Mono>shared/voucherLayout.js</Mono> has no brand
        placeholder and its only brand block is the logo.
      </P>
      <P>
        Admin: <Mono>pages/VoucherDesigner.jsx</Mono> (<Mono>/vouchers/designs/:id</Mono>, lazy in{' '}
        <Mono>routes/vouchers.jsx</Mono>; no menu record, opened from a design&apos;s The card): the menu print
        designer&apos;s pointer drag on the snap grid (<Mono>colAtMm()</Mono> / <Mono>rowAtMm()</Mono>,{' '}
        <Mono>clampToGrid()</Mono>), one face at a time drawn with its bleed (the trim dashed, the margin dotted),
        a 32 px corner handle (drawn beside the selected block in the content area, not inside it, since{' '}
        <Mono>.vl-block</Mono> hides what overflows) and 48 px steppers, keyboard nudges. Every change goes through{' '}
        <Mono>mutate()</Mono>, which does nothing without Gift vouchers manage, and the handle is drawn only for a
        manager. Add a back uses <Mono>standardBack()</Mono>. <Mono>components/vouchers/CardDesignerParts.jsx</Mono>{' '}
        (tray, block inspector, face panel with <Mono>MediaLibraryModal</Mono> taking the row as its second argument,
        Page setup, Preview, sample amounts) and <Mono>CardFace.jsx</Mono> (<Mono>CardFace</Mono>,{' '}
        <Mono>CardPreview</Mono>, <Mono>useCardStyles()</Mono>, <Mono>useCardFonts()</Mono>,{' '}
        <Mono>useVoucherBrand()</Mono>). Save sends the whole design (name, kind, status and product as loaded, with
        the card) to <Mono>PUT /designs/:designId</Mono>. The designer&apos;s Back (The design) goes to{' '}
        <Mono>/vouchers?tab=designs&amp;design=&lt;id&gt;</Mono> and its not-found link to{' '}
        <Mono>/vouchers?tab=designs</Mono>; the page&apos;s <Mono>closeDesign()</Mono> sets{' '}
        <Mono>tab=designs</Mono> too, so closing or deleting a design reached back from the designer lands
        on the Designs list. In <Mono>DesignEditor.jsx</Mono> The card (<Mono>TheCard</Mono>) sits between two{' '}
        <Mono>ReadOnlyFieldset</Mono>s, not inside one: a disabled fieldset disables every button in it, and
        Look at the card must stay live for View. The face panel&apos;s Take the back off is drawn only for a manager,
        as Add a back is.
      </P>
      <P>
        Step D1 (no migration; the layout is jsonb on the design), the value&apos;s text size and the QR&apos;s
        background. The text size was always stored (<Mono>opts.size_pt</Mono>, 5 to 96 pt in half points) and drawn
        by every renderer; what failed the owner was the box: the standard value block is 12 mm high (6 rows of 2 mm),
        so above about 28 pt the value was cut off by <Mono>.vl-block</Mono>&apos;s <Mono>overflow: hidden</Mono>, and
        the designer&apos;s red line never showed it, since <Mono>DesignBlock</Mono> measured only when its words or
        box changed, not its size. Now:
      </P>
      <DataTable
        head={['Part', 'What it is']}
        rows={[
          ['TEXT_SIZES_PT, standardSizePt(type), blockSizePt(block)', 'The sizes the designer lists (5 to SIZE_PT_MAX, 96; the list stopped at 72), a type\'s standard size (the value 24, what it buys 14) and the size a block is drawn at, the one blockStyle() uses.'],
          ['cardAmounts(design)', 'Every amount a value can show, highest first: each fixed amount, an open amount\'s maximum and, when that is whole pounds, the penny under it (£199.99 under £200, the widest a guest can type), an item design\'s price, else SAMPLE_PENCE. [{ pence, words, from }], from amount | open_max | open_pence | price | stand_in, worded by CARD_AMOUNT_WORDS.'],
          ['fitTexts(block, ctx, amounts)', 'What the fit check measures for a block (D1 review fixes): for a value or a text block with {value}, every cardAmounts() amount as renderBlockInner() draws it on a proof, highest first, each with its words and from; then the sample unless it is one of them. Any other block with words: its sample. A picture, the QR or a line: none.'],
          ['blockFit(block, texts, g, measure, { search, others })', 'The fit check, answered from the measure alone (D1 review fixes; the first D1 cut it from a ratio, and the square root it took for wrapped words offered sizes still cut, or smaller than needed). measure(html, { pt, w, h, one_line }) answers { across, down, width, height } for the words at pt in the block w x h grid squares. ok when every text fits; else words and from (the amount furthest over, one that runs off the side first among equals), one_line (a value), across (D1 second fixes: those words run off the side; false when they are only too tall, which FitNote words as too tall for the block, not off one line), need { w, h }, covers and can, and fit_pt (the largest TEXT_SIZES_PT size below the block\'s at which every text fits the block as it is, measured size by size). need is the smallest block that holds every text (D1 second fixes; the review fixes grew it across only for words that ran off the side, so words that wrap onto too many lines said the card had no room where a wider block fitted): every width from the block\'s own to the grid\'s columns, skipping one where words still run off the side, each with the fewest rows from the block\'s own (a first guess from the measured height, settled by measuring a square either way). Each is judged where fitBlock() puts it (clampToGrid(): at the block\'s place, moved back onto the card if it would run off) against others, the face\'s other blocks in grid squares, a panel too (D1 third fixes: the fewest squares alone made an item card saved with What it buys 8 x 6 into 9 x 6, one column under the QR, where 8 x 7 covers nothing): first one that covers none of them, then the fewest squares, then one that keeps the block\'s place (x + w and y + h on the card), then the narrower. Only when no block that covers nothing holds the words is one that covers others given, with covers true. A taller block at a width only covers more (its place is clamped up, never across), so the fewest rows per width is the one judged, and a width whose block at the block\'s own rows already covers another can\'t cover nothing. The loop stops once a wider block can\'t be fewer squares (w x the block\'s rows over the best) and the best covers nothing; while it covers, it goes on only to widths that may cover nothing, unmeasured otherwise. A value cut only at the bottom keeps its columns, as one line is never fewer squares wider. need null, covers false and can false when no block on the card holds them. search false (a block being dragged): ok, words, from, one_line and across only. A scratch-off panel is left out of others, and a panel growing covers nothing (D1 follow-ups), as the overlap outline and qrContrast() leave panels out.'],
          ['DesignBlock (VoucherDesigner.jsx)', 'Runs fitTexts() and blockFit() on every change of its style (size, font, weight), words or box, and (D1 third fixes) of its own place or another block\'s, with others the face\'s blocks as the layout holds them (CardCanvas passes f.blocks; a block being dragged counts at its old place until it lands, so the other blocks aren\'t measured again on every step of a drag; its own place counts only while it searches, not while it is dragged), with a measure of its own hidden copy of the block (the same classes, its box set to w x h squares by blockBox(), its font size to pt, the red line\'s own 1 px test). A value is measured on one line (white-space nowrap), and then as the card draws it, with wrapping: a line a fraction of a pixel wider than the box passes the 1 px test but splits there, so it counts as across. It reports onFit(id, fit); the designer keeps them in fits. The red line (vd-cut) follows it.'],
          ['TextSize, FitNote (CardDesignerParts.jsx)', 'The size control: smaller, the list (24 pt (standard) and every size), bigger, all writing opts.size_pt. The value and what it buys have it as the inspector\'s first section and, with nothing selected, at the top of the face panel (with Change its font, colour and place, which selects it); other blocks in Look. FitNote words what doesn\'t fit (a value: off one line when across, too tall for the block when not; D1 second fixes) and offers Use N pt, which fits (the largest that does), and Make the block fit (fitBlock(): the block set to need, never smaller, clamped to the card, which moves a block that would run off it). It says the bigger block covers others on the card, which then show the orange outline, only when blockFit()\'s covers is true (D1 third fixes; it said a bigger block can cover others under every Make the block fit).'],
          ['The selection outline (VoucherDesigner.jsx CardCanvas)', 'D1 second fixes: the selected block keeps its place in the drawing order, as renderFaceHtml() prints it (.vd-sel no longer raises it, z-index 5, over a picture drawn after a see-through QR while the inspector said the code was covered). Its blue outline is a box of its own (vd-sel-box, data-testid vd-sel-outline, z-index 5) over the card at blockBox(), for View too, which takes the press that moves the selected block (onBlockPointerDown), so a block under another can still be dragged by its outline; the corner handle (z-index 6) comes after it, for a manager only. A block being dragged is still drawn on top while it moves (vd-dragging).'],
          ['ColourPicker size="touch" (components/ColourPicker.jsx, website)', 'D1 second fixes: every colour choice in CardDesignerParts.jsx (a block\'s Colour, the line\'s, the QR\'s Colour and Background, the face\'s background, Page setup\'s two) takes size="touch": 48 px swatches (Swatch and ClearSwatch size touch), a 48 px custom colour box, a 48 px code box and Reset. Without it the picker is the compact one every other page was laid out with (36 px swatches, a 44 x 40 box).'],
          ['QR_CLEAR, qrLight(opts), qrDark(opts)', 'A QR block\'s opts.background: \'#rrggbb\' or \'transparent\' (QR_CLEAR, the word the office\'s ColourPicker stores for See-through); unset is white, so every earlier card looks the same. normaliseOpts() keeps it on a qr block only; optsProblems() refuses anything else, in words. renderBlockInner() passes qrLight() as qrSvg()\'s light.'],
          ['qrSvg(text, { light }) (shared/qr.js, till)', 'light \'none\', \'transparent\' or empty draws no background rect: the code\'s path alone, its margin (2 modules on a card) still in the viewBox. The default stays #ffffff for every other caller.'],
          ['qrContrast(block, face), contrastRatio(a, b), QR_MIN_CONTRAST', 'Whether a QR scans, for the inspector\'s warnings (never a save refusal): the code against its own background or, for transparent, the face\'s colour (WCAG ratio, 4.5 to 1 or more), a light code on a darker background (inverted), a picture behind a see-through code (the face\'s, or an image or logo block before it in face.blocks: can\'t be judged), covered (a block after it, which renderFaceHtml() draws over it whatever its background, or words or a line before a see-through code, which show through it; a block before a code with its own square is hidden by it; a panel never counts). Blocks are drawn in array order and the designer adds and duplicates at the end (D1 review fixes: order was ignored, so a logo added over a see-through code read as a picture behind it). { dark, behind, ratio, problems [{ code, words }] }.'],
        ]}
      />
      <P>
        Step D2 (no migration; the layout is jsonb on the design), a picture&apos;s transparency, from the owner&apos;s
        &ldquo;card designer - need image transparency&rdquo; (1 Dec 2026). Two readings, both covered. A picture&apos;s
        own see-through parts (a PNG, WebP, GIF or SVG with an alpha channel) were already kept by every renderer: D2
        found no place that flattens them (the designer&apos;s canvas, the design editor&apos;s preview, the print page,
        the voucher PDF on A4 and A6, the print shop&apos;s PDF and A4 sheets rasterised with pdftoppm, the guest&apos;s
        page, its print page, the shop&apos;s live face; <Mono>sizedPicture()</Mono> makes a PNG of any picture with an
        alpha channel; the Media library stores an upload&apos;s bytes as they came and its editor writes a PNG or WebP
        back as one). What was missing: a way to fade a picture, and a word that a JPG can&apos;t be see-through (its
        white showed as a box, the likeliest cause of the owner&apos;s note). Voucher emails don&apos;t draw the card
        (the brand&apos;s logo in the header is the hosted file as uploaded).
      </P>
      <DataTable
        head={['Part', 'What it is']}
        rows={[
          ['opts.opacity, background.opacity', 'How solid a picture is drawn: on an image or logo block, and on a face\'s background picture. A whole percent, OPACITY_MIN 10 to OPACITY_MAX 100; unset (or 100) is solid and stores nothing, so every card saved before D2 is drawn and stored as it was. The designer offers it as Transparency, None to 90% (TRANSPARENCY_STEPS, 10 at a time): transparencyOf(opacity) = 100 - opacity, opacityFor(transparency) the opacity to store (undefined for None).'],
          ['pictureOpacity(v)', 'The opacity to draw and keep: a number rounded and clamped to 10..100, null when solid or not a number. normaliseOpts() keeps it on image and logo blocks only (PICTURE_TYPES), normaliseFace() on the background only when below 100 (the background object keeps its three keys otherwise). mapPictures() and layoutForKind() keep it.'],
          ['layoutProblems()', 'Refuses what the normaliser would change, in the designer\'s words: "Front: the Picture block: its transparency is None to 90% (opacity a whole number from 10 to 100)", the same for the Logo block and "Front: the background picture\'s transparency is ...", and "the Text block: only a picture or the logo takes a transparency" for any other block. The designs route answers 422 code layout with the first.'],
          ['imgHtml(), backgroundHtml()', 'Draw it: the img\'s inline style gains opacity:0.4 (nothing when solid), so the designer\'s canvas (renderBlockInner(), backgroundHtml()), CardFace, the print files, the guest\'s page and the shop (renderFaceHtml()) all follow. In a PDF the style stays on the img whose picture comes from the content: url() rule; Chrome\'s PDF keeps it (rasterised: the colours are the picture and the card\'s colour mixed by the opacity, within a step).'],
          ['Transparency (CardDesignerParts.jsx)', 'Less see-through, the list (None (solid), 10% to 90%, and a value saved through the API that is off the list), More see-through: 48 px, as TextSize. In the inspector\'s Picture / Logo section (opts.opacity) and in the face panel under the background picture (background.opacity; No picture clears it). The face panel\'s thumbnail is drawn over the card\'s colour at that strength.'],
          ['JpgNote (CardDesignerParts.jsx)', 'Said under a picture, the logo or a face\'s background picture whose address ends .jpg or .jpeg (the Media library names a JPG upload so), only where its own background shows as a box (D2 review fixes: D2 said it under every JPG, a photo that fills the card too): pictureBox() decides. Its pixels are read once per address from a copy on a canvas the size edgeReadSize() gives (160 px on the longer side, at least 64 on the shorter, at most 1024 across: a tight wide wordmark read at 160 x 16 smeared its letters into its edge, D2 follow-ups) (an Image with crossOrigin anonymous, as the Media library\'s editor reads one; a host that refuses gets the "if it has a plain background" words). The ways out it gives: a PNG with a see-through background, or the card in the picture\'s own background colour (shown as a swatch and its code); never Transparency, which only makes the box fainter. The logo\'s address comes from GET /api/vouchers/brand (BlockInspector logoUrl).'],
          ['pictureBox({ url, where, fit, behind, edge })', 'D2 review fixes, shared/voucherLayout.js: null (no note) or { sure, edge, behind }. A JPG only (isJpgUrl()); never a background that fills the card (fit cover: backgroundHtml() draws it over the sheet and its bleed); edge left out or null (not read) says a box may show; else a box only when the edge is one plain colour (\'#rrggbb\') and what is behind it isn\'t within SAME_COLOUR (6) of it on every channel. \'mixed\' (a photo to its edges) and \'clear\' (see-through) never.'],
          ['pictureEdge(pixels, crop), pictureCrop(picture, box, fit, align)', 'The outermost pixels of the part a box shows: all of the picture for Fit inside, for Fill and crop the band object-fit cover keeps (left, centred or right as the block is aligned, always centred top to bottom). More than a quarter see-through (alpha under EDGE_SOLID 250) is \'clear\'; three quarters (EDGE_PLAIN) within EDGE_NEAR (24) of each channel\'s middle value is that plain colour; else \'mixed\'.'],
          ['pictureBehind(face, block)', 'What a picture sits on: for the face\'s background picture its colour; for a block, \'picture\' when the face has a background picture or a picture or logo block before it overlaps it (the drawing order, as qrContrast() reads it through blocksAround()), else the face\'s colour.'],
        ]}
      />
      <P>
        Tests: <Mono>shared/test/voucherLayout.test.mjs</Mono> (the size list, <Mono>cardAmounts()</Mono>, the
        background saved, refused and drawn by each renderer, <Mono>qrContrast()</Mono> by drawing order,{' '}
        <Mono>fitTexts()</Mono>, and <Mono>blockFit()</Mono> against a stand-in measure, its answers matched with
        every size and block worked out the long way; from the D1 second fixes wider blocks for words that wrap,
        the tie that keeps a block&apos;s place, <Mono>across</Mono>, and the standard item card holding a two-line
        item at 14 pt with nothing on either standard card overlapping; from the D1 third fixes a block that covers
        nothing first, the old 8 x 6 item card made 8 x 7, the standard value at 36 to 96 pt never under the QR, a
        block judged where it lands, and the old standard item card standard on a kind change),{' '}
        <Mono>shared/test/qr.test.mjs</Mono>{' '}
        (no rect for none or transparent) and <Mono>api/test/vouchers-designer.test.mjs</Mono> (a card with a
        transparent and a coloured QR background and a 96 pt value saved whole, a bad background and 97 pt refused).
        D2: the transparency normalised, refused in words and drawn by every renderer (the shared tests); saved whole
        through the designs route, kept through a copy and a replaced picture, and refused in words
        (<Mono>vouchers-designer.test.mjs</Mono>); a see-through PNG, palette PNG, WebP and GIF made the size they
        print at as PNGs whose see-through corner and solid middle are read pixel by pixel in the print page, the
        voucher PDF, the print shop&apos;s PDF and the A4 sheets, drawn at their transparency
        (<Mono>vouchers-print.test.mjs</Mono>). D2 review fixes: <Mono>pictureBox()</Mono> never for a background
        that fills the card, a white edge on a white card and a photo to its edges no box, a plain edge on another
        colour or over a picture a box, an unread picture &ldquo;may&rdquo;; <Mono>pictureEdge()</Mono> on plain,
        noisy, photo and see-through pixels and where Fill and crop crops them; <Mono>pictureBehind()</Mono> by the
        drawing order (the shared tests); the note in the designer at 1280 and 1015 px for each case, after a change of
        fit or card colour, and for a logo on a host that refuses its pixels (a browser check).
      </P>

      <H3>Voucher routes</H3>
      <DataTable
        head={['Route', 'Level', 'What it does']}
        rows={[
          ['GET /api/vouchers/settings', 'view', 'The settings, the site address ({ slug } or null), accounts_open, programme_on; from business names settingsWords(): names (brand, legal, values, newsletter: the hint, Buyers see and the newsletter line), privacy_url (the page the shop links: privacyPagePath() of services/businessNamesSvc.js, the live site\'s, or null) and sender ({ name, source own | venue | brand | account | none, venue, line }: what an empty From name uses, senderFallback()).'],
          ['PUT /api/vouchers/settings', 'manage', '{ enabled, settings }, whole; the same reply. enabled needs a tenant_site row with a subdomain (422 code site). voucherSettingsProblems() refuses, 422 with the first problem\'s words, code its box and problems [{ field, words }]: a reply address that isn\'t an email (reply_to), a box over SETTINGS_MAX (terms_text 2000, tender_label 30, site_title 80, site_intro 500, from_name 80, reply_to 200, consent_text 600) and a misspelt name placeholder in consent_text (wordingProblems() of shared/businessNames.js). Never stored empty or cut. Sets loyalty_programmes.accounts_open to enabled && settings.accounts (setAccountsOpen()).'],
          ['GET /api/vouchers/catalog', 'view', 'Dishes and sections (the DishPicker shape), active venues, active order types.'],
          ['GET /api/vouchers/brand', 'view', 'The card designer\'s brand (V3): { name, logo_url, colours (brandColours()), fonts { heading, body } (null when shared/fonts.js lacks them), card_look (the brand as a card\'s colours and fonts, voucherLookFromKit() in shared/themeKit.js, null when none is set: what Use the brand puts on a card, and what a design posted without a layout starts in, through withCardLook()), terms, names { brand, legal, values, newsletter } (loadBusinessNames(), business names) }.'],
          ['GET /api/vouchers/designs', 'view', 'Every design in order, each with problems (what stops it going on sale), its voucher count and missing_pictures (pictures on its card deleted from the Media library, left off).'],
          ['POST /api/vouchers/designs', 'manage', '{ name, kind, status?, product?, layout? }: a new design, last.'],
          ['GET /api/vouchers/designs/:designId', 'view', 'One design.'],
          ['PUT /api/vouchers/designs/:designId', 'manage', 'The whole design; product and layout required. The layout is refused by layoutProblems() (422 code layout) and its pictures must be the tenant\'s (422 code picture). A kind change gives the card the new kind\'s headline block (layoutForKind()).'],
          ['POST /api/vouchers/designs/:designId/copy', 'manage', 'A draft copy, last.'],
          ['PUT /api/vouchers/designs/order', 'manage', '{ ids }: every design once, in the new order (422 otherwise).'],
          ['DELETE /api/vouchers/designs/:designId', 'manage', 'Only while it has no vouchers.'],
        ]}
      />
      <H3>Print files and printed card batches (step V4)</H3>
      <P>
        Migration 328. <Mono>voucherSvc.makeCards()</Mono> is the one maker of inactive cards (
        <Mono>issueVoucher()</Mono> stays the only place a voucher becomes active): one sequence update for a run of
        voucher numbers, <Mono>makeCodes(tx, tenantId, n)</Mono> (the one code maker, one look-up for the lot;{' '}
        <Mono>newCode()</Mono> is one of them), and rows of form card, status inactive, face value 0 or the
        batch&apos;s value, balance 0, no history and no rules (the design&apos;s are taken at the sale), inserted 250
        at a time. <Mono>makeBatch()</Mono> checks the design with <Mono>batchProblem()</Mono> of{' '}
        <Mono>shared/vouchers.js</Mono> (not retired, sold and spent at the till, 422 code design; a fixed value one the
        design sells for, never on an item design, 422 code value_pence). <Mono>cancelBatch()</Mono> locks the batch,
        then every card not sold yet, inactive or pending (on a till&apos;s sale not paid yet, V6), so a sale reserved
        while the cancel waits for a card&apos;s lock is caught too; a pending card&apos;s reserved sale is taken off
        with <Mono>releaseIssueRow()</Mono> (release reason &ldquo;The card&apos;s batch was cancelled in the
        office&rdquo;) before each card gets history cancel of nothing, source batch, status cancelled through{' '}
        <Mono>addHistory()</Mono> (wave 3 merge fixes); sold cards stay. A batch&apos;s <Mono>cards.unsold</Mono> counts
        inactive and pending cards, so its three counts add up to the batch. With neither q nor status,{' '}
        <Mono>searchVouchers()</Mono> leaves printed cards never
        sold (a batch_id and no activated_at: inactive, or cancelled with their batch) out of the Vouchers list, and
        from the website steps&apos; merge fixes every voucher cancelled before it was sold (status{' '}
        <Mono>never_sold</Mono> lists those; <Mono>cancelled</Mono> lists vouchers that were sold).
      </P>
      <P>
        <Mono>api/src/services/voucherPrint.js</Mono>: <Mono>printHtml(layout, {'{ paper, pdf, cards, pictures, fontsCss, title, notes, label }'})</Mono>{' '}
        draws every face with <Mono>renderFaceHtml()</Mono> and places it with <Mono>shared/voucherLayout.js</Mono>&apos;s
        paper: <Mono>voucherPage()</Mono> (a4 | a6: one voucher, turned as the card is, centred, made smaller only when it
        doesn&apos;t fit, crop marks), <Mono>sheetFor()</Mono> (sheet: A4 with 2 x 5 cards for the standard card,
        no bleed, crop marks from <Mono>cropMarks()</Mono> on the fronts, the backs on the next page with{' '}
        <Mono>backCell()</Mono>&apos;s columns turned) and shop (a first page of print notes on a named A4 page, then one
        face a page at trim plus 3 mm bleed). The page fetches nothing: a Content-Security-Policy of default-src none,
        styles inline, img-src and font-src data. A browser&apos;s print has page boxes of 100vw x 100vh with the paper
        shifted back by half the difference (as <Mono>menu_print_designed.eta</Mono>); a server PDF has exact page sizes.
        In a PDF each picture is put in once: every place it is drawn names a see-through dot and a CSS rule{' '}
        <Mono>img[data-vp=&quot;n&quot;]</Mono> shows the picture with <Mono>content: url()</Mono>, which the
        server&apos;s Chrome draws. <Mono>fontsAsData()</Mono> fetches the card&apos;s Google Fonts (latin and
        latin-ext), rebuilds each @font-face with its file as data, and keeps the result in{' '}
        <Mono>PRIVATE_DIR/cache/fonts</Mono> and in memory; on a failure the card prints in system fonts (tried again
        after 10 minutes). <Mono>mediaRowsFor()</Mono> and <Mono>picturesAsData()</Mono> read the card&apos;s pictures
        (by <Mono>media_id</Mono>) and the logo (by <Mono>tenant_site.logo_url</Mono>) from the tenant&apos;s{' '}
        <Mono>media_items</Mono> with <Mono>printDesignSvc.mediaBytes()</Mono>, and make each the size it prints at
        with sharp (V4 review fixes): <Mono>pictureBoxes()</Mono> of <Mono>shared/voucherLayout.js</Mono> gives the
        largest box each picture is drawn in on the layout as printed (<Mono>printLayout()</Mono>: a print shop&apos;s
        with 3 mm of bleed) and how often a card draws it; <Mono>pictureTargets()</Mono> turns that into pixels at
        300 dpi, all smaller together when a file would draw more than <Mono>PRINT_PIXELS</Mono> (100 million: the
        server&apos;s Chrome takes about 0.08 s a million, so a part of 100 cards stays well inside its 30 seconds);
        the picture is turned by its EXIF tag, then made just big enough to cover that, a JPEG (a PNG with see-through
        parts: sharp&apos;s <Mono>hasAlpha</Mono> is true for an RGBA, grey and alpha, palette with tRNS or 16-bit PNG, a
        WebP and a GIF alike, and the resize keeps the alpha channel, so a see-through part stays see-through in every
        print file; D2 rasterised the real PDFs to check, and <Mono>vouchers-print.test.mjs</Mono> reads the pixels). A picture the card doesn&apos;t draw isn&apos;t read; one already small enough, an SVG, or any without
        sharp goes in as uploaded. The 7 MB cap on pictures in all (422 code pictures) is for PDFs only.{' '}
        <Mono>printFile()</Mono> makes the file
        outside the transaction: html, a PDF through <Mono>pdfBrowser.htmlToPdf()</Mono> (refused first with 422 code
        no_pdf when the server has no browser, and 422 too_big over 11.5 MB), or the CSV (<Mono>batchCsv()</Mono>:
        number, formatted code, QR text, value; every cell quoted, safeText() of <Mono>shared/reports/format.js</Mono>,
        a byte order mark). One voucher&apos;s context is <Mono>contextFor()</Mono> with its code unsealed; a
        batch&apos;s cards are drawn as made (status inactive, the batch&apos;s <Mono>value_pence</Mono>, no names or
        expiry), whatever has happened to them since. A card given a new code after its sale (a reissue in its
        history) is left out of every file, and the print shop&apos;s notes name it: the code it was made with is gone,
        and its new one must never reach a print shop.
      </P>
      <DataTable
        head={['Route', 'Level', 'What it does']}
        rows={[
          ['GET /api/vouchers/:voucherId/print', 'manage', '?paper=a4|a6&format=html|pdf. Sold and not cancelled (actionProblem() print: 409; a card not sold yet is printed by its batch). The print page (text/html, no-store, its own CSP) or a PDF (attachment gift-voucher-<number>.pdf; 422 code no_pdf with no browser). History printed, note "A4, print page" or "A6, PDF", after the file is made.'],
          ['GET /api/vouchers/batches', 'view', 'Every batch, newest first: cards { unsold (inactive or on a till\'s sale not paid yet), sold, cancelled }, parts, downloads. No codes.'],
          ['POST /api/vouchers/batches', 'manage', '{ design_id, name, count 1-1000, value_pence | null }: 201, the batch as GET /batches/:batchId.'],
          ['GET /api/vouchers/batches/:batchId', 'view', 'The batch with its cards in number order (listView, the last 4 only), files [{ part, from_no, to_no, count }], panel_notes, has_back.'],
          ['POST /api/vouchers/batches/:batchId/cancel', 'manage + owner/admin', '{ reason, confirm: \'CANCEL\' }: the unsold cards cancelled, a card on a till\'s sale too (its reserved sale taken off); cancelled_cards; 409 when cancelled already.'],
          ['GET /api/vouchers/batches/:batchId/print', 'manage + owner/admin', '?format=pdf|sheet|csv&part=1-10 (parts of 100; the CSV is every card). 409 for a cancelled batch, 422 code part for a part it hasn\'t got. Each download added to downloads.'],
        ]}
      />
      <P>
        Admin: the Printed cards tab (<Mono>components/vouchers/BatchesTab.jsx</Mono>, <Mono>?tab=batches</Mono>,{' '}
        <Mono>?batch=&lt;id&gt;</Mono>; a card opens the voucher drawer on the same tab): the list, Make a batch, a
        batch&apos;s counts, files with the warning and the downloads (still listed once the batch is cancelled), its
        cards (All, Not sold, Sold), cancel with the typed word. Make a batch keeps Make off with Printed on the card
        and no value picked (the API reads a null value as set at the sale). The drawer refreshes a card&apos;s batch
        (<Mono>[&apos;vouchers&apos;, &apos;batch&apos;, id]</Mono> and the list) after each action. The drawer&apos;s Print (A4 or A6) fetches the print page with <Mono>api.blob()</Mono> and prints
        it from a hidden frame (<Mono>srcdoc</Mono>, after its fonts are ready), or downloads the PDF; a printed card
        shows its batch. Tests: <Mono>api/test/vouchers-print.test.mjs</Mono> (with a stand-in browser and a
        stand-in Google Fonts; a phone photo sized and turned upright, a reissued card left out), the batch rules in <Mono>shared/test/vouchers.test.mjs</Mono> and the paper in{' '}
        <Mono>shared/test/voucherLayout.test.mjs</Mono> (an A4 sheet of 10 cards fits the print grid without bleed).
      </P>

      <H3>The voucher record (step V2)</H3>
      <P>
        No migration. <Mono>voucherSvc.addHistory(tx, voucher, row)</Mono> is the only place a balance changes: it
        locks the voucher, inserts the history row (<Mono>ON CONFLICT DO NOTHING</Mono>: a source that already moved
        the voucher changes nothing and returns history null), then writes the balance, uses and status together.
        Value kinds move <Mono>amount_pence</Mono> and <Mono>uses</Mono>; notes move nothing. Without a status of its
        own, a voucher with nothing left becomes used, and a used one given value is active again; ending stamps{' '}
        <Mono>ended_at</Mono>. Rows are stamped with <Mono>clock_timestamp()</Mono> so two in one transaction keep
        their order. <Mono>issueVoucher()</Mono> is the only place a voucher becomes active: a new code, the next
        number, <Mono>rulesAtIssue()</Mono>, <Mono>expiryFor()</Mono> on the selling venue&apos;s calendar (Head
        office: the home venue, <Mono>homeVenue()</Mono>, the default widget venue or the first active one), the
        people (emails hashed with loyalty&apos;s <Mono>emailHash()</Mono>, hinted <Mono>s***@domain</Mono> and
        sealed), then history issue. <Mono>findByCode()</Mono> looks a code up by its hash; routes never send a raw
        row, only <Mono>voucherView()</Mono>, <Mono>listView()</Mono> and <Mono>saleView()</Mono> (the code&apos;s last
        4, email hints).
      </P>
      <P>
        Office issue (<Mono>officeIssue()</Mono>, D20): Vouchers on (409 off), the design on sale (409
        not_on_sale) and sold from the office (409 not_office), the amount by <Mono>saleAmountProblem()</Mono> (422
        amount), an item design&apos;s VAT worked out again by <Mono>itemVat()</Mono> and refused when it differs
        from the saved rate (409 vat_changed), a recipient only for one voucher. A <Mono>voucher_sales</Mono> row on
        channel office, status paid, with <Mono>paid_by</Mono>, <Mono>reference</Mono>, the buyer and the VAT of SPV
        vouchers; each voucher&apos;s history issue has source sale. The reply carries the codes, formatted, once.
      </P>
      <P>
        The rules for the office&apos;s actions are in <Mono>shared/vouchers.js</Mono>, for the API&apos;s refusals
        and the drawer&apos;s buttons alike: <Mono>actionProblem(v, action)</Mono> (409 when a status doesn&apos;t
        allow it), <Mono>extendProblem()</Mono>, <Mono>adjustProblem()</Mono> and <Mono>adjustSplit()</Mono> (a
        minus past the balance takes the balance as history adjust and records the rest as history shortfall with{' '}
        <Mono>lost_pence</Mono>; an item voucher only as its whole value taken off), <Mono>dayEnd()</Mono> (an
        extended voucher&apos;s <Mono>expires_at</Mono> is the last second of the chosen day on its venue&apos;s
        calendar), <Mono>monthWindow()</Mono>. <Mono>lapsedValue(history)</Mono> is a running tally in history order: each expire row
        adds what it took, each reinstate takes off what it gave back (never below 0), so a credit that lands on an
        expired voucher and its expire again (<Mono>creditVoucher()</Mono>) adds to what lapsed rather than starting
        again. Extend on an expired voucher writes history reinstate of that. A minus
        adjust on an expired voucher comes out of it first (<Mono>adjustSplit(v, amount, {'{ lapsed }'})</Mono>:
        history reinstate of that much, then the adjust, shortfall only past it), so a spend found later is neither
        lost as well as expired nor given back by a later extend, in either order. A plus adjust is refused on a
        voucher past its <Mono>expires_at</Mono> whatever its status; extend allows a used voucher once past it, so
        the correction can follow. An adjust naming <Mono>payment_id</Mono> settles a{' '}
        <Mono>pos_payments</Mono> row of the tenant&apos;s, tender voucher (Other voucher), not voided, once across
        every voucher (an advisory lock per payment, source payment, 409 payment_used), for its amount by default.
        Reissue writes a new code hash, hint and sealed copy and a new <Mono>page_token_hash</Mono> (V5); the new
        code is emailed to the holder on file while an email can go (<Mono>reissueRole()</Mono> of{' '}
        <Mono>shared/vouchers.js</Mono>: none for an expired voucher, whose email the job would give up), else it is
        returned once (wave 3 merge fixes).
      </P>
      <P>
        <Mono>forgetVoucherPerson(tx, tenantId, {'{ role, email_hash, account_id, voucher_id }'})</Mono> clears one
        person&apos;s own fields (buyer: name, from name, email, buyer account and the message, and their{' '}
        <Mono>voucher_sales</Mono> buyer fields and consent; recipient: name, email and the message) on the vouchers
        matching them: the voucher named, the role&apos;s email hash being the person&apos;s (the one given, and their
        account&apos;s own email), and for the buyer <Mono>buyer_account_id</Mono> (for the buyer, also every voucher of
        their purchases: the sales of those vouchers and those naming them). It clears every note in those
        vouchers&apos; history but the forgotten rows&apos; own words, whatever the row&apos;s source, and{' '}
        <Mono>cancel_reason</Mono>, and writes history forgotten. For the recipient it detaches{' '}
        <Mono>holder_account_id</Mono> where it is the account given, and on the vouchers cleared where the holding
        account&apos;s email is the person&apos;s (W3 review fixes): a voucher the account added with someone else&apos;s
        email only comes off it, with that person&apos;s details kept, and an account that added the person&apos;s voucher
        from another email keeps it. The office&apos;s forget runs it for the role on that voucher and, by the
        person&apos;s email and account, in both roles; the recipient&apos;s account there is the holding account only
        when <Mono>holderAccountIsOwn()</Mono> (its email is the holder&apos;s, or it bought the voucher for itself). A
        buyer and recipient with one email, or a buyer&apos;s account holding the voucher as its own, are one person,
        which <Mono>voucherView()</Mono>&apos;s <Mono>same_person</Mono> tells the drawer. Customers &gt; Anonymise
        (<Mono>routes/customers.js</Mono>) runs it for both roles by the hashes of the customer&apos;s own and linked
        booking and order emails.
      </P>
      <P>
        <Mono>liabilityAt(tx, tenantId, at, by)</Mono> is the one balance function: each voucher&apos;s history summed
        to <Mono>at</Mono>, those with value left; gross, the SPV VAT already paid (<Mono>vatIncluded()</Mono> of{' '}
        <Mono>shared/orderPricing.js</Mono> at the voucher&apos;s rate) and net, in total and by design, kind, channel
        or selling venue (Head office for none). <Mono>summary()</Mono> counts outstanding from the vouchers&apos;
        own balances, so the two reconcile (tested); sold and redeemed are the home venue&apos;s calendar month.
      </P>
      <DataTable
        head={['Route', 'Level', 'What it does']}
        rows={[
          ['GET /api/vouchers', 'view', '{ rows, more }: q (number, last 4, name, whole email by hash; a code, whole or mistyped, is searched by its last 4: searchText()), status (the state), design, kind, form, channel, venue (or head_office), expiring (days), limit, offset. Newest first; one issue\'s vouchers by number.'],
          ['GET /api/vouchers/summary', 'view', 'outstanding { count, gross, spv_vat, net }, sold and redeemed this month, expiring in 30 days, counts by status.'],
          ['GET /api/vouchers/sales, /sales/:saleId', 'view', 'Office (and from W1 website) purchases, a page at a time; one with its vouchers.'],
          ['GET /api/vouchers/other-payments', 'view', 'The tills\' Other voucher payments of the last 60 days (days=) no adjust has settled; test sales left out.'],
          ['GET /api/vouchers/:voucherId', 'view', 'voucherView with its sale.'],
          ['GET /api/vouchers/:voucherId/history', 'view', 'Oldest first, balance_after and uses_after on each row.'],
          ['POST /api/vouchers/issue', 'manage + owner/admin', '{ design_id, amount_pence, count 1-50, paid_by, reference, buyer, recipient, from_name, message }: 201 { sale, vouchers } with the codes once.'],
          ['POST /api/vouchers/:voucherId/extend', 'manage', '{ expires_on, reason }.'],
          ['PATCH /api/vouchers/:voucherId/recipient', 'manage', '{ name, email }: each left out keeps what is on file; email null takes it off.'],
          ['POST /api/vouchers/:voucherId/reissue', 'manage', '{ voucher, code, emailed }: the new code once, or emailed to the holder on file. A guest account holding it that isn\'t the holder\'s own (holderAccountIsOwn(): one that added it with the code and email from another email) no longer holds it, said in the history note (REISSUE_DETACHED; W3 review fixes).'],
          ['POST /api/vouchers/:voucherId/adjust', 'manage + owner/admin', '{ amount_pence, reason, payment_id }.'],
          ['POST /api/vouchers/:voucherId/cancel', 'manage + owner/admin', '{ reason, confirm: \'CANCEL\' }.'],
          ['POST /api/vouchers/:voucherId/freeze, /unfreeze', 'manage + owner/admin', '{ reason }.'],
          ['POST /api/vouchers/:voucherId/forget', 'manage + owner/admin', '{ role: buyer | recipient, confirm: \'FORGET\' }.'],
          ['GET /api/vouchers/:voucherId/emails', 'view', 'Its emails, newest first (emailView(): kind, to_role, to_hint, due_at, sent_at, tries, last_error, failed_at, state due | sent | failed). Never an address.'],
          ['POST /api/vouchers/:voucherId/resend', 'use', 'The voucher again to the address on file, now (queueEmail() kind resend; history resend). 409 from resendProblem() (code status, or no_email); 429 resend_cap after RESENDS_A_DAY (5) in 24 hours.'],
        ]}
      />
      <P>
        Admin: the Vouchers tab (<Mono>components/vouchers/VouchersTab.jsx</Mono>, the first tab; a code typed in
        the search, whole or with a character wrong, missing or extra, is turned into its last 4 before any request
        by <Mono>searchText()</Mono> and <Mono>looksLikeCode()</Mono> of <Mono>shared/vouchers.js</Mono>), the drawer
        (<Mono>VoucherDrawer.jsx</Mono>, <Mono>?voucher=&lt;id&gt;</Mono>; a new code stays until put away and closing
        asks first) and <Mono>IssueModal.jsx</Mono> (the codes shown once, in the singular for one voucher, Copy and
        Print from a hidden frame, closing asks first; a refusal shows in the footer). Both are the kit&apos;s{' '}
        <Mono>Drawer</Mono> and <Mono>Modal</Mono>, drawn by <Mono>pages/Vouchers.jsx</Mono> outside its scrolling
        column (Counter step 7; they were portalled to <Mono>document.body</Mono> before). While a code shows, the
        window gives the kit <Mono>dirty={'{false}'}</Mono> and asks its own question; while a reason or an amount is
        half typed, the drawer says <Mono>dirty</Mono> and the kit asks. The drawer keeps Send again, Print, Extend and
        Change recipient out, and the rest behind Put something right. Cancel and Forget take a typed word, Print just prints, and the others ask with{' '}
        <Mono>AskFirst</Mono> (<Mono>parts.jsx</Mono>), whose question is the kit&apos;s <Mono>Ask</Mono>: it takes no answer in its first
        400 ms, so a double tap never says yes. The list row and the drawer word what is left with{' '}
        <Mono>leftWords(balance, face)</Mono> of <Mono>shared/vouchers.js</Mono>: &ldquo;left of £50&rdquo;, or
        &ldquo;left (sold for £25)&rdquo; once an adjust took the balance above the face value; a pending sale reads
        &ldquo;£25 when paid&rdquo; (<Mono>valueLine()</Mono>), and the drawer says it is being sold, by which till,
        with no history until it is paid. History amounts are <Mono>signedMoney()</Mono> (+£50, a true minus), as on
        the guest&apos;s page. The registry has <Mono>vouchers.vouchers</Mono>.
      </P>
      <P>
        Changes not saved: the design editor and the Settings tab say so through the kit&apos;s <Mono>SaveRow</Mono>{' '}
        (<Mono>dirty</Mono>) and the card designer through <Mono>useUnsavedWork()</Mono>. The page&apos;s tabs, the
        editor&apos;s All designs and the designer&apos;s The design go through <Mono>useLeaveQuestion()</Mono>, so they
        ask the one question the menu and the search (Ctrl K) ask (Navigation, The leave guard), and a reload or a
        closed browser tab asks too. The admin has no router blocker
        (<Mono>BrowserRouter</Mono>), so the browser&apos;s Back leaves without asking.
      </P>
      <H3>Voucher emails and the guest&apos;s page (step V5)</H3>
      <P>
        Migration 329 (<Mono>voucher_emails</Mono>). The page token: <Mono>voucherSvc.pageToken(v)</Mono> is 32
        characters of <Mono>vault.deriveKey()</Mono> over the tenant, the voucher and its <Mono>code_hash</Mono>, so
        only <Mono>page_token_hash</Mono> (sha256, <Mono>tokenHash()</Mono>) is stored and the email job works the
        token out again when it sends; a new code (<Mono>reissueCode()</Mono>) gives a new token and the old link
        stops. <Mono>issueVoucher()</Mono> makes it for every voucher it issues, with <Mono>deliver_on</Mono> and{' '}
        <Mono>deliver_at</Mono> (<Mono>deliverAt(date, send_hour, tz)</Mono> of <Mono>shared/vouchers.js</Mono>: the
        settings&apos; hour on the send date in the selling venue&apos;s zone, Head office&apos;s for an office sale;
        D25) and expiry from the later of now and <Mono>deliver_at</Mono> (D1). Office issue takes{' '}
        <Mono>deliver_on</Mono> (<Mono>sendDateProblem()</Mono>: today to 12 months; only with a recipient email) and{' '}
        <Mono>copy_to_buyer</Mono> (one voucher, a buyer email), queues the recipient&apos;s email at{' '}
        <Mono>deliver_at</Mono> or now and the buyer&apos;s copy now (<Mono>queueEmail()</Mono>: the sealed address
        copied, to_role by kind, resend to <Mono>holderRole()</Mono>), and returns <Mono>code: null</Mono> with{' '}
        <Mono>emailed &#123; to_hint, due_at &#125;</Mono> for a voucher emailed to its recipient. A new code is emailed to
        the holder on file (an email to them still waiting takes it, since the job reads the code when it sends);
        only with no address is it returned once. Changing the recipient&apos;s email re-addresses their waiting
        emails; <Mono>forgetVoucherPerson()</Mono> clears the role&apos;s addresses and hints, gives up its
        waiting emails and clears the reason on those given up already (a provider&apos;s error keeps the
        address&apos;s hint). <Mono>loadVoucher()</Mono> and <Mono>voucherView()</Mono> carry{' '}
        <Mono>sent_to_recipient</Mono> (a recipient email of the voucher was sent): <Mono>holderRole()</Mono> then
        never falls back to the buyer, so with the recipient forgotten or their email taken off, Send again is refused
        (<Mono>GIFT_SENT_WORDS</Mono>) and a new code is shown once rather than emailed to the buyer (D15).{' '}
        <Mono>unfreezeVoucher()</Mono> makes the emails held back while it was on hold due at once.
      </P>
      <P>
        <Mono>services/voucherEmails.js</Mono>: since the email designer&apos;s PR 3 the emails are three kinds of the
        guest email designer in <Mono>shared/emails/vouchers.js</Mono>, each one design for the group (venue false,
        details required, subject fields brand only): <Mono>voucher.gift</Mono> (to the recipient with someone it is
        from), <Mono>voucher.own</Mono> (to the holder: bought for themselves, a new code, Send again) and{' '}
        <Mono>voucher.receipt</Mono> (the buyer of a gift emailed to someone else, <Mono>emailShowsCode()</Mono> false,
        D15). <Mono>voucherEmail(parts)</Mono> returns <Mono>&#123; kindId, fields, details, showCode &#125;</Mono>:{' '}
        <Mono>kindFor()</Mono> picks the kind, <Mono>fieldsFor()</Mono> fills its values from{' '}
        <Mono>contextFor()</Mono> of <Mono>shared/voucherLayout.js</Mono>, <Mono>balanceWords()</Mono> and{' '}
        <Mono>spendWords()</Mono> (the terms: the voucher&apos;s, else the vouchers settings&apos;{' '}
        <Mono>brand().terms</Mono>, else the default), and <Mono>detailsFor()</Mono> gives the details parts: a card
        (value, what it sold for), a code part (the label Your code, the code formatted, the hosted QR{' '}
        <Mono>/voucher-api/qr/&lt;token&gt;.png</Mono>, the keep-it-safe line) and rows (number, expiry, where valid);
        the receipt only rows (number, value, recipient&apos;s first name, send date, expiry). The receipt is never
        handed the code, the page <Mono>/v/&lt;token&gt;</Mono> or the QR, so no design can show them.{' '}
        <Mono>sendDueEmails(&#123; tenantId, log, at &#125;)</Mono> is the minute
        job&apos;s (<Mono>api/src/jobs/vouchers.js</Mono>, every 60 s; V6 adds holds and expiry): in system mode it
        claims due rows (<Mono>FOR UPDATE SKIP LOCKED</Mono>, moving <Mono>due_at</Mono> on by LEASE_MINUTES and
        counting the try), so two processes never send one email; each is then read as its tenant and built with{' '}
        <Mono>buildGuestEmail()</Mono> (<Mono>services/guestEmails.js</Mono>: the group&apos;s design, else the
        built-in, the look and the brand) inside that transaction, drawn after it with{' '}
        <Mono>renderGuestEmail()</Mono> (MJML, the HTML and its plain-text part) and sent with{' '}
        <Mono>sendEmail()</Mono> through <Mono>mailFrom()</Mono> of <Mono>mailVenue(tx, tenantId, soldVenueId)</Mono>{' '}
        (the first venue with email settings, the selling venue first, then the default widget venue; none: the
        platform&apos;s; the vouchers settings&apos; reply address first). The From name is{' '}
        <Mono>senderName(fromName, sender, brand)</Mono> (sender: <Mono>mailVenue()</Mono>&apos;s{' '}
        <Mono>&#123; venue, settings &#125;</Mono>): the settings&apos; own, else the venue&apos;s{' '}
        <Mono>from_name</Mono>, else the Brand name by the names rule (<Mono>brand().names.brand</Mono>), else the home
        venue&apos;s name; <Mono>senderFallback(tx, tenantId)</Mono> words what an empty box uses for Settings (the
        rule&apos;s <Mono>usingLine()</Mono>, or the venue&apos;s). Sent:{' '}
        <Mono>sent_at</Mono>, the address cleared, <Mono>vouchers.delivered_at</Mono> when the voucher itself went.
        Failed: <Mono>last_error</Mono> with the code, its formatted form and the token taken out and the address put
        back as its hint, in any case (<Mono>scrub()</Mono>; providers name the address), tried again after{' '}
        <Mono>retryMinutes(tries)</Mono> (5, 10, 20... up to 360) up to EMAIL_TRIES (8), then{' '}
        <Mono>failed_at</Mono>. <Mono>emailProblem()</Mono> of <Mono>shared/vouchers.js</Mono> decides each claimed
        email: one whose voucher was cancelled, not sold yet, used up or expired before it went, or whose address was
        cleared, is given up with the reason; one whose voucher is on hold waits (<Mono>EMAIL_HELD</Mono> in{' '}
        <Mono>last_error</Mono>, looked at again every HOLD_MINUTES (15), the claim&apos;s try given back). After a
        send, <Mono>stillSame()</Mono> locks the voucher then the row: a code or an address changed while the provider
        had it (the office&apos;s new code or new recipient email took the row as still waiting) keeps the row as what
        went and queues the email again, due at once. Voucher emails aren&apos;t written to <Mono>email_log</Mono>.
      </P>
      <P>
        The guest&apos;s page: <Mono>GET /v/:token</Mono> and <Mono>/v/:token/print</Mono> in{' '}
        <Mono>routes/siteRenderer.js</Mono> (the staging password covers them on the staging- address only; the
        emailed links use <Mono>tenantSite().origin</Mono>, the live address, so guests open them with no password):
        the tenant from{' '}
        <Mono>tenant_site</Mono> by the host in system mode (as <Mono>loyaltyApp()</Mono>), never the published
        snapshot; <Mono>services/voucherPage.js</Mono> <Mono>serveVoucherPage()</Mono> finds the voucher by the
        token&apos;s hash and that tenant (a wrong token, another tenant&apos;s, a pending or inactive voucher: a plain
        404) and draws <Mono>views/site/voucher_app.eta</Mono> with the brand only: the faces from{' '}
        <Mono>renderFaceHtml()</Mono> (fitted to the width by a small script; on the print page side by side at{' '}
        <Mono>printScale()</Mono>, at most 110 mm high, with the code and the details side by side below, one A4
        sheet; the screen gutter stays, only paper has no padding),
        the code and its QR (inline <Mono>qrSvg()</Mono>) only while the voucher is active, what is on it now or what
        it buys (<Mono>balanceWords(v)</Mono> of <Mono>shared/vouchers.js</Mono>: the balance, with{' '}
        <Mono>leftWords()</Mono> under it once it differs from the face value, so value added reads &ldquo;£60&rdquo;
        &ldquo;left (sold for £50)&rdquo; and a used or cancelled voucher &ldquo;£0&rdquo;; the voucher email&apos;s
        value band is the same, a gift&apos;s receipt keeps what was bought; wave 3 merge fixes),
        expiry, where valid, how to spend it, the last 8 value rows of its history in{' '}
        <Mono>GUEST_HISTORY_WORDS</Mono> with <Mono>signedMoney()</Mono> amounts (+£50, a true minus, as the office
        writes them), and Print or save as PDF (the browser&apos;s). No public server PDF.{' '}
        <Mono>Cache-Control: no-store</Mono>, noindex, <Mono>Referrer-Policy: no-referrer</Mono>. The page (not the
        print page) stamps <Mono>views</Mono> and <Mono>first_viewed_at</Mono> and, the first time, history viewed;
        the office shows it as opened (approximate). <Mono>GET /voucher-api/qr/:token.png</Mono>{' '}
        (<Mono>routes/voucherApi.js</Mono>, <Mono>voucherQrPng()</Mono>: by the token&apos;s hash in system mode, only
        while active; <Mono>qrBitmap()</Mono> and <Mono>bitmapPng()</Mono> of <Mono>shared/pos/ticketGraphics.js</Mono>;
        never cached).
      </P>
      <P>
        Admin: the drawer&apos;s Emails section (due, sent, failed with the reason, held back while on hold; hints
        only), Send again for Use (and why not, also for a gift whose recipient was forgotten), the opened line and the
        new code&apos;s words; the Issue modal&apos;s Send it on (DateButton) and Email the buyer a copy, and a done
        screen that names where the voucher was emailed. The page&apos;s View only mark (the kit&apos;s{' '}
        <Mono>ViewOnly</Mono>, its <Mono>level</Mono> by tab) is for View on the Vouchers tab (Use sends again there)
        and for View and Use on the others.
      </P>
      <H3>Holds, issues and the sequencer&apos;s check (step V6)</H3>
      <P>
        Migration 330 (<Mono>voucher_holds</Mono>, <Mono>voucher_issues</Mono>, <Mono>voucher_tries</Mono>). The
        device side: a till or kiosk reserves what it is about to put on a check, then sends the event that names it;
        from T1 the sequencer (<Mono>shared/pos/sequencer.js</Mono>) judges the event against that reservation and
        nothing sends these events before then. Routes in <Mono>api/src/routes/voucherPos.js</Mono>, registered inside{' '}
        <Mono>posApi.js</Mono>&apos;s device scope (<Mono>voucherDeviceRoutes(scoped)</Mono>, as loyalty&apos;s are);
        the code is always in the body; 60 a minute each; nothing in the hub&apos;s HUB_PATHS. The kiosk&apos;s four
        (look-up, hold, release, keep) are in <Mono>KIOSK_ROUTES</Mono>.
      </P>
      <DataTable
        head={['Route', 'Devices', 'What it does']}
        rows={[
          ['POST /pos-api/vouchers/lookup', 'till, kiosk', 'code, order_type_id?, total?: deviceView(). Both: code_hint, kind, form, state, can_spend and problem (spendProblem() with the device\'s channel and venue, every live hold counted), available_pence or uses_available, take_pence and left_after_pence (money, with total). A kiosk nothing more. A till also voucher_no, design, status, balance, uses, face value, held_pence, expires_on (the venue\'s calendar), valid_at (venue names, null for every venue), item (label, qty, item_ids, section_ids, order_type_ids), recipient_first_name, and for a printed card not sold yet sale (design, fixed value or the amounts it sells for, item { label, qty } for a dish card, saleProblem()).'],
          ['POST /pos-api/vouchers/holds', 'till, kiosk', 'Money: code, check_id, payment_id, amount. Item (till only): code, check_id, line_ids, amount, check (order_type_id, lines, discounts as the till has them). reserveHold(): 201 with the hold and its label; the same payment sent again 200 with the same hold.'],
          ['POST /pos-api/vouchers/holds/:holdId/release', 'till, kiosk', 'The device that took it: released (a release sent again is fine); used: 409.'],
          ['POST /pos-api/vouchers/holds/:holdId/keep', 'till, kiosk', 'Kept to KEEP_HOURS (24) from when it was reserved, never longer; released: 409. K1: a kiosk keeps its hold on Pay when the voucher covers the order, and cardSvc keeps the kiosk\'s holds for a check when its card is approved (keepKioskHolds(); kioskHeldPence() is the card\'s amount check; deviceVouchers() the kiosk config\'s vouchers block). See Self-order kiosks, Gift vouchers on the kiosk.'],
          ['POST /pos-api/vouchers/issues', 'till', 'form digital: design_id, amount, check_id, staff_id, recipient, buyer, from_name, message, deliver_on, copy_to_buyer. form card: code, amount (or the card\'s fixed value), check_id, staff_id, email. reserveIssue(): 201 with issue_id, voucher_no, hint, kind, form, amount, vat_rate, design_id, name, for (the recipient\'s first name), status, expires_at.'],
          ['POST /pos-api/vouchers/issues/:issueId/release', 'till', 'The till that reserved it, while reserved: a digital voucher cancelled with nothing on it and its people cleared, a card back to inactive; released already: as it is; on the check: 409.'],
        ]}
      />
      <P>
        <Mono>voucherSvc.reserveHold()</Mono> locks the voucher row FOR UPDATE first, then its reserved holds, and only
        then runs <Mono>spendProblem()</Mono> with the channel, venue, order type and every live hold (an item voucher
        also <Mono>itemCoverProblem()</Mono> against the lines the till sends, lines under no other live hold of the
        check), so two holds never take more than the voucher has, across tills and venues. A money voucher needs a
        payment (or an online order), an item voucher its lines (422 code kind). Holds last HOLD_MINUTES (a till 120, a
        kiosk 30; O1 passes an order&apos;s own). <Mono>reserveIssue()</Mono> needs Vouchers on and{' '}
        <Mono>saleProblem()</Mono> of <Mono>shared/vouchers.js</Mono> (on sale, sold at the till, valid at this venue,
        a printed card spent at the till, an amount it sells for; 422 code sale; with the <Mono>card</Mono> and the
        venue&apos;s <Mono>currency</Mono>, a printed card keeps what its batch made it: sold only where its currency is
        taken, and at its fixed value even once the design stops offering that amount, wave 3 merge fixes; the
        look-up&apos;s <Mono>sale.problem</Mono> is the same rule), works an item design&apos;s VAT out
        again (409 vat_changed, as office issue), and for a digital voucher needs an email (the recipient&apos;s, or
        the buyer&apos;s for themselves, D17); <Mono>makeVoucher()</Mono> (split out of <Mono>issueVoucher()</Mono>)
        makes it pending with its code, number, rules, page token and people, and no expiry until it is activated
        (T1). A card is taken from inactive under its row lock with the design&apos;s rules at the sale, its page
        token (<Mono>page_token_hash</Mono>, as a digital voucher has, so its emails&apos; page and QR work once it is
        active) and an optional email for balance checks; its face value stays as its batch made it, and the issue
        holds the amount. Taken off, it goes back to inactive with no rules, sale, email or page token.
        Every route that takes a code runs its look-up through <Mono>behindTries(tx, tenantId, tries, fn)</Mono>{' '}
        (key <Mono>device:&lt;id&gt;</Mono>, DEVICE_TRIES kiosk 10 and terminal 30 in TRIES_MINUTES, then locked that
        long): the key&apos;s advisory lock first, then the lock-out check, the look-up and the count of an unknown
        code in that one transaction, so codes sent at once queue and can&apos;t pass the limit (V6 review fixes);
        404 code unknown, the same words for both, after the transaction; 429 code tries while locked.
      </P>
      <P>
        The sequencer&apos;s check in <Mono>shared/vouchers.js</Mono>: <Mono>voucherNeed(event, checks)</Mono> (a hold
        for payment.added with tender gift_voucher or discount.applied with voucher_hold_id, an issue for
        voucher.added, the vouchers of refund.added with voucher_ids) and{' '}
        <Mono>voucherProblem(event, need, row)</Mono>, which judges the row by venue, check, payment or lines, the exact
        amount (and for an issue kind, form, design and VAT rate) and its status, never the clock (a hold past its time
        the job hasn&apos;t released is accepted, D28) and never <Mono>spendProblem()</Mono>; the same event sent again
        finds its own reservation used or on the check. A sale refund needs each voucher sold on the check, active and
        whole, with no live hold, and the refund their face value. The store&apos;s side, for T1&apos;s{' '}
        <Mono>posSvc.js</Mono>: <Mono>loadForEvent(tx, tenantId, need)</Mono> (the voucher locked first, then the hold
        or issue; a sale refund&apos;s vouchers with live_holds and refund_event_id) and{' '}
        <Mono>useForEvent(tx, tenantId, need, event)</Mono> (a hold used once with history redeem, source hold: money
        its amount, an item voucher its face and its use; an issue on_check; a sale refund&apos;s vouchers cancelled,
        source refund, the event&apos;s id). The office&apos;s cancel, freeze and new code release the voucher&apos;s
        reserved holds first (<Mono>releaseHoldRow(tx, tenantId, hold, reason)</Mono>, the one release, which the
        sweep, the till&apos;s settle and the online orders use too), and cancel takes a reserved sale off; a sale already
        on a check (its issue on_check) is refused, 409 on_check, by <Mono>cancelVoucher()</Mono> and by{' '}
        <Mono>cancelBatch()</Mono> for any card of the batch, since the check would close with it and activate it.
        Value back on a voucher (a till payment voided or refunded, an item voucher&apos;s discount off, an online
        order&apos;s refund) is <Mono>creditVoucher(tx, tenantId, voucherId, opts)</Mono>: it locks the voucher, writes
        history credit once by its source, and on a voucher that has ended writes the matching expire (source expiry)
        or cancel (no source) at once, so its status stays and Extend gives back the credit with what lapsed. An
        adjust releases the voucher&apos;s reserved holds when a minus would leave less than they hold (<Mono>heldOn()</Mono>; V6 review fixes), since a hold&apos;s redeem through{' '}
        <Mono>addHistory()</Mono> can&apos;t go below 0.
      </P>
      <P>
        The minute job (<Mono>api/src/jobs/vouchers.js</Mono>) runs <Mono>sweepVouchers(&#123; tenantId, at &#125;)</Mono>{' '}
        before the emails: in system mode it finds reserved holds past expires_at that no cloud check names (a
        payment or discount with the hold&apos;s voucher_hold_id in pos_checks.state, <Mono>holdNamed()</Mono>) and
        whose order isn&apos;t an order, reserved sales past expires_at that no cloud check has sold (state.vouchers
        with the issue&apos;s id), and active vouchers past expires_at with no reserved hold; each is done in its tenant&apos;s transaction
        under the voucher&apos;s row lock and looked at again there (released Not used in time; taken off Not on a check
        in time; history expire of what is left, source expiry), so a second run does nothing. A hold the check names waits for the check&apos;s close (T1&apos;s settle). Since the
        T2 review fixes an open cloud check that doesn&apos;t name a hold no longer keeps it: a till that lost a reply,
        or left a hold after a refusal, can&apos;t keep a voucher&apos;s money past the hold&apos;s time. The cost: a till
        offline for more than 2 hours with a gift voucher payment still in its outbox has it refused when it comes
        back (the hold was released), and takes the payment again.
      </P>
      <P>
        Tests: <Mono>shared/test/vouchers.test.mjs</Mono>, <Mono>shared/test/voucherLayout.test.mjs</Mono>,{' '}
        <Mono>api/test/vouchers-holds.test.mjs</Mono> (V6: the look-up&apos;s two views, holds racing, an item
        voucher&apos;s lines, keep, release, another device&apos;s and another tenant&apos;s hold and code, digital and
        card sales and taking them off, the office&apos;s release, tries across processes, the store, the job),{' '}
        <Mono>api/test/vouchers.test.mjs</Mono>, <Mono>api/test/vouchers-record.test.mjs</Mono> (V2),{' '}
        <Mono>api/test/vouchers-designer.test.mjs</Mono> (V3), <Mono>api/test/vouchers-print.test.mjs</Mono> (V4), <Mono>api/test/vouchers-emails.test.mjs</Mono> (V5:
        09:00 on the send date across the clock change and in another zone, the buyer&apos;s receipt with no code, Send
        again&apos;s level and cap, a new code emailed, the page by token with no published site and behind the staging
        password, a wrong or another tenant&apos;s token, the QR, no code in email_log or last_error, retries, two
        runners send once, forget clears waiting addresses; review fixes: the address as its hint in last_error and
        cleared by a forget, a new code or a new address while an email is in flight, a voucher on hold, a gift never
        to the buyer once it went, Sending on, the print page&apos;s scale); fixtures{' '}
        <Mono>api/test/support/fixtures/vouchers.mjs</Mono> (vouchers on, a money and an item design, an office-issued
        voucher extended, re-addressed and sent again, a batch of three £25 cards; V6: a till of its own looking a code
        up, holding £5 and reserving a sale; kinds designId, voucherId, saleId, batchId, holdId, issueId).
      </P>

      <H3>Selling on the website (step W1)</H3>
      <P>
        No migration: <Mono>voucher_sales</Mono> (channel web) and <Mono>vouchers</Mono> came with 327. The service is{' '}
        <Mono>api/src/services/voucherSales.js</Mono> (public); the rules are <Mono>purchaseProblem()</Mono>,{' '}
        <Mono>webRefundProblem()</Mono>, <Mono>disputeOutcome()</Mono>, <Mono>PURCHASE_TRIES</Mono> and{' '}
        <Mono>PENDING_SALE_MINUTES</Mono> in <Mono>shared/vouchers.js</Mono>. One voucher per purchase, paid on the
        tenant&apos;s own Stripe account (Stripe Connect, direct charges, <Mono>tenants.ordering_fee_percent</Mono> as
        the application fee, D16). Public routes in <Mono>api/src/routes/voucherApi.js</Mono> (<Mono>/voucher-api</Mono>,
        in the tenant sweep&apos;s PUBLIC list, cross-tenant tests in <Mono>vouchers-web.test.mjs</Mono>); the tenant is
        found by the site&apos;s slug (<Mono>tenant_site.subdomain_slug</Mono>, an active tenant) in system mode, then{' '}
        <Mono>withTenant</Mono>.
      </P>
      <P>
        From migration 332 the account is the one <Mono>stripeFor()</Mono> (<Mono>services/stripeConnect.js</Mono>)
        gives: through Connect as above, or the group&apos;s own Stripe account (own mode, set on the Platform page),
        with its own key, no Stripe-Account header and no fee (<Mono>platform_fee_pence</Mono> 0). The sale keeps its
        account in <Mono>stripe_account</Mono> and its mode in <Mono>stripe_livemode</Mono>; reads, cancels and refunds
        use <Mono>stripeForAccount(tenantId, stripe_account, stripe_livemode)</Mono> for it (any account the group
        connected, unlinked or replaced since included; its own account only with keys of the same mode), so a sale
        paid on an account the group can&apos;t reach is refused (409 <Mono>stripe_elsewhere</Mono>, in words saying
        where to refund it) and <Mono>withRefundAccount()</Mono> puts the same words (<Mono>stripeRefusal()</Mono>) in{' '}
        <Mono>GET /api/vouchers/sales/:saleId</Mono>&apos;s <Mono>refund_problem</Mono>, with{' '}
        <Mono>refund_elsewhere: true</Mono> (the Sales tab then says to cancel the unspent voucher once the money is
        back, and words the fee given back only for a sale with <Mono>platform_fee_pence</Mono> over 0). <Mono>refund_application_fee</Mono> and the refund&apos;s <Mono>fee_back</Mono> only
        through Connect. The own account&apos;s webhook (<Mono>POST /webhooks/payments/stripe-own/:token</Mono>) hands
        voucher events to <Mono>voucherWebhook()</Mono> / <Mono>voucherDispute()</Mono> with <Mono>own</Mono> set, and
        both act only when <Mono>eventAccepted()</Mono> agrees. The Stripe routes (<Mono>/api/stripe</Mono>) take Gift
        vouchers View and (owner or admin) Manage, and Settings shows the ordering area&apos;s{' '}
        <Mono>StripeAccountCard</Mono> (<Mono>module=&quot;vouchers&quot;</Mono>, <Mono>purpose=&quot;vouchers&quot;</Mono>).
      </P>
      <DataTable
        head={['Route', 'Who', 'What it does']}
        rows={[
          ['GET /voucher-api/t/:slug', 'anyone', 'shopView(): 404 while Vouchers are off. designs (on sale, Website ticked, nothing stopping them: id, name, kind, amounts, open, item, description, terms, validity_months, venues or null, layout), site (the settings\' words), brand, send { today, last_day, hour, time_zone } (Head office\'s calendar, D25), words (shopWords(): terms_text, What buyers agree to or DEFAULT_VOUCHER_CONSENT, and marketing_text, the group\'s newsletter sentence, both filled by fillNames(); policy_url, the privacy page the live site serves or null (privacyPagePath()); fingerprint, wordsFingerprint(): 16 hex of their sha256, both from businessNamesSvc.js; business), limits, accounts { open }, payment { ready, publishable_key, account }.'],
          ['POST /voucher-api/t/:slug/purchases', 'anyone (10 a minute)', 'startPurchase(): the attempt counted first (voucher_tries key addressKey(\'buy-ip\', req.ip), a keyed hash from the W3 review fixes, 5 an hour, 429 code tries; one attempt per address at a time under pg_advisory_xact_lock, so a burst can\'t all read the lock unset; an attempt refused while locked isn\'t counted), then PurchaseBody (400) and purchaseProblem() (422, code the field). consent { terms, marketing, words }: words, the fingerprint the shop showed, is optional (a shop page loaded before it); when today\'s words differ, 409 code words_changed with words (shopWords()) and nothing stored, WORDS_CHANGED_WORDS; the sale records the words worked out at purchase and policy_url. Authorization: Loyalty <session> buys as that guest account (its email is the buyer\'s; 401 signed_out). 409 payments without a Stripe account that takes payments; 409 vat_changed for an item design whose VAT moved; 429 email_tries after 3 web sales in 24 hours for the buyer\'s email hash (under an advisory lock per email). Writes the sale (pending, Head office, the buyer sealed, consent, status_token_hash, account_id) and the voucher pending (makeVoucher()), then the PaymentIntent: metadata kind voucher, voucher_sale_id, tenant_id; payment_method_options card request_three_d_secure any; allow_redirects never; application_fee_amount; receipt_email; idempotency mcrn-voucher-sale-<sale id>. A PaymentIntent that can\'t be made gives the sale up (failed), with Stripe\'s words (or the platform key\'s) in the voucher\'s cancel reason and the log, never to the guest: 502 code payment_start (START_AGAIN_WORDS) when Stripe can\'t be reached or failed, else 409 code payments (the shop\'s not-online words). The email limit\'s words (EMAIL_LIMIT_WORDS) say purchases started, paid or not. 201 { sale_id, k, status, amount_pence, currency, payment { payment_intent, client_secret, publishable_key, account } }.'],
          ['POST /voucher-api/t/:slug/purchases/:saleId/confirm', 'the purchase\'s key { k }', 'confirmPurchase(): reads the PaymentIntent from Stripe on the sale\'s account and settles it; the purchase back, with declined (Stripe\'s words) for a refused card. 404 for a wrong key or another tenant\'s slug.'],
          ['POST /voucher-api/t/:slug/purchases/:saleId/cancel', 'the purchase\'s key { k }', 'givePurchaseUp() (W2 review fixes): the shop\'s Change something. The PaymentIntent read from Stripe first: paid already (a confirm whose answer was lost) is settled, processing left to settle, both with given_up false; else cancelled at Stripe (a cancel refused because it was paid meanwhile settles it; Stripe not reached is 502 and nothing changes), then the sale given up as the minute job does (closeSale(): expired, its voucher cancelled with no value and history note CHANGED_WORDS, the people cleared). No card tried on it (no last_payment_error, never requires_action): its buyer_email_hash goes at once, so it doesn\'t count towards the 3 a day; tried: the hash stays a day and counts. The purchase back with given_up. 404 for a wrong key or another tenant\'s slug.'],
          ['GET /voucher-api/t/:slug/purchases/:saleId?k=', 'the purchase\'s key', 'purchaseOf(): status and its words, amount, design, for_me, deliver_on, sends_at (a gift\'s deliver_at while it is still to come: its email waits for it, a gift for today bought before the send hour too; W2 review fixes), the recipient\'s first name, where the voucher and the receipt were emailed (hints), and the voucher\'s number, status and last day once paid. Never a code.'],
          ['POST /webhooks/payments/stripe', 'Stripe (signed)', 'paymentGateways/stripe.js parseWebhook() returns { voucher } for a PaymentIntent with metadata kind voucher and { dispute } for charge.dispute.created / charge.dispute.closed; routes/orderApi.js hands them to voucherWebhook() / voucherDispute() and answers 500 on an error, so Stripe sends the event again.'],
          ['GET /api/vouchers/sales?channel=&status=&before=&limit=', 'view', 'loadSales(): { rows, next }, website and office sales newest first, limit 1 to 100 (50), next the last row\'s id while there are more, sent back as before (a sale of another tenant finds nothing). status (SALE_FILTERS): none leaves out GIVEN_UP_SALES (failed, expired: abandoned purchases), given_up lists only them, all every sale, or one status. saleView() adds payment_ref (the PaymentIntent), refunds, disputes, customer_id, with_account, newsletter.'],
          ['GET /api/vouchers/sales/:saleId', 'view', 'loadSale(): the sale with its vouchers (hints) and refund_problem: webRefundProblem() on refundFacts() (spent, live_holds), the same select-list fragment refundSale() reads under its locks, so the Sales tab shows the 409\'s words in place of Refund.'],
          ['POST /api/vouchers/sales/:saleId/refund', 'manage, owner or admin', 'refundSale() { reason }: webRefundProblem() (a website sale, paid, not disputed, its voucher never spent: no redeem and no minus adjust, nothing held; 409 code refund). Under the sale\'s and its vouchers\' row locks: the refund at Stripe on sale.stripe_account (the account it was paid to) for what is left, refund_application_fee true, idempotency mcrn-voucher-refund-<sale>-<refunded so far>-<amount>; each voucher cancelled (cancelVoucher(), source refund, the refund\'s id); the sale refunded with the refund kept in refunds.'],
        ]}
      />
      <P>
        <Mono>settleVoucherSale(&#123; tenantId, pi, account &#125;)</Mono> settles a PaymentIntent once: metadata kind
        voucher and tenant_id this tenant&apos;s, then under <Mono>pg_advisory_xact_lock</Mono> on the PaymentIntent and
        the sale&apos;s row lock it checks the sale is this one&apos;s (gateway_ref, stripe_account, amount). Paid
        already: nothing. Pending with its voucher pending: <Mono>voucherSvc.activateVoucher()</Mono> (split out of{' '}
        <Mono>issueVoucher()</Mono>, the only place a voucher becomes active: expiry from the later of now and
        deliver_at on Head office&apos;s calendar, history issue source sale, channel web, no venue), in a savepoint;
        the buyer upserted as a customer (<Mono>routes/customers.js upsertCustomer()</Mono>, public, with their own
        newsletter tick, source voucher, the phone on file kept); <Mono>buyer_account_id</Mono> and, for themselves,{' '}
        <Mono>holder_account_id</Mono> from the sale&apos;s account; the emails queued (<Mono>queueEmail()</Mono>: the
        recipient&apos;s at deliver_at; the buyer&apos;s, the voucher itself for themselves or a receipt with no code
        when asked); the sale paid with customer_id. Given up already (expired, failed), its voucher cancelled, or an
        activation refused: the payment is refunded at once (idempotency mcrn-voucher-unsold-&lt;pi&gt;,
        refund_application_fee) and the sale recorded refunded. A canceled PaymentIntent gives a pending sale up
        (failed).
      </P>
      <P>
        Disputes (<Mono>voucherDispute()</Mono>, D27): found by the dispute&apos;s payment_intent among website sales in
        system mode (anything else is left alone), on the account the sale was paid to. Created: the sale disputed (what
        it was kept on the dispute as before), each active voucher put on hold (<Mono>freezeVoucher()</Mono> with source
        dispute: its holds released, its emails held by <Mono>emailProblem()</Mono>). Closed:{' '}
        <Mono>disputeOutcome()</Mono>; won (or an inquiry closed) takes off hold what this dispute put on hold (
        <Mono>unfreezeVoucher()</Mono>, source dispute) and the sale back as it was; lost cancels what is left on an
        active or held voucher (<Mono>cancelVoucher()</Mono>, source dispute) and the sale stays disputed. Each dispute
        is kept once in <Mono>voucher_sales.disputes</Mono>; the history&apos;s unique index moves a voucher once per
        dispute. The Connect webhook endpoint must have charge.dispute.created and charge.dispute.closed switched on in
        Stripe.
      </P>
      <P>
        The minute job also runs <Mono>expireSales(&#123; tenantId, at &#125;)</Mono>: website sales pending for
        PENDING_SALE_MINUTES (30). Each PaymentIntent is read first: succeeded is settled (a webhook not here yet),
        processing waits, anything else is cancelled at Stripe (best effort) and the sale given up in its tenant&apos;s
        transaction under its row lock (status expired; its pending voucher cancelled with no value, history cancel of
        0 source sale, Not paid in time; the people on the voucher and the sale cleared at once, D21). The buyer&apos;s
        email hash stays on a given-up sale for the purchase limit and is cleared a day later.
      </P>
      <P>
        The address the limits count (W1 review fixes): <Mono>req.ip</Mono>, which <Mono>api/src/app.js</Mono> takes
        from X-Forwarded-For only when the connection comes from loopback (<Mono>trustProxy: &apos;loopback&apos;</Mono>,
        nginx on the same machine): nginx appends the address it saw to whatever the client sent, so the right-most entry
        is the real one. The 10 a minute route limit (<Mono>@fastify/rate-limit</Mono>) is keyed the same way.
      </P>
      <P>
        Tests: <Mono>shared/test/vouchers.test.mjs</Mono> (purchaseProblem in order, webRefundProblem,
        disputeOutcome), <Mono>api/test/vouchers-web.test.mjs</Mono> (the shop, a purchase and its PaymentIntent, the
        words, confirm and the webhook settling once, a webhook alone, a race, a refund on an activation refused, the
        job, the office&apos;s refund and the sale&apos;s refund_problem, disputes, purchase limits with their words,
        a spoofed X-Forwarded-For and a burst from one address, Stripe refusing the PaymentIntent, the Sales list&apos;s
        pages and given-up filter, customers and accounts, item vouchers, another tenant&apos;s slug), against <Mono>api/test/support/fake-stripe-connect.mjs</Mono>. The fixture buys a gift
        through a stand-in Stripe of its own (the platform&apos;s keys in the process&apos;s env and the tenant&apos;s
        account for the sale only, put back after; its ids start far from a test&apos;s own stand-in&apos;s), kind
        saleId.
      </P>

      <H3>The voucher shop block and the /vouchers page (step W2)</H3>
      <P>
        Migration 331 (<Mono>331_website_vouchers_page.sql</Mono>): <Mono>website_pages_system_key_check</Mono> takes{' '}
        <Mono>vouchers</Mono>, and every tenant with a <Mono>tenant_site</Mono> gets a built-in Gift vouchers page
        (slug <Mono>vouchers</Mono>, <Mono>gift-vouchers</Mono> where that is taken; sort 1002) holding a{' '}
        <Mono>voucher_shop</Mono> block and a <Mono>voucher_balance</Mono> block. The balance block has no renderer
        until step W3 (no <Mono>renderer.eta</Mono> line, so it draws nothing on the site; the builder shows a
        placeholder and never offers it), so the page needs no second migration. New sites get the page from{' '}
        <Mono>ensureVouchersPage()</Mono> in <Mono>services/systemPages.js</Mono> (loyalty, through{' '}
        <Mono>ensureSystemPages()</Mono>); <Mono>shared/sitePages.js</Mono> gives it <Mono>/vouchers</Mono> in{' '}
        <Mono>SYSTEM_PAGES</Mono>, so <Mono>pagePath()</Mono>, the link picker, the reports catalogue and{' '}
        <Mono>/p/vouchers</Mono> (302) follow; <Mono>routes/website.js</Mono> guards it as the other built-in pages
        (no delete, unpublish, slug or kind change; <Mono>UNPUBLISH_WORDS</Mono>).
      </P>
      <DataTable
        head={['Route', 'Who', 'What it does']}
        rows={[
          ['GET /vouchers (site host)', 'anyone', 'routes/siteRenderer.js: 404 while Vouchers are off (siteVouchers() null). Then the Gift vouchers page from the bundle (the published snapshot; the draft on staging) in the site\'s page.eta; DEFAULT_VOUCHERS_PAGE (the shop and balance blocks) for a site published before the page existed, until it is published again; with no published site (loadTenantBundle() null), the stand-alone page: services/voucherPage.js serveVoucherShop(), views/site/voucher_app.eta\'s shop view with the brand only, the tenant found from tenant_site by the host (hostTenant(), as /v/:token; an active tenant only, as the rest of the site and the shop\'s API find it, so a deactivated tenant\'s /vouchers and /v/:token are 404: W2 review fixes). Inside siteRendererRoutes, so the staging password covers it.'],
          ['GET /voucher-api/app.js', 'anyone', 'api/src/assets/voucherApp.js (mountVoucherShop(), VOUCHER_CSS scoped to .mvch), read once at API start.'],
          ['GET /voucher-api/<file>.js', 'anyone', 'SHOP_FILES in routes/voucherApi.js: voucherLayout.js, vouchers.js, printGrid.js, fonts.js, qr.js, localInfo.js, links.js from shared/ (the card\'s renderer and its whole import tree). browser-modules.test.mjs follows every import, /loyalty-api/app.js included.'],
          ['GET /api/vouchers/shop', 'Website or Gift vouchers View', 'builderShop(): { on: false } while Vouchers are off or the site has no address; else the shop\'s facts (designs with their cards, site words with the slug, brand with venues and terms, send, words as GET /voucher-api/t/:slug gives them (shopWords(): the two sentences, policy_url, fingerprint, business; the canvas draws the ticks from them), accounts) and payment { ready } (never Stripe\'s keys). For the page builder\'s canvas, its editor and which blocks the builder offers.'],
        ]}
      />
      <P>
        Live data: <Mono>siteVouchers(tx, tenantId)</Mono> (<Mono>services/voucherSales.js</Mono>, public; read only, it
        never writes the settings row) gives <Mono>bundle.site_vouchers</Mono> <Mono>&#123; slug, title, intro &#125;</Mono>{' '}
        or null on every page render (<Mono>addLiveData()</Mono> in <Mono>siteRenderer.js</Mono>, never the publish
        snapshot), so the block and <Mono>/vouchers</Mono> go the moment Vouchers are switched off. The sitemap and{' '}
        <Mono>llms.txt</Mono> list <Mono>/vouchers</Mono> only while it is open (<Mono>listedPages()</Mono>; the sitemap
        still leaves the members&apos; Loyalty page out). The shop&apos;s own facts (<Mono>GET /voucher-api/t/:slug</Mono>,
        W1) now carry, for each design, <Mono>status</Mono> and a <Mono>product</Mono> with the parts the shared rules read
        in the browser (amounts, open, item label and quantity, validity, venue ids, terms; never the dishes or the
        VAT), and <Mono>brand.venues</Mono> and <Mono>brand.terms</Mono>; <Mono>shopFacts()</Mono> is the one reader for
        the shop and the builder.
      </P>
      <P>
        The block (<Mono>views/site/blocks/voucher_shop.eta</Mono>, dispatched by <Mono>renderer.eta</Mono>) draws a
        mount point and imports <Mono>mountVoucherShop()</Mono> with its options (slug, api, titleTag, title, intro,
        showFace); data heading, intro, show_face, container (narrow 520, boxed 880 by default, wide 1100), boxed_step,
        accent, panel (<Mono>--mvch-*</Mono> colours worked out as the loyalty card&apos;s are; the words on the buttons,{' '}
        <Mono>--mvch-on-primary</Mono>, by <Mono>shopInk()</Mono> in <Mono>shared/voucherLayout.js</Mono>, passed to the
        partials as <Mono>it.siteBlocks.shopInk</Mono>, the rule the canvas draws with too). The script draws the
        steps (a design and an amount; for me or for someone else with the name, email, message, send day and a receipt
        for the buyer; your details from the guest account through <Mono>mountSignIn()</Mono>, loaded with a dynamic
        import only when asked for, or as a guest; the terms and newsletter ticks; pay) beside the live face:{' '}
        <Mono>shopContext()</Mono> in <Mono>shared/voucherLayout.js</Mono> drawn by <Mono>renderFaceHtml(..., &#123;
        shop: true &#125;)</Mono> (a sample, <Mono>SAMPLE_CODE</Mono>, stand-ins &quot;their name&quot; and &quot;your
        name&quot; until typed, the expiry from the send day). It checks a purchase with <Mono>purchaseProblem()</Mono>{' '}
        before starting one (attempts count toward the limits), starts it (W1), locks the form and mounts Stripe&apos;s
        Payment Element once for that purchase (<Mono>allow_redirects</Mono> never), confirms with the key{' '}
        <Mono>k</Mono> (kept in memory only), polls a payment the bank is still confirming, and shows what happens next.
        From the W2 review fixes: Change something calls <Mono>.../cancel</Mono> and opens the form only once the
        purchase is given up (paid meanwhile: the confirmation); once Stripe.js has taken the card (or answers{' '}
        <Mono>payment_intent_unexpected_state</Mono> for a payment that succeeded) the purchase is marked paid in the
        page, Change something goes, and Pay becomes Try again, which only calls <Mono>.../confirm</Mono> again; On a
        day with its date cleared sends <Mono>deliver_on: &apos;&apos;</Mono>, which <Mono>purchaseProblem()</Mono>{' '}
        refuses (Pick the day to send it; null is now); the confirmation words a later send from{' '}
        <Mono>sends_at</Mono>, offers Make an account to keep it only for a voucher bought for the buyer, and a refused
        start moves the focus to what puts it right (the sign-in choice, the design, the field). The send-day control
        is a full-width 48 px button whose hidden date input opens its calendar with <Mono>showPicker()</Mono> on click
        and shows a focus ring.
      </P>
      <P>
        Admin: <Mono>blockRegistry.js</Mono> entries <Mono>voucher_shop</Mono> (editor{' '}
        <Mono>editors/VoucherShopEditor.jsx</Mono>, display options only) and <Mono>voucher_balance</Mono> (a note until
        W3); <Mono>canvas/voucherBlocks.jsx</Mono> (<Mono>useVoucherShop()</Mono>, <Mono>VoucherShopCanvas</Mono> drawing
        real cards with <Mono>CardFace</Mono> from <Mono>components/vouchers/CardFace.jsx</Mono>, public in{' '}
        <Mono>areas.json</Mono>, and <Mono>shopContext()</Mono>; two columns from 760 px of its own width, as the
        shop&apos;s container query; <Mono>VoucherBalanceCanvas</Mono> a placeholder); <Mono>PageBuilder.jsx</Mono>{' '}
        hides <Mono>voucher_shop</Mono> while Vouchers are off and <Mono>voucher_balance</Mono> always (W3 offers it),
        and the toolbar&apos;s Add block after (<Mono>BlockShell.jsx</Mono>) honours the same list now.
        Website.jsx shows the page&apos;s note. From business names, Your details on the canvas draws the two ticks with{' '}
        <Mono>shop.words</Mono> (the same words as the shop) and the privacy line, never ticked or linked. From the W2
        review fixes, the canvas colours its button words with{' '}
        <Mono>shopInk()</Mono> on the colour it paints (a code, or the theme role read from the frame&apos;s{' '}
        <Mono>--c-*</Mono>), and <Mono>OWN_WIDTH_BLOCKS</Mono> in <Mono>blockRegistry.js</Mono> keeps the inspector&apos;s
        Container width row (with its Full bleed the partial doesn&apos;t draw) off the shop, whose editor has its own
        Width, while its Boxed inset stays.
      </P>
      <P>
        Tests: <Mono>api/test/vouchers-shop.test.mjs</Mono> (the page listed and guarded; the stand-alone page with no
        published site and 404 while off; the published page round the shop; DEFAULT_VOUCHERS_PAGE for a snapshot
        without the page; the block live on any page and nothing while off, the sitemap and llms.txt following;{' '}
        <Mono>/api/vouchers/shop</Mono> and its permissions; the shop&apos;s product never carrying dishes or VAT; a
        deactivated tenant&apos;s /vouchers and voucher page not found), <Mono>vouchers-web.test.mjs</Mono> (review fixes:
        a purchase given up before paying, never counted unless a card was tried, settled if paid meanwhile;{' '}
        <Mono>sends_at</Mono>),
        the shop&apos;s tree in <Mono>browser-modules.test.mjs</Mono>, and <Mono>shopContext()</Mono> in{' '}
        <Mono>shared/test/voucherLayout.test.mjs</Mono>. No new table, so no fixture row or report decision; the page is
        made by the website fixture through the API (<Mono>ensureSystemPages()</Mono>).
      </P>

      <H3>The balance look-up and vouchers on the guest&apos;s account (step W3)</H3>
      <P>
        No migration. The rule is <Mono>lookupShows(v, role, at)</Mono> in <Mono>shared/vouchers.js</Mono> (D15), for
        the look-up and Add a voucher alike: <Mono>role</Mono> is which of the voucher&apos;s email hashes the email given
        matched (the recipient&apos;s first, then the buyer&apos;s). <Mono>holder</Mono> (the email is{' '}
        <Mono>holderRole()</Mono>&apos;s: the recipient&apos;s; the buyer&apos;s for a voucher with no recipient email that
        never went to a recipient): status, balance or uses, expiry, where valid, history. <Mono>gift_waiting</Mono> (a
        gift&apos;s buyer until <Mono>giftSent()</Mono>: <Mono>delivered_at</Mono> or an email to a recipient sent; W3
        review fixes, never only its send time come): the value, <Mono>delivery</Mono> and{' '}
        <Mono>delivery_words</Mono> from <Mono>giftDelivery()</Mono> (waiting with <Mono>sends_on</Mono>, sending, held,
        not_sent: cancelled, used or expired before it went, or its recipient email given up with none waiting).{' '}
        <Mono>gift_sent</Mono> (a gift&apos;s buyer after): status and expiry only. Null (no match, or a voucher pending
        or inactive): the one answer, <Mono>LOOKUP_WRONG</Mono>. The look-up never returns a name, an email, the message
        or the code. Words for a date are <Mono>expiryWords(v, at, tz)</Mono>: Can be spent until only while active,
        Expired on, on hold with the date and a word to ask, nothing once used or cancelled.
      </P>
      <DataTable
        head={['Route', 'Who', 'What it does']}
        rows={[
          ['POST /voucher-api/t/:slug/balance', 'anyone (20 a minute)', '{ code, email } in the body, read leniently: JSON of the wrong shape (a string, a field missing or not text) is a counted wrong try. A body that isn\'t JSON at all, sent as application/json, is refused by Fastify\'s parser (400) before the route: no code reaches the look-up, so it isn\'t counted (W3 review fixes, the words corrected). services/voucherLookup.js lookupBalance(): 404 NOT_SOLD while Vouchers are off (siteVouchers()); else the level and its facts; 404 not_found LOOKUP_WRONG otherwise; 429 tries LOOKUP_LOCKED_WORDS with retry_at while locked.'],
          ['GET /voucher-api/t/:slug/me/vouchers', 'Authorization: Loyalty <session>', 'accountOf(): Vouchers on, accounts open (accountsOpen(): the programme on or accounts_open; 404 accounts otherwise), a live session of this tenant (401 signed_out). accountVouchers(): attachVouchers() first, then { held (holderView() with id, voucher_no, code_hint, can_show_code, attached), gifts (bought by this account, holderRole() not the buyer: recipient first name, value, delivery and delivery_words from giftDelivery() (waiting | sending | held | sent | not_sent, the recipient\'s emails read for one given up), status, expiry; never the balance), attached (ids), account { loyalty } }.'],
          ['POST /voucher-api/t/:slug/me/vouchers', 'the session', '{ code, email }: addToAccount(), the look-up\'s tries; only lookupShows() holder; holder_account_id moved to this account (from none or another), history recipient ADDED_NOTE; returns the account\'s vouchers with added. From another email the account isn\'t the holder\'s own (holderAccountIsOwn()): a new code takes the voucher off it, and its delete only detaches it.'],
          ['GET /voucher-api/t/:slug/me/vouchers/:voucherId/code', 'the session', 'accountVoucherCode(): a voucher this account holds, voucherState() active: { id, voucher_no, code (formatted), qr (MV1. text), page_url (/v/<token> when its page_token_hash is pageToken()\'s) }; 404 otherwise.'],
        ]}
      />
      <P>
        Tries (D14, docs/VOUCHERS.md 13): <Mono>withLookupTries()</Mono> runs in one transaction: an advisory lock on
        the address&apos;s key and then the code&apos;s (<Mono>addressKey(&apos;look-ip&apos;, req.ip)</Mono>, an HMAC
        under a key derived from the vault&apos;s, never a plain sha256 anyone could work back;{' '}
        <Mono>look-code:&lt;code_hash&gt;</Mono> when the text parses as a code), never on the site&apos;s{' '}
        <Mono>look-tenant</Mono> (website steps&apos; merge fixes: every look-up of a site shares it, so its lock queued
        them all behind the slowest, an Add a voucher waiting on a voucher the office was refunding through Stripe, and
        their waiting connections emptied the pool for other tenants), <Mono>triesLocked()</Mono> on all three (429
        while any is locked), the look-up, and on nothing found <Mono>countFailure()</Mono> on each, the site&apos;s
        last (its row update counts exactly however many come at once; only look-ups past their check when the limit
        is reached get through), with{' '}
        <Mono>LOOKUP_TRIES</Mono> (10 an hour per address, locked an hour; 5 in 24 hours per code, locked 24 hours; 200
        an hour per tenant, then a 15 minute pause: <Mono>countFailure()</Mono>&apos;s <Mono>lock_minutes</Mono>, added
        in W3, defaulting to the window). A lock ends its window (W3 review fixes), so after the pause the count starts
        again from one. A look-up that finds something isn&apos;t counted. The code lock is the online
        look-up&apos;s only: tills, kiosks and checkout count their own keys.
      </P>
      <P>
        The attach (docs/VOUCHERS.md section 3), on every <Mono>GET .../me/vouchers</Mono>: the candidates (the
        tenant&apos;s vouchers held by no account, sold, the recipient&apos;s email hash the account&apos;s, or with no
        recipient the buyer&apos;s) are locked in id order (<Mono>SKIP LOCKED</Mono>), and{' '}
        <Mono>attachesTo(v, emailHash, at)</Mono> picks those whose holder is the account&apos;s email: the
        recipient&apos;s once its gift has gone (<Mono>giftGone()</Mono>: sent, or active inside its date with its send
        time come; one cancelled, used or expired before it went never attaches, W3 review fixes), or the buyer&apos;s on
        a voucher with no recipient email and no recipient email ever sent. They get <Mono>holder_account_id</Mono> and
        history recipient <Mono>ATTACHED_NOTE</Mono> (created_by Guest account). The
        sign-in code proved the account&apos;s email. Rows are read through <Mono>selectVoucher</Mono> (exported from{' '}
        <Mono>voucherSvc.js</Mono>, so <Mono>sent_to_recipient</Mono> comes with them) and histories through{' '}
        <Mono>guestHistory()</Mono> (<Mono>voucherPage.js</Mono>, the guest&apos;s page uses it too).
      </P>
      <P>
        Forgetting: <Mono>eraseMember()</Mono> (<Mono>services/loyaltySvc.js</Mono>, loyalty) calls{' '}
        <Mono>forgetVoucherPerson()</Mono> for the buyer and the recipient role with the member&apos;s email hash and id,
        before the row is anonymised (a dynamic import: <Mono>voucherSvc.js</Mono> imports <Mono>loyaltySvc.js</Mono>).
        So the account&apos;s Delete (<Mono>POST /loyalty-api/t/:slug/me/delete</Mono>), staff&apos;s erase and Customers
        &gt; Anonymise (through <Mono>eraseMembersOfCustomer()</Mono>, beside its own forget by the customer&apos;s
        emails) all clear that person&apos;s fields and account links by role; the other person, the figures and a
        gift&apos;s waiting email stay. A voucher the account added with someone else&apos;s email only comes off the
        account (W3 review fixes).
      </P>
      <P>
        Browser: <Mono>mountVoucherBalance(root, opts)</Mono> in <Mono>api/src/assets/voucherApp.js</Mono> (options slug,
        api, loyaltyApi, titleTag, title, intro, accounts &#123; open, loyalty &#125;, showAccount): the tabs Code and email
        and My account (only while <Mono>accounts.open</Mono>; it opens first for a guest signed in already). My account
        mounts <Mono>mountSignIn()</Mono> (<Mono>import(&apos;/loyalty-api/app.js&apos;)</Mono>) and, once signed in with
        the programme off, <Mono>mountLoyalty()</Mono> in its account mode under the vouchers (details, data, Sign out,
        delete; the sign-in&apos;s own box then hidden), both mounted once and moved between redraws; Show code draws the
        QR with <Mono>qrSvg()</Mono> (<Mono>shared/qr.js</Mono>, served already). The block{' '}
        <Mono>views/site/blocks/voucher_balance.eta</Mono> (its <Mono>renderer.eta</Mono> line; data heading, intro,
        show_account, container narrow by default, boxed_step, accent, panel; <Mono>--mvch-*</Mono> and{' '}
        <Mono>--mloy-*</Mono> colours, so the sign-in matches) reads <Mono>it.site_vouchers.accounts</Mono>, which{' '}
        <Mono>siteVouchers()</Mono> now gives (a plain read of <Mono>loyalty_programmes</Mono>, no row made). The
        stand-alone <Mono>/vouchers</Mono> mounts it under the shop (<Mono>voucherShopData()</Mono>&apos;s{' '}
        <Mono>balanceJson</Mono>). Admin: the registry entry (defaults, in <Mono>OWN_WIDTH_BLOCKS</Mono>),{' '}
        <Mono>VoucherBalanceCanvas</Mono> (the look with an example answer, nothing looked up) and{' '}
        <Mono>VoucherBalanceEditor</Mono>; <Mono>PageBuilder.jsx</Mono> offers it while Vouchers are on.
      </P>
      <P>
        Tests: <Mono>api/test/vouchers-lookup.test.mjs</Mono> (the holder&apos;s email in full, never people; one answer
        for a code alone, a wrong email, an unknown code, not a code, a card not sold; the buyer&apos;s email before and
        after the gift goes; bought for themselves; tries per address at once, per code, per site with the 15 minute
        pause and rows written by another process; another tenant&apos;s code; Vouchers off),{' '}
        <Mono>api/test/vouchers-account.test.mjs</Mono> (refusals; the attach rule; held and gifts; Add a voucher and a
        buyer refused; Show code; deleting the account and staff&apos;s erase forgetting by role with the gift still
        working, through the stand-in Stripe; from the review fixes a new code taking it off an adder&apos;s account,
        an adder&apos;s delete and a recipient&apos;s forget leaving the other alone, a gift cancelled before it went
        never attaching, and gifts sent with their delivery), the look-up rule, <Mono>giftDelivery()</Mono>,{' '}
        <Mono>attachesTo()</Mono>, <Mono>holderAccountIsOwn()</Mono> and <Mono>expiryWords()</Mono> in{' '}
        <Mono>shared/test/vouchers.test.mjs</Mono>, the
        stand-alone page&apos;s and the block&apos;s mounts in <Mono>vouchers-shop.test.mjs</Mono>, the block&apos;s module
        in <Mono>browser-modules.test.mjs</Mono>. No new table and no new office id route, so no fixture row or report
        decision: the public routes are in the tenant sweep&apos;s PUBLIC list and test other tenants themselves.
      </P>

      <H3>The website steps&apos; merge fixes</H3>
      <P>
        A voucher that was never sold: <Mono>wasSold(v)</Mono> (<Mono>activated_at</Mono> set by{' '}
        <Mono>activateVoucher()</Mono>, the only activation) and <Mono>neverSold(v)</Mono> (cancelled with no{' '}
        <Mono>activated_at</Mono>: a website purchase given up, a till&apos;s sale taken off, a waiting voucher the office
        cancelled, a card cancelled with its batch) in <Mono>shared/vouchers.js</Mono>. <Mono>searchVouchers()</Mono>{' '}
        leaves them out with neither q nor status, <Mono>status=never_sold</Mono> (<Mono>LIST_STATUSES</Mono>) lists them
        and <Mono>status=cancelled</Mono> lists only vouchers that were sold; <Mono>summary()</Mono>&apos;s statuses
        count them as <Mono>never_sold</Mono>. <Mono>valueLine()</Mono> words them <Mono>NEVER_SOLD_WORDS</Mono>, and
        the drawer says Never sold and where it was being sold, never &ldquo;£0 left of £50&rdquo;.{' '}
        <Mono>lookupShows()</Mono> and <Mono>attachesTo()</Mono> answer nothing for a voucher not sold, and{' '}
        <Mono>attachVouchers()</Mono> / <Mono>accountView()</Mono> read <Mono>activated_at IS NOT NULL</Mono>.
      </P>
      <P>
        <Mono>clearNeverSold(tx, tenantId, id, reason)</Mono> (<Mono>voucherSvc.js</Mono>) is the one clearing of a
        voucher never sold: the buyer&apos;s and recipient&apos;s names, emails and accounts, the from name and the
        message, only while <Mono>activated_at</Mono> is null. <Mono>closeSale()</Mono>,{' '}
        <Mono>releaseIssueRow()</Mono> and now <Mono>cancelVoucher()</Mono> of a voucher not activated call it (the
        office&apos;s cancel kept them, and the buyer&apos;s account attached the cancelled voucher).{' '}
        <Mono>settleVoucherSale()</Mono> words a refund by its cause (<Mono>UNSOLD_REFUND_WORDS</Mono> in{' '}
        <Mono>voucherSales.js</Mono>: given up, its voucher cancelled in the office, an activation refused).{' '}
        <Mono>PAID_SALES</Mono> (paid, refunded, part refunded, disputed) is a sale that was paid: the Sales tab and the
        drawer say Paid and show the platform fee only for those. The Sales tab&apos;s refund asks with{' '}
        <Mono>AskFirst</Mono> (a double tap on Refund only asks), and reads the sale again and puts the question away
        when the API refuses.
      </P>
      <P>
        <Mono>withLookupTries()</Mono> locks the address&apos;s and the code&apos;s keys only (above).{' '}
        <Mono>holderView()</Mono> words a money voucher with <Mono>balanceWords()</Mono>, as the guest&apos;s page and
        the email do: nothing under an untouched one. <Mono>saleAmountProblem()</Mono> writes amounts with{' '}
        <Mono>moneyShort()</Mono> and the last choice after or (&ldquo;Pick £25, £50 or an amount from £10 to
        £200&rdquo;). In <Mono>voucherApp.js</Mono> the confirmation says Amount while the bank confirms, the Terms
        summary is 48 px with its marker, and a purchase that goes through sends <Mono>mcrn-voucher-bought</Mono>{' '}
        (<Mono>{'{ slug }'}</Mono>), on which a balance block on the same page lists the signed-in account&apos;s
        vouchers again. <Mono>routes/siteRenderer.js</Mono>: <Mono>/vouchers</Mono>, <Mono>/v/:token</Mono> and the
        site&apos;s loyalty manifest and worker test <Mono>reply.sent</Mono> after the page, never the awaited value (a
        Fastify reply is a thenable that resolves to no value), so nothing is rendered or sent after the page.
      </P>
      <P>
        Tests: the web merge fixes tests in <Mono>vouchers-web.test.mjs</Mono> (given-up purchases off the list,
        Never sold and Cancelled; the office&apos;s cancel of a waiting voucher clearing its people and the refund&apos;s
        reason), <Mono>vouchers-account.test.mjs</Mono> (a voucher never sold neither attached nor looked up nor added;
        a look-up not held up by an Add a voucher waiting on a locked voucher), <Mono>vouchers-lookup.test.mjs</Mono>{' '}
        (the site&apos;s count exact at once; an untouched voucher&apos;s words), <Mono>vouchers-shop.test.mjs</Mono>{' '}
        (sent once, by the API&apos;s log) and <Mono>shared/test/vouchers.test.mjs</Mono>.
      </P>

      <H3>Reports, Today and Pepper (steps P1 and P2)</H3>
      <P>
        No migration. Report subjects in <Mono>api/src/reports/catalogue/vouchers.js</Mono> (module{' '}
        <Mono>vouchers</Mono>, area Gift vouchers): <Mono>vouchers.vouchers</Mono> (<Mono>vouchers</Mono> where{' '}
        <Mono>activated_at</Mono> is set; venue the selling venue, Sold at is Head office when there is none; opens{' '}
        <Mono>/vouchers?voucher=:id</Mono>), <Mono>vouchers.history</Mono> (<Mono>voucher_history</Mono>&apos;s value kinds
        and <Mono>shortfall</Mono>; measures sold, redeemed (net of credit, as the summary), given back, expired, put back,
        adjusted, cancelled, lost, change), <Mono>vouchers.sales</Mono> (<Mono>voucher_sales</Mono>, no venue: its{' '}
        <Mono>venue_id</Mono> is whose Stripe account), <Mono>vouchers.designs</Mono> and <Mono>vouchers.balances</Mono>,
        a work. No code, token, email, name of a person or message is read. The vouchers subject&apos;s Value left now is
        today&apos;s balances; what was owed at a date is the liability. Starters:{' '}
        <Mono>api/src/reports/starters/vouchers.js</Mono> (seven, keys <Mono>vouchers_*</Mono>). The smart builder no
        longer maps voucher to discount (<Mono>SYNONYMS</Mono> in <Mono>reports/smart.js</Mono>).
      </P>
      <P>
        The liability work <Mono>voucher_balances</Mono> (<Mono>api/src/reports/work/vouchers.js</Mono>): for each range
        of the run, the end of its last day in the home venue&apos;s time zone (now when that day isn&apos;t over; none for a
        range not started), one row per voucher with value left then from <Mono>balancesAt(tx, tenantId, at,
        &#123; venueIds &#125;)</Mono> in <Mono>voucherSvc.js</Mono>, the rows <Mono>liabilityAt()</Mono> adds up (the one
        balance function; a past day&apos;s rows are the movements before the next day starts). It reads the run&apos;s{' '}
        <Mono>periods</Mono>, never the <Mono>ranges</Mono> widened beside a weekly subject. Venues picked narrow it to
        the vouchers they sold.
      </P>
      <P>
        Today: <Mono>GET /api/vouchers/today?venue_id=</Mono> (View; 404 for a venue not the tenant&apos;s) returns{' '}
        <Mono>todayMatters()</Mono>: <Mono>expiring</Mono> (active or on hold, value left, within{' '}
        <Mono>EXPIRING_DAYS</Mono> 7; the venue&apos;s, plus Head office&apos;s at the home venue),{' '}
        <Mono>failed_emails</Mono> (home venue: given up in <Mono>FAILED_EMAIL_DAYS</Mono> 30, no email sent since, voucher
        still active or on hold), <Mono>disputed</Mono> (home venue: frozen, its latest hold from a dispute) and{' '}
        <Mono>payments</Mono> (the venue&apos;s unsettled Other voucher payments of 60 days whose{' '}
        <Mono>voucher_no</Mono> is one voucher&apos;s number or exactly one voucher&apos;s last 4). The source{' '}
        <Mono>vouchers</Mono> in <Mono>services/opsToday.js</Mono> (module vouchers) makes the kinds{' '}
        <Mono>vouchers_expiring</Mono>, <Mono>voucher_emails_failed</Mono>, <Mono>voucher_dispute</Mono> and{' '}
        <Mono>voucher_payment_to_settle</Mono> (all but the emails in <Mono>MANAGE_KINDS</Mono>; the dispute and the
        payment carry <Mono>act: false</Mono> unless the reply&apos;s <Mono>can_settle</Mono>, owner or admin with
        Manage, as the adjust and the hold need; the feed then sends <Mono>can_act</Mono> false);{' '}
        <Mono>TASK_AREAS</Mono> in <Mono>shared/todayTasks.js</Mono>, Home&apos;s <Mono>AREA_NAMES</Mono> and{' '}
        <Mono>KIND_ICON</Mono>. The Vouchers tab opens on the 7-day expiring filter with <Mono>?expiring=7</Mono>. The
        payments come from <Mono>otherVoucherPayments(tx, tenantId, &#123; venueId, at, named &#125;)</Mono>, the adjust
        picker&apos;s own reader, and the expiring rule is <Mono>expiringWithin(tx, at, days)</Mono>, shared with{' '}
        <Mono>summary()</Mono> and <Mono>searchVouchers()</Mono>.
      </P>
      <P>
        Pepper: <Mono>api/src/ai/tools/vouchers.js</Mono>, section <Mono>vouchers</Mono>: <Mono>find_voucher</Mono> and{' '}
        <Mono>voucher_summary</Mono> (read), <Mono>resend_voucher</Mono> (consequential, Use), <Mono>extend_voucher</Mono>{' '}
        (consequential, Manage) and <Mono>cancel_voucher</Mono> (destructive, the card&apos;s word{' '}
        <Mono>CANCEL</Mono>; the route needs owner or admin). Each goes through the office routes with{' '}
        <Mono>callApi()</Mono>; a voucher is named by its number and the card pins its id (a pinned id whose number
        differs is refused, 409). A code, whole or near, is refused before any look-up, so none reaches{' '}
        <Mono>ai_actions</Mono> or the chat: a field that holds one value (number, name, last 4, email) by{' '}
        <Mono>looksLikeCode()</Mono> (<Mono>noCode()</Mono>), a reason by <Mono>codeInText()</Mono>{' '}
        (<Mono>noCodeInWords()</Mono>), which finds a code-shaped run inside the words (the <Mono>MV1.</Mono> text, one
        long word of the code&apos;s alphabet, or 2 to 6 groups of 14 to 18 characters shaped like a code in fours, with
        one character missing or extra) and lets &ldquo;Extended by 30 days&rdquo; through. Both are in{' '}
        <Mono>shared/vouchers.js</Mono>: <Mono>looksLikeCode()</Mono> for one value (the search, the till&apos;s Other
        voucher reference), <Mono>codeInText()</Mono> for free text. A search by name keeps only
        vouchers carrying that name. <Mono>cancel_voucher</Mono> checks owner or admin (<Mono>GET /api/me</Mono> and the
        person switched in) before its card. <Mono>ACTION_LABELS</Mono>, <Mono>changeDetail()</Mono> and the
        registry&apos;s <Mono>vouchers.vouchers</Mono> actions name them. Tests: <Mono>vouchers-reports.test.mjs</Mono>.
      </P>

      <H3>Business names on gift vouchers</H3>
      <P>
        No migration: What buyers agree to is <Mono>settings.consent_text</Mono> of <Mono>voucher_settings</Mono>{' '}
        (&apos;&apos; uses <Mono>DEFAULT_VOUCHER_CONSENT</Mono>, up to <Mono>VOUCHER_CONSENT_MAX</Mono>, both from{' '}
        <Mono>shared/businessNames.js</Mono>). <Mono>normaliseVoucherSettings()</Mono> trims every box and never cuts one;{' '}
        <Mono>voucherSettingsProblems()</Mono> (<Mono>shared/vouchers.js</Mono>, which now imports the names rule, so the
        shop&apos;s <Mono>SHOP_FILES</Mono> in <Mono>routes/voucherApi.js</Mono> serve <Mono>businessNames.js</Mono> and{' '}
        <Mono>siteConfig.js</Mono>) returns <Mono>[&#123; field, words &#125;]</Mono> for the Settings tab and the save.
      </P>
      <P>
        <Mono>shopWords(tx, tenantId, settings)</Mono> in <Mono>voucherSales.js</Mono> is the one place the shop&apos;s two
        sentences are made, for the shop, the builder&apos;s preview and the purchase: <Mono>loadBusinessNames()</Mono>,{' '}
        <Mono>fillNames()</Mono> on the consent text, <Mono>names.newsletter.filled</Mono>,{' '}
        <Mono>privacyPagePath()</Mono> and <Mono>wordsFingerprint()</Mono>, both from{' '}
        <Mono>services/businessNamesSvc.js</Mono> (public in the website area), the ones online orders and the loyalty
        join forms call. <Mono>privacyPagePath(tx, tenantId)</Mono> finds the privacy page as the live site
        serves <Mono>/p/:pageSlug</Mono>: in the <Mono>tenant_pages</Mono> of the live History row&apos;s copy
        (<Mono>website_publishes</Mono> through <Mono>tenant_site.live_publish_id</Mono>, migration 340), only while <Mono>tenant_site.is_published</Mono>; the slug privacy first, else a
        legal page whose slug holds privacy, in the snapshot&apos;s order; null otherwise. Never the draft{' '}
        <Mono>website_pages</Mono>: the stand-alone <Mono>/vouchers</Mono> shop is served with no published site, and a
        page made or renamed since the last Publish isn&apos;t served yet. The shop
        (<Mono>assets/voucherApp.js</Mono>) shows the privacy link under the ticks, sends{' '}
        <Mono>consent.words</Mono> and, on 409 <Mono>words_changed</Mono>, puts the reply&apos;s words in, clears both
        ticks and focuses the first.
      </P>
      <P>
        Admin: <Mono>components/vouchers/SettingsTab.jsx</Mono> has the What buyers agree to card (the textarea, its
        placeholder, <Mono>fillHint()</Mono>, Buyers see with <Mono>fillNames()</Mono> on the reply&apos;s{' '}
        <Mono>names.values</Mono>, a count of 600, the problems under it, the newsletter sentence read only with a link
        to Settings while nothing is unsaved, the privacy line), each box&apos;s problems under it with no{' '}
        <Mono>maxLength</Mono>, and an empty From name with <Mono>sender.name</Mono> as its grey text and{' '}
        <Mono>sender.line</Mono> under it (no grey text when there is no line). Tests:{' '}
        <Mono>shared/test/vouchers.test.mjs</Mono> (limits refused, never cut; the placeholder check),{' '}
        <Mono>vouchers.test.mjs</Mono> (the settings&apos; names, refusals and sender), <Mono>vouchers-web.test.mjs</Mono>{' '}
        (the shop&apos;s words, tick again, policy_url recorded, a purchase with no fingerprint; the privacy link only
        for the page the live site serves: none for a draft, a site never published or switched off, the live address
        for a page renamed since the last Publish),{' '}
        <Mono>vouchers-emails.test.mjs</Mono> (the From name), <Mono>vouchers-designer.test.mjs</Mono> (brand() by the
        rule) and <Mono>vouchers-shop.test.mjs</Mono> (the builder&apos;s words).
      </P>
    </section>
  )
}
