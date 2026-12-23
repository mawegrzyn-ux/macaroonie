// src/components/reports/ScheduleWindow.jsx
//
// Emailing a report: ScheduleWindow sets up (or changes) a schedule that
// sends it by itself (POST /reports/:id/schedules, PATCH
// /reports/schedules/:id), SendWindow sends it once, now (POST
// /reports/:id/send). Both are checked by the server as the sweep checks a
// schedule (api src/reports/send.js prepareSend()); the rules for timings,
// what the email holds, when it sends and who gets it are the ones the
// server uses (shared/reports/schedule.js), so the window says what is wrong
// before Save and the server refuses the same things.
//
// A schedule sends as its owner, with what the owner's role sees, checked at
// every run. People it is sent to see what is in it, whatever their own
// access: the window says so beside who gets it.
//
// Each says over its parts, in one sentence, who gets what and when, as it
// is set now (scheduleSentence() in scheduleWords.js). What is rarely needed
// is folded, with a line that says what it is set to.
//
// The next email is worked out here with the server's rule, on the clock of
// the report's venues (venueScope(), with the venues in the order the server
// takes them: created first first), so the time shown is the time it sends.

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useVenues, TimeSelect } from '@/components/staff/shared'
import { Btn, Check, Field, IconBtn, Modal, Note, Pick, Segmented, inputCls } from '@/components/kit'
import ParamInputs, { showsInputs } from '@/components/reports/ParamInputs'
import { Problems, retryUnlessRefused } from '@/components/reports/shared'
import { Fold } from '@/components/reports/builder/Fold'
import { takeOff } from '@/components/reports/builder/once'
import { browserZone, namesText, ordinal, scheduleSentence, whenText, zoneName } from '@/components/reports/scheduleWords'
import {
  normaliseTiming, timingProblem, nextRunAt, normaliseDelivery, deliveryProblem,
  normaliseCondition, conditionProblem, conditionText, recipientsProblem, periodProblem, isEmail,
  ATTACH, ATTACH_LABELS, WEEKS, OP_WORDS, OPS, MAX_RECIPIENTS, DEFAULT_TIME,
} from '@shared/reports/schedule.js'
import { paramInputs, valueName, valueType, shownNumber, storedNumber } from '@shared/reports/build.js'
import { normaliseReport, resolveParams, venueScope } from '@shared/reports/spec.js'
import { todayIn } from '@shared/reports/period.js'
import { WEEKDAYS, WEEKDAYS_LONG, NUMERIC_TYPES } from '@shared/reports/format.js'
import { cn } from '@/lib/utils'

export { whenText, zoneName }

const quiet = 'text-sm text-muted-foreground'
const wide = 'flex w-full [&>button]:flex-1'
const WEEK_LABELS = { first: 'First', second: 'Second', third: 'Third', fourth: 'Fourth', last: 'Last' }
const plural = (n, one, many) => (n === 1 ? '1 ' + one : n + ' ' + many)

// Something opened under the finger is brought onto the screen.
const intoView = el => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })

function Part({ title, children, testid }) {
  return (
    <section className="space-y-2" data-testid={testid}>
      <h3 className="text-base font-extrabold">{title}</h3>
      {children}
    </section>
  )
}

/* --------------------------------------------------------------- loading */

// The report, who it can go to, and (for a schedule) the catalogue and the
// venues. The window waits for them all: its form starts from them.
function useBasics(reportId, { full }) {
  const api = useApi()
  const ref = encodeURIComponent(reportId || '')
  const reportQ = useQuery({ queryKey: ['report', reportId], queryFn: () => api.get('/reports/' + ref), enabled: !!reportId, retry: retryUnlessRefused })
  const catQ = useQuery({ queryKey: ['report-catalogue'], queryFn: () => api.get('/reports/catalogue'), enabled: full, staleTime: 5 * 60_000, retry: retryUnlessRefused })
  const recQ = useQuery({ queryKey: ['report-recipients'], queryFn: () => api.get('/reports/recipients'), staleTime: 60_000, retry: retryUnlessRefused })
  const venuesQ = useVenues()
  const error = reportQ.error || recQ.error || (full ? catQ.error : null)
  const ready = !!reportQ.data?.report && !!recQ.data && (!full || (!!catQ.data && !venuesQ.isLoading))
  return { report: reportQ.data?.report || null, catalogue: catQ.data || null, rec: recQ.data || null, venues: venuesQ.data || [], error, ready }
}

// The venues in the order the server takes them (created first first), each
// with a clock: the first venue's clock is the report's (venueScope()).
const inServerOrder = venues => [...venues]
  .map(v => ({ ...v, timezone: v.timezone || 'Europe/London', currency: String(v.currency || '').trim() || 'GBP' }))
  .sort((a, b) => {
    const x = String(a.created_at || ''), y = String(b.created_at || '')
    if (x !== y) return x < y ? -1 : 1
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0
  })

/* ---------------------------------------------------------------- timing */

function TimingPicker({ timing, onChange, tz }) {
  const t = timing
  const every = t.every || 'day'
  const days = Array.isArray(t.days) ? t.days : []
  const on = t.on || {}
  const byWeekday = on.week != null || on.weekday != null
  const set = patch => onChange({ ...t, ...patch })
  const pickEvery = v => {
    if (v === every) return
    if (v === 'day') onChange({ every: 'day', time: t.time })
    else if (v === 'week') onChange({ every: 'week', days: [1, 2, 3, 4, 5], time: t.time })
    else onChange({ every: 'month', on: { day: 1 }, time: t.time })
  }
  const toggleDay = d => set({ days: days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort((a, b) => a - b) })
  const problem = timingProblem(t)
  const otherClock = tz && browserZone && tz !== browserZone

  return (
    <Part title="When" testid="sched-timing">
      <Segmented value={every} onChange={pickEvery} testid="sched-every" label="How often" className={wide}
        options={[{ value: 'day', label: 'Every day' }, { value: 'week', label: 'Chosen days' }, { value: 'month', label: 'Every month' }]} />

      {every === 'week' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Days of the week" data-testid="sched-days">
            {WEEKDAYS.map((w, i) => {
              const d = i + 1
              const onIt = days.includes(d)
              return (
                // kit-ok: a day of the week, on or off; several can be on
                <button key={d} type="button" onClick={() => toggleDay(d)} aria-pressed={onIt} aria-label={WEEKDAYS_LONG[i]}
                  data-testid="sched-day" data-day={d}
                  className={cn('h-12 min-w-[52px] px-3 rounded-lg border text-sm font-medium touch-manipulation',
                    onIt ? 'bg-foreground text-background border-foreground' : 'bg-background hover:bg-accent')}>
                  {w}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn kind="quiet" onClick={() => set({ days: [1, 2, 3, 4, 5] })} data-testid="sched-weekdays">Just weekdays</Btn>
            <Btn kind="quiet" onClick={() => set({ days: [6, 7] })} data-testid="sched-weekends">Just weekends</Btn>
          </div>
        </div>
      )}

      {every === 'month' && (
        <div className="space-y-2">
          <Segmented value={byWeekday ? 'weekday' : 'date'} testid="sched-month-mode" label="Which day of the month" className={wide}
            onChange={v => set({ on: v === 'weekday' ? { week: 'first', weekday: 1 } : { day: 1 } })}
            options={[{ value: 'date', label: 'On a date' }, { value: 'weekday', label: 'On a weekday' }]} />
          {!byWeekday ? (
            <Field label="Day of the month"
              hint={typeof on.day === 'number' && on.day > 28 ? 'In a month without a ' + ordinal(on.day) + ', it sends on the month\'s last day.' : null}>
              <Pick value={String(on.day ?? 1)} onChange={v => set({ on: { day: v === 'last' ? 'last' : Number(v) } })} data-testid="sched-month-day" className="w-full"
                options={[...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: ordinal(i + 1) })), { value: 'last', label: 'The last day' }]} />
            </Field>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Which one">
                <Pick value={on.week || 'first'} onChange={v => set({ on: { week: v, weekday: on.weekday ?? 1 } })} data-testid="sched-month-week" className="w-full"
                  options={WEEKS.map(w => ({ value: w, label: WEEK_LABELS[w] }))} />
              </Field>
              <Field label="Day">
                <Pick value={String(on.weekday ?? 1)} onChange={v => set({ on: { week: on.week || 'first', weekday: Number(v) } })} data-testid="sched-month-weekday" className="w-full"
                  options={WEEKDAYS_LONG.map((w, i) => ({ value: String(i + 1), label: w }))} />
              </Field>
            </div>
          )}
        </div>
      )}

      <Field label="At" hint={otherClock ? 'On the venue\'s clock: ' + zoneName(tz) + ' time.' : null}>
        <span data-testid="sched-time" className="block">
          <TimeSelect value={t.time || DEFAULT_TIME} onChange={v => set({ time: v })} label="Time" className="h-12 w-32" />
        </span>
      </Field>

      {problem && <Note testid="sched-timing-problem">{problem}.</Note>}
    </Part>
  )
}

/* -------------------------------------------------------------- delivery */

function DeliveryPicker({ delivery, onChange, tid }) {
  const d = normaliseDelivery(delivery)
  const set = patch => onChange({ ...d, ...patch })
  const problem = deliveryProblem(d)
  return (
    <Part title="What they get" testid={tid + '-delivery'}>
      <Check checked={d.in_message} onChange={v => set({ in_message: v })} testid={tid + '-in-message'} label="The report in the email" hint="The first 100 rows, to read as it is." />
      <Field label="And a file" group>
        <Segmented value={d.attach} testid={tid + '-attach'} label="And a file" className={wide}
          onChange={v => set({ attach: v, keep_file: v === 'none' ? false : d.keep_file })}
          options={ATTACH.map(a => ({ value: a, label: ATTACH_LABELS[a] }))} />
      </Field>
      {d.attach !== 'none' && (
        <Check checked={d.keep_file} onChange={v => set({ keep_file: v })} testid={tid + '-keep'} label="Keep the file in Past runs too"
          hint="Kept for you for 30 days, or 7 if it holds people's details." />
      )}
      {problem && <Note testid={tid + '-delivery-problem'}>{problem}.</Note>}
    </Part>
  )
}

/* ------------------------------------------------------------- condition */

const unitOf = (type, currency) => {
  if (type === 'money') return { before: currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : currency === 'USD' ? '$' : currency + ' ' }
  if (type === 'percent') return { after: '%' }
  if (type === 'duration') return { after: 'minutes' }
  return {}
}

function ConditionPicker({ condition, onChange, thanText, setThanText, watch, kind, hasTotal, currency }) {
  const c = condition
  const figureOk = kind === 'summary' && watch.length > 0
  const watched = watch.find(w => w.key === c.value) || null
  const type = watched?.type || 'number'
  const pick = when => {
    if (when === c.when) return
    if (when !== 'figure') return onChange({ when })
    onChange({
      when,
      value: watched ? watched.key : watch[0]?.key || null,
      op: OPS.includes(c.op) ? c.op : 'over',
      scope: c.scope === 'total' && hasTotal ? 'total' : 'any',
    })
  }
  const full = c.when === 'figure' ? { ...c, than: storedNumber(type, thanText) } : c
  const problem = conditionProblem(full, kind, watch)
  const unit = unitOf(type, currency)
  const choices = [
    { value: 'always', label: 'Every time', hint: 'It sends each time it comes round.' },
    { value: 'rows', label: 'Only when there are rows', hint: 'Nothing to report, nothing sent.' },
    ...(figureOk || c.when === 'figure' ? [{ value: 'figure', label: 'Only when a figure is out of line', hint: 'Over, under or more than a figure you set.' }] : []),
  ]
  return (
    <div className="space-y-3" data-testid="sched-condition">
      <div className="space-y-2" role="group" aria-label="Whether it sends" data-testid="sched-when">
        {choices.map(o => (
          // kit-ok: a choice with its words, the whole row to tap
          <button key={o.value} type="button" onClick={() => pick(o.value)} aria-pressed={c.when === o.value} data-value={o.value}
            className={cn('w-full min-h-[48px] px-3 py-2 rounded-lg border bg-background text-left touch-manipulation',
              c.when === o.value ? 'border-foreground ring-1 ring-foreground' : 'hover:bg-accent')}>
            <span className="block text-sm font-medium">{o.label}</span>
            <span className="block text-sm text-muted-foreground">{o.hint}</span>
          </button>
        ))}
      </div>
      {c.when === 'figure' && (
        <div ref={intoView} className="space-y-3 rounded-lg border bg-background p-3" data-testid="sched-figure-part">
          <Field label="The figure">
            <Pick value={c.value || ''} onChange={v => onChange({ ...c, value: v || null })} data-testid="sched-figure" className="w-full"
              options={[...(!watched ? [{ value: '', label: 'Pick a figure' }] : []), ...watch.map(w => ({ value: w.key, label: w.label }))]} />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Is">
              <Pick value={c.op} onChange={v => onChange({ ...c, op: v })} data-testid="sched-op" className="w-full"
                options={OPS.map(op => ({ value: op, label: OP_WORDS[op].replace(/^is /, '') + (op === 'outside' ? ' (either way)' : '') }))} />
            </Field>
            <Field label="Than">
              <span className="flex items-center gap-2">
                {unit.before && <span className="text-sm text-muted-foreground">{unit.before}</span>}
                <input type="text" inputMode="decimal" value={thanText} onChange={e => setThanText(e.target.value)}
                  data-testid="sched-than" className={inputCls} placeholder="0" />
                {unit.after && <span className="text-sm text-muted-foreground shrink-0">{unit.after}</span>}
              </span>
            </Field>
          </div>
          {(hasTotal || c.scope === 'total') ? (
            <Field label="Where" group>
              <Segmented value={c.scope === 'total' ? 'total' : 'any'} onChange={v => onChange({ ...c, scope: v })} testid="sched-scope"
                label="Where" className={wide}
                options={[{ value: 'any', label: 'On any row' }, { value: 'total', label: 'In total' }]} />
            </Field>
          ) : null}
          {!hasTotal && (
            <p className={quiet} data-testid="sched-total-hint">
              {c.scope === 'total'
                ? 'This report has no total row, so In total never matches. Pick On any row, or put a total on the report.'
                : 'It watches each row: this report has no total row.'}
            </p>
          )}
          {!problem && <p className="text-sm" data-testid="sched-condition-text">{conditionText(full, watched ? { label: watched.label, type } : null, currency)}.</p>}
        </div>
      )}
      {problem && <Note testid="sched-condition-problem">{problem}.</Note>}
    </div>
  )
}

/* ------------------------------------------------------------ recipients */

/**
 * Who it goes to: people on the team by their user id, and (owners and
 * admins with Manage) addresses outside it. `people` is the list sent;
 * `typed` an address in the box and not added yet (the window won't save
 * until it is added or cleared).
 */
function RecipientsPicker({ rec, people, setPeople, personal, setPersonal, known, typed, setTyped, tid }) {
  const meId = rec.me?.user_id || null
  const max = rec.max || MAX_RECIPIENTS
  const team = useMemo(() => {
    const list = (rec.team || []).slice()
    const i = list.findIndex(u => u.user_id === meId)
    if (i > 0) list.unshift(...list.splice(i, 1))
    return list
  }, [rec.team, meId])
  const teamIds = useMemo(() => new Set(team.map(u => u.user_id)), [team])
  const byEmail = useMemo(() => new Map(team.map(u => [u.email, u])), [team])
  const [filter, setFilter] = useState('')
  const [typedProblem, setTypedProblem] = useState(null)

  const ids = new Set(people.filter(p => p.user_id).map(p => p.user_id))
  const outside = people.filter(p => p.email)
  const extra = people.filter(p => p.user_id && !teamIds.has(p.user_id))
  const full = people.length >= max
  const shown = filter.trim()
    ? team.filter(u => (String(u.name || '') + ' ' + u.email).toLowerCase().includes(filter.trim().toLowerCase()))
    : team
  const toggle = u => setPeople(ids.has(u.user_id) ? people.filter(p => p.user_id !== u.user_id) : [...people, { user_id: u.user_id }])
  const add = () => {
    const email = typed.trim().toLowerCase()
    if (!email) return
    if (!isEmail(email)) { setTypedProblem('That isn\'t an email address'); return }
    const member = byEmail.get(email)
    if (member) {
      if (!ids.has(member.user_id) && !full) setPeople([...people, { user_id: member.user_id }])
    } else if (!outside.some(p => p.email === email) && !full) {
      setPeople([...people, { email }])
    }
    setTyped('')
    setTypedProblem(null)
  }
  const problem = recipientsProblem(people)

  return (
    <Part title="Who gets it" testid={tid + '-recipients'}>
      <p className={quiet} data-testid={tid + '-who-note'}>Whoever gets it sees everything in it, whatever their own access.</p>

      {!rec.can_others ? (
        <p className="text-sm" data-testid={tid + '-just-you'}>It goes to you{rec.me?.email ? ' (' + rec.me.email + ')' : ''}.</p>
      ) : (
        <>
          {team.length > 8 && (
            <input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Find someone on the team"
              aria-label="Find someone on the team" data-testid={tid + '-filter'} className={inputCls} />
          )}
          <div className="max-h-64 overflow-y-auto rounded-lg border divide-y" data-testid={tid + '-team'}>
            {shown.map(u => {
              const checked = ids.has(u.user_id)
              return (
                <div key={u.user_id} data-testid={tid + '-person'} data-id={u.user_id}>
                  <Check checked={checked} disabled={full && !checked} onChange={() => toggle(u)} className="px-3"
                    label={(u.name || u.email) + (u.user_id === meId ? ' (you)' : '')} hint={u.name ? u.email : null} />
                </div>
              )
            })}
            {!shown.length && <p className="px-3 py-3 text-sm text-muted-foreground">Nobody on the team is called that.</p>}
          </div>
          {extra.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {extra.map(p => (
                <Person key={p.user_id} name={personName(known, p)} onRemove={() => setPeople(people.filter(x => x.user_id !== p.user_id))} data-testid={tid + '-extra'} data-id={p.user_id} />
              ))}
            </div>
          )}
        </>
      )}

      {rec.can_outside && (
        <Field label="Someone outside the team" group error={typedProblem ? <span data-testid={tid + '-email-problem'}>{typedProblem}.</span> : null}>
          <div className="flex gap-2">
            <input type="email" value={typed} onChange={e => { setTyped(e.target.value); setTypedProblem(null) }}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
              placeholder="name@example.com" aria-label="An address outside the team" disabled={full}
              data-testid={tid + '-add-email'} className={inputCls} />
            <Btn onClick={add} disabled={!typed.trim() || full} data-testid={tid + '-add'}><Plus className="w-4 h-4" /> Add</Btn>
          </div>
        </Field>
      )}

      {outside.length > 0 && (
        <div className="flex flex-wrap gap-2" data-testid={tid + '-outside-list'}>
          {outside.map(p => (
            <Person key={p.email} name={p.email} onRemove={() => setPeople(people.filter(x => x.email !== p.email))} data-testid={tid + '-outside'} data-email={p.email} removeTestid={tid + '-outside-remove'} />
          ))}
        </div>
      )}

      {outside.length > 0 && !rec.can_outside && (
        <Note testid={tid + '-outside-blocked'}>Only an owner or an admin can send reports to addresses outside the team. Take these off to save.</Note>
      )}

      {outside.length > 0 && (
        <Check checked={personal} disabled={!rec.can_personal_outside && !personal} onChange={setPersonal} testid={tid + '-personal'}
          label="Include people's details for addresses outside the team"
          hint="Left off, their copies leave out names, emails and phone numbers, and a report split by person isn't sent to them." />
      )}
      {outside.length > 0 && personal && !rec.can_personal_outside && (
        <Note testid={tid + '-personal-blocked'}>Only an owner or an admin can send people&apos;s details outside the team: untick it to save.</Note>
      )}

      {full && <p className={quiet} data-testid={tid + '-full'}>It can go to {max} people at most.</p>}
      {problem && <Note testid={tid + '-recipients-problem'}>{problem}.</Note>}
    </Part>
  )
}

// Someone it goes to who isn't ticked in the list above: an address, or a person who has left.
function Person({ name, onRemove, removeTestid, ...rest }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-lg border bg-background pl-3 text-sm break-all" {...rest}>
      {name}
      <IconBtn icon={X} label={'Take ' + name + ' off'} onClick={takeOff(onRemove)} data-testid={removeTestid} />
    </span>
  )
}

const personName = (known, p) => {
  const k = known.get(p.user_id)
  return p.email || k?.name || k?.email || 'someone on the team'
}
// Who it goes to, for the sentence: the person themselves first, as you.
const peopleNames = (rec, known, people) => {
  const me = p => (p.user_id ? p.user_id === rec.me?.user_id : p.email === rec.me?.email)
  return [...people.filter(me).map(() => 'you'), ...people.filter(p => !me(p)).map(p => personName(known, p))]
}
const TYPED = 'An address is typed and not added: press Add, or clear it'

// Who a schedule goes to when the window opens: a new one to the person
// opening it; an existing one to the people it went to who are still on the
// team, and its addresses outside the team. Without Manage it can only go to
// the person themselves.
function startingPeople(schedule, rec) {
  const me = rec.me ? (rec.me.user_id ? { user_id: rec.me.user_id } : rec.me.email ? { email: rec.me.email } : null) : null
  if (!schedule) return { list: me ? [me] : [], gone: 0, others: 0 }
  let gone = 0
  let list = []
  for (const r of schedule.recipients || []) {
    if (r.outside) list.push({ email: r.email })
    else if (r.on_team && r.user_id) list.push({ user_id: r.user_id })
    else gone++
  }
  let others = 0
  if (!rec.can_others) {
    const mine = list.filter(p => (me?.user_id && p.user_id === me.user_id) || (me?.email && p.email === me.email))
    others = list.length - mine.length
    list = mine.length ? mine : me ? [me] : []
  }
  return { list, gone, others }
}

const knownPeople = (rec, schedule) => {
  const m = new Map()
  for (const u of rec.team || []) m.set(u.user_id, u)
  if (rec.me?.user_id) m.set(rec.me.user_id, rec.me)
  for (const r of schedule?.recipients || []) if (r.user_id && !m.has(r.user_id)) m.set(r.user_id, r)
  return m
}

/* ----------------------------------------------------------- the windows */

/** Schedule a report (`schedule` null) or change a schedule. Calls onSaved(schedule) once saved. */
export function ScheduleWindow({ reportId, schedule = null, given = {}, onSaved, onClose }) {
  const b = useBasics(reportId, { full: true })
  const title = schedule ? 'Change the schedule' : 'Schedule this report'
  if (!b.ready) {
    return (
      <Modal title={title} onClose={onClose}>
        {b.error
          ? <Problems error={b.error} title="The schedule can't be set up" />
          : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" data-testid="sched-loading" />}
      </Modal>
    )
  }
  return <ScheduleForm {...b} title={title} reportId={reportId} schedule={schedule} given={given} onSaved={onSaved} onClose={onClose} />
}

function ScheduleForm({ report, catalogue, rec, venues, title, reportId, schedule, given, onSaved, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const spec = useMemo(() => normaliseReport(report.spec), [report])
  const inputs = useMemo(() => paramInputs(catalogue, spec), [catalogue, spec])
  const ordered = useMemo(() => inServerOrder(venues), [venues])
  const known = useMemo(() => knownPeople(rec, schedule), [rec, schedule])
  const start = useMemo(() => startingPeople(schedule, rec), [schedule, rec])

  // The figures it can watch: the report's numeric values, by key.
  const watch = useMemo(() => (spec.values || [])
    .map(v => ({ key: v.key, label: valueName(catalogue, spec, v), type: valueType(catalogue, spec, v) }))
    .filter(v => NUMERIC_TYPES.includes(v.type)), [catalogue, spec])
  // "In total" reads the total row, which a summary has when it has no
  // groupings (its one row) or keeps its grand total.
  const hasTotal = !(spec.rows || []).length || spec.totals?.grand !== false

  const [name, setName] = useState(() => schedule?.name || '')
  const [message, setMessage] = useState(() => schedule?.message || '')
  const [timing, setTiming] = useState(() => (schedule ? normaliseTiming(schedule.timing) : { every: 'day', time: DEFAULT_TIME }))
  const [picked, setPicked] = useState(() => {
    const keys = new Set(spec.params.map(p => p.key))
    const from = schedule ? schedule.params : given
    return Object.fromEntries(Object.entries(from && typeof from === 'object' ? from : {}).filter(([k]) => keys.has(k)))
  })
  const [delivery, setDelivery] = useState(() => normaliseDelivery(schedule?.delivery || { in_message: true, attach: 'none' }))
  const [condition, setCondition] = useState(() => {
    const c = normaliseCondition(schedule?.condition)
    return c.when === 'figure' ? { when: c.when, value: c.value, op: c.op, scope: c.scope } : c
  })
  const [thanText, setThanText] = useState(() => {
    const c = normaliseCondition(schedule?.condition)
    if (c.when !== 'figure' || c.than == null) return ''
    const w = watch.find(x => x.key === c.value)
    const shown = shownNumber(w?.type || 'number', c.than)
    return shown == null ? '' : String(shown)
  })
  const [people, setPeople] = useState(() => start.list)
  const [typed, setTyped] = useState('')
  const [personal, setPersonal] = useState(() => !!schedule?.personal_outside)
  const [pushUrl, setPushUrl] = useState(() => schedule?.push_url || '')
  const [newSecret, setNewSecret] = useState(false)
  const [secret, setSecret] = useState(null)   // { value, schedule }: shown once after saving
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  // Why it wasn't saved is said until something is changed.
  useEffect(() => { setError(null) }, [name, message, timing, picked, delivery, condition, thanText, people, personal, pushUrl])
  const pushOn = !!pushUrl.trim()
  const pushProblem = pushOn && !/^https:\/\/[^\s/]+/i.test(pushUrl.trim()) ? 'The web address must start with https://' : null

  const values = Object.fromEntries(spec.params.map(p => [p.key, p.key in picked ? picked[p.key] : p.default]))
  const scope = venueScope(ordered, spec, resolveParams(spec, picked))
  const tz = scope.tz
  const today = todayIn(tz)
  const currency = scope.scope[0]?.currency || 'GBP'
  const watched = watch.find(w => w.key === condition.value) || null
  const fullCondition = condition.when === 'figure' ? { ...condition, than: storedNumber(watched?.type || 'number', thanText) } : { when: condition.when }
  const outside = people.filter(p => p.email)
  const noTeam = !rec.me?.user_id
  const paused = !!schedule && !schedule.enabled

  const next = timingProblem(timing) ? null : nextRunAt(normaliseTiming(timing), new Date(), tz)

  const problems = [
    noTeam && 'A schedule sends as someone on the group\'s team, and you aren\'t on it',
    timingProblem(timing),
    periodProblem(spec, picked, today),
    conditionProblem(fullCondition, spec.kind, watch),
    deliveryProblem(delivery),
    !((pushOn || delivery.today) && !people.length) && recipientsProblem(people),
    outside.length > 0 && !rec.can_outside && 'Only an owner or an admin can send reports to addresses outside the team',
    outside.length > 0 && personal && !rec.can_personal_outside && 'Only an owner or an admin can send people\'s details outside the team',
    typed.trim() && TYPED,
    pushProblem,
    pushOn && !rec.can_push && 'Only an owner or an admin with Manage on Reports can post a report to a web address',
  ].filter(Boolean)

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const body = {
        name: name.trim() || null,
        message: message.trim() || null,
        timing: normaliseTiming(timing),
        params: picked,
        delivery: normaliseDelivery(delivery),
        condition: fullCondition,
        recipients: people,
        personal_outside: (outside.length > 0 || pushOn) && personal,
        ...(rec.can_push || schedule?.push_url ? { push_url: pushUrl.trim() || null } : {}),
        ...(newSecret && pushOn ? { new_push_secret: true } : {}),
      }
      const out = schedule
        ? await api.patch('/reports/schedules/' + encodeURIComponent(schedule.id), body)
        : await api.post('/reports/' + encodeURIComponent(reportId) + '/schedules', body)
      qc.invalidateQueries({ queryKey: ['report-schedules'] })
      setSaving(false)
      if (out.push_secret) setSecret({ value: out.push_secret, schedule: out.schedule })
      else onSaved?.(out.schedule)
    } catch (e) {
      setError(e)
      setSaving(false)
    }
  }

  // Copied: closing the window loses nothing. Not allowed to copy (no permission): it still has to be written down.
  const copySecret = () => navigator.clipboard?.writeText(secret.value).then(() => setSecret(s => ({ ...s, copied: true })), () => {})
  if (secret) {
    return (
      <Modal title="Saved" onClose={() => onSaved?.(secret.schedule)} dirty={!secret.copied} losing="The signing secret isn't shown again. Without it the other app can't check what it is sent."
        footer={<Btn kind="main" onClick={() => onSaved?.(secret.schedule)} data-testid="sched-secret-done">Done</Btn>}>
        <div className="space-y-3" data-testid="sched-secret">
          <p className="text-sm font-semibold">Copy the signing secret now: it isn&apos;t shown again.</p>
          <p className={quiet}>
            For whoever looks after the other app. Each post carries an X-Macaroonie-Signature header: t=the time,v1=an HMAC-SHA256 of the time, a dot and the body, made with this secret. Check it before trusting a post.
          </p>
          <code className="block break-all rounded-lg border bg-background px-3 py-2 text-sm" data-testid="sched-secret-text">{secret.value}</code>
          <Btn onClick={copySecret} data-testid="sched-secret-copy">{secret.copied ? 'Copied' : 'Copy the secret'}</Btn>
        </div>
      </Modal>
    )
  }

  const footer = (
    <>
      {problems.length > 0 && <p className="w-full text-sm text-amber-800" data-testid="sched-blocked">{problems[0]}.</p>}
      {error && <div className="w-full"><Problems error={error} title="The schedule wasn't saved" /></div>}
      <Btn kind="main" onClick={save} busy={saving} disabled={problems.length > 0} data-testid="sched-save">{schedule ? 'Save changes' : 'Schedule it'}</Btn>
      <Btn onClick={onClose} disabled={saving} data-testid="sched-cancel">Cancel</Btn>
    </>
  )
  const usualChoices = !Object.keys(picked).length

  return (
    <Modal title={title} onClose={onClose} footer={footer}>
      {/* What is on screen is what is being saved: nothing changes under it. */}
      <div className="space-y-5" data-testid="schedule-window" {...(saving ? { inert: '' } : {})}>
        <div className="rounded-xl bg-muted px-4 py-3 space-y-1">
          <p className="text-base font-semibold" data-testid="sched-sentence">
            {scheduleSentence({ report: report.name, names: peopleNames(rec, known, people), timing, condition: fullCondition, delivery, posts: pushOn, currency,
              figure: watched ? { label: watched.label, type: watched.type } : null })}
          </p>
          <p className={quiet} data-testid="sched-next">
            {paused ? 'It is paused: nothing is sent until it is resumed.' : next ? 'The next goes ' + whenText(next, tz) + '.' : 'Pick when it goes.'}
            {' '}It holds what your role can see when it is sent.
          </p>
        </div>
        {schedule?.takes_over && (
          <Note testid="sched-takes-over">
            This is {schedule.owner_email || 'someone else'}&apos;s schedule. Saving makes it yours: it then sends what your role sees, from you.
          </Note>
        )}
        {noTeam && <Note testid="sched-no-team">A schedule sends as someone on the group&apos;s team, and you aren&apos;t on it.</Note>}
        {start.gone > 0 && (
          <Note testid="sched-dropped-gone">{plural(start.gone, 'person', 'people')} it went to {start.gone === 1 ? 'isn\'t' : 'aren\'t'} on the team any more and {start.gone === 1 ? 'was' : 'were'} taken off.</Note>
        )}
        {start.others > 0 && (
          <Note testid="sched-dropped-others">
            It also went to {plural(start.others, 'other person', 'other people')}. Sending to others needs Manage on Reports, so saving sends it to you only.
          </Note>
        )}

        <TimingPicker timing={timing} onChange={setTiming} tz={tz} />
        <RecipientsPicker rec={rec} people={people} setPeople={setPeople} personal={personal} setPersonal={setPersonal} known={known} typed={typed} setTyped={setTyped} tid="sched" />
        <DeliveryPicker delivery={delivery} onChange={setDelivery} tid="sched" />

        <div className="space-y-2">
          {showsInputs(inputs, venues) && (
            <Fold id="sched-choices" title="Which days and venues it is for" start={!!periodProblem(spec, picked, today)} says={usualChoices ? 'The report\'s usual ones' : 'Chosen for this schedule'}>
              <div className="space-y-2" data-testid="sched-choices-part">
                <div className="flex flex-wrap items-center gap-2" data-testid="sched-choices">
                  <ParamInputs catalogue={catalogue} inputs={inputs} values={values} venues={venues} today={today} currency={currency}
                    onChange={(key, v) => setPicked(g => ({ ...g, [key]: v }))} />
                  {!usualChoices && <Btn kind="quiet" onClick={() => setPicked({})} data-testid="sched-choices-reset">Back to the report&apos;s usual ones</Btn>}
                </div>
                <p className={quiet}>Days like yesterday or last week move on with each email.</p>
                {periodProblem(spec, picked, today) && <Note testid="sched-period-problem">{periodProblem(spec, picked, today)}.</Note>}
              </div>
            </Fold>
          )}

          <Fold id="sched-condition" title="Whether it sends" says={conditionText(fullCondition, watched ? { label: watched.label, type: watched.type } : null, currency)}>
            <ConditionPicker condition={condition} onChange={setCondition} thanText={thanText} setThanText={setThanText}
              watch={watch} kind={spec.kind} hasTotal={hasTotal} currency={currency} />
          </Fold>

          <Fold id="sched-email" title="Its title and a note" says={name.trim() || message.trim() ? [name.trim() || 'The report\'s name', message.trim() ? 'with a note' : ''].filter(Boolean).join(', ') : 'The report\'s name, and no note'}>
            <EmailWords name={name} setName={setName} message={message} setMessage={setMessage} reportName={report.name} tid="sched" />
          </Fold>

          <Fold id="sched-today" title="A task on Home" says={delivery.today ? 'Yes, each time it sends' : 'No'}>
            <div data-testid="sched-today-part">
              <Check checked={!!delivery.today} onChange={v => setDelivery(d => ({ ...d, today: v }))} testid="sched-today" label="Also put a task on Home"
                hint="On Today on the phone too. At the report's venues, for everyone who can open the report, until the end of the day it went. If it only sends sometimes, only then." />
              {delivery.today && !people.length && !pushOn && (
                <p className={quiet} data-testid="sched-today-only">Nobody is emailed: the task on Home is the whole send.</p>
              )}
            </div>
          </Fold>

          {(rec.can_push || schedule?.push_url) && (
            <Fold id="sched-push" title="Send the figures to another app" says={pushOn ? 'To ' + pushUrl.trim() : 'No'}>
              <div className="space-y-3" data-testid="sched-push">
                <Field label="Web address (optional)" hint="The other app gets the figures as JSON each time it sends, signed so it can check they came from here. Left empty, nothing is sent.">
                  <input type="url" value={pushUrl} onChange={e => setPushUrl(e.target.value)} maxLength={500} placeholder="https://"
                    disabled={!rec.can_push} data-testid="sched-push-url" className={inputCls} />
                </Field>
                {schedule?.push_url && pushOn && rec.can_push && (
                  <Check checked={newSecret} onChange={setNewSecret} testid="sched-push-new-secret" label="Make a new signing secret" hint="The old one stops working." />
                )}
                {pushOn && !people.length && <p className={quiet} data-testid="sched-push-only">Nobody is emailed: the post is the whole send.</p>}
                {pushOn && outside.length === 0 && (
                  <Check checked={personal} disabled={!rec.can_personal_outside && !personal} onChange={setPersonal} testid="sched-push-personal"
                    label="Include people's details (names, emails, phones)" hint="A report that shows them can only be posted with this on." />
                )}
                {pushProblem && <Note testid="sched-push-problem">{pushProblem}.</Note>}
              </div>
            </Fold>
          )}
        </div>
      </div>
    </Modal>
  )
}

// The email's own title and a note over the figures.
function EmailWords({ name, setName, message, setMessage, reportName, tid }) {
  return (
    <div className="space-y-3" data-testid={tid + '-email'}>
      <Field label="Title of the email" hint="Left empty, it is the report's name.">
        <input type="text" value={name} onChange={e => setName(e.target.value)} maxLength={120} placeholder={reportName || ''}
          data-testid={tid + '-name'} className={inputCls} />
      </Field>
      <Field label="A note at the top of the email">
        <textarea value={message} onChange={e => setMessage(e.target.value)} maxLength={1000} rows={3}
          data-testid={tid + '-message'} className={cn(inputCls, 'h-auto py-2')} />
      </Field>
    </div>
  )
}

/** Email a report once, now, with the choices picked on the page. */
export function SendWindow({ reportId, given = {}, drilled = false, onClose }) {
  const b = useBasics(reportId, { full: false })
  if (!b.ready) {
    return (
      <Modal title="Email it now" onClose={onClose}>
        {b.error
          ? <Problems error={b.error} title="It can't be emailed" />
          : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" data-testid="send-loading" />}
      </Modal>
    )
  }
  return <SendForm {...b} reportId={reportId} given={given} drilled={drilled} onClose={onClose} />
}

function SendForm({ report, rec, reportId, given, drilled, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const known = useMemo(() => knownPeople(rec, null), [rec])
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [delivery, setDelivery] = useState(() => normaliseDelivery({ in_message: true, attach: 'none' }))
  const [people, setPeople] = useState(() => startingPeople(null, rec).list)
  const [typed, setTyped] = useState('')
  const [personal, setPersonal] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  useEffect(() => { setError(null) }, [name, message, delivery, people, personal])
  const outside = people.filter(p => p.email)

  const problems = [
    deliveryProblem(delivery),
    recipientsProblem(people),
    outside.length > 0 && !rec.can_outside && 'Only an owner or an admin can send reports to addresses outside the team',
    outside.length > 0 && personal && !rec.can_personal_outside && 'Only an owner or an admin can send people\'s details outside the team',
    typed.trim() && TYPED,
  ].filter(Boolean)

  const send = async () => {
    setSending(true)
    setError(null)
    try {
      const out = await api.post('/reports/' + encodeURIComponent(reportId) + '/send', {
        name: name.trim() || null,
        message: message.trim() || null,
        params: given || {},
        delivery: normaliseDelivery(delivery),
        recipients: people,
        personal_outside: outside.length > 0 && personal,
      })
      qc.invalidateQueries({ queryKey: ['report-runs'] })
      setResult(out)
    } catch (e) {
      setError(e)
    }
    setSending(false)
  }

  if (result) {
    const partly = result.status === 'partly'
    return (
      <Modal title="Email it now" onClose={onClose} dirty={false} footer={<Btn kind="main" onClick={onClose} data-testid="send-done">Done</Btn>}>
        <div className="space-y-3" data-testid="send-result" data-status={result.status}>
          <p className="flex items-center gap-2 text-sm font-semibold" data-testid="send-sent">
            <CheckCircle2 className={cn('w-5 h-5 shrink-0', partly ? 'text-amber-800' : 'text-emerald-700')} />
            {partly ? 'Sent to ' + result.sent + ' of ' + result.to + '.' : 'Sent to ' + plural(result.sent, 'person', 'people') + '.'}
          </p>
          {partly && result.error && <Note testid="send-partly">{result.error}</Note>}
          {result.kept && <p className={quiet} data-testid="send-kept">The file is kept for you on Past runs.</p>}
          <Link to={'/reports/runs?report=' + encodeURIComponent(reportId)} data-testid="send-runs-link"
            className="inline-flex items-center h-12 text-sm font-medium underline underline-offset-2 touch-manipulation">
            See it in Past runs
          </Link>
        </div>
      </Modal>
    )
  }

  const names = peopleNames(rec, known, people)
  const footer = (
    <>
      {problems.length > 0 && <p className="w-full text-sm text-amber-800" data-testid="send-blocked">{problems[0]}.</p>}
      {error && <div className="w-full"><Problems error={error} title="It wasn't sent" /></div>}
      <Btn kind="main" onClick={send} busy={sending} disabled={problems.length > 0} data-testid="send-go">{sending ? 'Sending' : 'Send it now'}</Btn>
      <Btn onClick={onClose} disabled={sending} data-testid="send-cancel">Cancel</Btn>
    </>
  )

  return (
    <Modal title="Email it now" onClose={onClose} footer={footer}>
      <div className="space-y-5" data-testid="send-window" {...(sending ? { inert: '' } : {})}>
        <p className="rounded-xl bg-muted px-4 py-3 text-base font-semibold" data-testid="send-sentence">
          Emails {report.name || 'this report'} to {names.length ? namesText(names) : 'nobody yet'}, once, with the choices picked on the page.
        </p>
        {drilled && <Note tone="info" testid="send-drilled">Rows you opened up aren&apos;t sent: it goes with the choices picked on the page.</Note>}
        <RecipientsPicker rec={rec} people={people} setPeople={setPeople} personal={personal} setPersonal={setPersonal} known={known} typed={typed} setTyped={setTyped} tid="send" />
        <DeliveryPicker delivery={delivery} onChange={setDelivery} tid="send" />
        <Part title="Its title and a note" testid="send-email-part">
          <EmailWords name={name} setName={setName} message={message} setMessage={setMessage} reportName={report.name} tid="send" />
        </Part>
      </div>
    </Modal>
  )
}
