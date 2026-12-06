// shared/placeBlocks.js
//
// The website's Find us and Contact blocks: what they show and whether they
// have anything to show. The one rule for the live site (the partials
// api/src/views/site/blocks/find_us.eta and contact.eta, as it.siteBlocks)
// and the page builder (FindUsCanvas and ContactCanvas in
// admin/src/components/website-builder/canvas/dataBlocks.jsx), so a block
// the builder calls empty is one the site leaves out. config is the page's
// config (shared/siteConfig.js), data the block's own.

import { siteLink, webLink } from './links.js'

export const SOCIAL_LABELS = { instagram: 'Instagram', facebook: 'Facebook', x: 'X / Twitter', tiktok: 'TikTok', youtube: 'YouTube' }

// Rich text with something a guest would see: a rich text field cleared in
// the editor is '<p></p>', which is not.
export function hasText(html) {
  const s = String(html || '')
  if (/<(img|iframe|video)\b/i.test(s)) return true
  return s.replace(/<[^>]*>/g, '').replace(/&nbsp;|\u00a0/g, ' ').trim() !== ''
}

// Google's "Share > Embed a map" offers the whole <iframe> tag, not the bare
// src: take the src out of a pasted tag so both forms work. Only a web
// address is used (never javascript:, which would run in the site's page).
export function mapsEmbedSrc(raw) {
  if (!raw) return null
  const s = String(raw).trim()
  const iframeIdx = s.indexOf('<iframe')
  if (iframeIdx === -1) return webLink(s)
  const srcIdx = s.indexOf('src=', iframeIdx)
  if (srcIdx === -1) return null
  const afterEq = srcIdx + 4
  const quoteChar = s.charAt(afterEq)
  if (quoteChar !== '"' && quoteChar !== "'") return null
  const endIdx = s.indexOf(quoteChar, afterEq + 1)
  if (endIdx === -1) return null
  return webLink(s.slice(afterEq + 1, endIdx).replace(/&amp;/g, '&'))
}

// Directions to the address the page prints, the map pin only without one
// (the pin is typed by hand and goes stale when the address changes).
export function directionsUrl(c) {
  const cfg = c || {}
  const addr = [cfg.address_line1, cfg.address_line2, cfg.city, cfg.postcode, cfg.country].filter(Boolean).join(', ')
  if (addr) return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(addr)
  if (cfg.latitude != null && cfg.longitude != null) {
    return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(cfg.latitude + ',' + cfg.longitude)
  }
  return null
}

// What a Find us block shows: { addressLines, showAddress, showPhone,
// showEmail, directionsHtml (only with text in it), directionsUrl (the
// button, when switched on), mapsSrc, has (anything at all) }.
export function findUsContent(config, data) {
  const c = config || {}
  const d = data || {}
  const addressLines = [c.address_line1, c.address_line2, [c.city, c.postcode].filter(Boolean).join(' ')].filter(Boolean)
  const showAddress = d.hide_address !== true
  const showPhone   = d.hide_phone   !== true
  const showEmail   = d.hide_email   !== true
  const directionsHtml = hasText(d.directions_html) ? d.directions_html : ''
  const dirUrl = d.show_directions_button ? directionsUrl(c) : null
  const mapsSrc = mapsEmbedSrc(c.google_maps_embed_url)
  const has = !!((showAddress && addressLines.length) || (showPhone && c.phone) || (showEmail && c.email) ||
    directionsHtml || dirUrl || mapsSrc)
  return { addressLines, showAddress, showPhone, showEmail, directionsHtml, directionsUrl: dirUrl, mapsSrc, has }
}

// The social links a Contact block shows, in SOCIAL_LABELS order:
// [{ key, label, url }], only those the site may draw (shared/links.js).
export function contactSocials(config) {
  const social = (config && config.social_links) || {}
  return Object.keys(SOCIAL_LABELS)
    .map(k => ({ key: k, label: SOCIAL_LABELS[k], url: siteLink(social[k]) }))
    .filter(s => s.url)
}

// Whether a Contact block has anything to show: a phone, an email or a
// social link.
export function contactHasContent(config) {
  const c = config || {}
  return !!(c.phone || c.email || contactSocials(c).length)
}
