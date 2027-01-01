// src/ai/tools/devices.js
//
// Is everything working? The Device status page for Pepper, read only.
//
//   devices_status   a venue's tills, kitchen screens, kiosks, customer
//                    displays, hub, printers, card machines and signage
//                    screens: what needs a look and what to do about it, or a
//                    line for each venue          pos_setup or screens, view
//
// Read from the page's own route (GET /api/tech-board/venues/:id) and said in
// its own words (shared/techBoard.js, shared/deviceWords.js), with the
// platform's light. The route leaves out what the person may not see: devices
// with no Store tech, signage screens with no Digital signage.

import { z } from 'zod'
import { ToolError, callApi, levelAtLeast, isStaff, staffPermissionLevels } from '../context.js'
import { VenueText, pickByName, tenantVenueList, venueFor } from './util.js'
import { TECH_KIND, techModel, techTiles } from '../../../../shared/techBoard.js'
import { boardSentence, tileFacts, tileNeeds, tileSays } from '../../../../shared/deviceWords.js'

export const order = 62

export const sections = {
  devices: { label: 'Store tech: whether the tills, printers, screens and other devices are working', modules: ['pos_setup', 'screens'] },
}

export const promptLines = [
  'Devices: devices_status (is everything working at a venue, or at every venue: tills, kitchen screens, kiosks, displays, the hub, ' +
    'printers, card machines and signage screens, what needs a look and what to do about it).',
]
export const promptNotes = [
  'Devices: "is everything working?", "is the kitchen printer out of paper?" and "why isn\'t it printing?" are devices_status, read again ' +
    'each time it is asked, never answered from what was said before. Say what needs a look and what to do about it in its words; you can\'t ' +
    'switch a device on, link one or print a ticket again: that is on its page.',
]

const MAX_VENUES = 20

/** One venue's board as the page works it out. */
async function venueBoard(ctx, venue, light) {
  const board = await callApi(ctx, 'GET', '/api/tech-board/venues/' + venue.id)
  const now = Date.now()
  return { can: board.can, now, model: techModel(techTiles(board, { now }), { light }) }
}
const needsLook = (model, now) => model.attention.map(t => {
  const n = tileNeeds(t, now)
  return { device: t.name, problem: n.does, what_to_do: n.todo }
})

export const tools = [
  {
    name: 'devices_status',
    title: 'Are the devices working',
    activity: 'Looked at the devices',
    readOnly: true,
    description:
      'Whether a venue\'s devices are working now: tills, kitchen screens, kiosks, customer displays, the venue hub, printers (out of paper, ' +
      'cover open, not answering, tickets that didn\'t print), card machines and signage screens, with what is wrong and what to do about ' +
      'each, and whether Macaroonie itself is up. Name one venue for every device there; leave it out for a line about each venue. device ' +
      'gives one in full: when it was last seen, its last activity, its tickets waiting and failed, its version.',
    input: z.object({ venue: VenueText, device: z.string().trim().min(1).max(100).optional().describe('One device by name, at the venue named') }),
    async run(ctx, input) {
      if (!isStaff(ctx)) throw new ToolError('Not available here', 403)
      const levels = await staffPermissionLevels(ctx, ['pos_setup', 'screens'])
      if (!Object.values(levels).some(l => levelAtLeast(l, 'view'))) {
        throw new ToolError('You don\'t have permission to see the devices. Ask an owner or admin.', 403)
      }
      const light = await callApi(ctx, 'GET', '/api/status/light').catch(() => null)
      const left = can => (can.kit ? (can.screens ? null : 'Signage screens are left out: that needs Digital signage.')
        : 'Only signage screens: the rest needs Store tech.')
      const venues = input.venue || input.device ? [await venueFor(ctx, input.venue)] : await tenantVenueList(ctx)
      if (!venues.length) throw new ToolError('There are no venues yet.', 404)
      if (venues.length === 1) {
        const { model, can, now } = await venueBoard(ctx, venues[0], light)
        const note = left(can)
        if (input.device) {
          const t = pickByName(model.tiles, input.device, x => x.name, 'device', 'No devices are set up at ' + venues[0].name + ' yet.')
          const n = tileNeeds(t, now)
          return {
            venue: venues[0].name, device: t.name, kind: TECH_KIND[t.kind].one, state: tileSays(t, now), ...(n ? { what_to_do: n.todo } : {}),
            ...Object.fromEntries(tileFacts(t, now).map(f => [f.label.toLowerCase().replace(/ /g, '_'), f.value])),
          }
        }
        return {
          venue: venues[0].name, answer: boardSentence(model, now),
          needs_a_look: needsLook(model, now),
          devices: Object.fromEntries(model.groups.map(g => [g.label, g.tiles.map(t => t.name + ': ' + tileSays(t, now))])),
          ...(note ? { note } : {}),
        }
      }
      const out = []
      let note = null
      for (const v of venues.slice(0, MAX_VENUES)) {
        const { model, can, now } = await venueBoard(ctx, v, light)
        note = left(can)
        out.push({ venue: v.name, answer: boardSentence(model, now), ...(model.attention.length ? { needs_a_look: needsLook(model, now) } : {}) })
      }
      return {
        venues: out, ...(note ? { note } : {}),
        ...(venues.length > MAX_VENUES ? { more: 'These are ' + MAX_VENUES + ' of ' + venues.length + ' venues: name one of the others.' } : {}),
      }
    },
  },
]
