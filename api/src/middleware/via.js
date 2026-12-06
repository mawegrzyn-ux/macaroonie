// src/middleware/via.js
//
// The "called by Pepper" mark, for any area. Pepper's tools call the admin
// routes in-process, as the person (src/ai/context.js callApi(), which always
// sends the internal-call secret). A tool that wants its call recorded as
// Pepper's adds AS_PEPPER to the request's headers; the route asks
// viaPepper(req). The header alone is never believed: only beside the
// internal-call secret, which never leaves the server, so a browser can't
// mark its own calls as Pepper's (or dodge a limit kept for Pepper).
//
// Used by the reports (runs Pepper asks for are recorded as Pepper's and
// limited per person, src/reports/access.js) and the website (a publish by
// Pepper is recorded as "Pepper, for <person>", website_publishes.how).

import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from './auth.js'

export const PEPPER_HEADER = 'x-maca-via'

// The headers a Pepper tool adds to a call it wants marked as Pepper's.
export const AS_PEPPER = Object.freeze({ [PEPPER_HEADER]: 'pepper' })

/** 'pepper' when the request is Pepper's own in-process call carrying the mark, else null. */
export const viaPepper = req =>
  (req.headers[INTERNAL_CALL_HEADER] === INTERNAL_CALL_SECRET && req.headers[PEPPER_HEADER] === 'pepper' ? 'pepper' : null)
