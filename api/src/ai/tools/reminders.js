// src/ai/tools/reminders.js
//
// A person's own reminders by chat (migration 453, shared/reminders.js):
// "remind me at five to ring the gas man".
//
//   remind_me         set one, once or repeating                  reversible (Undo takes it off)
//   my_reminders      what waits, what has gone off, where they reach      read
//   change_reminder   other words, another time, put off, done, stop       reversible
//
// Everything goes through /api/reminders (routes/reminders.js) as the person.
// Private (`private: true`): Done by Pepper shows the words to nobody else
// (GET /api/ai/done), the card's title never holds them, and the audit row
// keeps only when it is for. So these tools write their audit themselves
// (kept()) and never with an error's text, which may list the person's others.
//
// Not by chat on a shared device: its chats, cards and For review are the
// signed-in account's, so the words would be there for whoever holds it next.
// Home shows a person theirs there with their office PIN.

import { z } from 'zod'
import { ToolError, callApi, isStaff, audit } from '../context.js'
import {
  venueFor, tenantVenueList, VenueText, RealDate, TimeStr, TimingInput, timingOf, pickByName, plural, cardStamp, sameAsCard, SeenPin, PinnedId, addDays,
} from './util.js'
import { inQuietHours } from '../../services/notices.js'
import { DEVICE_HEADER } from '../../middleware/sharedDevice.js'
import {
  WORDS_MAX, LATER_MAX, DEFAULT_ZONE, clock, wholeMinute, momentOf, momentText, shortMoment, dueText, repeatText, placeOf, firstMoment,
  changeReminder, laterReminder, doneReminder, hasGoneOff, isNight,
} from '../../../../shared/reminders.js'

export { reminderTools as tools }
export const order = 146
export const sections = {
  reminders: { label: 'Their own reminders', open: true },
}
export const promptLines = [
  'Reminders: remind_me tells the person asking, at a time, and does nothing else. It is for them alone: it can\'t remind anyone else, ' +
    'a guest or the next shift, and never carries out the thing itself. Nothing is set until they press Confirm. "What have I got to ' +
    'remember?" is my_reminders; "that\'s done", "push it back an hour" and "stop that one" about a reminder are change_reminder.',
]

const URL = '/api/reminders'
const RepeatInput = TimingInput.omit({ time: true })
const Minutes = z.number().int().min(1).max(LATER_MAX)

function own(ctx) {
  if (!isStaff(ctx)) throw new ToolError('Not available here', 403)
  if (ctx.auth?.shared?.[DEVICE_HEADER]) {
    throw new ToolError('Reminders are private, and this chat is shared by everyone who uses this device, so they can\'t be set or read here. ' +
      'They can set one on Home here with their office PIN, or ask from their own phone or computer.', 403)
  }
}

/** The audit row of a private change: that it was made and when it is for, never the words. */
async function kept(ctx, tool, when, fn) {
  try {
    const out = await fn()
    await audit(ctx, { tool, input: when, ok: true, result: { message: out.message } })
    return out
  } catch (err) {
    await audit(ctx, { tool, input: when, ok: false, result: { error: 'It didn\'t go through.' } })
    throw err
  }
}

/** The clock "at five" is on: the venue named, or the one clock all the person's venues share. */
async function clockOf(ctx, text) {
  if (text) { const v = await venueFor(ctx, text); return { zone: v.timezone || DEFAULT_ZONE, venue_id: v.id } }
  const venues = await tenantVenueList(ctx)
  const zones = new Set(venues.map(v => v.timezone || DEFAULT_ZONE))
  if (zones.size > 1) throw new ToolError('The venues are in different time zones. Which one\'s clock: ' + venues.map(v => v.name).join(', ') + '?', 422)
  return { zone: [...zones][0] || DEFAULT_ZONE, venue_id: venues[0]?.id ?? null }
}

/** Where it will reach them, in a line, from what the routes know now. */
function reachLine(r) {
  const shows = 'on Home and at the top of Macaroonie'
  if (r.devices) return 'Comes to ' + plural(r.devices, 'device') + ' with your notices on, and shows ' + shows
  return 'Shows ' + shows + ' only: ' + ({
    off: 'your notices are switched off', failing: 'the last notice to your device didn\'t arrive', practice: 'a practice group sends no notices',
  }[r.why] || 'notices aren\'t on for any of your own devices') + (r.why === 'practice' ? '' : ' (Settings, My notices)')
}

/** What to look at twice: a time in the night, and "tomorrow" said after midnight. */
function timeWarnings(at, zone, reaches, now, { date = null } = {}) {
  const c = clock(at, zone), here = clock(now, zone)
  const out = []
  if (isNight(c.time) || inQuietHours(c.time, reaches.quiet_from, reaches.quiet_to)) {
    out.push('That is ' + c.time + (isNight(c.time) ? ', in the night' : ', in your quiet hours') + '. A reminder comes in quiet hours too.')
  }
  if (date && here.time < '04:00' && date === addDays(here.date, 1)) {
    out.push('It is past midnight, so tomorrow is ' + momentText(at, zone).split(' at ')[0] + '. For later today, change the day.')
  }
  return out
}

const TIMES = 'A bare hour is the next one that comes round in waking hours: "at five" said at 14:00 is 17:00, never 05:00; ask when it is unclear. ' +
  'With no time said: morning is 09:00, lunchtime 12:00, afternoon 15:00, evening 18:00, and say which you took. For "after service" or ' +
  '"when it\'s quiet", ask what time: the app doesn\'t know when that is.'

/** A new reminder worked out: what the routes are sent, and what the card says. */
async function planNew(ctx, input) {
  own(ctx)
  if (input.in_minutes != null && (input.date || input.time || input.repeat)) throw new ToolError('Give in_minutes, or a day and time, not both.', 422)
  const now = new Date()
  const { zone, venue_id } = await clockOf(ctx, input.venue)
  const { reaches } = await callApi(ctx, 'GET', URL)
  let { date = null, time = null } = input
  let rolled = false
  if (input.in_minutes != null) ({ date, time } = clock(wholeMinute(now.getTime() + input.in_minutes * 60_000), zone))
  if (!time) throw new ToolError('Ask what time: a reminder needs one.', 422)
  const repeat = input.repeat ? timingOf({ ...input.repeat, time }) : null
  if (!date && !repeat) {
    date = clock(now, zone).date
    // "At five" once five has gone is tomorrow's.
    if (momentOf(date, time, zone) <= now) { date = addDays(date, 1); rolled = true }
  }
  const first = firstMoment({ date, time, repeat, zone }, now)
  if (first.problem) throw new ToolError(first.problem + '.', 422)
  const place = input.venue && zone !== DEFAULT_ZONE ? ' (' + placeOf(zone) + ' time)' : ''
  return {
    now, zone, at: first.at, when: momentText(first.at, zone) + place, short: shortMoment(first.at, zone, now),
    repeats: repeatText(first.repeat), reach: reachLine(reaches),
    notes: [
      ...(rolled ? [time + ' has gone by today, so this is tomorrow.'] : []),
      ...timeWarnings(first.at, zone, reaches, now, { date: rolled || repeat ? null : date }),
    ],
    body: { words: input.reminder, date: clock(first.at, zone).date, time, ...(repeat ? { repeat } : {}), ...(venue_id ? { venue_id } : {}) },
  }
}

const whenOf = r => momentText(r.at, r.timezone)
const nextOf = r => (r.repeat ? 'It comes again on ' + whenOf(r) + '.' : '')

/** The person's reminder the words name; none said: the only one that has gone off. */
function pick(list, text) {
  if (!list.length) throw new ToolError('They have no reminders waiting.', 404)
  if (text) return pickByName(list, text, r => r.words, 'reminder')
  const due = list.filter(r => r.due)
  if (due.length === 1) return due[0]
  throw new ToolError((due.length ? 'More than one has gone off' : 'None has gone off') + '. Which one: ' + list.slice(0, 20).map(r => r.words).join(', ') + '?', 422)
}

/** One change worked out: the reminder, what the routes are sent, and how it will be. */
async function planChange(ctx, input) {
  own(ctx)
  const now = new Date()
  const { reminders, reaches } = await callApi(ctx, 'GET', URL)
  const r = input.id ? reminders.find(x => x.id === input.id) : pick(reminders, input.reminder)
  if (!r) throw new ToolError('That reminder is no longer there.', 404)
  const row = { ...r }
  const stamp = cardStamp([r.id, r.words, r.at, r.repeat])
  const unused = { change: ['minutes', 'tomorrow'], later: ['new_words', 'date', 'time', 'repeat'], done: ['new_words', 'date', 'time', 'repeat', 'minutes', 'tomorrow'], stop: ['new_words', 'date', 'time', 'repeat', 'minutes', 'tomorrow'] }[input.action]
  const extra = unused.filter(k => input[k] !== undefined && input[k] !== false)
  if (extra.length) throw new ToolError('With action ' + input.action + ', leave out ' + extra.join(', ') + '.', 422)
  const base = { r, stamp, reaches, now, zone: r.timezone }
  if (input.action === 'stop') return { ...base, title: 'Stop this reminder?', label: 'Stop it', says: 'It won\'t come again.', send: () => callApi(ctx, 'DELETE', URL + '/' + r.id) }
  if (input.action === 'done') {
    const { set } = doneReminder(row, now)
    return {
      ...base, title: 'Tick this reminder off?', label: 'Done',
      says: r.repeat ? 'Done for this time. Next: ' + momentText(set.at, r.timezone) + '.' : 'Done. It won\'t come again.',
      send: () => callApi(ctx, 'POST', URL + '/' + r.id + '/done', { body: { at: r.at } }),
    }
  }
  let out, body, url
  if (input.action === 'later') {
    if ((input.minutes != null) === !!input.tomorrow) throw new ToolError('Say how long to put it off (minutes), or tomorrow.', 422)
    body = { at: r.at, ...(input.tomorrow ? { tomorrow: true } : { minutes: input.minutes }) }
    out = laterReminder(row, body, now)
    url = ['POST', URL + '/' + r.id + '/later']
  } else {
    // The repeat in its stored shape: its time is the one given, else its own.
    const time = input.time ?? r.repeat?.time ?? r.time
    body = {
      ...(input.new_words !== undefined ? { words: input.new_words } : {}),
      ...(input.date !== undefined ? { date: input.date } : {}), ...(input.time !== undefined ? { time: input.time } : {}),
      ...(input.repeat === undefined ? {} : { repeat: input.repeat === 'once' ? null : timingOf({ ...input.repeat, time }) }),
    }
    if (!Object.keys(body).length) throw new ToolError('Say what changes: the words, the day, the time or how it repeats.', 422)
    out = changeReminder(row, body, now)
    url = ['PATCH', URL + '/' + r.id]
  }
  if (out.problem) throw new ToolError(out.problem + '.', 422)
  const after = { ...row, ...out.set }
  const moved = new Date(after.at).getTime() !== new Date(r.at).getTime()
  return {
    ...base, after, moved, title: input.action === 'later' ? 'Put this reminder off?' : 'Change this reminder?', label: input.action === 'later' ? 'Put it off' : 'Change',
    only: input.action === 'later' && r.repeat ? 'Only this time: then ' + repeatText(r.repeat).replace(/^./, c => c.toLowerCase()) + ' as before.' : null,
    send: () => callApi(ctx, url[0], url[1], { body }),
  }
}

const faceOf = r => [r.words, momentText(r.at, r.timezone), repeatText(r.repeat) || 'Once']

export const reminderTools = [
  {
    name: 'remind_me',
    private: true,
    class: 'reversible',
    title: 'Set a reminder',
    description:
      'Sets a reminder for the person asking, at a time: "remind me at five to ring the gas man", "in 20 minutes", "every Monday at 9". It comes ' +
      'to their own phone or computer where their notices are on, and shows on Home and at the top of every page until they tick it off. Private: ' +
      'nobody else sees it. It only tells them: it never does the thing, and there is no reminder for anyone else, a guest or the next shift ' +
      '(say so). Something to send now: send_notice. A report by email: schedule_report. When something happens: make_rule. A repair everyone ' +
      'should see: add_hs_action. ' + TIMES,
    preconditions: ['A time, or in how many minutes.'],
    input: z.object({
      reminder: z.string().trim().min(1).max(WORDS_MAX).describe('What to be reminded of, in their words, as they will read it: "Ring the gas man"'),
      date: RealDate.optional().describe('YYYY-MM-DD. Leave out when they name only a time: it is today, or tomorrow once that time has gone. With repeat: the day it starts from'),
      time: TimeStr.optional().describe('HH:MM, 24-hour, at the venue'),
      in_minutes: Minutes.optional().describe('Instead of date and time: this many minutes from now ("in an hour" is 60)'),
      repeat: RepeatInput.optional().describe('Only when they want it again and again, with time'),
      venue: VenueText.describe('Only when the venues are in different time zones: whose clock the time is on'),
    }),
    confirm: true,
    editable: { reminder: { label: 'Remind me to', kind: 'text' }, date: { label: 'Day', kind: 'date' }, time: { label: 'Time', kind: 'time' } },
    async inverse(ctx, undo) {
      await callApi(ctx, 'DELETE', URL + '/' + undo.id).catch(err => { if (err?.status !== 404) throw err })
      return { message: 'The reminder is off.' }
    },
    async describe(ctx, input) {
      const p = await planNew(ctx, input)
      return {
        title: 'Remind you ' + p.short + '?',
        lines: [input.reminder, p.when, ...(p.repeats ? [p.repeats] : []), p.reach],
        ...(p.notes.length ? { warningTitle: 'Check the time', warnings: p.notes } : {}),
        confirmLabel: 'Set it',
        // The moment itself: "in 20 minutes" and "at five" are worked out once, when they were said.
        pin: { date: p.body.date, time: p.body.time, in_minutes: undefined },
      }
    },
    async run(ctx, input) {
      const p = await planNew(ctx, input)
      return kept(ctx, 'remind_me', { at: p.at.toISOString(), repeats: p.repeats }, async () => {
        const r = await callApi(ctx, 'POST', URL, { body: p.body })
        return {
          set: true, reminder: r.words, when: whenOf(r), ...(p.repeats ? { repeats: p.repeats } : {}), where: p.reach,
          ...(p.notes.length ? { to_look_at: p.notes } : {}),
          message: 'Set for ' + whenOf(r) + '.', _undo: { id: r.id },
        }
      })
    },
  },

  {
    name: 'my_reminders',
    private: true,
    activity: 'Looked at your reminders',
    title: 'Your reminders',
    description:
      'The reminders the person has set for themselves: what each says, when it comes, how it repeats, which have gone off and wait to be ticked off, ' +
      'and where they reach them. For "what have I got to remember?" and "what did I ask you to remind me of?". Their tasks at a venue are my_tasks.',
    input: z.object({}),
    readOnly: true,
    async run(ctx) {
      own(ctx)
      const now = new Date()
      const { reminders, reaches } = await callApi(ctx, 'GET', URL)
      return {
        reminders: reminders.map(r => ({
          reminder: r.words,
          ...(r.due ? {
            gone_off: dueText(r.at, r.timezone, now),
            told: r.reached ? 'A notice went to ' + plural(r.reached, 'device') : 'Shown in Macaroonie only: no notice was sent',
          } : { when: whenOf(r) }),
          ...(r.repeat_text ? { repeats: r.repeat_text } : {}),
        })),
        where: reachLine(reaches),
        ...(reminders.length ? {} : { note: 'None waiting. What is to be done at a venue today is my_tasks.' }),
      }
    },
  },

  {
    name: 'change_reminder',
    private: true,
    class: 'reversible',
    title: 'Change a reminder',
    description:
      'Changes one of the person\'s own reminders, found by its words, or left out: the one that has just gone off. action: change (new words, day, ' +
      'time or repeat), later (put off: minutes, from now once it has gone off, else from its own time, or tomorrow at the same time; a repeating one ' +
      'moves this time only), done ("that\'s done": a repeating one waits for its next time) or stop (gone for good, with its repeats). "Just once ' +
      'more" is change with repeat once. Undo puts it back. A task on Home\'s list (a fridge check) is not a reminder. ' + TIMES,
    preconditions: ['The reminder is one of theirs that is waiting or has gone off.'],
    input: z.object({
      reminder: z.string().trim().min(1).max(WORDS_MAX).optional().describe('A few of its words. Leave out for the one that has just gone off'),
      action: z.enum(['change', 'later', 'done', 'stop']),
      new_words: z.string().trim().min(1).max(WORDS_MAX).optional(),
      date: RealDate.optional().describe('With change: another day, YYYY-MM-DD'),
      time: TimeStr.optional().describe('With change: another time, HH:MM; on a repeating one, every time from now on'),
      repeat: z.union([RepeatInput, z.literal('once')]).optional().describe('With change: how it repeats from now on, or once to stop it repeating'),
      minutes: Minutes.optional().describe('With later: how many minutes'),
      tomorrow: z.boolean().optional().describe('With later: tomorrow, at its own time'),
      id: PinnedId,
      seen: SeenPin,
    }),
    confirm: true,
    async inverse(ctx, undo) {
      const r = await callApi(ctx, 'POST', URL + '/' + undo.id + '/back', { body: { version: undo.version } })
      return { message: 'The reminder is as it was: ' + (r.due ? 'due ' : '') + whenOf(r) + '.' }
    },
    async describe(ctx, input) {
      const p = await planChange(ctx, input)
      const warnings = p.moved ? timeWarnings(p.after.at, p.zone, p.reaches, p.now, { date: input.date ?? (input.tomorrow ? clock(p.after.at, p.zone).date : null) }) : []
      return {
        title: p.title,
        ...(p.after ? { lines: [...(p.only ? [p.only] : [p.r.words])], before: faceOf(p.r), after: faceOf(p.after) } : { lines: [p.r.words, p.says] }),
        ...(warnings.length ? { warningTitle: 'Check the time', warnings } : {}),
        confirmLabel: p.label,
        pin: { id: p.r.id, seen: p.stamp },
      }
    },
    async run(ctx, input) {
      const p = await planChange(ctx, input)
      sameAsCard(input, p.stamp, 'The reminder')
      return kept(ctx, 'change_reminder', { action: input.action, ...(p.after ? { at: new Date(p.after.at).toISOString() } : {}) }, async () => {
        const r = await p.send()
        if (r.moved_on) return { changed: false, message: 'It had already moved on, so nothing changed. ' + whenOf(r) + '.' }
        const message = input.action === 'stop' ? 'Stopped. It won\'t come again.'
          : input.action === 'done' ? (r.repeat ? 'Done for this time. ' + nextOf(r) : 'Done.')
          : 'It is now for ' + whenOf(r) + (r.repeat_text ? ', ' + r.repeat_text.replace(/^./, c => c.toLowerCase()) : '') + '.'
        return { changed: true, reminder: r.words, message, _undo: { id: r.id, version: r.version } }
      })
    },
  },
]
