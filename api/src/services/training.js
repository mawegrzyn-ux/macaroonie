// src/services/training.js
//
// Training venues (venues.is_training, migration 443; docs/PRACTICE_LOCATION.md
// 9): ordinary venues whose figures aren't in a report or a total of every
// venue unless somebody picks them. Not a practice copy: it is in every list,
// prints, and sends what it sends.
//
//   trainingLeftOut(tenantId, picked)  the ones to leave out when `picked` are the
//                       venues asked for, by id or lower case name: [{ id, name }]. None at a practice
//                       copy, nor for someone whose venues are all for training
//   leavingOut(ids, fn)  (config/venueLimit.js) work that doesn't see them: the
//                       database hides their rows, so no query needs to know
//   leaveTrainingOut    a route's preHandler, after sign-in: a read that adds the
//                       venues together leaves them out unless ?venue_id= says
//                       which venue. req.trainingLeftOut has them, for the answer
//
// A new route or job that adds venues' sales together takes one of the two.

import { withTenant } from '../config/db.js'
import { practiceNow } from '../config/venueLimit.js'

export async function trainingLeftOut(tenantId, picked = []) {
  if (practiceNow() !== null) return []
  const venues = await withTenant(tenantId, tx => tx`SELECT id::text AS id, name, is_training FROM venues WHERE tenant_id = ${tenantId} ORDER BY name`)
  const training = venues.filter(v => v.is_training)
  return training.length < venues.length ? training.filter(v => !picked.includes(v.id) && !picked.includes(v.name.toLowerCase())).map(({ id, name }) => ({ id, name })) : []
}

export async function leaveTrainingOut(req) {
  req.trainingLeftOut = req.query?.venue_id ? [] : await trainingLeftOut(req.tenantId)
  req.venuesLeftOut = req.trainingLeftOut.map(v => v.id)
}

/** What a report or a page says about it. */
export const leftOutWords = left => (left.length
  ? 'Without ' + left.map(v => v.name).join(' and ') + (left.length === 1 ? ', which is for training. Pick that venue to see it' : ', which are for training. Pick those venues to see them') : null)
