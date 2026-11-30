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
        balance changes. Admin: <Mono>pages/Vouchers.jsx</Mono> (<Mono>/vouchers</Mono>, tabs Designs and Settings;{' '}
        <Mono>components/vouchers/</Mono>). Module <Mono>vouchers</Mono> (view, use, manage; group{' '}
        <Mono>vouchers</Mono>; owner and admin manage, operator use, viewer none; migration 327 gave custom roles
        their loyalty level).
      </P>

      <H3>Voucher tables</H3>
      <DataTable
        head={['Table', 'What it holds']}
        rows={[
          ['voucher_settings', 'One row per tenant (tenant_id key): enabled (starts false), settings (normaliseVoucherSettings(): accounts, validity_months, terms_text, tender_label, site, email, send_hour), voucher_seq (the number sequence).'],
          ['voucher_designs', 'What is sold: name, kind money | item, status draft | on_sale | retired, product (normaliseProduct()), layout (the card: normaliseVoucherLayout(), step V3), sort_order.'],
          ['vouchers', 'Each voucher: voucher_no, design_id (RESTRICT), kind, form digital | card, status inactive | pending | active | frozen | used | expired | cancelled, code_hash / code_hint / code_secret (sealed), page_token_hash, face and balance in pence, uses_left, currency, rules (rulesAtIssue()), vat_kind and vat_rate, the sale, the people (emails as hash, hint and sealed copy; from_name, message), deliver_on / deliver_at, guest accounts, dates.'],
          ['voucher_history', 'Every movement and note: kind (issue, redeem, credit, expire, reinstate, adjust, cancel move value; extend, resend, reissue, recipient, printed, viewed, shortfall, frozen, unfrozen, forgotten move nothing), amount_pence (the balance is their sum), uses, lost_pence (shortfall only), source_kind / source_id, venue, channel, created_by, note. A unique index on (voucher_id, kind, source_id) for hold, refund, check, order, sale, payment and dispute sources: each moves a voucher once.'],
          ['voucher_sales', 'A website or office purchase: channel, status, venue, items, money (total, VAT, platform fee, refunds, disputes, gateway_ref unique), the buyer (email sealed, customer_id, account_id), office paid_by and reference, consent.'],
        ]}
      />
      <P>
        Every table forces RLS with the standard policy. The sealed columns (<Mono>vouchers.code_secret</Mono>,{' '}
        <Mono>buyer_email_secret</Mono>, <Mono>recipient_email_secret</Mono>,{' '}
        <Mono>voucher_sales.buyer_email_secret</Mono>) are in <Mono>vault.js</Mono> SEALED. Report decisions are in{' '}
        <Mono>api/src/reports/catalogue/vouchers.js</Mono> (settings, and the rest planned for the vouchers area;
        subjects come in P1). The menu link sits after Loyalty.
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
        loses a day.{' '}
        <Mono>voucherState()</Mono> works out expired from expires_at before the sweep writes it.{' '}
        <Mono>available(v, holds, at, {'{ except }'})</Mono> is the balance (or uses) less reserved holds, judged by
        status, leaving out the named hold. <Mono>spendProblem()</Mono> checks, in order: a card not sold, pending,
        frozen, used, expired, cancelled, the currency, a printed card or an item voucher off the till, the
        design&apos;s channels and venues, an item voucher&apos;s order types, then the amount.{' '}
        <Mono>itemCoverProblem()</Mono> holds an item voucher to covered dishes, each line once (a line id sent
        twice is refused, or it would pay for units the line hasn&apos;t got), its units, not comped or typed in,
        and at most those units&apos; own price.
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
          ['layout', '{ size card | A6 | DL | A4, orientation, margin_mm 0-20, cols 6 | 12 | 24, row_mm 2 | 2.5 | 5 | 10, bleed_mm 0 | 3, font_body, font_heading (shared/fonts.js), ink_color, accent_color, front, back | null }. A face is { background { color, picture { media_id, url } | null, fit cover | contain }, blocks [{ id, type, x, y, w, h, opts }] } in whole grid cells, 60 blocks a face.'],
          ['Block types', 'logo, image, text (placeholders {value} {item} {recipient} {from} {message} {expiry} {number} {valid_at}), value, item, code, qr, number, expiry, recipient, from, message, valid_at, terms, line, panel. opts per type: align, font, size_pt 5-96, weight, color, text, prefix (the words before it), picture, fit, style, direction. A panel keeps only text and size_pt (its look is fixed in VOUCHER_LAYOUT_CSS). A font is isCardFont(): an own name of shared/fonts.js FONT_WEIGHTS, never constructor, toString or __proto__, which every object has and which would break the whole Google Fonts stylesheet.'],
          ['normaliseVoucherLayout(raw, kind)', 'The full shape. No front ({} or a design from before V3): defaultVoucherLayout(kind), the standard card (money shows the value, item what it buys). Unknown values go to their defaults and blocks are clamped inside the card: it only tidies what is drawn.'],
          ['layoutProblems(raw)', 'What a save refuses, in words, on what was sent: a block outside the card or not on whole cells (fitsGrid()), an unknown block, size, font or colour, an id twice, a picture without a Media library id. {} and null are the standard card.'],
          ['contextFor(voucher, design, site, { tz, value_pence })', 'The words for a real voucher (its code unsealed by the caller): value (moneyShort(); empty on an inactive card, whose face_value_pence is the column\'s 0, unless value_pence gives its batch\'s fixed value), item, code (formatCode()), qr (qrText()), number, expiry (dayText() on the venue\'s calendar), months, recipient, from (from_name, else buyer_name), message, valid_at (site.venues names), terms, brand.'],
          ['sampleContext(design, site, { amount, at, tz })', 'The designer\'s and proofs\' words: the real brand, the amount picked (else the first amount, else the lowest typed amount), SAMPLE_CODE (digits only, never a voucher), sample names, sample: true.'],
          ['renderFaceHtml(layout, ctx, face, { bleed, scale, shop, pictures })', 'One face as HTML: background, blocks, a Sample mark on a sample. bleed draws the sheet with its bleed round the trim; scale wraps it smaller; shop leaves panels out (a real voucher never draws them; only a sample does); pictures ({ url: data URI }) draws pictures from that map only, so a print file fetches nothing (the QR is inline SVG from shared/qr.js). Built on faceStyle(), contentStyle(), blockStyle(), blockClass(), renderBlockInner(), backgroundHtml().'],
          ['layoutForKind(layout, from, to)', 'The card after a kind change: the standard card of the old kind becomes the new kind\'s, and on a designed card each face\'s Value block becomes What it buys (and back), in place, unless the face has one already. saveDesign() runs it whenever the kind changes.'],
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
        <Mono>brand()</Mono> gives the designer the group&apos;s name, <Mono>tenant_site.logo_url</Mono>,{' '}
        <Mono>brandColours()</Mono> (<Mono>themeColours.js</Mono>), the website&apos;s heading and body fonts when{' '}
        <Mono>shared/fonts.js</Mono> has them, and the settings&apos; terms.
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
        the card) to <Mono>PUT /designs/:designId</Mono>.
      </P>

      <H3>Voucher routes</H3>
      <DataTable
        head={['Route', 'Level', 'What it does']}
        rows={[
          ['GET /api/vouchers/settings', 'view', 'The settings, the site address ({ slug } or null), accounts_open, programme_on.'],
          ['PUT /api/vouchers/settings', 'manage', '{ enabled, settings }, whole. enabled needs a tenant_site row with a subdomain (422 code site). A reply address that isn\'t an email is refused (422 code reply_to, voucherSettingsProblems()), never stored empty. Sets loyalty_programmes.accounts_open to enabled && settings.accounts (setAccountsOpen()).'],
          ['GET /api/vouchers/catalog', 'view', 'Dishes and sections (the DishPicker shape), active venues, active order types.'],
          ['GET /api/vouchers/brand', 'view', 'The card designer\'s brand (V3): { name, logo_url, colours (brandColours()), fonts { heading, body } (null when shared/fonts.js lacks them), terms }.'],
          ['GET /api/vouchers/designs', 'view', 'Every design in order, each with problems (what stops it going on sale), its voucher count and missing_pictures (pictures on its card deleted from the Media library, left off).'],
          ['POST /api/vouchers/designs', 'manage', '{ name, kind, status?, product?, layout? }: a new design, last.'],
          ['GET /api/vouchers/designs/:designId', 'view', 'One design.'],
          ['PUT /api/vouchers/designs/:designId', 'manage', 'The whole design; product and layout required. The layout is refused by layoutProblems() (422 code layout) and its pictures must be the tenant\'s (422 code picture). A kind change gives the card the new kind\'s headline block (layoutForKind()).'],
          ['POST /api/vouchers/designs/:designId/copy', 'manage', 'A draft copy, last.'],
          ['PUT /api/vouchers/designs/order', 'manage', '{ ids }: every design once, in the new order (422 otherwise).'],
          ['DELETE /api/vouchers/designs/:designId', 'manage', 'Only while it has no vouchers.'],
        ]}
      />
      <P>
        Tests: <Mono>shared/test/vouchers.test.mjs</Mono>, <Mono>shared/test/voucherLayout.test.mjs</Mono>,{' '}
        <Mono>api/test/vouchers.test.mjs</Mono>, <Mono>api/test/vouchers-designer.test.mjs</Mono>; fixtures{' '}
        <Mono>api/test/support/fixtures/vouchers.mjs</Mono> (vouchers on, a money and an item design; kind designId).
      </P>
    </section>
  )
}
