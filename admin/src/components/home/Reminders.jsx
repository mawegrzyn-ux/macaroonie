// src/components/home/Reminders.jsx: a person's own reminders (migration 453,
// /api/reminders; the rules and the words are shared/reminders.js).
//
//   Reminders         the "Your reminders" tile on Home and the phone's Today:
//                     what has gone off first, then what is to come; add one,
//                     change, put off, tick off or delete one
//   DueReminders      in the office's bar on every page: what has gone off, in a
//                     pill that opens a small panel (layout/WhereBar.jsx)
//   DueStrip          the same on the phone, a line under the header
//
// Only the person's own. On a shared device they are the person switched in
// with an office PIN; with nobody switched in there is nothing to show. The
// query and each of the three are keyed by the person: an open window, or what
// was just ticked off, never stays up for whoever gives their PIN next.
// Whether one is due is worked out here from the server's clock between two
// reads, so it shows at its minute and not at the next read.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlarmClock, Check as Tick, ChevronDown, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { askWho, useSharedDevice } from '@/lib/sharedDevice'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { Btn, btnCls, Chip, ConfirmDelete, DateButton, ErrorNote, Field, Modal, Note, Pick, Section, errorText, inputCls } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { sameValue } from '@shared/editHistory.js'
import { WEEKDAYS_LONG } from '@shared/reports/format.js'
import { WORDS_MAX, changeReminder, clock, cleanWords, dueText, firstMoment, hasGoneOff, momentText, placeOf, repeatText, shortMoment } from '@shared/reminders.js'

const LATERS = [
  { key: '10', label: 'In 10 minutes', body: { minutes: 10 } },
  { key: '60', label: 'In an hour', body: { minutes: 60 } },
  { key: 'tomorrow', label: 'Tomorrow', body: { tomorrow: true } },
]
// How long after one is answered the next one's buttons wait: the second tap of a double tap lands on them.
const SETTLE_MS = 500

// A number for each time someone switches in (two people may share a name).
const numbers = new WeakMap()
let last = 0
const numberOf = p => { if (!numbers.has(p)) numbers.set(p, ++last); return numbers.get(p) }
function usePersonKey() {
  const { device, person } = useSharedDevice()
  return !device ? 'me' : person ? numberOf(person) : 'nobody'
}

/** The person's reminders, each with whether it is due now: { list, due, timezone, reaches, nobody, now }. */
export function useReminders() {
  const api = useApi()
  const { device, person } = useSharedDevice()
  const key = usePersonKey()
  const nobody = !!device && person?.kind !== 'office'
  const q = useQuery({
    queryKey: ['reminders', key],
    queryFn: () => api.get('/reminders'), enabled: !nobody, refetchInterval: 120_000, staleTime: 30_000, retry: 1,
  })
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 10_000); return () => clearInterval(t) }, [])
  const data = nobody ? null : q.data
  // The server's clock: a tablet's own may be minutes out.
  const now = new Date(Date.now() + (data ? Date.parse(data.now) - q.dataUpdatedAt : 0))
  const list = (data?.reminders || []).map(r => ({ ...r, due: hasGoneOff(r, now) })).sort((a, b) => a.at.localeCompare(b.at))
  return { list, due: list.filter(r => r.due), timezone: data?.timezone, reaches: data?.reaches, nobody, now, loading: q.isLoading && !nobody, error: nobody ? null : q.error }
}

// How long the bar and the phone's line keep Put back (and a refusal) after an answer. The tile keeps it until the page is left.
const PUT_BACK_MS = 8000

/**
 * Done, Later, Delete and Put back: one at a time, and the list read again after each. `did` is what was just
 * done, { r, how }: it stays while its Put back is on the way, and after one that failed. fades: see PUT_BACK_MS.
 */
function useAnswer({ fades = false } = {}) {
  const api = useApi()
  const qc = useQueryClient()
  const settled = useRef(0)
  const [did, setDid] = useState(null)
  const m = useMutation({
    mutationFn: ({ r, how, body }) => (how === 'delete' ? api.delete('/reminders/' + r.id)
      : api.post('/reminders/' + r.id + '/' + how, how === 'back' ? { version: r.version } : { at: r.at, ...body })),
    onSuccess: (r, { how }) => setDid(how === 'back' || r.moved_on ? null : { r, how }),
    onSettled: () => { settled.current = Date.now(); return qc.invalidateQueries({ queryKey: ['reminders'] }) },
  })
  const { isPending, error, reset } = m
  useEffect(() => {
    if (!fades || isPending || (!did && !error)) return undefined
    const t = setTimeout(() => { setDid(null); reset() }, PUT_BACK_MS)
    return () => clearTimeout(t)
  }, [fades, isPending, did, error, reset])
  const answer = (r, how, body) => { if (!isPending && Date.now() - settled.current > SETTLE_MS) m.mutate({ r, how, body }) }
  return { answer, busy: isPending, of: m.variables?.r?.id, how: m.variables?.how, error, did }
}

const placeNote = (r, timezone) => (timezone && r.timezone !== timezone ? ' (' + placeOf(r.timezone) + ' time)' : '')

/** One that has gone off: its words, when, Done and Later (`children`: what else goes beside them). */
function DueRow({ r, now, timezone, a, onChange, children }) {
  const [putting, setPutting] = useState(false)
  const busy = a.busy && a.of === r.id
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="reminder-due" data-id={r.id}>
      <div className="flex-1 basis-[14rem] min-w-0">
        <p className="text-sm font-semibold break-words">{r.words}</p>
        <p className="text-sm mt-0.5 flex flex-wrap items-center gap-2"><Chip tone="due">{dueText(r.at, r.timezone, now)}{placeNote(r, timezone)}</Chip>{r.repeat && <span className="text-muted-foreground">{repeatText(r.repeat)}</span>}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Btn disabled={a.busy} busy={busy && a.how === 'done'} onClick={() => a.answer(r, 'done')} data-testid="reminder-done"><Tick className="w-4 h-4" /> Done</Btn>
        <Btn disabled={a.busy} aria-expanded={putting} onClick={() => setPutting(p => !p)} data-testid="reminder-later">Later <ChevronDown className={cn('w-4 h-4', putting && 'rotate-180')} /></Btn>
        {onChange && <Btn kind="quiet" aria-label={'Change: ' + r.words} onClick={() => onChange(r)} data-testid="reminder-change">Change</Btn>}
        {children}
      </div>
      {putting && (
        <div className="basis-full flex flex-wrap items-center gap-2" role="group" aria-label="Remind me again" data-testid="reminder-laters">
          <span className="text-sm text-muted-foreground">Remind me again</span>
          {LATERS.map(l => <Btn key={l.key} disabled={a.busy} onClick={() => { setPutting(false); a.answer(r, 'later', l.body) }} data-testid={'reminder-later-' + l.key}>{l.label}</Btn>)}
        </div>
      )}
    </div>
  )
}

/** What was just done to one, with Put back while nothing has happened to it since. */
function JustDone({ a, timezone, className = 'px-4 py-2 bg-muted/40' }) {
  if (!a.did) return null
  const { r, how } = a.did
  const says = how === 'delete' ? 'Deleted: ' + r.words
    : how === 'done' ? (r.done ? 'Done: ' + r.words : 'Done for this time: ' + r.words + '. Next, ' + momentText(r.at, r.timezone) + placeNote(r, timezone))
    : 'Again ' + shortMoment(r.at, r.timezone, new Date()) + placeNote(r, timezone) + ': ' + r.words
  return (
    <div className={cn('flex flex-wrap items-center gap-3', className)} role="status" data-testid="reminder-did">
      <span className="flex-1 min-w-[10rem] text-sm break-words">{says}</span>
      <Btn kind="quiet" disabled={a.busy} busy={a.busy && a.how === 'back'} onClick={() => a.answer(r, 'back')} data-testid="reminder-back">Put back</Btn>
    </div>
  )
}

/**
 * Home's and the phone's tile. `venueId` is the venue on screen: a new one's
 * time is on its clock. noticesTo: where this person turns notices on.
 */
export default function Reminders(props) {
  return <Tile key={usePersonKey()} {...props} />
}

function Tile({ venueId, noticesTo = '/settings?tab=notices', canAskAi = false }) {
  const { list, due, timezone, reaches, nobody, now, loading, error } = useReminders()
  const { device } = useSharedDevice()
  const a = useAnswer()
  const [form, setForm] = useState(null)   // {} for a new one, the reminder to change it
  const coming = list.filter(r => !r.due)
  return (
    <Section title="Your reminders" testid="home-reminders" bodyClass="p-0 space-y-0"
      actions={!nobody && <Btn onClick={() => setForm({})} data-testid="reminder-add"><Plus className="w-4 h-4" /> Add a reminder</Btn>}>
      {nobody ? (
        <div className="p-4 flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-[12rem] text-sm text-muted-foreground">Everyone uses {device?.name || 'this device'}, so your own reminders show once you give your office PIN.</p>
          <Btn onClick={() => askWho('office_pin_needed').catch(() => {})} data-testid="reminder-who">Who is this?</Btn>
        </div>
      ) : (
        <>
          {(error || a.error) && <div className="p-4"><ErrorNote error={a.error || error} /></div>}
          <JustDone a={a} timezone={timezone} />
          <ul className="divide-y bg-background empty:hidden">
            {due.map(r => <li key={r.id} className="px-4 py-3"><DueRow r={r} now={now} timezone={timezone} a={a} onChange={setForm} /></li>)}
            {coming.map(r => (
              <li key={r.id} className="px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="reminder-coming" data-id={r.id}>
                <div className="flex-1 min-w-[11rem]">
                  <p className="text-sm font-semibold break-words">{r.words}</p>
                  <p className="text-sm text-muted-foreground first-letter:uppercase">{shortMoment(r.at, r.timezone, now)}{placeNote(r, timezone)}{r.repeat ? '. ' + repeatText(r.repeat) : ''}</p>
                </div>
                <Btn kind="quiet" aria-label={'Change: ' + r.words} onClick={() => setForm(r)} data-testid="reminder-change">Change</Btn>
              </li>
            ))}
          </ul>
          {!loading && !error && !list.length && (
            <p className="px-4 py-3 text-sm text-muted-foreground" data-testid="reminders-none">
              Nothing to remind you of. Only you see what you put here.{canAskAi && !device ? ' You can also say it to ' + ASSISTANT_NAME + ': "remind me at five to ring the gas man".' : ''}
            </p>
          )}
          {list.length > 0 && !device && reaches && !reaches.devices && reaches.why !== 'practice' && (
            <div className="px-4 py-2 border-t flex flex-wrap items-center gap-x-3" data-testid="reminders-reach">
              <p className="flex-1 basis-[14rem] text-sm text-muted-foreground">{reaches.why === 'failing' ? 'The last notice to your device didn\'t arrive, so they' : 'They'} show in Macaroonie only, here and at the top of every page.</p>
              <Link to={noticesTo} className={btnCls('quiet')}>Turn on notices</Link>
            </div>
          )}
        </>
      )}
      {form && createPortal(<ReminderForm of={form.id ? form : null} venueId={venueId} timezone={timezone} now={now} onDelete={r => a.answer(r, 'delete')} onClose={() => setForm(null)} />, document.body)}
    </Section>
  )
}

const WEEKDAYS = [1, 2, 3, 4, 5]
const weekdayOf = ymd => ((new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1
/** The repeats offered for a day: every day, weekdays, that weekday, that day of the month, and the one it has. */
function repeatsFor(date, has) {
  const day = Number(date.slice(8, 10))
  const own = has ? (({ time: _t, ...t }) => t)(has) : null
  const list = [
    { value: '', label: 'Once' },
    { value: 'day', label: 'Every day', repeat: { every: 'day' } },
    { value: 'weekdays', label: 'Monday to Friday', repeat: { every: 'week', days: WEEKDAYS } },
    { value: 'week', label: 'Every ' + WEEKDAYS_LONG[weekdayOf(date) - 1], repeat: { every: 'week', days: [weekdayOf(date)] } },
    { value: 'month', label: 'Every month on day ' + day, repeat: { every: 'month', on: { day } } },
  ]
  if (own && !list.some(x => sameValue(x.repeat, own))) list.push({ value: 'own', label: repeatText(has).replace(/ at \d\d:\d\d$/, ''), repeat: own })
  return list
}
/** Set one, or change one: the words, the day, the time and how it repeats. Only what changed is sent. */
function ReminderForm({ of, venueId, timezone, now, onDelete, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const zone = of?.timezone || venues.find(v => v.id === venueId)?.timezone || timezone || undefined
  const [start] = useState(() => {
    const here = clock(now, zone)
    const ownRepeat = of?.repeat ? (({ time: _t, ...t }) => t)(of.repeat) : null
    // A repeating one's own time, not the one it was put off to.
    return of ? { words: of.words, date: of.date, time: of.repeat?.time ?? of.time, repeat: ownRepeat } : { words: '', date: here.date, time: '', repeat: null }
  })
  const [v, setV] = useState(start)
  const set = patch => setV(x => ({ ...x, ...patch }))
  const options = repeatsFor(v.date, of?.repeat)
  const picked = options.find(o => sameValue(o.repeat ?? null, v.repeat ?? null))?.value ?? 'own'
  const changes = Object.fromEntries(Object.entries(v).filter(([k, x]) => !sameValue(x ?? null, start[k] ?? null)))
  // When it will come, said before it is saved: the server's own rules (shared/reminders.js) and its clock.
  const out = !v.time ? null : of ? (({ words: _w, ...timed }) => (Object.keys(timed).length ? changeReminder(of, timed, now) : null))(changes) : firstMoment({ ...v, zone }, now)
  const first = out && (out.problem ? out : of ? (out.set.at ? { at: out.set.at, repeat: out.set.repeat } : null) : out)
  // Only how it repeats, and nothing moves: one put off keeps its time, one that is due stays due.
  const stays = of && out && !out.problem && !out.set.at ? { ...of, ...out.set } : null
  const place = placeNote({ timezone: zone }, timezone)
  const save = useMutation({
    mutationFn: () => (of ? api.patch('/reminders/' + of.id, changes)
      : api.post('/reminders', { ...v, words: cleanWords(v.words), ...(venueId ? { venue_id: venueId } : {}) })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['reminders'] }); onClose() },
  })
  const dirty = Object.keys(changes).length > 0
  const ready = !!cleanWords(v.words) && !!v.time && dirty && !first?.problem
  return (
    <Modal title={of ? 'Change your reminder' : 'A new reminder'} onClose={onClose} dirty={dirty} saving={save.isPending} testid="reminder-form"
      footer={<>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
        <Btn kind="main" busy={save.isPending} disabled={!ready} onClick={() => save.mutate()} data-testid="reminder-save">{of ? 'Save' : 'Set the reminder'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {of && <span className="ml-auto"><ConfirmDelete label="Delete this reminder" confirmLabel="Yes, delete it" onConfirm={() => { onDelete(of); onClose() }} /></span>}
      </>}>
      <Field label="Remind me to">
        <input value={v.words} maxLength={WORDS_MAX} autoFocus={!of} onChange={e => set({ words: e.target.value })} placeholder="Ring the gas man" data-testid="reminder-words" className={inputCls} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Field group label={v.repeat ? 'Starting from' : 'Day'}>
          <DateButton value={v.date} onChange={date => set({ date, repeat: picked && picked !== 'own' ? repeatsFor(date, of?.repeat).find(o => o.value === picked)?.repeat ?? null : v.repeat })} label="Day" testid="reminder-date" />
        </Field>
        <Field label="Time"><input type="time" value={v.time} onChange={e => set({ time: e.target.value })} data-testid="reminder-time" className={cn(inputCls, 'w-auto')} /></Field>
        <Field label="Repeat">
          <Pick value={picked} onChange={k => set({ repeat: options.find(o => o.value === k)?.repeat ?? null })} options={options} data-testid="reminder-repeat" />
        </Field>
      </div>
      {first && (first.problem ? <Note tone="late" testid="reminder-problem">{first.problem}.</Note>
        : <p className="text-sm" data-testid="reminder-first">{v.repeat ? 'First on ' : 'On '}{momentText(first.at, zone)}{place}{v.repeat ? ', then ' + lower(repeatText(first.repeat)) : ''}.</p>)}
      {stays && <p className="text-sm" data-testid="reminder-first">{of.due ? 'It stays due until you tick it off' : 'It comes on ' + momentText(of.at, zone) + place}{stays.repeat ? ', then ' + lower(repeatText(stays.repeat)) : ', and not again'}.</p>}
      <p className="text-sm text-muted-foreground">Only you see it. It comes at the time you pick, in your quiet hours too.</p>
    </Modal>
  )
}
const lower = s => s.charAt(0).toLowerCase() + s.slice(1)

/** The office's bar: what has gone off, on every page. */
export function DueReminders() {
  return <Pill key={usePersonKey()} />
}

function Pill() {
  const { pathname } = useLocation()
  const leave = useShellLeave()
  const { due, now, timezone } = useReminders()
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const a = useAnswer({ fades: true })
  const any = due.length > 0 || !!a.did || !!a.error
  const shown = open && any
  useEffect(() => { setOpen(false) }, [pathname])
  // Nothing left in it: closed, or it would open by itself when the next one goes off.
  useEffect(() => { if (!any) setOpen(false) }, [any])
  useEffect(() => {
    if (!shown) return undefined
    const away = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    const key = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key) }
  }, [shown])
  if (!due.length && !shown) return null
  return (
    <div className="relative shrink-0" ref={box}>
      {/* kit-ok: one of the bar's own pills, beside what is late */}
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={shown} data-testid="where-reminder"
        className={cn('h-12 px-4 max-w-[17rem] rounded-full text-sm font-bold flex items-center gap-2 touch-manipulation', due.length ? 'bg-amber-100 text-amber-900 hover:bg-amber-200' : 'bg-background')}>
        <AlarmClock className="w-4 h-4 shrink-0" />
        <span className="truncate">{!due.length ? 'No reminders due' : due.length === 1 ? due[0].words : due.length + ' reminders due'}</span>
      </button>
      {shown && (
        <div className="absolute right-0 top-14 z-50 w-[26rem] max-w-[90vw] max-h-[70vh] overflow-y-auto rounded-xl border bg-background shadow-xl p-4 space-y-4" role="dialog" aria-label="Your reminders" data-testid="reminder-panel">
          {a.error && <ErrorNote error={a.error} />}
          <JustDone a={a} timezone={timezone} className="" />
          {due.map(x => <DueRow key={x.id} r={x} now={now} timezone={timezone} a={a} />)}
          {pathname !== '/' && <Link to="/" onClick={leave.link('/')} className="inline-flex items-center min-h-[48px] text-sm text-primary underline underline-offset-2 touch-manipulation">All your reminders are on Home</Link>}
        </div>
      )}
    </div>
  )
}

/** The phone: the one that has waited longest, under the header of every page. */
export function DueStrip() {
  return <Strip key={usePersonKey()} />
}

function Strip() {
  const today = useLocation().pathname.startsWith('/mobile/today')
  const { due, now, timezone } = useReminders()
  const a = useAnswer({ fades: true })
  if (!due.length && !a.did && !a.error) return null
  const more = due.length - 1
  return (
    <div className={cn('shrink-0 border-b px-3 py-2 space-y-1', due.length ? 'border-amber-300 bg-amber-50' : 'bg-background')} data-testid="reminder-strip">
      <JustDone a={a} timezone={timezone} className="" />
      {due.length > 0 && (
        <DueRow r={due[0]} now={now} timezone={timezone} a={a} key={due[0].id}>
          {more > 0 && (today ? <span className="px-2 text-sm text-amber-900">and {more} more below</span>
            : <Link to="/mobile/today" className="px-2 inline-flex items-center min-h-[48px] text-sm text-amber-900 underline underline-offset-2 touch-manipulation">And {more} more</Link>)}
        </DueRow>
      )}
      {a.error && <p className="text-sm text-red-700" role="alert">{errorText(a.error)}</p>}
    </div>
  )
}
