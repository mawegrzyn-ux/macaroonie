// src/ai/decks.js
//
// Slide decks and handouts Pepper makes in its own chat (migration 363, task
// #270). The make_deck tool (tools/artifacts.js) calls makeDeck(); the route
// GET /api/ai/decks/:deckId (routes/aiDecks.js) calls loadOwnDeck() and
// deckDocument(). The checking and the HTML are shared/pepperDecks.js; this
// file keeps the versions, the sizes and the group's look.
//
//   makeDeck(ctx, input, { currency, call }) -> the tool's result: { shown, slides, _card: { deck } }
//   loadOwnDeck(req, deckId)            -> the row, when it is in the caller's own staff chat; else 404 deck_gone
//   deckDocument(tenantId, row, as)     -> the HTML ('view' for the chat's frame, 'file' for the download)
//
// A change is a new version (10 at most); { layout: 'keep', slide: n }
// copies slide n of the latest. Every make_deck call's input is replayed
// with the chat on each later request, refused and cut-off calls too, so
// the chat's make_deck inputs, as its history holds them, add up to 160 KB
// at most; past that every call is refused. A call's input as written is
// 32 KB at most, and so is the deck it makes with its kept slides filled in.

import { createHash, randomUUID } from 'node:crypto'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { ToolError } from './context.js'
import { pickByName } from './tools/util.js'
import { ArtifactError } from '../../../shared/chatArtifacts.js'
import { DiagramError } from '../../../shared/diagram.js'
import {
  normaliseDeck, deckHtml, slideLines, DeckError, DECK_RUNTIME,
  DECK_BYTES_MAX, CHAT_DECK_BYTES_MAX, DECK_VERSIONS_MAX,
} from '../../../shared/pepperDecks.js'
import { kitFromBrand } from '../../../shared/themeKit.js'
import { loadBusinessNames } from '../services/businessNamesSvc.js'
import { mediaBytes, LOGO_TYPES } from '../services/printDesignSvc.js'
import { referencePicture } from '../services/imageMakers.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const hash = text => createHash('sha256').update(text, 'utf8').digest('base64')
// The runtime never changes: its hash once (the style's is worked out on each render).
const RUNTIME_HASH = hash(DECK_RUNTIME)
const hashOf = text => (text === DECK_RUNTIME ? RUNTIME_HASH : hash(text))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isDeckId = v => UUID.test(String(v ?? ''))

const LOGO_SIDE = 480
const LOGO_BYTES_MAX = 256 * 1024
const KB = n => Math.ceil(n / 1024)
const sizeOf = value => Buffer.byteLength(JSON.stringify(value ?? {}), 'utf8')
const tooBig = n => new ToolError('This deck is too big (' + KB(n) + ' KB, ' + KB(DECK_BYTES_MAX) + ' KB at most): use fewer slides or shorter words.', 422)

const kindWords = kind => (kind === 'handout' ? 'handout' : 'slide deck')
const countWords = (kind, n) => n + (kind === 'handout' ? (n === 1 ? ' section' : ' sections') : (n === 1 ? ' slide' : ' slides'))

/**
 * Makes a deck, or the next version of one made earlier in this chat (input.deck,
 * its title). Only in Pepper's own chat. Refusals are 422 ToolErrors with
 * words for the model. call: the model's call as it wrote it ({ id, input },
 * before the tool's schema trimmed it), which is what the history keeps.
 */
export async function makeDeck(ctx, input, { currency = 'GBP', call = null } = {}) {
  if (ctx?.channel !== 'staff_chat' || !ctx.conversationId) {
    throw new ToolError('Decks can only be made in ' + ASSISTANT_NAME + '\'s own chat.', 422)
  }
  // The call's input as written: what the chat's history carries from now on.
  const bytes = sizeOf(call?.input ?? input)
  const row = await withTenant(ctx.tenantId, async tx => {
    const [chat] = await tx`
      SELECT id FROM ai_conversations
       WHERE id = ${ctx.conversationId} AND tenant_id = ${ctx.tenantId} AND channel = 'staff_chat'`
    if (!chat) throw new ToolError('Decks can only be made in ' + ASSISTANT_NAME + '\'s own chat.', 422)
    // Every make_deck input the chat's history replays, this call's too
    // (the model's message is kept before its tools run): accepted, refused
    // or cut off alike. Checked first, so a call that can never be kept is
    // never also put right for the caps.
    const calls = await tx`
      SELECT b->>'id' AS id, b->'input' AS input
        FROM ai_messages m,
             jsonb_array_elements(CASE WHEN jsonb_typeof(m.content) = 'array' THEN m.content ELSE '[]'::jsonb END) b
       WHERE m.conversation_id = ${ctx.conversationId} AND m.tenant_id = ${ctx.tenantId}
         AND m.role = 'assistant' AND b->>'type' = 'tool_use' AND b->>'name' = 'make_deck'`
    let used = calls.reduce((sum, c) => sum + sizeOf(c.input), 0)
    if (!call?.id || !calls.some(c => c.id === call.id)) used += bytes
    if (used > CHAT_DECK_BYTES_MAX) {
      throw new ToolError('This chat is full of slides: start a new chat for another deck (the decks here stay).', 422)
    }
    if (bytes > DECK_BYTES_MAX) throw tooBig(bytes)
    // The latest version of each deck in this chat.
    const decks = await tx`
      SELECT DISTINCT ON (deck_key) id, deck_key, version, title, kind, spec
        FROM ai_decks
       WHERE tenant_id = ${ctx.tenantId} AND conversation_id = ${ctx.conversationId}
       ORDER BY deck_key, version DESC`
    const changing = input?.deck
      ? pickByName(decks, input.deck, d => d.title, 'deck in this chat', 'No decks have been made in this chat yet: leave deck out to make a new one.')
      : null
    let deck
    try {
      deck = normaliseDeck(input, { previous: changing ? { kind: changing.kind, slides: changing.spec?.slides || [] } : null, currency })
    } catch (err) {
      if (err instanceof DeckError || err instanceof ArtifactError || err instanceof DiagramError) throw new ToolError(err.message, 422)
      throw err
    }
    // The deck itself, its kept slides filled in: what is stored, drawn and
    // downloaded. A change made mostly of keeps can be far bigger than its call.
    const made = sizeOf({ kind: deck.kind, title: deck.title, slides: deck.slides })
    if (made > DECK_BYTES_MAX) throw tooBig(made)
    const same = decks.find(d => d.title.trim().toLowerCase() === deck.title.toLowerCase() && d.deck_key !== changing?.deck_key)
    if (same) {
      throw new ToolError('A deck called "' + same.title + '" is already in this chat: to change it, set deck to its title; for a new one, give it another title.', 422)
    }
    if (changing && changing.version >= DECK_VERSIONS_MAX) {
      throw new ToolError('This deck has ' + DECK_VERSIONS_MAX + ' versions, the most kept. Make a new deck with a new title, writing out its slides.', 422)
    }
    const [kept] = await tx`
      INSERT INTO ai_decks (tenant_id, conversation_id, deck_key, version, title, kind, spec, bytes)
      VALUES (${ctx.tenantId}, ${ctx.conversationId}, ${changing ? changing.deck_key : randomUUID()},
              ${changing ? changing.version + 1 : 1}, ${deck.title}, ${deck.kind}, ${tx.json({ slides: deck.slides })}, ${bytes})
      RETURNING id, version, title, kind`
    return { ...kept, deck }
  })
  const count = row.deck.slides.length
  return {
    shown: 'The ' + kindWords(row.kind) + ' "' + row.title + '" (version ' + row.version + ', ' + countWords(row.kind, count) + ') is on screen in the chat, with full screen and Download .html.',
    slides: slideLines(row.deck),
    // The chat's card (display()); never sent to the model.
    _card: { deck: { id: row.id, version: row.version, title: row.title, kind: row.kind, count } },
  }
}

/** A deck in the caller's own staff chat (the rule ownConversation() keeps for chats); else 404. */
export async function loadOwnDeck(req, deckId) {
  if (!isDeckId(deckId)) throw httpError(404, 'Deck not found', { code: 'deck_gone' })
  const [row] = await withTenant(req.tenantId, tx => tx`
    SELECT d.id, d.version, d.title, d.kind, d.spec
      FROM ai_decks d
      JOIN ai_conversations c ON c.id = d.conversation_id AND c.tenant_id = d.tenant_id
     WHERE d.id = ${deckId} AND d.tenant_id = ${req.tenantId}
       AND c.channel = 'staff_chat' AND c.user_sub = ${req.user?.sub ?? ''}`)
  if (!row) throw httpError(404, 'Deck not found', { code: 'deck_gone' })
  return row
}

// The group's logo for a title slide: its Media library file at
// tenant_site.logo_url (found with the tenant's id, as logoBitmap() finds
// it), made 480 px at most and embedded as data. Left out (the brand name
// shows alone) when missing, unreadable, not a PNG or JPEG after resizing,
// or over 256 KB. Read outside the transaction: a file on S3 takes a fetch.
async function logoOf(item) {
  if (!item || !LOGO_TYPES.has(item.mimetype)) return null
  try {
    const bytes = await mediaBytes(item)
    const small = bytes ? await referencePicture(bytes, { side: LOGO_SIDE }) : null
    if (!small || !['image/png', 'image/jpeg'].includes(small.mimetype) || small.buffer.length > LOGO_BYTES_MAX) return null
    return { mimetype: small.mimetype, base64: small.buffer.toString('base64') }
  } catch {
    return null
  }
}

/** The deck's HTML in the group's colours, name and logo. as: 'view' or 'file'. */
export async function deckDocument(tenantId, row, as) {
  const { site, names, item } = await withTenant(tenantId, async tx => {
    const [site] = await tx`SELECT theme, logo_url FROM tenant_site WHERE tenant_id = ${tenantId}`
    const names = await loadBusinessNames(tx, tenantId)
    const [item] = site?.logo_url
      ? await tx`SELECT id, url, mimetype FROM media_items WHERE tenant_id = ${tenantId} AND url = ${site.logo_url} LIMIT 1`
      : []
    return { site, names, item }
  })
  const look = kitFromBrand({ theme: site?.theme || {} })
  const logo = await logoOf(item)
  return deckHtml(
    { title: row.title, kind: row.kind, slides: row.spec?.slides || [] },
    { look, brand: names?.brand?.name || '', logo, as, hash: hashOf },
  )
}
