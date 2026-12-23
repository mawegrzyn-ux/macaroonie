// src/pages/TestData.jsx
//
// Test data (/test-data, module test_data): made-up records at the venue in
// the bar above, for trying things out before a venue trades. Three tabs,
// each with what it adds and what it takes away again:
//   Bookings              a range of days filled to about a share of the
//                         tables; clearing removes only the ones made here
//                         (bookings.is_generated, migration 370), never one
//                         with a card payment
//   Till sales            past trading days (migration 245), a few weeks a
//                         request for a long range (tillChunks())
//   Food safety and checklists   past logs (migration 139)
// Nothing is added before the page has said what, and a delete counts first
// and wants the word DELETE. The words and the checks are
// components/bookings/testDataWords.js.

import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { FlaskConical, Loader2, Square } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { usePageVenue } from '@/components/layout/venue'
import { Days, TypedAsk } from '@/components/bookings/testDataParts'
import {
  addDays, addSums, BOOKING_STATUSES, clearProblem, countTotal, countWords, dayAt, HS_KINDS, hsProblem, NO_SUMS, plural, rangeWords, seededWords, seedProblem,
  tillChunks, tillLines, tillProblem,
} from '@/components/bookings/testDataWords'
import { Ask, Btn, Check, EmptyPage, ErrorNote, Field, Note, NumberBox, PageHeader, Pick, Section, Segmented, Tabs, ViewOnly } from '@/components/kit'

const TABS = [{ key: 'bookings', label: 'Bookings' }, { key: 'till', label: 'Till sales' }, { key: 'hs', label: 'Food safety and checklists' }]
const Wrong = ({ children, testid }) => (children ? <p className="text-sm text-red-700" role="alert" data-testid={testid}>{children}</p> : null)
const Counting = () => <p className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Counting</p>

function TestData() {
  const api = useApi()
  const perm = usePermission('test_data')
  const [tab, setTab] = useState('bookings')
  const { data: venues = [], isSuccess } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  const venue = venues.find(v => v.id === venueId)
  // The venue's own day; each part starts again at another venue.
  const at = venue && { venueId, name: venue.name, today: dayAt(venue.timezone) }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Test data" says={venue ? 'Made-up records for ' + venue.name + ', to try things out before it opens.' : 'Made-up records, to try things out before a venue opens.'}>
        <ViewOnly perm={perm} />
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {isSuccess && !venues.length && <EmptyPage icon={FlaskConical} title="Add a venue first" text="Test records belong to a venue." />}
          {at && (
            <>
              <Note testid="test-data-warning">
                <span className="flex items-start gap-3"><FlaskConical className="w-5 h-5 shrink-0 mt-0.5" />
                  <span><strong>Not for a venue that is trading.</strong> What you add here sits among {venue.name}&apos;s real records, on its pages and in its reports, until you delete it here. Deleting only ever takes away what was made here.</span></span>
              </Note>
              <Tabs value={tab} tabs={TABS} onChange={setTab} label="Test data" testid="test-data-tabs" />
              <ReadOnlyFieldset disabled={!perm.canManage}>
                {/* Kept while another tab is open: till sales may still be being made. */}
                {[['bookings', AddBookings, ClearBookings], ['till', AddTillSales, ClearTillSales], ['hs', AddLogs, ClearLogs]].map(([key, Add, Clear]) => (
                  <Part key={key + venueId} hidden={tab !== key} Add={Add} Clear={Clear} at={at} />
                ))}
              </ReadOnlyFieldset>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default inRole('test_data', 'Test data', TestData)

/** What is added and what is deleted again. "Added 28 ..." goes once a delete has run, and the delete starts on the days just added. */
function Part({ hidden, Add, Clear, at }) {
  const [clearedAt, setClearedAt] = useState(0)
  const [added, setAdded] = useState(null)   // { from, to }
  return (
    <div hidden={hidden} className="space-y-4">
      <Add at={at} clearedAt={clearedAt} onAdded={setAdded} />
      <Clear key={added ? added.from + added.to : ''} at={at} added={added} onCleared={() => setClearedAt(Date.now())} />
    </div>
  )
}

// ── Bookings ─────────────────────────────────────────────────

function AddBookings({ at, clearedAt, onAdded }) {
  const api = useApi()
  const qc = useQueryClient()
  const [from, setFrom] = useState(at.today)
  const [to, setTo] = useState(addDays(at.today, 29))
  const [pct, setPct] = useState(60)
  const [status, setStatus] = useState('confirmed')
  const [asking, setAsking] = useState(false)
  const seed = useMutation({
    mutationFn: () => api.post(`/venues/${at.venueId}/test-data/seed`, { date_from: from, date_to: to, occupancy_pct: pct, status }),
    onSuccess: () => { setAsking(false); onAdded({ from, to }); qc.invalidateQueries() },
  })
  const change = fn => v => { fn(v); setAsking(false); seed.reset() }
  const wrong = seedProblem({ from, to, pct })
  return (
    <Section title="Add test bookings" hint="Guests called Test Guest 1, Test Guest 2 and so on. No deposit is taken.">
      <Days from={from} to={to} onFrom={change(setFrom)} onTo={change(setTo)} />
      <div className="flex flex-wrap items-center gap-2 text-base">
        Fill about <NumberBox value={pct} max={100} ariaLabel="How full, in %" onChange={change(setPct)} /> % of the tables at each sitting, with bookings that are
        <Pick value={status} onChange={change(setStatus)} options={BOOKING_STATUSES} label="Booking status" />
      </div>
      <Wrong>{wrong}</Wrong>
      {asking ? (
        <Ask danger={false} title={'Add test bookings to ' + at.name + ' ' + rangeWords(from, to) + '?'}
          text={'About ' + pct + '% of the tables at each sitting are taken, so guests can\'t book those tables. Days the venue is closed are left empty.'}
          yes="Yes, add them" busy={seed.isPending} error={seed.error} onYes={() => seed.mutate()} onNo={() => { seed.reset(); setAsking(false) }} testid="bookings-seed-ask" />
      ) : <Btn kind="main" disabled={!!wrong} onClick={() => { seed.reset(); setAsking(true) }} data-testid="bookings-seed">Add test bookings</Btn>}
      {seed.data && seed.submittedAt > clearedAt && <Note tone="done" testid="bookings-seeded">{seededWords(seed.data)}</Note>}
    </Section>
  )
}

function ClearBookings({ at, added, onCleared }) {
  const api = useApi()
  const qc = useQueryClient()
  const [all, setAll] = useState(false)
  const [from, setFrom] = useState(added?.from ?? at.today)
  const [to, setTo] = useState(added?.to ?? addDays(at.today, 29))
  const [asking, setAsking] = useState(false)
  const [round, setRound] = useState(0)
  const wrong = clearProblem({ all, from, to })
  const path = `/venues/${at.venueId}/test-data/clear`
  const body = { mode: all ? 'all' : 'range', date_from: from, date_to: to }
  const preview = useQuery({
    queryKey: ['test-data-clear-preview', at.venueId, body.mode, from, to],
    queryFn: () => api.post(path, { ...body, dry_run: true }),
    enabled: asking && !wrong, staleTime: 0, gcTime: 0,
  })
  // The delete carries the count the person confirmed: when the test
  // bookings changed since (someone made more), the API deletes nothing and
  // answers 409 count_changed; the count is taken again and DELETE typed again.
  const clear = useMutation({
    mutationFn: () => api.post(path, { ...body, dry_run: false, confirm: true, expected_count: preview.data.count }),
    onSuccess: () => { setAsking(false); onCleared(); qc.invalidateQueries() },
    onError: err => { if (err?.body?.code === 'count_changed') { setRound(r => r + 1); preview.refetch() } },
  })
  const change = fn => v => { fn(v); setAsking(false); clear.reset() }
  const n = preview.data?.count || 0
  return (
    <Section title="Delete test bookings" hint="Only the ones made here. Real bookings are never touched, and a test booking with a card payment is kept.">
      <Segmented value={all ? 'all' : 'range'} label="Which test bookings" onChange={v => change(setAll)(v === 'all')}
        options={[{ value: 'range', label: 'Between two days', testid: 'bookings-clear-range' }, { value: 'all', label: 'Every test booking here', testid: 'bookings-clear-all' }]} />
      {!all && <Days from={from} to={to} onFrom={change(setFrom)} onTo={change(setTo)} ids={['bookings-clear-from', 'bookings-clear-to']} />}
      <Wrong>{wrong}</Wrong>
      {asking ? (
        <TypedAsk key={round} testid="bookings-clear" title={all ? 'Delete every test booking at ' + at.name + '?' : 'Delete the test bookings at ' + at.name + ' ' + rangeWords(from, to) + '?'}
          yes={'Yes, delete ' + plural(n, 'test booking')} ready={!!preview.data && !preview.isFetching && n > 0} none={!!preview.data && !preview.isFetching && !n} busy={clear.isPending} error={clear.error}
          onYes={() => clear.mutate()} onNo={() => { setAsking(false); clear.reset() }}>
          {preview.error ? <ErrorNote error={preview.error} /> : preview.isFetching || !preview.data ? <Counting /> : (
            <><p>{n ? plural(n, 'test booking') + (n === 1 ? ' goes' : ' go') + ' for good.' : 'There are no test bookings to delete.'}</p><Kept data={preview.data} future /></>
          )}
        </TypedAsk>
      ) : <Btn disabled={!!wrong} onClick={() => { clear.reset(); setAsking(true) }} data-testid="bookings-clear-open">Delete test bookings</Btn>}
      {clear.data && !asking && (
        <Note tone="done" testid="bookings-cleared"><p>Deleted {plural(clear.data.deleted, 'test booking')}.</p><Kept data={clear.data} /></Note>
      )}
    </Section>
  )
}

/** What a delete leaves: test bookings with a card payment, and bookings not made here. future: before it happens. */
function Kept({ data, future }) {
  return (
    <>
      {data.skipped > 0 && (
        <p data-testid="bookings-clear-skipped">{future
          ? plural(data.skipped, 'test booking') + ' with a card payment will be kept: a payment is never deleted here.'
          : 'Kept ' + plural(data.skipped, 'test booking') + ' with a card payment.'}</p>
      )}
      {data.others > 0 && (
        <p data-testid="bookings-clear-others">{future ? plural(data.others, 'other booking') + ' not made here will be kept.' : 'Kept ' + plural(data.others, 'other booking') + ' not made here.'}</p>
      )}
    </>
  )
}

// ── Till sales (migration 245) ───────────────────────────────

function AddTillSales({ at, clearedAt, onAdded }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [from, setFrom] = useState(addDays(at.today, -28))
  const [to, setTo] = useState(addDays(at.today, -1))
  const [perDay, setPerDay] = useState(120)
  const [skipClosed, setSkipClosed] = useState(true)
  const [run, setRun] = useState(null)
  // null, 'user' (Stop: say so after the request it is on) or 'reset'.
  // One of its own for each run, so a run let go of never carries on beside the next.
  const stop = useRef({})
  // Another choice: an earlier answer no longer applies. Leaving the page or
  // the venue stops a run after the request it is on, so nothing is made unseen.
  const change = fn => v => { fn(v); stop.current.why = 'reset'; setRun(null) }
  useEffect(() => () => { stop.current.why = 'reset' }, [])

  const wrong = tillProblem({ from, to, perDay, today: at.today })
  const busy = run?.phase === 'running'

  async function go(dry) {
    const parts = tillChunks(from, to, perDay)
    stop.current.why = 'reset'
    const mine = stop.current = { why: null }
    let sums = NO_SUMS
    const say = (phase, done, more) => setRun({ phase, dry, done, total: parts.length, sums, at: Date.now(), ...more })
    say('running', 0)
    for (let i = 0; i < parts.length; i++) {
      if (mine.why) {
        if (mine.why === 'user') say('stopped', i)
        if (!dry && i) qc.invalidateQueries()
        return
      }
      try {
        sums = addSums(sums, await api.post(`/venues/${at.venueId}/test-data/till/generate`, {
          date_from: parts[i][0], date_to: parts[i][1], per_day: perDay, skip_closed: skipClosed, dry_run: dry,
        }))
        if (!dry) onAdded({ from, to })
        if (mine.why === 'reset') { if (!dry) qc.invalidateQueries(); return }
        say('running', i + 1)
      } catch (err) {
        if (mine.why !== 'reset') say('error', i, { error: err?.message || 'That didn\'t work.' })
        if (!dry && i) qc.invalidateQueries()
        return
      }
    }
    say('done', parts.length)
    if (!dry) qc.invalidateQueries()
  }

  return (
    <Section title="Add past till sales" hint="Whole days as this venue's tills and kiosks would have taken them, with its menus, prices and staff. Nothing reaches the tills, the kitchen or Cash-up.">
      <Days from={from} to={to} onFrom={change(setFrom)} onTo={change(setTo)} max={addDays(at.today, -1)} ids={['till-from', 'till-to']} />
      <div>
        <div className="flex flex-wrap items-center gap-2 text-base">
          Make about <span data-testid="till-per-day"><NumberBox value={perDay} max={1000} ariaLabel="Orders a day" onChange={change(setPerDay)} /></span> orders a day.
        </div>
        <p className="text-sm text-muted-foreground mt-1">More on Fridays, Saturdays and in December, fewer on Mondays. Lunch and dinner are the busy times.</p>
      </div>
      <Check checked={skipClosed} onChange={change(setSkipClosed)} label="Leave out days the venue is closed" testid="till-skip-closed" />
      <Wrong testid="till-problem">{wrong}</Wrong>
      {!(busy && !run.dry) && <Btn kind={run?.dry && run.phase === 'done' ? 'plain' : 'main'} busy={busy} disabled={!!wrong} onClick={() => go(true)} data-testid="till-preview">See what it would add</Btn>}
      {run && (busy || run.dry || run.at > clearedAt) && (
        <TillResult run={run}>
          {run.phase === 'done' && run.dry && run.sums.orders > 0 && <Btn kind="main" onClick={() => go(false)} data-testid="till-generate">Add them to {at.name}</Btn>}
          {busy && !run.dry && <Btn onClick={() => { stop.current.why = 'user' }} data-testid="till-stop"><Square className="w-4 h-4" /> Stop after these days</Btn>}
          {run.phase === 'done' && !run.dry && <><Btn onClick={() => navigate('/pos/reports')}>See them in Till reports</Btn><Btn onClick={() => navigate('/reports')}>Open Reports</Btn></>}
        </TillResult>
      )}
    </Section>
  )
}

function TillResult({ run, children }) {
  const { sums: x, dry, phase } = run
  const tone = phase === 'error' ? 'late' : phase === 'done' && !dry ? 'done' : 'info'
  return (
    <div data-testid="till-result" data-phase={phase}>
      <Note tone={tone}>
        <div className="space-y-1">
          {phase === 'running' && (
            <p className="flex items-center gap-2 font-semibold"><Loader2 className="w-4 h-4 animate-spin" /> {dry ? 'Working it out' : 'Making the days'}: {run.done} of {plural(run.total, 'part')} done.{!dry && ' Keep this page open, at this venue, until it is finished.'}</p>
          )}
          <p className={cn(phase !== 'running' && 'text-base font-bold')} data-testid="till-made">
            {dry ? 'It would add about ' : phase === 'running' ? 'So far: ' : 'Added '}{plural(x.orders, 'order')} over {plural(x.days, 'day')}.
          </p>
          {phase === 'stopped' && <p>Stopped. The days made so far are kept: carry on from where it stopped, or delete them below.</p>}
          {phase === 'error' && <p data-testid="till-error">{String(run.error).replace(/\.$/, '')}.{!dry && run.done ? ' The days made before this are kept.' : ''}</p>}
          {tillLines(run).map(l => <p key={l}>{l}</p>)}
          {x.left_out > 0 && <p>{plural(x.left_out, 'order')} left out: nothing on the menu had a price.</p>}
          {x.refused_count > 0 && <p data-testid="till-refused">{plural(x.refused_count, 'order')} couldn&apos;t be made: {x.refused[0]?.error}</p>}
          {children && <div className="flex flex-wrap gap-2 pt-2 empty:hidden text-foreground">{children}</div>}
        </div>
      </Note>
    </div>
  )
}

function ClearTillSales({ at, added, onCleared }) {
  const api = useApi()
  const qc = useQueryClient()
  const [all, setAll] = useState(false)
  const [from, setFrom] = useState(added?.from ?? addDays(at.today, -28))
  const [to, setTo] = useState(added?.to ?? addDays(at.today, -1))
  const [asking, setAsking] = useState(false)
  const wrong = clearProblem({ all, from, to })
  const path = `/venues/${at.venueId}/test-data/till/clear`
  const body = all ? { all: true } : { date_from: from, date_to: to }
  const preview = useQuery({
    queryKey: ['test-data-till-clear', at.venueId, all, from, to], queryFn: () => api.post(path, { ...body, dry_run: true }),
    enabled: asking && !wrong, staleTime: 0, gcTime: 0,
  })
  const clear = useMutation({ mutationFn: () => api.post(path, { ...body, confirm: true }), onSuccess: () => { setAsking(false); onCleared(); qc.invalidateQueries() } })
  const change = fn => v => { fn(v); setAsking(false); clear.reset() }
  const n = preview.data?.days || 0
  return (
    <Section title="Delete test till sales" hint="Only the days made here, with their checks. Real till sales are never touched.">
      <Segmented value={all ? 'all' : 'range'} label="Which test days" onChange={v => change(setAll)(v === 'all')}
        options={[{ value: 'range', label: 'Between two days', testid: 'till-clear-range' }, { value: 'all', label: 'Every test day here', testid: 'till-clear-all' }]} />
      {!all && <Days from={from} to={to} onFrom={change(setFrom)} onTo={change(setTo)} ids={['till-clear-from', 'till-clear-to']} />}
      <Wrong>{wrong}</Wrong>
      {asking ? (
        <TypedAsk testid="till-clear" title={all ? 'Delete every test day of till sales at ' + at.name + '?' : 'Delete the test till sales at ' + at.name + ' ' + rangeWords(from, to) + '?'}
          yes={'Yes, delete ' + plural(n, 'test day')} ready={!!preview.data && !preview.isFetching && n > 0} none={!!preview.data && !preview.isFetching && !n} busy={clear.isPending} error={clear.error}
          onYes={() => clear.mutate()} onNo={() => { setAsking(false); clear.reset() }}>
          {preview.error ? <ErrorNote error={preview.error} /> : preview.isFetching || !preview.data ? <Counting />
            : <p>{n ? plural(n, 'test day') + ' with ' + plural(preview.data.checks, 'check') + (n === 1 ? ' goes' : ' go') + ' for good.' : 'There are no test days to delete.'}</p>}
        </TypedAsk>
      ) : <Btn disabled={!!wrong} onClick={() => { clear.reset(); setAsking(true) }} data-testid="till-clear-open">Delete test till sales</Btn>}
      {clear.data && !asking && <Note tone="done" testid="till-cleared">Deleted {plural(clear.data.days, 'test day')} with {plural(clear.data.checks, 'check')}.</Note>}
    </Section>
  )
}

// ── Food safety and checklists (migration 139) ───────────────

const EVERY_KIND = HS_KINDS.map(k => k.key)

function Kinds({ kinds, onChange, withHints }) {
  return (
    <Field group label={withHints ? 'What to make' : 'What to delete'}>
      <div className="grid sm:grid-cols-2 gap-x-6">
        {HS_KINDS.map(k => (
          <Check key={k.key} checked={kinds.includes(k.key)} label={k.label} hint={withHints ? k.hint : undefined}
            onChange={on => onChange(on ? [...kinds, k.key] : kinds.filter(x => x !== k.key))} />
        ))}
      </div>
    </Field>
  )
}

function AddLogs({ at, clearedAt, onAdded }) {
  const api = useApi()
  const qc = useQueryClient()
  const [from, setFrom] = useState(addDays(at.today, -30))
  const [to, setTo] = useState(addDays(at.today, -1))
  const [kinds, setKinds] = useState(EVERY_KIND)
  const [issuePct, setIssuePct] = useState(3)
  const [skipClosed, setSkipClosed] = useState(true)
  const [lists, setLists] = useState(null)   // the checklists to finish; null is all of them
  const { data: templates = [] } = useQuery({ queryKey: ['checklist-templates', at.venueId], queryFn: () => api.get(`/checklists/templates?venue_id=${at.venueId}`) })

  const send = dry => api.post(`/venues/${at.venueId}/test-data/hs/generate`, {
    date_from: from, date_to: to, kinds, issue_pct: Math.max(0, Math.min(30, Number(issuePct) || 0)), skip_closed: skipClosed, checklist_template_ids: lists, dry_run: dry,
  })
  const preview = useMutation({ mutationFn: () => send(true) })
  const make = useMutation({ mutationFn: () => send(false), onSuccess: () => { preview.reset(); onAdded({ from, to }); qc.invalidateQueries() } })
  // Any change makes an earlier answer stale.
  const change = fn => v => { fn(v); preview.reset(); make.reset() }
  const chosen = lists ?? templates.map(t => t.id)
  const wrong = hsProblem({ from, to, kinds, today: at.today })
  const seen = preview.data && !make.data
  return (
    <Section title="Add past food safety logs and checklists" hint="Believable records for days gone by, signed with the venue's staff names. A day that already has a reading is left alone.">
      <Days from={from} to={to} onFrom={change(setFrom)} onTo={change(setTo)} max={at.today} />
      <Kinds kinds={kinds} onChange={change(setKinds)} withHints />
      {kinds.includes('checklists') && templates.length > 0 && (
        <Field group label="Which checklists">
          <div className="grid sm:grid-cols-2 gap-x-6">
            {templates.map(t => (
              <Check key={t.id} checked={chosen.includes(t.id)} label={t.name} hint={{ daily: 'Every day', weekly: 'Every week', monthly: 'Every month' }[t.frequency] || t.frequency}
                onChange={on => { const next = on ? [...chosen, t.id] : chosen.filter(x => x !== t.id); change(setLists)(next.length === templates.length ? null : next) }} />
            ))}
          </div>
        </Field>
      )}
      <div>
        <div className="flex flex-wrap items-center gap-2 text-base">
          Put about <NumberBox value={issuePct} max={30} ariaLabel="Readings out of range, in %" onChange={change(setIssuePct)} /> % of the readings out of range.
        </div>
        <p className="text-sm text-muted-foreground mt-1">Each of those gets a corrective action, as a real one would. 0 keeps them all in range.</p>
      </div>
      <Check checked={skipClosed} onChange={change(setSkipClosed)} label="Leave out days the venue is closed" />
      <Wrong>{wrong}</Wrong>
      <Btn kind={seen ? 'plain' : 'main'} busy={preview.isPending} disabled={!!wrong || make.isPending} onClick={() => { make.reset(); preview.mutate() }} data-testid="hs-preview">See what it would add</Btn>
      <ErrorNote error={preview.error || make.error} />
      {((make.data && make.submittedAt > clearedAt) || preview.data) && (
        <LogsResult data={make.data ?? preview.data} done={!!make.data}>
          {seen && countTotal(preview.data) + (preview.data.checklists_completed_existing || 0) > 0 && <Btn kind="main" busy={make.isPending} onClick={() => make.mutate()} data-testid="hs-generate">Add them to {at.name}</Btn>}
        </LogsResult>
      )}
    </Section>
  )
}

function LogsResult({ data, done, children }) {
  const started = data.checklists_completed_existing || 0
  return (
    <Note tone={done ? 'done' : 'info'} testid="hs-result">
      <div className="space-y-1">
        <p className="text-base font-bold">{done ? 'Added ' : 'It would add about '}{countWords(data)}, on {data.days_filled} of {plural(data.days_total, 'day')}.</p>
        {started > 0 && <p>{done ? 'Finished ' : 'It would also finish '}{plural(started, 'checklist')} someone had started. Those stay finished when you delete.</p>}
        {data.out_of_range > 0 && <p>{plural(data.out_of_range, 'reading')} out of range, {data.out_of_range === 1 ? 'with' : 'each with'} a corrective action.</p>}
        {data.notes?.map(n => <p key={n}>{n.replace(/\.?$/, '.')}</p>)}
        <div className="flex flex-wrap gap-2 pt-2 empty:hidden text-foreground">{children}</div>
      </div>
    </Note>
  )
}

function ClearLogs({ at, added, onCleared }) {
  const api = useApi()
  const qc = useQueryClient()
  const [from, setFrom] = useState(added?.from ?? addDays(at.today, -30))
  const [to, setTo] = useState(added?.to ?? at.today)
  const [kinds, setKinds] = useState(EVERY_KIND)
  const [asking, setAsking] = useState(false)
  const wrong = clearProblem({ from, to }) || (kinds.length ? null : 'Tick what to delete.')
  const path = `/venues/${at.venueId}/test-data/hs/clear`
  const body = { date_from: from, date_to: to, kinds }
  const preview = useQuery({
    queryKey: ['test-data-hs-clear-preview', at.venueId, from, to, kinds], queryFn: () => api.post(path, { ...body, dry_run: true }),
    enabled: asking && !wrong, staleTime: 0, gcTime: 0,
  })
  const clear = useMutation({ mutationFn: () => api.post(path, { ...body, confirm: true }), onSuccess: () => { setAsking(false); onCleared(); qc.invalidateQueries() } })
  const change = fn => v => { fn(v); setAsking(false); clear.reset() }
  const n = countTotal(preview.data)
  return (
    <Section title="Delete test food safety logs and checklists" hint="Only what was made here. Readings and checklists people filled in are never touched.">
      <Days from={from} to={to} onFrom={change(setFrom)} onTo={change(setTo)} />
      <Kinds kinds={kinds} onChange={change(setKinds)} />
      <Wrong>{wrong}</Wrong>
      {asking ? (
        <TypedAsk testid="hs-clear" title={'Delete the test logs at ' + at.name + ' ' + rangeWords(from, to) + '?'}
          yes={'Yes, delete ' + plural(n, 'record')} ready={!!preview.data && !preview.isFetching && n > 0} none={!!preview.data && !preview.isFetching && !n} busy={clear.isPending} error={clear.error}
          onYes={() => clear.mutate()} onNo={() => { setAsking(false); clear.reset() }}>
          {preview.error ? <ErrorNote error={preview.error} /> : preview.isFetching || !preview.data ? <Counting />
            : <p>{n ? countWords(preview.data) + (n === 1 ? ' goes' : ' go') + ' for good.' : 'There are no test logs to delete.'}</p>}
        </TypedAsk>
      ) : <Btn disabled={!!wrong} onClick={() => { clear.reset(); setAsking(true) }} data-testid="hs-clear-open">Delete test logs</Btn>}
      {clear.data && !asking && <Note tone="done" testid="hs-cleared">Deleted {countWords(clear.data)}.</Note>}
    </Section>
  )
}
