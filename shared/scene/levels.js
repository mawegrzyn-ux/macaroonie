// The levels of a floor plan (docs/RESTAURANT_SCENE.md 12), kept from the bottom
// up: { id, name, up, high } in millimetres, `up` how far its floor is over the
// ground floor's and `high` how high its rooms are. What of a plan is on one
// level is onLevel() (floor.js).

export const SLAB = 300 // a floor's own thickness
export const MAX_LEVELS = 12
export const GROUND = { id: 'ground', name: 'Ground floor', up: 0, high: 3000 }

export const levelOf = (plan, id) => plan.levels?.find(l => l.id === id) || null
export const upOf = (plan, id) => levelOf(plan, id)?.up ?? 0
/** The level nearest to the street's: where a plan opens, and where whatever names none is. */
export const groundOf = plan => plan.levels?.reduce((a, b) => (Math.abs(b.up) < Math.abs(a.up) ? b : a)).id
/** The level next over or under one. */
export const nextTo = (plan, id, by) => plan.levels?.[plan.levels.findIndex(l => l.id === id) + by] || null

/** A plan of one floor, written without its level: everything on it is on the ground floor. */
export function oneLevel({ high = 3000, ...plan }) {
  const put = list => list?.map(i => ({ level: GROUND.id, ...i }))
  const at = p => (p ? [...p, GROUND.id] : p)
  const { door, collect, wait, ...rest } = plan.spots || {}
  const spots = { ...rest, ...(door ? { door: at(door) } : {}), ...(collect ? { collect: at(collect) } : {}), ...(wait ? { wait: wait.map(at) } : {}) }
  return { ...plan, format: 2, levels: [{ ...GROUND, high }], rooms: put(plan.rooms), walls: put(plan.walls || []), items: put(plan.items), looks: put(plan.looks || []), spots }
}
