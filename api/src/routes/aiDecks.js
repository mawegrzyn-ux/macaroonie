// src/routes/aiDecks.js — mounted at /api/ai/decks
//
// The slide decks and handouts Pepper makes in its own chat (migration 363,
// make_deck, src/ai/decks.js). Under /api/ai with Pepper's other routes.
//
//   GET /:deckId?as=view|file   -> { id, version, title, kind, count, html }
//       Only the person whose chat it is (as GET /api/ai/conversations/:id),
//       Pepper view. html is the whole document, drawn on each GET from the
//       kept slides in the group's colours, name and logo: as=view (the
//       default) for the chat's sandboxed srcdoc frame (a slide deck shows
//       one slide and carries the one hash-pinned script), as=file for
//       Download .html (every slide one under another, no script). Answered
//       as JSON, never as a page: the admin puts html only in a sandboxed
//       srcdoc frame or a Blob saved as a file.
//       404 { code: 'deck_gone' } for a deck that isn't the caller's, is gone
//       or isn't an id; 400 for an `as` outside the two.

import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { loadOwnDeck, deckDocument } from '../ai/decks.js'
import { DECK_MODES } from '../../../shared/pepperDecks.js'

export default async function aiDeckRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/:deckId', { preHandler: requirePermission('ai_assistant', 'view') }, async (req, reply) => {
    const as = req.query?.as ?? 'view'
    if (!DECK_MODES.includes(as)) throw httpError(400, 'as is view or file')
    const row = await loadOwnDeck(req, req.params.deckId)
    const html = await deckDocument(req.tenantId, row, as)
    reply
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', 'sandbox; default-src \'none\'')
    return { id: row.id, version: row.version, title: row.title, kind: row.kind, count: row.spec?.slides?.length || 0, html }
  })
}
