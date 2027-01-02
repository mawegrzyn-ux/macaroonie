// src/routes/reminders.js
//
// A person's own reminders (migration 453, services/reminders.js), mounted at
// /api/reminders. Open to everyone signed in to a group, as pins and notice
// settings are: a person only ever reads and changes their own, and another's
// is not found. On a shared device the person is the one switched in with an
// office PIN (personOf()).
//
//   GET    /            { reminders, now, timezone, reaches }, soonest first
//   POST   /            { words, date, time, repeat, venue_id } -> 201
//                       repeat: { every, days | on } (its time is `time`); with
//                       one, date is the day it starts from and may be left out
//   PATCH  /:id         what changes of { words, date, time, repeat }, each on the
//                       reminder's own clock; repeat null: once more, then no more
//   POST   /:id/later   { at, minutes }, { at, tomorrow: true } or { at, until }: this time only
//   POST   /:id/done    { at }: a repeating one waits for its next time
//   DELETE /:id         gone, with its repeats
//   POST   /:id/back    { version }: one step back, while nothing has happened since
//
// at: the moment that was on the screen. When the reminder has moved on since,
// nothing changes and it comes back as it is, with moved_on.

import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { isYmd } from '../../../shared/reports/period.js'
import { LATER_MAX } from '../../../shared/reminders.js'
import {
  NOBODY, personOf, listReminders, addReminder, patchReminder, laterFor, doneFor, removeReminder, stepBack,
} from '../services/reminders.js'

const Words = z.string().max(2000)
const Day = z.string().refine(isYmd, 'There is no such day')
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Give a time, as HH:MM')
// What is wrong inside it is said by timingProblem() (shared/reports/schedule.js).
const Repeat = z.object({
  every: z.enum(['day', 'week', 'month']),
  days: z.array(z.number().int().min(1).max(7)).max(7).optional(),
  on: z.object({
    day: z.union([z.number().int().min(1).max(31), z.literal('last')]).optional(),
    week: z.string().max(10).optional(), weekday: z.number().int().min(1).max(7).optional(),
  }).optional(),
  time: z.string().max(5).optional(),
})
const At = z.string().datetime({ offset: true })

const AddBody = z.object({ words: Words, date: Day.nullable().optional(), time: Time, repeat: Repeat.nullable().optional(), venue_id: z.string().uuid().nullable().optional() })
const PatchBody = z.object({ words: Words.optional(), date: Day.optional(), time: Time.optional(), repeat: Repeat.nullable().optional() })
  .refine(b => Object.values(b).some(v => v !== undefined), 'Say what changes')
const LaterBody = z.object({ at: At.optional(), minutes: z.number().int().min(1).max(LATER_MAX).optional(), tomorrow: z.boolean().optional(), until: At.optional() })
  .refine(b => (b.minutes != null) + !!b.tomorrow + !!b.until === 1, 'Say how long to put it off, until when, or tomorrow')
const DoneBody = z.object({ at: At.optional() })
const BackBody = z.object({ version: z.number().int().min(1) })

/** { tenantId, sub, id } of a change, or why not. */
function mine(req) {
  const sub = personOf(req)
  if (!sub) throw httpError(403, 'Reminders are a person\'s own. Give your office PIN first')
  const id = req.params.id === undefined ? null : z.string().uuid().safeParse(req.params.id)
  if (id && !id.success) throw httpError(404, 'That reminder is no longer there')
  return { tenantId: req.tenantId, sub, id: id?.data }
}

export default async function reminderRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', async req => {
    if (!req.tenantId) throw httpError(400, 'Choose a restaurant group first')
  })

  app.get('/', async req => {
    const sub = personOf(req)
    if (!sub) return { ...NOBODY, now: new Date().toISOString(), timezone: null }
    const venue = z.string().uuid().optional().safeParse(req.query?.venue_id)
    if (!venue.success) throw httpError(422, 'Pick a venue')
    return listReminders(req.tenantId, sub, { venueId: venue.data ?? null })
  })

  app.post('/', async (req, reply) => {
    const { tenantId, sub } = mine(req)
    const row = await addReminder(tenantId, sub, AddBody.parse(req.body ?? {}))
    return reply.code(201).send(row)
  })

  app.patch('/:id', async req => {
    const { tenantId, sub, id } = mine(req)
    return patchReminder(tenantId, sub, id, PatchBody.parse(req.body ?? {}))
  })

  app.post('/:id/later', async req => {
    const { tenantId, sub, id } = mine(req)
    return laterFor(tenantId, sub, id, LaterBody.parse(req.body ?? {}))
  })

  app.post('/:id/done', async req => {
    const { tenantId, sub, id } = mine(req)
    return doneFor(tenantId, sub, id, DoneBody.parse(req.body ?? {}))
  })

  app.delete('/:id', async req => {
    const { tenantId, sub, id } = mine(req)
    return removeReminder(tenantId, sub, id)
  })

  app.post('/:id/back', async req => {
    const { tenantId, sub, id } = mine(req)
    return stepBack(tenantId, sub, id, BackBody.parse(req.body ?? {}).version)
  })
}
