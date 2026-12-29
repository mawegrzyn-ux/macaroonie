// Boards made ready for a menu screen: a menu (or one part of it) laid out to
// fill the screen, and the order numbers. Used where someone sets a screen up
// without drawing its board first (the live restaurant); what comes out is an
// ordinary board, changed in the board designer like any other. The menu is
// pointed at, not copied, so prices and dishes follow it as it is published.

const PORTRAIT = { width: 1080, height: 1920 }
const LANDSCAPE = { width: 1920, height: 1080 }
/** The size of a screen's board for a place this wide and tall. */
export const boardSizeFor = (wide, tall) => (tall > wide ? PORTRAIT : LANDSCAPE)

const [BIGGEST, SMALLEST] = [60, 24]   // dish names, in pixels of a Full HD board: smaller can't be read from a queue
const SPLIT = 48                       // between a block's own columns (screenLayout.js .sl-list)

const lines = (text, size, wide, each) => Math.max(1, Math.ceil((text || '').length * size * each / Math.max(size, wide)))
const sizesOf = n => ({ title_size: Math.round(n * 1.35), name_size: n, price_size: n, desc_size: Math.round(n * 0.62), gap: Math.round(n * 0.5) })

/** How tall a dish is, a little over rather than under. */
function dishTall(it, s, wide, desc) {
  // The price stands beside the name: "from £12.50" at its longest.
  const name = lines(it.name, s.name_size, wide - s.price_size * 5, 0.52) * s.name_size * 1.15
  return name + (desc && it.description ? 4 + lines(it.description, s.desc_size, wide, 0.55) * s.desc_size * 1.3 : 0) + s.gap
}
const titleTall = (section, s, wide) => lines(section.title, s.title_size, wide, 0.6) * s.title_size * 1.05 + s.gap * 0.8

/** How tall a part of the menu is in `cols` columns of its own. They are never quite even: one dish more than its share. */
function tallOf(section, s, wide, cols, desc) {
  const each = section.items.map(it => dishTall(it, s, (wide - SPLIT * (cols - 1)) / cols, desc))
  return Math.ceil((titleTall(section, s, wide) + each.reduce((a, b) => a + b, 0) / cols + (cols > 1 ? Math.max(0, ...each) : 0)) * 1.03)
}

/** The sections in `cols` columns with dish names of `n`: the blocks, and the sections there was no room for. */
function flow(sections, { cols, n, desc, x, y, wide, tall, gap }) {
  const s = sizesOf(n)
  const w = (wide - gap * (cols - 1)) / cols
  const blocks = []
  const left = []
  let [col, at] = [0, 0]
  for (const section of sections) {
    // One too long for a column takes two or more, from the top.
    let [span, h] = [1, tallOf(section, s, w, 1, desc)]
    while (h > tall && span < cols) { span += 1; h = tallOf(section, s, w * span + gap * (span - 1), span, desc) }
    if (at && (span > 1 || at + h > tall)) { col += 1; at = 0 }
    // What comes after one that didn't fit stays off too, or the menu would jump about.
    if (left.length || col + span > cols || h > tall) { left.push(section); continue }
    blocks.push({ section, x: x + col * (w + gap), y: y + at, w: w * span + gap * (span - 1), h, columns: span })
    if (span > 1) col += span
    else at += h + s.gap
  }
  return { blocks, left, s, desc }
}

/** One section alone over the whole board, in columns of its own; `over`: more than fits. */
function spread(section, { cols, n, desc, x, y, wide, tall }) {
  const s = sizesOf(n)
  const h = tallOf(section, s, wide, cols, desc)
  return { blocks: [{ section, x, y, w: wide, h: tall, columns: cols }], left: [], over: h > tall, s, desc }
}

/**
 * A menu over a whole board, as large as fits: { layout, left_out }, `left_out`
 * the titles that didn't fit. `menu` as loadMenuVersion() gives it. `sectionId`:
 * that part of the menu alone. Null with nothing to show.
 */
export function menuBoard(menu, { width, height, sectionId = null }) {
  const sections = (menu?.sections || []).filter(s => (s.visibility || 'show') !== 'hidden' && s.items?.length && (!sectionId || s.id === sectionId))
  if (!sections.length) return null
  const scale = Math.min(width, height) / 1080
  const pad = Math.round(56 * scale)
  const room = { x: pad, y: pad, wide: width - pad * 2, tall: height - pad * 2, gap: Math.round(64 * scale) }
  const lay = sections.length === 1 ? o => spread(sections[0], o) : o => flow(sections, o)
  const most = width > height ? 4 : 2
  let best = null
  for (let n = BIGGEST; n >= SMALLEST && !best; n -= 2) {
    // Descriptions go before the names get small.
    for (const desc of n >= 32 ? [true] : [true, false]) {
      for (let cols = 1; cols <= most && !best; cols += 1) {
        const made = lay({ ...room, cols, n: Math.round(n * scale), desc })
        if (!made.left.length && !made.over) best = made
      }
    }
  }
  const least = { ...room, cols: most, n: Math.round(SMALLEST * scale), desc: false }
  best ||= lay(least)
  // The first part alone is more than a board: as much of it as fits.
  if (!best.blocks.length) best = { ...spread(sections[0], least), left: sections.slice(1) }
  return {
    layout: {
      blocks: best.blocks.map((b, i) => ({
        id: 'menu' + (i + 1), type: 'menu', x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h),
        opts: { source: 'section', menu_id: menu.id, section_id: b.section.id, show_title: true, columns: b.columns, show_desc: best.desc, show_tags: false, show_options: false, sold_out: 'mark', ...best.s },
      })),
    },
    left_out: [...(best.over ? [sections[0]] : []), ...best.left].map(s => s.title),
  }
}

/** The order numbers over a whole board: being made, and ready. */
export function ordersBoard({ width, height }) {
  const pad = Math.round(Math.min(width, height) * 0.05)
  return { layout: { blocks: [{ id: 'orders', type: 'order_status', x: pad, y: pad, w: width - pad * 2, h: height - pad * 2, opts: { show: 'both', layout: width > height ? 'side' : 'stacked' } }] }, left_out: [] }
}
