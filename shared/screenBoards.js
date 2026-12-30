// Boards made ready for a signage screen: a menu (or one part of it) laid out to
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

// ── Starting points for a new board (docs/SIGNAGE.md, step 3) ───────

/** What a new board can be for. `needs: 'menu'`: made from one of the group's menus. */
export const BOARD_STARTS = [
  { key: 'menu', label: 'A menu', hint: 'Dishes and prices, laid out to fill the screen.', name: 'Menu', needs: 'menu' },
  { key: 'offer', label: 'An offer', hint: 'Big words and a picture.', name: 'Offer' },
  { key: 'event', label: 'An event', hint: 'What, when and a code to book.', name: 'Event' },
  { key: 'opening', label: 'Opening times', hint: 'The venue\'s own, kept up to date.', name: 'Opening times' },
  { key: 'reviews', label: 'What guests say', hint: 'Reviews you approved, taking turns.', name: 'Reviews' },
  { key: 'hiring', label: 'We are hiring', hint: 'A job, and a code to apply.', name: 'We are hiring' },
  { key: 'welcome', label: 'Welcome', hint: 'For the door or the waiting area.', name: 'Welcome' },
  { key: 'notice', label: 'A staff notice', hint: 'For the staff room or the kitchen.', name: 'Staff notice' },
  { key: 'orders', label: 'Order numbers', hint: 'Being prepared and ready.', name: 'Orders' },
  { key: 'picture', label: 'A big picture', hint: 'One picture over the whole screen.', name: 'Picture' },
  { key: 'empty', label: 'Empty', hint: 'Nothing on it yet.', name: '' },
]

/**
 * A new board for a purpose at a size: a layout, changed in the board designer like any
 * other. Words are examples to type over. `look`: the group's colours and fonts
 * (boardFromKit()), else the board's own. `menu`: for 'menu', as loadMenuVersion() has it.
 */
export function startBoard(key, { width, height, look = {}, menu = null }) {
  const u = Math.min(width, height) / 1080
  const tall = height > width
  const px = n => Math.round(n * u)
  const pad = px(80)
  let n = 0
  // Places as shares of the board inside its margins: upright boards stack what wide ones put side by side.
  const at = (type, [x, y, w, h], opts) => ({
    id: 'p' + (n += 1), type, x: Math.round(pad + x * (width - pad * 2)), y: Math.round(pad + y * (height - pad * 2)),
    w: Math.round(w * (width - pad * 2)), h: Math.round(h * (height - pad * 2)), opts,
  })
  const head = (text, size, more) => ({ text, size: px(size), font: 'heading', weight: 700, align: 'left', valign: 'bottom', line_height: 1.05, ...more })
  const body = (text, size, more) => ({ text, size: px(size), font: 'body', weight: 400, align: 'left', valign: 'top', line_height: 1.3, ...more })
  const code = (to, label) => ({ to, url: '', label, size: px(34), font: 'body', weight: 600, align: 'center', dark: '#000000', light: '#ffffff' })
  const picture = (x, y, w, h) => ({ id: 'p' + (n += 1), type: 'image', x: Math.round(x * width), y: Math.round(y * height), w: Math.round(w * width), h: Math.round(h * height), opts: { url: '', fit: 'cover', radius: 0 } })
  const accent = look.accent_color || '#f5b301'
  const made = {
    menu: () => (menu ? menuBoard(menu, { width, height })?.layout.blocks : null) || [],
    orders: () => ordersBoard({ width, height }).layout.blocks,
    empty: () => [],
    picture: () => [picture(0, 0, 1, 1)],
    offer: () => (tall ? [
      picture(0, 0, 1, 0.52),
      at('heading', [0, 0.53, 1, 0.27], head('Two for one on Tuesdays', 150)),
      at('text', [0, 0.82, 1, 0.18], body('Every main dish, all evening. Just ask when you order.', 52)),
    ] : [
      picture(0.56, 0, 0.44, 1),
      at('heading', [0, 0.08, 0.53, 0.58], head('Two for one on Tuesdays', 140)),
      at('text', [0, 0.7, 0.48, 0.3], body('Every main dish, all evening. Just ask when you order.', 48)),
    ]),
    event: () => (tall ? [
      at('text', [0, 0, 1, 0.08], body('Friday 14 February, from 19:30', 60, { color: accent, weight: 600 })),
      at('heading', [0, 0.09, 1, 0.34], head('Live music by the bar', 170, { valign: 'top' })),
      at('text', [0, 0.45, 1, 0.16], body('Two sets and the full menu. No ticket needed, but tables go early.', 50)),
      at('qr', [0.2, 0.64, 0.6, 0.36], code('book', 'Scan to book a table')),
    ] : [
      at('text', [0, 0, 0.66, 0.1], body('Friday 14 February, from 19:30', 56, { color: accent, weight: 600 })),
      at('heading', [0, 0.12, 0.66, 0.52], head('Live music by the bar', 168, { valign: 'top' })),
      at('text', [0, 0.7, 0.58, 0.3], body('Two sets and the full menu. No ticket needed, but tables go early.', 46)),
      at('qr', [0.72, 0.42, 0.28, 0.58], code('book', 'Scan to book a table')),
    ]),
    opening: () => (tall ? [
      at('opening_times', [0, 0, 1, 0.55], { show: 'week', now: true, size: px(54), font: 'body', weight: 500 }),
      at('venue_details', [0, 0.6, 1, 0.14], { name: true, address: true, phone: true, website: false, size: px(38), font: 'body', weight: 400, align: 'left', valign: 'top' }),
      at('qr', [0.25, 0.77, 0.5, 0.23], code('book', 'Scan to book a table')),
    ] : [
      at('opening_times', [0, 0, 0.58, 1], { show: 'week', now: true, size: px(56), font: 'body', weight: 500 }),
      at('venue_details', [0.66, 0, 0.34, 0.36], { name: true, address: true, phone: true, website: false, size: px(38), font: 'body', weight: 400, align: 'left', valign: 'top' }),
      at('qr', [0.66, 0.42, 0.34, 0.58], code('book', 'Scan to book a table')),
    ]),
    reviews: () => (tall ? [
      at('review', [0, 0.05, 1, 0.55], { min_rating: 5, secs: 20, stars: true, who: true, size: px(84), font: 'heading', weight: 500, align: 'left', valign: 'middle' }),
      at('qr', [0.25, 0.7, 0.5, 0.3], code('review', 'Tell us how it was')),
    ] : [
      at('review', [0, 0, 0.68, 1], { min_rating: 5, secs: 20, stars: true, who: true, size: px(84), font: 'heading', weight: 500, align: 'left', valign: 'middle' }),
      at('qr', [0.74, 0.25, 0.26, 0.5], code('review', 'Tell us how it was')),
    ]),
    hiring: () => (tall ? [
      at('heading', [0, 0, 1, 0.34], head('Come and work with us', 170, { valign: 'top' })),
      at('text', [0, 0.36, 1, 0.24], body('We are looking for a chef and two people for the floor. Evenings and weekends, tips shared, meals on us.', 50)),
      at('qr', [0.2, 0.64, 0.6, 0.36], code('address', 'Scan to apply')),
    ] : [
      at('heading', [0, 0, 0.64, 0.56], head('Come and work with us', 168, { valign: 'top' })),
      at('text', [0, 0.62, 0.6, 0.38], body('We are looking for a chef and two people for the floor. Evenings and weekends, tips shared, meals on us.', 46)),
      at('qr', [0.7, 0.18, 0.3, 0.64], code('address', 'Scan to apply')),
    ]),
    welcome: () => [
      at('heading', [0, 0.1, 1, 0.42], head('Welcome', tall ? 220 : 300, { align: 'center' })),
      at('text', [0.1, 0.56, 0.8, 0.2], body('Please wait here. We will be with you in a moment.', 60, { align: 'center' })),
      at('clock', [0.3, 0.86, 0.4, 0.1], { format: '24', show_date: false, size: px(64), font: 'body', weight: 600, align: 'center', valign: 'middle' }),
    ],
    notice: () => [
      at('heading', [0, 0, tall ? 1 : 0.7, 0.14], head('For the team', 104, { valign: 'top' })),
      ...(tall ? [] : [at('clock', [0.7, 0, 0.3, 0.1], { format: '24', show_date: false, size: px(64), font: 'body', weight: 600, align: 'right', valign: 'top' })]),
      { ...at('box', [0, 0.17, 1, 0.01], { color: accent, alpha: 100, radius: 0, border_width: 0, border_color: '#ffffff' }), h: Math.max(4, px(6)) },
      at('text', [0, 0.22, 1, 0.76], body('Delivery at 10:00 on Friday, please leave the back door clear.\n\nThe new rota is up. Tell Sam about swaps by Wednesday.\n\nFridge 2 is being mended: use fridge 1.', 56)),
    ],
  }[key]
  return { ...look, blocks: made ? made() : [] }
}
