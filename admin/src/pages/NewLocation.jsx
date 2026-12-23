// src/pages/NewLocation.jsx: /new-location and /new-location/:id
//
// New venue (routes/storeOpenings.js, shared/storeOpening.js): set up from
// scratch or like another venue, step by step: the venue, the brand and theme
// (the group's, and optionally this venue's own web look), the menu (read from
// photos or a PDF, or the group's menus), opening hours, tables and booking
// rules, everything else (copy, set up here or later; devices), then check and
// create it in one go. The first address lists the setups going on and starts
// one; the second is one setup, which opens at the first step with nothing
// yet (?step= names another). Pepper is optional: a description fills in what
// the person hasn't set, and its questions show on top. After creating, the
// page shows what is left to do, to tick off, and what was set up. The steps
// live in components/venueSetup/steps.jsx, the words in setupWords.js.

import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check as Tick, ChevronDown, ChevronRight, Clock, Loader2, Plus, Printer, Store } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { useAiStatus } from '@/components/ai/ChatView'
import { useBrandKit } from '@/components/themes/ThemeMaker'
import { printHtml } from '@/components/purchasing/shared'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Modal, PageHeader, Pick, Section, Segmented, ViewOnly } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { areaLabel } from '@shared/storeOpening.js'
import { Spinner, Working } from '@/components/venueSetup/ui'
import {
  VenueStep, BrandStep, MenuStep, HoursStep, TablesStep, RestStep, CheckStep, CreatedCard, CreatedAreas,
} from '@/components/venueSetup/steps'
import { QuestionsCard } from '@/components/venueSetup/questions'
import {
  STEP_KEYS, carryOnAt, dayWords, listState, plural, setupName, setupSentence, startSentence, stepStates,
} from '@/components/venueSetup/setupWords'

const BASE = '/ai/store-openings'
const Page = ({ children }) => <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">{children}</div>

// ── Starting, and the ones going on ─────────────────────────────

function OpeningRows({ title, openings }) {
  return (
    <Section title={title} bodyClass="p-0">
      <div className="divide-y">
        {openings.map(o => {
          const s = listState(o)
          return (
            <Link key={o.id} to={'/new-location/' + o.id} data-testid="nl-list-item" className="flex items-center gap-3 px-4 py-3 min-h-[64px] hover:bg-muted touch-manipulation">
              <Store className="w-5 h-5 text-muted-foreground shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold truncate">{o.venue_name || o.name || 'New venue, no name yet'}</span>
                <span className="block text-sm text-muted-foreground">{o.status === 'created' ? 'Created on ' + dayWords(o.opened_at || o.updated_at) : 'Last changed on ' + dayWords(o.updated_at)}</span>
              </span>
              {o.busy && <Loader2 className="w-4 h-4 animate-spin" aria-label={ASSISTANT_NAME + ' is working on it'} />}
              <Chip tone={s.tone}>{s.label}</Chip>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </Link>
          )
        })}
      </div>
    </Section>
  )
}

function StartCard({ venues, onCancel }) {
  const api = useApi()
  const qc = useQueryClient()
  const nav = useNavigate()
  const first = venues.length === 0
  const [how, setHow] = useState('scratch')
  const [template, setTemplate] = useState('')
  const start = useMutation({
    mutationFn: () => api.post(BASE + '/wizard', { template_venue_id: (how === 'like' && template) || null }),
    onSuccess: o => {
      qc.setQueryData(['store-opening', o.id], o)
      qc.invalidateQueries({ queryKey: ['store-openings'] })
      nav('/new-location/' + o.id)
    },
  })
  return (
    <Section title={first ? 'Your first venue' : 'A new venue'} testid="nl-start-card"
      hint={'Seven short steps: the venue, ' + (first ? 'your brand' : 'its look') + ', the menu, opening hours, tables, everything else, then a check. You can stop and come back.'}>
      {!first && (
        <>
          <Field label="How do you want to start?" group>
            <Segmented label="How do you want to start?" value={how} onChange={setHow}
              options={[{ value: 'scratch', label: 'From scratch', testid: 'nl-scratch' }, { value: 'like', label: 'Like a venue you have', testid: 'nl-like' }]} />
          </Field>
          {how === 'scratch'
            ? <p className="text-sm text-muted-foreground">You fill in each step. What you leave starts with the usual settings.</p>
            : (
              <Field label="Which venue is it like?" hint="Its hours, tables, rules and settings are copied. Then you change what is different.">
                <Pick label="Which venue is it like?" value={template} onChange={setTemplate} data-testid="nl-template"
                  options={[{ value: '', label: 'Pick a venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
              </Field>
            )}
        </>
      )}
      <ErrorNote error={start.error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" busy={start.isPending} disabled={how === 'like' && !template} onClick={() => start.mutate()} data-testid="nl-start">Start</Btn>
        {onCancel && <Btn onClick={onCancel} disabled={start.isPending}>Cancel</Btn>}
      </div>
    </Section>
  )
}

function StartPage({ openings, error, loading, venues, perm }) {
  const [starting, setStarting] = useState(false)
  const going = openings.filter(o => o.status !== 'created')
  const created = openings.filter(o => o.status === 'created')
  const form = perm.canManage && (starting || !going.length)
  return (
    <>
      <PageHeader title="New venue" says={loading ? null : startSentence(openings)}><ViewOnly perm={perm} /></PageHeader>
      <Page>
        <div className="max-w-3xl space-y-4" data-testid="nl-list">
          {loading ? <Spinner /> : (
            <>
              <ErrorNote error={error} />
              {going.length > 0 && <OpeningRows title="Carry on" openings={going} />}
              {form ? <StartCard venues={venues} onCancel={going.length ? () => setStarting(false) : null} />
                : perm.canManage && <Btn onClick={() => setStarting(true)} data-testid="nl-new"><Plus className="w-4 h-4" /> Start another venue</Btn>}
              {!perm.canManage && !openings.length && !error && <EmptyPage icon={Store} title="No venue is being set up" text="Someone with Manage on Venues can start one here." />}
              {created.length > 0 && <OpeningRows title="Created" openings={created} />}
            </>
          )}
        </div>
      </Page>
    </>
  )
}

// ── Print ───────────────────────────────────────────────────────

function summaryHtml(o) {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const p = o.plan
  const addr = [p.location.address_line1, p.location.address_line2, p.location.city, p.location.postcode, p.location.country].filter(Boolean).join(', ')
  const created = o.status === 'created'
  const rows = o.areas.map(a => '<tr><th>' + esc(a.label) + '</th><td>' + esc(created && a.result
    ? (a.result.lines?.length ? a.result.lines.join('. ') + '.' : 'Left for later.')
    : a.preview) + '</td></tr>').join('')
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(setupName(o)) + '</title><style>'
    + 'body{font:13px/1.5 system-ui,-apple-system,Segoe UI,Arial,sans-serif;color:#111;margin:18mm}h1{font-size:22px;margin:0 0 4px}'
    + 'h2{font-size:15px;margin:18px 0 6px}.meta{color:#555;margin:0 0 12px}'
    + 'table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #ddd}th{width:30%;font-weight:600}'
    + 'ul{margin:0;padding-left:18px}li{margin:2px 0}.done{color:#555}@page{margin:12mm}</style></head><body>'
    + '<h1>' + esc(setupName(o)) + '</h1>'
    + '<p class="meta">' + esc([addr, p.opening_date ? 'Opens on ' + dayWords(p.opening_date) : '', o.template ? 'Like ' + o.template.name : ''].filter(Boolean).join('. ')) + '</p>'
    + (o.brief?.summary ? '<p>' + esc(o.brief.summary) + '</p>' : '')
    + '<h2>' + (created ? 'What was set up' : 'What will be set up') + '</h2><table>' + rows + '</table>'
    + (created && o.followups?.length
      ? '<h2>Still to do</h2><ul>' + o.followups.map(f => '<li class="' + (f.done ? 'done' : '') + '">' + (f.done ? '&#10003; ' : '') + esc(f.text) + '</li>').join('') + '</ul>' : '')
    + '<p class="meta" style="margin-top:20px">Printed on ' + new Date().toLocaleDateString('en-GB') + '</p>'
    + '</body></html>'
}

// ── One setup ───────────────────────────────────────────────────

function StepList({ steps, step, onGo }) {
  return (
    <ol className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible" aria-label="Steps" data-testid="wz-steps">
      {steps.map((s, i) => {
        const on = s.key === step
        return (
          <li key={s.key} className="shrink-0">
            {/* kit-ok: a whole row that goes to its step */}
            <button type="button" onClick={() => onGo(s.key)} aria-current={on ? 'step' : undefined} data-step={s.key} data-state={s.state}
              className={cn('w-full flex items-center gap-3 min-h-[60px] px-3 py-2 rounded-lg text-left touch-manipulation', on ? 'bg-foreground text-background' : 'hover:bg-muted')}>
              <span className={cn('inline-flex w-8 h-8 items-center justify-center rounded-full text-sm font-semibold shrink-0',
                s.state === 'done' ? 'bg-emerald-100 text-emerald-800' : on ? 'bg-background text-foreground' : 'bg-muted')}>
                {s.state === 'done' ? <Tick className="w-4 h-4" /> : s.state === 'later' ? <Clock className="w-4 h-4" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{s.name}</span>
                <span className={cn('block text-xs', !on && 'text-muted-foreground')}>{s.says}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function WizardView({ id, venues, perm }) {
  const api = useApi()
  const qc = useQueryClient()
  const nav = useNavigate()
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const guard = useRef(null)
  const scroller = useRef(null)
  const start = useRef(null)
  const [pending, setPending] = useState(null)
  const [savingAway, setSavingAway] = useState(false)
  const [asksDelete, setAsksDelete] = useState(false)
  // What is typed for Pepper and not sent (null: nothing). Kept here, so moving to another step keeps it.
  const [told, setTold] = useState(null)
  const { data: ai } = useAiStatus()
  const brandKit = useBrandKit()
  const readOnly = !perm.canManage

  const { data: o, error, isLoading } = useQuery({
    queryKey: ['store-opening', id],
    queryFn: () => api.get(`${BASE}/${id}`),
    refetchInterval: q => (q.state.data?.busy ? 3000 : false),
  })
  const done = data => {
    qc.setQueryData(['store-opening', id], data)
    qc.invalidateQueries({ queryKey: ['store-openings'] })
    return data
  }
  const patch = body => api.patch(`${BASE}/${id}`, body).then(done)
  const toTop = () => requestAnimationFrame(() => { if (scroller.current) scroller.current.scrollTop = 0 })
  const aiStep = useMutation({ mutationFn: ({ path, body }) => api.post(`${BASE}/${id}/${path}`, body), onMutate: toTop, onSuccess: done })
  const create = useMutation({
    mutationFn: () => api.post(`${BASE}/${id}/create`, {}),
    onSuccess: d => { done(d); toTop(); qc.invalidateQueries({ queryKey: ['venues'] }); qc.invalidateQueries({ queryKey: ['me'] }) },
  })
  const tick = useMutation({ mutationFn: ({ key, value }) => api.patch(`${BASE}/${id}/followups/${encodeURIComponent(key)}`, { done: value }), onSuccess: done })
  const remove = useMutation({
    mutationFn: () => api.delete(`${BASE}/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['store-openings'] }); nav('/new-location') },
  })

  useUnsavedWork(!readOnly && told !== null && told.trim() !== (o?.input || '').trim())

  const steps = o ? stepStates(o, { first: venues.length === 0, brand: !!brandKit }) : []
  // Someone who comes back carries on at the first step with nothing yet. Worked out once, so a save never moves the page.
  if (o && !start.current) start.current = carryOnAt(steps)
  const step = STEP_KEYS.includes(params.get('step')) ? params.get('step') : start.current
  const index = STEP_KEYS.indexOf(step)
  const setStep = key => {
    setPending(null)
    setParams(p => { const n = new URLSearchParams(p); n.set('step', key); return n }, { replace: false })
    toTop()
  }
  const go = key => {
    if (key === step) return
    if (guard.current?.apart) leave(() => setStep(key))
    else if (guard.current?.dirty) setPending(key)
    else setStep(key)
  }
  const next = () => setStep(STEP_KEYS[Math.min(STEP_KEYS.length - 1, index + 1)])
  const back = index > 0 ? () => go(STEP_KEYS[index - 1]) : null

  const all = <Btn onClick={() => leave(() => nav('/new-location'))} data-testid="nl-all"><ArrowLeft className="w-4 h-4" /> All new venues</Btn>
  if (!o) {
    return (
      <>
        <PageHeader title="New venue">{all}</PageHeader>
        <Page>{isLoading ? <Spinner /> : <div className="max-w-3xl"><ErrorNote error={error} /></div>}</Page>
      </>
    )
  }
  const created = o.status === 'created'
  const working = aiStep.isPending || o.busy
  const asks = o.status === 'questions'
  const props = { o, venues, readOnly: readOnly || working, patch, guard, onNext: next, onBack: back }

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="nl-opening" data-status={o.status}>
      <PageHeader title={<span data-testid="nl-title">{setupName(o)}</span>} says={setupSentence(o, steps)}>
        <ViewOnly perm={perm} />
        {all}
        <Btn onClick={() => printHtml(summaryHtml(o))} data-testid="nl-print"><Printer className="w-4 h-4" /> Print</Btn>
      </PageHeader>
      <div ref={scroller} className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        {created ? (
          <div className="max-w-4xl space-y-4">
            <CreatedCard opening={o} readOnly={readOnly} busyKey={tick.isPending ? tick.variables.key : null} error={tick.error} onTick={(key, value) => tick.mutate({ key, value })} />
            <CreatedAreas areas={o.areas} />
            {o.history?.length > 0 && <HistoryCard opening={o} />}
          </div>
        ) : (
          <div className="max-w-5xl flex flex-col md:flex-row gap-5 md:items-start">
            <div className="md:w-60 shrink-0 md:sticky md:top-0"><StepList steps={steps} step={step} onGo={go} /></div>
            <div className="flex-1 min-w-0 space-y-4" data-testid="wz-main">
              <ErrorNote error={aiStep.error} />
              {working && <Working what={aiStep.variables?.path === 'deep-dive' ? ASSISTANT_NAME + ' is taking a closer look' : ASSISTANT_NAME + ' is filling in the steps'} />}
              {/* Hidden, not taken away, while Pepper reads: the answers are still there when a send fails. */}
              {asks && (
                <div className={cn(working && 'hidden')}>
                  <QuestionsCard opening={o} readOnly={readOnly} busy={working} onAnswer={answers => aiStep.mutate({ path: 'answers', body: { answers } })} />
                </div>
              )}
              {step === 'venue' && <VenueStep {...props} onBack={null} ai={ai} told={told} setTold={setTold} describing={working} onDescribe={input => aiStep.mutate({ path: 'describe', body: { input } }, { onSuccess: () => setTold(null) })} />}
              {step === 'brand' && <BrandStep {...props} />}
              {step === 'menu' && <MenuStep {...props} />}
              {step === 'hours' && <HoursStep {...props} />}
              {step === 'tables' && <TablesStep {...props} />}
              {step === 'rest' && <RestStep {...props} onDeepDive={area => aiStep.mutate({ path: 'deep-dive', body: { area } })} />}
              {step === 'check' && <CheckStep o={o} readOnly={readOnly} onBack={back} onGo={setStep} creating={create.isPending} error={create.error} onCreate={() => create.mutate()} />}
              {o.history?.length > 0 && <HistoryCard opening={o} />}
              {!readOnly && (asksDelete
                ? <Ask testid="nl-delete" title="Delete this setup?" text="Nothing has been created yet, so only what you filled in here goes." yes="Yes, delete it" no="Keep it"
                    busy={remove.isPending} error={remove.error} onYes={() => remove.mutate()} onNo={() => setAsksDelete(false)} />
                : <Btn kind="quiet" className="-ml-3" onClick={() => setAsksDelete(true)} data-testid="nl-delete">Delete this setup</Btn>)}
            </div>
          </div>
        )}
      </div>
      {pending && (
        <Modal title="Save this step first?" onClose={() => setPending(null)} dirty={false} testid="wz-pending"
          footer={<>
            <Btn kind="main" busy={savingAway} data-testid="wz-pending-save"
              onClick={async () => {
                setSavingAway(true)
                const ok = await guard.current?.save()
                setSavingAway(false)
                // Refused: back to the step, where the reason is beside its button.
                if (ok === false) setPending(null)
                else setStep(pending)
              }}>Save and go</Btn>
            <Btn disabled={savingAway} onClick={() => setStep(pending)} data-testid="wz-pending-discard">Don&apos;t save</Btn>
            <Btn kind="quiet" disabled={savingAway} onClick={() => setPending(null)}>Stay here</Btn>
          </>}>
          <p className="text-sm">What you changed on {steps[index]?.name} isn&apos;t saved yet.</p>
        </Modal>
      )}
    </div>
  )
}

const KIND = { scope: 'First look', answers: 'Your answers', deep_dive: 'A closer look', change: 'A change you asked for' }

/** What was asked of Pepper and what it said, folded away. */
function HistoryCard({ opening }) {
  const [open, setOpen] = useState(false)
  const qText = new Map(opening.history.flatMap(h => h.questions.map(q => [q.id, q.text])))
  return (
    <div className="space-y-3">
      <Btn kind="quiet" className="-ml-3" onClick={() => setOpen(v => !v)} aria-expanded={open}>
        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />} What {ASSISTANT_NAME} did here ({plural(opening.history.length, 'step')})
      </Btn>
      {open && (
        <Section>
          {opening.input && <div className="text-sm"><p className="font-semibold">What you told it</p><p className="whitespace-pre-wrap">{opening.input}</p></div>}
          {opening.history.map((h, i) => (
            <div key={i} className="text-sm space-y-1">
              <p className="font-semibold">{KIND[h.kind] || h.kind}{h.area ? ': ' + areaLabel(h.area) : ''}</p>
              <p className="text-muted-foreground">{new Date(h.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{h.by ? ', ' + h.by : ''}</p>
              {h.request && <p>&quot;{h.request}&quot;</p>}
              {h.answers && Object.entries(h.answers).map(([qid, v]) => <p key={qid}><span className="text-muted-foreground">{qText.get(qid) || qid}</span> {v || 'Left to ' + ASSISTANT_NAME}</p>)}
              {h.summary && <p>{h.summary}</p>}
            </div>
          ))}
        </Section>
      )}
    </div>
  )
}

// ── The page ────────────────────────────────────────────────────

function NewLocation() {
  const api = useApi()
  const { id } = useParams()
  const perm = usePermission('venues')
  const openings = useQuery({ queryKey: ['store-openings'], queryFn: () => api.get(BASE) })
  const venues = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="new-location">
      {/* What a first venue is asked differs, so nothing is asked before the venues are here. */}
      {!venues.data ? (
        <>
          <PageHeader title="New venue" />
          <Page>{venues.error ? <div className="max-w-3xl"><ErrorNote error={venues.error} /></div> : <Spinner />}</Page>
        </>
      ) : id ? <WizardView key={id} id={id} venues={venues.data} perm={perm} />
        : <StartPage openings={openings.data || []} loading={openings.isLoading} error={openings.error} venues={venues.data} perm={perm} />}
    </div>
  )
}

export default inRole('venues', 'New venue', NewLocation)
