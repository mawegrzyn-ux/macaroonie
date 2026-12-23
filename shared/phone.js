// Phone numbers as people type them: with spaces, with 0 or with +44. One
// rule for finding a customer or a booking by one (the Customers page, the
// Bookings list, the booking window) and for saying two are the same.

const digits = v => String(v ?? '').replace(/\D/g, '')

/**
 * What makes two numbers the same: the last ten digits. '' when there are
 * fewer than seven, or all are one digit (0000000 typed to get past the box is
 * nobody's number).
 */
export function phoneKey(v) {
  const d = digits(v)
  return d.length < 7 || /^(\d)\1+$/.test(d) ? '' : d.slice(-10)
}

/**
 * The digits to look for when what was typed is a phone number or the start of
 * one, else null: "0770 090 0111", "+44 7700" and "900111" all find
 * 07700900111. Three digits at least.
 */
export function phoneSearch(typed) {
  const q = String(typed ?? '').trim()
  if (!q || !/^[\d\s()+.-]+$/.test(q)) return null
  let d = digits(q)
  if (d.length < 3) return null
  if (/^\s*(\+|00)\s*44/.test(q)) d = d.replace(/^(00)?44/, '')
  d = d.replace(/^0+/, '')
  if (d.length > 10) d = d.slice(-10)
  return d.length >= 3 ? d : null
}

/** Whether a stored number holds what was typed (phoneSearch()'s answer). */
export const phoneHas = (stored, find) => !!find && digits(stored).includes(find)
