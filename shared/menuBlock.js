// shared/menuBlock.js
//
// The website's inline menu block, the one rule for its prices: the site's
// partial (api/src/views/site/blocks/menu_inline.eta, as it.siteBlocks) and
// the page builder's preview (MenuInlineCanvas in
// admin/src/components/website-builder/canvas/dataBlocks.jsx) both call it,
// so the builder shows the prices the site shows.
//
// Prices follow online ordering (shared/orderPricing.js): a dish priced by
// its options shows "from" its cheapest price, an option that adds to the
// price shows "+", an included option (no price or 0) shows none, and the
// menu's own "hide unpriced options" setting leaves those options out. The
// money is in the venue's currency (venues.currency), not always pounds.

import { itemChoices, variantRules, fromPrice, priceVaries, comboMenuPrice, optionPriceText, formatPence } from './orderPricing.js'

// The currency a menu's prices are shown in: the menu's own location's,
// else the page's location's, else the group's first active location's, else
// GBP (menus have no currency of their own). venues: the active locations,
// [{ id, currency }].
export function menuCurrency(menu, pageVenue, venues) {
  const list = Array.isArray(venues) ? venues : []
  const own = menu && menu.venue_id ? list.find(v => v && v.id === menu.venue_id) : null
  return (own && own.currency) || (pageVenue && pageVenue.currency) ||
    (list[0] && list[0].currency) || 'GBP'
}

// One dish as the block shows it:
//   price:  the headline price text ('' when there is none or prices are hidden)
//   groups: its options, [{ name, options: [{ label, price }] }]; a dish's own
//           variants come first with no name. A combo shows no options.
export function menuItemPrices(item, menu, { currency = 'GBP', hidePrices = false } = {}) {
  const money = p => formatPence(p, currency)
  if (item && item.kind === 'combo') {
    const c = comboMenuPrice(item, menu)
    return { price: hidePrices || c.pence == null ? '' : (c.from ? 'from ' : '') + money(c.pence), groups: [] }
  }
  const choices = itemChoices(item || {}, variantRules(menu))
  const p = fromPrice(item, choices)
  const price = hidePrices || p == null ? '' : (priceVaries(item, choices) ? 'from ' : '') + money(p)
  const groups = choices.map(c => ({
    name: c.key === 'variants' ? '' : (c.name || ''),
    options: c.options.map(o => ({ label: o.label, price: hidePrices ? '' : optionPriceText(c, o, money) })),
  }))
  return { price, groups }
}
