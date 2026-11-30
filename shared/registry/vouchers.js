// shared/registry/vouchers.js: the Vouchers area's business objects
// (shared/registry/index.js says what a record holds). Gift vouchers step
// V1 (migration 327) has the designs, V2 the vouchers themselves (the
// Vouchers tab); their report subjects, Pepper's tools and forms come in P1
// and P2.

export const objects = [
  {
    key: 'vouchers.vouchers', label: 'Gift voucher', plural: 'Gift vouchers', words: ['gift card', 'voucher balance', 'voucher number'],
    table: 'vouchers', subjects: [],
    page: '/vouchers',
    open: { page: '/vouchers', with: ['tab'] },
  },
  {
    key: 'vouchers.designs', label: 'Gift voucher design', plural: 'Gift voucher designs', words: ['voucher product', 'gift card design'],
    table: 'voucher_designs', subjects: [],
    page: '/vouchers',
    open: { page: '/vouchers', with: ['tab'] },
  },
]
