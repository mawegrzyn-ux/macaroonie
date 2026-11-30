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
          ['voucher_designs', 'What is sold: name, kind money | item, status draft | on_sale | retired, product (normaliseProduct()), layout (the card, from V3), sort_order.'],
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

      <H3>Voucher routes</H3>
      <DataTable
        head={['Route', 'Level', 'What it does']}
        rows={[
          ['GET /api/vouchers/settings', 'view', 'The settings, the site address ({ slug } or null), accounts_open, programme_on.'],
          ['PUT /api/vouchers/settings', 'manage', '{ enabled, settings }, whole. enabled needs a tenant_site row with a subdomain (422 code site). A reply address that isn\'t an email is refused (422 code reply_to, voucherSettingsProblems()), never stored empty. Sets loyalty_programmes.accounts_open to enabled && settings.accounts (setAccountsOpen()).'],
          ['GET /api/vouchers/catalog', 'view', 'Dishes and sections (the DishPicker shape), active venues, active order types.'],
          ['GET /api/vouchers/designs', 'view', 'Every design in order, each with problems (what stops it going on sale) and its voucher count.'],
          ['POST /api/vouchers/designs', 'manage', '{ name, kind, status?, product?, layout? }: a new design, last.'],
          ['GET /api/vouchers/designs/:designId', 'view', 'One design.'],
          ['PUT /api/vouchers/designs/:designId', 'manage', 'The whole design; product and layout required.'],
          ['POST /api/vouchers/designs/:designId/copy', 'manage', 'A draft copy, last.'],
          ['PUT /api/vouchers/designs/order', 'manage', '{ ids }: every design once, in the new order (422 otherwise).'],
          ['DELETE /api/vouchers/designs/:designId', 'manage', 'Only while it has no vouchers.'],
        ]}
      />
      <P>
        Tests: <Mono>shared/test/vouchers.test.mjs</Mono>, <Mono>api/test/vouchers.test.mjs</Mono>; fixtures{' '}
        <Mono>api/test/support/fixtures/vouchers.mjs</Mono> (vouchers on, a money and an item design; kind designId).
      </P>
    </section>
  )
}
