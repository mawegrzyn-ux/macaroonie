// Menu screens renderer tests: board settings, schedules (times of day),
// prices and options, sold out, hidden sections, the allergen key.
// Run: node --test shared/test/screenLayout.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeBoard, boardMenuIds, boardContext, renderBoardHtml, renderBlockInner, boardOnAt, itemsOnAt,
  formatPrice, dishPriceText, dishOptionLabels, localParts, clockText, boardFonts, screenFontsUrl, withAlpha,
  orderChanges, keepOrderChanges, orderBoardData, ORDER_CHANGE_KEEP_MS, orderShow, orderFilter, SCREEN_LAYOUT_CSS, stampTechBlocks,
  blockTech, TECH_STALE_MS, TECH_EVERY_MS, techBlockShows, venuesShowing, WORD_LIMITS,
} from '../screenLayout.js'
import { techTiles, screenTiles } from '../techBoard.js'

const MENU = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Lunch',
  hide_unpriced_variants: false, hide_zero_priced_variants: false,
  sections: [
    {
      id: 's1', title: 'Mains',
      items: [
        { id: 'i1', name: 'Pad Thai', description: 'Rice noodles', price_pence: 1250, dietary: ['n', 'vg'], allergen_levels: { n: 'removable' } },
        {
          id: 'i2', name: 'Green curry', price_pence: null, dietary: [],
          variant_groups: [{ group_id: 'g1', name: 'Protein', price_mode: 'base', min_select: 1, max_select: 1,
            options: [{ option_id: 'o1', label: 'Chicken', price_pence: 1295 }, { option_id: 'o2', label: 'Prawn', price_pence: 1495 }] }],
        },
        { id: 'i3', name: 'Rice', price_pence: 350, dietary: [] },
      ],
    },
    { id: 's2', title: 'Staff only', visibility: 'hidden', items: [{ id: 'i9', name: 'Staff meal', price_pence: 100 }] },
  ],
}
const TAGS = [
  { code: 'n', label: 'Nuts', glyph: 'N', colour: '#aa3300', kind: 'allergen' },
  { code: 'vg', label: 'Vegan', glyph: 'VG', colour: '#118833', kind: 'dietary' },
  { code: 'hot', label: 'Hot', glyph: 'H', colour: '#cc0000', kind: 'dietary', show_on_menu: false },
]
const block = (type, opts, extra = {}) => ({ id: 'b-' + type, type, x: 0, y: 0, w: 800, h: 400, opts, ...extra })

test('normalizeBoard fills defaults, drops unknown blocks, clamps sizes', () => {
  const b = normalizeBoard({ background: 'red', blocks: [
    { type: 'heading', x: 99999, y: 0, w: 99999, h: 10, opts: { text: 'Hi' } },
    { type: 'marquee', x: 0, y: 0, w: 10, h: 10 },
  ] }, 1920, 1080)
  assert.equal(b.background, '#141414')   // not a hex: default
  assert.equal(b.blocks.length, 1)
  assert.equal(b.blocks[0].x, 1920)
  assert.equal(b.blocks[0].w, 1920)
  assert.equal(b.price_symbol, true)
  assert.equal(b.font_heading, 'Oswald')
})

test('normalizeBoard cuts words to WORD_LIMITS, strings only, missing stays missing', () => {
  const long = n => 'w'.repeat(n + 30)
  const b = normalizeBoard({ blocks: [
    block('heading', { text: long(500), size: 96, color: '#ffffff' }),
    block('text', { text: long(500) }),
    block('ticker', { text: long(500), speed: 80 }),
    block('menu', { title: long(120), menu_id: MENU.id, title_size: 56 }),
    block('price', { from_text: long(20), item_id: 'i1' }),
    block('order_status', { preparing_title: long(40), ready_title: '' }),
    block('order_status', { show: 'both' }),
    block('price', { from_text: '' }),
    block('menu', { title: 42 }),
    block('image', { url: 'https://example.com/' + long(600) }),
  ] })
  const o = b.blocks.map(x => x.opts)
  assert.equal(o[0].text.length, 500)
  assert.equal(o[0].size, 96)                 // other keys untouched
  assert.equal(o[0].color, '#ffffff')
  assert.equal(o[1].text.length, 500)
  assert.equal(o[2].text.length, 500)
  assert.equal(o[2].speed, 80)
  assert.equal(o[3].title.length, 120)
  assert.equal(o[3].menu_id, MENU.id)
  assert.equal(o[4].from_text.length, 20)
  assert.equal(o[5].preparing_title.length, 40)
  assert.equal(o[5].ready_title, '')          // empty stays empty
  assert.equal('preparing_title' in o[6], false)   // missing stays missing ("Preparing")
  assert.equal('ready_title' in o[6], false)
  assert.equal(o[7].from_text, '')
  assert.equal(o[8].title, 42)                // not a string: not cut
  assert.equal(o[9].url.length > 600, true)   // not a word box
  // Words within the limit keep the very same options object.
  const opts = { text: 'Lunch deal' }
  assert.equal(normalizeBoard({ blocks: [block('text', opts)] }).blocks[0].opts, opts)
  // Never cut through a character that takes two code units.
  const emoji = 'a'.repeat(499) + '\u{1F600}'
  assert.equal(normalizeBoard({ blocks: [block('text', { text: emoji + 'x' })] }).blocks[0].opts.text, 'a'.repeat(499))
  assert.equal(WORD_LIMITS.order_status.ready_title, 40)
})

test('boardMenuIds lists only real menu ids', () => {
  assert.deepEqual(boardMenuIds({ blocks: [block('menu', { menu_id: MENU.id }), block('price', { menu_id: 'nope' }), block('text', {})] }), [MENU.id])
})

test('boardOnAt: no schedule = always; end not included; 23:59 means midnight', () => {
  const at = (date, dow, h, m = 0) => ({ date, dow, minutes: h * 60 + m })
  assert.equal(boardOnAt(null, at('2026-10-16', 5, 3)), true)
  const lunch = { times: [{ days: [5], start: '11:00', end: '15:00' }] }
  assert.equal(boardOnAt(lunch, at('2026-10-16', 5, 11)), true)
  assert.equal(boardOnAt(lunch, at('2026-10-16', 5, 14, 59)), true)
  assert.equal(boardOnAt(lunch, at('2026-10-16', 5, 15)), false)    // hands over at 15:00
  assert.equal(boardOnAt(lunch, at('2026-10-17', 6, 12)), false)    // other day
  const late = { times: [{ days: [5], start: '22:00', end: '23:59' }] }
  assert.equal(boardOnAt(late, at('2026-10-16', 5, 23, 59)), true)
  const dated = { from: '2026-10-20', until: '2026-10-31', times: [] }
  assert.equal(boardOnAt(dated, at('2026-10-16', 5, 12)), false)
  assert.equal(boardOnAt(dated, at('2026-10-25', 0, 12)), true)
  const items = [{ id: 'a', schedule: lunch }, { id: 'b', schedule: { times: [{ days: [5], start: '15:00', end: '22:00' }] } }, { id: 'c', schedule: null }]
  assert.deepEqual(itemsOnAt(items, at('2026-10-16', 5, 15)).map(i => i.id), ['b', 'c'])
})

test('localParts and clockText use the venue time zone', () => {
  const d = new Date('2026-07-01T11:30:00Z')   // 12:30 in London (BST)
  assert.deepEqual(localParts(d, 'Europe/London'), { date: '2026-07-01', dow: 3, minutes: 12 * 60 + 30 })
  assert.equal(clockText({ format: '24' }, d, 'Europe/London'), '12:30')
  assert.equal(clockText({ format: '12' }, d, 'Europe/London'), '12:30 pm')
})

test('prices: £ sign, whole pounds, options as "from"', () => {
  assert.equal(formatPrice(1250, {}), '£12.50')
  assert.equal(formatPrice(1200, { price_whole: true }), '£12')
  assert.equal(formatPrice(1250, { price_whole: true, price_symbol: false }), '12.50')
  const curry = MENU.sections[0].items[1]
  assert.equal(dishPriceText(curry, MENU, {}), 'from £12.95')
  assert.equal(dishPriceText(curry, MENU, {}, { option: 'Prawn' }), '£14.95')
  assert.equal(dishPriceText(curry, MENU, {}, { fromText: '' }), '£12.95')
  assert.deepEqual(dishOptionLabels(curry, MENU), ['Chicken', 'Prawn'])
  assert.equal(dishPriceText(MENU.sections[0].items[0], MENU, {}), '£12.50')
})

test('menu block: section dishes, options listed, hidden section never shown, hidden tags dropped', () => {
  const layout = { blocks: [block('menu', { menu_id: MENU.id, section_id: 's1', show_options: true })] }
  const ctx = boardContext(layout, { menus: [MENU], tags: TAGS })
  const html = renderBoardHtml(ctx)
  assert.match(html, /Pad Thai/)
  assert.match(html, /Chicken <span class="sl-opt-price">£12\.95/)
  assert.match(html, /£12\.50/)
  assert.doesNotMatch(html, /Staff meal/)
  assert.match(html, /<sup>\*<\/sup>/)                 // removable nuts
  assert.ok(!ctx.tags.some(t => t.code === 'hot'))
  // a block pointing at the hidden section shows nothing
  const hidden = boardContext({ blocks: [block('menu', { menu_id: MENU.id, section_id: 's2' })] }, { menus: [MENU], tags: TAGS })
  assert.equal(renderBlockInner(hidden.board.blocks[0], hidden), null)
})

test('sold out: crossed out, or left out; price block says so', () => {
  const layout = { sold_out_text: 'Gone', blocks: [
    block('menu', { menu_id: MENU.id, section_id: 's1' }),
    block('price', { menu_id: MENU.id, item_id: 'i3' }, { id: 'p' }),
  ] }
  const ctx = boardContext(layout, { menus: [MENU], tags: TAGS, sold_out: ['i3'] })
  const menuHtml = renderBlockInner(ctx.board.blocks[0], ctx)
  assert.match(menuHtml, /sl-item is-sold/)
  assert.match(menuHtml, /Gone/)
  assert.match(renderBlockInner(ctx.board.blocks[1], ctx), /Gone/)
  const hide = boardContext({ blocks: [block('menu', { menu_id: MENU.id, section_id: 's1', sold_out: 'hide' })] }, { menus: [MENU], sold_out: ['i3'] })
  assert.doesNotMatch(renderBlockInner(hide.board.blocks[0], hide), />Rice</)
  const gone = boardContext({ blocks: [block('price', { menu_id: MENU.id, item_id: 'i3', sold_out: 'hide' })] }, { menus: [MENU], sold_out: ['i3'] })
  assert.equal(renderBlockInner(gone.board.blocks[0], gone), '')
})

test('picked dishes keep their order; missing menu or dish renders null', () => {
  const ctx = boardContext({ blocks: [block('menu', { source: 'dishes', menu_id: MENU.id, item_ids: ['i3', 'i1'], title: 'Picks' })] }, { menus: [MENU] })
  const html = renderBlockInner(ctx.board.blocks[0], ctx)
  assert.ok(html.indexOf('Rice') < html.indexOf('Pad Thai'))
  assert.match(html, /Picks/)
  const none = boardContext({ blocks: [block('dish', { menu_id: MENU.id, item_id: 'zzz' })] }, { menus: [MENU] })
  assert.equal(renderBlockInner(none.board.blocks[0], none), null)
  const nomenu = boardContext({ blocks: [block('price', { menu_id: MENU.id, item_id: 'i1' })] }, { menus: [] })
  assert.equal(renderBlockInner(nomenu.board.blocks[0], nomenu), null)
})

test('allergen key lists the tags used on the board', () => {
  const ctx = boardContext({ blocks: [
    block('price', { menu_id: MENU.id, item_id: 'i1' }),
    block('allergen_key', {}, { id: 'k' }),
  ] }, { menus: [MENU], tags: TAGS })
  const html = renderBlockInner(ctx.board.blocks[1], ctx)
  assert.match(html, /Nuts/)
  assert.match(html, /Vegan/)
  assert.match(html, /Can be removed on request/)
  assert.doesNotMatch(html, /Hot/)
})

test('text is escaped; urls must be http(s) or site paths', () => {
  const ctx = boardContext({ blocks: [
    block('text', { text: '<script>x</script>' }),
    block('image', { url: 'javascript:alert(1)' }, { id: 'i' }),
    block('image', { url: '/uploads/a.png' }, { id: 'j' }),
  ] }, {})
  assert.doesNotMatch(renderBlockInner(ctx.board.blocks[0], ctx), /<script>/)
  assert.equal(renderBlockInner(ctx.board.blocks[1], ctx), '')
  assert.match(renderBlockInner(ctx.board.blocks[2], ctx), /src="\/uploads\/a\.png"/)
})

test('fonts: one stylesheet with each font\'s own weights', () => {
  const fonts = boardFonts({ font_body: 'Inter', font_heading: 'Bebas Neue', blocks: [block('text', { font: 'Anton', text: 'x' })] })
  assert.ok(fonts.includes('Bebas Neue') && fonts.includes('Anton'))
  const url = screenFontsUrl(fonts)
  assert.match(url, /family=Bebas\+Neue:wght@400&/)
  assert.match(url, /family=Inter:wght@300;400;500;600;700;800/)
  assert.equal(withAlpha('#ff0000', 50), 'rgba(255,0,0,0.5)')
})

test('video block: muted, plays on a loop; thumbnails show a frame only', async () => {
  const { renderBlockInner: r, boardContext: bc, boardVideoUrls, boardVideoSeconds } = await import('../screenLayout.js')
  const layout = { blocks: [block('video', { url: '/uploads/t/media/a.mp4', fit: 'contain', duration: 12.4 })] }
  const live = bc(layout, {})
  const html = r(live.board.blocks[0], live)
  assert.match(html, /<video class="sl-video" muted playsinline/)
  assert.match(html, / autoplay preload="auto" loop/)
  assert.match(html, /object-fit:contain/)
  const still = bc(layout, { still: true })
  const thumb = r(still.board.blocks[0], still)
  assert.doesNotMatch(thumb, /autoplay/)
  assert.match(thumb, /a\.mp4#t=0\.5/)
  assert.deepEqual(boardVideoUrls(layout), ['/uploads/t/media/a.mp4'])
  assert.equal(boardVideoSeconds(layout), 13)
  const noLoop = bc({ blocks: [block('video', { url: '/uploads/a.webm', loop: false })] }, {})
  assert.doesNotMatch(r(noLoop.board.blocks[0], noLoop), / loop/)
  const bad = bc({ blocks: [block('video', { url: 'javascript:x' })] }, {})
  assert.equal(r(bad.board.blocks[0], bad), '')
})

test('scrolling text repeats enough to cover the block and is escaped', async () => {
  const { renderBlockInner: r, boardContext: bc } = await import('../screenLayout.js')
  const ctx = bc({ blocks: [block('ticker', { text: '<b>Hot</b>  deals', size: 40, speed: 100, gap: 100 }, { w: 1920 })] }, {})
  const html = r(ctx.board.blocks[0], ctx)
  assert.doesNotMatch(html, /<b>/)
  const copies = (html.match(/sl-tk-item/g) || []).length
  assert.ok(copies >= 2 && copies <= 40, String(copies))
  assert.match(html, /data-sl-ticker="100"/)
  assert.match(html, new RegExp('--sl-tks:' + (-100 / copies).toString().replace('.', '\\.') + '%'))
  const right = bc({ blocks: [block('ticker', { text: 'x', direction: 'right' })] }, {})
  assert.match(r(right.board.blocks[0], right), /sl-tk-right/)
})

test('animations wrap the block content only when set', async () => {
  const { wrapMotion, renderBoardHtml: rb, boardContext: bc } = await import('../screenLayout.js')
  assert.equal(wrapMotion({ opts: {} }, 'X'), 'X')
  assert.equal(wrapMotion({ opts: { anim_in: 'nonsense', anim_loop: 'nope' } }, 'X'), 'X')
  const both = wrapMotion({ opts: { anim_in: 'rise', anim_in_ms: 500, anim_in_delay: 300, anim_loop: 'pulse' } }, 'X')
  assert.equal(both, '<div class="sl-in sl-in-rise" style="--sl-id:500ms;--sl-idl:300ms"><div class="sl-loop sl-loop-pulse" style="--sl-ld:2000ms">X</div></div>')
  const html = rb(bc({ blocks: [block('heading', { text: 'Hi', anim_in: 'fade' })] }, {}))
  assert.match(html, /<div class="sl-block sl-t-heading"[^>]*><div class="sl-in sl-in-fade"/)
})

test('playlist position comes from the clock, the same on every screen', async () => {
  const { playlistPosition, replayStart } = await import('../screenLayout.js')
  const list = [{ id: 'a', duration_secs: 10 }, { id: 'b', duration_secs: 20 }, { id: 'c', duration_secs: 5 }]
  // a cycle is 35 s; at 35 s x 1000 cycles + 12 s we are 2 s into b
  const t = 35_000 * 1000 + 12_000
  const p = playlistPosition(list, t)
  assert.equal(p.index, 1)
  assert.equal(p.startMs, t - 2_000)
  assert.equal(p.endMs, t + 18_000)
  assert.equal(playlistPosition(list, t + 18_000).index, 2)        // c starts exactly at b's end
  assert.equal(playlistPosition(list, t + 23_000).index, 0)
  assert.equal(playlistPosition([], t), null)
  assert.equal(playlistPosition([{ duration_secs: 1 }], 1_000).endMs - playlistPosition([{ duration_secs: 1 }], 1_000).startMs, 3_000) // 3 s minimum
  assert.equal(replayStart({ replay_secs: 0 }, 500, 99_999), 500)
  assert.equal(replayStart({ replay_secs: 30 }, 500, 95_000), 90_000)
  assert.equal(replayStart({ replay_secs: 30 }, 92_000, 95_000), 92_000)
})

test('wall regions split the board with the bezel gap between screens', async () => {
  const { wallRegion, wallBoardSize } = await import('../screenLayout.js')
  assert.deepEqual(wallRegion(1920, 1080, null), { x: 0, y: 0, w: 1920, h: 1080 })
  const size = wallBoardSize(1920, 1080, 2, 1, 40)
  assert.deepEqual(size, { width: 3880, height: 1080 })
  assert.deepEqual(wallRegion(3880, 1080, { cols: 2, rows: 1, col: 1, row: 0, gap: 40 }), { x: 1960, y: 0, w: 1920, h: 1080 })
  assert.deepEqual(wallRegion(3840, 2160, { cols: 2, rows: 2, col: 1, row: 1 }), { x: 1920, y: 1080, w: 1920, h: 1080 })
  // out of range cells are clamped
  assert.deepEqual(wallRegion(3840, 1080, { cols: 2, rows: 1, col: 9, row: 0 }), { x: 1920, y: 0, w: 1920, h: 1080 })
})

test('transitions: keyframes in board pixels, unknown means a cut', async () => {
  const { transitionFrames, TRANSITION_KEYS, normalizeBoard: nb } = await import('../screenLayout.js')
  assert.equal(transitionFrames('none', 100, 50), null)
  assert.equal(transitionFrames('bogus', 100, 50), null)
  assert.deepEqual(transitionFrames('slide_left', 1920, 1080).in[0], { transform: 'translateX(1920px)' })
  assert.deepEqual(transitionFrames('slide_up', 1920, 1080).out[1], { transform: 'translateY(-1080px)' })
  for (const k of TRANSITION_KEYS) if (k !== 'none') assert.ok(transitionFrames(k, 10, 10).in.length === 2, k)
  const b = nb({ replay_secs: 99999, guide_cols: 9, guide_gap: -4 }, 1920, 1080)
  assert.equal(b.replay_secs, 3600)
  assert.equal(b.guide_cols, 6)
  assert.equal(b.guide_gap, 0)
})

test('order status: one board by name, changes animate in and out, layout and colours', async () => {
  const at = Date.parse('2026-10-16T18:00:00Z')
  const n = (id, number) => ({ id, number, at: new Date(at - 60_000).toISOString() })
  const before = { preparing: [n('a', '41'), n('b', '42')], ready: [n('c', '40')], boards: { 'orb 1': { preparing: [n('a', '41')], ready: [] } } }
  const after = { preparing: [n('b', '42'), n('d', '43')], ready: [n('a', '41')], boards: { 'orb 1': { preparing: [], ready: [n('a', '41')] } } }
  assert.deepEqual(orderBoardData(after, ' ORB 1 ').ready.map(x => x.number), ['41'])
  assert.deepEqual(orderBoardData(after, 'ORB 2'), { preparing: [], ready: [] })
  const changes = orderChanges(before, after, at)
  const all = changes.find(c => c.key === '')
  assert.deepEqual([all.prep_in, all.ready_in, all.prep_out.map(x => [x.id, x.index]), all.ready_out.map(x => x.id)],
    [['d'], ['a'], [['a', 0]], ['c']])
  assert.deepEqual(changes.find(c => c.key === 'orb 1').ready_in, ['a'])
  assert.deepEqual(orderChanges(null, after, at), [], 'nothing to compare on the first fetch')
  assert.equal(keepOrderChanges(changes, at + ORDER_CHANGE_KEEP_MS + 1).length, 0)

  const block = opts => ({ id: 'o1', type: 'order_status', x: 0, y: 0, w: 1, h: 1, opts })
  const layout = opts => normalizeBoard({ width: 1920, height: 1080, blocks: [block(opts)] }, 1920, 1080)
  const draw = (opts, t) => renderBlockInner(layout(opts).blocks[0], boardContext(layout(opts), {
    width: 1920, height: 1080, now: new Date(at + t), orders: { ...after, changes },
  }))
  const html = draw({ board: 'ORB 1', change_anim: 'float', change_ms: 1000, layout: 'stacked', ready_first: true, preparing_bg: '#123456' }, 300)
  assert.match(html, /sl-orders[^"]*is-stacked[^"]*sl-och-float/)
  assert.match(html, /--opb:\s*#123456/)
  assert.ok(html.indexOf('is-ready') < html.indexOf('is-prep'), 'ready first')
  assert.match(html, /sl-onum is-ready sl-och-in" style="animation-delay:-300ms" data-main="number"><span class="sl-otext"><span class="sl-oval">41/)
  assert.match(html, /sl-onum is-prep sl-och-out" style="animation-delay:-300ms" data-main="number"><span class="sl-otext"><span class="sl-oval">41/, '41 fades out of preparing')
  const later = draw({ board: 'ORB 1', change_anim: 'float', change_ms: 1000 }, 1200)
  assert.doesNotMatch(later, /sl-och-(in|out)"/, 'over once the animation has played')
  assert.doesNotMatch(draw({ board: 'ORB 1' }, 300), /sl-och-in/, 'no animation unless chosen')
  const sameMs = renderBlockInner(layout({ board: 'ORB 1', change_anim: 'fade' }).blocks[0], boardContext(layout({ board: 'ORB 1', change_anim: 'fade' }), {
    width: 1920, height: 1080, now: new Date(at), orders: { ...after, changes: changes.map(c => ({ ...c, at: at + 0.6 })) },
  }))
  assert.match(sameMs, /sl-onum is-ready sl-och-in" data-main="number"><span class="sl-otext"><span class="sl-oval">41/, 'a draw in the same millisecond still animates')
})

test('order status: one column or both, and only some order types and revenue streams', () => {
  const at = Date.parse('2026-11-06T12:00:00Z')
  const n = (id, number, type_name, stream) => ({ id, number, type_name, stream, at: new Date(at - 60_000).toISOString() })
  const orders = {
    preparing: [n('a', '41', 'Eat in', 'Restaurant'), n('b', '42', 'Take out', 'Takeaway'), n('c', '43', 'Delivery', null)],
    ready: [n('d', '40', 'Take out', 'Takeaway'), n('e', '39', 'Eat in', 'Bar')],
  }
  const block = opts => ({ id: 'o1', type: 'order_status', x: 0, y: 0, w: 1, h: 1, opts })
  const layout = opts => normalizeBoard({ width: 1920, height: 1080, blocks: [block(opts)] }, 1920, 1080)
  const draw = (opts, extra = {}) => renderBlockInner(layout(opts).blocks[0], boardContext(layout(opts), {
    width: 1920, height: 1080, now: new Date(at), orders: { ...orders, ...extra },
  }))
  const numbers = (html, col) => [...(html.split('sl-ocol ' + col)[1] || '').split('sl-ocol')[0].matchAll(/sl-oval">(\d+)/g)].map(m => m[1])

  assert.equal(orderShow({}), 'both')
  assert.equal(orderShow({ show: 'ready' }), 'ready')
  assert.equal(orderShow({ show: 'nonsense' }), 'both')
  const both = draw({})
  assert.match(both, /data-show="both"/)
  assert.ok(both.includes('is-prep') && both.includes('is-ready'))
  assert.doesNotMatch(both, /is-one/)
  const prepOnly = draw({ show: 'preparing', change_anim: 'float' })
  assert.match(prepOnly, /sl-orders[^"]*is-one[^"]*sl-och-float"/, 'one column: a float fades instead (is-one)')
  assert.ok(prepOnly.includes('sl-ocol is-prep') && !prepOnly.includes('sl-ocol is-ready'), 'preparing only')
  const readyOnly = draw({ show: 'ready' })
  assert.ok(readyOnly.includes('sl-ocol is-ready') && !readyOnly.includes('sl-ocol is-prep'), 'ready only')
  assert.deepEqual(numbers(readyOnly, 'is-ready'), ['40', '39'])

  assert.equal(orderFilter({}), null, 'nothing picked: no filter')
  assert.equal(orderFilter({ filter_types: [' ', null], filter_streams: [] }), null)
  const types = draw({ filter_types: ['take out', 'Delivery'] })
  assert.deepEqual(numbers(types, 'is-prep'), ['42', '43'], 'order types by name, any case')
  assert.deepEqual(numbers(types, 'is-ready'), ['40'])
  const streams = draw({ filter_streams: [' TAKEAWAY '] })
  assert.deepEqual(numbers(streams, 'is-prep'), ['42'], 'an order with no stream never matches a stream')
  const bothFilters = draw({ filter_types: ['Eat in'], filter_streams: ['Bar', 'Takeaway'] })
  assert.deepEqual([numbers(bothFilters, 'is-prep'), numbers(bothFilters, 'is-ready')], [[], ['39']], 'both picked: both must match')
  const capped = draw({ filter_types: ['Delivery'], max: 1 })
  assert.deepEqual(numbers(capped, 'is-prep'), ['43'], 'most shown counts the orders shown, after the filter')

  // A number leaving the board fades out only if the board shows its kind.
  const changes = [{ key: '', at, prep_in: [], ready_in: [], prep_out: [{ ...n('x', '38', 'Eat in', 'Restaurant'), index: 0 }], ready_out: [] }]
  const fadeEat = draw({ filter_types: ['Eat in'], change_anim: 'fade' }, { changes })
  const fadeOut = draw({ filter_types: ['Take out'], change_anim: 'fade' }, { changes })
  assert.match(fadeEat, /sl-och-out[^>]*><span class="sl-otext"><span class="sl-oval">38/)
  assert.doesNotMatch(fadeOut, /sl-oval">38/)

  // The designer's example numbers take the order types picked.
  const sample = renderBlockInner(layout({ filter_types: ['Delivery'], tile_lines: ['type'] }).blocks[0],
    boardContext(layout({ filter_types: ['Delivery'], tile_lines: ['type'] }), { width: 1920, height: 1080 }))
  assert.match(sample, /is-sample/)
  const sampleTypes = [...sample.matchAll(/data-k="type">([^<]+)/g)].map(m => m[1])
  assert.ok(sampleTypes.length >= 5 && sampleTypes.every(t => t === 'Delivery'), sampleTypes.join())
  const streamSample = renderBlockInner(layout({ filter_streams: ['Drive thru'] }).blocks[0],
    boardContext(layout({ filter_streams: ['Drive thru'] }), { width: 1920, height: 1080 }))
  assert.equal([...streamSample.matchAll(/sl-oval">/g)].length, 5, 'the example numbers still show with a stream picked')
})

test('order status tiles show the fields picked: a big value and lines under it', () => {
  const at = Date.parse('2026-10-19T12:00:00Z')
  const orders = {
    preparing: [
      { id: 'a', number: '41', tent: '12', name: 'Sam', type_name: 'Eat in', source: 'till', at: new Date(at).toISOString() },
      { id: 'b', number: '42', type_name: 'Take out', source: 'online', at: new Date(at).toISOString() },
    ],
    ready: [],
  }
  const block = opts => ({ id: 'o1', type: 'order_status', x: 0, y: 0, w: 1, h: 1, opts })
  const draw = opts => {
    const l = normalizeBoard({ width: 1920, height: 1080, blocks: [block(opts)] }, 1920, 1080)
    return renderBlockInner(l.blocks[0], boardContext(l, { width: 1920, height: 1080, now: new Date(at), orders }))
  }
  const plain = draw({})
  assert.match(plain, /data-main="number"><span class="sl-otext"><span class="sl-oval">41<\/span><\/span><\/div>/, 'the number alone by default')
  const tent = draw({ tile_main: 'tent', tile_lines: ['number', 'name', 'type', 'source'] })
  assert.match(tent, /data-main="tent"><span class="sl-otext"><span class="sl-ocap">Tent<\/span><span class="sl-oval">12<\/span><span class="sl-oline" data-k="number">Order 41<\/span><span class="sl-oline" data-k="name">Sam<\/span><span class="sl-oline" data-k="type">Eat in<\/span><\/span><\/div>/)
  assert.match(tent, /data-main="number"><span class="sl-otext"><span class="sl-oval">42<\/span><span class="sl-oline" data-k="type">Take out<\/span><span class="sl-oline" data-k="source">Online<\/span>/, 'no tent: the number, lines it has')
  const named = draw({ tile_main: 'name', tile_lines: ['name', 'tent'] })
  assert.match(named, /data-main="name"><span class="sl-otext"><span class="sl-oval">Sam<\/span><span class="sl-oline" data-k="tent">Tent 12<\/span>/, 'the big field is not repeated as a line')
  const safe = draw({ tile_main: 'name', tile_lines: ['nonsense'] })
  assert.doesNotMatch(safe, /nonsense/)
})

test('order board tiles: font, shape, border, pictures and small pictures', async () => {
  const { renderBlockInner, boardContext, normalizeBoard, tileLook, tileIcon, tileImageUrls, boardImageUrls, boardFonts } = await import('../screenLayout.js')
  const o = {
    tile_font: 'Anton', tile_line_font: 'script', tile_weight: 700, tile_shape: 'circle', tile_border_width: 4, tile_border_color: '#ff0000',
    tile_shadow: 'glow', tile_ready_image: '/uploads/a b.png', tile_prep_image: '', tile_image_dim: 40,
    tile_icon: '/uploads/bell.png', tile_type_icons: { 'Eat In': '/uploads/plate.png', Bad: 'javascript:alert(1)' }, tile_icon_pos: 'corner', tile_icon_size: 80,
  }
  const v = tileLook(o)
  assert.match(v['--otf'], /Anton/)
  assert.equal(v['--otlf'], 'var(--sl-script)')
  assert.equal(v['--otr'], '50%')
  assert.equal(v['--otar'], '1 / 1')
  assert.equal(v['--otb'], '4px solid #ff0000')
  assert.match(v['--orimg'], /^url\('\/uploads\/a%20b\.png'\)$/)
  assert.equal(v['--opimg'], null)
  assert.equal(v['--ordim'], '0.4')
  assert.equal(v['--opdim'], null)
  assert.equal(v['--otis'], '0.8')
  // Per order type (any case), else the one for every tile; unsafe addresses ignored.
  assert.equal(tileIcon(o, { type_name: 'eat in' }), '/uploads/plate.png')
  assert.equal(tileIcon(o, { type_name: 'Take out' }), '/uploads/bell.png')
  assert.equal(tileIcon({ ...o, tile_icon: '' }, { type_name: 'Bad' }), '')
  assert.deepEqual(tileImageUrls(o), ['/uploads/a b.png', '/uploads/bell.png', '/uploads/plate.png'])
  // Defaults: nothing set, nothing added.
  const d = tileLook({})
  assert.equal(d['--otr'], null)
  assert.equal(d['--orimg'], null)

  const layout = normalizeBoard({ blocks: [{ id: 'o', type: 'order_status', x: 0, y: 0, w: 800, h: 600, opts: o }] })
  assert.ok(boardFonts(layout).includes('Anton'))
  assert.ok(boardImageUrls(layout).includes('/uploads/plate.png'))
  const ctx = boardContext(layout, { menus: [], now: new Date('2026-10-23T12:00:00Z') })
  const html = renderBlockInner(layout.blocks[0], ctx)
  assert.match(html, /data-icon="corner"/)
  assert.match(html, /<img class="sl-oicon" src="\/uploads\/plate\.png"/)
  assert.match(html, /<img class="sl-oicon" src="\/uploads\/bell\.png"/)
  assert.match(html, /<span class="sl-otext">/)
  assert.match(html, /--orimg:url\('\/uploads\/a%20b\.png'\)/)
  // No pictures: no img, no data-icon.
  const plain = renderBlockInner({ ...layout.blocks[0], opts: {} }, ctx)
  assert.doesNotMatch(plain, /sl-oicon|data-icon/)
})

test('order statuses on tiles: the Setter look, the block overrides, hidden ones', async () => {
  const { renderBlockInner, boardContext, normalizeBoard, shownStatus } = await import('../screenLayout.js')
  const cooking = { name: 'Cooking', text: 'Cooking', look: 'light', colour: '#ff0000', anim: 'pulse', lamp: 1 }
  const bag = { name: 'Bagging', text: 'Nearly there', look: 'flag', colour: '#00aa00', anim: 'none', lamp: 2 }
  // As the Setter says.
  assert.deepEqual(shownStatus({}, cooking), { ...cooking })
  // Overrides by name (any case), and hiding.
  const o = { status_looks: { 'cooking ': { look: 'circle', colour: '#0000ff', anim: 'turn', text: 'On the grill' }, BAGGING: { hide: true } } }
  assert.deepEqual(shownStatus(o, cooking), { name: 'Cooking', text: 'On the grill', look: 'circle', colour: '#0000ff', anim: 'turn', lamp: 1 })
  assert.equal(shownStatus(o, bag), null)
  assert.equal(shownStatus({ show_status: false }, cooking), null)
  assert.equal(shownStatus({}, null), null)
  // Bad values fall back to the Setter's.
  assert.equal(shownStatus({ status_looks: { Cooking: { look: 'spiral', colour: 'red' } } }, cooking).look, 'light')

  const layout = normalizeBoard({ blocks: [{ id: 'o', type: 'order_status', x: 0, y: 0, w: 800, h: 600, opts: {} }] })
  const orders = {
    preparing: [{ id: 'a', number: '41', status: cooking }, { id: 'b', number: '42' }],
    ready: [{ id: 'c', number: '40', status: bag, at: '2026-10-23T11:59:00Z' }],
  }
  const ctx = boardContext(layout, { orders, now: new Date('2026-10-23T12:00:00Z') })
  const html = renderBlockInner(layout.blocks[0], ctx)
  assert.match(html, /data-status="Cooking"/)
  assert.match(html, /<span class="sl-ostat sl-ost-light sl-osa-pulse" data-look="light" data-anim="pulse" style="--osc:#ff0000" data-lamp="1" title="Cooking"><i class="on"><\/i><i><\/i><i><\/i><\/span>/)
  assert.match(html, /<span class="sl-ostat sl-ost-flag" data-look="flag" data-anim="none" style="--osc:#00aa00">Nearly there<\/span>/)
  assert.equal((html.match(/data-status=/g) || []).length, 2, 'the order with no status has none')
  // Words go inside the tile's text.
  const words = renderBlockInner({ ...layout.blocks[0], opts: { status_looks: { cooking: { look: 'text' } } } }, ctx)
  assert.match(words, /<span class="sl-oval">41<\/span><span class="sl-ostat sl-ost-text sl-osa-pulse"[^>]*>Cooking<\/span><\/span>/)
  // The designer shows the kitchen's statuses on its example numbers.
  const sample = renderBlockInner(layout.blocks[0], boardContext(layout, { order_statuses: [cooking, bag] }))
  assert.ok((sample.match(/data-status=/g) || []).length >= 3)
})

// Store status block (28 Nov 2026): the venue's kit as the Tech board's honeycomb.
test('store status: the screen\'s kit as hexagons, only the kinds picked, names stay text', () => {
  const now = new Date('2026-11-28T12:00:00Z')
  const seen = m => new Date(now.getTime() - m * 60_000).toISOString()
  const tiles = [
    { kind: 'till', name: '<script>alert(1)</script> Till', tone: 'bad', word: 'Offline', seen_at: seen(7), count: 0, ring: null },
    { kind: 'till', name: 'Till 2', tone: 'ok', word: 'Online', seen_at: seen(0), count: 0, ring: null },
    { kind: 'printer', name: 'Pass "printer"', tone: 'warn', word: '2 failed', seen_at: seen(1), count: 2, ring: null },
    { kind: 'screen', name: 'Menu', tone: 'ok', word: 'Online', seen_at: seen(0), count: 0, ring: null },
  ]
  const layout = normalizeBoard({ background: '#101010', blocks: [{ id: 't', type: 'tech_status', x: 0, y: 0, w: 1600, h: 900, opts: { kit: true } }] })
  const live = renderBlockInner(layout.blocks[0], boardContext(layout, { tech: { tiles, light: 'up' }, now }))
  assert.ok(!live.includes('<script'), 'a device\'s name is text')
  assert.ok(live.includes('&lt;script&gt;alert(1)&lt;/script&gt; Till'))
  assert.ok(live.includes('Pass &quot;printer&quot;'))
  assert.equal((live.match(/class="hx-tile[^"]*" data-tile="(till|printer|screen):/g) || []).length, 4)
  assert.ok(live.includes('data-tile="health"'), 'the health hexagon')
  assert.ok(live.includes('seen 7 min ago'), 'when the offline till was last seen, from the screen\'s clock')
  assert.ok(live.includes('Needs attention') && live.includes('hx-legend'), 'the strip and the key')
  assert.ok(live.includes('sl-tech is-dark'), 'a dark board takes the dark look')
  assert.ok(!live.includes('<button'), 'plain tiles on a screen')
  assert.ok(!live.includes('is-sample') && !live.includes('data-sample') && !live.includes('Example'), 'the real kit is never marked an example')
  assert.ok(!live.includes('data-group="health"'), 'every kind shown: the health hexagon has no name over it')
  // Only the tills; no names, strip, key or health hexagon.
  const o = { kit: true, groups: ['till'], show_names: false, show_attention: false, show_legend: false, show_health: false }
  const tillsOnly = normalizeBoard({ background: '#ffffff', blocks: [{ id: 't', type: 'tech_status', x: 0, y: 0, w: 800, h: 400, opts: o }] })
  const t = renderBlockInner(tillsOnly.blocks[0], boardContext(tillsOnly, { tech: { tiles, light: 'up' }, now }))
  assert.equal((t.match(/data-tile="till:/g) || []).length, 2)
  assert.ok(!/data-tile="(printer|screen|health)/.test(t) && !t.includes('hx-name') && !t.includes('hx-attn') && !t.includes('hx-legend'))
  assert.ok(!t.includes('is-dark'), 'a light board, the light look')
  // Without a venue's kit: example kit, marked; a screen waiting for its first answer says so; the live view leaves it out.
  const sample = renderBlockInner(layout.blocks[0], boardContext(layout, { now }))
  assert.ok(sample.includes('is-sample') && (sample.match(/data-tile="/g) || []).length > 10)
  assert.ok(sample.includes('data-sample="tag"') && sample.includes('Example kit: each screen shows its own venue&#39;s'), 'the example says so on the block')
  assert.ok(sample.includes('data-sample="mark"'), 'with a watermark')
  assert.match(renderBlockInner(layout.blocks[0], boardContext(layout, { tech: { pending: true }, now })), /Checking the kit/)
  assert.equal(renderBlockInner(layout.blocks[0], boardContext(layout, { tech: { hidden: true }, now })), '')
  // A whole board draws it too, and the hexagons fit the block.
  const html = renderBoardHtml(boardContext(layout, { tech: { tiles, light: 'up' }, now }))
  const size = Number(/--hx-s:([\d.]+)px;width:([\d.]+)px;height:([\d.]+)px/.exec(html)[2])
  assert.ok(size <= 1600 + 0.5, 'not wider than the block')
})

test('store status: a block placed without Store tech access shows the menu screens only, and says so', () => {
  const now = new Date('2026-11-28T12:00:00Z')
  const block = opts => normalizeBoard({ blocks: [{ id: 't', type: 'tech_status', x: 0, y: 0, w: 1600, h: 900, opts }] })
  const tiles = [
    { kind: 'till', name: 'Till 1', tone: 'ok', word: 'Online', seen_at: null, count: 0, ring: null },
    { kind: 'screen', name: 'Menu', tone: 'bad', word: 'Offline', seen_at: null, count: 0, ring: null },
  ]
  // Not stamped (saved before the stamp) is the same as not allowed, as GET /screen-api/tech has it.
  for (const o of [{ kit: false }, {}]) {
    const lay = block(o)
    const real = renderBlockInner(lay.blocks[0], boardContext(lay, { tech: { tiles, light: 'up' }, now }))
    assert.ok(/data-kind="screen"/.test(real) && !/data-kind="till"/.test(real), 'the menu screens only')
    assert.ok(real.includes('Tills and other kit hidden: someone with Store tech access must save this board'), 'the block says what it leaves out')
    assert.ok(real.includes('data-group="health"') && real.includes('Signage screens only'), 'the health hexagon says what it sums up')
    // The example kit follows the stamp too.
    const sample = renderBlockInner(lay.blocks[0], boardContext(lay, { now }))
    assert.ok(/data-kind="screen"/.test(sample))
    assert.ok(!/data-kind="(till|kitchen|kiosk|printer|card|hub)"/.test(sample), 'no example tills or other kit')
  }
  // Tills picked but not allowed: says so, not the screens instead.
  const tills = block({ kit: false, groups: ['till'] })
  const none = renderBlockInner(tills.blocks[0], boardContext(tills, { tech: { tiles, light: 'up' }, now }))
  assert.ok(none.includes('Tills hidden: someone with Store tech access must save this board') && !none.includes('data-tile'))
  // Allowed: every kind, nothing hidden.
  const l = block({ kit: true })
  const all = renderBlockInner(l.blocks[0], boardContext(l, { tech: { tiles, light: 'up' }, now }))
  assert.ok(/data-kind="till"/.test(all) && !all.includes('hidden:'))
  // Only the menu screens picked: nothing is left out, so nothing to say.
  const screensOnly = block({ kit: false, groups: ['screen'] })
  assert.ok(!renderBlockInner(screensOnly.blocks[0], boardContext(screensOnly, { tech: { tiles, light: 'up' }, now })).includes('hidden:'))
})

test('store status: a real screen never shows example kit or numbers; a preview without the venue\'s marks them', () => {
  const now = new Date('2026-11-28T12:00:00Z')
  const tiles = [{ kind: 'till', name: 'Front till', tone: 'ok', word: 'Online', seen_at: null, count: 0, ring: null }]
  const board = normalizeBoard({ background: '#ffffff', blocks: [
    { id: 't', type: 'tech_status', x: 0, y: 0, w: 1200, h: 700, opts: { kit: true } },
    { id: 'o', type: 'order_status', x: 0, y: 700, w: 1200, h: 380, opts: {} },
  ] })
  const draw = data => renderBoardHtml(boardContext(board, { width: 1920, height: 1080, now, ...data }))
  const orders = { preparing: [{ id: 'a', number: '12' }], ready: [] }
  // What the player passes: never marked.
  for (const tech of [{ pending: true }, { tiles, light: 'up' }, { tiles: [], light: null }]) {
    const html = draw({ orders, tech })
    assert.ok(!html.includes('data-sample') && !html.includes('is-sample'), JSON.stringify(tech))
  }
  assert.ok(!draw({ orders: { preparing: [], ready: [] }, tech: { tiles, light: 'up' } }).includes('data-sample'), 'no orders yet is still the real board')
  // A preview with nothing to go on: both blocks marked, each in its own words.
  const sample = draw({})
  assert.ok(sample.includes('Example kit: each screen shows its own venue&#39;s'))
  assert.ok(sample.includes('Example numbers: each screen shows its own venue&#39;s orders'))
  assert.equal((sample.match(/data-sample="mark"/g) || []).length, 2, 'a watermark on each')
  // The watermark is sized from the block, so it still reads on a thumbnail.
  assert.match(sample, /data-sample="mark" aria-hidden="true" style="font-size:126px"/, 'the kit block: 700 x 0.18')
  // The reason the caller gives (the designer: no venue picked).
  assert.ok(draw({ orders, tech: { example: 'pick a venue in As at to see its own' } }).includes('Example kit: pick a venue in As at to see its own'))
  // A viewer who may not see the kit (no Store tech view) gets the example,
  // never only the menu screens of a block that shows the tills on its screens.
  const noKit = draw({ orders, tech: { tiles: [{ kind: 'screen', name: 'Menu', tone: 'ok', word: 'Online' }], light: 'up', kit: false } })
  assert.ok(noKit.includes('Example kit: Store tech access shows the real kit') && !noKit.includes('>Menu<'))
  // A block that shows the menu screens only anyway: their real ones.
  const screensBoard = normalizeBoard({ blocks: [{ id: 't', type: 'tech_status', x: 0, y: 0, w: 1200, h: 700, opts: { kit: true, groups: ['screen'] } }] })
  const mine = renderBoardHtml(boardContext(screensBoard, { now, tech: { tiles: [{ kind: 'screen', name: 'Menu', tone: 'ok', word: 'Online' }], light: 'up', kit: false } }))
  assert.ok(mine.includes('>Menu<') && !mine.includes('data-sample'))
  // The look: fixed colours, a positioned block.
  assert.ok(SCREEN_LAYOUT_CSS.includes('.sl-tech.is-sample, .sl-osample { position: relative; }'))
  assert.match(SCREEN_LAYOUT_CSS, /\.sl-sample-tag \{[^}]*background: #fde68a; color: #1c1917;/)
})

test('order status example: the tag sits in a row above the columns, never over their titles', () => {
  const lay = normalizeBoard({ blocks: [{ id: 'o', type: 'order_status', x: 0, y: 0, w: 1152, h: 864, opts: {} }] })
  const html = renderBlockInner(lay.blocks[0], boardContext(lay, {}))
  // sl-osample > tag, then the columns (sl-orders), then the watermark over both (864 x 0.18).
  const m = /^<div class="sl-osample" style="gap:\d+px"><div class="sl-sample-tag"[^>]*>[^<]*<\/div><div class="sl-orders is-sample[^"]*"/.exec(html)
  assert.ok(m, html.slice(0, 300))
  assert.ok(html.endsWith('<div class="sl-sample-mark" data-sample="mark" aria-hidden="true" style="font-size:156px"><span>Example</span></div></div>'))
  assert.ok(html.indexOf('Preparing') > html.indexOf('data-sample="tag"'), 'the titles come after the tag')
  // Nothing places the tag over the block (it was absolute at the top left, over the titles).
  assert.ok(!/\.sl-orders > \.sl-sample-tag/.test(SCREEN_LAYOUT_CSS))
  assert.ok(SCREEN_LAYOUT_CSS.includes('.sl-osample > .sl-orders { flex: 1 1 0; min-height: 0; height: auto; }'))
  // A screen's own orders: no wrapper, no tag.
  const real = renderBlockInner(lay.blocks[0], boardContext(lay, { orders: { preparing: [{ id: 'a', number: '12' }], ready: [] } }))
  assert.ok(real.startsWith('<div class="sl-orders') && !real.includes('sl-osample') && !real.includes('data-sample'))
})

test('store status: techBlockShows() is the rule the block draws by and the designer words follow', () => {
  const tiles = [{ kind: 'till', name: 'Till 1', tone: 'ok', word: 'Online' }, { kind: 'screen', name: 'Menu', tone: 'ok', word: 'Online' }]
  // Placed with Store tech access, the viewer may see the kit: the venue's own.
  let v = techBlockShows({ kit: true }, { tiles, light: 'up', kit: true })
  assert.equal(v.example, null)
  assert.equal(v.why, null)
  assert.equal(v.hidden, false)
  assert.deepEqual(v.shows, v.wanted)
  // Placed without it: the menu screens only, real (not an example) even for a viewer without Store tech.
  for (const kit of [false, undefined]) {
    v = techBlockShows({ kit }, { tiles: [tiles[1]], light: 'up', kit: false })
    assert.deepEqual(v.shows, ['screen'])
    assert.equal(v.hidden, true)
    assert.equal(v.example, null, 'the venue\'s real menu screens')
  }
  // Placed with it, a viewer without it: example kit, never a part of the real kit.
  v = techBlockShows({ kit: true }, { tiles: [tiles[1]], light: 'up', kit: false })
  assert.equal(v.example, 'kit')
  assert.equal(v.why, 'Store tech access shows the real kit')
  // Only the menu screens picked: a viewer without Store tech sees them as they are.
  assert.equal(techBlockShows({ kit: true, groups: ['screen'] }, { tiles: [tiles[1]], kit: false }).example, null)
  // No venue's kit: the caller's reason, or the renderer's own words.
  v = techBlockShows({ kit: true }, { example: 'pick a venue in As at to see its own' })
  assert.equal(v.example, 'none')
  assert.equal(v.why, 'pick a venue in As at to see its own')
  assert.equal(techBlockShows({ kit: true }, null).why, 'each screen shows its own venue\'s')
  // Groups keep the board's order and drop unknown kinds.
  assert.deepEqual(techBlockShows({ kit: true, groups: ['printer', 'nope', 'till'] }, { tiles }).wanted, ['till', 'printer'])
  // The block's tag says the same words.
  const lay = normalizeBoard({ blocks: [{ id: 't', type: 'tech_status', x: 0, y: 0, w: 1200, h: 700, opts: { kit: true } }] })
  const html = renderBlockInner(lay.blocks[0], boardContext(lay, { tech: { tiles: [tiles[1]], light: 'up', kit: false } }))
  assert.ok(html.includes('Example kit: ' + techBlockShows(lay.blocks[0].opts, { tiles, kit: false }).why))
})

test('venuesShowing(): the venues whose screens show a board or playlist, a wall\'s screens by the wall', () => {
  const venues = [{ id: 'v1', name: 'Soho' }, { id: 'v2', name: 'Camden' }, { id: 'v3', name: 'Bath' }]
  const playlists = [{ id: 'p1', items: [{ design_id: 'd1' }, { design_id: 'd2' }] }, { id: 'p2', items: [{ design_id: 'd3' }] }]
  const names = list => list.map(v => v.name)
  // A board on a screen, and in a playlist another venue's screen shows: both, by name.
  const screens = [
    { venue_id: 'v1', design_id: 'd1', playlist_id: null, wall: null },
    { venue_id: 'v2', design_id: null, playlist_id: 'p1', wall: null },
  ]
  assert.deepEqual(names(venuesShowing({ designId: 'd1' }, { screens, playlists, venues })), ['Camden', 'Soho'])
  assert.deepEqual(names(venuesShowing({ designId: 'd2' }, { screens, playlists, venues })), ['Camden'], 'only in the playlist')
  // The playlists not loaded yet: a board shown only through one isn't found (the designer waits for them).
  assert.deepEqual(names(venuesShowing({ designId: 'd2' }, { screens, venues })), [])
  // A playlist: the screens and walls showing it.
  const walls = [{ venue_id: 'v3', design_id: null, playlist_id: 'p1' }]
  assert.deepEqual(names(venuesShowing({ playlistId: 'p1' }, { screens, walls, venues })), ['Bath', 'Camden'])
  // A screen in a wall shows the wall's board, never its own: only the wall's venue counts.
  const inWall = [{ venue_id: 'v1', design_id: 'd3', playlist_id: 'p2', wall: { id: 'w1' } }]
  assert.deepEqual(names(venuesShowing({ designId: 'd3' }, { screens: inWall, playlists, venues })), [])
  assert.deepEqual(names(venuesShowing({ playlistId: 'p2' }, { screens: inWall, venues })), [])
  assert.deepEqual(names(venuesShowing({ designId: 'd3' }, { screens: inWall, walls: [{ venue_id: 'v2', design_id: 'd3' }], playlists, venues })), ['Camden'])
  // A wall showing a playlist the board is in.
  assert.deepEqual(names(venuesShowing({ designId: 'd2' }, { walls, playlists, venues })), ['Bath'])
  // Venues not in the list are left out; one venue showing it twice is named once; nothing matched, none.
  assert.deepEqual(names(venuesShowing({ designId: 'd1' }, { screens: [...screens, { venue_id: 'v9', design_id: 'd1' }, { venue_id: 'v1', design_id: 'd1' }], playlists, venues })), ['Camden', 'Soho'])
  assert.deepEqual(venuesShowing({ designId: 'zz' }, { screens, walls, playlists, venues }), [])
  assert.deepEqual(venuesShowing({}, { screens, walls, playlists, venues }), [])
})

test('store status: tiles are judged on the screen\'s clock, and an old answer says since when', () => {
  const read = Date.parse('2026-11-28T12:00:00Z')
  const iso = ms => new Date(ms).toISOString()
  const tiles = [
    { kind: 'till', name: 'Till 1', tone: 'ok', word: 'Online', seen_at: iso(read - 270_000), count: 0, ring: null, until: iso(read + 30_000), then: { tone: 'bad', word: 'Offline' } },
    { kind: 'printer', name: 'Pass', tone: 'ok', word: 'Ready', seen_at: null, count: 0, ring: null, until: iso(read + 30_000), then: { tone: 'warn', word: 'Hub down' } },
  ]
  const layout = normalizeBoard({ blocks: [{ id: 't', type: 'tech_status', x: 0, y: 0, w: 1600, h: 900, opts: { kit: true } }] })
  const draw = (at, checked = read) => renderBlockInner(layout.blocks[0], boardContext(layout, { now: new Date(at), tech: { tiles, light: 'up', checked_at: iso(checked) } }))
  const word = (html, kind) => new RegExp('data-tile="' + kind + ':\\d+" data-tone="(\\w+)"[^>]*>.*?hx-word">.*?<span>([^<]+)</span>').exec(html).slice(1)
  assert.deepEqual(word(draw(read + 10_000), 'till'), ['ok', 'Online'])
  // Its 5 minutes are up: Offline, with when it was last seen, though nothing was read since.
  const later = draw(read + 40_000)
  assert.deepEqual(word(later, 'till'), ['bad', 'Offline'])
  assert.deepEqual(word(later, 'printer'), ['warn', 'Hub down'])
  assert.ok(later.includes('seen 5 min ago'))
  assert.ok(!later.includes('Not updated since'), 'one read late is not old yet')
  // Two reads missed: since when (the venue's time).
  assert.ok(TECH_STALE_MS > 2 * TECH_EVERY_MS)
  assert.ok(draw(read + TECH_STALE_MS + 1000).includes('Not updated since 12:00'))
  assert.ok(draw(Date.parse('2026-11-29T09:00:00Z')).includes('Not updated since 28 Nov, 12:00'), 'another day: with the day')
  const summer = renderBlockInner(layout.blocks[0], boardContext(layout, { now: new Date('2026-07-01T12:05:00Z'), tz: 'Europe/London', tech: { tiles, light: 'up', checked_at: '2026-07-01T12:00:00Z' } }))
  assert.ok(summer.includes('Not updated since 13:00'), 'in the venue\'s own time')
})

test('store status: the health hexagon names the kinds it sums up when the block shows only some', () => {
  const now = new Date('2026-11-28T12:00:00Z')
  const tiles = ['till', 'printer', 'screen', 'card'].map(kind => ({ kind, name: kind, tone: kind === 'screen' ? 'bad' : 'ok', word: 'x', seen_at: null, count: 0, ring: null }))
  const draw = opts => {
    const l = normalizeBoard({ blocks: [{ id: 't', type: 'tech_status', x: 0, y: 0, w: 1600, h: 900, opts: { kit: true, ...opts } }] })
    return renderBlockInner(l.blocks[0], boardContext(l, { now, tech: { tiles, light: 'up' } }))
  }
  const some = draw({ groups: ['printer', 'till'] })
  assert.match(some, /data-group="health"[^>]*><span class="hx-gname">Tills and printers only<\/span>/)
  assert.ok(some.includes('aria-label="Tills and printers only: All working.'), 'a screen reader hears it too')
  const three = draw({ groups: ['card', 'till', 'printer'] })
  assert.ok(three.includes('Tills, printers and card machines only'))
  assert.ok(!draw({}).includes('data-group="health"'), 'all of it: no name')
})

test('store status: blockTech() is the block\'s data from the Tech board\'s, worked out once', () => {
  const now = Date.parse('2026-11-28T12:00:00Z')
  const board = {
    can: { kit: true, screens: true },
    devices: [{ id: 'd1', kind: 'terminal', name: 'Till', paired: true, last_seen_at: new Date(now - 60_000).toISOString(), app_version: '9.9' }],
    printers: [], card_readers: [], screens: [{ id: 's1', name: 'Menu', paired: true, last_seen_at: new Date(now - 10_000).toISOString() }],
  }
  assert.deepEqual(blockTech(board, { light: { state: 'up' }, now }), { tiles: screenTiles(techTiles(board, { now })), light: 'up', kit: true })
  assert.equal(blockTech(board, { light: 'degraded', now }).light, 'degraded')
  assert.equal(blockTech(board, { now }).light, null)
  assert.equal(blockTech({ ...board, can: { kit: false, screens: true } }, { now }).kit, false, 'read without Store tech view')
  assert.ok(!JSON.stringify(blockTech(board, { now })).includes('9.9') && !JSON.stringify(blockTech(board, { now })).includes('d1'), 'only what a screen may know')
})

test('store status: the kit stamp comes from who saves the board, never from the browser', () => {
  const tb = (id, kit) => ({ id, type: 'tech_status', x: 0, y: 0, w: 10, h: 10, opts: kit === undefined ? {} : { kit } })
  const head = { id: 'h', type: 'heading', x: 0, y: 0, w: 10, h: 10, opts: { text: 'Hi' } }
  const kitOf = (l, id) => l.blocks.find(b => b.id === id).opts.kit
  // Without Store tech access: false, whatever was sent; other blocks untouched.
  const a = stampTechBlocks({ blocks: [tb('t', true), head] }, null, false)
  assert.equal(kitOf(a, 't'), false)
  assert.deepEqual(a.blocks[1], head)
  // With it: true.
  const b = stampTechBlocks({ blocks: [tb('t')] }, null, true)
  assert.equal(kitOf(b, 't'), true)
  // Saved again without access: the same block keeps its stamp, a new one doesn't get it.
  const c = stampTechBlocks({ blocks: [tb('t', false), tb('t2', true)] }, b, false)
  assert.deepEqual([kitOf(c, 't'), kitOf(c, 't2')], [true, false])
})

test('store status: a down hexagon glows only on a playing board', () => {
  // The rule that stops the glow comes after the hexagons' own CSS and is more particular than its glow rule.
  const stop = SCREEN_LAYOUT_CSS.indexOf('.sl-board:not(.sl-play) .sl-tech .hx-anim .hx-tile .hx-shape { animation: none; }')
  const glow = SCREEN_LAYOUT_CSS.indexOf('.hx-anim .hx-tile[data-tone="bad"] .hx-shape { animation: hx-glow')
  assert.ok(glow > 0 && stop > glow)
})

test('a menu block\'s columns share its dishes', () => {
  // The list has no height of its own, so with `auto` a browser puts every dish in the first column.
  assert.match(SCREEN_LAYOUT_CSS, /\.sl-list \{[^}]*column-fill: balance/)
})
