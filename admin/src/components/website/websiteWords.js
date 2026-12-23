// components/website/websiteWords.js: what the Website and Page builder pages
// say, with no React in it (api/test/website-page-words.test.mjs).
//
//   PARTS, partOf(), partGroups()   the Website page's parts, their names and groups
//   isNowBlock()                    a part that is a block in the page builder now
//   siteHost(), venuePath()         where guests find the site
//   dnsOf()                         how the address the site has now stands
//   siteSentence()                  the sentence under the page's name
//   partLine()                      how one part stands, for the overview
//   changeName()                    a change's name from the server, older names too, as this page says it
//   issuePlace()                    where a problem the check found is put right
//   scheduleTime(), scheduleRefusal(), nextHour()   a publish at a set time
//   domainStage(), looksLikeSub(), dnsRecords(), dnsMessage(), recordWanted()   the group's own web address

import { agoLabel, whenInWords } from '../website-builder/publishWords.js'
import { SOCIAL_PLATFORMS } from './partsWords.js'

const count = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's')
const listed = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1])

// ── The parts ────────────────────────────────────────────────

/**
 * The Website page's parts, what a manager changes most first. A tenant- key
 * is the whole website's, the rest the venue's in the bar at the top. They are
 * the ?section= of every link here (Pepper, the check before publishing, Help).
 */
export const PARTS = [
  { key: 'hours', label: 'Opening hours', group: 'venue' },
  { key: 'find', label: 'Find us', group: 'venue' },
  { key: 'contact', label: 'Contact', group: 'venue' },
  { key: 'menu', label: 'PDF menus', group: 'venue' },
  { key: 'allergens', label: 'Allergens', group: 'venue' },
  { key: 'booking', label: 'Booking', group: 'venue' },
  { key: 'tenant-banner', label: 'Notice across the site', group: 'site' },
  { key: 'tenant-header', label: 'Header', group: 'site' },
  { key: 'tenant-footer', label: 'Footer', group: 'site' },
  { key: 'tenant-social', label: 'Social pages', group: 'site' },
  { key: 'tenant-brand', label: 'Look and layout', group: 'site' },
  { key: 'tenant-locations', label: 'Venues page', group: 'site', several: true },
  { key: 'tenant-domain', label: 'Web address', group: 'once' },
  { key: 'tenant-seo', label: 'On Google', group: 'once' },
  { key: 'tenant-legal', label: 'Legal pages and cookies', group: 'once' },
  { key: 'tenant-analytics', label: 'Visitor numbers', group: 'once' },
]

/**
 * Parts there used to be here (until 23 Dec 2026): no page read what they
 * saved. The gallery and the ordering and delivery links are blocks of a page,
 * so an old link to one opens the page builder.
 */
const NOW_BLOCKS = new Set(['gallery', 'ordering', 'delivery'])
export const isNowBlock = key => NOW_BLOCKS.has(key)

export const partOf = key => PARTS.find(p => p.key === key) || null
export const isWholeSite = key => String(key ?? '').startsWith('tenant-')

/**
 * The parts in their groups: the venue's under its name, the whole website's
 * that change now and then, and the whole website's that are set up once. The
 * venues page is for groups with several venues.
 */
export function partGroups({ venueName, several }) {
  const of = group => PARTS.filter(p => p.group === group && (several || !p.several))
  return [
    { key: 'venue', label: venueName || 'Your venue', parts: of('venue') },
    { key: 'site', label: 'The whole website', parts: of('site') },
    { key: 'once', label: 'Set up once', parts: of('once') },
  ]
}

// ── Where guests find it ─────────────────────────────────────

const ROOT = 'macaroonie.com'

/**
 * GET /website/tenant-site/dns-setup when it is about the address the site has
 * now, else null: a copy read before the address changed says nothing of the
 * new one.
 */
export const dnsOf = (site, dns) => (dns && (dns.custom_domain || null) === (site?.custom_domain || null) ? dns : null)

/**
 * The site's address for guests: the group's own once guests can open it
 * (checked, and our server serves it; server_status null means it can't be
 * told), else the Macaroonie one, which always works. read: GET
 * /website/tenant-site/dns-setup, or nothing yet.
 */
export function siteHost(site, read = null) {
  if (!site) return null
  const dns = dnsOf(site, read)
  if (site.custom_domain && site.custom_domain_verified && dns && (dns.server_status == null || dns.server_status === 'https')) return site.custom_domain
  return site.subdomain_slug ? site.subdomain_slug + '.' + ROOT : null
}

/** A venue's own page on the site; a site with one venue is that venue's. */
export const venuePath = (venue, several) => (several && venue?.slug ? '/locations/' + venue.slug : '/')

/** How many parts of the site guests don't have yet; null while it isn't known. */
export const waitingCount = status => (!status ? null : status.never_published || status.in_sync ? 0 : (status.changes || []).length)

/** Under the page's name: the address, whether guests can see it, and what waits to be published. */
export function siteSentence({ site, status, dns = null, now = new Date() }) {
  if (!site) return ' '
  const host = siteHost(site, dns)
  if (!host) return 'The website has no address yet. Give it one under Web address.'
  const n = waitingCount(status)
  const timed = site.scheduled_publish_at ? ' Your changes are set to publish ' + whenInWords(site.scheduled_publish_at, now) + '.' : ''
  if (!site.is_published) {
    return 'Switched off: guests can\'t open ' + host + '.' + (n ? ' ' + count(n, 'change') + ' not published.' : '') + timed
  }
  if (status?.never_published) return 'Not published yet: guests find nothing at ' + host + '.' + timed
  if (n) return 'Live at ' + host + '. ' + count(n, 'change') + ' guests don\'t see yet.' + timed
  if (n === 0 && status.published_at) return 'Live at ' + host + '. Guests see your latest changes, published ' + agoLabel(status.published_at, now) + '.' + timed
  return 'Live at ' + host + '.' + timed
}

// ── How each part stands ─────────────────────────────────────

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** A week's hours in a few words. rows: [{ day_of_week, opens_at, is_closed }]. */
export function hoursLine(rows) {
  const open = new Set((rows || []).filter(h => !h.is_closed && h.opens_at).map(h => Number(h.day_of_week)))
  if (!open.size) return null
  if (open.size === 7) return 'Open every day'
  if (open.size >= 5) return 'Closed on ' + listed([1, 2, 3, 4, 5, 6, 0].filter(d => !open.has(d)).map(d => DAY[d]))
  return 'Open ' + count(open.size, 'day') + ' a week'
}

const due = text => ({ text, tone: 'due' })
const said = text => ({ text, tone: 'plain' })

/**
 * How a part stands: { text, tone: 'plain' | 'due' }, or null while what it
 * reads is on its way. d: { site, config, hours, menus, allergens, legalPages, dns }.
 */
export function partLine(key, d) {
  const { site, config: c } = d
  if (!isWholeSite(key) && !c) return null
  if (isWholeSite(key) && !site) return null
  switch (key) {
    case 'hours': {
      if (!d.hours) return null
      const line = hoursLine(d.hours)
      if (!line) return due('No hours yet')
      return said(line + (c.opening_hours_source === 'manual' ? ', typed in for the website' : ', from your booking hours'))
    }
    // The address, the contact details and booking show wherever a page has
    // their block: the switches kept with them (show_find_us, show_contact,
    // show_booking_widget) are read by no page, so nothing is said of them.
    case 'find': {
      const at = [c.address_line1, c.city, c.postcode].filter(Boolean).join(', ')
      return at ? said(at) : due('No address yet')
    }
    case 'contact': {
      const how = [c.phone, c.email].filter(Boolean).join(', ')
      return how ? said(how) : due('No phone or email yet')
    }
    case 'menu': {
      if (!d.menus) return null
      if (!d.menus.length) return said('None yet')
      return said(count(d.menus.length, 'PDF') + (c.show_menu !== false ? '' : ', not shown'))
    }
    case 'allergens': {
      const a = d.allergens
      if (!a) return null
      const dishes = a.info_type === 'structured' ? (a.structured_data || []).length : 0
      if (!dishes && !(a.info_type !== 'structured' && a.document_url)) return said('None yet')
      return said((dishes ? count(dishes, 'dish', 'dishes') : 'A PDF') + (c.show_allergens !== false ? '' : ', not shown'))
    }
    case 'booking':   return said('The booking calendar guests use')
    case 'tenant-banner': return site.banner_enabled && site.banner_text ? due('On: ' + site.banner_text) : said('Off')
    case 'tenant-header': return said('At the top of every page')
    case 'tenant-footer': return said('At the foot of every page')
    case 'tenant-social': {
      const on = SOCIAL_PLATFORMS.filter(p => String(site.social_links?.[p.key] ?? '').trim()).map(p => p.label)
      return said(listed(on) || 'None yet')
    }
    case 'tenant-brand':  return said('Colours, fonts and spacing')
    case 'tenant-locations': return said(site.hide_locations_index ? 'Not shown' : 'Lists every venue')
    case 'tenant-domain': {
      const host = siteHost(site, d.dns)
      if (!host) return due('No address yet')
      // Checked, and how our server stands isn't known: the address that works, and nothing about the other.
      if (!site.custom_domain || domainStage(site, d.dns) === 'checking') return said(host)
      return host !== site.custom_domain ? due(site.custom_domain + ' isn\'t connected yet') : said(host)
    }
    case 'tenant-seo': return site.meta_description ? said(site.meta_title || 'Uses your website\'s name') : due('No description for Google yet')
    case 'tenant-legal': {
      if (!d.legalPages) return null
      const notice = site.cookies_banner_enabled ? 'cookie notice on' : 'cookie notice off'
      return d.legalPages.length ? said(count(d.legalPages.length, 'page') + ', ' + notice) : due('No legal pages yet, ' + notice)
    }
    case 'tenant-analytics': {
      const by = [site.ga4_measurement_id && 'Google Analytics', site.fb_pixel_id && 'Meta'].filter(Boolean)
      return said(by.length ? 'Counted by ' + listed(by) : 'Not counted')
    }
    default: return null
  }
}

/** The page builder's pages in a few words: "Home, 4 more pages and 1 pop-up". */
export function pagesLine(pages) {
  if (!pages) return null
  const popups = pages.filter(p => p.kind === 'modal').length
  const more = pages.length - popups
  return listed(['Home', more && count(more, 'more page'), popups && count(popups, 'pop-up')].filter(Boolean))
}

// ── What publishing changes ──────────────────────────────────

const AREA = {
  'Brand & theme': 'Brand & theme',
  SEO: 'On Google',
  Analytics: 'Visitor numbers',
  'Legal & cookies': 'Cookie notice',
  'Locations index': 'Venues page',
  'Site settings': 'Other settings',
}

/** A change's name (publishSvc.js) as this page says it. The server says today's names itself; publishes kept from before 23 Dec 2026 hold the older ones. */
export function changeName(label) {
  const text = String(label ?? '')
  if (AREA[text]) return AREA[text]
  return text
    .replace(/: location page$/, ': its own page')
    .replace(/: location details$/, ': hours, address, contact and links')
    .replace(/: own brand & theme$/, ': its own look')
}

// ── The check before publishing ──────────────────────────────

/**
 * Where a problem is put right: { section, venue, page, block, words } with
 * the words of the button that goes there. The home page's description is the
 * website's own, under On Google.
 */
export function issuePlace(issue) {
  const place = issue?.place || {}
  const section = place.section || 'tenant-page'
  if (issue?.code === 'no_description' && section === 'tenant-page' && !place.page_id) return { section: 'tenant-seo', venue: null, page: null, block: null, words: 'Go to On Google' }
  const part = partOf(section)
  return {
    section, venue: place.venue_id || null, page: place.page_id || null, block: part ? null : issue?.block_id || null,
    words: part ? 'Go to the ' + part.label.toLowerCase() : issue?.block_id ? 'Go to the block' : 'Go to the page',
  }
}

// ── A publish at a set time ──────────────────────────────────

const pad = n => String(n).padStart(2, '0')
/** { date: 'YYYY-MM-DD', time: 'HH:MM' } on this device's clock. */
export const dayAndTime = d => ({ date: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), time: pad(d.getHours()) + ':' + pad(d.getMinutes()) })
/** What the time choice starts at: an hour from now. */
export const nextHour = (now = new Date()) => dayAndTime(new Date(now.getTime() + 3600_000))

/** The moment chosen, or null. */
export function scheduleTime({ date, time }) {
  if (!date || !time) return null
  const at = new Date(date + 'T' + time + ':00')
  return Number.isNaN(at.getTime()) ? null : at
}
/** Why it can't publish then, or null (the server refuses the same). */
export function scheduleRefusal(choice, now = new Date()) {
  const at = scheduleTime(choice)
  if (!at) return 'Pick a day and a time.'
  return at <= now ? 'That time has passed. Pick a later one.' : null
}

// ── The group's own web address ──────────────────────────────

/** What was typed, as the server keeps it: no https://, no path, lower case. */
export const cleanHost = v => String(v || '').trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '')

const TWO_PART_ENDS = /\.(co|org|me|ltd|plc|net|com|gov|ac)\.[a-z]{2}$/
/** www.thaihouse.co.uk or book.thaihouse.com, not thaihouse.co.uk: which kind of record it takes. */
export function looksLikeSub(host) {
  const h = cleanHost(host)
  return h.startsWith('www.') || h.split('.').length > (TWO_PART_ENDS.test(h) ? 3 : 2)
}

/**
 * The records to add where the address was bought: a CNAME for one with
 * something in front (www), A records for the plain one. ipsKnown false: the
 * server couldn't say its numbers, so the address to copy them from is given.
 */
export function dnsRecords(host, dns) {
  const h = cleanHost(host)
  const target = dns?.cname_target || ROOT
  if (looksLikeSub(h)) {
    const end = TWO_PART_ENDS.test(h) ? 3 : 2
    return { rows: [{ type: 'CNAME', name: h.split('.').slice(0, -end).join('.'), value: target }], ipsKnown: true, target }
  }
  const ips = dns?.a_records || []
  return { rows: ips.map(ip => ({ type: 'A', name: '@', value: ip })), ipsKnown: ips.length > 0, target }
}

/** The records as a message to whoever looks after the address. */
export function dnsMessage(host, dns) {
  const { rows, ipsKnown, target } = dnsRecords(host, dns)
  const what = ipsKnown
    ? rows.map(r => 'Type: ' + r.type + '\nName: ' + r.name + '\nValue: ' + r.value).join('\n\n')
    : 'Type: A\nName: @\nValue: the same number ' + target + ' points to'
  return 'Hello, please add ' + (rows.length > 1 ? 'these records' : 'this record') + ' to the DNS of ' + cleanHost(host) + ', so it opens our new website:\n\n' + what +
    '\n\nIf there is an older record with the same name, please replace it. On Cloudflare, set it to DNS only (the grey cloud). Leave the email records as they are.'
}

/** After a check that didn't find it: the record the address should have. */
export function recordWanted(host, dns) {
  const { rows, ipsKnown, target } = dnsRecords(host, dns)
  if (!ipsKnown) return cleanHost(host) + ' needs a record of type A, with the same number ' + target + ' points to.'
  const [{ type }] = rows
  return cleanHost(host) + ' needs a record of type ' + type + ' with the value ' + rows.map(r => r.value).join(' or ') + '.'
}

/**
 * Where connecting the group's own address has got to:
 *   none      no address of its own
 *   records   waits for the records (custom_domain_verified false)
 *   checking  the records are right, how our server stands isn't known yet
 *   opening   the records are right, our server is switching it on by itself
 *   waiting   the same, and it waits for the DNS (its own check)
 *   failed    the same, and it couldn't yet: it tries again by itself
 *   manual    the records are right and nobody has switched it on
 *   open      guests can open it
 */
export function domainStage(site, read) {
  if (!site?.custom_domain) return 'none'
  if (!site.custom_domain_verified) return 'records'
  const dns = dnsOf(site, read)
  if (!dns) return 'checking'
  const { server_status: s, server_auto: auto, server_state: state } = dns
  if (s == null || s === 'https') return 'open'
  if (!auto) return 'manual'
  if (state?.status === 'waiting_dns') return 'waiting'
  return ['http', 'error'].includes(state?.status) ? 'failed' : 'opening'
}
