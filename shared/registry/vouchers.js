// shared/registry/vouchers.js: the Vouchers area's business objects
// (shared/registry/index.js says what a record holds). Gift vouchers step
// V1 (migration 327) has the designs, V2 the vouchers themselves (the
// Vouchers tab); their report subjects come in P1 and Pepper's tools in P2.

export const objects = [
  {
    key: 'vouchers.vouchers', label: 'Gift voucher', plural: 'Gift vouchers', words: ['gift card', 'voucher balance', 'voucher number'],
    table: 'vouchers', subjects: ['vouchers.vouchers', 'vouchers.history', 'vouchers.balances'],
    page: '/vouchers',
    open: { page: '/vouchers', with: ['tab'] },
    actions: ['resend_voucher', 'extend_voucher', 'cancel_voucher'],
  },
  {
    key: 'vouchers.designs', label: 'Gift voucher design', plural: 'Gift voucher designs', words: ['voucher product', 'gift card design'],
    table: 'voucher_designs', subjects: ['vouchers.designs'],
    page: '/vouchers',
    open: { page: '/vouchers', with: ['tab'] },
  },
]

/** Report subjects that are no business object (shared/registry/index.js). */
export const notObjects = {
  'Purchases are how vouchers were sold: each opens on the Gift vouchers page': ['vouchers.sales'],
}
