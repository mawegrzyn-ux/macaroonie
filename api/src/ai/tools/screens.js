// src/ai/tools/screens.js
//
// What guests read on the signage screens, for Pepper, beside screens_status and
// reload_screen (site.js). The Digital signage page's own jobs at Use, for a shift lead:
//
//   show_screen_message   a message over everything now         POST /api/screens/messages     Undo
//   take_message_off      take one off, or all of them          DELETE /api/screens/messages/:id
//   change_screen_shows   a board, a picture or a playlist on   POST /api/screens/screens/show  Undo
//                         some screens, or nothing
//
// The words about a screen and a message are the page's (shared/signageWords.js).

import { z } from 'zod'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { SeenPin, cardStamp, sameAsCard, VenueText, audited, pickByName, plural, remember, tenantVenueList, venueFor } from './util.js'
import { MESSAGE_MAX, MESSAGE_TIMES, samePlace } from '../../../../shared/signage.js'
import { messageReach, messageWhere, placesUsed, screenNow } from '../../../../shared/signageWords.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const quoted = s => '"' + String(s).replace(/\s+/g, ' ').trim() + '"'
const loadScreens = async ctx => (await callApi(ctx, 'GET', '/api/screens/screens')).screens || []
const offline = s => screenNow(s).tone === 'late' || !s.last_seen_at

/** The places a person names, as the screens have them typed. */
function placesNamed(screens, names, where) {
  const used = placesUsed(screens)
  return names.map(n => used.find(p => samePlace(p, n)) ?? pickByName(used.map(p => ({ id: p, p })), n, x => x.p, 'place', 'No screen ' + where + ' has a place yet.').p)
}

/** Which screens a message would be on: { venues, places, screens }, or a refusal when there are none. */
async function messagePlan(ctx, input) {
  if (input.every_venue && (input.venue || input.places?.length)) throw new ToolError('At every venue it goes on every screen: leave out the venue and the places, or name one venue.', 422)
  const venues = input.every_venue ? await tenantVenueList(ctx) : [await venueFor(ctx, input.venue)]
  const at = (await loadScreens(ctx)).filter(s => venues.some(v => v.id === s.venue_id))
  const where = input.every_venue ? 'at any venue' : 'at ' + venues[0].name
  const places = input.places?.length ? placesNamed(at, input.places, where) : null
  const screens = at.filter(s => s.paired && (!places || places.some(p => samePlace(p, s.place))))
  if (venues.length === 1) remember(ctx, venues[0])
  if (!screens.length) throw new ToolError(!at.length ? 'There are no signage screens ' + where + '.' : places ? 'No linked screen hangs in ' + list(places) + '.' : 'No signage screen ' + where + ' is linked yet, so nobody would see it.', 422)
  return { venues, places, screens, where }
}

/** The messages on now, each with its venue and where it is, newest first. */
export async function messagesOn(ctx, venue = null) {
  const [rows, screens, venues] = await Promise.all([callApi(ctx, 'GET', '/api/screens/messages'), loadScreens(ctx), tenantVenueList(ctx)])
  const now = Date.now()
  return rows.filter(m => !venue || m.venue_id === venue.id).map(m => {
    const v = venues.find(x => x.id === m.venue_id)
    return {
      id: m.id, words: m.words, venue_id: m.venue_id, venue: v?.name ?? 'another venue', urgent: !!m.urgent,
      where: messageWhere(m, now, v?.timezone), reach: messageReach(m, screens.filter(s => s.venue_id === m.venue_id), now, rows.filter(x => x.venue_id === m.venue_id)),
      by: m.created_by || null,
    }
  })
}

const messageLine = m => quoted(m.words) + ' at ' + m.venue + '. ' + m.where

/** The messages to take off: those the card pinned, by their words, or all there are. */
async function offPlan(ctx, input) {
  const venue = input.venue ? await venueFor(ctx, input.venue) : null
  const on = await messagesOn(ctx, venue)
  if (input.ids) return on.filter(m => input.ids.includes(m.id))
  if (!on.length) throw new ToolError('No message is on the screens' + (venue ? ' at ' + venue.name : '') + ' now.', 404)
  const said = input.message?.toLowerCase()
  const hits = said ? on.filter(m => m.words.toLowerCase().includes(said)) : on
  if (!hits.length) throw new ToolError('No message on the screens says that. On now: ' + on.map(messageLine).join(' '), 404)
  if (hits.length > 1 && !input.all) throw new ToolError('More than one message is on: ' + hits.map(messageLine).join(' ') + ' Which one, or all of them?', 409)
  return hits
}

/** What some screens would show: { venue, screens, walls, pick }. pick null = nothing. */
async function showPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const at = (await loadScreens(ctx)).filter(s => s.venue_id === venue.id)
  if (!at.length) throw new ToolError('There are no signage screens at ' + venue.name + '.', 404)
  const ways = [input.screens?.length, input.place, input.every_screen].filter(Boolean).length
  if (ways !== 1 && at.length > 1) throw new ToolError('Which screens: name them, a place they hang in, or every_screen. At ' + venue.name + ': ' + at.map(s => s.name + (s.place ? ' (' + s.place + ')' : '')).join(', ') + '.', 422)
  const place = input.place ? placesNamed(at, [input.place], 'at ' + venue.name)[0] : null
  const asked = input.screens?.length
    ? [...new Map(input.screens.map(n => pickByName(at, n, s => s.name + ' ' + s.short_code, 'screen')).map(s => [s.id, s])).values()]
    : place ? at.filter(s => samePlace(s.place, place)) : at
  const screens = asked.filter(s => !s.wall), walls = asked.filter(s => s.wall)
  if (!screens.length) throw new ToolError(list(walls.map(s => s.name)) + (walls.length === 1 ? ' is' : ' are') + ' in a wall and shows what the wall does: change the wall on Digital signage.', 422)
  if (!!input.show === !!input.nothing) throw new ToolError('Say what to show (a board, a picture or a playlist by name), or nothing: true.', 422)
  let pick = null
  if (input.show) {
    const [boards, playlists] = await Promise.all([callApi(ctx, 'GET', '/api/screens/designs?media=true'), callApi(ctx, 'GET', '/api/screens/playlists')])
    const all = [
      ...boards.map(d => ({ id: d.id, name: d.name, venue_id: d.venue_id, kind: d.kind === 'media' ? 'picture' : 'board' })),
      ...playlists.map(p => ({ id: p.id, name: p.name, venue_id: p.venue_id, kind: 'playlist' })),
    ].filter(x => (!x.venue_id || x.venue_id === venue.id) && (!input.kind || x.kind === input.kind))
    const same = all.filter(x => x.name.trim().toLowerCase() === input.show.trim().toLowerCase())
    if (same.length > 1) throw new ToolError('There is more than one ' + quoted(input.show) + ': ' + same.map(x => 'a ' + x.kind).join(', ') + '. Which (kind)?', 409)
    pick = same[0] ?? pickByName(all, input.show, x => x.name, 'board, picture or playlist', 'There is nothing to show yet: make a board on Digital signage.')
  }
  const content = { design_id: pick && pick.kind !== 'playlist' ? pick.id : null, playlist_id: pick?.kind === 'playlist' ? pick.id : null }
  if (screens.every(s => (s.design_id ?? null) === content.design_id && (s.playlist_id ?? null) === content.playlist_id)) {
    throw new ToolError(list(screens.map(s => s.name)) + (screens.length === 1 ? ' shows' : ' show') + ' that already.', 422)
  }
  return { venue, screens, walls, pick, content }
}
const shows = s => (s.shows?.name ? s.shows.name + (s.shows.kind === 'playlist' ? ' (playlist)' : '') : 'nothing')
/** What a card showed, by id: a screen moved, another board of that name or a change made since, and Confirm does nothing. */
const showStamp = p => cardStamp([p.venue.id, p.screens.map(s => [s.id, s.design_id ?? null, s.playlist_id ?? null]), p.content])
const messageStamp = p => cardStamp([p.venues.map(v => v.id), p.places])
const showOn = (ctx, venueId, ids, content) => callApi(ctx, 'POST', '/api/screens/screens/show', { body: { venue_id: venueId, screen_ids: ids, ...content } })

export const order = 121
export const sections = {}
export const promptLines = [
  'Messages and boards on the signage screens: show_screen_message (words over what the screens show, for 15 minutes, an hour, the ' +
    'rest of today or until taken off), take_message_off, change_screen_shows (a board, a picture or a playlist on some screens). What is on ' +
    'now is screens_status.',
]
export const promptNotes = [
  'Signage messages: guests read them at once, so use the person\'s own words, short, and nothing about a guest or a colleague. ' +
    'A screen with no internet doesn\'t get one: never offer it for a fire, an accident or anything that has to reach everyone. ' +
    '"Until Sunday" or "from six" isn\'t possible: say how long it can stay and that someone takes it off.',
]

const Ids = z.array(z.string().uuid()).max(200).optional().describe('Leave out: the card fills it in')

export const tools = [
  {
    name: 'show_screen_message',
    section: 'website',
    modules: ['screens'],
    needs: 'use',
    class: 'reversible',
    title: 'Show a message on the screens',
    description:
      'Shows a message on the signage screens now, over what they show: "The kitchen closes at 21:30 tonight". Along the bottom ' +
      '(strip) or over the whole screen (full), urgent is white on red. On every screen at a venue, only in some places (where ' +
      'the screens hang: Window, Bar), or every_venue. It stays for 15 minutes, 60 (an hour), day (the rest of today) or off (until it is taken off).',
    input: z.object({
      message:     z.string().trim().min(1).max(MESSAGE_MAX).describe('The words, as guests read them'),
      venue:       VenueText,
      every_venue: z.boolean().optional(),
      places:      z.array(z.string().trim().min(1).max(60)).min(1).max(30).optional().describe('Only the screens hanging there'),
      look:        z.enum(['strip', 'full']).default('strip'),
      urgent:      z.boolean().default(false),
      lasts:       z.enum(MESSAGE_TIMES.map(t => t.key)).default('60'),
      seen:        SeenPin,
    }),
    confirm: true,
    editable: { message: { label: 'Message', kind: 'text' } },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'use')
      const p = await messagePlan(ctx, input)
      const quiet = p.screens.filter(offline)
      const n = plural(p.screens.length, 'screen')
      return {
        title: 'Show this on the screens?',
        lines: [
          quoted(input.message),
          p.places ? 'On the screens in ' + list(p.places) + ' at ' + p.venues[0].name + ' (' + n + ')' : 'On every screen ' + (input.every_venue ? (p.venues.length === 2 ? 'at both venues' : 'at all ' + plural(p.venues.length, 'venue')) : p.where) + ' (' + n + ')',
          (input.look === 'full' ? 'Over the whole screen' : 'Along the bottom') + (input.urgent ? ', urgent: white on red' : ''),
          'For: ' + MESSAGE_TIMES.find(t => t.key === input.lasts).label.toLowerCase(),
        ],
        ...(quiet.length ? { warningTitle: 'Not every screen gets it', warnings: [list(quiet.slice(0, 5).map(s => s.name)) + (quiet.length > 5 ? ' and ' + (quiet.length - 5) + ' more' : '') + (quiet.length === 1 ? ' is' : ' are') + ' offline and won\'t show it until back.'] } : {}),
        confirmLabel: 'Show it now', pin: { seen: messageStamp(p) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'use')
      return audited(ctx, 'show_screen_message', input, async () => {
        const p = await messagePlan(ctx, input)
        sameAsCard(input, messageStamp(p), 'Where the message goes')
        const rows = await callApi(ctx, 'POST', '/api/screens/messages', {
          body: { venue_ids: p.venues.map(v => v.id), words: input.message, look: input.look, urgent: input.urgent, places: p.places, lasts: input.lasts },
        })
        return {
          message: 'It is on its way to ' + plural(p.screens.length, 'screen') + '.',
          until: messageWhere(rows[0], Date.now(), p.venues[0].timezone), _undo: { ids: rows.map(r => r.id) },
        }
      })
    },
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'screens', 'use')
      for (const id of undo.ids) await callApi(ctx, 'DELETE', '/api/screens/messages/' + id)
      return { message: 'The message is off the screens.' }
    },
  },

  {
    name: 'take_message_off',
    section: 'website',
    modules: ['screens'],
    needs: 'use',
    class: 'reversible',
    title: 'Take a message off the screens',
    description:
      'Takes a message off the signage screens: by some of its words when several are on, or all: true for every one (at the venue ' +
      'named, or everywhere). The screens go back to what they show.',
    input: z.object({
      venue:   VenueText,
      message: z.string().trim().min(1).max(MESSAGE_MAX).optional().describe('Some of its words'),
      all:     z.boolean().optional(),
      ids:     Ids,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'use')
      const off = await offPlan(ctx, input)
      return {
        title: off.length === 1 ? 'Take this off the screens?' : 'Take these ' + off.length + ' off the screens?',
        lines: off.map(m => messageLine(m) + ' ' + m.reach),
        confirmLabel: 'Take ' + (off.length === 1 ? 'it' : 'them') + ' off',
        pin: { ids: off.map(m => m.id) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'use')
      return audited(ctx, 'take_message_off', input, async () => {
        const off = await offPlan(ctx, input)
        // All at one venue: the change is that venue's in Done by Pepper, named or not.
        if (off.length && off.every(m => m.venue_id === off[0].venue_id)) remember(ctx, { id: off[0].venue_id, name: off[0].venue })
        for (const m of off) await callApi(ctx, 'DELETE', '/api/screens/messages/' + m.id)
        return { taken_off: off.map(m => m.words), message: off.length ? 'Off the screens.' : 'It was off already.' }
      })
    },
  },

  {
    name: 'change_screen_shows',
    section: 'website',
    modules: ['screens'],
    needs: 'use',
    class: 'reversible',
    title: 'Change what a screen shows',
    description:
      'Puts a board, a picture or video, or a playlist on signage screens at a venue: the screens by name, those in a place (Window), or ' +
      'every_screen. nothing: true takes off what they show: guests then see the screen\'s name and a note to pick something, not a dark screen. A screen in a wall shows what the wall does and is left as it is.',
    input: z.object({
      venue:        VenueText,
      screens:      z.array(z.string().trim().min(1).max(100)).min(1).max(50).optional().describe('Screen names or codes (S1)'),
      place:        z.string().trim().min(1).max(60).optional(),
      every_screen: z.boolean().optional(),
      show:         z.string().trim().min(1).max(200).optional().describe('The board, picture or playlist by name'),
      kind:         z.enum(['board', 'picture', 'playlist']).optional().describe('Only when two share the name'),
      nothing:      z.boolean().optional(),
      seen:         SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'use')
      const p = await showPlan(ctx, input)
      return {
        title: p.pick ? 'Show ' + p.pick.name + ' on ' + (p.screens.length === 1 ? p.screens[0].name : plural(p.screens.length, 'screen')) + '?' : 'Show nothing on ' + (p.screens.length === 1 ? p.screens[0].name : plural(p.screens.length, 'screen')) + '?',
        lines: [p.venue.name + ': ' + list(p.screens.map(s => s.name)), ...(p.pick ? ['A ' + p.pick.kind] : ['Guests then see the screen\'s name and a note to pick something, not a dark screen'])],
        before: p.screens.slice(0, 10).map(s => s.name + ': ' + shows(s)),
        after: p.screens.slice(0, 10).map(s => s.name + ': ' + (p.pick ? p.pick.name : 'nothing')),
        ...(p.walls.length || p.screens.some(offline) ? {
          warningTitle: 'Not every screen',
          warnings: [
            ...(p.walls.length ? [list(p.walls.map(s => s.name)) + (p.walls.length === 1 ? ' is' : ' are') + ' in a wall, so left as they are.'] : []),
            ...(p.screens.some(offline) ? [list(p.screens.filter(offline).map(s => s.name)) + (p.screens.filter(offline).length === 1 ? ' is' : ' are') + ' offline and won\'t change until back.'] : []),
          ],
        } : {}),
        confirmLabel: 'Change ' + (p.screens.length === 1 ? 'it' : 'them'), pin: { seen: showStamp(p) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'screens', 'use')
      return audited(ctx, 'change_screen_shows', input, async () => {
        const p = await showPlan(ctx, input)
        sameAsCard(input, showStamp(p), 'The screens or what there is to show')
        const out = await showOn(ctx, p.venue.id, p.screens.map(s => s.id), p.content)
        return {
          changed: p.screens.map(s => s.name), shows: p.pick?.name ?? 'nothing', message: plural(out.changed, 'screen') + ' changed.',
          _undo: { venue_id: p.venue.id, set: p.content, was: p.screens.map(s => ({ id: s.id, design_id: s.design_id ?? null, playlist_id: s.playlist_id ?? null })) },
        }
      })
    },
    // Undo: each screen gets back what it had, unless someone has changed one since.
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'screens', 'use')
      const now = new Map((await loadScreens(ctx)).map(s => [s.id, s]))
      const showing = (w, c) => { const s = now.get(w.id); return s && !s.wall && (s.design_id ?? null) === c.design_id && (s.playlist_id ?? null) === c.playlist_id }
      // One that is back already (an Undo cut short) doesn't stop the rest.
      if (!undo.was.every(w => showing(w, undo.set) || showing(w, w))) throw new ToolError('What they show has been changed since, so nothing was put back.', 409)
      // What they showed has to be there still, all of it, before the first one is put back.
      const [boards, playlists] = await Promise.all([callApi(ctx, 'GET', '/api/screens/designs?media=true'), callApi(ctx, 'GET', '/api/screens/playlists')])
      const there = (list, id) => !id || list.some(x => x.id === id && (!x.venue_id || x.venue_id === undo.venue_id))
      const lost = undo.was.filter(w => !there(boards, w.design_id) || !there(playlists, w.playlist_id))
      if (lost.length) throw new ToolError('What ' + list(lost.map(w => now.get(w.id).name)) + ' showed has been deleted since, so nothing was put back: pick what to show on Digital signage.', 409)
      const groups = new Map()
      for (const w of undo.was) { const k = w.design_id + ':' + w.playlist_id; groups.set(k, { ...w, ids: [...(groups.get(k)?.ids ?? []), w.id] }) }
      for (const g of groups.values()) await showOn(ctx, undo.venue_id, g.ids, { design_id: g.design_id, playlist_id: g.playlist_id })
      return { message: plural(undo.was.length, 'screen') + ' back to what ' + (undo.was.length === 1 ? 'it' : 'they') + ' showed.' }
    },
  },
]
