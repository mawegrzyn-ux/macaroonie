// src/ai/tools/site.js
//
// Website, promotions, reviews, signage screens, booking emails and support
// for Pepper (staff assistant and staff MCP). Permissions are the pages':
//
//   website_status       site address, live or not, publish status and
//                        what is waiting to be published, the last three
//                        publishes with who did them, the banner            website, view
//   publish_website      publish the site now (recorded in History as
//                        Pepper's, for the person)                          website, manage
//   set_website_banner   the notice across the site (on / off)               website, manage
//   list_promotions      promotions with what they give, when, uses          promotions, view
//   switch_promotion     turn a promotion on or off                          promotions, manage
//   list_reviews         recent reviews, rating, approved / featured         website, view
//   latest_reviews       newest review held per site + the To check inbox    website, view
//   record_reviews       record reviews read off a review site's page        website, manage
//   moderate_review      approve, hide, feature, unfeature, reply            website, manage
//   screens_status       signage screens: online, what they show, last seen     screens, view
//   reload_screen        make a screen load again                            screens, manage
//   email_log            booking emails sent, failed or waiting              email_templates, view
//   report_issue         log a problem with the app (Report a problem)       issue_log, manage
//   list_issues          the restaurant's logged issues                      issue_log, view
//   request_feature      ask for something new (feature requests)            feature_requests, manage
//
// Reads and writes go through the admin routes (callApi).

import { z } from 'zod'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { env } from '../../config/env.js'
import { promoSummary, promoTerms, promoRunning } from '../../../../shared/promotions.js'
import { webLink } from '../../../../shared/links.js'
import { siteBanner, SITE_BANNER_FIELDS, BANNER_SEVERITIES } from '../../../../shared/siteConfig.js'
import { AS_PEPPER } from '../../middleware/via.js'
import { ASSISTANT_NAME } from '../../../../shared/assistant.js'
import { blockTypeName } from '../../../../shared/pageAssist.js'
import { localParts, shortDate, plural, pickByName, audited, venueFor, venueToday, VenueText, tenantVenueList } from './util.js'
import { messagesOn } from './screens.js'
import { screenShows } from '../../../../shared/signageWords.js'

const when = (ts, tz) => {
  if (!ts) return null
  const p = localParts(ts, tz)
  return shortDate(p.date) + ' ' + p.time
}
async function tzOf(ctx) {
  const venues = await tenantVenueList(ctx)
  return venues[0]?.timezone || 'Europe/London'
}

// The kinds the Website page names them by (NOTICE_KINDS, partsWords.js).
const SEVERITY = { info: 'News', warn: 'A change', alert: 'Urgent' }
/** The notice across the site in words (a card's before / after line). */
const bannerLine = (on, text) => (on ? 'On: ' + String(text || '').slice(0, 160) : 'No notice')
/** The notice the site shows now, in words: siteBanner() (shared/siteConfig.js),
 *  the rule the site draws it by, so one switched on with no words is off.
 *  Read live from the site's settings: it never waits for a publish. */
const bannerNow = site => {
  const b = siteBanner(site)
  return b ? SEVERITY[b.severity] + ': ' + b.text : 'off'
}
// A publish in History (website S3 part 2): how it went live and who did it.
const HOW_WORDS = {
  now: 'Published', scheduled: 'Scheduled publish', pepper: 'Published by Pepper',
  put_live: 'Put back live', first: 'Published before history was kept',
}
const publishWho = p => (p.how === 'pepper' ? 'Pepper, for ' + (p.by_name || 'someone')
  : p.how === 'scheduled' ? (p.by_name ? 'scheduled by ' + p.by_name : 'not recorded')
    : p.by_name || 'not recorded')
function publishLine(p, tz) {
  const changes = (p.changes || []).map(c => c.label)
  return {
    when: when(p.published_at, tz),
    how: HOW_WORDS[p.how] + (p.how === 'put_live' && p.restored_from_at ? ': the version from ' + when(p.restored_from_at, tz) : ''),
    who: publishWho(p),
    what_changed: changes.length ? changes.slice(0, 12) : (p.how === 'first' ? 'not recorded' : 'nothing listed'),
    ...(p.check_errors ? { published_with_check_errors: p.check_errors } : {}),
    ...(p.is_live ? { live_now: true } : {}),
  }
}

const PRIORITY = { p1: 'P1 (critical)', p2: 'P2 (high)', p3: 'P3 (medium)', p4: 'P4 (low)' }

async function reviewPick(ctx, input) {
  const list = await callApi(ctx, 'GET', '/api/reviews?limit=200&sort=newest')
  const raw = input.review.trim()
  const byId = list.find(r => r.id === raw)
  if (byId) return byId
  const hits = list.filter(r => (r.reviewer_name || '').toLowerCase().includes(raw.toLowerCase()) ||
    (r.review_text || '').toLowerCase().includes(raw.toLowerCase()))
  if (hits.length === 1) return hits[0]
  if (!hits.length) throw new ToolError('No review matches "' + raw + '".', 404)
  throw new ToolError('More than one review matches "' + raw + '": ' +
    hits.slice(0, 8).map(r => (r.reviewer_name || 'Anonymous') + ' (' + r.rating + ' stars, ' + (r.review_date ? String(r.review_date).slice(0, 10) : 'no date') + ')').join('; ') + '. Which one?', 409)
}

const MODERATE = {
  approve: { is_approved: true }, hide: { is_approved: false },
  feature: { is_featured: true, is_approved: true }, unfeature: { is_featured: false },
}

const REVIEW_SITES = ['google', 'tripadvisor', 'justeat', 'deliveroo', 'glovo']
const SITE_NAMES = { google: 'Google', tripadvisor: 'TripAdvisor', justeat: 'Just Eat', deliveroo: 'Deliveroo', glovo: 'Glovo' }
const squashText = s => String(s ?? '').trim().replace(/\s+/g, ' ')

// What Pepper is told about this file's tools, gathered by tools/index.js:
// the place in the list (order, then the file name), the areas the tools
// belong to, and the file's lines in the system prompt (prompts.js).

// One problem the check before publishing found, for a confirm card: where,
// the block (its own name, else its type's), what (shared/publishCheck.js words).
function checkLine(issue) {
  const what = issue.block_name ? '"' + issue.block_name + '" '
    : issue.block_type ? 'the ' + (blockTypeName(issue.block_type) || 'unnamed') + ' block ' : 'the page '
  return (issue.place?.label || 'The site') + ': ' + what + issue.text
}
export { siteTools as tools }
export const order = 120
export const sections = {
  website: { label: 'Website, promotions, reviews, signage screens and booking emails', modules: ['website', 'promotions', 'screens', 'email_templates'] },
  support: { label: 'Reporting problems and asking for features', modules: ['issue_log', 'feature_requests'] },
}
// The file's line(s) in the list of what Pepper can do.
export const promptLines = [
  'Website and more: website_status, publish_website, set_website_banner, list_promotions / switch_promotion, ' +
    'list_reviews / latest_reviews / record_reviews / moderate_review, screens_status / reload_screen, email_log, ' +
    'report_issue, list_issues, request_feature.',
]
// The page builder has its own Ask Pepper (docs/WEBSITE_BUILDER.md, Pepper in
// the page editor): the chat sends people there rather than changing pages.
export const promptNotes = [
  'Website pages: building or changing a page of the website (adding, moving or taking out sections, writing their ' +
    'words, pictures, colours, fonts or spacing, or making a new page) is done in the website\'s page builder, where ' +
    ASSISTANT_NAME + ' helps on the page itself: tell the person to open the page in Website, Page builder, and press Ask ' +
    ASSISTANT_NAME + '; for a new page, Page builder, All pages, New page, with what the page is for under Have ' + ASSISTANT_NAME + ' make a first version. ' +
    'It needs Manage on Website: someone without it asks a person who has it. ' +
    'Give them the link with open_page. Your website tools don\'t change pages or their blocks; the brand and the look of the whole site are change_brand and change_look.',
]

export const siteTools = [
  {
    name: 'website_status',
    activity: 'Looked at the website',
    section: 'website',
    title: 'Website status',
    description:
      'The restaurant\'s website: its address (and custom domain), whether it is live, when it was last published and by ' +
      'whom, the last three publishes (when, how, who, what changed), what is changed but not published yet, a scheduled ' +
      'publish, and the notice across the site (live as soon as it is saved: never waiting to publish). Going back to an ' +
      'earlier version is done in Website, Publish, History.',
    input: z.object({}),
    readOnly: true,
    async run(ctx) {
      await requireStaffPermission(ctx, 'website', 'view')
      const [site, status, history] = await Promise.all([
        callApi(ctx, 'GET', '/api/website/tenant-site'),
        callApi(ctx, 'GET', '/api/website/tenant-site/publish-status'),
        callApi(ctx, 'GET', '/api/website/tenant-site/publishes'),
      ])
      const tz = await tzOf(ctx)
      const recent = (history || []).slice(0, 3)
      return {
        address: site.subdomain_slug ? site.subdomain_slug + '.' + env.PUBLIC_ROOT_DOMAIN : null,
        ...(site.custom_domain ? { custom_domain: site.custom_domain + (site.custom_domain_verified ? '' : ' (not verified yet)') } : {}),
        live: site.is_published ? 'yes' : 'no (the site is switched off)',
        published: status.never_published ? 'never published' : when(status.published_at, tz) + ' (' + publishWho(status) + ')',
        ...(recent.length ? { recent_publishes: recent.map(p => publishLine(p, tz)) } : {}),
        ...(status.scheduled_publish_at ? { scheduled_publish: when(status.scheduled_publish_at, tz) } : {}),
        waiting_to_publish: status.in_sync ? 'nothing: the live site matches' : (status.changes || []).map(c => c.label + (c.kind && c.kind !== 'changed' ? ' (' + c.kind + ')' : '')),
        banner: bannerNow(site),
      }
    },
  },

  {
    name: 'publish_website',
    class: 'consequential',
    section: 'website',
    title: 'Publish the website',
    description: 'Publishes every saved website change now (the card lists them, and what the check before publishing found). Replaces a scheduled publish.',
    input: z.object({}),
    confirm: true,
    async describe(ctx) {
      await requireStaffPermission(ctx, 'website', 'manage')
      const status = await callApi(ctx, 'GET', '/api/website/tenant-site/publish-status')
      if (status.in_sync) throw new ToolError('Nothing to publish: the live site already matches.', 422)
      // The check before publishing (website step S2): its errors (broken
      // links, test pages) are listed on the card, and confirming publishes
      // anyway, as the Publish window's Publish anyway tick does.
      const check = await callApi(ctx, 'GET', '/api/website/tenant-site/publish-check')
      const tz = await tzOf(ctx)
      const warnings = [
        ...(status.scheduled_publish_at ? ['The publish scheduled for ' + when(status.scheduled_publish_at, tz) + ' is replaced.'] : []),
        ...(check.errors || []).map(checkLine),
        ...((check.warnings || []).length ? [(check.warnings.length === 1 ? '1 smaller warning' : check.warnings.length + ' smaller warnings') + ': see Website, Publish, Check.'] : []),
      ]
      return {
        title: 'Publish the website?',
        lines: status.never_published ? ['First publish: the whole site goes live'] : (status.changes || []).map(c => c.label),
        ...(warnings.length ? { warningTitle: (check.errors || []).length ? 'Check: publishing goes ahead with these problems' : 'Check', warnings } : {}),
        confirmLabel: 'Publish',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'manage')
      return audited(ctx, 'publish_website', input, async () => {
        // The card listed the check's errors: confirming it publishes anyway.
        // AS_PEPPER: History records it as Pepper's, for the person.
        const done = await callApi(ctx, 'POST', '/api/website/tenant-site/publish', { body: { accept_errors: true }, headers: AS_PEPPER })
        return { message: done?.identical ? 'Nothing new: the live site already matched.' : 'Published.' }
      })
    },
  },

  {
    name: 'set_website_banner',
    class: 'reversible',
    section: 'website',
    title: 'Notice across the site',
    description:
      'Switches the notice across the site (a strip at the top of every page of the website, also called the banner) on ' +
      '(with text, what kind it is, an optional link) or off, e.g. "Closed today due to a power cut". Guests see it ' +
      'straight away, with nothing to publish.',
    input: z.object({
      on: z.boolean(),
      text: z.string().trim().max(500).optional(),
      severity: z.enum(BANNER_SEVERITIES).optional(),
      link_url: z.string().trim().max(500).optional(),
      link_text: z.string().trim().max(100).optional(),
    }),
    confirm: true,
    // Undo: the banner's switch, words, urgency and link as they were
    // (SITE_BANNER_FIELDS, the one list of them).
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'website', 'manage')
      const body = Object.fromEntries(SITE_BANNER_FIELDS.map(k => [k, undo[k] ?? null]))
      body.banner_enabled = !!undo.banner_enabled
      if (!body.banner_severity) delete body.banner_severity
      await callApi(ctx, 'PATCH', '/api/website/tenant-site', { body })
      return { message: undo.banner_enabled ? 'The earlier notice is back.' : 'The notice is off again.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'manage')
      const site = await callApi(ctx, 'GET', '/api/website/tenant-site')
      if (input.on && !(input.text || site.banner_text)) throw new ToolError('What should the notice say?', 422)
      return {
        title: input.on ? 'Show this notice across the site?' : 'Switch the notice off?',
        lines: input.on
          ? [SEVERITY[input.severity || site.banner_severity || 'info'] + ': ' + (input.text || site.banner_text),
            ...(input.link_url ? ['Link: ' + (input.link_text || input.link_url) + ' (' + input.link_url + ')'] : [])]
          : ['Now: ' + (siteBanner(site)?.text || 'already off')],
        before: [bannerLine(!!siteBanner(site), site.banner_text)],
        after:  [bannerLine(input.on, input.text || site.banner_text)],
        confirmLabel: input.on ? 'Show it' : 'Switch it off',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'manage')
      return audited(ctx, 'set_website_banner', input, async () => {
        const body = { banner_enabled: input.on }
        // Empty words keep the ones saved, as the card shows them: a notice never goes up with nothing to say.
        if (input.text) body.banner_text = input.text
        if (input.severity) body.banner_severity = input.severity
        if (input.link_url !== undefined) body.banner_link_url = input.link_url || null
        if (input.link_text !== undefined) body.banner_link_text = input.link_text || null
        const was = await callApi(ctx, 'GET', '/api/website/tenant-site')
        if (input.on && !(input.text || was.banner_text)) throw new ToolError('What should the notice say?', 422)
        await callApi(ctx, 'PATCH', '/api/website/tenant-site', { body })
        // Undo (step 4d): the banner as it was.
        return { banner: input.on ? 'on' : 'off', message: 'Saved.', _undo: Object.fromEntries(SITE_BANNER_FIELDS.map(k => [k, was[k] ?? null])) }
      })
    },
  },

  {
    name: 'list_promotions',
    activity: 'Looked at the promotions',
    section: 'website',
    title: 'Promotions',
    description: 'Promotions for online ordering and the till: what each gives, how it applies (automatic, button, code), when, on or off, uses and discount given.',
    input: z.object({ only_running: z.boolean().default(false) }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'promotions', 'view')
      const list = await callApi(ctx, 'GET', '/api/promotions')
      const venues = await tenantVenueList(ctx)
      const today = venues[0] ? venueToday(venues[0]) : new Date().toISOString().slice(0, 10)
      const rows = list.filter(p => !input.only_running || promoRunning(p, today))
      return {
        promotions: rows.map(p => ({
          name: p.name,
          gives: promoSummary(p),
          ...(promoTerms(p) ? { terms: promoTerms(p) } : {}),
          applies: p.apply_mode === 'code' ? 'with the code ' + p.code : p.apply_mode === 'manual' ? 'when the guest taps it' : 'automatically',
          status: !p.is_active ? 'off' : promoRunning(p, today) ? 'running' : 'on, not running now (dates or uses)',
          uses: p.uses + (p.max_uses ? ' of ' + p.max_uses : ''),
          discount_given: '£' + (Number(p.discount_given_pence || 0) / 100).toFixed(2),
        })),
      }
    },
  },

  {
    name: 'switch_promotion',
    class: 'consequential',
    preconditions: [
      'The promotion must not already be the way asked.',
    ],
    section: 'website',
    title: 'Turn a promotion on or off',
    description: 'Turns a promotion on or off (it keeps its settings).',
    input: z.object({ promotion: z.string().trim().min(1).max(200), on: z.boolean() }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'promotions', 'manage')
      const p = await promoPick(ctx, input)
      if (!!p.is_active === input.on) throw new ToolError(p.name + ' is already ' + (input.on ? 'on' : 'off') + '.', 422)
      return {
        title: (input.on ? 'Turn on ' : 'Turn off ') + p.name + '?', lines: [promoSummary(p)],
        before: [p.name + ': ' + (p.is_active ? 'on' : 'off')], after: [p.name + ': ' + (input.on ? 'on' : 'off')],
        confirmLabel: input.on ? 'Turn on' : 'Turn off',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'promotions', 'manage')
      return audited(ctx, 'switch_promotion', input, async () => {
        const p = await promoPick(ctx, input)
        await callApi(ctx, 'PATCH', `/api/promotions/${p.id}/active`, { body: { is_active: input.on } })
        return { promotion: p.name, on: input.on, message: 'Saved.' }
      })
    },
  },

  {
    name: 'list_reviews',
    activity: 'Looked at the reviews',
    section: 'website',
    title: 'Reviews',
    description: 'Recent customer reviews (Google and others): rating, who, what they said, approved for the website or not, featured, the reply; plus the average and counts.',
    input: z.object({
      venue: VenueText,
      only: z.enum(['all', 'pending', 'approved', 'featured', 'low']).default('all').describe('low = 3 stars or fewer'),
      limit: z.number().int().min(1).max(50).default(15),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'view')
      const venue = input.venue ? await venueFor(ctx, input.venue) : null
      const q = ['limit=' + (input.only === 'low' ? 200 : input.limit), 'sort=newest']
      if (venue) q.push('venue_id=' + venue.id)
      if (input.only === 'pending') q.push('is_approved=false')
      if (input.only === 'approved') q.push('is_approved=true')
      if (input.only === 'featured') q.push('is_featured=true')
      const [list, stats] = await Promise.all([
        callApi(ctx, 'GET', '/api/reviews?' + q.join('&')),
        callApi(ctx, 'GET', '/api/reviews/stats' + (venue ? '?venue_id=' + venue.id : '')),
      ])
      const rows = (input.only === 'low' ? list.filter(r => r.rating <= 3) : list).slice(0, input.limit)
      return {
        average: stats.avg_rating ? stats.avg_rating + ' stars from ' + stats.total : 'no reviews yet',
        pending_approval: Number(stats.pending || 0),
        waiting_to_check: Number(stats.to_check || 0),
        reviews: rows.map(r => ({
          review_id: r.id,
          who: r.reviewer_name || 'Anonymous', rating: r.rating + ' stars', platform: r.platform,
          ...(r.review_date ? { date: String(r.review_date instanceof Date ? r.review_date.toISOString() : r.review_date).slice(0, 10) } : {}),
          ...(r.venue_name ? { venue: r.venue_name } : {}),
          text: r.review_text ? String(r.review_text).slice(0, 600) : null,
          on_website: r.is_approved ? (r.is_featured ? 'featured' : 'approved') : 'not approved',
          ...(r.reply_text ? { reply: r.reply_text } : {}),
        })),
      }
    },
  },

  {
    name: 'latest_reviews',
    activity: 'Checked the reviews held',
    section: 'website',
    title: 'Latest reviews held per site',
    description:
      'Per review site (Google, TripAdvisor, Just Eat, Deliveroo) and venue: how many reviews Macaroonie holds, the date of ' +
      'the newest one, how many are waiting in the To check inbox, and when reviews were last recorded from that site\'s page. ' +
      'Use it before record_reviews to see which reviews are already recorded, or to say when each site was last checked.',
    input: z.object({
      venue: VenueText,
      site: z.enum(REVIEW_SITES).optional().describe('One review site; leave out for all of them'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'view')
      const venue = input.venue ? await venueFor(ctx, input.venue) : null
      const q = []
      if (venue) q.push('venue_id=' + venue.id)
      if (input.site) q.push('platform=' + input.site)
      const rows = await callApi(ctx, 'GET', '/api/reviews/latest' + (q.length ? '?' + q.join('&') : ''))
      if (!rows.length) {
        return { reviews_held: 'none' + (input.site ? ' from ' + SITE_NAMES[input.site] : '') + (venue ? ' for ' + venue.name : '') + ' yet',
          note: 'Reviews read off a site\'s page are recorded with record_reviews.' }
      }
      const tz = await tzOf(ctx)
      return {
        held: rows.map(r => ({
          ...(r.venue_name ? { venue: r.venue_name } : {}),
          site: SITE_NAMES[r.platform] || r.platform,
          reviews_held: r.total,
          newest_review: r.newest_review ? String(r.newest_review).slice(0, 10) : 'no date',
          waiting_to_check: r.to_check,
          last_recorded: r.last_recorded_at ? when(r.last_recorded_at, tz) : 'never',
        })),
      }
    },
  },

  {
    name: 'record_reviews',
    class: 'consequential',
    section: 'website',
    title: 'Record reviews from a review site',
    description:
      'Records reviews read off a venue\'s own page on Google, TripAdvisor, Just Eat, Deliveroo or Glovo into Macaroonie — ' +
      'for a browser client that can see the page (Claude in Chrome through the staff connector). Send each review exactly as ' +
      'the page shows it, never invented or paraphrased: who, stars out of 5, the text, the date (work a relative one like ' +
      '"2 weeks ago" out to a day and put the page\'s own wording in date_text) and the business\'s reply if shown. Reviews ' +
      'already recorded are skipped, so re-sending what\'s on screen is safe. New ones land in the To check inbox on the ' +
      'Reviews page, off the website until staff approve them. Up to 40 per call; send more in batches.',
    input: z.object({
      venue: z.string().trim().min(1).max(120).describe('The venue the page\'s reviews are about'),
      site: z.enum(REVIEW_SITES),
      page_url: z.string().trim().max(500).refine(u => !!webLink(u), 'Use the page\'s web address (https://...)').optional().describe('The page the reviews were read from (its https:// address)'),
      reviews: z.array(z.object({
        author: z.string().max(200).optional(),
        rating: z.number().int().min(1).max(5).optional().describe('Stars out of 5'),
        text: z.string().max(8000).optional(),
        date: z.string().max(40).optional().describe('YYYY-MM-DD'),
        date_text: z.string().max(80).optional().describe('The date as the page shows it, e.g. "2 weeks ago"'),
        reply: z.string().max(8000).optional().describe('The business\'s reply, if the page shows one'),
      })).min(1).max(40),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'manage')
      const venue = await venueFor(ctx, input.venue)
      const names = input.reviews.slice(0, 3)
        .map(r => (squashText(r.author) || 'Anonymous') + (r.rating ? ' (' + r.rating + ' stars)' : ''))
      return {
        title: 'Record ' + plural(input.reviews.length, 'review') + '?',
        lines: [
          SITE_NAMES[input.site] + ' reviews for ' + venue.name + '.',
          names.join('; ') + (input.reviews.length > 3 ? ' and ' + (input.reviews.length - 3) + ' more.' : '.'),
          'Ones already recorded are skipped; new ones wait in the To check inbox, off the website.',
        ],
        confirmLabel: 'Record',
        pin: { venue: venue.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'manage')
      const venue = await venueFor(ctx, input.venue)
      return audited(ctx, 'record_reviews', { venue: venue.name, site: input.site, page_url: input.page_url ?? null, count: input.reviews.length }, async () => {
        const out = await callApi(ctx, 'POST', '/api/reviews/record', { body: {
          venue_id: venue.id, platform: input.site,
          page_url: input.page_url ?? null, reviews: input.reviews,
        } })
        return {
          venue: venue.name, site: SITE_NAMES[input.site],
          recorded_new: out.added, already_recorded: out.already,
          ...(out.unusable ? { skipped_no_author_or_text: out.unusable } : {}),
          waiting_to_check: out.to_check,
          message: out.added
            ? plural(out.added, 'new review') + ' recorded, waiting to be checked on the Reviews page.'
            : 'Nothing new: every review sent was already recorded.',
        }
      })
    },
  },

  {
    name: 'moderate_review',
    class: 'consequential',
    section: 'website',
    title: 'Approve or feature a review',
    description:
      'Approves a review for the website, hides it, features it (approved and highlighted) or unfeatures it, and/or saves a reply. ' +
      'The review is named by its id or by the reviewer\'s name or words from it.',
    input: z.object({
      review: z.string().trim().min(1).max(200),
      action: z.enum(['approve', 'hide', 'feature', 'unfeature']).optional(),
      reply: z.string().max(4000).optional().describe('Saved with the review (shown on the website with it)'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'manage')
      if (!input.action && input.reply === undefined) throw new ToolError('Say what to do: approve, hide, feature, unfeature, or a reply.', 422)
      const r = await reviewPick(ctx, input)
      return {
        title: 'Change this review?',
        lines: [(r.reviewer_name || 'Anonymous') + ', ' + r.rating + ' stars: ' + String(r.review_text || '').slice(0, 160),
          ...(input.action ? ['Website: ' + { approve: 'approve', hide: 'hide', feature: 'feature', unfeature: 'stop featuring' }[input.action]] : []),
          ...(input.reply !== undefined ? ['Reply: ' + (input.reply || '(none)')] : [])],
        confirmLabel: 'Save',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'website', 'manage')
      return audited(ctx, 'moderate_review', input, async () => {
        const r = await reviewPick(ctx, input)
        const body = { ...(input.action ? MODERATE[input.action] : {}), ...(input.reply !== undefined ? { reply_text: input.reply || null } : {}) }
        const row = await callApi(ctx, 'PATCH', '/api/reviews/' + r.id, { body })
        return { review_id: row.id, approved: row.is_approved, featured: row.is_featured, message: 'Saved.' }
      })
    },
  },

  {
    name: 'screens_status',
    activity: 'Looked at the signage screens',
    section: 'website',
    title: 'Signage screens',
    description: 'The signage screens: venue, online or not, what each shows (a board, a picture, a playlist, or its wall), where it hangs, when it was last seen; and the messages on them now, until when and on which screens.',
    input: z.object({ venue: VenueText }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'view')
      const venue = input.venue ? await venueFor(ctx, input.venue) : null
      const res = await callApi(ctx, 'GET', '/api/screens/screens')
      const zones = new Map((await tenantVenueList(ctx)).map(v => [v.id, v.timezone]))
      const list = res.screens.filter(s => !venue || s.venue_id === venue.id)
      const messages = await messagesOn(ctx, venue)
      return {
        messages: messages.length ? messages.map(m => ({ says: m.words, venue: m.venue, ...(m.urgent ? { urgent: true } : {}), where: m.where, reach: m.reach, ...(m.by ? { by: m.by } : {}) })) : 'none on now',
        screens: list.map(s => ({
          screen: s.name + ' (' + s.short_code + ')', venue: s.venue_name, ...(s.place ? { hangs: s.place } : {}),
          status: !s.paired ? 'not linked yet' : s.online ? 'online' : 'offline', ...(s.online && s.status?.error ? { problem: s.status.error } : {}),
          ...(s.online ? { now: screenShows(s) } : {}),
          shows: s.wall ? 'wall ' + s.wall.name + (s.shows ? ': ' + s.shows.kind + ' ' + (s.shows.name || '') : '') : s.shows ? s.shows.kind + ' ' + (s.shows.name || '') : 'nothing picked',
          ...(s.last_seen_at ? { last_seen: when(s.last_seen_at, zones.get(s.venue_id) || 'Europe/London') } : {}),
        })),
        ...(list.some(s => s.paired && !s.online) ? { note: 'An offline screen keeps showing what it had; check its power and Wi-Fi.' } : {}),
      }
    },
  },

  {
    name: 'reload_screen',
    class: 'reversible',
    section: 'website',
    title: 'Reload a signage screen',
    description: 'Makes a signage screen load its page again (when it looks stuck). It must be online to hear it.',
    input: z.object({ screen: z.string().trim().min(1).max(100).describe('Screen name or its code (S1)') }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'manage')
      const s = await screenPick(ctx, input.screen)
      return {
        title: 'Reload ' + s.name + '?',
        lines: [s.name + ' (' + s.short_code + '), ' + s.venue_name],
        ...(!s.online ? { warningTitle: 'Offline', warnings: ['The screen is offline, so it won\'t hear this until it is back.'] } : {}),
        confirmLabel: 'Reload',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'manage')
      return audited(ctx, 'reload_screen', input, async () => {
        const s = await screenPick(ctx, input.screen)
        await callApi(ctx, 'POST', `/api/screens/screens/${s.id}/reload`, { body: {} })
        return { screen: s.name, message: 'Sent.' }
      })
    },
  },

  {
    name: 'email_log',
    activity: 'Looked at the booking emails',
    section: 'website',
    title: 'Booking emails sent',
    description:
      'Recent booking emails (confirmations, reminders, changes, cancellations; the latest 200): who to, subject, sent, failed (with why) or waiting. ' +
      'search narrows to a guest\'s name or email.',
    input: z.object({
      search: z.string().trim().min(2).max(200).optional().describe('Guest name or email'),
      only_failed: z.boolean().default(false),
      limit: z.number().int().min(1).max(100).default(25),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'email_templates', 'view')
      const rows = await callApi(ctx, 'GET', '/api/email-templates/log?limit=200')
      const tz = await tzOf(ctx)
      const q = input.search?.toLowerCase()
      const list = rows
        .filter(r => !input.only_failed || r.status === 'failed')
        .filter(r => !q || [r.recipient, r.guest_name].some(v => v && String(v).toLowerCase().includes(q)))
        .slice(0, input.limit)
      return {
        emails: list.map(e => ({
          type: e.template_type, to: e.recipient, subject: e.subject, status: e.status,
          ...(e.error ? { error: e.error } : {}),
          when: when(e.sent_at || e.created_at, tz),
          ...(e.guest_name ? { booking: e.guest_name + (e.covers ? ', ' + plural(e.covers, 'guest') : '') } : {}),
        })),
        failed_recently: rows.filter(r => r.status === 'failed').length,
      }
    },
  },

  {
    name: 'report_issue',
    class: 'reversible',
    section: 'support',
    title: 'Report an issue',
    description:
      'Logs a problem with the app under Report a problem for the platform team: what happened, how many people it affects (impact) ' +
      'and how soon it needs fixing (urgency); its priority (P1-P4) follows from those.',
    input: z.object({
      title: z.string().trim().min(1).max(300),
      description: z.string().max(5000).optional(),
      category: z.enum(['incident', 'problem', 'change_request', 'service_request']).default('incident'),
      impact: z.enum(['critical', 'high', 'medium', 'low']).default('low'),
      urgency: z.enum(['critical', 'high', 'medium', 'low']).default('low'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'issue_log', 'manage')
      return {
        title: 'Log this issue?',
        lines: [input.title, ...(input.description ? [input.description.slice(0, 300)] : []),
          'Impact ' + input.impact + ', urgency ' + input.urgency + ', ' + input.category.replace('_', ' ')],
        confirmLabel: 'Log issue',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'issue_log', 'manage')
      return audited(ctx, 'report_issue', input, async () => {
        const row = await callApi(ctx, 'POST', '/api/issues', { body: input })
        return { issue_id: row.id, priority: PRIORITY[row.priority] || row.priority, message: 'Logged. The platform team sees it under Report a problem.' }
      })
    },
  },

  {
    name: 'list_issues',
    activity: 'Looked at the problems reported',
    section: 'support',
    title: 'Logged issues',
    description: 'The restaurant\'s logged issues: title, priority, status and the resolution notes.',
    input: z.object({ open_only: z.boolean().default(true) }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'issue_log', 'view')
      const rows = await callApi(ctx, 'GET', '/api/issues')
      // A platform admin's list covers every tenant: keep this restaurant's only.
      const list = rows.filter(i => i.tenant_id === ctx.tenantId && (!input.open_only || !['resolved', 'closed'].includes(i.status)))
      return {
        issues: list.slice(0, 50).map(i => ({
          title: i.title, priority: PRIORITY[i.priority] || i.priority, status: i.status,
          logged: new Date(i.created_at).toISOString().slice(0, 10), ...(i.resolution_notes ? { resolution: i.resolution_notes } : {}),
        })),
      }
    },
  },

  {
    name: 'request_feature',
    class: 'reversible',
    section: 'support',
    title: 'Request a feature',
    description: 'Adds a feature request to the shared wishlist the platform team works from (other restaurants can vote for it).',
    input: z.object({ title: z.string().trim().min(1).max(300), description: z.string().max(5000).optional() }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'feature_requests', 'manage')
      return { title: 'Send this feature request?', lines: [input.title, ...(input.description ? [input.description.slice(0, 300)] : [])], confirmLabel: 'Send' }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'feature_requests', 'manage')
      return audited(ctx, 'request_feature', input, async () => {
        const row = await callApi(ctx, 'POST', '/api/feature-requests', { body: input })
        return { request_id: row.id, message: 'Sent.' }
      })
    },
  },
]

async function promoPick(ctx, input) {
  const list = await callApi(ctx, 'GET', '/api/promotions')
  return pickByName(list, input.promotion, p => p.name, 'promotion', 'There are no promotions yet.')
}

async function screenPick(ctx, text) {
  const res = await callApi(ctx, 'GET', '/api/screens/screens')
  const raw = String(text).trim()
  const byCode = res.screens.find(s => s.short_code.toLowerCase() === raw.toLowerCase())
  return byCode || pickByName(res.screens, raw, s => s.name, 'screen', 'There are no signage screens yet.')
}
