// src/ai/tools/scene.js
//
// Pepper and the live restaurant (30 Dec 2026, docs/RESTAURANT_SCENE.md 29). A
// practice copy is brought up to date from its live venue, never the other way
// by itself: what was tried out there is used at the live venue only when
// someone asks for it, on the page or here.
//
//   practice_layout       what is different between a practice copy's floor
//                         plan and the live venue's              Store tech, view
//   use_practice_layout   the practice copy's rooms, equipment and finishes
//                         become the live venue's; the plan before it is kept
//                         and Undo puts it back                       reversible
//
// Both go through the page's own routes as the person (callApi): Store tech at
// Manage to change it, and only venues their login has.

import { z } from 'zod'
import { practiceNow } from '../../config/venueLimit.js'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { SeenPin, audited, cardStamp, pickByName, remember, sameAsCard } from './util.js'

const PAGE = 'the Live restaurant page'
const Venue = z.string().trim().max(120).optional().describe('The live venue. Leave out when only one has a practice copy, or for the one the person is practising at.')
const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** The practice copy a call is about: { id, name, live: its venue's name, copied_at }. */
async function copyFor(ctx, text) {
  const { practices, venues } = await callApi(ctx, 'GET', '/api/practice-location')
  const copies = practices.filter(p => p.copied_from).map(p => ({ id: p.id, name: p.name, live: p.copied, live_id: p.copied_from, copied_at: p.copied_at }))
  if (!copies.length) throw new ToolError('None of your venues has a practice copy yet. An owner or admin makes one on ' + PAGE + ', with Practice view.', 404)
  if (!text) {
    const here = copies.find(c => c.id === practiceNow()) || (copies.length === 1 ? copies[0] : null)
    if (!here) throw new ToolError('Which venue? ' + copies.map(c => c.live).join(', ') + '.', 422)
    return here
  }
  const venue = pickByName([...venues, ...copies.map(c => ({ id: c.id, name: c.name }))], text, v => v.name, 'venue')
  const copy = copies.find(c => c.live_id === venue.id || c.id === venue.id)
  if (!copy) throw new ToolError(venue.name + ' has no practice copy. An owner or admin makes one on ' + PAGE + ', with Practice view.', 404)
  return copy
}

async function layoutOf(ctx, text) {
  const copy = await copyFor(ctx, text)
  // The record of what was done is kept where the person is: a practice copy's never names a live venue.
  remember(ctx, practiceNow() ? { id: copy.id, name: copy.name } : { id: copy.live_id, name: copy.live })
  const d = await callApi(ctx, 'GET', '/api/practice-location/' + copy.id + '/layout')
  return { copy, d }
}
const freeWords = d => (d.places.length ? 'New places for a till, kiosk or screen: ' + d.places.join(', ') + '. Link one of the venue\'s own to each on ' + PAGE + '.' : null)
const lostWords = d => (d.unlinked ? (d.unlinked === 1 ? '1 of its devices loses its place on the plan' : d.unlinked + ' of its devices lose their places on the plan') + ': there is none for it on the new one.' : null)

export const tools = [
  {
    name: 'practice_layout',
    activity: 'Compared a practice layout with the live one',
    title: 'A practice copy\'s layout against the live venue\'s',
    description:
      'What is different between the floor plan of a venue\'s practice copy and the live venue\'s own: things that are new, gone, ' +
      'moved or changed, rooms, walls and levels, and which places have no device yet. Also when the copy was last brought up to ' +
      'date. Read this before use_practice_layout, or to answer what was changed in practice.',
    input: z.object({ venue: Venue }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'view')
      const { copy, d } = await layoutOf(ctx, input.venue)
      return {
        live_venue: copy.live,
        practice_copy: copy.name,
        ...(copy.copied_at ? { last_brought_up_to_date: day(copy.copied_at) } : {}),
        practice_plan_saved: day(d.practice_saved_at),
        live_plan_saved: d.live_saved_at ? day(d.live_saved_at) : 'It has no floor plan of its own yet.',
        ...(d.same ? { same: 'The two layouts are the same.' } : { different_in_practice: d.lines }),
        ...(d.places.length ? { new_places_without_a_device: d.places } : {}),
      }
    },
  },

  {
    name: 'use_practice_layout',
    class: 'reversible',
    title: 'Use the practice layout at the live venue',
    description:
      'Makes the floor plan of a venue\'s practice copy the live venue\'s: its rooms, equipment, furniture and finishes, and where ' +
      'each till, kiosk and screen stands on it. Only when the person asks for that in so many words. It is the picture on the ' +
      'Live restaurant page: no till, screen or setting changes, and guests see nothing of it. The live plan before it is kept.',
    preconditions: ['Store tech at Manage.', 'The venue has a practice copy.'],
    input: z.object({ venue: Venue, seen: SeenPin }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const { copy, d } = await layoutOf(ctx, input.venue)
      if (d.same) throw new ToolError('The layout of ' + copy.name + ' is the same as ' + copy.live + '\'s: nothing to change.', 422)
      return {
        title: 'Use the practice layout at ' + copy.live + '?',
        lines: [...d.lines, freeWords(d), lostWords(d), 'The floor plan ' + copy.live + ' has now is kept as an earlier one.'].filter(Boolean),
        confirmLabel: 'Use it at ' + copy.live,
        pin: { seen: cardStamp([copy.id, d.live_version, d.practice_version]) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const { copy, d } = await layoutOf(ctx, input.venue)
      sameAsCard(input, cardStamp([copy.id, d.live_version, d.practice_version]), 'One of the two floor plans')
      if (d.same) throw new ToolError('The two layouts are the same: nothing to change.', 422)
      return audited(ctx, 'use_practice_layout', input, async () => {
        const done = await callApi(ctx, 'POST', '/api/practice-location/' + copy.id + '/layout', { body: { live_version: d.live_version, practice_version: d.practice_version } })
        return {
          venue: copy.live, changed: d.lines,
          message: [copy.live + ' has the practice layout now.', freeWords(d), lostWords(d)].filter(Boolean).join(' '),
          _undo: { practice_id: copy.id, version: done.version, kept: done.kept, before: done.before },
        }
      })
    },
    async inverse(ctx, undo) {
      await callApi(ctx, 'POST', '/api/practice-location/' + undo.practice_id + '/layout/undo', { body: { version: undo.version, kept: undo.kept, links: undo.before } })
      return { message: 'The live venue has its floor plan from before.' }
    },
  },
]

export const order = 124
export const sections = {
  scene: { label: 'The live restaurant: a practice copy\'s layout against the live one, and using it there', modules: ['pos_setup'] },
}
export const promptLines = [
  'Practice layouts: practice_layout (what is different in a practice copy\'s floor plan), use_practice_layout (makes it the ' +
    'live venue\'s, on a card with Undo).',
]
export const promptNotes = [
  'Practice copies: bringing one up to date goes from the live venue to its copy, on the Live restaurant page. The other way ' +
    'happens only when the person asks for it: never offer use_practice_layout as a way to bring a copy up to date.',
]
