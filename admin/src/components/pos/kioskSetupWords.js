// The Kiosks page, the Kiosk designer's list and the designer's groups in
// words. Relative imports only, no React: api/test/kiosk-setup-pages.test.mjs
// reads this file. Whether a kiosk is working is deviceNow() (deviceWords.js).

import {
  BANNER_RATIO_MAX, CHOICE_ENTRANCES, DISPLAY_LABELS, KIOSK_LANGUAGES, TILE_LABELS,
} from '../../../../shared/kiosk.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const unit = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** The design a kiosk shows: its own pick, else the first one. */
export function designOf(designs, device) {
  return designs.find(d => d.id === device?.settings?.design_id) || designs[0] || null
}

/** A kiosk's row: what guests see on it, how they pay, where its orders are counted. `machine` is its card machine's name. */
export function kioskLines(device, setup, machine) {
  const s = device.settings || {}
  const design = designOf(setup.kiosk_designs || [], device)
  const stream = (setup.revenue_streams || []).find(r => r.id === s.revenue_stream_id)
  const printer = (setup.printers || []).find(p => p.id === s.receipt_printer_id)
  return [
    'Shows ' + (design ? design.name : 'the standard look') + '. ' + (machine ? 'Cards are paid on ' + machine + '.' : 'No card machine, so guests pay at the counter.'),
    [stream ? 'Sales count in ' + stream.name + '.' : null,
      printer ? 'Receipts print on ' + printer.name + '.' : null,
      s.order_numbers ? 'Order numbers ' + s.order_numbers.from + ' to ' + s.order_numbers.to + '.' : null].filter(Boolean).join(' '),
  ].filter(Boolean)
}

/** The kiosks here that show a design. */
export const kiosksShowing = (designs, kiosks, id) => kiosks.filter(k => designOf(designs, k)?.id === id)

/** Under a design: which kiosks here show it. */
export function showsOn(kiosks) {
  return kiosks.length ? 'On ' + list(kiosks.map(k => k.name)) + '.' : 'Not on a kiosk here.'
}

/** The sentence on the Kiosk designer's list. */
export function designsSentence(designs, kiosks) {
  if (!designs.length) return 'No designs yet, so kiosks have the standard look.'
  const head = unit(designs.length, 'design') + '. '
  if (!kiosks.length) return head + 'There is no kiosk here to show one yet.'
  const shown = kiosks.map(k => [k.name, designOf(designs, k).name])
  const used = new Set(shown.map(x => x[1])).size
  if (used === 1) return head + ({ 1: shown[0][0] + ' shows ', 2: 'Both kiosks here show ' }[kiosks.length] || 'Every kiosk here shows ') + shown[0][1] + '.'
  if (shown.length > 3) return head + 'The ' + kiosks.length + ' kiosks here show ' + used + ' of them.'
  return head + list(shown.map(x => x[0] + ' shows ' + x[1])) + '.'
}

/**
 * What deleting a design changes on kiosks. One a kiosk has picked is refused
 * by the API, which names the kiosk; one with none picked shows the first.
 */
export function designGoes(design, designs) {
  if (designs[0]?.id !== design.id) return ''
  const next = designs[1]
  return 'Kiosks with no design picked show this one. They go to ' + (next ? next.name : 'the standard look') + ' instead.'
}

// ── The designer's groups ─────────────────────────────

const BANNER_SHAPES_SAID = { short: 'short', tall: 'tall', picture: 'the picture\'s own shape' }

/** "3 banners (1 video, own shape 4 by 1)" and the like. */
export function bannersText(menu) {
  const videos = menu.banners.filter(b => b.type === 'video').length
  const parts = []
  if (videos) parts.push(unit(videos, 'video'))
  if (menu.banners.length && menu.banner_shape === 'own') parts.push('own shape ' + menu.banner_ratio.w + ' by ' + menu.banner_ratio.h)
  else if (menu.banners.length && BANNER_SHAPES_SAID[menu.banner_shape]) parts.push(BANNER_SHAPES_SAID[menu.banner_shape])
  return unit(menu.banners.length, 'banner') + (parts.length ? ' (' + parts.join(', ') + ')' : '')
}

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s)
const said = parts => cap(parts.filter(Boolean).join(', '))

/** What a group of the designer's settings is set to, for its row while it is closed. d: a normalised design. */
export function groupSays(id, d) {
  switch (id) {
    case 'brand': {
      const c = d.brand.colors
      return said([d.brand.logo_url ? 'your logo' : 'no logo', d.brand.font_heading === d.brand.font_body ? d.brand.font_heading : d.brand.font_heading + ' and ' + d.brand.font_body,
        c.bar || c.bar_text ? 'own bottom bar' : null, c.rail || c.rail_text ? 'own side menu' : null])
    }
    case 'start':
      return d.start.media.length ? said([unit(d.start.media.length, 'picture or video', 'pictures and videos'), d.start.layout === 'full' ? 'behind the buttons' : 'apart from the buttons']) : 'No pictures'
    case 'languages': return list(d.languages.enabled.map(c => KIOSK_LANGUAGES.find(l => l.code === c)?.name).filter(Boolean))
    case 'menu':
      return said([d.menu.home ? 'home page with ' + (list([d.menu.banners.length ? bannersText(d.menu) : null, d.menu.featured.length ? unit(d.menu.featured.length, 'tile') : null].filter(Boolean)) || 'nothing on it yet') : 'no home page',
        d.menu.rail === 'none' ? 'section tiles' : null, 'dishes: ' + TILE_LABELS[d.layout.tiles].toLowerCase(),
        d.menu.hidden_section_ids.length ? unit(d.menu.hidden_section_ids.length, 'section') + ' left off' : null])
    case 'choices':
      return said([DISPLAY_LABELS[d.options.display], TILE_LABELS[d.layout.option_tiles].toLowerCase(), d.layout.option_pictures ? null : 'words only',
        d.layout.option_align === 'center' ? 'centred' : null, d.options.wheel_spin_picks ? 'a spin picks' : null,
        d.options.entrance !== 'none' ? CHOICE_ENTRANCES.find(x => x.key === d.options.entrance)?.label.toLowerCase() : null,
        d.options.group_looks.length ? unit(d.options.group_looks.length, 'option group') + ' their own way' : null])
    case 'checkout':
      return said([d.checkout.pay_card && 'card', d.checkout.pay_voucher && (d.checkout.pay_card || d.checkout.pay_counter) && 'gift voucher', d.checkout.pay_counter && 'at the counter']) || 'No way to pay'
    case 'done': {
      const big = { auto: 'tent number if typed', number: 'order number', tent: d.checkout.number_kind === 'table' ? 'table number' : 'tent number', name: 'customer name' }[d.done.main]
      return said([big + ' big', d.done.types.length ? unit(d.done.types.length, 'order type') + ' their own way' : null,
        d.done.receipt_qr ? 'QR receipt' : null, d.done.receipt_email ? 'email receipt' : null])
    }
    case 'layout':
      return said([d.layout.header ? 'bar along the top' : 'no bar along the top', d.layout.icon_buttons ? 'icons only on Back' : null, d.layout.hero === 'stacked' ? 'dish photo on top' : 'dish photo beside the words'])
    case 'screen':
      return d.screen.short + ' x ' + d.screen.long + (d.screen.shape === 'keep' ? ', keeps its shape' + (d.screen.bars === 'page' ? ' (page colour bars)' : '') : ', fills any screen')
    case 'timing':
      return said(['asks "Still there?" after ' + d.behaviour.idle_secs + ' seconds', d.behaviour.reach && d.behaviour.reach_media.length ? 'pictures above the reach button' : null, d.behaviour.record_journeys ? null : 'visits not recorded'])
    default: return ''
  }
}

/** A banner's own shape, when it isn't what was typed. */
export function ratioNote({ w, h }) {
  if (w < h) return 'A banner can\'t be taller than it is wide, so this one shows square.'
  if (w / h > BANNER_RATIO_MAX) return 'A banner is at most ' + BANNER_RATIO_MAX + ' times as wide as it is high, so this one shows ' + BANNER_RATIO_MAX + ' by 1.'
  return ''
}
