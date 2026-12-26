// src/venueAccess/index.js
//
// What each signed-in route does for someone limited to certain venues
// (docs/VENUE_ACCESS.md 3), one file per area. A route with no answer is
// refused, and api/test/venue-sweep.test.mjs fails until it has one.
//
//   open(...)     may be used: the database gives it only the person's venues.
//                 Not for a route that reads an outside account, reads in
//                 system mode, or changes something every venue shares
//   group(...)    refused: it changes something every venue shares
//   later(...)    refused: not ready for a limited person yet
//   except(...)   body fields that may name another venue (a transfer's other end)

import { files } from './files.js'

const ANSWERS = new Map()
for (const { answers } of files) {
  for (const [route, answer] of Object.entries(answers)) {
    if (ANSWERS.has(route)) throw new Error('venueAccess: two answers for ' + route)
    ANSWERS.set(route, answer)
  }
}

export const answerFor = (method, url) => ANSWERS.get(method + ' ' + url) ?? null
export const allAnswers = () => new Map(ANSWERS)
