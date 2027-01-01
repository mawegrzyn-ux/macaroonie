// How the week's wages are laid out in the width the list has (WagesTable.jsx):
//   row       one line a person, every column beside the next
//   two-line  the amounts on one line, Notes and the bin on a line below it
//   cards     a card a person
// Worked out from the columns themselves: a fixed 640 px for the whole row was
// too little once Bank joined, and on a tablet held upright Notes and the bin
// hung outside the list's background.
// No imports: api/test reads this file.

// Each column's narrowest width in rem, and what it grows by when there is room.
const ROW = { name: [7, '1.2fr'], total: [6.5], bank: [6.5], paid: [10], day: [7], notes: [7, '1fr'], bin: [3] }
const TWO = { name: [6.5, '1fr'], total: [6], bank: [6], paid: [10], day: [7] }
const GAP = 0.5        // between two columns (gap-2)
const SIDES = 1        // px-2 on both sides of a row
const BORDER = 2       // px: the list's own, both sides

const pick = (cols, { bank, bin }) => Object.entries(cols).filter(([k]) => (k !== 'bank' || bank) && (k !== 'bin' || bin)).map(([, c]) => c)
const needs = (cols, rem) => (cols.reduce((s, [min]) => s + min, 0) + GAP * (cols.length - 1) + SIDES) * rem + BORDER
const template = cols => cols.map(([min, grow]) => (grow ? `minmax(${min}rem,${grow})` : min + 'rem')).join(' ')

/**
 * @param width  px the list has (null: not measured yet)
 * @param bank   the Bank column shows
 * @param bin    people can be taken off the week
 * @param rem    px of 1rem on this screen (bigger when the device's letters are)
 * @returns { shape, columns }  columns: the row's grid-template-columns, null for cards
 */
export function wagesShape(width, { bank = true, bin = true, rem = 16 } = {}) {
  for (const [shape, cols] of [['row', pick(ROW, { bank, bin })], ['two-line', pick(TWO, { bank, bin })]]) {
    if (width != null && width >= needs(cols, rem)) return { shape, columns: template(cols) }
  }
  return { shape: 'cards', columns: null }
}
