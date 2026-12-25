// A floor plan for the restaurant scene, checked before it is drawn
// (docs/RESTAURANT_SCENE.md, The plan). Millimetres: x to the right, y down
// the sheet, z up. checkPlan() says what is wrong in words, or gives null.

const num = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 200000
const points = (list, least = 3) => Array.isArray(list) && list.length >= least && list.length <= 200 && list.every(p => Array.isArray(p) && p.length === 2 && p.every(num))

export function checkPlan(plan) {
  if (!plan || typeof plan !== 'object' || plan.format !== 1) return 'This isn\'t a floor plan for the scene.'
  if (!Array.isArray(plan.view) || plan.view.length !== 4 || !plan.view.every(num)) return 'The plan doesn\'t say which piece of floor to draw.'
  const [x1, y1, x2, y2] = plan.view
  if (x2 - x1 < 1000 || y2 - y1 < 1000 || x2 - x1 > 40000 || y2 - y1 > 40000) return 'The floor must be between 1 and 40 metres each way.'
  if (!Array.isArray(plan.rooms) || !plan.rooms.length || plan.rooms.length > 20 || !plan.rooms.every(r => points(r?.outline))) return 'The plan has no room with an outline.'
  if (!Array.isArray(plan.items) || plan.items.length > 400) return 'The plan needs a list of at most 400 things.'
  const ids = new Set()
  for (const i of plan.items) {
    const what = i?.name || i?.id || 'A thing on the plan'
    if (!i || typeof i.id !== 'string' || !i.id || ids.has(i.id)) return what + ' needs an id of its own.'
    ids.add(i.id)
    const placed = (Array.isArray(i.at) && i.at.length === 4 && i.at.every(num)) || (points([i.spot], 1) && points([i.size], 1)) || points(i.outline)
    if (!placed) return what + ' has no place on the plan.'
    if (i.z != null && !(Array.isArray(i.z) && i.z.length === 2 && i.z.every(num) && i.z[1] >= i.z[0])) return what + ' has no proper height.'
  }
  if (plan.walls != null && !(Array.isArray(plan.walls) && plan.walls.length <= 60 && plan.walls.every(w => points(w?.line, 2)))) return 'A wall on the plan has no line.'
  return null
}
