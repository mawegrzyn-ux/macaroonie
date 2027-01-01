// src/ai/tools/done.js
//
// What Pepper did, and what waits for the person, as the Done by Pepper and
// For review pages have them (both routes check what the person may see).
//
//   done_by_pepper   changes made through Pepper: the person's own, or
//                    everyone's for a manager of Pepper      ai_assistant, view
//   waiting_for_me   cards left unanswered, supplier orders to approve, invoices
//                    read and not booked in, captures                  anyone
//
// Never counted or ranked per person (docs/PEPPER_FIRST.md, decision 8).

import { z } from 'zod'
import { callApi, requireStaffPermission } from '../context.js'
import { DateStr, VenueText, localParts, longDate, plural, tenantVenueList, venueFor } from './util.js'

export const order = 141
export const sections = {}
export const promptLines = [
  'What you did and what waits: done_by_pepper ("what did you change yesterday?": changes made through you, in any chat), waiting_for_me ' +
    '("is anything waiting for me?": cards left unanswered, supplier orders to approve, invoices read, photos and notes). Undo is a button on the card or on /pepper/done; you can\'t press it.',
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
        ...(!res.rows.length ? { message: 'No change was made through Pepper' + (input.day ? ' on ' + longDate(input.day) : '') + (venue ? ' at ' + venue.name : '') + '.' } : {}),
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
]
