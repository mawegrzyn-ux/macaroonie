// A floor plan for the restaurant scene, checked before it is saved or drawn
// (docs/RESTAURANT_SCENE.md, The plan). Millimetres: x to the right, y down
// the sheet, z up. checkPlan() says what is wrong in words, or gives null. A
// saved plan is drawn in everyone's browser, so whatever could stop the page
// drawing is refused here. Its levels and what is on each: levels.js, floor.js.

import { MAX_LOOKS, isCeiling, isDressed, isFinish, isPart, looksOn } from './finishes.js'
import { MAX_LEVELS } from './levels.js'
import { isShape, isWallPiece } from './piece.js'
import { isMade, tooMuchMade } from './made.js'
import { PLAN_MODELS, isOwnModel, modelsOn } from './model.js'
import { CHAIRS } from './seats.js'
import { NEON_KIND, isNeon } from './neon.js'
import { MAX_PICTURES, isPicture, picturesOn } from './stuffs.js'
import { COLDEST, DESIGNS, HANDRAILS, MAX_COLD_WAYS, MAX_PARTS, MAX_RAISED, MAX_ROOMS, MAX_THINGS, MAX_WALLS, SIDES, WARMEST } from './sizes.js'

export const MAX_IN_A_ROW = 20 // menu screens side by side in one row
const SHADES = ['cone', 'dome', 'bell']
const MAX_LEAN = 5000 // how far the top of a wall may stand out from its foot
const MAX_OPENINGS = 40 // each cuts every floor it is on into more pieces, as a raised floor does

const num = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 200000
const pair = p => Array.isArray(p) && p.length === 2 && p.every(num)
const points = (list, least = 3) => Array.isArray(list) && list.length >= least && list.length <= 200 && list.every(pair)
const heights = z => z == null || (Array.isArray(z) && z.length === 2 && z.every(num) && z[1] >= z[0])
const words = (v, most = 120) => v == null || (typeof v === 'string' && v.length <= most)
const list = (v, most, fits) => v == null || (Array.isArray(v) && v.length <= most && v.every(fits))
// Names a list of things by id can't hold.
const named = (v, most) => typeof v === 'string' && !!v && v.length <= most && v !== '__proto__'
const plain = v => v == null || (typeof v === 'object' && !Array.isArray(v))
const whole = (v, lo, hi) => v == null || (Number.isInteger(v) && v >= lo && v <= hi)

// Flights along the stairs' front, in millimetres from their left end: { from, to, steps, up: [low, high] }.
const checkStairs = o => list(o?.flights, 6, f => f && num(f.from) && num(f.to) && f.to > f.from && whole(f.steps, 1, 40) && f.steps && pair(f.up) && f.up[1] > f.up[0])
  && (o?.base == null || (pair(o.base.spot) && pair(o.base.size)))

const WAY_SHAPES = ['straight', 'landing', 'l', 'u', 'spiral']
const from = (v, lo, hi) => v == null || (num(v) && v >= lo && v <= hi)
const oneOf = (v, all) => v == null || all.includes(v)
/** A cold room's: fridge or freezer, how cold, where its door is, and the doors that come out in it (cold.js). */
const checkCold = o => !o || (oneOf(o.cold, ['fridge', 'freezer']) && oneOf(o.door, ['left', 'middle', 'right']) && (o.temp == null || (num(o.temp) && o.temp >= COLDEST && o.temp <= WARMEST))
  && list(o.ways, MAX_COLD_WAYS, w => plain(w) && !!w && ['back', 'left', 'right'].includes(w.side) && w.at != null && whole(w.at, -20000, 20000) && w.wide != null && whole(w.wide, 1, 20000)))
/** A balustrade: how it looks, and the sides of a hole that have none (rails.js). */
const sides = v => list(v, SIDES.length, s => SIDES.includes(s))
const checkRails = o => !o || (oneOf(o.design, DESIGNS) && sides(o.open))
/** Stairs, escalators and lifts (ways.js): sizes that can be drawn. Whether they are any good to climb is trouble()'s. */
const checkWay = (kind, o) => (kind === 'stairs' ? oneOf(o.shape, WAY_SHAPES) && oneOf(o.turn, ['left', 'right']) && from(o.wide, 500, 5000) && from(o.going, 150, 600) && whole(o.steps, 2, 80) && oneOf(o.handrail, HANDRAILS)
  : kind === 'escalator' ? oneOf(o.runs, ['up', 'down', 'pair']) && oneOf(o.step, [600, 800, 1000])
    : from(o.wide, 600, 4000) && from(o.deep, 600, 4000) && from(o.door, 500, 3000))
/** A food lift: its cabin, and how high it opens on each of the plan's levels. */
const checkHoist = (o, levels) => [o.wide, o.deep].every(v => from(v, 300, 2000)) && from(o.high, 300, 2200)
  && plain(o.sills) && Object.entries(o.sills || {}).every(([id, v]) => levels.has(id) && num(v) && v >= 0 && v <= 3000)

function checkSpots(s, levels) {
  const spot = p => Array.isArray(p) && p.length === 3 && pair(p.slice(0, 2)) && levels.has(p[2])
  return plain(s) && (!s || ([s.door, s.collect].every(p => p == null || spot(p)) && (s.collectLook == null || pair(s.collectLook))
    && list(s.wait, 60, spot) && whole(s.tillStaff, 0, 50)
    && list(s.cooks, 30, round => Array.isArray(round) && round.length <= 30 && round.every(id => typeof id === 'string'))))
}

export function checkPlan(plan) {
  if (plan?.format === 1) return 'This floor plan is from before plans had levels, and can\'t be opened any more.'
  if (!plan || typeof plan !== 'object' || plan.format !== 2) return 'This isn\'t a floor plan for the scene.'
  if (!words(plan.name)) return 'The plan\'s name must be words, 120 letters at most.'
  if (!Array.isArray(plan.view) || plan.view.length !== 4 || !plan.view.every(num)) return 'The plan doesn\'t say which piece of floor to draw.'
  const [x1, y1, x2, y2] = plan.view
  if (x2 - x1 < 1000 || y2 - y1 < 1000 || x2 - x1 > 40000 || y2 - y1 > 40000) return 'The floor must be between 1 and 40 metres each way.'
  if (!Array.isArray(plan.levels) || !plan.levels.length || plan.levels.length > MAX_LEVELS) return 'A plan has between 1 and ' + MAX_LEVELS + ' levels.'
  for (const [i, l] of plan.levels.entries()) {
    if (!l || !named(l.id, 40) || typeof l.name !== 'string' || !l.name.trim() || !words(l.name, 40)) return 'Each level needs a name, 40 letters at most.'
    if (!num(l.high) || l.high < 500 || l.high > 20000) return l.name + ' must be between half a metre and 20 metres high.'
    if (!num(l.up) || Math.abs(l.up) > 100000 || (i && l.up - plan.levels[i - 1].up < 300)) return l.name + ' must be over the level before it.'
  }
  const levels = new Set(plan.levels.map(l => l.id))
  if (levels.size !== plan.levels.length) return 'Each level needs an id of its own.'
  /** On a level, with an id no other of the list has. */
  const own = all => new Set(all.map(i => i?.id)).size === all.length && all.every(i => i && named(i.id, 80) && levels.has(i.level))
  if (!whole(plan.accent, 0, 0xffffff)) return 'The plan\'s colour isn\'t a colour.'
  if (!Array.isArray(plan.rooms) || !plan.rooms.length || plan.rooms.length > MAX_ROOMS || !plan.rooms.every(r => points(r?.outline))) return 'The plan has no room with an outline.'
  if (!own(plan.rooms) || !plan.rooms.every(r => words(r.name, 60))) return 'Each room needs an id of its own and a level.'
  if (!plan.rooms.every(r => (r.z == null || num(r.z)) && list(r.zones, 40, z => points(z?.outline) && isFinish(z.floor)) && isFinish(r.floor) && isCeiling(r.ceiling) && whole(r.under, 0, 0xffffff))) return 'A room on the plan has a floor or a ceiling that can\'t be drawn.'
  if (!Array.isArray(plan.items) || plan.items.length > MAX_THINGS) return 'The plan needs a list of at most 400 things.'
  const ids = new Set()
  for (const i of plan.items) {
    if (!words(i?.name) || !words(i?.kind)) return 'A thing on the plan has a name that isn\'t words.'
    const what = i?.name || (typeof i?.id === 'string' && i.id) || 'A thing on the plan'
    if (!i || !named(i.id, 80) || ids.has(i.id)) return what + ' needs an id of its own.'
    ids.add(i.id)
    if (!levels.has(i.level)) return what + ' is on no level.'
    if (i.group != null && !named(i.group, 40)) return what + ' is in a group that can\'t be read.'
    if (['stairs', 'escalator', 'lift', 'foodLift'].includes(i.kind)) {
      const j = i.joins
      const food = i.kind === 'foodLift'
      if (!Array.isArray(j) || j.length < (food ? 1 : 2) || j.length > MAX_LEVELS || (!food && i.kind !== 'lift' && j.length !== 2) || new Set(j).size !== j.length || !j.every(id => levels.has(id))) return what + (food ? ' must open on one of the plan\'s levels.' : ' must join two levels.')
      if (i.level !== j[0] || j.some((id, k) => k && [...levels].indexOf(id) < [...levels].indexOf(j[k - 1]))) return what + ' must name its levels from the bottom up.'
      if (!pair(i.spot) || !pair(i.size)) return what + ' has no place on the plan.'
      if (!plain(i.options) || !(food ? checkHoist(i.options || {}, levels) : checkWay(i.kind, i.options || {}))) return what + ' has sizes that can\'t be built.'
    }
    const placed = (Array.isArray(i.at) && i.at.length === 4 && i.at.every(num)) || (points([i.spot], 1) && points([i.size], 1)) || points(i.outline)
    if (!placed) return what + ' has no place on the plan.'
    if (['void', 'platform', 'balustrade'].includes(i.kind) && i.outline) return what + ' must be a rectangle.'
    if (['stairs', 'escalator', 'void', 'balustrade'].includes(i.kind) && !(plain(i.options) && checkRails(i.options) && oneOf(i.options?.round, [true]))) return what + ' has a balustrade that can\'t be drawn.'
    if (i.kind === 'platform' && !(Array.isArray(i.z) && i.z[0] === 0 && from(i.z[1], 20, MAX_RAISED) && !i.lean && !i.tip && plain(i.options) && sides(i.options?.stepsAt) && (i.options?.floor == null || isFinish(i.options.floor)))) return what + ' must be a floor at most ' + MAX_RAISED / 10 + ' cm higher, with steps on its own sides.'
    if (!heights(i.z)) return what + ' has no proper height.'
    if (isWallPiece(i) && !(pair(i.spot) && pair(i.size) && i.size.every(v => v >= 1) && !i.at && Array.isArray(i.z) && plain(i.options) && isShape(i.options?.shape) && oneOf(i.options?.from, ['above', 'front']))) return what + ' has a shape that can\'t be drawn.'
    if (isWallPiece(i) && !(isFinish(i.options.finish) && isDressed(i.options))) return what + ' is made of something that can\'t be drawn.'
    if (![i.lean, i.tip].every(v => from(v, -180, 180))) return what + ' leans or lies in a way that can\'t be drawn.'
    if (!plain(i.options) || !list(i.options?.bowls, 20, () => true)) return what + ' has options that can\'t be read.'
    if (!plain(i.options?.look) || Object.keys(i.options?.look || {}).length > MAX_PARTS || !Object.values(i.options?.look || {}).every(isPart)) return what + ' has a colour that isn\'t one.'
    if (i.kind === 'made' && !isMade(i.options?.made)) return what + ' is made of shapes that can\'t be drawn.'
    if (i.kind === 'model' && !isOwnModel(i.options?.model)) return what + ' is a 3D model that can\'t be drawn.'
    if (i.options?.image != null && !isPicture(i.options.image)) return what + ' has a picture that can\'t be shown.'
    if (i.kind === NEON_KIND && !isNeon(i.options)) return what + ' is a neon sign with no picture.'
    if (!words(i.options?.words, 24)) return what + ' has words of over 24 letters.'
    if (!whole(i.options?.seats, 0, 24) || !oneOf(i.options?.chair, CHAIRS)) return what + ' has seats that can\'t be drawn.'
    if (!oneOf(i.options?.shade, SHADES)) return what + ' has a shade that can\'t be drawn.'
    if (i.kind === 'staircase' && !checkStairs(i.options)) return what + ' has flights that can\'t be read.'
    if (i.kind === 'coldRoom' && !checkCold(i.options)) return what + ' has cold room settings that can\'t be read.'
    if (i.kind === 'kiosk' && !whole(i.options?.sides, 1, 2)) return what + ' must have one side or two.'
    if (i.kind === 'gasHob' && ![undefined, null, 2, 4, 6].includes(i.options?.burners)) return what + ' must have 2, 4 or 6 burners.'
    if (i.kind === 'pizzaOven' && !whole(i.options?.decks, 1, 3)) return what + ' must have between 1 and 3 decks.'
    if (i.kind === 'wokCooker' && !(whole(i.options?.front, 1, 3) && whole(i.options?.back, 0, 2))) return what + ' must have between 1 and 3 woks, and 2 small burners behind them at most.'
    if (i.kind === 'menuScreens' && !whole(i.options?.count, 1, MAX_IN_A_ROW)) return what + ' must be between 1 and ' + MAX_IN_A_ROW + ' screens.'
  }
  if (tooMuchMade(plan.items)) return tooMuchMade(plan.items)
  if (modelsOn(plan.items).length > PLAN_MODELS) return 'The plan has over ' + PLAN_MODELS + ' different 3D models of your own. Use one of them twice.'
  if (plan.items.filter(i => i.kind === 'void').length > MAX_OPENINGS) return 'The plan has over ' + MAX_OPENINGS + ' openings in its floors.'
  if (plan.items.filter(i => i.kind === 'platform').length > MAX_OPENINGS) return 'The plan has over ' + MAX_OPENINGS + ' raised floors.'
  if (plan.walls?.length > MAX_WALLS) return 'The plan has over ' + MAX_WALLS + ' walls.'
  if (!Array.isArray(plan.walls) || !plan.walls.every(w => points(w?.line, 2) && w.line.length === 2)) return 'A wall on the plan has no line.'
  if (!own(plan.walls)) return 'Each wall needs an id of its own and a level.'
  if (!plan.walls.every(w => heights(w.z) && (w.thick == null || num(w.thick)))) return 'A wall on the plan has no proper height.'
  if (!plan.walls.every(w => w.lean == null || (points(w.lean, 2) && w.lean.length === 2 && w.lean.flat().every(v => Math.abs(v) <= MAX_LEAN)))) return 'A wall on the plan leans in a way that can\'t be drawn.'
  if (!plan.walls.every(w => isFinish(w.finish) && isDressed(w))) return 'A wall on the plan is made of something that can\'t be drawn.'
  if (picturesOn(plan).length > MAX_PICTURES) return 'The plan has over ' + MAX_PICTURES + ' different pictures of your own.'
  if (looksOn(plan) > MAX_LOOKS) return 'The plan has over ' + MAX_LOOKS + ' different finishes of your own on its floors and walls. Use one of them twice.'
  if (!checkSpots(plan.spots, levels)) return 'The places where people stand can\'t be read.'
  if (!list(plan.looks, 12, l => pair(l?.at) && levels.has(l.level) && typeof l.name === 'string' && l.name && words(l.name, 40))
    || new Set((plan.looks || []).map(l => l.name)).size !== (plan.looks || []).length) return 'The places to look at closer each need a name of their own and a point.'
  return null
}
