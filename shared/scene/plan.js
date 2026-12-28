// A floor plan for the restaurant scene, checked before it is saved or drawn
// (docs/RESTAURANT_SCENE.md, The plan). Millimetres: x to the right, y down
// the sheet, z up. checkPlan() says what is wrong in words, or gives null. A
// saved plan is drawn in everyone's browser, so whatever could stop the page
// drawing is refused here.

export const MAX_IN_A_ROW = 20 // menu screens side by side in one row

const num = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 200000
const pair = p => Array.isArray(p) && p.length === 2 && p.every(num)
const points = (list, least = 3) => Array.isArray(list) && list.length >= least && list.length <= 200 && list.every(pair)
const heights = z => z == null || (Array.isArray(z) && z.length === 2 && z.every(num) && z[1] >= z[0])
const words = (v, most = 120) => v == null || (typeof v === 'string' && v.length <= most)
const list = (v, most, fits) => v == null || (Array.isArray(v) && v.length <= most && v.every(fits))
const plain = v => v == null || (typeof v === 'object' && !Array.isArray(v))
const whole = (v, lo, hi) => v == null || (Number.isInteger(v) && v >= lo && v <= hi)

// Flights along the stairs' front, in millimetres from their left end: { from, to, steps, up: [low, high] }.
const checkStairs = o => list(o?.flights, 6, f => f && num(f.from) && num(f.to) && f.to > f.from && whole(f.steps, 1, 40) && f.steps && pair(f.up) && f.up[1] > f.up[0])
  && (o?.base == null || (pair(o.base.spot) && pair(o.base.size)))

function checkSpots(s) {
  return plain(s) && (!s || ([s.door, s.collect, s.collectLook].every(p => p == null || pair(p))
    && list(s.wait, 60, pair) && whole(s.tillStaff, 0, 50)
    && list(s.cooks, 30, round => Array.isArray(round) && round.length <= 30 && round.every(id => typeof id === 'string'))))
}

export function checkPlan(plan) {
  if (!plan || typeof plan !== 'object' || plan.format !== 1) return 'This isn\'t a floor plan for the scene.'
  if (!words(plan.name)) return 'The plan\'s name must be words, 120 letters at most.'
  if (!Array.isArray(plan.view) || plan.view.length !== 4 || !plan.view.every(num)) return 'The plan doesn\'t say which piece of floor to draw.'
  const [x1, y1, x2, y2] = plan.view
  if (x2 - x1 < 1000 || y2 - y1 < 1000 || x2 - x1 > 40000 || y2 - y1 > 40000) return 'The floor must be between 1 and 40 metres each way.'
  if (plan.high != null && !(num(plan.high) && plan.high >= 0.5 && plan.high <= 20)) return 'The room must be between half a metre and 20 metres high.'
  if (!whole(plan.accent, 0, 0xffffff)) return 'The plan\'s colour isn\'t a colour.'
  if (!Array.isArray(plan.rooms) || !plan.rooms.length || plan.rooms.length > 20 || !plan.rooms.every(r => points(r?.outline))) return 'The plan has no room with an outline.'
  if (!plan.rooms.every(r => (r.z == null || num(r.z)) && list(r.zones, 40, z => points(z?.outline)))) return 'A room on the plan has a floor that can\'t be drawn.'
  if (!Array.isArray(plan.items) || plan.items.length > 400) return 'The plan needs a list of at most 400 things.'
  const ids = new Set()
  for (const i of plan.items) {
    if (!words(i?.name) || !words(i?.kind)) return 'A thing on the plan has a name that isn\'t words.'
    const what = i?.name || (typeof i?.id === 'string' && i.id) || 'A thing on the plan'
    if (!i || typeof i.id !== 'string' || !i.id || i.id.length > 80 || ids.has(i.id)) return what + ' needs an id of its own.'
    ids.add(i.id)
    const placed = (Array.isArray(i.at) && i.at.length === 4 && i.at.every(num)) || (points([i.spot], 1) && points([i.size], 1)) || points(i.outline)
    if (!placed) return what + ' has no place on the plan.'
    if (!heights(i.z)) return what + ' has no proper height.'
    if (!plain(i.options) || !list(i.options?.bowls, 20, () => true)) return what + ' has options that can\'t be read.'
    if (i.kind === 'staircase' && !checkStairs(i.options)) return what + ' has flights that can\'t be read.'
    if (i.kind === 'kiosk' && !whole(i.options?.sides, 1, 2)) return what + ' must have one side or two.'
    if (i.kind === 'gasHob' && ![undefined, null, 2, 4, 6].includes(i.options?.burners)) return what + ' must have 2, 4 or 6 burners.'
    if (i.kind === 'wokCooker' && !(whole(i.options?.front, 1, 3) && whole(i.options?.back, 0, 2))) return what + ' must have between 1 and 3 woks, and 2 small burners behind them at most.'
    if (i.kind === 'menuScreens' && !whole(i.options?.count, 1, MAX_IN_A_ROW)) return what + ' must be between 1 and ' + MAX_IN_A_ROW + ' screens.'
  }
  if (plan.walls != null && !(Array.isArray(plan.walls) && plan.walls.length <= 60 && plan.walls.every(w => points(w?.line, 2)))) return 'A wall on the plan has no line.'
  if (!(plan.walls || []).every(w => heights(w.z) && (w.thick == null || num(w.thick)))) return 'A wall on the plan has no proper height.'
  if (!checkSpots(plan.spots)) return 'The places where people stand can\'t be read.'
  if (!list(plan.looks, 12, l => pair(l?.at) && typeof l.name === 'string' && l.name && words(l.name, 40))
    || new Set((plan.looks || []).map(l => l.name)).size !== (plan.looks || []).length) return 'The places to look at closer each need a name of their own and a point.'
  return null
}
