// shared/links.js — which links may be opened (14 Nov 2026; siteLink 4 Dec 2026;
// sameOriginPath 18 Dec 2026).
//
// One rule for every address someone typed or a capture or a browser client
// found (Local info items, the page a review was recorded from), used on the
// way in (the API refuses anything else) and on the way out (the admin draws
// a stored link only when it passes, links stored before the rule included).
// Zod's url() alone isn't enough: it takes javascript: and data: addresses.
// An address the app goes to by itself (after sign-in, a link in Pepper's
// words, a menu entry) is a path of the app's own: sameOriginPath().

/** A link that may be opened: an http or https address, else null (never a
 * javascript: or data: link, typed or captured). */
export function webLink(url) {
  const u = String(url ?? '').trim()
  return /^https?:\/\/[^\s]+$/i.test(u) ? u : null
}

/**
 * A link typed into an editor (the website's rich text, email templates),
 * as it is stored, or null when it isn't one: a web address (https:// is
 * put in front of a bare one such as example.com/menu), and as asked
 * mailto: / tel: links, a path on the site (/menu) and a template
 * placeholder ({{manage_link}}). Never javascript: or data:.
 */
export function typedLink(text, { mail = true, paths = true, tokens = false } = {}) {
  const u = String(text ?? '').trim()
  const token = tokens && /^\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}$/i.exec(u)
  if (token) return '{{' + token[1] + '}}'
  if (!u || /\s/.test(u)) return null
  if (webLink(u)) return u
  if (mail && /^(mailto|tel):[^\s:]+/i.test(u) && !/^(mailto|tel):\/\//i.test(u)) return u
  if (paths && /^\/(?!\/)[^\s]*$/.test(u)) return u
  if (/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#][^\s]*)?$/i.test(u)) return 'https://' + u
  return null
}

/**
 * A link on a tenant's website (a button, a menu item, the banner, a social
 * link), as it may be drawn, or null when it can't be: an anchor or a pop-up
 * on the page (#menu, #modal/about, #modal/about:menu), a path on the site
 * (/p/about#menu), a web address (https:// put in front of a bare one),
 * mailto: or tel:. Never javascript:, data: or a //host link. The site's
 * partials draw every typed link through it (it.siteBlocks.siteLink), and
 * the builder's link picker refuses what it refuses.
 */
export function siteLink(text) {
  let u = String(text ?? '').trim()
  // Never markup or a quote: harmless in an escaped href, not in a script.
  if (/[<>"`\\]/.test(u)) return null
  if (/^#[^\s]*$/.test(u)) return u
  // A phone number typed with spaces, an email subject with spaces.
  if (/^tel:/i.test(u)) u = u.replace(/\s+/g, '')
  else if (/^mailto:/i.test(u)) u = u.replace(/\s+/g, '%20')
  return typedLink(u, { mail: true, paths: true })
}

/**
 * The path, query and #part of `to` when it is an address on `origin` (an
 * http or https origin such as window.location.origin), else null. For any
 * address taken from a query, storage, app state or a reply that the app
 * then opens by itself: the page to go back to after sign-in above all.
 * `to` is read the way the browser reads it, so //host and /\host (another
 * site, also with a tab or new line hidden in it, /\t/host), user@host,
 * javascript:, data: and blob: all give null; a path that only collapses to
 * //host (/.//host) comes back with one leading slash, so it can never be
 * read as another site again.
 * Callers that must go somewhere use '/' for null.
 */
export function sameOriginPath(to, origin) {
  if (typeof to !== 'string' || !to || typeof origin !== 'string' || !origin) return null
  let base, u
  try { base = new URL(origin); u = new URL(to, base) } catch { return null }
  if (!/^https?:$/.test(base.protocol) || u.protocol !== base.protocol || u.origin !== base.origin) return null
  return u.pathname.replace(/^\/+/, '/') + u.search + u.hash
}

/**
 * A value as JSON that can sit inside a <script> on a page: every < is
 * written \u003c, so text such as </script> in a name or a typed value can
 * never end the script early.
 */
export function scriptJson(value) {
  return JSON.stringify(value === undefined ? null : value).replace(/</g, '\\u003c')
}
