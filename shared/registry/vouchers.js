// shared/registry/vouchers.js: the Vouchers area's business objects
// (shared/registry/index.js says what a record holds). Gift vouchers step
// V1 (migration 327) has the designs; the vouchers themselves, with their
// report subjects, Pepper's tools and forms, come in V2, P1 and P2.

export const objects = [
  {
    key: 'vouchers.designs', label: 'Gift voucher design', plural: 'Gift voucher designs', words: ['voucher product', 'gift card design'],
    table: 'voucher_designs', subjects: [],
    page: '/vouchers',
    open: { page: '/vouchers', with: ['tab'] },
  },
]
