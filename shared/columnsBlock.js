// shared/columnsBlock.js
//
// The Columns block's layout, one rule for the site (blocks/columns.eta) and
// the page builder (canvas/blockCanvas.jsx ColumnsCanvas): how wide each
// column is (its ratio), the gap and alignment, when the columns stack into
// one, and their order once stacked. Website builder step L1
// (docs/WEBSITE_BUILDER.md), 4 Dec 2026.
//
// Stacking follows the block's own width (a container query on the block),
// not the browser window, so a Columns block stacks in a narrow pop-up and
// in the builder's mobile preview as on a phone.

export const COLUMN_GAPS = { tight: 16, normal: 32, wide: 56 }
export const COLUMN_ALIGN = { top: 'start', center: 'center', bottom: 'end', stretch: 'stretch' }
// The block width at or under which the columns stack (0: never).
export const STACK_AT = { mobile: 700, tablet: 900, never: 0 }
const BACKGROUNDS = {
  surface: { bg: 'var(--c-surface)', fg: null },
  accent:  { bg: 'var(--c-accent)', fg: '#fff' },
}

// The widths a row can have, by its number of columns, as parts of the row.
export const COLUMN_RATIOS = {
  2: [
    { value: 'equal', label: 'Equal',        parts: [1, 1] },
    { value: '1-2',   label: '1/3 and 2/3',  parts: [1, 2] },
    { value: '2-1',   label: '2/3 and 1/3',  parts: [2, 1] },
    { value: '1-3',   label: '1/4 and 3/4',  parts: [1, 3] },
    { value: '3-1',   label: '3/4 and 1/4',  parts: [3, 1] },
  ],
  3: [
    { value: 'equal', label: 'Equal',        parts: [1, 1, 1] },
    { value: '1-2-1', label: 'Wide middle',  parts: [1, 2, 1] },
    { value: '2-1-1', label: 'Wide left',    parts: [2, 1, 1] },
    { value: '1-1-2', label: 'Wide right',   parts: [1, 1, 2] },
  ],
}

// Each column's share of the row. A ratio that doesn't fit the number of
// columns (the count changed) is equal widths.
export function columnParts(count, ratio) {
  const n = Math.max(0, Math.floor(Number(count) || 0))
  const found = (COLUMN_RATIOS[n] || []).find(r => r.value === ratio)
  return found ? found.parts.slice() : Array.from({ length: n }, () => 1)
}

// Where each column goes once stacked (0 first), from mobile_order: column
// ids in the order wanted. An id no column has, or one given twice, is left
// out; a column not in the list follows the listed ones, in the row's order.
export function stackOrder(columns, mobileOrder) {
  const cols = Array.isArray(columns) ? columns : []
  const ids = cols.map(c => (c && c.id != null ? String(c.id) : null))
  const wanted = []
  for (const id of (Array.isArray(mobileOrder) ? mobileOrder : [])) {
    const i = ids.indexOf(String(id))
    if (i >= 0 && !wanted.includes(i)) wanted.push(i)
  }
  for (let i = 0; i < cols.length; i++) if (!wanted.includes(i)) wanted.push(i)
  const order = new Array(cols.length)
  wanted.forEach((col, place) => { order[col] = place })
  return order
}

export function columnsLayout(data) {
  const d = data || {}
  const cols = Array.isArray(d.columns) ? d.columns : []
  const parts = columnParts(cols.length, d.ratio)
  const order = stackOrder(cols, d.mobile_order)
  const stackAt = Object.hasOwn(STACK_AT, d.stackOn) ? STACK_AT[d.stackOn] : STACK_AT.mobile
  return {
    columns: cols.map((c, i) => ({ ...c, order: order[i] })),
    template: parts.length ? parts.map(p => 'minmax(0, ' + p + 'fr)').join(' ') : 'minmax(0, 1fr)',
    gap: Object.hasOwn(COLUMN_GAPS, d.gap) ? COLUMN_GAPS[d.gap] : COLUMN_GAPS.normal,
    alignItems: Object.hasOwn(COLUMN_ALIGN, d.align) ? COLUMN_ALIGN[d.align] : COLUMN_ALIGN.top,
    stackAt,
    background: Object.hasOwn(BACKGROUNDS, d.background) ? BACKGROUNDS[d.background] : null,
  }
}

// The block's own class: its id, kept to letters, digits, - and _.
export function columnsClass(id, fallback = 'x') {
  const safe = String(id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  return 'cols-' + (safe || String(fallback).replace(/[^A-Za-z0-9_-]/g, '') || 'x')
}

// The block's CSS: the grid, and from stackAt down one column in the stacked
// order. The page builder passes a scope (its mobile preview) so its desktop
// preview, narrower than a desktop screen, keeps the columns side by side. A
// browser without container queries (before Safari 16, Chrome 105, Firefox
// 110) stacks by the window's width instead, as before step L1.
export function columnsCss(cls, layout, { scope = '' } = {}) {
  const c = '.' + cls
  let css = c + '{container-type:inline-size}'
    + c + ' .cols-grid{display:grid;grid-template-columns:' + layout.template
    + ';gap:' + layout.gap + 'px;align-items:' + layout.alignItems + '}'
  if (!layout.stackAt) return css
  const s = scope + c
  const stacked = s + ' .cols-grid{grid-template-columns:minmax(0, 1fr)}'
    + layout.columns.map((col, i) => s + ' .cols-col-' + i + '{order:' + col.order + '}').join('')
  return css + '@container (max-width: ' + layout.stackAt + 'px){' + stacked + '}'
    + '@supports not (container-type: inline-size){@media (max-width: ' + layout.stackAt + 'px){' + stacked + '}}'
}
