// api/src/assets/voucherApp.js, served as /voucher-api/app.js
//
// The gift voucher shop for guests (gift vouchers step W2; docs/VOUCHERS.md
// 6.8 and 9): pick a design and an amount, For me or For someone else (their
// name and email, a message, the day to send it, a receipt for me), the card
// drawn live as it will look, your details (from your guest account, signed
// in or made here with mountSignIn() from /loyalty-api/app.js, or Continue as
// a guest), then Stripe's Payment Element, mounted once per payment, and a
// confirmation saying what happens next, with Make an account to keep it.
// Your details shows the two ticks in the group's words with its names filled
// in, and its privacy link (business names; shop.words from the server's
// shopWords()); the purchase sends back their fingerprint and, when the words
// changed while the page was open (409 words_changed), shows the new ones
// with both ticks cleared, so the buyer reads them and ticks again.
// One copy for every place a guest buys a voucher:
//   - the Gift voucher shop block (views/site/blocks/voucher_shop.eta), on the
//     built-in /vouchers page or any other page
//   - the stand-alone /vouchers page for a site that isn't published
//     (views/site/voucher_app.eta, services/voucherPage.js serveVoucherShop())
// It talks to /voucher-api/t/<slug> on whatever host it is on (W1's routes:
// the shop, a purchase, its confirm and its state; and, from the W2 review
// fixes, its cancel for Change something). The purchase's key k stays in
// this page's memory only, never in localStorage or an address. Once Stripe
// has taken the card (purchase.paid), the page only asks the server again:
// it never confirms with Stripe twice, and Change something is gone.
// The card is drawn by shared/voucherLayout.js (the card's one renderer, from
// this folder: voucherApi.js serves it with its imports) with shopContext():
// always a sample, never a code that works.
//
// The balance look-up (gift vouchers step W3; docs/VOUCHERS.md 9 and
// section 3): mountVoucherBalance(), two tabs. Code and email asks
// /voucher-api/t/<slug>/balance (the D15 rule on the server: the holder's
// email sees the balance and history, a gift's buyer the value and send day,
// then only the status; anything else one answer). My account signs in with
// mountSignIn() from /loyalty-api/app.js and lists the account's vouchers
// (/voucher-api/t/<slug>/me/vouchers: the ones sent to its email attach by
// themselves), with Show code and Add a voucher; with the points programme
// off, the loyalty card's account mode (mountLoyalty(): details, data,
// delete) sits under them, since the site has no other account page then.
// The same module runs in the Gift voucher balance block
// (views/site/blocks/voucher_balance.eta) and on the stand-alone /vouchers.
//
// Plain browser JavaScript, no build step. Styles are scoped to .mvch with
// mvch-* class names (tenant templates style bare elements) and coloured by
// CSS variables the host page sets on an ancestor:
//   --mvch-primary --mvch-on-primary --mvch-bg --mvch-surface --mvch-text
//   --mvch-muted --mvch-border (and optionally --mvch-title-font, --mvch-title-size)

import {
  renderFaceHtml, shopContext, cardGeometry, normaliseVoucherLayout, layoutFontsUrl, VOUCHER_LAYOUT_CSS,
} from './voucherLayout.js'
import { purchaseProblem, moneyShort, dayText, deliverAt } from './vouchers.js'
import { qrSvg } from './qr.js'

export const VOUCHER_CSS = `
.mvch { color: var(--mvch-text, #1f2937); font-size: 16px; line-height: 1.45; text-align: left; container-type: inline-size; }
.mvch *, .mvch *::before, .mvch *::after { box-sizing: border-box; }
.mvch .mvch-title { font-size: var(--mvch-title-size, 26px); margin: 12px 0 6px; line-height: 1.15; color: inherit; font-family: var(--mvch-title-font, inherit); text-transform: none; letter-spacing: 0; }
.mvch .mvch-intro { color: var(--mvch-muted, #6b7280); margin: 0 0 12px; }
.mvch .mvch-h3 { font-size: 17px; margin: 0 0 10px; line-height: 1.3; color: inherit; font-family: inherit; font-weight: 700; text-transform: none; letter-spacing: 0; }
.mvch .mvch-p { margin: 0 0 10px; line-height: 1.45; }
.mvch .mvch-muted { color: var(--mvch-muted, #6b7280); font-size: 14px; }
.mvch .mvch-muted a { color: inherit; text-decoration: underline; touch-action: manipulation; }
.mvch .mvch-layout { display: grid; gap: 0 24px; grid-template-columns: minmax(0, 1fr); }
.mvch .mvch-side-in:not(.mvch-hidden) { margin: 0 0 14px; }
@container (min-width: 760px) {
  .mvch .mvch-layout { grid-template-columns: minmax(0, 1fr) minmax(0, 360px); }
  .mvch .mvch-side { grid-column: 2; grid-row: 1 / span 9; }
  .mvch .mvch-side-in { position: sticky; top: 16px; }
}
.mvch .mvch-box { background: var(--mvch-surface, #fff); color: var(--mvch-text, #1f2937); border: 1px solid var(--mvch-border, #e5e7eb); border-radius: 14px; padding: 16px; margin: 0 0 14px; }
.mvch .mvch-label { display: block; font-size: 14px; font-weight: 600; margin: 12px 0 6px; color: inherit; }
.mvch .mvch-input {
  display: block; width: 100%; min-height: 48px; font-size: 16px; padding: 10px 12px; border: 1px solid var(--mvch-border, #e5e7eb);
  border-radius: 10px; background: #fff; color: #111; font-family: inherit; margin: 0;
}
.mvch textarea.mvch-input { min-height: 88px; resize: vertical; }
.mvch .mvch-count { font-size: 12px; color: var(--mvch-muted, #6b7280); text-align: right; margin: 4px 0 0; }
.mvch .mvch-check { display: flex; gap: 10px; align-items: flex-start; margin: 12px 0; font-size: 14px; line-height: 1.4; font-weight: 400; cursor: pointer; }
.mvch .mvch-check input { width: 22px; height: 22px; margin: 0; flex: 0 0 auto; }
.mvch .mvch-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; padding: 0 18px;
  font-size: 15px; font-weight: 600; border-radius: 10px; border: 0; cursor: pointer; touch-action: manipulation; font-family: inherit;
  background: var(--mvch-primary, #630812); color: var(--mvch-on-primary, #fff); text-decoration: none; width: 100%; margin: 14px 0 0;
  text-transform: none; letter-spacing: 0; line-height: 1.2; box-shadow: none;
}
.mvch .mvch-btn.mvch-ghost { background: transparent; color: inherit; border: 1px solid var(--mvch-border, #e5e7eb); }
.mvch .mvch-btn[disabled] { opacity: .5; cursor: default; }
.mvch .mvch-link { background: none; border: 0; padding: 0; min-height: 48px; color: inherit; text-decoration: underline; font: inherit; font-size: 14px; cursor: pointer; touch-action: manipulation; }
.mvch .mvch-err { color: #991b1b; background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 10px 12px; font-size: 14px; margin: 12px 0 0; }
.mvch .mvch-ok { color: #065f46; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 12px; font-size: 15px; margin: 0 0 12px; }
.mvch .mvch-note { color: #78350f; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 10px 12px; font-size: 14px; margin: 0 0 12px; }
.mvch .mvch-designs { display: grid; gap: 10px; }
.mvch .mvch-design { display: flex; gap: 12px; align-items: center; width: 100%; text-align: left; padding: 10px; min-height: 72px; border: 2px solid var(--mvch-border, #e5e7eb);
  border-radius: 12px; background: var(--mvch-surface, #fff); color: inherit; font: inherit; cursor: pointer; touch-action: manipulation; }
.mvch .mvch-design[aria-pressed="true"] { border-color: var(--mvch-primary, #630812); box-shadow: 0 0 0 1px var(--mvch-primary, #630812); }
.mvch .mvch-thumb { flex: 0 0 96px; width: 96px; overflow: hidden; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,.18); background: #fff; }
.mvch .mvch-d-name { font-weight: 700; display: block; }
.mvch .mvch-d-price { font-size: 14px; color: var(--mvch-muted, #6b7280); display: block; }
.mvch .mvch-d-desc { font-size: 13px; color: var(--mvch-muted, #6b7280); display: block; margin-top: 2px; }
.mvch .mvch-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.mvch .mvch-chip { min-height: 48px; min-width: 72px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--mvch-border, #e5e7eb);
  background: var(--mvch-surface, #fff); color: inherit; font: inherit; font-weight: 600; cursor: pointer; touch-action: manipulation; }
.mvch .mvch-chip[aria-pressed="true"] { background: var(--mvch-primary, #630812); color: var(--mvch-on-primary, #fff); border-color: var(--mvch-primary, #630812); }
.mvch .mvch-two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.mvch .mvch-two .mvch-chip { border-radius: 10px; width: 100%; }
.mvch .mvch-date { position: relative; display: block; border-radius: 10px; }
.mvch .mvch-date input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; margin: 0; padding: 0; border: 0; }
.mvch .mvch-date .mvch-chip { display: flex; align-items: center; width: 100%; border-radius: 10px; text-align: left; }
.mvch .mvch-date:focus-within .mvch-chip { outline: 2px solid var(--mvch-primary, #630812); outline-offset: 2px; }
.mvch .mvch-face { width: 100%; overflow: hidden; border-radius: 6px; box-shadow: 0 2px 10px rgba(0,0,0,.18); background: #fff; margin: 0 0 8px; }
.mvch .mvch-face .vl-scaled { overflow: visible; }
.mvch .mvch-face-tabs { display: flex; gap: 8px; margin: 0 0 8px; }
.mvch .mvch-face-tabs .mvch-chip { min-width: 0; flex: 1; }
.mvch .mvch-sum { display: flex; justify-content: space-between; gap: 12px; font-weight: 700; font-size: 18px; margin: 0 0 4px; }
.mvch .mvch-pay-el { min-height: 120px; margin: 12px 0 0; }
.mvch details.mvch-terms { font-size: 13px; color: var(--mvch-muted, #6b7280); margin: 8px 0 0; }
.mvch details.mvch-terms summary { cursor: pointer; display: list-item; min-height: 48px; box-sizing: border-box; padding: 13px 0; line-height: 22px; touch-action: manipulation; }
.mvch dl.mvch-dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; font-size: 15px; }
.mvch dl.mvch-dl dt { color: var(--mvch-muted, #6b7280); }
.mvch dl.mvch-dl dd { margin: 0; overflow-wrap: anywhere; }
.mvch fieldset.mvch-fs { border: 0; padding: 0; margin: 0; min-width: 0; }
.mvch fieldset.mvch-fs[disabled] { opacity: .6; }
.mvch .mvch-hidden { display: none !important; }
.mvch .mvch-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 0 0 14px; }
.mvch .mvch-tabs .mvch-chip { border-radius: 10px; width: 100%; }
.mvch .mvch-big { font-size: 30px; font-weight: 800; line-height: 1.1; margin: 0; overflow-wrap: anywhere; }
.mvch .mvch-pill { display: inline-block; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 3px 10px; border: 1px solid var(--mvch-border, #e5e7eb); background: var(--mvch-bg, #f5f5f4); white-space: nowrap; }
.mvch .mvch-pill.mvch-live { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
.mvch .mvch-v-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin: 0 0 6px; }
.mvch .mvch-v-name { font-weight: 700; overflow-wrap: anywhere; }
.mvch ul.mvch-hist { list-style: none; padding: 0; margin: 8px 0 0; }
.mvch ul.mvch-hist li { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-top: 1px solid var(--mvch-border, #e5e7eb); font-size: 14px; }
.mvch ul.mvch-hist li:first-child { border-top: 0; }
.mvch details.mvch-more { margin: 8px 0 0; font-size: 14px; }
.mvch details.mvch-more summary { cursor: pointer; display: list-item; min-height: 48px; box-sizing: border-box; padding: 13px 0; line-height: 22px; font-weight: 600; touch-action: manipulation; }
.mvch .mvch-qr { background: #fff; border-radius: 12px; padding: 10px; margin: 12px auto 6px; width: min(240px, 70vw); }
.mvch .mvch-qr svg { display: block; width: 100%; height: auto; }
.mvch .mvch-code { text-align: center; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 20px; letter-spacing: 1px; font-weight: 700; margin: 4px 0 0; overflow-wrap: anywhere; }
.mvch .mvch-a { display: flex; align-items: center; justify-content: center; min-height: 48px; color: inherit; text-decoration: underline; font-size: 14px; }
`

const API_DEFAULT = '/voucher-api'
const PX_PER_MM = 96 / 25.4
let mounted = 0
/**
 * The window event the shop sends once a purchase has gone through (paid, or
 * the bank confirming it), with { slug }: a balance block on the same page
 * lists the signed-in account's vouchers again, so Gifts you sent and Your
 * gift vouchers never stay as they were before it (website steps' merge fixes).
 */
const BOUGHT_EVENT = 'mcrn-voucher-bought'
const boughtHere = slug => { try { window.dispatchEvent(new CustomEvent(BOUGHT_EVENT, { detail: { slug } })) } catch { /* an old browser: a reload shows it */ } }

function injectCss() {
  if (document.getElementById('mvch-css')) return
  const s = document.createElement('style')
  s.id = 'mvch-css'
  s.textContent = VOUCHER_CSS + '\n' + VOUCHER_LAYOUT_CSS
  document.head.appendChild(s)
}

/** The card's Google fonts, once per stylesheet address. */
function loadFonts(layout) {
  const url = layoutFontsUrl(layout)
  if (!url || document.querySelector('link[data-mvch-font="' + CSS.escape(url) + '"]')) return
  const l = document.createElement('link')
  l.rel = 'stylesheet'
  l.href = url
  l.dataset.mvchFont = url
  document.head.appendChild(l)
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** Typed pounds ("25", "25.50", "£25") to pence, or null. */
function penceOf(text) {
  const t = String(text || '').replace(/[£,\s]/g, '')
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}

/** A design's prices in words: "£25, £50 or any amount from £10 to £200"; an item voucher's price. */
function priceWords(d) {
  if (d.kind === 'item') return moneyShort(d.amounts[0])
  const fixed = d.amounts.map(moneyShort)
  const open = d.open ? 'any amount from ' + moneyShort(d.open.min) + ' to ' + moneyShort(d.open.max) : ''
  if (fixed.length && open) return fixed.join(', ') + ' or ' + open
  return open ? open.charAt(0).toUpperCase() + open.slice(1) : fixed.join(', ')
}

/** Scale every drawn face in `box` to its width (a face is drawn at its size in mm). */
function fitFaces(box) {
  for (const holder of box.querySelectorAll('[data-mvch-fit]')) {
    const face = holder.querySelector('.vl-face')
    if (!face) continue
    const w = Number(face.getAttribute('data-w')) * PX_PER_MM
    const h = Number(face.getAttribute('data-h')) * PX_PER_MM
    if (!w || !h || !holder.clientWidth) continue
    const k = Math.min(3, holder.clientWidth / w)
    face.style.transform = 'scale(' + k + ')'
    face.style.transformOrigin = '0 0'
    holder.style.height = Math.ceil(h * k) + 'px'
  }
}

// Stripe.js: loaded once per page, from Stripe (its card form is an iframe
// Stripe draws, so it is never redrawn here). The third copy after the
// ordering page and the deposit page (outstanding: one shared module).
let stripeJs = null
function loadStripeJs() {
  if (window.Stripe) return Promise.resolve(window.Stripe)
  if (!stripeJs) {
    stripeJs = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = 'https://js.stripe.com/v3/'
      s.onload = () => (window.Stripe ? resolve(window.Stripe) : reject(new Error('The card form could not be loaded.')))
      s.onerror = () => { stripeJs = null; s.remove(); reject(new Error('The card form could not be loaded. Check your connection and try again.')) }
      document.head.appendChild(s)
    })
  }
  return stripeJs
}

/**
 * Draw the gift voucher shop into `root`.
 *   opts.slug       the website slug (required)
 *   opts.api        '/voucher-api'
 *   opts.titleTag   'h1' | 'h2'
 *   opts.title      the heading; blank = the settings' website title (Gift vouchers)
 *   opts.intro      words under it; blank = the settings' website line
 *   opts.showFace   draw the card live as the guest fills it in (default true)
 * Returns { refresh }.
 */
export function mountVoucherShop(root, opts = {}) {
  injectCss()
  root.classList.add('mvch')
  const id = ++mounted
  const slug = String(opts.slug || '')
  const API = (opts.api || API_DEFAULT) + '/t/' + encodeURIComponent(slug)
  const SESSION_KEY = 'mcrn_loyalty_' + slug
  const tag = opts.titleTag === 'h1' ? 'h1' : 'h2'
  const showFace = opts.showFace !== false
  let shop = null
  // What the guest has chosen and typed. The purchase (its key k) lives here only.
  const st = {
    designId: null, amount: null, other: false, otherText: '',
    forMe: false, recName: '', recEmail: '', fromName: '', message: '', sendLater: false, sendOn: '', copy: false,
    who: null, buyerName: '', buyerEmail: '', terms: false, marketing: false,
    member: null, session: null, face: 'front',
    purchase: null, busy: false, error: '', done: null,
  }
  // The account's sign-in is mounted once and moved between redraws (one
  // sign-in per page: it follows the loyalty card and other tabs by itself).
  let signIn = null
  let signInEl = null

  async function call(path, { method = 'GET', body, session } = {}) {
    const headers = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (session) headers.authorization = 'Loyalty ' + session
    const res = await fetch(API + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      const e = new Error(data?.error || 'Something went wrong. Please try again.')
      e.status = res.status
      e.code = data?.code
      e.data = data
      throw e
    }
    return data
  }

  const design = () => shop?.designs.find(d => d.id === st.designId) || null
  const amountOf = d => (d ? (d.kind === 'item' ? d.amounts[0] : (st.other ? penceOf(st.otherText) : st.amount)) : null)
  const buyerName = () => (st.member ? st.member.name : st.buyerName)
  const siteWords = () => ({ name: shop.brand.name, logo_url: shop.brand.logo_url, venues: shop.brand.venues || [], terms: shop.brand.terms })

  /** The purchase as W1's route takes it (PurchaseBody), from what is on the page. */
  function purchaseBody() {
    const d = design()
    const forMe = st.forMe
    return {
      design_id: d ? d.id : '',
      ...(d && d.kind !== 'item' && amountOf(d) != null ? { amount_pence: amountOf(d) } : {}),
      for_me: forMe,
      recipient: forMe ? null : { name: st.recName.trim(), email: st.recEmail.trim() },
      from_name: forMe ? null : (st.fromName.trim() || null),
      message: forMe ? null : (st.message.trim() || null),
      // On a day with its date cleared is '' (asked for, not picked): purchaseProblem() refuses it, never sent now.
      deliver_on: forMe || !st.sendLater ? null : st.sendOn,
      copy_to_buyer: !forMe && st.copy,
      buyer: st.member ? { name: st.member.name, email: st.member.email } : { name: st.buyerName.trim(), email: st.buyerEmail.trim() },
      // words: the fingerprint of the words shown (business names): the
      // server asks for the ticks again when its words have changed since.
      consent: { terms: st.terms, marketing: st.marketing, ...(shop.words.fingerprint ? { words: shop.words.fingerprint } : {}) },
    }
  }

  /** The first thing to put right, in the shared rule's words (the same as the server's), or null. */
  function problem() {
    const d = design()
    if (!d) return { field: 'design', words: 'Pick a gift voucher' }
    if (d.kind !== 'item' && st.other && penceOf(st.otherText) == null) return { field: 'amount', words: 'Type the amount in pounds, for example 40' }
    if (!st.member && shop.accounts.open && st.who !== 'guest') {
      return { field: 'who', words: st.who === 'account' ? 'Sign in first, or continue as a guest' : 'Sign in, make an account, or continue as a guest' }
    }
    return purchaseProblem(d, purchaseBody(), { tz: shop.send.time_zone })
  }

  // ── Drawing ──────────────────────────────────────────────────────────────

  function faceHtml(d, which, ctx) {
    const layout = normaliseVoucherLayout(d.layout, d.kind)
    loadFonts(layout)
    return renderFaceHtml(layout, ctx, which, { shop: true })
  }
  const ctxFor = (d, live) => shopContext(d, siteWords(), live ? {
    amount: amountOf(d), for_me: st.forMe, recipient: st.recName, from: st.fromName, buyer: buyerName(), message: st.message,
    deliver_on: st.sendLater ? st.sendOn : null, hour: shop.send.hour, tz: shop.send.time_zone,
  } : { tz: shop.send.time_zone })

  function drawFace() {
    const box = root.querySelector('[data-mvch-face]')
    if (!box) return
    const d = design()
    if (!d || !showFace) { box.innerHTML = ''; box.classList.add('mvch-hidden'); return }
    box.classList.remove('mvch-hidden')
    const layout = normaliseVoucherLayout(d.layout, d.kind)
    const which = layout.back && st.face === 'back' ? 'back' : 'front'
    const ctx = ctxFor(d, true)
    box.innerHTML = '<p class="mvch-muted" style="margin:0 0 6px">How it will look</p>' +
      (layout.back ? '<div class="mvch-face-tabs">' + ['front', 'back'].map(w =>
        '<button type="button" class="mvch-chip" data-face-side="' + w + '" aria-pressed="' + (which === w) + '">' + (w === 'front' ? 'Front' : 'Back') + '</button>').join('') + '</div>' : '') +
      '<div class="mvch-face" data-mvch-fit data-testid="mvch-face">' + faceHtml(d, which, ctx) + '</div>' +
      '<p class="mvch-muted" style="margin:0">The code and QR are emailed once it is paid.</p>'
    fitFaces(box)
  }

  function amountHtml(d) {
    if (!d || d.kind === 'item') return d ? '<p class="mvch-p" data-testid="mvch-item-price"><strong>' + esc(d.item?.label || d.name) + '</strong>, ' + esc(moneyShort(d.amounts[0])) + '</p>' : ''
    const chips = d.amounts.map(a => '<button type="button" class="mvch-chip" data-amount="' + a + '" aria-pressed="' + (!st.other && st.amount === a) + '">' + esc(moneyShort(a)) + '</button>')
    if (d.open) chips.push('<button type="button" class="mvch-chip" data-amount="other" aria-pressed="' + st.other + '">Other amount</button>')
    return '<p class="mvch-label" style="margin-top:14px">Amount</p><div class="mvch-chips" data-testid="mvch-amounts">' + chips.join('') + '</div>' +
      (d.open && st.other ? '<label class="mvch-label" for="mvch-other-' + id + '">Amount in pounds, ' + esc(moneyShort(d.open.min)) + ' to ' + esc(moneyShort(d.open.max)) + '</label>' +
        '<input class="mvch-input" id="mvch-other-' + id + '" data-field="otherText" inputmode="decimal" autocomplete="off" value="' + esc(st.otherText) + '" data-testid="mvch-other" />' : '')
  }

  function sendDayWords() {
    if (!st.sendOn) return 'Pick a day'
    return dayText(deliverAt(st.sendOn, shop.send.hour, shop.send.time_zone), shop.send.time_zone)
  }

  function render() {
    if (!shop) return
    const title = String(opts.title || '').trim() || shop.site.title
    const intro = String(opts.intro || '').trim() || shop.site.intro
    const head = '<' + tag + ' class="mvch-title" data-testid="mvch-title">' + esc(title) + '</' + tag + '>' + (intro ? '<p class="mvch-intro">' + esc(intro) + '</p>' : '')
    if (st.done) { root.innerHTML = head + doneHtml(); wireDone(); return }
    if (!shop.designs.length) {
      root.innerHTML = head + '<div class="mvch-box"><p class="mvch-p" data-testid="mvch-none">No gift vouchers are on sale online just now. Please ask the restaurant.</p></div>'
      return
    }
    const d = design()
    const locked = !!st.purchase
    const designs = shop.designs.map(x => {
      const thumb = showFace ? '<span class="mvch-thumb" data-mvch-fit>' + faceHtml(x, 'front', ctxFor(x, false)) + '</span>' : ''
      return '<button type="button" class="mvch-design" data-design="' + esc(x.id) + '" aria-pressed="' + (x.id === st.designId) + '" data-testid="mvch-design">' + thumb +
        '<span><span class="mvch-d-name">' + esc(x.name) + '</span><span class="mvch-d-price">' + esc(priceWords(x)) + '</span>' +
        (x.description ? '<span class="mvch-d-desc">' + esc(x.description) + '</span>' : '') + '</span></button>'
    }).join('')
    const today = shop.send.today
    const forOther = !st.forMe
    root.innerHTML = head + (shop.payment.ready ? '' : '<p class="mvch-note" data-testid="mvch-not-online">Gift vouchers can\'t be bought online here just now. Please ask the restaurant.</p>') +
      '<div class="mvch-layout">' +
      '<div class="mvch-side"><div class="mvch-side-in mvch-hidden" data-mvch-face></div></div>' +
      '<fieldset class="mvch-fs" ' + (locked ? 'disabled' : '') + ' data-mvch-form>' +
      // 1. The design and the amount.
      '<div class="mvch-box"><h3 class="mvch-h3">Choose a gift voucher</h3><div class="mvch-designs">' + designs + '</div>' +
        '<div data-mvch-amount>' + amountHtml(d) + '</div>' +
        (d && d.venues ? '<p class="mvch-muted" style="margin:10px 0 0">Can be spent at ' + esc(d.venues.join(', ')) + '.</p>' : '') +
        (d ? '<details class="mvch-terms"><summary>Terms</summary><p class="mvch-p">' + esc(d.terms) + '</p><p class="mvch-p">Can be spent for ' + esc(d.validity_months) + ' months.</p></details>' : '') +
      '</div>' +
      // 2. Who it is for.
      '<div class="mvch-box"><h3 class="mvch-h3">Who is it for?</h3><div class="mvch-two">' +
        '<button type="button" class="mvch-chip" data-for="other" aria-pressed="' + forOther + '" data-testid="mvch-for-other">For someone else</button>' +
        '<button type="button" class="mvch-chip" data-for="me" aria-pressed="' + st.forMe + '" data-testid="mvch-for-me">For me</button></div>' +
        (forOther ? (
          '<label class="mvch-label" for="mvch-rn-' + id + '">Their name</label><input class="mvch-input" id="mvch-rn-' + id + '" data-field="recName" autocomplete="off" maxlength="' + shop.limits.name + '" value="' + esc(st.recName) + '" data-testid="mvch-rec-name" />' +
          '<label class="mvch-label" for="mvch-re-' + id + '">Their email</label><input class="mvch-input" id="mvch-re-' + id + '" data-field="recEmail" type="email" inputmode="email" autocomplete="off" value="' + esc(st.recEmail) + '" data-testid="mvch-rec-email" />' +
          '<p class="mvch-muted" style="margin:4px 0 0">We email the voucher to them. We use their email for nothing else.</p>' +
          '<label class="mvch-label" for="mvch-msg-' + id + '">Your message (optional)</label><textarea class="mvch-input" id="mvch-msg-' + id + '" data-field="message" maxlength="' + shop.limits.message + '" data-testid="mvch-message">' + esc(st.message) + '</textarea>' +
          '<p class="mvch-count" data-mvch-count>' + st.message.length + ' / ' + shop.limits.message + '</p>' +
          '<label class="mvch-label" for="mvch-from-' + id + '">From (optional)</label><input class="mvch-input" id="mvch-from-' + id + '" data-field="fromName" autocomplete="off" maxlength="' + shop.limits.name + '" placeholder="' + esc(buyerName() || 'Your name') + '" value="' + esc(st.fromName) + '" data-testid="mvch-from" />' +
          '<p class="mvch-label">When should we send it?</p><div class="mvch-two">' +
            '<button type="button" class="mvch-chip" data-send="now" aria-pressed="' + !st.sendLater + '" data-testid="mvch-send-now">Now</button>' +
            '<button type="button" class="mvch-chip" data-send="later" aria-pressed="' + st.sendLater + '" data-testid="mvch-send-later">On a day</button></div>' +
          (st.sendLater ? '<label class="mvch-date" style="margin-top:8px"><span class="mvch-chip" data-mvch-day>' + esc(sendDayWords()) + '</span>' +
            '<input type="date" data-field="sendOn" min="' + esc(today) + '" max="' + esc(shop.send.last_day) + '" value="' + esc(st.sendOn) + '" aria-label="The day to send it" data-testid="mvch-send-on" /></label>' +
            '<p class="mvch-muted" style="margin:6px 0 0">Up to 12 months ahead. It goes at ' + String(shop.send.hour).padStart(2, '0') + ':00 that day, and can be spent for its full time from then.</p>' : '') +
          '<label class="mvch-check"><input type="checkbox" data-field="copy" ' + (st.copy ? 'checked' : '') + ' data-testid="mvch-copy" /> <span>Email me a receipt too (it doesn\'t show the code)</span></label>'
        ) : '<p class="mvch-muted" style="margin:10px 0 0">We email the voucher to you as soon as it is paid.</p>') +
      '</div>' +
      // 3. Your details.
      '<div class="mvch-box"><h3 class="mvch-h3">Your details</h3><div data-mvch-who></div>' +
        '<label class="mvch-check"><input type="checkbox" data-field="terms" ' + (st.terms ? 'checked' : '') + ' data-testid="mvch-terms" /> <span>' + esc(shop.words.terms_text) + '</span></label>' +
        '<label class="mvch-check"><input type="checkbox" data-field="marketing" ' + (st.marketing ? 'checked' : '') + ' data-testid="mvch-marketing" /> <span>' + esc(shop.words.marketing_text) + '</span></label>' +
        (shop.words.policy_url ? '<p class="mvch-muted" style="margin:0" data-testid="mvch-privacy">See our <a href="' + esc(shop.words.policy_url) + '" target="_blank" rel="noopener">privacy policy</a> for how we look after your details and your rights.</p>' : '') +
      '</div>' +
      '</fieldset>' +
      // 4. Pay: the Payment Element is mounted once into data-mvch-pay-el and never redrawn.
      '<div class="mvch-box" data-mvch-pay><h3 class="mvch-h3">Pay</h3><div data-mvch-pay-in></div></div>' +
      '</div>'
    wireForm()
    drawWho()
    drawPay()
    drawFace()
    fitFaces(root)
  }

  /** Your details: the account (signed in, or signing in through mountSignIn()), or a guest's name and email. */
  function drawWho() {
    const box = root.querySelector('[data-mvch-who]')
    if (!box) return
    const guestHtml = '<label class="mvch-label" for="mvch-bn-' + id + '">Your name</label><input class="mvch-input" id="mvch-bn-' + id + '" data-field="buyerName" autocomplete="name" maxlength="' + shop.limits.name + '" value="' + esc(st.buyerName) + '" data-testid="mvch-buyer-name" />' +
      '<label class="mvch-label" for="mvch-be-' + id + '">Your email</label><input class="mvch-input" id="mvch-be-' + id + '" data-field="buyerEmail" type="email" inputmode="email" autocomplete="email" value="' + esc(st.buyerEmail) + '" data-testid="mvch-buyer-email" />' +
      '<p class="mvch-muted" style="margin:4px 0 0">For your receipt' + (st.forMe ? ' and the voucher' : '') + '.</p>'
    if (!shop.accounts.open) { box.innerHTML = guestHtml; wireInputs(box); return }
    if (st.member || st.who === 'account') {
      box.innerHTML = st.member ? '' : '<button type="button" class="mvch-link" data-who="guest" data-testid="mvch-as-guest">Continue as a guest instead</button>'
      box.prepend(accountEl())
      box.querySelector('[data-who=guest]')?.addEventListener('click', () => { st.who = 'guest'; drawWho(); drawPay() })
      return
    }
    if (st.who === 'guest') {
      box.innerHTML = guestHtml + '<button type="button" class="mvch-link" data-who="account" data-testid="mvch-to-account">Sign in or make an account instead</button>'
      wireInputs(box)
      box.querySelector('[data-who=account]').addEventListener('click', () => { st.who = 'account'; drawWho(); drawPay() })
      return
    }
    box.innerHTML = '<p class="mvch-muted" style="margin:0 0 4px">With an account you can keep your vouchers together and check what is left on them.</p>' +
      '<button type="button" class="mvch-btn" data-who="account" data-testid="mvch-sign-in">Sign in or make an account</button>' +
      '<button type="button" class="mvch-btn mvch-ghost" data-who="guest" data-testid="mvch-guest">Continue as a guest</button>'
    for (const b of box.querySelectorAll('[data-who]')) b.addEventListener('click', () => { st.who = b.dataset.who; drawWho(); drawPay() })
  }

  /** The account's box: mountSignIn() the first time it is needed, the same element after. */
  function accountEl() {
    if (!signInEl) {
      signInEl = document.createElement('div')
      signInEl.dataset.testid = 'mvch-account'
      mountAccount(signInEl)
    }
    return signInEl
  }

  /** The guest account's sign-in (one sign-in for the page: /loyalty-api/app.js), loaded only when asked for. */
  async function mountAccount(el) {
    try {
      const { mountSignIn } = await import('/loyalty-api/app.js')
      signIn = mountSignIn(el, {
        slug, api: '/loyalty-api',
        onSession: s => {
          const was = !!st.member
          st.member = s ? s.member : null
          st.session = s ? s.session : null
          if (!s && st.who !== 'guest') st.who = 'account'
          if (was !== !!st.member) {
            if (st.done) { render(); return }
            drawWho(); drawPay(); drawFace()
          }
        },
      })
    } catch {
      el.innerHTML = '<p class="mvch-err">Signing in isn\'t working just now: continue as a guest.</p>'
    }
  }

  function drawPay() {
    const box = root.querySelector('[data-mvch-pay-in]')
    if (!box) return
    const d = design()
    const amount = amountOf(d)
    const total = d && amount != null ? moneyShort(amount) : ''
    if (st.purchase) {
      // Paying: the card form is mounted once (showStripe()); only the words around it change.
      if (box.querySelector('[data-mvch-pay-el]')) {
        const err = box.querySelector('[data-mvch-pay-err]')
        if (err) { err.textContent = st.error || ''; err.classList.toggle('mvch-hidden', !st.error) }
        // Once the card went through, nothing may start a second purchase.
        box.querySelector('[data-act=change]')?.classList.toggle('mvch-hidden', !!st.purchase.paid)
        return
      }
      box.innerHTML = '<div class="mvch-sum"><span>' + esc(d.name) + '</span><span data-testid="mvch-total">' + esc(moneyShort(st.purchase.amount_pence)) + '</span></div>' +
        '<p class="mvch-err mvch-hidden" role="alert" data-mvch-pay-err></p>' +
        '<div class="mvch-pay-el" data-mvch-pay-el data-testid="mvch-pay-el"><p class="mvch-muted">Loading the card form&hellip;</p></div>' +
        '<button type="button" class="mvch-btn" data-act="pay" disabled data-testid="mvch-pay">Pay ' + esc(moneyShort(st.purchase.amount_pence)) + '</button>' +
        '<p class="mvch-muted" style="margin:10px 0 0">Paid securely through Stripe. Your card details never reach this website.</p>' +
        '<button type="button" class="mvch-link" data-act="change" data-testid="mvch-change">Change something</button>'
      box.querySelector('[data-act=change]').addEventListener('click', e => changePurchase(st.purchase, e.currentTarget))
      showStripe(box)
      return
    }
    box.innerHTML = (total ? '<div class="mvch-sum"><span>Total</span><span data-testid="mvch-total">' + esc(total) + '</span></div>' : '') +
      (st.error ? '<p class="mvch-err" role="alert" data-testid="mvch-error">' + esc(st.error) + '</p>' : '') +
      '<button type="button" class="mvch-btn" data-act="start" ' + (shop.payment.ready && !st.busy ? '' : 'disabled') + ' data-testid="mvch-continue">' +
        (st.busy ? 'One moment&hellip;' : 'Continue to payment') + '</button>'
    box.querySelector('[data-act=start]').addEventListener('click', start)
  }

  /**
   * Change something: the purchase is given up on the server before the form
   * opens again (W2 review fixes), so it isn't counted against the buyer's
   * purchases a day and its payment can't be taken afterwards. Paid already
   * (a confirm whose answer was lost): the confirmation, never a second
   * purchase. Not reached: the payment stays as it was.
   */
  async function changePurchase(p, link) {
    if (!p || p.paid) return
    link.disabled = true
    st.error = ''
    drawPay()
    let out
    try {
      out = await call('/purchases/' + encodeURIComponent(p.sale_id) + '/cancel', { method: 'POST', body: { k: p.k } })
    } catch (e) {
      link.disabled = false
      st.error = e.message
      drawPay()
      return
    }
    if (st.purchase !== p) return
    if (!out.given_up && out.status === 'pending') {
      // Stripe is still taking the payment: wait for it as after Pay.
      p.paid = true
      drawPay()
      await settle(p)
      return
    }
    if (!out.given_up && out.status === 'paid') {
      st.done = out
      st.purchase = null
      render()
      return
    }
    st.purchase = null
    render()
  }

  /** Focus what puts the problem right (the field, the sign-in choice, the design), after drawPay() took the button away. */
  function focusProblem(why) {
    const field = { recipient_name: 'recName', recipient_email: 'recEmail', buyer_name: 'buyerName', buyer_email: 'buyerEmail', terms: 'terms', deliver_on: 'sendOn', amount: 'otherText', message: 'message', from_name: 'fromName' }[why.field]
    const el = why.field === 'who' ? root.querySelector('[data-mvch-who] input, [data-mvch-who] button')
      : why.field === 'design' ? (root.querySelector('[data-design][aria-pressed="true"]') || root.querySelector('[data-design]'))
        : (field && root.querySelector('[data-field="' + field + '"]')) || (why.field === 'amount' ? root.querySelector('[data-amount]') : null)
    el?.focus()
  }

  /** Continue to payment: the purchase is checked here in the rule's own words, then started (W1). */
  async function start() {
    const why = problem()
    if (why) {
      st.error = why.words
      drawPay()
      focusProblem(why)
      return
    }
    st.busy = true
    st.error = ''
    drawPay()
    try {
      const out = await call('/purchases', { method: 'POST', body: purchaseBody(), session: st.member ? st.session : null })
      st.purchase = out
      st.busy = false
      render()
      // The card form is below the (now locked) form: bring it into view.
      root.querySelector('[data-mvch-pay]')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    } catch (e) {
      st.busy = false
      st.error = e.status === 401 ? 'Please sign in again, or continue as a guest.' : e.message
      // A sign-in that has ended: the account box shows the sign-in again.
      if (e.status === 401) signIn?.refresh()
      if (e.code === 'words_changed' && e.data?.words) {
        // The words changed while the page was open (business names): the
        // new ones shown, both ticks cleared, the buyer reads and ticks again.
        shop.words = e.data.words
        st.terms = false
        st.marketing = false
        render()
        focusProblem({ field: 'terms' })
        return
      }
      drawPay()
    }
  }

  /** The Pay button ready again: Pay, or Try again once the card went through (only the server is asked then). */
  function payReady(p) {
    const btn = root.querySelector('[data-act=pay]')
    if (!btn || st.purchase !== p) return
    btn.disabled = false
    btn.textContent = p.paid ? 'Try again' : 'Pay ' + moneyShort(p.amount_pence)
  }

  /** Stripe.js's answer to a second confirm of a payment that went through: paid, not refused. */
  const paidAlready = err => !!err && err.code === 'payment_intent_unexpected_state'
    && ['succeeded', 'processing', 'requires_capture'].includes(err.payment_intent && err.payment_intent.status)

  /** Stripe's Payment Element for this purchase, mounted once; a declined card stays on the same payment. */
  async function showStripe(box) {
    const p = st.purchase
    const btn = box.querySelector('[data-act=pay]')
    const showError = m => { st.error = m || ''; drawPay() }
    let stripe
    let elements
    try {
      const Stripe = await loadStripeJs()
      if (st.purchase !== p) return
      // stripeAccount only through Connect: a group on its own Stripe account has none (migration 332).
      stripe = p.payment.account ? Stripe(p.payment.publishable_key, { stripeAccount: p.payment.account }) : Stripe(p.payment.publishable_key)
      const css = getComputedStyle(root)
      elements = stripe.elements({
        clientSecret: p.payment.client_secret,
        appearance: {
          theme: 'stripe',
          variables: {
            colorPrimary: (css.getPropertyValue('--mvch-primary') || '').trim() || '#630812',
            fontFamily: css.fontFamily,
            borderRadius: '8px',
          },
        },
      })
      const el = elements.create('payment', { layout: 'tabs' })
      const at = box.querySelector('[data-mvch-pay-el]')
      at.innerHTML = ''
      el.mount(at)
      el.on('ready', () => { btn.disabled = false })
      el.on('loaderror', e => showError((e && e.error && e.error.message) || 'The card form could not be loaded.'))
    } catch (e) {
      showError(e.message)
      return
    }
    btn.addEventListener('click', async () => {
      btn.disabled = true
      btn.textContent = p.paid ? 'One moment…' : 'Paying…'
      showError('')
      // Once Stripe took the card, a retry asks the server again and never confirms twice (W2 review fixes).
      if (!p.paid) {
        let res
        try {
          // allow_redirects is never on the payment (W1), so nothing leaves the page.
          res = await stripe.confirmPayment({ elements, redirect: 'if_required', confirmParams: { return_url: location.href } })
        } catch (e) {
          res = { error: { message: e.message } }
        }
        if (res.error && !paidAlready(res.error)) {
          showError(res.error.message || 'The payment didn\'t go through. Please try again.')
          payReady(p)
          return
        }
        p.paid = true
        drawPay()
      }
      await settle(p)
    })
  }

  /**
   * The server reads the payment from Stripe (never this page's word) and
   * settles it once; then the confirmation. Called once Stripe took the card
   * (p.paid): if the server can't be reached, Try again asks it again.
   */
  async function settle(p) {
    try {
      let out = await call('/purchases/' + encodeURIComponent(p.sale_id) + '/confirm', { method: 'POST', body: { k: p.k } })
      if (out.declined) { p.paid = false; st.error = out.declined; drawPay(); payReady(p); return }
      // A payment still being confirmed by the bank: look again for a little while.
      for (let i = 0; out.status === 'pending' && i < 10; i++) {
        await new Promise(r => setTimeout(r, 2000))
        out = await call('/purchases/' + encodeURIComponent(p.sale_id) + '?k=' + encodeURIComponent(p.k))
      }
      if (out.status !== 'paid' && out.status !== 'pending') {
        // Not a payment that bought the voucher (given up in the meantime, or given straight back): start again.
        st.purchase = null
        st.error = (out.status_words || 'This purchase didn\'t go through') + '. Please start again.'
        render()
        return
      }
      st.done = out
      st.purchase = null
      render()
      root.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
      // The balance block on this page (My account) lists the account's vouchers again (merge fixes).
      boughtHere(slug)
    } catch (e) {
      // The card went through: the webhook settles it even if this page never does.
      st.error = 'Your payment went through, but we couldn\'t finish here just now. Tap Try again. We email the voucher once the payment is confirmed, even if you leave this page.'
      drawPay()
      payReady(p)
    }
  }

  function doneHtml() {
    const o = st.done
    const tz = shop.send.time_zone
    const paid = o.status === 'paid'
    // The server's word on when the recipient's email goes: a gift for today bought before the send hour waits too.
    const later = !o.for_me && !!o.sends_at
    const when = later ? dayText(o.sends_at, tz) + ' at ' + String(shop.send.hour).padStart(2, '0') + ':00' : ''
    const whose = o.recipient_first_name ? o.recipient_first_name + '\'s' : 'their'
    let what
    if (!paid) {
      what = 'We\'re waiting for your bank to confirm the payment. Once it does, ' + (o.for_me ? 'we email the voucher to you straight away'
        : later ? 'we email ' + whose + ' gift voucher to ' + (o.emailed_to || 'them') + ' on ' + when
          : 'we email ' + whose + ' gift voucher to them straight away') + ': you don\'t need to stay on this page.'
    } else if (o.for_me) what = 'Your gift voucher is on its way to ' + (o.emailed_to || 'your email') + '.'
    else if (later) what = 'We\'ll email ' + (o.recipient_first_name || 'them') + '\'s gift voucher to ' + (o.emailed_to || 'them') + ' on ' + when + '.'
    else what = 'We\'ve emailed ' + (o.recipient_first_name || 'them') + '\'s gift voucher to ' + (o.emailed_to || 'them') + '.'
    const v = o.voucher
    const rows = [
      ['Gift voucher', o.item_label || o.design_name || ''],
      // Paid only once it is: while the bank confirms, it is the amount to pay (merge fixes).
      [paid ? 'Paid' : 'Amount', moneyShort(o.amount_pence)],
      ...(v ? [['Voucher number', v.voucher_no]] : []),
      ...(v && v.expires_on ? [['Can be spent until', dayText(deliverAt(v.expires_on, 12, tz), tz)]] : []),
    ].filter(r => r[1])
    // Only a voucher for themselves joins an account made with this email (a gift is the recipient's, D15).
    const account = paid && o.for_me && shop.accounts.open && !st.member
    return '<div class="mvch-box" data-testid="mvch-done">' +
      '<p class="mvch-ok" data-testid="mvch-done-words"><strong>' + (paid ? 'Thank you!' : 'Thank you.') + '</strong> ' + esc(what) + '</p>' +
      '<dl class="mvch-dl">' + rows.map(r => '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>').join('') + '</dl>' +
      (paid && !o.for_me ? '<p class="mvch-muted" style="margin:12px 0 0">The code is only in their email. Keep this page\'s voucher number if you need to ask us about it.</p>' : '') +
      '</div>' +
      (account ? '<div class="mvch-box" data-testid="mvch-keep"><h3 class="mvch-h3">Make an account to keep it</h3>' +
        '<p class="mvch-p mvch-muted">Use the email you bought with' + (o.receipt_to ? ' (' + esc(o.receipt_to) + ')' : '') + ' to keep your gift vouchers together and check what is left on them.</p>' +
        '<div data-mvch-keep></div></div>' : '') +
      '<button type="button" class="mvch-btn mvch-ghost" data-act="again" data-testid="mvch-again">Buy another gift voucher</button>'
  }

  function wireDone() {
    const keep = root.querySelector('[data-mvch-keep]')
    if (keep) keep.appendChild(accountEl())
    root.querySelector('[data-act=again]').addEventListener('click', () => {
      Object.assign(st, { done: null, purchase: null, error: '', recName: '', recEmail: '', message: '', fromName: '', sendLater: false, sendOn: '', copy: false, terms: false, marketing: false })
      render()
    })
  }

  // ── Events ───────────────────────────────────────────────────────────────

  /** Typing changes the state and the live face, never redraws the box being typed in. */
  function wireInputs(scope) {
    for (const el of scope.querySelectorAll('[data-field]')) {
      const key = el.dataset.field
      const on = el.type === 'checkbox' ? 'change' : 'input'
      el.addEventListener(on, () => {
        st[key] = el.type === 'checkbox' ? el.checked : el.value
        if (st.error) { st.error = ''; drawPay() }
        if (key === 'message') { const c = root.querySelector('[data-mvch-count]'); if (c) c.textContent = st.message.length + ' / ' + shop.limits.message }
        if (key === 'sendOn') { const b = root.querySelector('[data-mvch-day]'); if (b) b.textContent = sendDayWords() }
        if (key === 'otherText') drawPay()
        if (key === 'buyerName') { const f = root.querySelector('[data-field=fromName]'); if (f) f.placeholder = st.buyerName || 'Your name' }
        drawFace()
      })
    }
  }

  function wireForm() {
    const form = root.querySelector('[data-mvch-form]')
    wireInputs(form)
    // A desktop browser opens a hidden date input's calendar only from its own icon: open it from anywhere on the button.
    form.querySelector('[data-field=sendOn]')?.addEventListener('click', e => { try { e.currentTarget.showPicker?.() } catch { /* open already, or not allowed */ } })
    for (const b of form.querySelectorAll('[data-design]')) {
      b.addEventListener('click', () => {
        const d = shop.designs.find(x => x.id === b.dataset.design)
        if (!d || d.id === st.designId) return
        st.designId = d.id
        st.amount = d.kind === 'item' ? d.amounts[0] : (d.amounts[0] ?? null)
        st.other = d.kind !== 'item' && !d.amounts.length && !!d.open
        st.face = 'front'
        st.error = ''
        render()
      })
    }
    form.addEventListener('click', e => {
      const t = e.target.closest('button')
      if (!t || !form.contains(t)) return
      if (t.dataset.amount) {
        st.other = t.dataset.amount === 'other'
        if (!st.other) st.amount = Number(t.dataset.amount)
        st.error = ''
        const box = root.querySelector('[data-mvch-amount]')
        box.innerHTML = amountHtml(design())
        wireInputs(box)
        if (st.other) box.querySelector('[data-field=otherText]')?.focus()
        drawPay()
        drawFace()
      } else if (t.dataset.for) {
        st.forMe = t.dataset.for === 'me'
        st.error = ''
        render()
      } else if (t.dataset.send) {
        st.sendLater = t.dataset.send === 'later'
        if (st.sendLater && !st.sendOn) st.sendOn = shop.send.today
        render()
      }
    })
    root.querySelector('[data-mvch-face]')?.addEventListener('click', e => {
      const t = e.target.closest('[data-face-side]')
      if (!t) return
      st.face = t.dataset.faceSide
      drawFace()
    })
  }

  // A sign-in or sign-out in another copy (the loyalty card, the ordering page) or another tab.
  window.addEventListener('storage', e => { if (e.key === SESSION_KEY && signIn) signIn.refresh() })
  window.addEventListener('resize', () => fitFaces(root))
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => fitFaces(root))

  async function refresh() {
    root.innerHTML = '<p class="mvch-muted">Loading&hellip;</p>'
    try {
      shop = await call('')
    } catch (e) {
      root.innerHTML = e.status === 404 ? '' : '<div class="mvch-box"><p class="mvch-p">' + esc(e.message) + '</p></div>'
      return
    }
    if (!shop.designs.some(d => d.id === st.designId)) {
      const first = shop.designs[0]
      st.designId = first ? first.id : null
      st.amount = first ? (first.kind === 'item' ? first.amounts[0] : (first.amounts[0] ?? null)) : null
      st.other = !!first && first.kind !== 'item' && !first.amounts.length && !!first.open
    }
    // Someone signed in already (the loyalty card, an earlier visit): their account is the buyer.
    let signedIn = false
    try { signedIn = !!localStorage.getItem(SESSION_KEY) } catch { signedIn = false }
    if (signedIn && shop.accounts.open && !st.who) st.who = 'account'
    render()
  }
  refresh()
  return { refresh }
}

// ── The balance look-up and the guest's account (gift vouchers step W3) ───

/** A voucher's history as its holder reads it (value rows only, from the server's guestHistory()). */
function historyHtml(list) {
  if (!list || !list.length) return ''
  return '<ul class="mvch-hist">' + list.map(h => '<li><span>' + esc(h.words) + (h.venue ? ' <span class="mvch-muted">at ' + esc(h.venue) + '</span>' : '') +
    '<br><span class="mvch-muted">' + esc(h.day) + '</span></span><span>' + esc(h.amount || '') + '</span></li>').join('') + '</ul>'
}

/**
 * What a voucher is, as a heading: its design's name (an item voucher's
 * dish when there is no design name), never the words of the big value line
 * under it (an item voucher's value is what it buys, often its design's name
 * too: W3 review fixes).
 */
const whatOf = v => {
  const name = v.design_name || v.item_label || ''
  return name && name !== v.value_words ? name : 'Gift voucher'
}

/**
 * A voucher as its holder sees it (the look-up's holder answer and the
 * account's held vouchers): what is left, its state, expiry, where and how
 * to spend it, and its history behind a tap. extra: html after the details
 * (the account's Show code).
 */
function heldHtml(v, { extra = '', open = false } = {}) {
  const live = v.state === 'active'
  return '<div class="mvch-box" data-testid="mvch-held">' +
    '<div class="mvch-v-top"><span class="mvch-v-name">' + esc(whatOf(v)) + '</span>' +
      '<span class="mvch-pill' + (live ? ' mvch-live' : '') + '" data-testid="mvch-held-status">' + esc(v.status_words) + '</span></div>' +
    '<p class="mvch-big" data-testid="mvch-held-value">' + esc(v.value_words) + '</p>' +
    (v.left_words ? '<p class="mvch-muted" style="margin:2px 0 8px">' + esc(v.left_words) + '</p>' : '') +
    (v.expiry_words ? '<p class="mvch-p" style="margin:8px 0 4px">' + esc(v.expiry_words) + '</p>' : '') +
    (v.valid_at && live ? '<p class="mvch-muted" style="margin:0 0 4px">Can be spent at ' + esc(v.valid_at) + '.</p>' : '') +
    (v.how_to ? '<p class="mvch-muted" style="margin:0 0 4px">' + esc(v.how_to) + '</p>' : '') +
    extra +
    (v.history && v.history.length ? '<details class="mvch-more"' + (open ? ' open' : '') + '><summary>History</summary>' + historyHtml(v.history) + '</details>' : '') +
    '</div>'
}

/**
 * Draw the gift voucher balance look-up into `root` (step W3).
 *   opts.slug        the website slug (required)
 *   opts.api         '/voucher-api'
 *   opts.loyaltyApi  '/loyalty-api' (the account's sign-in and its own page)
 *   opts.titleTag    'h1' | 'h2'
 *   opts.title       the heading; blank = Check a gift voucher
 *   opts.intro       words under it; blank = none
 *   opts.accounts    { open, loyalty } (siteVouchers(), live): the My account
 *                    tab only while guests can sign in; loyalty = the points
 *                    programme is on (its own card page holds the account then)
 *   opts.showAccount the My account tab (default true)
 * Returns { refresh }.
 */
export function mountVoucherBalance(root, opts = {}) {
  injectCss()
  root.classList.add('mvch')
  const id = ++mounted
  const slug = String(opts.slug || '')
  const API = (opts.api || API_DEFAULT) + '/t/' + encodeURIComponent(slug)
  const LOYALTY_API = opts.loyaltyApi || '/loyalty-api'
  const SESSION_KEY = 'mcrn_loyalty_' + slug
  const tag = opts.titleTag === 'h1' ? 'h1' : 'h2'
  const accounts = opts.accounts || { open: false, loyalty: false }
  const withAccount = opts.showAccount !== false && !!accounts.open
  const session = () => { try { return localStorage.getItem(SESSION_KEY) } catch { return null } }
  const st = {
    tab: withAccount && session() ? 'account' : 'code',
    code: '', email: '', busy: false, result: null, error: '',
    member: null, mine: null, mineError: '', shown: {}, addCode: '', addEmail: '', addMsg: '', addError: '', adding: false, note: '',
  }
  let signIn = null
  let signInEl = null
  let accountEl = null
  let loyaltyMounted = false

  async function call(path, { method = 'GET', body, auth = false } = {}) {
    const headers = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    const s = auth ? session() : null
    if (s) headers.authorization = 'Loyalty ' + s
    const res = await fetch(API + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      const e = new Error(data?.error || 'Something went wrong. Please try again.')
      e.status = res.status
      e.code = data?.code
      throw e
    }
    return data
  }

  const head = () => {
    const title = String(opts.title || '').trim() || 'Check a gift voucher'
    const intro = String(opts.intro || '').trim()
    return '<' + tag + ' class="mvch-title" data-testid="mvch-balance-title">' + esc(title) + '</' + tag + '>' + (intro ? '<p class="mvch-intro">' + esc(intro) + '</p>' : '')
  }

  function render() {
    const tabs = withAccount ? '<div class="mvch-tabs" role="group" aria-label="How to check">' +
      [['code', 'Code and email'], ['account', 'My account']].map(([k, label]) =>
        '<button type="button" class="mvch-chip" data-btab="' + k + '" aria-pressed="' + (st.tab === k) + '" data-testid="mvch-btab-' + k + '">' + label + '</button>').join('') +
      '</div>' : ''
    root.innerHTML = head() + tabs + '<div data-mvch-pane></div>'
    for (const b of root.querySelectorAll('[data-btab]')) {
      b.addEventListener('click', () => {
        if (st.tab === b.dataset.btab) return
        st.tab = b.dataset.btab
        render()
      })
    }
    const pane = root.querySelector('[data-mvch-pane]')
    if (st.tab === 'account' && withAccount) drawAccount(pane)
    else drawCode(pane)
  }

  // ── Code and email ─────────────────────────────────────────────────────

  function resultHtml() {
    if (st.error) return '<p class="mvch-err" role="alert" data-testid="mvch-balance-error">' + esc(st.error) + '</p>'
    const r = st.result
    if (!r) return ''
    if (r.level === 'holder') return heldHtml(r, { open: false })
    if (r.level === 'gift_waiting') {
      // Not gone yet (D15): the value and where it is, from the server's giftDelivery().
      return '<div class="mvch-box" data-testid="mvch-gift-waiting"><div class="mvch-v-top"><span class="mvch-v-name">' + esc(whatOf(r)) + '</span></div>' +
        '<p class="mvch-big">' + esc(r.value_words) + '</p>' +
        '<p class="mvch-p" style="margin:8px 0 4px" data-testid="mvch-gift-delivery">' + esc(r.delivery_words) + '.</p>' +
        (r.delivery === 'not_sent' ? ''
          : '<p class="mvch-muted" style="margin:0">The gift voucher and its code go to the person it is for.</p>') + '</div>'
    }
    return '<div class="mvch-box" data-testid="mvch-gift-sent"><div class="mvch-v-top"><span class="mvch-v-name">' + esc(whatOf(r)) + '</span>' +
      '<span class="mvch-pill' + (r.state === 'active' ? ' mvch-live' : '') + '">' + esc(r.status_words) + '</span></div>' +
      (r.expiry_words ? '<p class="mvch-p" style="margin:8px 0 4px">' + esc(r.expiry_words) + '</p>' : '') +
      '<p class="mvch-muted" style="margin:0">It went to the person it is for: only they can see what is left on it.</p></div>'
  }

  function drawCode(pane) {
    pane.innerHTML = '<form class="mvch-box" data-mvch-look novalidate>' +
      '<label class="mvch-label" style="margin-top:0" for="mvch-lc-' + id + '">Gift voucher code</label>' +
      '<input class="mvch-input" id="mvch-lc-' + id + '" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" placeholder="XXXX-XXXX-XXXX-XXXX" value="' + esc(st.code) + '" data-testid="mvch-look-code" />' +
      '<label class="mvch-label" for="mvch-le-' + id + '">Email</label>' +
      '<input class="mvch-input" id="mvch-le-' + id + '" name="email" type="email" inputmode="email" autocomplete="email" value="' + esc(st.email) + '" data-testid="mvch-look-email" />' +
      '<p class="mvch-muted" style="margin:4px 0 0">The email it was sent to, or yours if you bought it for yourself.</p>' +
      '<button type="submit" class="mvch-btn" ' + (st.busy ? 'disabled' : '') + ' data-testid="mvch-look-go">' + (st.busy ? 'One moment&hellip;' : 'Check it') + '</button>' +
      '</form><div aria-live="polite" data-mvch-result>' + resultHtml() + '</div>'
    const f = pane.querySelector('form')
    f.addEventListener('submit', async e => {
      e.preventDefault()
      st.code = f.code.value.trim()
      st.email = f.email.value.trim()
      if (!st.code || !st.email) {
        st.result = null
        st.error = !st.code ? 'Type the code from the gift voucher' : 'Type the email it was sent to'
        drawCode(pane)
        pane.querySelector(!st.code ? '[name=code]' : '[name=email]')?.focus()
        return
      }
      st.busy = true
      st.error = ''
      st.result = null
      drawCode(pane)
      try {
        st.result = await call('/balance', { method: 'POST', body: { code: st.code, email: st.email } })
      } catch (err) {
        st.error = err.message
      }
      st.busy = false
      drawCode(pane)
      pane.querySelector('[data-mvch-result]')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    })
  }

  // ── My account ─────────────────────────────────────────────────────────

  /** The sign-in (mountSignIn(), one sign-in for the page), loaded the first time My account is opened. */
  async function mountAccount() {
    signInEl = document.createElement('div')
    signInEl.dataset.testid = 'mvch-balance-signin'
    accountEl = document.createElement('div')
    accountEl.dataset.testid = 'mvch-balance-account'
    // Its heading the size of this block's own (Your gift vouchers), not a page title's.
    accountEl.style.setProperty('--mloy-title-size', '20px')
    accountEl.style.marginTop = '18px'
    try {
      const mod = await import('/loyalty-api/app.js')
      signIn = mod.mountSignIn(signInEl, {
        slug, api: LOYALTY_API,
        onSession: s => {
          const was = st.member ? st.member.id : null
          st.member = s ? s.member : null
          if ((st.member ? st.member.id : null) !== was) { st.mine = null; st.shown = {}; st.addMsg = ''; st.addError = ''; st.note = '' }
          if (was && !st.member && loyaltyMounted) {
            // Signed out, or the account deleted from the account module below: its own words say which.
            setTimeout(() => {
              const said = accountEl.querySelector('.mloy-ok')
              if (said && !st.member) { st.note = said.textContent; redrawAccount() }
            }, 0)
          }
          // With the programme off the account's own page (details, data, delete) is the loyalty card's account mode, here.
          if (st.member && !accounts.loyalty && !loyaltyMounted) {
            loyaltyMounted = true
            mod.mountLoyalty(accountEl, { slug, api: LOYALTY_API, titleTag: 'h2', title: 'Your account', parts: { how: false } })
          }
          if (st.tab === 'account') redrawAccount()
          if (st.member && !st.mine) loadMine()
        },
      })
    } catch {
      signInEl.innerHTML = '<p class="mvch-err">Signing in isn\'t working just now. Check a voucher with its code and email instead.</p>'
    }
  }

  async function loadMine() {
    st.mineError = ''
    try {
      st.mine = await call('/me/vouchers', { auth: true })
    } catch (err) {
      st.mine = null
      if (err.status === 401) { signIn?.refresh(); return }
      st.mineError = err.message
    }
    if (st.tab === 'account') redrawAccount()
  }

  function mineHtml() {
    if (st.mineError) return '<p class="mvch-err" role="alert">' + esc(st.mineError) + '</p>'
    if (!st.mine) return '<p class="mvch-muted">Loading your gift vouchers&hellip;</p>'
    const held = st.mine.held || []
    const gifts = st.mine.gifts || []
    const heldPart = held.length
      ? held.map(v => {
        const shown = st.shown[v.id]
        const extra = v.can_show_code
          ? (shown && shown.code
            ? '<div data-testid="mvch-shown-code"><div class="mvch-qr">' + qrSvg(shown.qr, { margin: 2, title: 'QR code for your gift voucher' }) + '</div>' +
              '<p class="mvch-code">' + esc(shown.code) + '</p>' +
              '<p class="mvch-muted" style="text-align:center;margin:4px 0 0">Show this at the till. Keep it safe: whoever has the code can spend it.</p>' +
              (shown.page_url ? '<a class="mvch-a" href="' + esc(shown.page_url) + '" target="_blank" rel="noopener">Open your gift voucher to print it</a>' : '') +
              '<button type="button" class="mvch-btn mvch-ghost" data-hide-code="' + esc(v.id) + '">Hide the code</button></div>'
            : '<button type="button" class="mvch-btn" data-show-code="' + esc(v.id) + '" data-testid="mvch-show-code">Show code</button>' +
              (shown && shown.error ? '<p class="mvch-err" role="alert">' + esc(shown.error) + '</p>' : ''))
          : ''
        return heldHtml(v, { extra })
      }).join('')
      : '<div class="mvch-box" data-testid="mvch-none-held"><p class="mvch-p" style="margin:0">No gift vouchers here yet. Vouchers sent to ' + esc(st.member?.email || 'your email') + ' show here by themselves; add one sent to another email with its code below.</p></div>'
    const giftPart = gifts.length
      ? '<h3 class="mvch-h3" style="margin-top:18px">Gifts you sent</h3>' + gifts.map(g => '<div class="mvch-box" data-testid="mvch-gift">' +
          '<div class="mvch-v-top"><span class="mvch-v-name">' + esc(g.value_words) + (g.recipient_first_name ? ' for ' + esc(g.recipient_first_name) : '') + '</span>' +
          '<span class="mvch-pill' + (g.state === 'active' ? ' mvch-live' : '') + '">' + esc(g.status_words) + '</span></div>' +
          '<p class="mvch-muted" style="margin:0 0 2px">' + esc(whatOf(g)) + '</p>' +
          '<p class="mvch-p" style="margin:4px 0">' + esc(g.delivery_words) + '</p>' +
          (g.expiry_words ? '<p class="mvch-muted" style="margin:0">' + esc(g.expiry_words) + '</p>' : '') + '</div>').join('')
      : ''
    const addPart = '<form class="mvch-box" data-mvch-add novalidate><h3 class="mvch-h3">Add a gift voucher</h3>' +
      '<p class="mvch-muted" style="margin:0 0 4px">For one sent to another email of yours: its code and the email it was sent to.</p>' +
      '<label class="mvch-label" for="mvch-ac-' + id + '">Gift voucher code</label>' +
      '<input class="mvch-input" id="mvch-ac-' + id + '" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" placeholder="XXXX-XXXX-XXXX-XXXX" value="' + esc(st.addCode) + '" data-testid="mvch-add-code" />' +
      '<label class="mvch-label" for="mvch-ae-' + id + '">The email it was sent to</label>' +
      '<input class="mvch-input" id="mvch-ae-' + id + '" name="email" type="email" inputmode="email" autocomplete="off" value="' + esc(st.addEmail) + '" data-testid="mvch-add-email" />' +
      '<button type="submit" class="mvch-btn" ' + (st.adding ? 'disabled' : '') + ' data-testid="mvch-add-go">' + (st.adding ? 'One moment&hellip;' : 'Add it to my account') + '</button>' +
      (st.addError ? '<p class="mvch-err" role="alert" data-testid="mvch-add-error">' + esc(st.addError) + '</p>' : '') +
      (st.addMsg ? '<p class="mvch-ok" style="margin:12px 0 0" data-testid="mvch-add-ok">' + esc(st.addMsg) + '</p>' : '') +
      '</form>'
    return '<h3 class="mvch-h3">Your gift vouchers</h3>' + heldPart + giftPart + addPart
  }

  /**
   * My account's pane: [a line while signed out][the sign-in][the vouchers][the account module].
   * The sign-in and the account module are mounted once and moved into each
   * new pane, so they keep their state (and follow the page's other cards).
   */
  function buildAccountPane(pane) {
    if (!signInEl) mountAccount()
    pane.innerHTML = '<div data-mvch-why></div>'
    const list = document.createElement('div')
    list.dataset.mvchMine = ''
    pane.append(signInEl, list, accountEl)
  }

  function redrawAccount() {
    const pane = root.querySelector('[data-mvch-pane]')
    if (!pane || st.tab !== 'account') return
    if (!pane.querySelector('[data-mvch-mine]')) buildAccountPane(pane)
    const why = pane.querySelector('[data-mvch-why]')
    const list = pane.querySelector('[data-mvch-mine]')
    // Signed in with the programme off: the account module below holds the details and Sign out.
    signInEl.classList.toggle('mvch-hidden', !!st.member && !accounts.loyalty && loyaltyMounted)
    accountEl.classList.toggle('mvch-hidden', !st.member)
    if (!st.member) {
      why.innerHTML = (st.note ? '<p class="mvch-ok" data-testid="mvch-account-note">' + esc(st.note) + '</p>' : '') +
        '<p class="mvch-muted" style="margin:0 0 8px" data-testid="mvch-account-why">Sign in to see the gift vouchers sent to your email, check what is left on them and show their codes.</p>'
      list.innerHTML = ''
      return
    }
    why.innerHTML = ''
    list.innerHTML = mineHtml()
    wireMine(list)
  }

  function wireMine(list) {
    for (const b of list.querySelectorAll('[data-show-code]')) {
      b.addEventListener('click', async () => {
        const vid = b.dataset.showCode
        b.disabled = true
        try {
          st.shown[vid] = await call('/me/vouchers/' + encodeURIComponent(vid) + '/code', { auth: true })
        } catch (err) {
          st.shown[vid] = { error: err.message }
          if (err.status === 401) signIn?.refresh()
        }
        redrawAccount()
      })
    }
    for (const b of list.querySelectorAll('[data-hide-code]')) b.addEventListener('click', () => { delete st.shown[b.dataset.hideCode]; redrawAccount() })
    const f = list.querySelector('[data-mvch-add]')
    f?.addEventListener('submit', async e => {
      e.preventDefault()
      st.addCode = f.code.value.trim()
      st.addEmail = f.email.value.trim()
      st.addMsg = ''
      if (!st.addCode || !st.addEmail) {
        st.addError = !st.addCode ? 'Type the code from the gift voucher' : 'Type the email it was sent to'
        redrawAccount()
        root.querySelector('[data-mvch-add] [name=' + (!st.addCode ? 'code' : 'email') + ']')?.focus()
        return
      }
      st.adding = true
      st.addError = ''
      redrawAccount()
      try {
        const out = await call('/me/vouchers', { method: 'POST', auth: true, body: { code: st.addCode, email: st.addEmail } })
        st.mine = out
        st.addCode = ''
        st.addEmail = ''
        st.addMsg = 'Added to your account.'
      } catch (err) {
        st.addError = err.message
        if (err.status === 401) signIn?.refresh()
      }
      st.adding = false
      redrawAccount()
    })
  }

  function drawAccount(pane) {
    buildAccountPane(pane)
    redrawAccount()
    if (st.member && !st.mine) loadMine()
  }

  render()
  // A purchase on this page's shop: the account's list again (it holds what was bought for themselves, and lists the gifts).
  window.addEventListener(BOUGHT_EVENT, e => {
    if (e.detail?.slug !== slug || !st.member) return
    st.mine = null
    loadMine()
  })
  return { refresh: () => { st.mine = null; if (st.member) loadMine(); render() } }
}
