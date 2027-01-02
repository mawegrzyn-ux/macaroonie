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
  tenantVenueList, VenueText, RealDate, TimeStr, TimingInput, timingOf, pickByName, plural, cardStamp, sameAsCard, SeenPin, PinnedId, addDays,
} from './util.js'
import { inQuietHours } from '../../services/notices.js'
import { DEVICE_HEADER } from '../../middleware/sharedDevice.js'
import {
  WORDS_MAX, LATER_MAX, DEFAULT_ZONE, clock, wholeMinute, momentOf, momentText, dueText, repeatText, placeOf, firstMoment,
  changeReminder, laterReminder, doneReminder, hasGoneOff, isNight,
} from '../../../../shared/reminders.js'
import { nextRunAt, runsOn } from '../../../../shared/reports/schedule.js'

export { reminderTools as tools }
export const order = 146
export const sections = {
  reminders: { label: 'Their own reminders', open: true },
}
export const promptLines = [
  'Reminders: remind_me tells the person asking, at a time, and does nothing else. It is for them alone: it can\'t remind anyone else, ' +
    'a guest or the next shift, and never carries out the thing itself. "What have I got to ' +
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

/**
 * The clock "at five" is on: the venue named, or the one clock all the person's venues share. any: it makes no
 * odds ("in ten minutes"). pin: what the card keeps of it, when the clocks differ. The venue is never remembered
 * for the record (venueFor() would): a private reminder isn't one venue's.
 */
async function clockOf(ctx, text, { any = false } = {}) {
  const venues = await tenantVenueList(ctx)
  const mixed = new Set(venues.map(v => v.timezone || DEFAULT_ZONE)).size > 1
  let v = venues[0]
  if (text) {
    v = venues.find(x => x.id === text)
    if (!v && /^[0-9a-f-]{36}$/i.test(text)) throw new ToolError('The venue whose clock it was on isn\'t one of theirs any more. Ask again.', 409)
    v ??= pickByName(venues, text, x => x.name, 'venue')
  } else if (mixed && !any) {
    throw new ToolError('The venues are in different time zones. Which one\'s clock: ' + venues.map(x => x.name).join(', ') + '?', 422)
  }
  return { zone: v?.timezone || DEFAULT_ZONE, venue_id: v?.id ?? null, pin: mixed ? { venue: v.id } : {} }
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

// Each time is said with its place when the group's venues keep more than one clock, or this one isn't the usual.
async function saying(ctx, timezone) {
  const zones = new Set((await tenantVenueList(ctx)).map(v => v.timezone || DEFAULT_ZONE))
  const place = zone => (zones.size > 1 || (timezone && zone !== timezone) ? ' (' + placeOf(zone) + ' time)' : '')
  return { place, when: r => momentText(r.at, r.timezone) + place(r.timezone) }
}

/** A day that isn't one of a repeat's own: said, never moved to a later one without a word. */
function mustRunOn(repeat, date, zone, now) {
  if (!date || !repeat || runsOn(repeat, date)) return
  const next = firstMoment({ date, time: repeat.time, repeat, zone }, now)
  throw new ToolError(dayOf(momentOf(date, '12:00', zone), zone) + ' isn\'t one of its days (' + lower(repeatText(repeat)) + ')' +
    (next.at ? ': the first from then is ' + dayOf(next.at, zone) : '') + '. Give a day it comes on, or change how it repeats.', 422)
}
const dayOf = (at, zone) => momentText(at, zone).split(' at ')[0]
const lower = s => s.charAt(0).toLowerCase() + s.slice(1)

/** A new reminder worked out: what the routes are sent, and what the card says. */
async function planNew(ctx, input) {
  own(ctx)
  if (input.in_minutes != null && (input.date || input.time || input.repeat)) throw new ToolError('Give in_minutes, or a day and time, not both.', 422)
  const now = new Date()
  const { zone, venue_id, pin } = await clockOf(ctx, input.venue, { any: input.in_minutes != null })
  const { reaches, timezone } = await callApi(ctx, 'GET', URL)
  let { date = null, time = null } = input
  let rolled = false
  if (input.in_minutes != null) ({ date, time } = clock(wholeMinute(now.getTime() + input.in_minutes * 60_000), zone))
  if (!time) throw new ToolError('Ask what time: a reminder needs one.', 422)
  const repeat = input.repeat ? timingOf({ ...input.repeat, time }) : null
  mustRunOn(repeat, date, zone, now)
  if (!date && !repeat) {
    date = clock(now, zone).date
    // "At five" once five has gone is tomorrow's.
    if (momentOf(date, time, zone) <= now) { date = addDays(date, 1); rolled = true }
  }
  const first = firstMoment({ date, time, repeat, zone }, now)
  if (first.problem) throw new ToolError(first.problem + '.', 422)
  const say = await saying(ctx, timezone)
  return {
    say, at: first.at, when: momentText(first.at, zone) + say.place(zone), pin,
    repeats: repeatText(first.repeat), reach: reachLine(reaches),
    notes: [
      ...(rolled ? [time + ' has gone by, so this is ' + dayOf(first.at, zone) + '.'] : []),
      // "In twenty minutes" was said knowing the time, and its clock may be another venue's.
      ...(input.in_minutes != null ? [] : timeWarnings(first.at, zone, reaches, now, { date: rolled || repeat ? null : date })),
    ],
    body: { words: input.reminder, date: clock(first.at, zone).date, time, ...(repeat ? { repeat } : {}), ...(venue_id ? { venue_id } : {}) },
  }
}

/** When a repeating one comes after this time. */
const nextOf = (r, now, say) => say.when({ at: doneReminder(r, now).set.at, timezone: r.timezone })

/** Where a reminder stands, in a sentence: a time to come, or due since one gone by and when it comes again. */
function standing(r, now, say) {
  if (!hasGoneOff(r, now)) return 'It is now for ' + say.when(r) + (r.repeat ? ', ' + lower(repeatText(r.repeat)) : '') + '.'
  return 'It is still due, from ' + say.when(r) + '.' + (r.repeat ? ' It comes again on ' + nextOf(r, now, say) + '.' : ' It won\'t come again.')
}

/** The same as lines on a card: its words, when, and how it repeats. */
const faceOf = (r, now, say) => [r.words, (hasGoneOff(r, now) ? 'Due since ' : '') + say.when(r),
  ...(r.repeat ? [repeatText(r.repeat), ...(hasGoneOff(r, now) ? ['Next: ' + nextOf(r, now, say)] : [])] : ['Once'])]

/**
 * The person's reminder the words name; none said: the only one that has gone off. Of several that say the
 * same, "that's done" and "later" mean the only one that is due (not "stop": that is gone for good). Else the
 * question names each with its day and time, which find it too.
 */
function pick(list, text, say, action) {
  if (!list.length) throw new ToolError('They have no reminders waiting.', 404)
  const named = r => r.words + ' (' + say.when(r) + ')'
  const due = list.filter(r => r.due)
  if (text) {
    const same = list.filter(r => r.words.toLowerCase() === text.trim().toLowerCase())
    if (same.length === 1) return same[0]
    const dueSame = same.filter(r => r.due)
    return dueSame.length === 1 && ['done', 'later'].includes(action) ? dueSame[0] : pickByName(list, text, named, 'reminder')
  }
  if (due.length === 1) return due[0]
  throw new ToolError((due.length ? 'More than one has gone off' : 'None has gone off') + '. Which one: ' + (due.length ? due : list).slice(0, 20).map(named).join(', ') + '?', 422)
}

const TIMES_ONLY = ['new_words', 'repeat']
const UNUSED = { change: ['minutes', 'tomorrow'], later: TIMES_ONLY, done: [...TIMES_ONLY, 'date', 'time', 'minutes', 'tomorrow'], stop: [...TIMES_ONLY, 'date', 'time', 'minutes', 'tomorrow'] }

/** One change worked out: the reminder, what the routes are sent, and how it will be. */
async function planChange(ctx, input) {
  own(ctx)
  const now = new Date()
  const { reminders, reaches, timezone } = await callApi(ctx, 'GET', URL)
  const say = await saying(ctx, timezone)
  const r = input.id ? reminders.find(x => x.id === input.id) : pick(reminders, input.reminder, say, input.action)
  if (!r) throw new ToolError('That reminder is no longer there.', 404)
  const zone = r.timezone
  // What Confirm works on is what the card showed: looked at first, so what follows speaks of the same reminder.
  const stamp = cardStamp([r.id, r.words, r.at, r.repeat])
  sameAsCard(input, stamp, 'The reminder')
  const extra = UNUSED[input.action].filter(k => input[k] !== undefined && input[k] !== false)
  if (extra.length) throw new ToolError('With action ' + input.action + ', leave out ' + extra.join(', ') + '.', 422)
  const base = { r, say, now, zone, stamp, which: faceOf(r, now, say).slice(1).filter(l => !l.startsWith('Next: ')), notes: [] }
  const path = URL + '/' + r.id
  if (input.action === 'stop') return { ...base, title: 'Stop this reminder?', label: 'Stop it', says: 'It won\'t come again.', send: () => callApi(ctx, 'DELETE', path) }
  if (input.action === 'done') {
    return {
      ...base, title: 'Tick this reminder off?', label: 'Done',
      says: r.repeat ? 'Done for this time. Next: ' + nextOf(r, now, say) + '.' : 'Done. It won\'t come again.',
      send: () => callApi(ctx, 'POST', path + '/done', { body: { at: r.at } }),
    }
  }
  const here = clock(r.at, zone), today = clock(now, zone).date
  const ownTime = r.repeat?.time ?? here.time
  let out, send
  if (input.action === 'later') {
    // The card's own moment, once it has shown one: an hour from now is counted when it was said.
    const day = input.date || input.time ? momentOf(input.date ?? (here.date > today ? here.date : today), input.time ?? ownTime, zone) : null
    if (!input.until && (input.minutes != null) + !!input.tomorrow + !!day !== 1) throw new ToolError('Say how long to put it off (minutes), or tomorrow, or another day or time.', 422)
    out = laterReminder(r, input.until || day ? { until: input.until ?? day } : { minutes: input.minutes, tomorrow: input.tomorrow }, now)
    send = () => callApi(ctx, 'POST', path + '/later', { body: { at: r.at, until: new Date(out.set.at).toISOString() } })
  } else {
    // The repeat in its stored shape: its time is the one given, else its own.
    const body = {
      ...(input.new_words !== undefined ? { words: input.new_words } : {}),
      ...(input.date !== undefined ? { date: input.date } : {}), ...(input.time !== undefined ? { time: input.time } : {}),
      ...(input.repeat === undefined ? {} : { repeat: input.repeat === 'once' ? null : timingOf({ ...input.repeat, time: input.time ?? ownTime }) }),
    }
    if (!Object.keys(body).length) throw new ToolError('Say what changes: the words, the day, the time or how it repeats.', 422)
    // "Just once more", said as it goes off: the next time, and no more after it.
    if (body.repeat === null && !input.date && !input.time && r.repeat && hasGoneOff(r, now) && input.until !== r.at) body.date = clock(doneReminder(r, now).set.at, zone).date
    if (body.repeat !== null) mustRunOn(body.repeat ?? (r.repeat ? { ...r.repeat, time: input.time ?? r.repeat.time } : null), input.date, zone, now)
    out = changeReminder(r, body, now)
    send = () => callApi(ctx, 'PATCH', path, { body })
  }
  if (out.problem) throw new ToolError(out.problem + '.', 422)
  const after = { ...r, ...out.set }
  const at = new Date(after.at).toISOString()
  // Confirm does what the card showed: "make it six" pressed the next morning is another day, and isn't done.
  if (input.action === 'change' && input.until && input.until !== at) {
    throw new ToolError('That was for ' + say.when({ at: input.until, timezone: zone }) + ', and it is too late for it now, so nothing was changed. Ask again.', 409)
  }
  return {
    ...base, after, at, send,
    notes: at === new Date(r.at).toISOString() ? [] : timeWarnings(at, zone, reaches, now, { date: input.date ?? null }),
    title: input.action === 'later' ? 'Put this reminder off?' : 'Change this reminder?', label: input.action === 'later' ? 'Put it off' : 'Change',
    only: input.action !== 'later' || !r.repeat ? null
      : (nextRunAt(r.repeat, new Date(r.at), zone) < new Date(at) ? 'Nothing comes before then. After it, ' : 'Only this time: then ') + lower(repeatText(r.repeat)) + ' as before.',
  }
}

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
    editable: { reminder: { label: 'Words', kind: 'text' }, date: { label: 'Day', kind: 'date' }, time: { label: 'Time', kind: 'time' } },
    async inverse(ctx, undo) {
      await callApi(ctx, 'DELETE', URL + '/' + undo.id).catch(err => { if (err?.status !== 404) throw err })
      return { message: 'The reminder is off.' }
    },
    async describe(ctx, input) {
      const p = await planNew(ctx, input)
      return {
        title: 'Remind you on ' + p.when + '?',
        lines: [input.reminder, ...(p.repeats ? [p.repeats] : []), p.reach],
        ...(p.notes.length ? { warningTitle: 'Check the time', warnings: p.notes } : {}),
        confirmLabel: 'Set it',
        // The moment itself, on its own clock: "in 20 minutes" and "at five" are worked out once, when they were said.
        pin: { date: p.body.date, time: p.body.time, in_minutes: undefined, ...p.pin },
      }
    },
    async run(ctx, input) {
      const p = await planNew(ctx, input)
      return kept(ctx, 'remind_me', { at: p.at.toISOString(), repeats: p.repeats }, async () => {
        const r = await callApi(ctx, 'POST', URL, { body: p.body })
        return {
          set: true, reminder: r.words, when: p.say.when(r), ...(p.repeats ? { repeats: p.repeats } : {}), where: p.reach,
          ...(p.notes.length ? { to_look_at: p.notes } : {}),
          message: 'Set for ' + p.say.when(r) + '.', _undo: { id: r.id },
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
      const { reminders, reaches, timezone } = await callApi(ctx, 'GET', URL)
      const say = await saying(ctx, timezone)
      return {
        reminders: reminders.map(r => ({
          reminder: r.words,
          ...(r.due ? {
            gone_off: dueText(r.at, r.timezone, now) + say.place(r.timezone),
            told: r.reached ? 'A notice went to ' + plural(r.reached, 'device') : 'Shown in Macaroonie only: no notice was sent',
          } : { when: say.when(r) }),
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
      'time or repeat, from now on), later (this time only: by minutes, from now once it has gone off, else from its own time; tomorrow at the same time; ' +
      'or a later day or time, for "this week\'s on Thursday instead": one that repeats can\'t be brought forward), done ("that\'s done": a repeating one waits for its next time) or stop (gone for good, with its repeats). "Just once ' +
      'more" is change with repeat once. Undo puts it back. A task on Home\'s list (a fridge check) is not a reminder. ' + TIMES,
    preconditions: ['The reminder is one of theirs that is waiting or has gone off.'],
    input: z.object({
      reminder: z.string().trim().min(1).max(WORDS_MAX + 80).optional().describe('A few of its words, with its day and time when several say the same, as the question gives them. Leave out for the one that has just gone off'),
      action: z.enum(['change', 'later', 'done', 'stop']),
      new_words: z.string().trim().min(1).max(WORDS_MAX).optional(),
      date: RealDate.optional().describe('Another day, YYYY-MM-DD: with later this time only, with change the day it starts from'),
      time: TimeStr.optional().describe('Another time, HH:MM: with later this time only, with change every time from now on'),
      repeat: z.union([RepeatInput, z.literal('once')]).optional().describe('With change: how it repeats from now on, or once to stop it repeating'),
      minutes: Minutes.optional().describe('With later: how many minutes'),
      tomorrow: z.boolean().optional().describe('With later: tomorrow, at its own time'),
      id: PinnedId,
      seen: SeenPin,
      until: z.string().datetime().optional().describe('Leave out: the card fills it in'),
    }),
    confirm: true,
    async inverse(ctx, undo) {
      const r = await callApi(ctx, 'POST', URL + '/' + undo.id + '/back', { body: { version: undo.version } })
      const say = await saying(ctx, null)
      return { message: 'The reminder is as it was: ' + (r.due ? 'due since ' : 'for ') + say.when(r) + '.' }
    },
    async describe(ctx, input) {
      const p = await planChange(ctx, input)
      return {
        title: p.title,
        ...(p.after ? { lines: [...(p.only ? [p.only] : [p.r.words])], before: faceOf(p.r, p.now, p.say), after: faceOf(p.after, p.now, p.say) } : { lines: [p.r.words, ...p.which, p.says] }),
        ...(p.notes.length ? { warningTitle: 'Check the time', warnings: p.notes } : {}),
        confirmLabel: p.label,
        pin: { id: p.r.id, seen: p.stamp, ...(p.at ? { until: p.at } : {}) },
      }
    },
    async run(ctx, input) {
      const p = await planChange(ctx, input)
      return kept(ctx, 'change_reminder', { action: input.action, ...(p.at ? { at: p.at } : {}) }, async () => {
        const r = await p.send()
        if (r.moved_on) return { changed: false, message: 'It had already been ticked off or moved on, so nothing changed.' + (r.done ? '' : ' ' + standing(r, p.now, p.say)) }
        const message = input.action === 'stop' ? 'Stopped: ' + [p.which[0], ...p.which.slice(1).map(lower)].join(', ') + '. It won\'t come again.'
          : input.action === 'done' ? (r.repeat ? 'Done for this time. It comes again on ' + p.say.when(r) + '.' : 'Done. It won\'t come again.')
          : [standing(r, p.now, p.say), p.only].filter(Boolean).join(' ')
        return { changed: true, reminder: r.words, message, ...(p.notes.length ? { to_look_at: p.notes } : {}), _undo: { id: r.id, version: r.version } }
      })
    },
  },
]
