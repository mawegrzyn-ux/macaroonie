// What the Website page and the Page builder say (admin/src/components/website/
// websiteWords.js, website-builder/publishWords.js): the sentence under the
// page's name, how each part stands, a change's and a problem's words, a
// publish at a set time and the group's own web address. No React, no database.
//
//   node --test api/test/website-page-words.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  PARTS, partGroups, partOf, isWholeSite, isNowBlock, siteHost, siteSentence, waitingCount, venuePath, hoursLine, partLine, pagesLine,
  changeName, issuePlace, nextHour, scheduleTime, scheduleRefusal,
  cleanHost, looksLikeSub, dnsRecords, dnsMessage, domainStage, dnsOf, recordWanted,
} from '../../admin/src/components/website/websiteWords.js'
import { publishedBy, restoredFrom, whenInWords, momentWords, agoLabel } from '../../admin/src/components/website-builder/publishWords.js'

const now = new Date('2026-12-23T15:00:00')
const site = { subdomain_slug: 'thaihouse', is_published: true }
const synced = { never_published: false, in_sync: true, changes: [], published_at: '2026-12-22T09:30:00' }
const waits = n => ({ never_published: false, in_sync: false, changes: Array.from({ length: n }, () => ({})), published_at: '2026-12-20T09:30:00' })

test('the parts: the venue\'s first, the whole website\'s after, and the venues page only for several venues', () => {
  const [venue, whole, once] = partGroups({ venueName: 'Ware', several: true })
  assert.equal(venue.label, 'Ware')
  assert.ok(venue.parts.every(p => !isWholeSite(p.key)) && [...whole.parts, ...once.parts].every(p => isWholeSite(p.key)))
  assert.equal(venue.parts.length + whole.parts.length + once.parts.length, PARTS.length)
  assert.ok(whole.parts.some(p => p.key === 'tenant-locations'))
  assert.ok(!partGroups({ venueName: 'Ware', several: false })[1].parts.some(p => p.key === 'tenant-locations'))
  assert.equal(partOf('tenant-domain').label, 'Web address')
  for (const gone of ['gallery', 'ordering', 'delivery']) { assert.equal(partOf(gone), null); assert.ok(isNowBlock(gone)) }
})

test('the sentence says where the site is, whether guests can see it and what waits', () => {
  const says = (s, status, dns) => siteSentence({ site: s, status, dns, now })
  assert.equal(says(null), ' ')
  assert.equal(says({}), 'The website has no address yet. Give it one under Web address.')
  assert.equal(says(site, undefined), 'Live at thaihouse.macaroonie.com.', 'nothing is claimed before it is known')
  assert.equal(says(site, synced), 'Live at thaihouse.macaroonie.com. Guests see your latest changes, published yesterday.')
  assert.equal(says(site, waits(1)), 'Live at thaihouse.macaroonie.com. 1 change guests don\'t see yet.')
  assert.equal(says(site, waits(3)), 'Live at thaihouse.macaroonie.com. 3 changes guests don\'t see yet.')
  assert.equal(says(site, { never_published: true, changes: [] }), 'Not published yet: guests find nothing at thaihouse.macaroonie.com.')
  assert.equal(says({ ...site, is_published: false }, waits(2)), 'Switched off: guests can\'t open thaihouse.macaroonie.com. 2 changes not published.')
  assert.equal(says({ ...site, scheduled_publish_at: '2026-12-24T09:30:00' }, waits(2)),
    'Live at thaihouse.macaroonie.com. 2 changes guests don\'t see yet. Your changes are set to publish tomorrow at 09:30.')
  assert.equal(waitingCount(undefined), null)
})

test('an address of its own is said only once guests can open it', () => {
  const own = { ...site, custom_domain: 'www.thaihouse.co.uk', custom_domain_verified: true }
  const read = more => ({ custom_domain: own.custom_domain, ...more })
  assert.equal(siteHost(own, read({ server_status: 'https' })), 'www.thaihouse.co.uk')
  assert.equal(siteHost(own, read({ server_status: null })), 'www.thaihouse.co.uk', 'our server can\'t tell')
  for (const dns of [null, read({ server_status: 'none' }), read({ server_status: 'http' })]) assert.equal(siteHost(own, dns), 'thaihouse.macaroonie.com')
  assert.equal(siteHost({ ...own, custom_domain_verified: false }, read({ server_status: 'https' })), 'thaihouse.macaroonie.com')
  // Read before the address changed: it says how the old one stands.
  const old = { custom_domain: 'www.oldname.co.uk', server_status: 'https' }
  assert.equal(dnsOf(own, old), null)
  assert.equal(dnsOf({}, { custom_domain: null }).custom_domain, null)
  assert.equal(siteHost(own, old), 'thaihouse.macaroonie.com')
  assert.equal(domainStage(own, old), 'checking')
  assert.equal(venuePath({ slug: 'ware' }, true), '/locations/ware')
  assert.equal(venuePath({ slug: 'ware' }, false), '/')
})

test('hours in a few words', () => {
  const week = days => days.map(d => ({ day_of_week: d, opens_at: '12:00:00', closes_at: '22:00:00', is_closed: false }))
  assert.equal(hoursLine(week([0, 1, 2, 3, 4, 5, 6])), 'Open every day')
  assert.equal(hoursLine([...week([0, 2, 3, 4, 5, 6]), { day_of_week: 1, is_closed: true }]), 'Closed on Monday')
  assert.equal(hoursLine(week([2, 3, 4, 5, 6])), 'Closed on Monday and Sunday')
  assert.equal(hoursLine(week([5, 6])), 'Open 2 days a week')
  assert.equal(hoursLine([]), null)
})

test('how a part stands: only what is known, and what still needs doing in the due colour', () => {
  const line = (key, d) => partLine(key, { site: {}, config: {}, ...d })
  assert.equal(partLine('find', { site }), null, 'the venue isn\'t read yet')
  assert.deepEqual(line('find', { config: { address_line1: '1 High Street', city: 'Ware' } }), { text: '1 High Street, Ware', tone: 'plain' })
  assert.deepEqual(line('find'), { text: 'No address yet', tone: 'due' })
  // No page reads these switches, so they say nothing about what guests see.
  assert.equal(line('contact', { config: { phone: '01920 111222', show_contact: false } }).text, '01920 111222')
  assert.equal(line('contact').tone, 'due')
  assert.ok(!/not shown/i.test(line('booking', { config: { show_booking_widget: false } }).text))
  // What there is, not only whether the switch is on.
  assert.equal(line('menu'), null, 'not read yet')
  assert.equal(line('menu', { menus: [] }).text, 'None yet')
  assert.equal(line('menu', { menus: [{}] }).text, '1 PDF')
  assert.equal(line('menu', { menus: [{}, {}], config: { show_menu: false } }).text, '2 PDFs, not shown')
  assert.equal(line('allergens'), null, 'not read yet')
  assert.equal(line('allergens', { allergens: {} }).text, 'None yet')
  assert.equal(line('allergens', { allergens: { info_type: 'document', document_url: '/uploads/a.pdf' } }).text, 'A PDF')
  assert.equal(line('allergens', { allergens: { info_type: 'structured', document_url: '/uploads/a.pdf', structured_data: [] } }).text, 'None yet', 'the kind guests see')
  assert.equal(line('allergens', { allergens: { info_type: 'structured', structured_data: [{}, {}] }, config: { show_allergens: false } }).text, '2 dishes, not shown')
  assert.equal(line('hours'), null)
  assert.equal(line('hours', { hours: [] }).text, 'No hours yet')
  assert.equal(line('tenant-banner', { site: { banner_enabled: true, banner_text: 'Closed on Friday' } }).text, 'On: Closed on Friday')
  assert.equal(line('tenant-domain', { site: { ...site, custom_domain: 'x.co.uk' } }).text, 'x.co.uk isn\'t connected yet')
  assert.equal(line('tenant-domain', { site: { ...site, custom_domain: 'x.co.uk', custom_domain_verified: true } }).text, 'thaihouse.macaroonie.com', 'how it stands isn\'t read')
  assert.equal(line('tenant-social').text, 'None yet')
  assert.equal(line('tenant-social', { site: { social_links: { facebook: 'https://facebook.com/x', instagram: 'https://instagram.com/x', x: ' ' } } }).text, 'Instagram and Facebook')
  assert.equal(line('tenant-legal', { legalPages: [{}, {}, {}], site: { cookies_banner_enabled: true } }).text, '3 pages, cookie notice on')
  assert.equal(line('tenant-analytics', { site: { ga4_measurement_id: 'G-1', fb_pixel_id: '2' } }).text, 'Counted by Google Analytics and Meta')
  assert.equal(pagesLine([{ kind: 'page' }, { kind: 'page' }, { kind: 'modal' }]), 'Home, 2 more pages and 1 pop-up')
  assert.equal(pagesLine([]), 'Home')
})

test('the server says a change and what stays in the page\'s own names; the older names in History are shown as them', () => {
  // The names publishes were kept with before 23 Dec 2026, and today's.
  const said = {
    SEO: 'On Google', Analytics: 'Visitor numbers', 'Legal & cookies': 'Cookie notice', 'Locations index': 'Venues page', 'Site settings': 'Other settings',
    'Ware: location page': 'Ware: its own page', 'Ware: location details': 'Ware: hours, address, contact and links', 'Ware: own brand & theme': 'Ware: its own look',
  }
  for (const [label, words] of Object.entries(said)) {
    assert.equal(changeName(label), words)
    assert.equal(changeName(words), words, 'today\'s name is left as it is')
  }
  assert.equal(changeName('Page "SEO"'), 'Page "SEO"', 'a page\'s own title is left as it is')
  // publishSvc.js reads the database's settings as it loads, so its words are read from its file.
  const svc = fs.readFileSync(new URL('../src/services/publishSvc.js', import.meta.url), 'utf8')
  for (const [label, words] of Object.entries(said)) {
    assert.ok(svc.includes("'" + words.replace('Ware', '') + "'"), 'the server says ' + words)
    assert.ok(!svc.includes("'" + label.replace('Ware', '') + "'"), 'the server no longer says ' + label)
  }
  const body = svc.slice(svc.indexOf('export function keptWords('), svc.indexOf('\n}', svc.indexOf('export function keptWords(')))
  const kept = [...body.matchAll(/'((?:[^'\\]|\\.)+)'/g)].map(m => m[1].replace(/\\'/g, "'"))
  assert.ok(kept.length >= 6)
  for (const words of kept) assert.ok(!/location|staging|emergency|analytics|favicon|template/i.test(words), words)
})

test('a problem the check found goes to where it is put right', () => {
  const home = { section: 'tenant-page', venue_id: null, page_id: null }
  assert.equal(issuePlace({ code: 'no_description', place: home }).section, 'tenant-seo')
  assert.deepEqual(issuePlace({ code: 'broken_link', block_id: 'b1', place: home }), { section: 'tenant-page', venue: null, page: null, block: 'b1', words: 'Go to the block' })
  assert.deepEqual(issuePlace({ code: 'no_description', place: { section: 'tenant-pages', page_id: 'p1' } }), { section: 'tenant-pages', venue: null, page: 'p1', block: null, words: 'Go to the page' })
  assert.equal(issuePlace({ code: 'moved_link', block_id: 'x', place: { section: 'tenant-footer' } }).words, 'Go to the footer')
})

test('a publish at a set time', () => {
  assert.deepEqual(nextHour(new Date(2026, 11, 23, 23, 30)), { date: '2026-12-24', time: '00:30' })
  assert.equal(scheduleTime({ date: '2026-12-24', time: '09:30' }).getTime(), new Date(2026, 11, 24, 9, 30).getTime())
  assert.equal(scheduleTime({ date: '', time: '09:30' }), null)
  assert.equal(scheduleRefusal({ date: '2026-12-24', time: '' }, now), 'Pick a day and a time.')
  assert.equal(scheduleRefusal({ date: '2026-12-23', time: '14:59' }, now), 'That time has passed. Pick a later one.')
  assert.equal(scheduleRefusal({ date: '2026-12-23', time: '15:01' }, now), null)
})

test('when and by whom, inside a sentence', () => {
  assert.equal(whenInWords('2026-12-23T14:05:00', now), 'today at 14:05')
  assert.equal(whenInWords('2026-12-03T09:30:00', now), 'on 3 Dec at 09:30')
  assert.equal(whenInWords('2025-12-03T09:30:00', now), 'on 3 Dec 2025 at 09:30')
  assert.equal(momentWords('2026-12-03T09:30:00', now), '3 Dec at 09:30')
  assert.equal(whenInWords(null, now), '')
  assert.equal(agoLabel('2026-12-18T23:00:00', now), '5 days ago')
  assert.equal(publishedBy({ how: 'now', by_name: 'Sam' }), 'Published by Sam')
  assert.equal(publishedBy({ how: 'pepper', by_name: 'Sam' }), 'Published by Pepper for Sam')
  assert.equal(publishedBy({ how: 'scheduled', by_name: null }), 'Published at a set time')
  assert.equal(restoredFrom({}), null)
})

test('the record an address of its own takes', () => {
  assert.equal(cleanHost(' https://WWW.Thaihouse.co.uk/menu?x=1 '), 'www.thaihouse.co.uk')
  for (const h of ['www.thaihouse.com', 'book.thaihouse.com', 'www.thaihouse.co.uk', 'book.thaihouse.co.uk']) assert.ok(looksLikeSub(h), h)
  for (const h of ['thaihouse.com', 'thaihouse.co.uk', 'thaihouse.com.au']) assert.ok(!looksLikeSub(h), h)
  const dns = { cname_target: 'thaihouse.macaroonie.com', a_records: ['203.0.113.10', '203.0.113.11'] }
  assert.deepEqual(dnsRecords('book.thaihouse.co.uk', dns).rows, [{ type: 'CNAME', name: 'book', value: 'thaihouse.macaroonie.com' }])
  assert.deepEqual(dnsRecords('thaihouse.co.uk', dns).rows.map(r => r.type + r.name + r.value), ['A@203.0.113.10', 'A@203.0.113.11'])
  assert.equal(dnsRecords('thaihouse.co.uk', { a_records: [] }).ipsKnown, false)
  // After a check that found nothing: a plain address can't hold a CNAME.
  assert.equal(recordWanted('thaihouse.co.uk', dns), 'thaihouse.co.uk needs a record of type A with the value 203.0.113.10 or 203.0.113.11.')
  assert.equal(recordWanted('www.thaihouse.co.uk', dns), 'www.thaihouse.co.uk needs a record of type CNAME with the value thaihouse.macaroonie.com.')
  assert.equal(recordWanted('thaihouse.co.uk', { cname_target: 'thaihouse.macaroonie.com', a_records: [] }),
    'thaihouse.co.uk needs a record of type A, with the same number thaihouse.macaroonie.com points to.')
  assert.match(dnsMessage('www.thaihouse.co.uk', dns), /Type: CNAME\nName: www\nValue: thaihouse\.macaroonie\.com/)
})

test('where connecting it has got to', () => {
  const own = { custom_domain: 'x.co.uk', custom_domain_verified: true }
  const stage = dns => domainStage(own, dns && { custom_domain: own.custom_domain, ...dns })
  assert.equal(domainStage({}, null), 'none')
  assert.equal(domainStage({ custom_domain: 'x.co.uk' }, null), 'records')
  assert.equal(stage(null), 'checking')
  assert.equal(stage({ server_status: 'https' }), 'open')
  assert.equal(stage({ server_status: 'none', server_auto: false }), 'manual')
  assert.equal(stage({ server_status: 'none', server_auto: true, server_state: { status: 'working' } }), 'opening')
  assert.equal(stage({ server_status: 'none', server_auto: true, server_state: { status: 'waiting_dns' } }), 'waiting')
  assert.equal(stage({ server_status: 'http', server_auto: true, server_state: { status: 'http' } }), 'failed')
})
