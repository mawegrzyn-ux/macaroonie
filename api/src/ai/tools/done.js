// src/ai/tools/done.js
//
// What Pepper did, what waits for the person and which venue needs someone, as
// the Done by Pepper and For review pages and Home's Your venues have them (the
// routes check what the person may see).
//
//   done_by_pepper   changes made through Pepper: the person's own, or
//                    everyone's for a manager of Pepper      ai_assistant, view
//   waiting_for_me   cards left unanswered, supplier orders to approve, invoices
//                    read and not booked in, captures                  anyone
//   venues_ranked    every venue by what needs it most today, with why and the
//                    share of tasks done in time              venues, manage
//
// Never counted or ranked per person (docs/PEPPER_FIRST.md, decision 8).

import { z } from 'zod'
import { callApi, requireStaffPermission } from '../context.js'
import { currentLimit } from '../../config/venueLimit.js'
import { DateStr, VenueText, localParts, longDate, plural, tenantVenueList, venueFor } from './util.js'

export const order = 141
export const sections = {}
export const promptLines = [
  'What you did and what waits: done_by_pepper ("what did you change yesterday?": changes made through you, in any chat), waiting_for_me ' +
    '("is anything waiting for me?": cards left unanswered, supplier orders to approve, invoices read, photos and notes). Undo is a button on the card or on /pepper/done; you can\'t press it.',
  'Several venues: venues_ranked ("which of my places needs me most?": late tasks, checks out of range, missing cash-ups, devices offline, and how much was done in time). One venue in full is day_briefing.',
]

const MOST = 30
const NOT_SEEN = { cards: 'Pepper\'s cards', supplier_orders: 'supplier orders to approve', invoices: 'invoices', captures: 'photos and notes' }

export const tools = [
  {
    name: 'done_by_pepper',
    title: 'What Pepper changed',
    activity: 'Looked at what Pepper did',
    section: 'general',
    open: true,
    readOnly: true,
    description:
      'The changes made through Pepper, newest first, in any chat or a connected AI app: when, what the card said, the before and after, how it ' +
      'went and whether it was undone. The person\'s own, or everyone\'s (who: all) for someone who manages Pepper. By venue and by day.',
    input: z.object({ who: z.enum(['mine', 'all']).default('mine'), venue: VenueText, day: DateStr.optional() }),
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'ai_assistant', 'view')
      const venue = input.venue ? await venueFor(ctx, input.venue) : null
      const q = new URLSearchParams({ who: input.who, ...(venue ? { venue_id: venue.id } : {}), ...(input.day ? { day: input.day } : {}) })
      const [res, venues] = await Promise.all([callApi(ctx, 'GET', '/api/ai/done?' + q), tenantVenueList(ctx)])
      const zone = id => venues.find(v => v.id === id)?.timezone || venues[0]?.timezone || 'Europe/London'
      const at = r => { const l = localParts(r.at, zone(r.venue_id)); return longDate(l.date) + ' ' + l.time }
      return {
        whose: input.who === 'all' ? 'everyone\'s' : 'your own',
        changes: res.rows.slice(0, MOST).map(r => ({
          when: at(r), what: r.undo ? r.label : r.title || r.label, ...(input.who === 'all' ? { who: r.mine ? 'you' : r.who || 'someone' } : {}), ...(r.venue ? { venue: r.venue } : {}),
          ...(r.lines.length ? { lines: r.lines.slice(0, 8) } : {}), ...(r.before.length ? { before: r.before } : {}), ...(r.after.length ? { after: r.after } : {}),
          went: r.ok ? r.message || 'done' : 'it failed: ' + (r.message || 'no reason kept'), ...(r.undone ? { undone_since: true } : {}), ...(r.undo_until ? { can_undo_on_the_page_until: localParts(r.undo_until, zone(r.venue_id)).time } : {}),
        })),
        // What isn't one venue's is kept with no venue: by venue, and for someone limited to some, it isn't listed.
        ...(venue || currentLimit() ? { not_in_this_list: 'changes that aren\'t one venue\'s: at several venues at once, or to something the venues share (a menu, a customer, loyalty)' + (currentLimit() ? '. Someone who has every venue sees those' : ': ask without a venue for those') } : {}),
        ...(!res.rows.length ? { message: 'No change was made through Pepper' + (input.day ? ' on ' + longDate(input.day) : '') + (venue ? ' at ' + venue.name : '') + (venue || currentLimit() ? ', as far as this list goes' : '') + '.' } : {}),
        ...(res.rows.length > MOST ? { note: 'The newest ' + MOST + ' of ' + (res.rows.length === 200 ? '200 or more' : res.rows.length) + '. The rest are on the page.' } : {}),
        page: '/pepper/done',
      }
    },
  },

  {
    name: 'waiting_for_me',
    title: 'What waits for you',
    activity: 'Looked at what is waiting',
    section: 'general',
    open: true,
    readOnly: true,
    description:
      'What waits for the person to look at, as the For review page has it: Pepper\'s cards they left unanswered in any chat (what each would change), ' +
      'supplier orders asking for approval, invoices read and not booked in, and the photos, voice notes and lines they saved for later. Each part only with access to it.',
    input: z.object({}),
    async run(ctx) {
      const [res, venues] = await Promise.all([callApi(ctx, 'GET', '/api/ai/review'), tenantVenueList(ctx)])
      const tz = venues[0]?.timezone || 'Europe/London'
      const at = v => { const l = localParts(v, tz); return longDate(l.date) + ' ' + l.time }
      return {
        in_short: res.count ? plural(res.count, 'thing') + (res.count === 1 ? ' waits' : ' wait') + ' for you.' : 'Nothing is waiting for you.',
        waiting: res.items.slice(0, MOST).map(i => ({
          what: i.title || i.label, ...(i.lines?.length ? { lines: i.lines } : {}), ...(i.before?.length ? { before: i.before } : {}), ...(i.after?.length ? { after: i.after } : {}),
          ...(i.source ? { from: i.source } : {}), since: at(i.at), ...(i.waits_until ? { answer_by: at(i.waits_until) } : {}), ...(i.open ? { page: i.open } : {}),
        })),
        ...(res.count > MOST ? { note: 'The newest ' + MOST + ' of ' + res.count + '.' } : {}),
        ...(res.not_included?.length ? { not_looked_at: res.not_included.map(k => NOT_SEEN[k] || k).join(', ') + ': this person has no access to them' } : {}),
        ...(res.errors?.length ? { could_not_load: res.errors.map(e => NOT_SEEN[e.part] || e.part) } : {}),
        answer_them_on: '/review',
      }
    },
  },

  {
    name: 'venues_ranked',
    title: 'Which venue needs someone',
    activity: 'Looked at every venue',
    section: 'general',
    modules: ['venues'],
    needs: 'manage',
    readOnly: true,
    description:
      'Every venue ranked by what needs it most today, with why (tasks late or skipped, checks out of range, a cash-up missing, devices offline), and the ' +
      'share of its tasks done in time today and this week, as Home shows them. For someone who runs several. By venue, never by person.',
    input: z.object({}),
    async run(ctx) {
      await requireStaffPermission(ctx, 'venues', 'manage')
      const res = await callApi(ctx, 'GET', '/api/ops/sites')
      const share = c => (c.share == null ? 'nothing was due' : c.share + '% (' + c.in_window + ' of ' + c.due + ')')
      const first = res.sites.find(s => s.reasons.length), unseen = res.sites.filter(s => !s.recorded)
      return {
        in_short: first ? 'Needs someone first: ' + first.name + '.' : unseen.length === res.sites.length ? 'Nothing has been recorded at any venue yet today, so it can\'t be said.' : 'Nothing late or wrong' + (unseen.length ? ', but nothing has been recorded yet today at ' + unseen.map(s => s.name).join(', ') : ' at any venue') + '.',
        venues: res.sites.map(s => ({
          venue: s.name, needs: s.reasons.length ? s.reasons.map(r => r.text) : s.recorded ? 'nothing' : 'nothing has been recorded for it today yet',
          done_in_time_today: share(s.today), done_in_time_this_week: share(s.week),
        })),
        all_venues: { done_in_time_today: share(res.today), done_in_time_this_week: share(res.week) },
        page: '/',
      }
    },
  },
]
