// src/venueAccess/modules.js
//
// The most someone limited to certain venues has on a module that is the whole
// group's, whatever their role says (docs/VENUE_ACCESS.md 4). It is what the
// menu, the pages, Pepper's tools and the reports they are offered go by; the
// routes refuse by their own answers (index.js). Any other module keeps the
// role's level: its work is at a venue.

import { currentLimit } from '../config/venueLimit.js'
import { PERMISSION_RANK } from '../config/modules.js'

export const MOST = {
  // Shared by every venue: seen, not changed.
  menus: 'view', recipes: 'view', costing: 'view', website: 'view', email_templates: 'view', promotions: 'view',
  purchasing_setup: 'view', settings: 'view', nav_designer: 'view', team: 'view',
  // Its figures are the group's (a member's spend, what is owed on vouchers), or it isn't ready.
  loyalty: 'none', loyalty_members: 'none', vouchers: 'none', allergens: 'none', remote_access: 'none', test_data: 'none',
}

export const mostFor = (limit, key, level) =>
  (limit !== null && MOST[key] && PERMISSION_RANK[level] > PERMISSION_RANK[MOST[key]] ? MOST[key] : level)
/** The level of whoever is being served now. */
export const mostNow = (key, level) => mostFor(currentLimit(), key, level)
export const mostOfAll = (limit, levels) => Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, mostFor(limit, k, v)]))
