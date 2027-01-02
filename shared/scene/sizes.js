// How much a floor plan may hold, kept apart so that the check (plan.js) needs
// nothing of the designer's (rooms.js, edit.js).

export const MAX_ROOMS = 60
export const MAX_WALLS = 400
export const MAX_THINGS = 400
export const MAX_CORNERS = 200 // of one room
export const MAX_POINTS = 60 // corners of one piece of wall
export const MAX_PARTS = 8 // of one thing, each in a colour of its own

/** A plan that holds no more than may be saved. */
export const holds = plan => plan.rooms.length <= MAX_ROOMS && plan.walls.length <= MAX_WALLS && plan.items.length <= MAX_THINGS && plan.rooms.every(r => r.outline.length <= MAX_CORNERS)
export const COLDEST = -40 // what a cold room can be set to, in degrees
export const WARMEST = 15
export const SIDES = ['front', 'right', 'back', 'left'] // of an oblong thing, as someone in front of it sees them
export const MAX_RAISED = 900 // how high a raised floor can be, in millimetres
/** How a balustrade can look: posts under a rail, upright bars, rails along it, glass, or solid. */
export const DESIGNS = ['posts', 'bars', 'rails', 'glass', 'panel']
/** On which sides stairs have one of their own, as one goes up: unset is both. */
export const HANDRAILS = ['left', 'right', 'none']
export const MAX_COLD_WAYS = 8 // doors of other cold rooms that come out in one
