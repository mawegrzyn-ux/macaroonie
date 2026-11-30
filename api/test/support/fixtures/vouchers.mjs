// Gift vouchers (migration 327): Vouchers on (the website fixture gave the
// tenant its site address), a money design on sale and an item design on
// sale for the menus fixture's dish, eaten in. Later steps add an issued
// voucher (V2), a batch (V4), an email (V5), a hold and an issue (V6) and a
// website sale (W1). Hands on made.voucherDesigns.
export const order = 205

// The tenant sweep's id kinds for this area's named id parameters.
export const kinds = { designId: ['voucher_designs'] }

export async function fill(ctx) {
  const { mark, made, ids, step, put, post, get } = ctx
  const settings = await step('voucher settings', () => get('/api/vouchers/settings'))
  if (settings) {
    // Guest accounts left as the loyalty fixture has them (accounts: false
    // keeps loyalty_programmes.accounts_open off): loyalty.test.mjs fills a
    // tenant without loyalty and starts from accounts closed.
    await step('vouchers on', () => put('/api/vouchers/settings', {
      enabled: true, settings: { ...settings.settings, accounts: false, site: { title: mark + ' Gift vouchers', intro: mark + ' treat someone' } },
    }))
  }
  const giftCard = await step('voucher money design', () => post('/api/vouchers/designs', {
    name: mark + ' Gift card', kind: 'money', status: 'on_sale', layout: {},
    product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 }, venue_ids: null, description: mark + ' for any meal' },
  }))
  const tax = made.dish ? await step('voucher order types', () => get('/api/tax-rates')) : null
  const eatIn = tax?.order_types?.find(t => t.name === 'Eat in')
  const item = made.dish && eatIn ? await step('voucher item design', () => post('/api/vouchers/designs', {
    name: mark + ' Pad Thai for two', kind: 'item', status: 'on_sale', layout: {},
    product: {
      amounts: [2500], venue_ids: [ctx.V],
      item: { label: mark + ' Pad Thai for two', item_ids: [made.dish.id], qty: 2, order_type_ids: [eatIn.id] },
    },
  })) : null
  made.voucherDesigns = { money: giftCard, item }
  if (giftCard) ids.voucherDesign = giftCard.id
}
