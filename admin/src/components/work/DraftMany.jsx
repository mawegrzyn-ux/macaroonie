// Pepper drafts the steps of many recipes in one go (?tab=draft;
// docs/PROCESS_FLOWS.md 12.5): pick the recipes that have no steps yet, look
// at each draft as it arrives, and keep the ones that are right. What is kept
// is saved as a draft, for a person to check like any other. Until then
// nothing is saved, and the page asks before it is left.
//
// Each recipe is a request of its own, three at a time: one that fails takes
// none of the others with it, and Stop leaves the rest undone. A draft Pepper
// put a figure in that the method doesn't have isn't ticked until someone has
// looked.
//
// API: POST /ai/work/recipes/:id/draft, then PUT /work/recipes/:id.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ListOrdered, Loader2, Sparkles, Square } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAsk } from '@/components/layout/AskBar'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Check, Chip, EmptyPage, ErrorNote, Note, PageHeader, Section, errorText } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { allSteps, partName } from '@shared/work/steps.js'
import { StationTag } from './parts'
import { MOST_DRAFTS, draftable, draftSays, pickSays, stepTime } from './workWords'

const AT_ONCE = 3

/** One draft to read: its steps, where each time was read from, and what to look at. */
function DraftSteps({ draft, stations }) {
  const byId = new Map(stations.map(s => [s.id, s])), figures = new Map(draft.unsaid.map(u => [u.step_id, u.figures]))
  const { doc } = draft
  let no = 0
  return (
    <div className="space-y-3 pb-3" data-testid="draft-steps">
      {draft.notes && <Note tone="info"><span className="font-medium">{ASSISTANT_NAME} says:</span> {draft.notes}</Note>}
      {doc.parts.map((p, i) => (
        <div key={p.id}>
          {(doc.parts.length > 1 || p.name) && <p className="text-sm font-semibold pb-1">{partName(doc, p.id)}{p.together && i > 0 && <span className="font-normal text-muted-foreground">, at the same time as {partName(doc, doc.parts[i - 1].id)}</span>}</p>}
          <ol className="divide-y rounded-xl border bg-background">
            {p.steps.map(s => {
              no += 1
              const said = draft.said[s.id], from = said && [said.hands, said.wait].filter((w, j, all) => w && all.indexOf(w) === j)
              return (
                <li key={s.id} className="flex items-start gap-3 px-3 py-2.5">
                  <span className="w-5 pt-1 text-right text-sm tabular-nums text-muted-foreground">{no}</span>
                  <StationTag station={byId.get(s.station_id)} />
                  <span className="flex-1 min-w-0 pt-1 text-sm">
                    <span className="block font-medium break-words">{s.words}</span>
                    {!!s.takes.length && <span className="block text-muted-foreground break-words">Goes in: {s.takes.map(k => draft.names[k]).join(', ')}</span>}
                    {from && <span className="block text-muted-foreground break-words">The method says: {from.map(w => '"' + w + '"').join(' and ')}</span>}
                    {figures.has(s.id) && <span className="block text-amber-800 font-medium" data-testid="draft-figure">The method doesn&apos;t say {figures.get(s.id).join(' or ')}. Is it right?</span>}
                  </span>
                  <span className="pt-1 text-sm tabular-nums text-right text-muted-foreground max-w-[8rem]">{stepTime(s)}</span>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
      {!!draft.problems.length && <ul className="text-sm space-y-1">{draft.problems.map((p, i) => <li key={i}>{p.text}</li>)}</ul>}
    </div>
  )
}

/** state: { at: 'asked' | 'writing' | 'here' | 'failed' | 'saving' | 'saved', draft, keep, error } */
function Row({ w, state, open, stations, onOpen, onKeep, onAgain, onEdit }) {
  const { at, draft } = state
  return (
    <div data-testid="draft-row" data-at={at}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[60px] py-1.5">
        {at === 'here' ? <Check checked={state.keep} onChange={onKeep} label={<span className="sr-only">Keep the draft of {w.name}</span>} className="justify-center w-12" testid="draft-keep" /> : <span className="w-12 flex justify-center">{(at === 'writing' || at === 'saving') && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" aria-hidden="true" />}</span>}
        <span className="flex-1 min-w-[12rem]">
          <span className="block text-sm font-semibold break-words">{w.name}</span>
          <span className={cn('block text-sm break-words', at === 'failed' ? 'text-red-700' : 'text-muted-foreground')} role="status">{at === 'failed' ? errorText(state.error) : draftSays(at, draft)}</span>
        </span>
        {at === 'here' && draft.guess && <Chip tone="due">A guess, no method</Chip>}
        {at === 'here' && !!draft.unsaid.length && <Chip tone="due">Look at a figure</Chip>}
        {at === 'failed' && onAgain && <Btn onClick={onAgain}>Try again</Btn>}
        {at === 'saved' && <Btn onClick={onEdit} data-testid="draft-edit">Open it</Btn>}
        {at === 'here' && <Btn kind="quiet" onClick={onOpen} aria-expanded={open} data-testid="draft-look">{open ? 'Hide the steps' : 'Look at the steps'} <ChevronDown className={cn('w-4 h-4', open && 'rotate-180')} /></Btn>}
      </div>
      {at === 'here' && open && <DraftSteps draft={draft} stations={stations} />}
    </div>
  )
}

/** onClose(): the list; onDrafts(): the list, only the drafts to check; onOpen(w): one process. */
export default function DraftMany({ perm, onClose, onDrafts, onOpen, onStations }) {
  const api = useApi()
  const qc = useQueryClient()
  const ask = useAsk()
  const leave = useLeaveQuestion()
  const { data, error } = useQuery({ queryKey: ['work', 'list'], queryFn: () => api.get('/work') })
  const [picked, setPicked] = useState(null)   // recipe ids, null until the list is here
  const [rows, setRows] = useState(null)       // recipe id -> state, null while picking
  const [open, setOpen] = useState(() => new Set())
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const stopped = useRef(null)   // what ended it for all: false, true (Stop), or the refusal
  const [why, setWhy] = useState(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopped.current = true } }, [])

  const { ready, nothing } = useMemo(() => draftable(data?.works || []), [data])
  useEffect(() => { if (data && !picked) setPicked(new Set(ready.filter(w => w.has_method).slice(0, MOST_DRAFTS).map(w => w.recipe_id))) }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
  // What is being worked on stays on screen when the list behind it no longer has it.
  const chosen = useRef([])
  const states = rows ? [...rows.values()] : []
  const here = states.filter(s => s.at === 'here'), keep = here.filter(s => s.keep), saved = states.filter(s => s.at === 'saved')
  useUnsavedWork(here.length > 0 || running)

  const set = (id, patch) => setRows(r => new Map(r).set(id, { ...r.get(id), ...patch }))
  async function writeAll(list) {
    stopped.current = false
    setWhy(null)
    setRunning(true)
    setRows(r => { const next = new Map(r || []); for (const w of list) next.set(w.recipe_id, { at: 'asked' }); return next })
    const queue = [...list]
    const one = async () => {
      for (let w = queue.shift(); w && !stopped.current; w = queue.shift()) {
        set(w.recipe_id, { at: 'writing' })
        try {
          const draft = await api.post('/ai/work/recipes/' + w.recipe_id + '/draft', {})
          if (alive.current) set(w.recipe_id, { at: 'here', draft, keep: !draft.unsaid.length })
        } catch (e) {
          // The allowance used up, or Pepper switched off: the others would be refused too.
          if (e.status === 429 || e.status === 403 || e.status === 503) { stopped.current = true; if (alive.current) setWhy(e) }
          if (alive.current) set(w.recipe_id, { at: 'failed', error: e })
        }
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, one))
    if (!alive.current) return
    setRows(r => new Map([...r].filter(([, s]) => s.at !== 'asked')))   // stopped before its turn: not asked for
    setRunning(false)
  }
  const start = () => { chosen.current = ready.filter(w => picked.has(w.recipe_id)); writeAll(chosen.current) }

  async function saveAll() {
    setSaving(true)
    for (const w of chosen.current) {
      const s = rows.get(w.recipe_id)
      if (s?.at !== 'here' || !s.keep) continue
      set(w.recipe_id, { at: 'saving' })
      try {
        const res = await api.put('/work/recipes/' + w.recipe_id, { doc: s.draft.doc, status: 'draft', version: null })
        qc.setQueryData(['work', 'one', w.recipe_id], res)
        if (alive.current) set(w.recipe_id, { at: 'saved' })
      } catch (e) {
        const taken = e.body?.code === 'stale'
        // Refused for what it is: gone from here. A lost connection keeps it to save again.
        if (alive.current) set(w.recipe_id, e.status ? { at: 'failed', error: taken ? new Error('Somebody wrote its steps in the meantime. Theirs stay.') : e, over: true } : { at: 'here' })
        if (!e.status) { setWhy(e); break }
      }
    }
    qc.invalidateQueries({ queryKey: ['work', 'list'] })
    qc.invalidateQueries({ queryKey: ['work', 'stations'] })
    if (alive.current) setSaving(false)
  }

  const header = (
    <PageHeader title="First drafts by Pepper" says={rows ? (running ? 'You can read the ones that are here while the others are written.' : 'Nothing is saved until you keep it.') : ASSISTANT_NAME + ' writes the steps from what is on each recipe. You look, and keep what is right.'}>
      <Btn onClick={() => leave(onClose)} disabled={saving} data-testid="draft-back">Back to the list</Btn>
    </PageHeader>
  )
  const page = body => <div className="h-full flex flex-col overflow-hidden" data-testid="draft-many">{header}<div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-10"><div className="max-w-5xl space-y-4">{body}</div></div></div>
  if (error && !data) return page(<ErrorNote error={error} />)
  if (!data || !picked) return page(<Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />)
  if (!perm.canManage || !ask?.canAskAi) return page(<Note>{perm.canManage ? ASSISTANT_NAME + ' isn\'t on for you, so the steps are written by hand.' : 'Writing steps needs Manage on Recipes. You can read them.'}</Note>)
  if (!data.stations.length) return page(<EmptyPage icon={ListOrdered} title="Name your stations first" text="Each step happens at one of them, so Pepper needs to know which you have."><Btn kind="main" onClick={onStations}>Name your stations</Btn></EmptyPage>)

  if (!rows) {
    const toggle = id => setPicked(p => { const next = new Set(p); if (!next.delete(id)) next.add(id); return next })
    const all = ready.slice(0, MOST_DRAFTS), every = all.length > 0 && all.every(w => picked.has(w.recipe_id)), full = picked.size >= MOST_DRAFTS
    return page(
      <>
        {!ready.length && <EmptyPage icon={ListOrdered} title="Nothing to draft" text={nothing.length ? 'The recipes without steps have no typed method and no ingredients yet.' : 'Every recipe has its steps.'} testid="draft-none" />}
        {!!ready.length && (
          <Section title="Which recipes" hint="A time is only filled in when the method says it. What nobody has written stays empty." actions={<Btn onClick={() => setPicked(every ? new Set() : new Set(all.map(w => w.recipe_id)))} data-testid="draft-all">{every ? 'Untick all' : ready.length > MOST_DRAFTS ? 'Tick the first ' + MOST_DRAFTS : 'Tick all'}</Btn>}>
            <div className="divide-y" data-testid="draft-pick">
              {ready.map(w => <Check key={w.recipe_id} checked={picked.has(w.recipe_id)} disabled={full && !picked.has(w.recipe_id)} onChange={() => toggle(w.recipe_id)} label={w.name} hint={pickSays(w)} />)}
            </div>
            {full && ready.length > MOST_DRAFTS && <p className="text-sm text-muted-foreground">{MOST_DRAFTS} at a time. Do the others after these.</p>}
            <div><Btn kind="main" onClick={start} disabled={!picked.size} data-testid="draft-start"><Sparkles className="w-4 h-4" /> {picked.size === 1 ? 'Draft 1 recipe' : 'Draft ' + picked.size + ' recipes'}</Btn></div>
          </Section>
        )}
        {!!nothing.length && !!ready.length && <p className="text-sm text-muted-foreground" data-testid="draft-nothing">No typed method and no ingredients yet: {nothing.slice(0, 8).map(w => w.name).join(', ')}{nothing.length > 8 ? ' and ' + (nothing.length - 8) + ' more' : ''}.</p>}
      </>,
    )
  }

  const shown = chosen.current.filter(w => rows.has(w.recipe_id)), failed = shown.filter(w => rows.get(w.recipe_id).at === 'failed' && !rows.get(w.recipe_id).over)
  return page(
    <>
      {why && <ErrorNote error={why} />}
      <Section title={running ? states.filter(s => !['asked', 'writing'].includes(s.at)).length + ' of ' + chosen.current.length + ' written' : saved.length ? saved.length + ' saved as ' + (saved.length === 1 ? 'a draft' : 'drafts') : here.length + (here.length === 1 ? ' draft to look at' : ' drafts to look at')}
        actions={running ? <Btn onClick={() => { stopped.current = true; setRows(r => new Map([...r].filter(([, s]) => s.at !== 'asked'))) }} data-testid="draft-stop"><Square className="w-4 h-4" /> Stop after these</Btn> : failed.length > 1 ? <Btn onClick={() => writeAll(failed)}>Try the {failed.length} again</Btn> : null}>
        {!running && !saved.length && !!here.length && <p className="text-sm">Look at each one. Take the tick off what you don&apos;t want. What you keep is a draft until someone ticks Checked on it.</p>}
        <div className="divide-y" data-testid="draft-rows">
          {shown.map(w => (
            <Row key={w.recipe_id} w={w} state={rows.get(w.recipe_id)} open={open.has(w.recipe_id)} stations={data.stations}
              onOpen={() => setOpen(o => { const next = new Set(o); if (!next.delete(w.recipe_id)) next.add(w.recipe_id); return next })}
              onKeep={on => set(w.recipe_id, { keep: on })} onAgain={running || rows.get(w.recipe_id).over ? null : () => writeAll([w])} onEdit={() => leave(() => onOpen(w))} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!!here.length && <Btn kind="main" busy={saving} disabled={running || !keep.length} onClick={saveAll} data-testid="draft-save">{!keep.length ? 'Save drafts' : keep.length === 1 ? 'Save 1 draft' : 'Save ' + keep.length + ' drafts'}</Btn>}
          {!running && !!saved.length && <Btn kind={here.length ? 'plain' : 'main'} disabled={saving} onClick={() => leave(onDrafts)} data-testid="draft-done">See the drafts to check</Btn>}
          {running && !!here.length && <span className="text-sm text-muted-foreground">You can save once all are written, or stop.</span>}
          {!running && here.length > keep.length && <span className="text-sm text-muted-foreground">{here.length - keep.length === 1 ? 'One isn\'t ticked and goes when you leave.' : here.length - keep.length + ' aren\'t ticked and go when you leave.'}</span>}
        </div>
      </Section>
    </>,
  )
}
