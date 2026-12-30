// src/routes/screens.js
//
// Signage screens admin API, /api/screens (migration 166, module `screens`):
// reads need view, changes need manage.
//
//   GET    /screens                    { screens (online state, what they show), player_url }
//   POST   /screens                    { name, venue_id, ... } a screen with no device yet: it
//                                      waits to be linked (claim with its screen_id)
//   POST   /screens/claim              { code, name, venue_id, ..., screen_id? } pair the
//                                      screen showing `code` (a new screen, or a new
//                                      device for an existing one)
//   PATCH  /screens/reorder            { ids }
//   PATCH  /screens/:id                { name, venue_id, width, height, rotation, fit,
//                                        design_id | playlist_id }
//   DELETE /screens/:id                (the device goes back to showing a code)
//   POST   /screens/:id/identify       name and number on the screen for 20 s (view)
//   POST   /screens/:id/reload         the screen reloads the player
//   GET    /designs                    boards, with what uses each
//   POST   /designs                    { name, width, height, copy_from? }
//   GET    /designs/:id
//   PUT    /designs/:id                { name, width, height, layout }
//   DELETE /designs/:id
//   GET    /playlists                  with their items
//   POST   /playlists                  { name }
//   PUT    /playlists/:id              { name, items: [{ design_id, duration_secs, schedule,
//                                        transition, transition_ms }] }
//   DELETE /playlists/:id
//   GET    /walls                      walls (migration 167) with their screens' places
//   POST   /walls                      { name, venue_id, cols, rows, gap, design_id | playlist_id }
//   PUT    /walls/:id                  the same plus places: [{ col, row, screen_id }] (the whole list)
//   DELETE /walls/:id                  (its screens go back to their own boards)
//   GET    /menu-data?version=&venue_id=   menus, tags and sold out for the designer
//
// A board's Store status blocks are stamped as it is saved (shared/screenLayout.js
// stampTechBlocks()): whether they may show the venue's kit, from whether the
// person saving has Store tech view (GET /screen-api/tech honours it).
//
// Every change that a screen shows is announced to the tenant's screens
// ('screens-t:<tenant>' or 'screen:<id>'); they fetch their config again.

import { z } from 'zod'
import { sql, withTenant } from '../config/db.js'
import { requireAuth, requirePermission, permissionLevels } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from '../middleware/error.js'
import { broadcast } from '../config/ws.js'
import { sha256, normaliseScreenCode, forgetScreen } from '../services/screenAuth.js'
import { addScreen, checkContent, designerData, mediaBoard, tidyMedia, tenantRoom, screenRoom } from '../services/screenSvc.js'
import { endOfDay, messagesNow, playsOf } from '../services/signageSvc.js'
import { screensOrigin } from '../services/platformHost.js'
import { normalizeBoard, stampTechBlocks, MIN_SIZE, MAX_SIZE, TRANSITION_KEYS, DEFAULT_TRANSITION_MS } from '../../../shared/screenLayout.js'
import { emptyBlocks, samePlace, MESSAGE_MAX, MESSAGE_TIMES, PLACE_MAX } from '../../../shared/signage.js'
import { webLink } from '../../../shared/links.js'
import { SCREEN_ONLINE_MS } from '../../../shared/techBoard.js'

const PERM = {
  view:   [requirePermission('screens', 'view')],
  // Everyday work: a message on the screens, and what a screen shows.
  use:    [requirePermission('screens', 'use')],
  manage: [requirePermission('screens', 'manage')],
}

const UUID = z.string().uuid()
export const SIZE = z.number().int().min(MIN_SIZE).max(MAX_SIZE)
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const ONLINE_MS = SCREEN_ONLINE_MS   // shared/techBoard.js
export const MAX_LAYOUT_BYTES = 500_000

/** Can the person saving a board see the venue's kit (Store tech view, as the Tech board asks)? */
async function canSeeKit(req) {
  const levels = await permissionLevels(req, ['pos_setup'])
  return permissionAtLeast(levels.pos_setup, 'view')
}

const Schedule = z.object({
  from: DATE.nullable().optional(),
  until: DATE.nullable().optional(),
  times: z.array(z.object({
    days: z.array(z.number().int().min(0).max(6)).max(7),
    start: HHMM,
    end: HHMM,
  })).max(20).optional(),
}).nullable().optional()

function scheduleProblem(s) {
  if (!s) return null
  if (s.from && s.until && s.until < s.from) return 'The end date is before the start date'
  for (const t of s.times || []) {
    if (!t.days.length) return 'Pick at least one day for each time'
    if (t.end === t.start) return 'A time must end after it starts'
  }
  return null
}

function cleanSchedule(s) {
  if (!s) return null
  const out = { from: s.from || null, until: s.until || null, times: (s.times || []).map(t => ({ days: [...new Set(t.days)].sort(), start: t.start, end: t.end })) }
  return out.from || out.until || out.times.length ? out : null
}

function tell(room, message) {
  try { broadcast(room, message) } catch { /* no socket server */ }
}

async function ownVenue(tx, tenantId, venueId) {
  const [v] = await tx`SELECT id, name FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  if (!v) throw httpError(422, 'Pick one of your venues')
  return v
}

const venueRoom = id => 'screens:' + id
const Place = z.string().trim().max(PLACE_MAX).nullable().transform(p => p || null)

/** The venue a new board or playlist is for (null: every venue's), checked. */
async function ownerVenue(tx, tenantId, venueId) {
  return venueId ? (await ownVenue(tx, tenantId, venueId)).id : null
}

/** One that isn't there, or that is every venue's and the person has only some. */
async function notDeleted(tx, table, id, tenantId, what) {
  const [row] = await tx`SELECT 1 FROM ${tx(table)} WHERE id = ${id} AND tenant_id = ${tenantId}`
  throw row ? httpError(403, 'Every venue shares this ' + what + ', so only someone with every venue can delete it', { code: 'venue_limit' }) : httpError(404, what[0].toUpperCase() + what.slice(1) + ' not found')
}

/** Refuses boards that aren't the group's, or that a venue's list (or every venue's: null) can't hold. */
async function checkBoards(tx, tenantId, ids, venueId) {
  const all = [...new Set(ids.filter(Boolean))]
  if (!all.length) return
  const found = await tx`SELECT name, venue_id FROM screen_designs WHERE tenant_id = ${tenantId} AND id = ANY(${all}::uuid[])`
  if (found.length !== all.length) throw httpError(422, 'A board in the list doesn\'t exist')
  const other = found.find(d => d.venue_id && d.venue_id !== venueId)
  if (other) throw httpError(422, other.name + ' is one venue\'s own' + (venueId ? '' : ', so a playlist every venue shares can\'t hold it'))
}

function showsOf(row, names) {
  const board = names.designs.get(row.design_id)
  return row.playlist_id ? { kind: 'playlist', name: names.playlists.get(row.playlist_id) || null }
    : row.design_id ? { kind: board?.kind !== 'media' ? 'board' : board.video ? 'video' : 'picture', name: board?.name || null } : null
}

function screenView(s, names) {
  const online = !!s.last_seen_at && Date.now() - new Date(s.last_seen_at).getTime() < ONLINE_MS
  const wall = s.wall_id ? names.walls.get(s.wall_id) : null
  return {
    id: s.id, name: s.name, short_code: s.short_code, venue_id: s.venue_id, venue_name: s.venue_name,
    width: s.width, height: s.height, rotation: s.rotation, fit: s.fit,
    design_id: s.design_id, playlist_id: s.playlist_id,
    // In a wall, the wall's boards show (its own design / playlist wait).
    wall: wall ? { id: wall.id, name: wall.name, cols: wall.cols, rows: wall.rows, gap: wall.gap, col: s.wall_col, row: s.wall_row, design_id: wall.design_id, playlist_id: wall.playlist_id } : null,
    shows: wall ? showsOf(wall, names) : showsOf(s, names),
    paired: !!s.secret_hash, paired_at: s.paired_at, last_seen_at: s.last_seen_at, online,
    app_version: s.app_version, device_info: s.device_info || {}, status: s.status || {},
    sort_order: s.sort_order, place: s.place,
  }
}

async function loadNames(tx, tenantId) {
  const [designs, playlists, walls] = await Promise.all([
    tx`SELECT id, name, kind, kind = 'media' AND layout #>> '{blocks,0,type}' = 'video' AS video FROM screen_designs WHERE tenant_id = ${tenantId}`,
    tx`SELECT id, name FROM screen_playlists WHERE tenant_id = ${tenantId}`,
    tx`SELECT id, name, cols, rows, gap, design_id, playlist_id FROM screen_walls WHERE tenant_id = ${tenantId}`,
  ])
  return {
    designs: new Map(designs.map(d => [d.id, d])),
    playlists: new Map(playlists.map(p => [p.id, p.name])),
    walls: new Map(walls.map(w => [w.id, w])),
  }
}

export async function loadScreens(tx, tenantId) {
  const [rows, names] = await Promise.all([
    tx`SELECT s.*, v.name AS venue_name FROM screens s
         JOIN venues v ON v.id = s.venue_id AND v.tenant_id = s.tenant_id
        WHERE s.tenant_id = ${tenantId}
        ORDER BY s.sort_order, s.created_at`,
    loadNames(tx, tenantId),
  ])
  return rows.map(s => screenView(s, names))
}

async function loadWalls(tx, tenantId, id = null) {
  const [walls, screens, names] = await Promise.all([
    tx`SELECT w.*, v.name AS venue_name FROM screen_walls w
         JOIN venues v ON v.id = w.venue_id AND v.tenant_id = w.tenant_id
        WHERE w.tenant_id = ${tenantId} ${id ? tx`AND w.id = ${id}` : tx``}
        ORDER BY w.sort_order, w.created_at`,
    tx`SELECT id, name, short_code, width, height, wall_id, wall_col, wall_row, last_seen_at FROM screens
        WHERE tenant_id = ${tenantId} AND wall_id IS NOT NULL`,
    loadNames(tx, tenantId),
  ])
  return walls.map(w => ({
    id: w.id, name: w.name, venue_id: w.venue_id, venue_name: w.venue_name,
    cols: w.cols, rows: w.rows, gap: w.gap, design_id: w.design_id, playlist_id: w.playlist_id,
    shows: showsOf(w, names), updated_at: w.updated_at,
    places: screens.filter(s => s.wall_id === w.id && s.wall_col < w.cols && s.wall_row < w.rows).map(s => ({
      col: s.wall_col, row: s.wall_row, screen_id: s.id, name: s.name, short_code: s.short_code,
      width: s.width, height: s.height,
      online: !!s.last_seen_at && Date.now() - new Date(s.last_seen_at).getTime() < ONLINE_MS,
    })),
  }))
}

const WallBody = z.object({
  name: z.string().trim().min(1).max(80),
  venue_id: UUID,
  cols: z.number().int().min(1).max(6),
  rows: z.number().int().min(1).max(6),
  gap: z.number().int().min(0).max(400).default(0),
  design_id: UUID.nullable().optional(),
  playlist_id: UUID.nullable().optional(),
})

export const LayoutBody = z.record(z.any())

/** What a new screen can be given, with a device or without one yet. */
const NewScreen = {
  width: SIZE.optional(), height: SIZE.optional(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
  design_id: UUID.nullable().optional(),
  playlist_id: UUID.nullable().optional(),
  place: Place.optional(),
}

export default async function screensRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── Screens ──────────────────────────────────────────────────────

  app.get('/screens', { preHandler: PERM.view }, async req => ({
    screens: await withTenant(req.tenantId, tx => loadScreens(tx, req.tenantId)),
    player_url: screensOrigin(),
  }))

  // A screen added before there is one to link: it has its name and boards, and no secret.
  app.post('/screens', { preHandler: PERM.manage }, async req => {
    const b = z.object({ name: z.string().trim().min(1).max(80), venue_id: UUID, ...NewScreen }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, b.venue_id)
      const { id } = await addScreen(tx, req.tenantId, b)
      return (await loadScreens(tx, req.tenantId)).find(s => s.id === id)
    })
  })

  app.post('/screens/claim', { preHandler: PERM.manage, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async req => {
    const b = z.object({
      code: z.string().min(4).max(20),
      screen_id: UUID.nullable().optional(),       // a new device for this screen
      name: z.string().trim().min(1).max(80).optional(),
      venue_id: UUID.optional(),
      ...NewScreen,
    }).parse(req.body)
    const codeHash = sha256(normaliseScreenCode(b.code))
    const screen = await withTenant(req.tenantId, async tx => {
      // Pairings have no tenant until claimed; lock this one.
      const [p] = await tx`
        SELECT id, secret_hash, device_info, expires_at, screen_id FROM screen_pairings
         WHERE code_hash = ${codeHash} FOR UPDATE`
      if (!p || p.screen_id || new Date(p.expires_at) <= new Date()) {
        throw httpError(422, 'That code isn\'t right or has run out: check the screen shows the same code')
      }
      const info = p.device_info || {}
      let row
      if (b.screen_id) {
        ;[row] = await tx`
          UPDATE screens SET secret_hash = ${p.secret_hash}, paired_at = now(), last_seen_at = NULL,
                 device_info = ${tx.json(info)}, status = '{}'::jsonb, app_version = ${info.app_version || null}
           WHERE id = ${b.screen_id} AND tenant_id = ${req.tenantId}
           RETURNING id`
        if (!row) throw httpError(404, 'Screen not found')
      } else {
        if (!b.name || !b.venue_id) throw httpError(422, 'Give the screen a name and a venue')
        await ownVenue(tx, req.tenantId, b.venue_id)
        // The device's own size, the right way round, unless one was typed.
        const devW = Math.round((info.width || 0) * (info.dpr || 1))
        const devH = Math.round((info.height || 0) * (info.dpr || 1))
        const ok = n => n >= MIN_SIZE && n <= MAX_SIZE
        const width = b.width ?? (ok(devW) ? devW : 1920)
        const height = b.height ?? (ok(devH) ? devH : 1080)
        row = await addScreen(tx, req.tenantId, { ...b, width, height, secret_hash: p.secret_hash, device_info: info })
      }
      await tx`UPDATE screen_pairings SET claimed_at = now(), screen_id = ${row.id}, tenant_id = ${req.tenantId} WHERE id = ${p.id}`
      const all = await loadScreens(tx, req.tenantId)
      return all.find(s => s.id === row.id)
    })
    forgetScreen(screen.id)
    // A replaced device finds its secret no longer works and shows a code.
    tell(screenRoom(screen.id), { type: 'screens.changed' })
    return screen
  })

  app.patch('/screens/reorder', { preHandler: PERM.manage }, async req => {
    const { ids } = z.object({ ids: z.array(UUID).max(500) }).parse(req.body)
    await withTenant(req.tenantId, async tx => {
      for (const [i, id] of ids.entries()) {
        await tx`UPDATE screens SET sort_order = ${i} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      }
    })
    return { ok: true }
  })

  app.patch('/screens/:id', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    const b = z.object({
      name: z.string().trim().min(1).max(80).optional(),
      venue_id: UUID.optional(),
      place: Place.optional(),
      width: SIZE.optional(), height: SIZE.optional(),
      rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
      fit: z.enum(['contain', 'cover', 'stretch']).optional(),
      design_id: UUID.nullable().optional(),
      playlist_id: UUID.nullable().optional(),
    }).parse(req.body)
    const screen = await withTenant(req.tenantId, async tx => {
      const [cur] = await tx`SELECT id, venue_id, design_id, playlist_id FROM screens WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      if (!cur) throw httpError(404, 'Screen not found')
      if (b.venue_id) await ownVenue(tx, req.tenantId, b.venue_id)
      // Showing a board clears the playlist and the other way round.
      let content = null
      if (b.design_id && b.playlist_id) throw httpError(422, 'Pick a board or a playlist, not both')
      if ('design_id' in b || 'playlist_id' in b) {
        content = { design_id: cur.design_id, playlist_id: cur.playlist_id }
        if ('design_id' in b) { content.design_id = b.design_id ?? null; if (b.design_id) content.playlist_id = null }
        if ('playlist_id' in b) { content.playlist_id = b.playlist_id ?? null; if (b.playlist_id) content.design_id = null }
        await checkContent(tx, req.tenantId, content, b.venue_id || cur.venue_id)
      }
      const { design_id: _d, playlist_id: _p, ...patch } = b
      const fields = Object.keys(patch).filter(k => patch[k] !== undefined)
      if (fields.length) await tx`UPDATE screens SET ${tx(patch, ...fields)} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      if (content) {
        await tx`UPDATE screens SET design_id = ${content.design_id}, playlist_id = ${content.playlist_id}
                  WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      }
      // What was the old venue's own stays there.
      if (b.venue_id && b.venue_id !== cur.venue_id && !content) {
        await tx`UPDATE screens s SET
                   design_id = (SELECT d.id FROM screen_designs d WHERE d.id = s.design_id AND (d.venue_id IS NULL OR d.venue_id = s.venue_id)),
                   playlist_id = (SELECT p.id FROM screen_playlists p WHERE p.id = s.playlist_id AND (p.venue_id IS NULL OR p.venue_id = s.venue_id))
                  WHERE s.id = ${id} AND s.tenant_id = ${req.tenantId}`
      }
      // A wall is one venue's: moving the screen to another venue takes it out.
      if (b.venue_id) {
        await tx`UPDATE screens SET wall_id = NULL, wall_col = NULL, wall_row = NULL
                  WHERE id = ${id} AND tenant_id = ${req.tenantId} AND wall_id IS NOT NULL
                    AND wall_id NOT IN (SELECT w.id FROM screen_walls w WHERE w.tenant_id = ${req.tenantId} AND w.venue_id = ${b.venue_id})`
      }
      return (await loadScreens(tx, req.tenantId)).find(s => s.id === id)
    })
    tell(screenRoom(id), { type: 'screens.changed' })
    return screen
  })

  app.delete('/screens/:id', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    const [row] = await withTenant(req.tenantId, tx =>
      tx`DELETE FROM screens WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id`)
    if (!row) throw httpError(404, 'Screen not found')
    forgetScreen(id)
    tell(screenRoom(id), { type: 'screen.removed' })
    return { ok: true }
  })

  // What some screens show, all at once: those named, or every one in a place (or at the
  // venue). One in a wall shows what the wall does, so it is left as it is and counted.
  app.post('/screens/show', { preHandler: PERM.use }, async req => {
    const b = z.object({
      venue_id: UUID,
      place: Place.optional(),
      screen_ids: z.array(UUID).min(1).max(500).optional(),
      design_id: UUID.nullable().default(null),
      playlist_id: UUID.nullable().default(null),
    }).parse(req.body)
    const out = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, b.venue_id)
      await checkContent(tx, req.tenantId, b, b.venue_id)
      const at = await tx`SELECT id, place, wall_id FROM screens WHERE tenant_id = ${req.tenantId} AND venue_id = ${b.venue_id} ORDER BY sort_order, id`
      const asked = at.filter(s => (b.screen_ids ? b.screen_ids.includes(s.id) : !b.place || samePlace(s.place, b.place)))
      if (!asked.length || (b.screen_ids && asked.length !== new Set(b.screen_ids).size)) throw httpError(422, 'A screen isn\'t at this venue any more')
      const ids = asked.filter(s => !s.wall_id).map(s => s.id)
      if (ids.length) {
        await tx`UPDATE screens SET design_id = ${b.design_id}, playlist_id = ${b.playlist_id}
                  WHERE tenant_id = ${req.tenantId} AND id = ANY(${ids}::uuid[])`
      }
      return { ids, in_walls: asked.length - ids.length }
    })
    for (const id of out.ids) tell(screenRoom(id), { type: 'screens.changed' })
    return { changed: out.ids.length, in_walls: out.in_walls }
  })

  /** What it showed, as it counted it itself. */
  app.get('/screens/:id/plays', { preHandler: PERM.view }, async req => {
    const id = UUID.parse(req.params.id)
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(92).default(7) }).parse(req.query)
    return withTenant(req.tenantId, async tx => {
      const [s] = await tx`SELECT id FROM screens WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      if (!s) throw httpError(404, 'Screen not found')
      return playsOf(tx, req.tenantId, id, days)
    })
  })

  // ── Messages over everything ─────────────────────────────────────

  app.get('/messages', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => messagesNow(tx, req.tenantId)))

  app.post('/messages', { preHandler: PERM.use }, async req => {
    const b = z.object({
      venue_ids: z.array(UUID).min(1).max(500),
      words: z.string().trim().min(1).max(MESSAGE_MAX),
      look: z.enum(['strip', 'full']).default('strip'),
      urgent: z.boolean().default(false),
      places: z.array(z.string().trim().min(1).max(PLACE_MAX)).max(30).nullable().default(null),
      lasts: z.enum(MESSAGE_TIMES.map(t => t.key)),
    }).parse(req.body)
    const venues = [...new Set(b.venue_ids)]
    const minutes = MESSAGE_TIMES.find(t => t.key === b.lasts).minutes
    const rows = await withTenant(req.tenantId, async tx => {
      const out = []
      for (const v of venues) {
        await ownVenue(tx, req.tenantId, v)
        const ends = minutes ? new Date(Date.now() + minutes * 60_000) : b.lasts === 'day' ? await endOfDay(tx, req.tenantId, v) : null
        const [row] = await tx`
          INSERT INTO screen_messages (tenant_id, venue_id, words, look, urgent, places, created_by, ends_at)
          VALUES (${req.tenantId}, ${v}, ${b.words}, ${b.look}, ${b.urgent}, ${b.places?.length ? b.places : null}, ${req.user?.email ?? null}, ${ends})
          RETURNING id, venue_id, words, look, urgent, places, created_by, created_at, ends_at`
        out.push(row)
      }
      return out
    })
    for (const v of venues) tell(venueRoom(v), { type: 'screens.changed' })
    return rows
  })

  app.delete('/messages/:messageId', { preHandler: PERM.use }, async req => {
    const id = UUID.parse(req.params.messageId)
    const [row] = await withTenant(req.tenantId, tx => tx`
      UPDATE screen_messages SET ended_at = COALESCE(ended_at, now()), ended_by = COALESCE(ended_by, ${req.user?.email ?? null})
       WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING venue_id`)
    if (!row) throw httpError(404, 'Message not found')
    tell(venueRoom(row.venue_id), { type: 'screens.changed' })
    return { ok: true }
  })

  app.post('/screens/:id/identify', { preHandler: PERM.view }, async req => {
    const id = UUID.parse(req.params.id)
    const [s] = await withTenant(req.tenantId, tx =>
      tx`SELECT id, name, short_code FROM screens WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!s) throw httpError(404, 'Screen not found')
    tell(screenRoom(id), { type: 'screen.identify', seconds: 20 })
    return { ok: true }
  })

  app.post('/screens/:id/reload', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    const [s] = await withTenant(req.tenantId, tx =>
      tx`SELECT id FROM screens WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!s) throw httpError(404, 'Screen not found')
    tell(screenRoom(id), { type: 'screen.reload' })
    return { ok: true }
  })

  // ── Boards ───────────────────────────────────────────────────────

  // Boards, the group's and the venues' own. ?media=true: the pictures and videos on
  // screens too (kind 'media'), for the lists a screen or a playlist picks from.
  app.get('/designs', { preHandler: PERM.view }, async req => withTenant(req.tenantId, async tx => {
    const media = req.query?.media === 'true'
    const rows = await tx`
      SELECT d.id, d.name, d.width, d.height, d.kind, d.venue_id, d.updated_at, d.updated_by,
             jsonb_array_length(COALESCE(d.layout -> 'blocks', '[]'::jsonb)) AS block_count,
             (SELECT count(*)::int FROM screens s WHERE s.design_id = d.id AND s.tenant_id = d.tenant_id) AS screen_count,
             (SELECT count(DISTINCT i.playlist_id)::int FROM screen_playlist_items i WHERE i.design_id = d.id AND i.tenant_id = d.tenant_id)
               + (SELECT count(*)::int FROM screen_playlists p WHERE p.fallback_design_id = d.id AND p.tenant_id = d.tenant_id
                     AND NOT EXISTS (SELECT 1 FROM screen_playlist_items i WHERE i.playlist_id = p.id AND i.design_id = d.id)) AS playlist_count,
             (SELECT count(*)::int FROM screen_walls w WHERE w.design_id = d.id AND w.tenant_id = d.tenant_id) AS wall_count,
             -- The longest video on the board (seconds, read by the designer), for "show it for the video's length".
             (SELECT ceil(max((b -> 'opts' ->> 'duration')::numeric))::int
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(d.layout -> 'blocks') = 'array' THEN d.layout -> 'blocks' ELSE '[]'::jsonb END) b
               WHERE b ->> 'type' = 'video' AND (b -> 'opts' ->> 'duration') ~ '^[0-9]+([.][0-9]+)?$') AS video_secs
        FROM screen_designs d
       WHERE d.tenant_id = ${req.tenantId} ${media ? tx`` : tx`AND d.kind = 'board'`}
       ORDER BY d.name, d.created_at, d.id`
    return rows
  }))

  app.post('/designs', { preHandler: PERM.manage }, async req => {
    const b = z.object({
      name: z.string().trim().min(1).max(120),
      width: SIZE.optional(), height: SIZE.optional(),
      copy_from: UUID.nullable().optional(),
      venue_id: UUID.nullable().optional(),    // one venue's own; none: every venue's
      layout: LayoutBody.optional(),           // e.g. a wall's guide lines for a new board
    }).parse(req.body)
    const kit = !b.copy_from && b.layout ? await canSeeKit(req) : false
    return withTenant(req.tenantId, async tx => {
      const venue = await ownerVenue(tx, req.tenantId, b.venue_id)
      let width = b.width ?? 1920, height = b.height ?? 1080, layout = {}
      if (b.copy_from) {
        const [src] = await tx`SELECT width, height, layout, venue_id FROM screen_designs WHERE id = ${b.copy_from} AND tenant_id = ${req.tenantId}`
        if (!src) throw httpError(404, 'Board not found')
        width = b.width ?? src.width; height = b.height ?? src.height; layout = src.layout || {}
      } else if (b.layout) {
        if (JSON.stringify(b.layout).length > MAX_LAYOUT_BYTES) throw httpError(413, 'This board is too big to save')
        const { width: _w, height: _h, ...clean } = normalizeBoard(emptyBlocks(b.layout), width, height)
        // A copy keeps its board's stamps (it shows what that board shows); a new layout is stamped now.
        layout = stampTechBlocks(clean, null, kit)
      }
      const [row] = await tx`
        INSERT INTO screen_designs (tenant_id, venue_id, name, width, height, layout, created_by, updated_by)
        VALUES (${req.tenantId}, ${venue}, ${b.name}, ${width}, ${height}, ${tx.json(layout)}, ${req.user?.email ?? null}, ${req.user?.email ?? null})
        RETURNING id, name, width, height, kind, venue_id, layout, updated_at`
      return row
    })
  })

  // A picture or a video for a screen or a playlist, with no board to design.
  app.post('/designs/media', { preHandler: PERM.manage }, async req => {
    const b = z.object({
      name: z.string().trim().min(1).max(120),
      url: z.string().max(2000).refine(u => /^\/uploads\/[^\s]+$/.test(u) || webLink(u), 'Pick a picture or a video from Media'),
      video: z.boolean().default(false),
      duration: z.number().min(0).max(86400).nullable().default(null),
      fit: z.enum(['cover', 'contain']).default('cover'),
      width: SIZE, height: SIZE,
      venue_id: UUID.nullable().default(null),
    }).parse(req.body)
    const made = await withTenant(req.tenantId, async tx => {
      const venue_id = await ownerVenue(tx, req.tenantId, b.venue_id)
      const id = await mediaBoard(tx, req.tenantId, { ...b, venue_id, by: req.user?.email ?? null })
      const [row] = await tx`SELECT id, name, width, height, kind, venue_id, updated_at FROM screen_designs WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return { ...row, video_secs: b.video && b.duration ? Math.ceil(b.duration) : null }
    })
    tidyMedia(req.tenantId).catch(err => req.log.warn({ err }, 'unused signage pictures not cleared'))
    return made
  })

  app.get('/designs/:id', { preHandler: PERM.view }, async req => {
    const id = UUID.parse(req.params.id)
    const [row] = await withTenant(req.tenantId, tx =>
      tx`SELECT id, name, width, height, kind, venue_id, layout, updated_at, updated_by FROM screen_designs WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!row) throw httpError(404, 'Board not found')
    return row
  })

  app.put('/designs/:id', { preHandler: PERM.manage, bodyLimit: 2_000_000 }, async req => {
    const id = UUID.parse(req.params.id)
    const b = z.object({
      name: z.string().trim().min(1).max(120),
      width: SIZE, height: SIZE,
      layout: LayoutBody,
    }).parse(req.body)
    if (JSON.stringify(b.layout).length > MAX_LAYOUT_BYTES) throw httpError(413, 'This board is too big to save: remove some blocks')
    // Stored as the renderer reads it (unknown block types dropped, sizes clamped).
    const { width: _w, height: _h, ...clean } = normalizeBoard(emptyBlocks(b.layout), b.width, b.height)
    const kit = await canSeeKit(req)
    const row = await withTenant(req.tenantId, async tx => {
      // Store status blocks: may they show the kit? (stampTechBlocks(): the editor's access, else as saved before)
      const [before] = await tx`SELECT layout FROM screen_designs WHERE id = ${id} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!before) throw httpError(404, 'Board not found')
      const layout = stampTechBlocks(clean, before.layout, kit)
      const [r] = await tx`
        UPDATE screen_designs SET name = ${b.name}, width = ${b.width}, height = ${b.height}, layout = ${tx.json(layout)},
               updated_by = ${req.user?.email ?? null}
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
         RETURNING id, name, width, height, kind, venue_id, layout, updated_at, updated_by`
      if (!r) throw httpError(404, 'Board not found')
      return r
    })
    tell(tenantRoom(req.tenantId), { type: 'screens.changed' })
    return row
  })

  app.delete('/designs/:id', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    await withTenant(req.tenantId, async tx => {
      const [row] = await tx`DELETE FROM screen_designs WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id`
      if (!row) await notDeleted(tx, 'screen_designs', id, req.tenantId, 'board')
    })
    tell(tenantRoom(req.tenantId), { type: 'screens.changed' })
    return { ok: true }
  })

  // ── Playlists ────────────────────────────────────────────────────

  async function loadPlaylists(tx, tenantId, id = null) {
    const [lists, items, screens, walls] = await Promise.all([
      tx`SELECT id, name, venue_id, in_turn, fallback_design_id, updated_at FROM screen_playlists WHERE tenant_id = ${tenantId} ${id ? tx`AND id = ${id}` : tx``} ORDER BY name, created_at`,
      tx`SELECT i.id, i.playlist_id, i.design_id, i.venue_turn, i.duration_secs, i.schedule, i.transition, i.transition_ms, i.sort_order,
                d.name AS design_name
           FROM screen_playlist_items i LEFT JOIN screen_designs d ON d.id = i.design_id AND d.tenant_id = i.tenant_id
          WHERE i.tenant_id = ${tenantId} ${id ? tx`AND i.playlist_id = ${id}` : tx``}
          ORDER BY i.sort_order, i.id`,
      tx`SELECT playlist_id, count(*)::int AS n FROM screens WHERE tenant_id = ${tenantId} AND playlist_id IS NOT NULL GROUP BY playlist_id`,
      tx`SELECT playlist_id, count(*)::int AS n FROM screen_walls WHERE tenant_id = ${tenantId} AND playlist_id IS NOT NULL GROUP BY playlist_id`,
    ])
    const used = new Map(screens.map(s => [s.playlist_id, s.n]))
    const onWalls = new Map(walls.map(w => [w.playlist_id, w.n]))
    return lists.map(l => ({
      ...l,
      screen_count: used.get(l.id) || 0,
      wall_count: onWalls.get(l.id) || 0,
      items: items.filter(i => i.playlist_id === l.id).map(({ playlist_id, ...i }) => ({ ...i, schedule: i.schedule || null })),
    }))
  }

  app.get('/playlists', { preHandler: PERM.view }, async req =>
    withTenant(req.tenantId, tx => loadPlaylists(tx, req.tenantId)))

  app.post('/playlists', { preHandler: PERM.manage }, async req => {
    const b = z.object({ name: z.string().trim().min(1).max(120), venue_id: UUID.nullable().optional() }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const venue = await ownerVenue(tx, req.tenantId, b.venue_id)
      const [row] = await tx`INSERT INTO screen_playlists (tenant_id, venue_id, name) VALUES (${req.tenantId}, ${venue}, ${b.name}) RETURNING id`
      return (await loadPlaylists(tx, req.tenantId, row.id))[0]
    })
  })

  app.put('/playlists/:id', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    const b = z.object({
      name: z.string().trim().min(1).max(120),
      in_turn: z.boolean().default(false),
      fallback_design_id: UUID.nullable().default(null),
      // A board, or the venue's turn: each venue's own playlists there.
      items: z.array(z.object({
        design_id: UUID.nullable().default(null),
        venue_turn: z.boolean().default(false),
        duration_secs: z.number().int().min(3).max(3600).default(15),
        schedule: Schedule,
        transition: z.enum(TRANSITION_KEYS).default('fade'),
        transition_ms: z.number().int().min(0).max(5000).default(DEFAULT_TRANSITION_MS),
      })).max(100),
    }).parse(req.body)
    for (const [i, it] of b.items.entries()) {
      if (!it.design_id === !it.venue_turn) throw httpError(422, 'Line ' + (i + 1) + ': pick a board or the venue\'s turn')
      const p = scheduleProblem(it.schedule)
      if (p) throw httpError(422, 'Board ' + (i + 1) + ': ' + p)
    }
    const playlist = await withTenant(req.tenantId, async tx => {
      const [cur] = await tx`SELECT id, venue_id FROM screen_playlists WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      if (!cur) throw httpError(404, 'Playlist not found')
      if (b.in_turn && !cur.venue_id) throw httpError(422, 'Only a venue\'s own playlist can take its turn in the group\'s')
      if (cur.venue_id && b.items.some(i => i.venue_turn)) throw httpError(422, 'A venue\'s own playlist can\'t hold the venue\'s turn')
      await checkBoards(tx, req.tenantId, [b.fallback_design_id, ...b.items.map(i => i.design_id)], cur.venue_id)
      // First, as it refuses someone who has only some venues and a playlist every venue shares.
      await tx`UPDATE screen_playlists SET name = ${b.name}, in_turn = ${b.in_turn}, fallback_design_id = ${b.fallback_design_id}
                WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      await tx`DELETE FROM screen_playlist_items WHERE playlist_id = ${id} AND tenant_id = ${req.tenantId}`
      for (const [i, it] of b.items.entries()) {
        const sched = cleanSchedule(it.schedule)
        await tx`
          INSERT INTO screen_playlist_items (tenant_id, playlist_id, design_id, venue_turn, duration_secs, schedule, transition, transition_ms, sort_order)
          VALUES (${req.tenantId}, ${id}, ${it.design_id}, ${it.venue_turn}, ${it.duration_secs}, ${sched ? tx.json(sched) : null},
                  ${it.transition}, ${it.transition_ms}, ${i})`
      }
      return (await loadPlaylists(tx, req.tenantId, id))[0]
    })
    tell(tenantRoom(req.tenantId), { type: 'screens.changed' })
    return playlist
  })

  app.delete('/playlists/:id', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    await withTenant(req.tenantId, async tx => {
      const [row] = await tx`DELETE FROM screen_playlists WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id`
      if (!row) await notDeleted(tx, 'screen_playlists', id, req.tenantId, 'playlist')
    })
    tell(tenantRoom(req.tenantId), { type: 'screens.changed' })
    return { ok: true }
  })

  // ── Walls ────────────────────────────────────────────────────────
  // Several screens showing one board between them. A screen's place in a
  // wall lives on the screen (screens.wall_id / wall_col / wall_row); a PUT
  // sends the whole list of places, so screens left out leave the wall.

  app.get('/walls', { preHandler: PERM.view }, async req =>
    withTenant(req.tenantId, tx => loadWalls(tx, req.tenantId)))

  app.post('/walls', { preHandler: PERM.manage }, async req => {
    const b = WallBody.parse(req.body)
    const wall = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, b.venue_id)
      await checkContent(tx, req.tenantId, b, b.venue_id)
      const [{ next }] = await tx`SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM screen_walls WHERE tenant_id = ${req.tenantId}`
      const [row] = await tx`
        INSERT INTO screen_walls (tenant_id, venue_id, name, cols, rows, gap, design_id, playlist_id, sort_order)
        VALUES (${req.tenantId}, ${b.venue_id}, ${b.name}, ${b.cols}, ${b.rows}, ${b.gap},
                ${b.design_id ?? null}, ${b.playlist_id ?? null}, ${next})
        RETURNING id`
      return (await loadWalls(tx, req.tenantId, row.id))[0]
    })
    return wall
  })

  app.put('/walls/:id', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    const b = WallBody.extend({
      places: z.array(z.object({
        col: z.number().int().min(0).max(5),
        row: z.number().int().min(0).max(5),
        screen_id: UUID,
      })).max(36).default([]),
    }).parse(req.body)
    const places = b.places.filter(p => p.col < b.cols && p.row < b.rows)
    if (new Set(places.map(p => p.screen_id)).size !== places.length) throw httpError(422, 'A screen can only be in one place on the wall')
    if (new Set(places.map(p => p.col + ':' + p.row)).size !== places.length) throw httpError(422, 'Two screens in the same place')
    const result = await withTenant(req.tenantId, async tx => {
      const [cur] = await tx`SELECT id FROM screen_walls WHERE id = ${id} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!cur) throw httpError(404, 'Wall not found')
      await ownVenue(tx, req.tenantId, b.venue_id)
      await checkContent(tx, req.tenantId, b, b.venue_id)
      const ids = places.map(p => p.screen_id)
      if (ids.length) {
        const found = await tx`SELECT id, venue_id, wall_id FROM screens WHERE tenant_id = ${req.tenantId} AND id = ANY(${ids}::uuid[])`
        if (found.length !== ids.length) throw httpError(422, 'A screen on the wall doesn\'t exist')
        if (found.some(s => s.venue_id !== b.venue_id)) throw httpError(422, 'Every screen on a wall must be at the wall\'s venue')
      }
      // Screens that change: everyone leaving this wall, everyone joining it
      // (a screen moved from another wall leaves that one).
      const before = await tx`SELECT id FROM screens WHERE tenant_id = ${req.tenantId} AND wall_id = ${id}`
      await tx`
        UPDATE screen_walls SET name = ${b.name}, venue_id = ${b.venue_id}, cols = ${b.cols}, rows = ${b.rows}, gap = ${b.gap},
               design_id = ${b.design_id ?? null}, playlist_id = ${b.playlist_id ?? null}
         WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      await tx`UPDATE screens SET wall_id = NULL, wall_col = NULL, wall_row = NULL
                WHERE tenant_id = ${req.tenantId} AND (wall_id = ${id} OR id = ANY(${ids}::uuid[]))`
      for (const p of places) {
        await tx`UPDATE screens SET wall_id = ${id}, wall_col = ${p.col}, wall_row = ${p.row}
                  WHERE id = ${p.screen_id} AND tenant_id = ${req.tenantId}`
      }
      return { wall: (await loadWalls(tx, req.tenantId, id))[0], touched: [...new Set([...before.map(s => s.id), ...ids])] }
    })
    for (const sid of result.touched) tell(screenRoom(sid), { type: 'screens.changed' })
    return result.wall
  })

  app.delete('/walls/:id', { preHandler: PERM.manage }, async req => {
    const id = UUID.parse(req.params.id)
    const touched = await withTenant(req.tenantId, async tx => {
      const screens = await tx`SELECT id FROM screens WHERE tenant_id = ${req.tenantId} AND wall_id = ${id}`
      const [row] = await tx`DELETE FROM screen_walls WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id`
      if (!row) throw httpError(404, 'Wall not found')
      await tx`UPDATE screens SET wall_col = NULL, wall_row = NULL WHERE tenant_id = ${req.tenantId} AND id = ANY(${screens.map(s => s.id)}::uuid[])`
      return screens.map(s => s.id)
    })
    for (const sid of touched) tell(screenRoom(sid), { type: 'screens.changed' })
    return { ok: true }
  })

  // ── Designer data ────────────────────────────────────────────────

  app.get('/menu-data', { preHandler: PERM.view }, async req => {
    const q = z.object({
      version: z.enum(['live', 'draft']).default('live'),
      venue_id: UUID.optional(),
    }).parse(req.query)
    return withTenant(req.tenantId, async tx => {
      if (q.venue_id) await ownVenue(tx, req.tenantId, q.venue_id)
      return designerData(tx, req.tenantId, { version: q.version, venueId: q.venue_id || null })
    })
  })
}
