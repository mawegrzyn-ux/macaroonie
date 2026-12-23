// shared/amounts.js: an amount as somebody typed it, read one way everywhere
// (the cash-up, pay and tips, the plain forms, menu prices, the kit's number
// box). A box that drops the comma turns "12,50" into 1250.
//
//   amountKeys(text)   what a box keeps of what is typed: the comma too
//   readAmount(v)      the number it is, 0 when it isn't an amount
//   isAmount(v)        is it one (for a form that says "A number")
//   rateKeys(text)     a percentage, a multiplier, points: a comma is a point

/** What an amount's box keeps of what is typed: the comma too, until it is read. `minus`: it can be below 0. */
export const amountKeys = (text, { minus = true } = {}) => String(text).replace(minus ? /[^0-9.,-]/g : /[^0-9.,]/g, '')

/** "£1,240.50", "12,50" and "1.240,50" as Number() reads them. */
function plain(v) {
  const t = String(v ?? '').replace(/[^0-9.,-]/g, '')
  if (!/,\d{1,2}$/.test(t)) return t.replace(/,/g, '')
  const at = t.lastIndexOf(',')
  return t.slice(0, at).replace(/[.,]/g, '') + '.' + t.slice(at + 1)
}

/**
 * An amount as it was typed, as a number: "£1,240.50", "12,50" and "1.240,50"
 * alike. A last comma with one or two digits after it is a decimal comma (a
 * keypad set to a region that writes them so); any other comma parts the
 * thousands. 0 when it isn't an amount.
 */
export function readAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const n = parseFloat(plain(v))
  return Number.isNaN(n) ? 0 : n
}

/** Is what was typed an amount: digits, a point, commas, a minus in front, a pound sign and nothing else. */
export function isAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v)
  const t = String(v ?? '')
  return /\d/.test(t) && /^[\s£]*-?[\s£\d.,]*$/.test(t) && Number.isFinite(Number(plain(t)))
}

/** What the box of a percentage, a multiplier or points keeps: they have no thousands, so a comma is a point, and only the first counts. */
export function rateKeys(text) {
  const [whole, ...rest] = String(text).replace(/,/g, '.').replace(/[^0-9.]/g, '').split('.')
  return rest.length ? whole + '.' + rest.join('') : whole
}
