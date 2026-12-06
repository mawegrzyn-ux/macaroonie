// src/services/blockPreview.js
//
// Live previews of website blocks in the page builder. Blocks whose look
// comes from live data drawn in the guest's browser (the ordering app, the
// loyalty card, the AI chat, Guestplan's widget, reviews from the reviews
// list) are rendered by the site's own code in a frame, instead of a copy
// in the admin that drifts:
//
//   POST /api/website/block-preview      (routes/website.js) makes a signed
//        link carrying the tenant, the page's venue and the block as the
//        builder has it now (saved or not)
//   GET  /_preview/block?t=<link>        (routes/siteRenderer.js) renders
//        that one block with the draft site (as staging does), on the
//        restaurant's own site address, so the block's scripts reach its
//        public APIs and a third-party script (Guestplan) runs away from
//        the admin
//
// The link is the key: it can't be changed (signed), runs out after
// PREVIEW_HOURS and only renders the kinds in PREVIEW_BLOCK_TYPES (no
// text or HTML blocks).

import { makeLink, readLink } from './previewLinks.js'
import { STATUS_WORDS, balanceWords, expiryWords, spendWords } from '../../../shared/vouchers.js'

export const PREVIEW_BLOCK_TYPES = ['online_ordering', 'loyalty_card', 'ai_chat', 'guestplan_widget', 'reviews_band']
export const PREVIEW_HOURS = 2
// The block's JSON may be this long; the link's payload is base64 of it
// plus the ids, so a few thousand characters (fine in a URL).
export const PREVIEW_MAX_BLOCK = 4000
const MAX_PAYLOAD = 7000

/**
 * A link for one block. t = tenant id, s = the site's slug, v = the
 * page's venue (or null), b = the block, o = options ({ sample: true }
 * shows the loyalty card signed in as a sample member).
 */
export function blockPreviewToken({ tenantId, slug, venueId, block, sample }) {
  return makeLink('block_preview', {
    t: tenantId, s: slug, v: venueId || null,
    b: { id: block.id, type: block.type, data: block.data || {} },
    ...(sample ? { o: { sample: true } } : {}),
  }, PREVIEW_HOURS)
}

/** The link's data, or null for one that is wrong, run out or another kind. */
export async function readBlockPreview(token) {
  const p = await readLink('block_preview', token, { max: MAX_PAYLOAD })
  if (!p || !p.t || !p.s || !p.b || !PREVIEW_BLOCK_TYPES.includes(p.b.type)) return null
  return p
}

/**
 * The gift voucher the loyalty card's sample member holds (the card's
 * Vouchers tab in the builder, while Gift vouchers are on and the block shows
 * them): £32.50 left of £50, a year to go, spent at the till or online. In the
 * shape GET /voucher-api/t/<slug>/me/vouchers gives a held voucher
 * (voucherLookup.js holderView()), worded by the same shared rules.
 */
export function sampleHeldVoucher(at = new Date(), tz = 'Europe/London') {
  const v = {
    kind: 'money', form: 'digital', status: 'active', balance_pence: 3250, face_value_pence: 5000,
    expires_at: new Date(at.getTime() + 365 * 86_400_000).toISOString(),
    rules: { spend: { till: true, online: true } },
  }
  const words = balanceWords(v)
  return {
    id: 'sample', kind: 'money', form: 'digital', design_name: null, item_label: null,
    state: 'active', status_words: STATUS_WORDS.active,
    balance_pence: v.balance_pence, face_value_pence: v.face_value_pence, uses_left: null,
    value_words: words.value, left_words: words.sub,
    expires_on: null, expiry_words: expiryWords(v, at, tz),
    valid_at: '', how_to: spendWords(v), can_show_code: false, history: [],
  }
}
