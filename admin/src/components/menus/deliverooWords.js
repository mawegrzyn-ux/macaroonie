// The Deliveroo menu page in words. Relative imports only: api/test reads this file.

import { FILL_FIELDS } from '../../../../shared/deliveroo.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const items = n => n + (n === 1 ? ' item' : ' items')

/** The sentence under the page's name. counts: { all, changed, check, errors }, or null with no file open. */
export function deliverooSentence(counts) {
  if (!counts) return 'Bring your Deliveroo prices and allergens up to date from your menus, in one file.'
  const { all, changed, check, errors } = counts
  const left = [check ? items(check) + ' to match' : null, errors ? errors + (errors === 1 ? ' problem' : ' problems') + ' to put right' : null].filter(Boolean)
  return (changed ? (changed === all ? 'All ' + items(all) + ' change.' : changed + ' of ' + items(all) + (changed === 1 ? ' changes.' : ' change.')) : 'Nothing changes on ' + items(all) + '.')
    + (left.length ? ' ' + left.join(' and ') + '.' : '')
}

const ROUND = { 1: '1p', 5: '5p', 10: '10p', 50: '50p', 100: '£1' }

/** What the filling rules do, in a line. */
export function fillSays(s) {
  const pct = Number(s.price_uplift_pct) || 0
  const price = 'Menu price' + (pct ? ' plus ' + pct + '%' : '') + (pct && Number(s.price_round_pence) > 1 ? ', rounded ' + (s.price_round_mode === 'nearest' ? 'to the nearest ' : 'up to ') + ROUND[s.price_round_pence] : '')
  const on = FILL_FIELDS.filter(f => s.fill?.[f.key])
  if (!on.length) return 'Nothing is filled in from the menu.'
  const rest = on.filter(f => f.key !== 'delivery_price').map(f => (f.key === 'tax_rate' ? 'VAT' : f.label.charAt(0).toLowerCase() + f.label.slice(1)))
  return (s.fill.delivery_price ? price + '. ' : 'Prices are left alone. ') + (rest.length ? 'Also fills in the ' + list(rest) + '.' : '')
}
