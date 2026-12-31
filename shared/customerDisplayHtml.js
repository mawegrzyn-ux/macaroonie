// shared/customerDisplayHtml.js
//
// What a customer display's zones look like (docs/CUSTOMER_DISPLAY.md 2): one
// implementation, as HTML, for the display itself (pos/src/display) and the
// designer's picture (admin DisplayDesigner.jsx). Every word goes through
// esc(). The zones a guest touches (email, question) are drawn here for the
// designer; the display draws live ones with the same classes.
//
//   zoneHtml(zone, ctx)      ctx: { design, view, venue: { name, timezone },
//                            now, page, turn (which picture is on) }
//   zoneStyle(zone, design)  the zone's box, as a style object
//   DISPLAY_CSS              the classes' rules, everything under .cd
//
// Sizes are the design's own pixels: whoever draws it scales the whole stage.

import { esc } from './screenLayout.js'
import { money } from './pos/pricing.js'
import { emailTitle } from './customerDisplay.js'
import { zoneBoxStyle } from './pos/tillLayout.js'
import { inkOn } from './themeKit.js'
import { qrSvg } from './qr.js'
import { screenFontStack } from './screenLayout.js'

const FLEX = { left: 'flex-start', center: 'center', right: 'flex-end', top: 'flex-start', middle: 'center', bottom: 'flex-end' }

/** A zone's box: where it is on the stage (design pixels) and its look. */
export function zoneStyle(zone, design) {
  const cw = design.width / design.cols
  const rh = design.height / design.rows
  const box = zoneBoxStyle(zone)
  return {
    left: zone.x * cw + 'px', top: zone.y * rh + 'px', width: zone.w * cw + 'px', height: zone.h * rh + 'px',
    ...box,
    ...(zone.colour || zone.background ? { color: zone.colour || inkOn(zone.background) } : {}),
    ...(zone.font ? { fontSize: zone.font + 'px', fontWeight: zone.bold ? 700 : 400 } : {}),
  }
}

/** The fonts a design uses: the lists' come from Google, a group's own with the config. */
export const displayFonts = design => [...new Set([design.font, design.font_heading])]

/** The stage's own style: its size, colours and font. */
export const stageStyle = design => ({
  width: design.width + 'px', height: design.height + 'px', background: design.background, color: design.text, fontFamily: screenFontStack(design.font),
  '--cd-heading': screenFontStack(design.font_heading),
  '--cd-accent': design.accent, '--cd-accent-ink': inkOn(design.accent),
})

export const fillWords = (text, { venue, view }) => String(text || '')
  .replaceAll('{venue}', venue?.name || '')
  .replaceAll('{order_no}', view?.order_no ?? '')

export function clockWords(now, timezone) {
  try { return new Date(now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: timezone || 'Europe/London' }) } catch { return '' }
}

/** The one big amount: { label, amount }, by what the zone says and the page it is on. */
export function bigAmount(zone, page, view) {
  const v = view || {}
  const what = zone.amount !== 'auto' ? zone.amount
    : page === 'order' ? 'total' : page === 'pay' ? 'left' : (v.change > 0 ? 'change' : v.left > 0 ? 'left' : 'paid')
  return {
    total: { label: 'Total', amount: v.total || 0 }, left: { label: 'To pay', amount: v.left || 0 },
    change: { label: 'Change', amount: v.change || 0 }, paid: { label: 'Paid', amount: v.paid || 0 },
  }[what]
}

const row = (label, amount, cls = '') => '<div class="cd-row ' + cls + '"><span>' + esc(label) + '</span><span class="cd-num">' + esc(amount) + '</span></div>'

const DRAW = {
  order(zone, { view }) {
    const lines = view?.lines || []
    return '<div class="cd-lines" data-scroll="end">' + lines.map(l =>
      '<div class="cd-line" data-line="' + esc(l.id) + '"><div class="cd-row"><span><b class="cd-qty">' + esc(l.qty) + '</b> ' + esc(l.name) + '</span>'
      + (zone.prices ? '<span class="cd-num">' + esc(money(l.total)) + '</span>' : '') + '</div>'
      + (l.parts || []).map(p => '<div class="cd-row cd-part"><span>' + esc(p.text) + '</span>'
        + (zone.prices && p.price ? '<span class="cd-num">' + esc(money(p.price)) + '</span>' : '') + '</div>').join('')
      + '</div>').join('') + '</div>'
  },
  totals(zone, { view }) {
    const v = view || {}
    const extra = (v.offs?.length || 0) + (v.adds?.length || 0)
    return '<div class="cd-totals">'
      + (extra ? row('Subtotal', money(v.subtotal)) : '')
      + (v.offs || []).map(o => row(o.label, '-' + money(o.amount))).join('')
      + (v.adds || []).map(a => row(a.label, money(a.amount))).join('')
      + row('Total', money(v.total), 'cd-total')
      + (v.paid ? row('Paid', money(v.paid)) + (v.left ? row('To pay', money(v.left), 'cd-total') : '') : '')
      + (v.change ? row('Change', money(v.change)) : '') + '</div>'
  },
  amount(zone, { view, page }) {
    const { label, amount } = bigAmount(zone, page, view)
    return '<div class="cd-amount"><span class="cd-amount-label">' + esc(label) + '</span><span class="cd-num" data-testid="cd-amount">' + esc(money(amount)) + '</span></div>'
  },
  pictures(zone, { turn = 0 }) {
    if (!zone.pictures.length) return '<div class="cd-empty">Pictures</div>'
    return zone.pictures.map((url, i) => '<img class="cd-picture" alt="" draggable="false" src="' + esc(url) + '" style="object-fit:' + zone.fit
      + ';opacity:' + (i === turn % zone.pictures.length ? 1 : 0) + '">').join('')
  },
  text: (zone, ctx) => '<div class="cd-words">' + esc(fillWords(zone.text, ctx)).replace(/\n/g, '<br>') + '</div>',
  clock: (zone, { now, venue }) => '<div class="cd-words cd-num">' + esc(clockWords(now ?? Date.now(), venue?.timezone)) + '</div>',
  qr(zone) {
    if (!zone.url) return '<div class="cd-empty">QR code</div>'
    let svg = ''
    try { svg = qrSvg(zone.url, { margin: 2 }) } catch { return '' }
    return '<div class="cd-qr">' + svg + '</div>' + (zone.text ? '<div class="cd-words">' + esc(zone.text) + '</div>' : '')
  },
  email: zone => '<div class="cd-form"><div class="cd-ask">' + esc(emailTitle(zone)) + '</div>'
    + '<div class="cd-field">name@example.com</div>'
    + '<div class="cd-buttons"><span class="cd-button cd-main">' + (zone.for === 'receipt' ? 'Email my receipt' : 'Sign up') + '</span></div></div>',
  question(zone, { design }) {
    const q = design.questions.find(x => x.id === zone.question_id)
    if (!q) return '<div class="cd-empty">Pick a question</div>'
    return '<div class="cd-form"><div class="cd-ask">' + esc(q.text) + '</div><div class="cd-buttons">'
      + q.answers.map(a => '<span class="cd-button">' + esc(a) + '</span>').join('') + '</div></div>'
  },
}

/** A zone's inside. */
export function zoneHtml(zone, ctx) {
  const at = zone.align ? ' style="justify-content:' + FLEX[zone.valign] + ';align-items:' + FLEX[zone.align] + ';text-align:' + zone.align + '"' : ''
  return '<div class="cd-in"' + at + '>' + DRAW[zone.type](zone, ctx) + '</div>'
}

export const DISPLAY_CSS = `
.cd { position: absolute; overflow: hidden; transform-origin: 0 0; line-height: 1.25; }
.cd * { box-sizing: border-box; }
.cd-words, .cd-amount, .cd-total, .cd-ask, .cd-sheet-said { font-family: var(--cd-heading); }
.cd-zone { position: absolute; overflow: hidden; }
.cd-in { width: 100%; height: 100%; display: flex; flex-direction: column; padding: .6em; position: relative; min-height: 0; }
.cd-num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.cd-lines { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; width: 100%; }
.cd-line { padding: .35em 0; border-bottom: 1px solid color-mix(in srgb, currentColor 14%, transparent); }
.cd-row { display: flex; justify-content: space-between; gap: 1em; }
.cd-row > span:first-child { min-width: 0; overflow-wrap: anywhere; }
.cd-part { font-size: .8em; opacity: .72; padding-left: 1.6em; }
.cd-qty { display: inline-block; min-width: 1.4em; }
.cd-totals { width: 100%; }
.cd-totals .cd-row { padding: .18em 0; }
.cd-total { font-weight: 700; font-size: 1.35em; }
.cd-amount { display: flex; flex-direction: column; align-items: inherit; line-height: 1.05; }
.cd-amount-label { font-size: .38em; font-weight: 600; opacity: .8; }
.cd-words { overflow-wrap: anywhere; }
.cd-picture { position: absolute; inset: 0; width: 100%; height: 100%; transition: opacity .8s; }
.cd-qr { flex: 1; min-height: 0; aspect-ratio: 1; max-width: 100%; }
.cd-qr svg { width: 100%; height: 100%; display: block; }
.cd-empty { margin: auto; opacity: .5; font-size: 24px; }
.cd-form { margin: auto; width: 100%; max-width: 34em; display: flex; flex-direction: column; gap: .7em; }
.cd-ask { font-weight: 700; font-size: 1.25em; }
.cd-field { width: 100%; min-height: 2.7em; padding: .5em .7em; border-radius: .5em; border: 2px solid color-mix(in srgb, currentColor 40%, transparent); background: #fff; color: #6b7280; font: inherit; }
.cd-field:focus { outline: 3px solid var(--cd-accent); outline-offset: 1px; }
input.cd-field { color: #111827; }
.cd-agree { display: flex; gap: .7em; align-items: flex-start; text-align: left; font-size: .8em; font-weight: 400; background: none; border: 0; color: inherit; padding: .3em 0; min-height: 48px; font-family: inherit; }
.cd-tick { flex: none; width: 1.7em; height: 1.7em; border-radius: .35em; border: 2px solid currentColor; display: inline-flex; align-items: center; justify-content: center; }
.cd-tick.on { background: var(--cd-accent); color: var(--cd-accent-ink); border-color: var(--cd-accent); }
.cd-buttons { display: flex; flex-wrap: wrap; gap: .6em; }
.cd-button { flex: 1 1 6em; min-height: max(48px, 2.6em); padding: .5em 1em; display: inline-flex; align-items: center; justify-content: center; border-radius: .5em; border: 2px solid var(--cd-accent); background: transparent; color: inherit; font: inherit; font-weight: 700; text-align: center; touch-action: manipulation; }
.cd-button:disabled { opacity: .5; }
.cd-main { background: var(--cd-accent); color: var(--cd-accent-ink); }
.cd-said { font-weight: 700; }
.cd-wrong { color: #b91c1c; background: #fef2f2; border-radius: .4em; padding: .4em .6em; font-size: .85em; }
`
