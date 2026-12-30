// src/routes/displayApi.js
//
// Customer displays, the devices' side (migration 440, docs/CUSTOMER_DISPLAY.md 4):
// registered inside posApi.js's device scope, so every route has req.posDevice.
// A display's design and words are its GET /pos-api/config.
//
//   POST /pos-api/display/show     (till, kiosk) { n, view } what its guest sees now
//   GET  /pos-api/display/now      (display) the same, asked for (it is pushed too); ?w=&h= its own screen
//   POST /pos-api/display/entries  (display) what a guest entered
//   POST /pos-api/display/ask      (till) { kind, check_id, question_id? } ask the guest for something
//   GET  /pos-api/display/ask      (till) how that stands
//   POST /pos-api/display/ask/end  (till) stop asking

import { z } from 'zod'
import { httpError } from '../middleware/error.js'
import { withTenant } from '../config/db.js'
import { show, nowFor, askGuest, askNow, endAsk, takeEntry } from '../services/displaySvc.js'
import { STAGES, ASK_KINDS, ENTRY_KINDS, MAX_VIEW_LINES } from '../../../shared/customerDisplay.js'

const CHECK_ID = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'A check id')
const REF = z.string().max(64)
const PENCE = z.number().int().min(-100_000_000).max(100_000_000)
const Row = z.object({ label: z.string().max(200), amount: PENCE })
// Strict on purpose: nothing about a guest or a member of staff goes to a screen that faces the public.
const View = z.union([
  z.object({ stage: z.literal('idle') }).strict(),
  z.object({
    stage: z.enum(STAGES.filter(s => s !== 'idle')),
    check_id: CHECK_ID.nullable(), order_no: z.number().int().nullable(),
    lines: z.array(z.object({
      id: REF, qty: z.number().int().min(1).max(999), name: z.string().max(200), total: PENCE,
      parts: z.array(z.object({ text: z.string().max(200), price: PENCE }).strict()).max(30),
    }).strict()).max(MAX_VIEW_LINES),
    offs: z.array(Row).max(40), adds: z.array(Row).max(40),
    subtotal: PENCE, total: PENCE, paid: PENCE, left: PENCE, change: PENCE,
  }).strict(),
])
const LIMIT = max => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } })
const only = (d, kinds, words) => { if (!kinds.includes(d.kind)) throw httpError(403, words) }

/** submit(req, device, event): the event through the venue's sequencer (posApi.js takeEvents()). */
export function displayDeviceRoutes(scoped, { submit }) {
  scoped.post('/display/show', { bodyLimit: 256 * 1024, ...LIMIT(600) }, async req => {
    only(req.posDevice, ['terminal', 'kiosk'], 'Only a till or a kiosk has a customer display')
    return show(req.posDevice, z.object({ n: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), view: View }).parse(req.body))
  })

  const screens = new Map()   // the size each display said last, so it is written when it changes
  scoped.get('/display/now', LIMIT(120), async req => {
    const d = req.posDevice
    only(d, ['display'], 'Only a customer display asks for this')
    const { w, h } = z.object({ w: z.coerce.number().int().min(1).max(20000).optional(), h: z.coerce.number().int().min(1).max(20000).optional() }).parse(req.query)
    if (w && h && screens.get(d.id) !== w + 'x' + h) {
      screens.set(d.id, w + 'x' + h)
      await withTenant(d.tenant_id, tx => tx`
        UPDATE pos_devices SET info = COALESCE(info, '{}'::jsonb) || ${tx.json({ width: w, height: h })} WHERE id = ${d.id} AND tenant_id = ${d.tenant_id}`)
    }
    return nowFor(d)
  })

  scoped.post('/display/entries', { bodyLimit: 256 * 1024, ...LIMIT(30) }, async req => {
    only(req.posDevice, ['display'], 'Only a customer display sends this')
    const body = z.object({
      kind: z.enum(ENTRY_KINDS),
      check_id: CHECK_ID.nullable().optional(),
      ask_id: CHECK_ID.nullable().optional(),
      email: z.string().max(254).nullable().optional(),
      agreed: z.boolean().optional(),
      question_id: REF.nullable().optional(),
      answer: z.string().max(40).nullable().optional(),
      signature: z.object({ strokes: z.array(z.array(z.number()).max(8000)).max(200) }).nullable().optional(),
    }).parse(req.body)
    if (body.kind === 'none' && !body.ask_id) throw httpError(400, 'Nothing was asked')
    return takeEntry(req.posDevice, body, event => submit(req, req.posDevice, event))
  })

  const till = req => { only(req.posDevice, ['terminal'], 'Only a till asks its guest for something'); return req.posDevice }
  scoped.post('/display/ask', LIMIT(60), async req => askGuest(till(req), z.object({
    kind: z.enum(ASK_KINDS), check_id: CHECK_ID, question_id: REF.nullable().optional(),
  }).parse(req.body)))
  scoped.get('/display/ask', LIMIT(240), async req => askNow(till(req)))
  scoped.post('/display/ask/end', LIMIT(60), async req => endAsk(till(req)))
}
