// src/services/voucherPage.js
//
// The guest's voucher page (gift vouchers step V5; docs/VOUCHERS.md 8, "The
// guest's voucher page"): /v/<token> and /v/<token>/print on the tenant's
// site (routes/siteRenderer.js, behind the staging password, noindex), drawn
// by views/site/voucher_app.eta with the brand only (logo, colours, name):
// the designed faces (shared/voucherLayout.js renderFaceHtml(), the card's
// one renderer) scaled to the screen, the code and its QR (inline SVG, no
// fetch), the balance or what it buys, expiry, where it is valid, how to
// spend it, a short history and the browser's Print / Save as PDF (the print
// page). There is no public server PDF: pdfBrowser makes one at a time, so a
// link anyone can open (or a mail scanner) mustn't start one.
//
//   serveVoucherPage(reply, { tenantId, token, print })   the page, or null (not found)
//   voucherPageData(tenantId, token, { print, at })        what the page shows, or null
//   voucherQrPng(token)                                     the hosted QR picture the emails
//                                                           show (GET /voucher-api/qr/<token>.png)
//   serveVoucherShop(reply, { tenantId })                   the stand-alone /vouchers page (W2), or null
//   voucherShopData(tenantId)                               what it shows, or null while Vouchers are off
//   guestHistory(tx, tenantId, vouchers, { limit })         vouchers' histories in the holder's words
//                                                           (this page, and W3's look-up and account)
//
// The stand-alone /vouchers page (gift vouchers step W2; docs/VOUCHERS.md 9):
// for a site with no published snapshot (D29), siteRenderer.js draws
// views/site/voucher_app.eta in its shop view, with the brand only (logo,
// colours, name), the shop's module (assets/voucherApp.js mountVoucherShop())
// and under it, from step W3, the balance look-up's (mountVoucherBalance()).
// A published site renders its own Gift vouchers page instead (page.eta).
//
// The tenant is found by the caller from the host (tenant_site, system mode,
// as the loyalty app is), never from the published snapshot, so it works for
// a tenant that has never published a site (D29); the voucher by its page
// token's hash and that tenant. A token that is wrong, another tenant's, or a
// voucher not sold yet is a plain not found. Opening the page stamps
// first_viewed_at and views (the office shows "opened (approximate)": mail
// apps' link scanners open links too) and, the first time, history viewed.
// The code is shown only while the voucher can be spent.

import { withTenant, systemSql } from '../config/db.js'
import { unseal } from './vault.js'
import { loadDesign, brand, homeVenue, tokenHash, PAGE_TOKEN, addHistory } from './voucherSvc.js'
import { siteVouchers } from './voucherSales.js'
import { renderFaceHtml, contextFor, layoutFontsUrl, layoutFonts, cardGeometry, normaliseVoucherLayout, VOUCHER_LAYOUT_CSS } from '../../../shared/voucherLayout.js'
import { fontFaceCss } from '../../../shared/brandFonts.js'
import { loadBrandFonts } from './brandFontsSvc.js'
import { qrSvg } from '../../../shared/qr.js'
import { qrBitmap, bitmapPng } from '../../../shared/pos/ticketGraphics.js'
import {
  voucherState, qrText, formatCode, balanceWords, signedMoney, dayText, spendWords, GUEST_HISTORY_WORDS, VALUE_KINDS,
} from '../../../shared/vouchers.js'

const HEX = /^#[0-9a-f]{6}$/i
const hex = (v, d) => (typeof v === 'string' && HEX.test(v) ? v : d)
function lum(h) {
  const n = parseInt(h.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(x => { const c = x / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

/** The page's colours from the brand's (brandColours()): one look for the voucher's page and the shop's. */
function pageColours(b) {
  const c = b.colours || {}
  const primary = hex(c.primary, '#630812')
  return {
    primary, onPrimary: lum(primary) > 0.45 ? '#111111' : '#ffffff',
    bg: hex(c.surface, '#f5f5f4'), surface: '#ffffff', text: hex(c.text, '#1f2937'),
    muted: hex(c.muted, '#6b7280'), border: hex(c.border, '#e5e7eb'), accent: hex(c.accent, primary),
  }
}

/**
 * The print page's paper: A4 with 12 mm margins, 186 mm across. The faces
 * go side by side, PRINT_GAP apart, no higher than PRINT_FACE_H, with the
 * code and the details side by side below them and the terms under those, so
 * an ordinary gift (a from name, a message, the terms) is one sheet whatever
 * the card's size (V5 review fixes: stacked in one column, a card with a
 * message ran onto a second sheet, and an A6 portrait card's code with it).
 */
export const PRINT_WIDTH = 186
export const PRINT_GAP = 6
export const PRINT_FACE_H = 110

/** The scale each of `faces` faces of a card cardGeometry() `g` prints at (a card at its own size when it fits). */
export function printScale(g, faces = 1) {
  const n = Math.max(1, Number(faces) || 1)
  return Math.min(1, (PRINT_WIDTH - PRINT_GAP * (n - 1)) / (n * g.pageW), PRINT_FACE_H / g.pageH)
}

/** The words for a voucher that can't be spent now, or '' while it can. */
function stateWords(state, v, tz) {
  if (state === 'frozen') return 'This voucher is on hold: ask the venue'
  if (state === 'used') return 'This voucher has been used'
  if (state === 'expired') return 'This voucher expired on ' + dayText(v.expires_at, tz)
  if (state === 'cancelled') return 'This voucher was cancelled'
  return ''
}

/**
 * Vouchers' histories as their holder reads them (the guest's page, and from
 * step W3 the balance look-up and the guest's account): value rows only
 * (GUEST_HISTORY_WORDS: bought, spent, given back, expired...; never a staff
 * note or who did it), newest first, at most `limit` a voucher. vouchers:
 * [{ id, kind, tz }] (tz: the selling venue's zone, for the day). Returns a
 * Map of voucher id to [{ kind, words, amount_pence, uses, amount, day,
 * venue }]: amount is the signed money words, '' for an item voucher or a
 * row that moved nothing.
 */
export async function guestHistory(tx, tenantId, vouchers, { limit = 8 } = {}) {
  const out = new Map(vouchers.map(v => [v.id, []]))
  if (!vouchers.length) return out
  const byId = new Map(vouchers.map(v => [v.id, v]))
  const rows = await tx`
    SELECT h.voucher_id, h.kind, h.amount_pence, h.uses, h.created_at, ve.name AS venue_name
      FROM voucher_history h
      LEFT JOIN venues ve ON ve.id = h.venue_id AND ve.tenant_id = h.tenant_id
     WHERE h.tenant_id = ${tenantId} AND h.voucher_id = ANY(${vouchers.map(v => v.id)}::uuid[]) AND h.kind = ANY(${VALUE_KINDS})
     ORDER BY h.created_at DESC, h.id DESC`
  for (const h of rows) {
    const list = out.get(h.voucher_id)
    if (!list || list.length >= limit) continue
    const v = byId.get(h.voucher_id)
    list.push({
      kind: h.kind,
      words: GUEST_HISTORY_WORDS[h.kind] || h.kind,
      amount_pence: h.amount_pence,
      uses: h.uses,
      amount: v.kind === 'item' ? '' : (h.amount_pence ? signedMoney(h.amount_pence) : ''),
      day: dayText(h.created_at, v.tz || 'Europe/London'),
      venue: h.venue_name || '',
    })
  }
  return out
}

/**
 * What the page shows for a token on this tenant's site, or null (not
 * found). print: the print page (no view is counted). at: now, for tests.
 */
export async function voucherPageData(tenantId, token, { print = false, at = new Date() } = {}) {
  if (!tenantId || !PAGE_TOKEN.test(String(token || ''))) return null
  return withTenant(tenantId, async tx => {
    const [v] = await tx`
      SELECT v.*, sv.timezone AS sold_venue_tz FROM vouchers v
        LEFT JOIN venues sv ON sv.id = v.sold_venue_id AND sv.tenant_id = v.tenant_id
       WHERE v.tenant_id = ${tenantId} AND v.page_token_hash = ${tokenHash(token)}`
    if (!v || v.status === 'pending' || v.status === 'inactive') return null
    if (!print) {
      // Opened: approximate, since a mail app's link scanner opens links too.
      const [seen] = await tx`
        UPDATE vouchers SET views = views + 1, first_viewed_at = COALESCE(first_viewed_at, now())
         WHERE id = ${v.id} AND tenant_id = ${tenantId} RETURNING views`
      if (seen?.views === 1) await addHistory(tx, v, { kind: 'viewed' })
    }
    const [home, b, design, venues] = await Promise.all([
      homeVenue(tx, tenantId),
      brand(tx, tenantId),
      loadDesign(tx, tenantId, v.design_id),
      tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} ORDER BY name, id`,
    ])
    const tz = v.sold_venue_tz || home?.timezone || 'Europe/London'
    const history = (await guestHistory(tx, tenantId, [{ ...v, tz }], { limit: 8 })).get(v.id) || []
    const state = voucherState(v, at)
    const live = state === 'active'
    const code = live ? (unseal(v.code_secret) || '') : ''
    const ctx = contextFor({ ...v, code }, design, { name: b.name, logo_url: b.logo_url, venues, terms: b.terms }, { tz })
    const layout = design?.layout || normaliseVoucherLayout(null, v.kind)
    const g = cardGeometry(layout)
    // On the print page the faces sit side by side above the code and the
    // details on one A4 sheet (printScale(); a card prints at its own size);
    // on screen a script fits each to the width.
    const scale = print ? printScale(g, normaliseVoucherLayout(layout, v.kind).back ? 2 : 1) : 1
    const faces = ['front', 'back']
      .map(which => ({ which, label: which === 'front' ? 'Front' : 'Back', html: renderFaceHtml(layout, ctx, which, { scale }) }))
      .filter(f => f.html)
    const isItem = v.kind === 'item'
    // What is on it now, never the face value (wave 3 merge fixes): "£60" "left (sold for £50)", a used one "£0".
    const left = isItem ? null : balanceWords(v)
    return {
      view: 'voucher',
      print,
      title: (b.name ? b.name + ' gift voucher' : 'Gift voucher'),
      brandName: b.name || '',
      logoUrl: b.logo_url || null,
      colors: pageColours(b),
      fontsUrl: layoutFontsUrl(layout) || '',
      // The group's own fonts the card names (brand fonts): their @font-face rules.
      ownFontCss: fontFaceCss(await loadBrandFonts(tx, tenantId), { names: layoutFonts(layout) }),
      layoutCss: VOUCHER_LAYOUT_CSS,
      faces,
      live,
      state,
      stateWords: stateWords(state, v, tz),
      value: isItem ? ctx.item : left.value,
      valueSub: isItem ? (Number(v.rules?.item?.qty) > 1 ? 'For ' + v.rules.item.qty : '') : left.sub,
      code: live ? formatCode(code) : '',
      qr: live && code ? qrSvg(qrText(code), { title: 'QR code for your voucher' }) : '',
      number: v.voucher_no,
      expiry: ctx.expiry,
      validAt: ctx.valid_at ? ctx.valid_at[0].toUpperCase() + ctx.valid_at.slice(1) : '',
      howTo: live ? spendWords(v) : '',
      from: ctx.from,
      recipient: ctx.recipient,
      message: ctx.message,
      terms: ctx.terms,
      history,
      pageUrl: '/v/' + token,
      printUrl: '/v/' + token + '/print',
    }
  })
}

/**
 * The page (or its print page) sent, or null when the token finds nothing
 * here: the caller answers a plain not found. Whether it went is
 * reply.sent: awaited, the reply (a thenable) resolves to undefined, so the
 * caller never tests what this returns (website steps' merge fixes). Never
 * cached (it carries the code), noindex, and no referrer, so the token in
 * its address goes nowhere else.
 */
export async function serveVoucherPage(reply, { tenantId, token, print = false }) {
  const data = await voucherPageData(tenantId, token, { print })
  if (!data) return null
  reply.header('Cache-Control', 'no-store')
  reply.header('X-Robots-Tag', 'noindex, nofollow')
  reply.header('Referrer-Policy', 'no-referrer')
  reply.header('X-Frame-Options', 'SAMEORIGIN')
  return reply.view('site/voucher_app.eta', data)
}

/**
 * The QR code of a voucher's code as a PNG, for the emails (mail apps block
 * data pictures, so the QR is a hosted picture). Found by the page token's
 * hash in system mode (the token is the key, like the page); only while the
 * voucher can be spent; null otherwise.
 */
export async function voucherQrPng(token) {
  if (!PAGE_TOKEN.test(String(token || ''))) return null
  const [v] = await systemSql`
    SELECT id, tenant_id, status, expires_at, code_secret FROM vouchers WHERE page_token_hash = ${tokenHash(token)}`
  if (!v || voucherState(v) !== 'active') return null
  const code = unseal(v.code_secret)
  if (!code) return null
  const qr = qrBitmap(qrText(code), { widthDots: 330, maxDots: 660 })
  return qr ? bitmapPng(qr.bitmap) : null
}

/**
 * What the stand-alone /vouchers page shows (W2): the brand and the shop's
 * module options, or null while Vouchers are off (siteVouchers(): the
 * caller answers a plain not found). Nothing about a voucher: the shop's
 * script reads the designs from /voucher-api/t/<slug>.
 */
export async function voucherShopData(tenantId) {
  if (!tenantId) return null
  return withTenant(tenantId, async tx => {
    const site = await siteVouchers(tx, tenantId)
    if (!site) return null
    const b = await brand(tx, tenantId)
    return {
      view: 'shop',
      print: false,
      title: site.title + (b.name ? ' - ' + b.name : ''),
      brandName: b.name || '',
      logoUrl: b.logo_url || null,
      colors: pageColours(b),
      fontsUrl: '',
      layoutCss: '',
      shopJson: JSON.stringify({ slug: site.slug, api: '/voucher-api', titleTag: 'h1', title: '', intro: '', showFace: true }).replace(/</g, '\\u003c'),
      // The balance look-up under the shop (step W3), as the page's balance block draws it.
      balanceJson: JSON.stringify({
        slug: site.slug, api: '/voucher-api', loyaltyApi: '/loyalty-api', titleTag: 'h2', title: '', intro: '',
        accounts: site.accounts, showAccount: true,
      }).replace(/</g, '\\u003c'),
    }
  })
}

/**
 * The stand-alone /vouchers page for a site with no published snapshot sent,
 * or null while Vouchers are off; whether it went is reply.sent, as
 * serveVoucherPage(). Not cached by a shared cache (it follows the
 * settings), framed only by the site itself.
 */
export async function serveVoucherShop(reply, { tenantId }) {
  const data = await voucherShopData(tenantId)
  if (!data) return null
  reply.header('Cache-Control', 'public, max-age=0, must-revalidate')
  reply.header('X-Frame-Options', 'SAMEORIGIN')
  return reply.view('site/voucher_app.eta', data)
}
