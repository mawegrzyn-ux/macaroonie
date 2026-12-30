// Digital signage: a board, a playlist of it, a wall, a screen waiting to be linked, a
// picture, a venue's own board and playlist, and a message that is over.
import { ok } from '../app.mjs'

export const order = 180

export const kinds = { designId: ['screen_designs'], messageId: ['screen_messages'] }

export async function fill(ctx) {
  const { V, mark, step, post, put } = ctx
  const design = await step('screen design', () => post('/api/screens/designs', { name: mark + ' Board' }))
  const playlist = await step('screen playlist', () => post('/api/screens/playlists', { name: mark + ' Day' }))
  if (playlist && design) await step('playlist boards', () => put(`/api/screens/playlists/${playlist.id}`, { name: mark + ' Day', items: [{ design_id: design.id, duration_secs: 10 }] }))
  await step('screen wall', () => post('/api/screens/walls', { venue_id: V, name: mark + ' Wall', cols: 2, rows: 1 }))
  await step('screen with no device yet', () => post('/api/screens/screens', { venue_id: V, name: mark + ' Later', design_id: design?.id }))
  await step('screen picture', () => post('/api/screens/designs/media', { name: mark + ' Poster', url: '/uploads/' + encodeURIComponent(mark) + '.jpg', width: 1920, height: 1080 }))
  const own = await step('venue\'s own board', () => post('/api/screens/designs', { name: mark + ' Own', venue_id: V }))
  const list = await step('venue\'s own playlist', () => post('/api/screens/playlists', { name: mark + ' Own day', venue_id: V }))
  if (own && list) await step('own playlist boards', () => put(`/api/screens/playlists/${list.id}`, { name: mark + ' Own day', in_turn: true, items: [{ design_id: own.id }] }))
  const sent = await step('screen message', () => post('/api/screens/messages', { venue_ids: [V], words: mark + ' message', lasts: '15' }))
  if (sent?.[0]) await step('screen message off', () => ok(ctx.c.delete('/api/screens/messages/' + sent[0].id)))
}
