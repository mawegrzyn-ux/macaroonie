// src/routes/scene.js
//
// The restaurant scene (docs/RESTAURANT_SCENE.md): what a venue's floor drawn
// in 3D needs to show the venue as it is now, its floor plan and which
// device is which thing on it. Nothing here changes a device. /api/scene:
//
//   GET /venues/:venueId   the venue's tills, kiosks and kitchen screens
//                          (which are on), its menu screens (Screens view) and
//                          the kitchen's orders now with the last few minutes'
//                          finished ones: numbers and progress only, never a
//                          guest's name or what they ordered; the saved floor
//                          plan's version (null: none), the links to it and the
//                          brand's colours and logo, which a plan may use
//   GET    /venues/:venueId/plan    the saved floor plan
//   PUT    /venues/:venueId/plan    saves one, checked by checkPlan(); a link
//                          the new plan has no fitting place for goes
//                          { plan, base }: `base` is the version it was made
//                          from (null: none saved then); 409 plan_changed when
//                          another is saved now. Without it the last save wins
//   DELETE /venues/:venueId/plan    removes it and its links
//   GET    /venues/:venueId/plan/versions, /plan/versions/:id   the last ten
//                          plans a save or a removal took the place of
//   PUT    /venues/:venueId/links   links devices to places on the saved plan,
//                          or unlinks them; places not named stay as they are
//   GET /venues/:venueId/screens/:id   what a menu screen shows, as the
//                          screen itself is told (screenConfig()), with the
//                          order numbers when one of its boards shows them
//   GET  /venues/:venueId/screen-choices   what a menu screen set up here can
//                          show (Screens manage): the group's boards and
//                          playlists, and the venue's live menus with their parts
//   POST /venues/:venueId/screens   { name, show, place? }: a menu screen with no
//                          TV yet, standing at the place on the saved plan. `show`
//                          is one of { design_id }, { playlist_id }, { menu_id,
//                          section_id? } or { orders: true }: for the last two a
//                          board is made (shared/screenBoards.js). A TV is linked
//                          to it later on Menu screens. 409 place_taken when
//                          another screen was put there. Returns { id, left_out }
//   PUT  /venues/:venueId/screens/:id   { show }: what it shows, while no TV is
//                          linked to it (409 has_tv after)
//   POST /venues/:venueId/kitchen-link   a 12-hour link to watch the kitchen
//                          screens in frames; it can never bump, whoever asks
//   POST /venues/:venueId/seat   { place, take }: a 12-hour link to switch a
//                          till, a kiosk or a kitchen screen on at its place on
//                          the saved plan (services/deviceSeats.js); it is a
//                          real device. For practice the device that stands
//                          there starts by itself; 409 seat_taken while someone
//                          else has it, unless `take`. With none there the app
//                          shows a code to link. At a live venue (Store tech at
//                          Manage) it is always one of its own, with a code
//   POST /venues/:venueId/seat/off   { place }: switched off again there, for
//                          practice only: at a live venue closing it is enough
//   PUT  /venues/:venueId/crew   { running, pace }: staff and customers that run
//                          by themselves, at a practice location only
//   POST /venues/:venueId/crew/beat   their next step, asked for by the page
//                          every few seconds (services/practiceCrew.js)

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, permissionLevels } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { kitchenLiveToken, readKitchenLiveToken, boardFor } from '../services/kitchenSvc.js'
import { addScreen, checkContent, readyBoard, screenConfig } from '../services/screenSvc.js'
import { loadMenuVersions } from '../services/menuReleases.js'
import { ownModels } from '../services/sceneModels.js'
import { deviceAt, lockPlaces, pictureDevices, saveLinks, sceneDevices, standAt, whoPlays } from '../services/sceneSvc.js'
import { deviceOrigin } from '../services/platformHost.js'
import { brandColours } from '../services/themeColours.js'
import { makeSeat } from '../services/deviceSeats.js'
import { PACES, beat, crewView, seenNow, setCrew } from '../services/practiceCrew.js'
import { atPracticeLocation, isPractice } from '../services/practice.js'
import { checkPlan } from '../../../shared/scene/plan.js'
import { LOGO, picturesOn } from '../../../shared/scene/stuffs.js'
import { lostPlaces, placesOf, screenAt } from '../../../shared/scene/places.js'
import { boardSizeFor, menuBoard, ordersBoard } from '../../../shared/screenBoards.js'
import { deviceOnline, seenState, SCREEN_ONLINE_MS } from '../../../shared/techBoard.js'

const UUID = z.string().uuid()
// How long a finished order still counts: long enough for its guest to walk out.
const DONE_MINS = 3
const KEPT = 10 // plans kept from before

const by = req => req.user?.email ?? null
const Links = z.object({
  links: z.array(z.object({
    place: z.string().min(1).max(100),
    device_id: UUID.nullable().optional(),
    screen_id: UUID.nullable().optional(),
  }).refine(l => !(l.device_id && l.screen_id), 'One device at each place')).min(1).max(500),
}).refine(b => new Set(b.links.map(l => l.place)).size === b.links.length, 'Name each place once')

const Show = z.union([
  z.object({ design_id: UUID }).strict(),
  z.object({ playlist_id: UUID }).strict(),
  z.object({ menu_id: UUID, section_id: UUID.nullable().optional() }).strict(),
  z.object({ orders: z.literal(true) }).strict(),
])

/** What a screen set up here is to show, a board made for it where it needs one: { design_id | playlist_id, left_out }. */
async function toShow(tx, req, venueId, show, size) {
  if (show.design_id || show.playlist_id) {
    await checkContent(tx, req.tenantId, show, venueId)
    return { design_id: null, playlist_id: null, ...show, left_out: [] }
  }
  let [made, name] = [ordersBoard(size), 'Order numbers']
  if (show.menu_id) {
    const [menu] = await loadMenuVersions(tx, req.tenantId, { menuIds: [show.menu_id], venueId })
    if (!menu) throw httpError(422, 'That menu isn\'t published for this venue')
    made = menuBoard(menu, { ...size, sectionId: show.section_id })
    if (!made) throw httpError(422, 'There are no dishes in it to show')
    const part = show.section_id && menu.sections.find(s => s.id === show.section_id)?.title
    name = (part ? menu.name + ': ' + part : menu.name).slice(0, 120)
  }
  const id = await readyBoard(tx, req.tenantId, { name, ...size, layout: made.layout, by: by(req) })
  return { design_id: id, playlist_id: null, left_out: made.left_out }
}

/**
 * The devices linked to a venue's plan: [{ place, takes, device_id | screen_id }].
 * One that is switched off or at another venue now isn't there; its row waits
 * for it to come back.
 */
async function linksOf(tx, tenantId, venueId) {
  const rows = await tx`
    SELECT l.place, l.device_id, l.screen_id, COALESCE(d.kind, 'screen') AS takes
      FROM scene_links l
      LEFT JOIN pos_devices d ON d.id = l.device_id AND d.tenant_id = l.tenant_id AND d.venue_id = l.venue_id AND d.revoked_at IS NULL
      LEFT JOIN screens s ON s.id = l.screen_id AND s.tenant_id = l.tenant_id AND s.venue_id = l.venue_id
     WHERE l.tenant_id = ${tenantId} AND l.venue_id = ${venueId} AND (d.id IS NOT NULL OR s.id IS NOT NULL)
     ORDER BY l.place, l.id`
  return rows.map(r => ({ place: r.place, takes: r.takes, ...(r.device_id ? { device_id: r.device_id } : { screen_id: r.screen_id }) }))
}

/** Keeps the saved plan before another takes its place, or it is removed. The row is locked: its save is in the same transaction. */
async function keepPlan(tx, tenantId, venueId) {
  await tx`
    INSERT INTO scene_plan_versions (tenant_id, venue_id, plan, saved_at, saved_by)
    SELECT tenant_id, venue_id, plan, updated_at, updated_by FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  await tx`
    DELETE FROM scene_plan_versions WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
       AND id NOT IN (SELECT id FROM scene_plan_versions WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY created_at DESC, id LIMIT ${KEPT})`
}

/**
 * Refuses a picture that isn't the group's: each is a file of its Media, or was on a plan of this venue
 * already (deleted from Media since, or come with a practice copy). A plan is drawn in everyone's browser,
 * so it may not point one at any address.
 */
async function ownPictures(tx, tenantId, venueId, plan) {
  const urls = picturesOn(plan).filter(u => u !== LOGO)
  if (!urls.length) return
  const mine = new Set((await tx`SELECT DISTINCT url FROM media_items WHERE tenant_id = ${tenantId} AND url = ANY(${urls})`).map(r => r.url))
  if (urls.every(u => mine.has(u))) return
  const before = await tx`
    SELECT plan FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
    UNION ALL SELECT plan FROM scene_plan_versions WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  for (const r of before) for (const u of picturesOn(r.plan)) mine.add(u)
  if (!urls.every(u => mine.has(u))) throw httpError(422, 'A picture on the plan isn\'t in your Media any more. Pick another one.')
}

/** The group's logo for a venue, the venue's own where it has one: an address, or null. */
async function logoOf(tx, tenantId, venueId) {
  const [own] = await tx`SELECT logo_url FROM website_config WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND use_brand_override`
  if (own?.logo_url) return own.logo_url
  const [group] = await tx`SELECT logo_url FROM tenant_site WHERE tenant_id = ${tenantId}`
  return group?.logo_url || null
}

const pieces = items => (items || []).filter(i => !i.voided_at)
/** Every station the dish goes through has finished it. */
const made = i => Object.keys(i.route || {}).length > 0 && Object.keys(i.route).every(st => i.done?.[st])

export function sceneOrder(o, deviceId = null) {
  const items = pieces(o.items)
  return {
    id: o.id, number: o.number || '', counter: !!o.counter, table: o.table || null, type: o.type_name || null,
    status: o.status, created_at: o.created_at, ready_at: o.ready_at || null,
    dishes: items.length, made: items.filter(made).length,
    // The till or kiosk it was ordered at: its guest stands there.
    device_id: deviceId,
  }
}

export default async function sceneRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))
  const canWatch = requirePermission('pos_setup', 'view')
  const canSetup = requirePermission('pos_setup', 'manage')
  // At a practice copy whoever may watch may play: nothing there is real.
  const canPlay = async (req, reply) => (await atPracticeLocation(req.tenantId) ? canWatch : canSetup)(req, reply)

  app.get('/venues/:venueId', { preHandler: canWatch }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const levels = await permissionLevels(req, ['screens', 'pos_setup'])
    const canScreens = permissionAtLeast(levels.screens, 'view')
    const practice = await isPractice(req.tenantId)
    const mayPlay = permissionAtLeast(levels.pos_setup, 'manage') || (practice && await atPracticeLocation(req.tenantId))
    return withTenant(req.tenantId, async tx => {
      const devices = await sceneDevices(tx, req.tenantId, venueId)
      const inPicture = await pictureDevices(tx, req.tenantId, venueId)
      const screens = canScreens ? await tx`
        SELECT id, name, short_code, last_seen_at, secret_hash IS NOT NULL AS paired,
               (SELECT w.name FROM screen_walls w WHERE w.id = screens.wall_id AND w.tenant_id = screens.tenant_id) AS wall FROM screens
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
         ORDER BY min(sort_order) OVER (PARTITION BY COALESCE(wall_id, id)), wall_id, wall_row, wall_col, created_at` : []
      const orders = await tx`
        SELECT state, (SELECT c.state->>'opened_device_id' FROM pos_checks c WHERE c.id = kds_orders.check_id AND c.tenant_id = kds_orders.tenant_id) AS device_id
          FROM kds_orders
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}
           AND ((status = 'active' AND updated_at > now() - interval '12 hours')
                OR (status IN ('ready', 'collected', 'cancelled') AND updated_at > now() - make_interval(mins => ${DONE_MINS})))
         ORDER BY created_at LIMIT 100`
      const [plan] = await tx`SELECT version FROM scene_plans WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      const links = plan ? await linksOf(tx, req.tenantId, venueId) : []
      return {
        plan_version: plan?.version ?? null,
        links: links.filter(l => canScreens || !l.screen_id),
        // What floors and walls made in the brand's colours are drawn in.
        brand: { ...await brandColours(tx, req.tenantId, venueId), logo: await logoOf(tx, req.tenantId, venueId) },
        can_screens: canScreens,
        practice,
        can_play: mayPlay,
        crew: practice ? await crewView(tx, req.tenantId, venueId) : null,
        devices: devices.map(d => ({ id: d.id, kind: d.kind, name: d.name, short_code: d.short_code, online: deviceOnline(d), taken_by: (deviceOnline(d) && d.taken_by) || null, yours: deviceOnline(d) && d.taken_by === whoPlays(req) })),
        // At a live venue: the devices of their own opened here, each at its place.
        picture: inPicture.map(d => ({ id: d.id, kind: d.kind, name: d.name, place: d.scene_place, online: deviceOnline(d) })),
        screens: screens.map(s => ({ id: s.id, name: s.name, short_code: s.short_code, paired: s.paired, wall: s.wall, online: seenState(s.last_seen_at, SCREEN_ONLINE_MS) === 'online' })),
        orders: orders.map(r => sceneOrder(r.state, r.device_id)),
        server_time: new Date().toISOString(),
      }
    })
  })

  app.get('/venues/:venueId/plan', { preHandler: canWatch }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const [row] = await withTenant(req.tenantId, tx => tx`
      SELECT plan, version, updated_at, updated_by FROM scene_plans WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`)
    if (!row) throw httpError(404, 'This venue has no floor plan yet')
    return row
  })

  // Things built from shapes are on the plan whole (PLAN_SHAPES of them at most): more than the usual 1 MB.
  app.put('/venues/:venueId/plan', { preHandler: canSetup, bodyLimit: 3 * 1024 * 1024 }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const plan = req.body?.plan
    const wrong = checkPlan(plan)
    if (wrong) throw httpError(422, wrong)
    // Letters Postgres can't keep in jsonb (a null, half of a pair).
    if (/\\u(0000|d[89a-f])/i.test(JSON.stringify(plan))) throw httpError(422, 'The plan has a letter in it that can\'t be saved.')
    const base = req.body?.base === undefined ? undefined : UUID.nullable().parse(req.body.base)
    return withTenant(req.tenantId, async tx => {
      // One save of a venue's plan at a time, also the first, which has no row to lock.
      await tx`SELECT id FROM venues WHERE id = ${venueId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      const [now] = await tx`SELECT version, plan = ${tx.json(plan)}::jsonb AS same FROM scene_plans WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      if (base !== undefined && (now?.version ?? null) !== base && !now?.same) throw httpError(409, 'Someone else saved this floor plan while you were changing it.', { code: 'plan_changed' })
      await ownPictures(tx, req.tenantId, venueId, plan)
      await ownModels(tx, req.tenantId, plan.items)
      if (now && !now.same) await keepPlan(tx, req.tenantId, venueId)
      // Written first: the row's lock holds off a save of links to the plan it replaces.
      const [row] = await tx`
        INSERT INTO scene_plans (venue_id, tenant_id, plan, updated_by)
        VALUES (${venueId}, ${req.tenantId}, ${tx.json(plan)}, ${by(req)})
        ON CONFLICT (venue_id) DO UPDATE
           SET plan = EXCLUDED.plan, version = gen_random_uuid(), updated_at = now(), updated_by = EXCLUDED.updated_by
         WHERE scene_plans.tenant_id = ${req.tenantId}
        RETURNING version, updated_at, updated_by`
      // Every link counts here, also a device's that is switched off or away.
      const links = await tx`
        SELECT l.place, COALESCE(d.kind, 'screen') AS takes FROM scene_links l LEFT JOIN pos_devices d ON d.id = l.device_id AND d.tenant_id = l.tenant_id
         WHERE l.tenant_id = ${req.tenantId} AND l.venue_id = ${venueId}`
      const lost = lostPlaces(plan, links)
      if (lost.length) await tx`DELETE FROM scene_links WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND place = ANY(${lost})`
      return { ...row, unlinked: lost.length }
    })
  })

  app.delete('/venues/:venueId/plan', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    await withTenant(req.tenantId, async tx => {
      await tx`SELECT venue_id FROM scene_plans WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} FOR UPDATE`
      await keepPlan(tx, req.tenantId, venueId)
      await tx`DELETE FROM scene_plans WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
    })
    return { ok: true }
  })

  app.get('/venues/:venueId/plan/versions', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const versions = await withTenant(req.tenantId, tx => tx`
      SELECT id, plan->>'name' AS name, jsonb_array_length(plan->'items') AS things, saved_at, saved_by
        FROM scene_plan_versions WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} ORDER BY created_at DESC, id`)
    return { versions }
  })

  app.get('/venues/:venueId/plan/versions/:versionId', { preHandler: canSetup }, async req => {
    const [venueId, id] = [UUID.parse(req.params.venueId), UUID.parse(req.params.versionId)]
    const [row] = await withTenant(req.tenantId, tx => tx`
      SELECT plan, saved_at, saved_by FROM scene_plan_versions WHERE id = ${id} AND tenant_id = ${req.tenantId} AND venue_id = ${venueId}`)
    if (!row) throw httpError(404, 'That floor plan isn\'t kept any more')
    return row
  })

  app.put('/venues/:venueId/links', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { links } = Links.parse(req.body)
    const levels = await permissionLevels(req, ['screens'])
    const canScreens = permissionAtLeast(levels.screens, 'view')
    return withTenant(req.tenantId, async tx => {
      const places = await lockPlaces(tx, req.tenantId, venueId)
      if (!places) throw httpError(422, 'Save a floor plan first')
      const devices = links.map(l => l.device_id).filter(Boolean)
      const screens = links.map(l => l.screen_id).filter(Boolean)
      if (new Set([...devices, ...screens]).size !== devices.length + screens.length) throw httpError(422, 'A device can be in one place only')
      const kinds = new Map((await tx`
        SELECT id, kind FROM pos_devices
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL AND scene_place IS NULL AND id = ANY(${devices}::uuid[])`).map(d => [d.id, d.kind]))
      for (const s of await tx`SELECT id FROM screens WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND id = ANY(${screens}::uuid[])`) kinds.set(s.id, 'screen')
      for (const l of links) {
        const p = places.get(l.place)
        if (!p) throw httpError(422, 'The floor plan has changed: open the page again')
        // Someone who can't see the menu screens can't move them either.
        if (p.takes === 'screen' && !canScreens) throw httpError(403, 'You need Digital signage access to link a screen')
        const id = l.device_id || l.screen_id
        if (!id) continue
        if (!kinds.has(id)) throw httpError(404, l.screen_id ? 'Screen not found' : 'Device not found')
        if (kinds.get(id) !== p.takes) throw httpError(422, p.name + ' takes another kind of device')
      }
      await saveLinks(tx, req.tenantId, venueId, links)
      return { links: (await linksOf(tx, req.tenantId, venueId)).filter(l => canScreens || !l.screen_id) }
    })
  })

  app.get('/venues/:venueId/screens/:id', { preHandler: requirePermission('screens', 'view') }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const id = UUID.parse(req.params.id)
    const config = await withTenant(req.tenantId, async tx => {
      const [s] = await tx`SELECT 1 FROM screens WHERE id = ${id} AND venue_id = ${venueId} AND tenant_id = ${req.tenantId}`
      if (!s) throw httpError(404, 'Screen not found')
      return screenConfig(tx, req.tenantId, id)
    })
    const orders = config.needs_orders ? await boardFor(req.tenantId, venueId, { clearMins: 120 }) : null
    return { config, orders, server_time: new Date().toISOString() }
  })

  // A menu screen set up from the picture: a real one of the venue's, with no TV until one is linked.
  const canScreen = [canWatch, requirePermission('screens', 'manage')]

  app.get('/venues/:venueId/screen-choices', { preHandler: canScreen }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    return withTenant(req.tenantId, async tx => ({
      boards: await tx`SELECT id, name FROM screen_designs WHERE tenant_id = ${req.tenantId} AND kind = 'board' AND (venue_id IS NULL OR venue_id = ${venueId}) ORDER BY name, created_at`,
      playlists: await tx`SELECT id, name FROM screen_playlists WHERE tenant_id = ${req.tenantId} AND (venue_id IS NULL OR venue_id = ${venueId}) ORDER BY name, created_at`,
      menus: (await loadMenuVersions(tx, req.tenantId, { venueId })).map(m => ({
        id: m.id, name: m.name,
        parts: (m.sections || []).filter(s => (s.visibility || 'show') !== 'hidden' && s.items?.length).map(s => ({ id: s.id, title: s.title })),
      })).filter(m => m.parts.length),
    }))
  })

  app.post('/venues/:venueId/screens', { preHandler: canScreen }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const b = z.object({ name: z.string().trim().min(1).max(80), show: Show, place: z.string().min(1).max(100).nullable().optional() }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      let size = boardSizeFor(16, 9)
      if (b.place) {
        const [row] = await tx`SELECT plan FROM scene_plans WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} FOR UPDATE`
        if (placesOf(row?.plan || {}).find(p => p.place === b.place)?.takes !== 'screen') throw httpError(422, 'The floor plan has changed: open the page again')
        if ((await linksOf(tx, req.tenantId, venueId)).some(l => l.place === b.place)) throw httpError(409, 'Another screen was just put here', { code: 'place_taken' })
        const at = screenAt(row.plan, b.place)
        if (at) size = boardSizeFor(at.wide, at.tall)
      }
      const { left_out, ...content } = await toShow(tx, req, venueId, b.show, size)
      const { id } = await addScreen(tx, req.tenantId, { venue_id: venueId, name: b.name, ...size, ...content })
      if (b.place) await saveLinks(tx, req.tenantId, venueId, [{ place: b.place, screen_id: id }])
      return { id, left_out }
    })
  })

  app.put('/venues/:venueId/screens/:id', { preHandler: canScreen }, async req => {
    const [venueId, id] = [UUID.parse(req.params.venueId), UUID.parse(req.params.id)]
    const { show } = z.object({ show: Show }).parse(req.body)
    const left_out = await withTenant(req.tenantId, async tx => {
      const [s] = await tx`
        SELECT width, height, wall_id, secret_hash IS NOT NULL AS paired FROM screens
         WHERE id = ${id} AND venue_id = ${venueId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (!s) throw httpError(404, 'Screen not found')
      if (s.paired) throw httpError(409, 'This one is a real TV now: change what it shows on Digital signage', { code: 'has_tv' })
      if (s.wall_id) throw httpError(409, 'This one is part of a wall: change what the wall shows on Digital signage, Walls', { code: 'in_wall' })
      const { left_out: left, ...content } = await toShow(tx, req, venueId, show, { width: s.width, height: s.height })
      await tx`UPDATE screens SET design_id = ${content.design_id}, playlist_id = ${content.playlist_id} WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return left
    })
    return { id, left_out }
  })

  app.post('/venues/:venueId/kitchen-link', { preHandler: canWatch }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const token = await kitchenLiveToken({ tenantId: req.tenantId, venueId, canBump: false, by: req.user?.email || null })
    const { expiresAt } = await readKitchenLiveToken(token)
    return { url: deviceOrigin('kds') + '/?kitchen_live=' + encodeURIComponent(token) + '&watch=1', expires_at: expiresAt }
  })

  // Staff and customers that run by themselves (services/practiceCrew.js): started and stopped, and one step at a time.
  app.put('/venues/:venueId/crew', { preHandler: canPlay }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const body = z.object({ running: z.boolean(), pace: z.enum(Object.keys(PACES)) }).parse(req.body)
    return setCrew(req.tenantId, venueId, body, by(req))
  })
  app.post('/venues/:venueId/crew/beat', { preHandler: canPlay }, async req => beat(req.tenantId, UUID.parse(req.params.venueId), req.log))

  app.post('/venues/:venueId/seat', { preHandler: canPlay }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { place, take } = z.object({ place: z.string().min(1).max(100), take: z.boolean().default(false) }).parse(req.body)
    const live = !await isPractice(req.tenantId)
    const who = whoPlays(req)
    const { app, device } = await withTenant(req.tenantId, async tx => {
      const [row] = await tx`SELECT plan FROM scene_plans WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId}`
      if (!row) throw httpError(422, 'Save a floor plan first')
      const at = placesOf(row.plan).find(p => p.place === place)
      if (!at) throw httpError(422, 'The floor plan has changed: open the page again')
      if (at.takes === 'screen') throw httpError(422, 'Menu screens can\'t be switched on here yet')
      // At a live venue the one that stands there is left alone.
      if (live) return { app: at.takes, device: null }
      const d = await deviceAt(tx, { tenantId: req.tenantId, venueId, plan: row.plan, place })
      if (d && !take && deviceOnline(d) && d.taken_by !== who) throw httpError(409, `${d.taken_by || 'Another tablet or computer'} has ${d.name} now`, { code: 'seat_taken' })
      // Shown there as the next of its kind, it stands there from now on.
      if (d && d.place !== place) await standAt(tx, { tenantId: req.tenantId, venueId, place, deviceId: d.id, kind: d.kind, by: who })
      return { app: at.takes, device: d }
    })
    if (!live) await seenNow(req.tenantId, venueId, place, who, { take })
    const { token, expires_at } = await makeSeat({ tenantId: req.tenantId, venueId, place, app, deviceId: device?.id, live })
    return { url: deviceOrigin(app) + '/?seat=' + encodeURIComponent(token), device_id: device?.id ?? null, expires_at }
  })

  app.post('/venues/:venueId/seat/off', { preHandler: canPlay }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { place } = z.object({ place: z.string().min(1).max(100) }).parse(req.body)
    if (!await isPractice(req.tenantId)) throw httpError(422, 'Only a device at a practice location is switched off here')
    await seenNow(req.tenantId, venueId, place, whoPlays(req), { on: false })
    return { ok: true }
  })
}
