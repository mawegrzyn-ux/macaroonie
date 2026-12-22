// src/reports/catalogue/vouchers.js
//
// Gift vouchers in the report catalogue (gift vouchers step P1;
// docs/VOUCHERS.md 11). V1 made this file with decisions only; P1 adds the
// subjects:
//
//   vouchers.vouchers  every voucher sold (activated): its number, design,
//                      kind, form, status, face value, balance now, where and
//                      how it was sold and when it expires. Printed cards not
//                      sold yet and website purchases never paid aren't
//                      vouchers to a report. Sold on the website or from the
//                      office is Head office (no venue, D12).
//   vouchers.history   every movement of value (voucher_history's value
//                      kinds, and the shortfall note for what an adjust past
//                      the balance couldn't take): sold, redeemed, given
//                      back, expired, put back, adjusted, cancelled, lost.
//                      Its venue is where it happened; the voucher's venue
//                      (voucher.sold_place, Sold where) is where it was sold, so the two
//                      side by side are the cross-venue settlement.
//   vouchers.sales     website and office purchases (voucher_sales). A till
//                      sells vouchers on a check (till.checks' Gift vouchers
//                      sold), not here.
//   vouchers.designs   what is sold, to group by.
//   vouchers.balances  the liability: each voucher with value left as at the
//                      end of the period (now, for a period not over yet),
//                      worked out by voucherSvc.balancesAt(), the rows of
//                      liabilityAt(), the one balance function (work
//                      voucher_balances, work/vouchers.js).
//
// Nothing a guest gave (names, emails, the message) and no code or token is
// read: the voucher number names a voucher.

import { subject, text, number, money, yesno, choice, moment, date, percent, sum, count, ratio, one, many } from './define.js'
import { STATUS_WORDS, KIND_WORDS, SELL_WORDS, SPEND_WORDS, HISTORY_WORDS, DESIGN_STATUS_WORDS, SALE_STATUS_WORDS, PAID_BY_WORDS } from '../../../../shared/vouchers.js'

/** Where these subjects come in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 95

const FORM_WORDS = { digital: 'Digital', card: 'Printed card' }
const VAT_WORDS = { mpv: 'VAT when spent (money)', spv: 'VAT paid when sold (item)' }
const CHANNEL_WORDS = { ...SELL_WORDS, ...SPEND_WORDS }
const SOURCE_WORDS = {
  check: 'A till check', order: 'An online order', sale: 'A purchase', hold: 'A kiosk or till hold', refund: 'A refund',
  payment: 'An Other voucher payment', dispute: 'A card dispute', staff: 'Staff', expiry: 'Expiry', batch: 'A printed card run',
}
// The value kinds (shared/vouchers.js VALUE_KINDS) and the shortfall note.
const MOVES = "{t}.kind IN ('issue', 'redeem', 'credit', 'expire', 'reinstate', 'adjust', 'cancel', 'shortfall')"
const HELD = "{t}.status IN ('active', 'frozen')"
const SOLD_PLACE = "COALESCE({venue}.name, 'Head office')"
const SALE_PAID = '{t}.paid_at IS NOT NULL'

const giftWords = ['gift card', 'gift voucher']

export const subjects = [
  subject({
    key: 'vouchers.vouchers',
    label: 'Gift vouchers',
    one: 'gift voucher',
    module: 'vouchers',
    about: 'Every gift voucher sold: its number, design, kind, status, face value and what is left on it, where and how it was sold, and when it expires. Sold on the website or from the office is Head office. Printed cards not sold yet aren\'t counted.',
    from: 'vouchers',
    where: '{t}.activated_at IS NOT NULL',
    name: 'voucher_no',
    venue: 'sold_venue_id',
    date: { sql: '({t}.activated_at AT TIME ZONE {tz})::date', bound: '{t}.activated_at', label: 'Day sold' },
    open: { page: '/vouchers?voucher=:id', module: 'vouchers', label: 'Open the voucher' },
    fields: {
      voucher_no: text('voucher_no', { label: 'Voucher number' }),
      kind: choice('kind', KIND_WORDS, { label: 'Kind' }),
      form: choice('form', FORM_WORDS, { label: 'Form' }),
      status: choice('status', STATUS_WORDS, { label: 'Status' }),
      face_value: money('face_value_pence', { label: 'Face value', synonyms: ['voucher value'] }),
      balance: money('balance_pence', { label: 'Balance', about: 'What is left on it now.', synonyms: ['value left', 'remaining balance'] }),
      uses_left: number('uses_left', { label: 'Uses left', decimals: 0, adds: true, about: 'An item voucher: 1 until it is spent.' }),
      sold_channel: choice('sold_channel', SELL_WORDS, { label: 'Sold through' }),
      sold_place: text({ sql: SOLD_PLACE }, { label: 'Sold where', about: 'The venue that sold it, or Head office for the website and the office.' }),
      sold_at: moment('activated_at', { label: 'Time sold' }),
      expires_at: moment('expires_at', { label: 'Expires' }),
      expires_on: date({ sql: '({t}.expires_at AT TIME ZONE {tz})::date' }, { label: 'Expiry day' }),
      days_left: number({ sql: "CASE WHEN {t}.expires_at IS NULL THEN NULL ELSE GREATEST(0, ceil(extract(epoch FROM ({t}.expires_at - now())) / 86400))::int END" }, { label: 'Days to expiry', decimals: 0 }),
      expiring_soon: yesno({ sql: "(" + HELD + " AND {t}.balance_pence > 0 AND COALESCE({t}.expires_at > now() AND {t}.expires_at <= now() + interval '30 days', false))" }, { label: 'Expiring in 30 days', about: 'Active or on hold, with value left, and it expires in the next 30 days.' }),
      last_used_at: moment('last_used_at', { label: 'Last used' }),
      ended_at: moment('ended_at', { label: 'Ended' }),
      has_account: yesno({ sql: '({t}.holder_account_id IS NOT NULL)' }, { label: 'On a guest account', about: 'Its holder has added it to their guest account.' }),
      vat: choice('vat_kind', VAT_WORDS, { label: 'VAT treatment' }),
      vat_rate: percent('vat_rate', { label: 'VAT rate' }),
      delivered_at: moment('delivered_at', { label: 'Emailed at' }),
      opened: yesno({ sql: '({t}.first_viewed_at IS NOT NULL)' }, { label: 'Page opened' }),
      views: number('views', { label: 'Page views', decimals: 0, adds: true }),
      deliver_on: date('deliver_on', { label: 'Send day' }),
      deliver_at: moment('deliver_at', { label: 'Send time' }),
      first_viewed_at: moment('first_viewed_at', { label: 'First opened' }),
      cancel_reason: text('cancel_reason', { label: 'Why cancelled' }),
      made_at: moment('created_at', { label: 'Made at' }),
      changed_at: moment('updated_at', { label: 'Last changed' }),
    },
    measures: {
      vouchers: count({ label: 'Vouchers', synonyms: giftWords }),
      face_value_total: sum('face_value_pence', { type: 'money', label: 'Face value' }),
      outstanding: sum('balance_pence', { type: 'money', label: 'Value left now', where: HELD, about: 'What is left now on vouchers that are active or on hold (the period picks the day they were sold). What was owed at a date is Gift voucher liability.' }),
      held: count({ label: 'Vouchers with value left', where: HELD + ' AND {t}.balance_pence > 0' }),
      expiring_value: sum('balance_pence', {
        type: 'money', label: 'Value expiring in 30 days',
        where: HELD + " AND {t}.balance_pence > 0 AND {t}.expires_at > now() AND {t}.expires_at <= now() + interval '30 days'",
      }),
      used_up: count({ label: 'Used up', where: "{t}.status = 'used'" }),
      expired: count({ label: 'Expired', where: "{t}.status = 'expired'" }),
      on_accounts: count({ label: 'On a guest account', where: '{t}.holder_account_id IS NOT NULL' }),
      average_face: ratio('face_value_total', 'vouchers', { type: 'money', label: 'Average face value' }),
    },
    links: {
      design: one('vouchers.designs', 'design_id', { label: 'Design' }),
      sale: one('vouchers.sales', 'sale_id', { label: 'Purchase' }),
      history: many('vouchers.history', 'voucher_id', { label: 'Movements' }),
    },
    list: ['voucher_no', 'date', 'design.name', 'kind', 'status', 'face_value', 'balance', 'sold_place', 'expires_on'],
    sort: [{ by: 'sold_at', dir: 'desc' }],
    // The code and the page's token, the rules at issue, the people (names,
    // emails, the message), the guest account that bought it, the run of
    // printed cards, the till check and who sold it, and the currency (one).
    skip: ['code_hash', 'code_hint', 'code_secret', 'page_token_hash', 'rules', 'buyer_name', 'from_name',
      'buyer_email_hash', 'buyer_email_hint', 'buyer_email_secret', 'recipient_name', 'recipient_email_hash',
      'recipient_email_hint', 'recipient_email_secret', 'message', 'buyer_account_id', 'batch_id', 'sold_check_id',
      'sold_by', 'currency'],
  }),

  subject({
    key: 'vouchers.history',
    label: 'Gift voucher movements',
    one: 'movement',
    module: 'vouchers',
    about: 'Every movement of value on gift vouchers: sold, redeemed, given back, expired, put back, adjusted, cancelled, and what an adjust couldn\'t take. Its venue is where it happened (none for the website, the office or expiry); the voucher\'s Sold where is where it was sold.',
    from: 'voucher_history',
    where: MOVES,
    venue: 'venue_id',
    date: { sql: '({t}.created_at AT TIME ZONE {tz})::date', bound: '{t}.created_at', label: 'Day' },
    open: 'voucher',
    fields: {
      at: moment('created_at', { label: 'At' }),
      kind: choice('kind', HISTORY_WORDS, { label: 'What happened' }),
      amount: money('amount_pence', { label: 'Change in value', adds: false, about: 'Plus when value went on the voucher, minus when it came off.' }),
      uses: number('uses', { label: 'Change in uses', decimals: 0, adds: false }),
      lost: money('lost_pence', { label: 'Couldn\'t be taken' }),
      channel: choice('channel', CHANNEL_WORDS, { label: 'Channel' }),
      source: choice('source_kind', SOURCE_WORDS, { label: 'Through' }),
      note: text('note', { label: 'Note' }),
    },
    measures: {
      movements: count({ label: 'Movements' }),
      sold_count: count({ label: 'Vouchers sold', where: "{t}.kind = 'issue'", synonyms: giftWords }),
      sold: sum('amount_pence', { type: 'money', label: 'Sold', where: "{t}.kind = 'issue'", about: 'The value put on vouchers when they were sold.', synonyms: ['gift vouchers sold', 'gift cards sold'] }),
      redemptions: count({ label: 'Redemptions', where: "{t}.kind = 'redeem'" }),
      redeemed: sum({ sql: '-{t}.amount_pence' }, {
        type: 'money', label: 'Redeemed', where: "{t}.kind IN ('redeem', 'credit')",
        about: 'Value spent off vouchers, less what was given back to them (a refund or a check reopened).', synonyms: ['vouchers spent', 'gift voucher redemptions'],
      }),
      given_back: sum('amount_pence', { type: 'money', label: 'Given back', where: "{t}.kind = 'credit'" }),
      expired: sum({ sql: '-{t}.amount_pence' }, { type: 'money', label: 'Expired', where: "{t}.kind = 'expire'", about: 'Value left on vouchers when they expired (breakage).', synonyms: ['breakage'] }),
      put_back: sum('amount_pence', { type: 'money', label: 'Put back', where: "{t}.kind = 'reinstate'", about: 'Expired value put back when a voucher was extended.' }),
      adjusted: sum('amount_pence', { type: 'money', label: 'Adjusted', where: "{t}.kind = 'adjust'", about: 'Staff changes to balances: plus or minus.' }),
      cancelled: sum({ sql: '-{t}.amount_pence' }, { type: 'money', label: 'Cancelled', where: "{t}.kind = 'cancel'", about: 'Value taken off when vouchers were cancelled.' }),
      lost_total: sum('lost_pence', { type: 'money', label: 'Lost', where: "{t}.kind = 'shortfall'", about: 'What an adjust past a voucher\'s balance couldn\'t take.' }),
      change: sum('amount_pence', { type: 'money', label: 'Change in value owed', about: 'Everything put on vouchers less everything taken off: the change in the liability.' }),
    },
    links: {
      voucher: one('vouchers.vouchers', 'voucher_id', { label: 'Voucher' }),
    },
    list: ['at', 'voucher.voucher_no', 'kind', 'amount', 'venue.name', 'channel', 'note'],
    sort: [{ by: 'at', dir: 'desc' }],
    // What it came from (a check, order, hold or payment id) and who did it.
    skip: ['source_id', 'created_by'],
  }),

  subject({
    key: 'vouchers.sales',
    label: 'Gift voucher purchases',
    one: 'purchase',
    module: 'vouchers',
    about: 'Gift vouchers bought on the website or issued from the office, one row a purchase (a till sells vouchers on its checks instead). Its day is the day it was paid, or made when it never was. Bought on the website is Head office: it belongs to no venue.',
    from: 'voucher_sales',
    date: { sql: '(COALESCE({t}.paid_at, {t}.created_at) AT TIME ZONE {tz})::date', label: 'Day paid' },
    open: { page: '/vouchers?tab=sales&sale=:id', module: 'vouchers', label: 'Open the purchase' },
    fields: {
      channel: choice('channel', SELL_WORDS, { label: 'Sold through' }),
      status: choice('status', SALE_STATUS_WORDS, { label: 'Status' }),
      total: money('total_pence', { label: 'Total' }),
      vat: money('vat_pence', { label: 'VAT' }),
      platform_fee: money('platform_fee_pence', { label: 'Platform fee' }),
      refunded: money('refunded_pence', { label: 'Refunded' }),
      paid: yesno({ sql: '(' + SALE_PAID + ')' }, { label: 'Paid' }),
      paid_at: moment('paid_at', { label: 'Paid at' }),
      paid_by: choice('paid_by', PAID_BY_WORDS, { label: 'Paid by (office)' }),
      reference: text('reference', { label: 'Reference' }),
      made_at: moment('created_at', { label: 'Made at' }),
      changed_at: moment('updated_at', { label: 'Last changed' }),
    },
    measures: {
      purchases: count({ label: 'Purchases', where: SALE_PAID, about: 'Purchases that were paid.' }),
      takings: sum('total_pence', { type: 'money', label: 'Takings', where: SALE_PAID }),
      vat_total: sum('vat_pence', { type: 'money', label: 'VAT', where: SALE_PAID }),
      fees: sum('platform_fee_pence', { type: 'money', label: 'Platform fees', where: SALE_PAID }),
      refunds: sum('refunded_pence', { type: 'money', label: 'Refunded', where: SALE_PAID }),
      net_takings: sum({ sql: '{t}.total_pence - {t}.refunded_pence' }, { type: 'money', label: 'Takings less refunds', where: SALE_PAID }),
      given_up: count({ label: 'Not paid', where: "{t}.status IN ('failed', 'expired')" }),
      average_purchase: ratio('takings', 'purchases', { type: 'money', label: 'Average purchase' }),
    },
    links: {
      vouchers: many('vouchers.vouchers', 'sale_id', { label: 'Vouchers' }),
    },
    list: ['date', 'channel', 'status', 'total', 'refunded', 'paid_by'],
    sort: [{ by: 'made_at', dir: 'desc' }],
    // Whose Stripe account took it (not where it was sold: Head office), the
    // payment's references and tokens, what was bought (its vouchers), the
    // refunds and disputes as recorded, the buyer, what they agreed to, who
    // issued it.
    skip: ['venue_id', 'items', 'stripe_account', 'stripe_livemode', 'gateway_ref', 'status_token_hash', 'refunds', 'disputes',
      'buyer_name', 'buyer_email_hash', 'buyer_email_hint', 'buyer_email_secret', 'customer_id', 'account_id', 'consent', 'created_by'],
  }),

  subject({
    key: 'vouchers.designs',
    label: 'Gift voucher designs',
    one: 'design',
    module: 'vouchers',
    about: 'What the group sells as gift vouchers: money or item, draft, on sale or retired.',
    from: 'voucher_designs',
    name: 'name',
    open: { page: '/vouchers?design=:id', module: 'vouchers', label: 'Open the design' },
    fields: {
      name: text('name'),
      kind: choice('kind', KIND_WORDS, { label: 'Kind' }),
      status: choice('status', DESIGN_STATUS_WORDS, { label: 'Status' }),
      made_at: moment('created_at', { label: 'Made at' }),
      saved_at: moment('updated_at', { label: 'Last saved' }),
    },
    measures: { designs: count({ label: 'Designs' }) },
    links: {
      vouchers: many('vouchers.vouchers', 'design_id', { label: 'Vouchers' }),
    },
    list: ['name', 'kind', 'status', 'saved_at'],
    sort: [{ by: 'name', dir: 'asc' }],
    // What it sells and the card's layout (the designer's), its place in the
    // list and who made it.
    skip: ['product', 'layout', 'sort_order', 'created_by'],
  }),

  subject({
    key: 'vouchers.balances',
    label: 'Gift voucher liability',
    one: 'voucher balance',
    module: 'vouchers',
    about: 'What the group owes on its gift vouchers as at the end of the period (now, for a period not over yet): each voucher with value left then, its value, the VAT already paid when item vouchers were sold, and the value less that VAT. A venue picked shows the vouchers it sold: the website\'s and the office\'s are Head office, shown only with every venue.',
    from: { work: 'voucher_balances', tables: ['vouchers', 'voucher_history', 'voucher_designs'] },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'As at' },
    open: 'voucher',
    fields: {
      kind: choice('kind', KIND_WORDS, { label: 'Kind' }),
      sold_channel: choice('sold_channel', SELL_WORDS, { label: 'Sold through' }),
      sold_place: text({ sql: SOLD_PLACE }, { label: 'Sold where' }),
      gross: money('gross', { label: 'Value left' }),
      spv_vat: money('spv_vat', { label: 'VAT paid when sold' }),
      net: money('net', { label: 'Value less VAT paid' }),
    },
    measures: {
      vouchers: count({ label: 'Vouchers with value left' }),
      liability: sum('gross', { type: 'money', label: 'Liability', about: 'What is left on vouchers.', synonyms: ['outstanding vouchers', 'voucher liability', 'gift card liability', 'deferred revenue'] }),
      spv_vat_total: sum('spv_vat', { type: 'money', label: 'VAT paid when sold', about: 'The VAT already paid when item vouchers were sold, in what is left on them.' }),
      net_liability: sum('net', { type: 'money', label: 'Liability less VAT paid' }),
    },
    links: {
      voucher: one('vouchers.vouchers', 'voucher_id', { label: 'Voucher' }),
      design: one('vouchers.designs', 'design_id', { label: 'Design' }),
    },
    list: ['date', 'voucher.voucher_no', 'design.name', 'kind', 'sold_place', 'gross', 'spv_vat', 'net'],
    sort: [{ by: 'gross', dir: 'desc' }],
  }),
]

/** This area's tables that no subject reads, and why (decisions.js gathers them). */
export const decisions = {
  // How the group sells vouchers: on or off, guest accounts, words, the send hour.
  settings: ['voucher_settings'],
  out: {
    // A run of printed cards (V4, migration 328): its cards are vouchers
    // (form card), reported with the vouchers; the run itself is how many
    // were made and who downloaded the files.
    'Print runs: their cards are reported as vouchers': ['voucher_batches'],
    // The voucher emails' outbox (V5, migration 329): each email waiting, sent
    // or given up, with its tries; a voucher's drawer lists them and Today
    // (P2) the ones that couldn't be sent. Nothing to count.
    // Holds and till sales reserved for a check (V6, migration 330): each
    // reserved, used or released within minutes, the spend and the sale itself
    // recorded in voucher_history. Nothing to count.
    'Working state that changes from minute to minute': ['voucher_emails', 'voucher_holds', 'voucher_issues'],
    // Wrong codes counted per device (V6) to lock a guesser out (D14).
    'Tokens, codes and sessions': ['voucher_tries'],
  },
}
