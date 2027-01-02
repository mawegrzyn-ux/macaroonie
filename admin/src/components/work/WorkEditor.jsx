// One process open: its steps as a list with a panel beside it, or on the
// clock. A recipe's (which: { recipeId }), one of the group's own ({ workId })
// or a new one ({}). Everything changed is a draft until Save changes; Undo
// takes each change back (layout/designer.jsx).
//
// Someone else's save, or Pepper's from the chat beside it, comes on screen
// when nothing here is unsaved; else the page says so and Discard shows it.
// A variation with no steps of its own shows its head recipe's, to read, until
// someone gives it its own.
//
// API: GET, PUT and DELETE /work/recipes/:id and /work/own/:id, POST /work/own.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListOrdered, Loader2, Plus, Printer, Sparkles, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { useAsk } from '@/components/layout/AskBar'
import { DesignerBar, freshCopy, useUndo } from '@/components/layout/designer'
import { Ask, Btn, Check, Chip, Drawer, EmptyPage, ErrorNote, Field, IconBtn, Note, PageHeader, Section, Segmented, inputCls } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { sameValue } from '@shared/editHistory.js'
import { LIMITS, allSteps, copyDoc, docProblems, movePart, newId, nudgeStep, startingWait, statusNow, stepNo, timesOf, untimedSteps } from '@shared/work/steps.js'
import { Clock } from './Clock'
import { StepList } from './StepList'
import { PartPanel, StepFacts, StepPanel } from './StepPanel'
import { StationTag, useWide } from './parts'
import { printProcess } from './paper'
import { STATUS, askChange, askWrite, othersOf, stationTime, totalSays } from './workWords'

// The same each time it is asked for, so that an untouched new process is no unsaved work.
const BLANK = { parts: [{ id: 'p1', name: '', together: false, steps: [] }] }
const draftOf = d => ({ name: d?.recipe ? '' : d?.name || '', status: d?.work?.status || 'draft', doc: d?.work?.doc || BLANK })

const focusRow = id => requestAnimationFrame(() => document.querySelector(`[data-row="${id}"]`)?.focus())

/** carried: what was typed while a new process was being saved for the first time. */
export default function WorkEditor({ which, perm, carried, onClose, onMade, onStations }) {
  const api = useApi()
  const qc = useQueryClient()
  const ask = useAsk()
  const leave = useLeaveQuestion()
  const wide = useWide()
  const { canManage } = perm
  const isNew = !which.recipeId && !which.workId
  const path = which.recipeId ? '/work/recipes/' + which.recipeId : '/work/own/' + which.workId
  const key = ['work', 'one', which.recipeId || which.workId || 'new']
  const { data: loaded, error } = useQuery({ queryKey: key, queryFn: () => api.get(path), enabled: !isNew })
  const { data: list } = useQuery({ queryKey: ['work', 'stations'], queryFn: () => api.get('/work/stations') })
  const data = isNew ? null : loaded
  const ready = isNew || !!data
  const stations = list?.stations || data?.stations || []

  const [draft, setDraft] = useState(() => (isNew ? draftOf(null) : null))
  const [base, setBase] = useState(() => (isNew ? draftOf(null) : null))
  const version = useRef(null)
  const [others, setOthers] = useState(false)
  const [view, setView] = useState('steps')
  const [picked, setPicked] = useState(null)
  const [write, setWrite] = useState(null)   // the step just added, whose words come next
  const panelBox = useRef(null)
  const [bad, setBad] = useState({})
  const [asking, setAsking] = useState(false)
  const [holdPrint, setHoldPrint] = useState(false)
  const history = useUndo(draft, setDraft, { key: key[2], off: !canManage })
  const now = useRef(draft)
  now.current = draft

  // The server's copy, first and whenever it comes back changed.
  useEffect(() => {
    if (!data) return
    const fresh = draftOf(data)
    version.current = data.work?.version ?? null
    if (!base) { setBase(fresh); setDraft(carried || fresh); return }
    const how = freshCopy({ base, draft: now.current, fresh })
    if (how === 'same') return
    setBase(fresh)
    setOthers(how === 'theirs')
    if (how === 'take') history.takeIn({ draft: now.current, fresh }, () => setDraft(fresh))
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!draft && !!base && !sameValue(draft, base)
  useUnsavedWork(dirty)
  useEffect(() => { if (!dirty) setHoldPrint(false) }, [dirty])
  // Every name heard since it was opened: Undo can bring back a step whose ingredient the last answer no longer has.
  const heard = useRef({})
  const names = useMemo(() => (heard.current = { ...heard.current, ...data?.names }), [data])
  const problems = useMemo(() => (draft ? docProblems(draft.doc, { stations: new Set(stations.map(s => s.id)), lines: data?.lines ?? null, names }) : []), [draft, stations, data, names])
  const stops = problems.filter(p => p.stops)
  const status = draft && statusNow(draft.status, problems)
  const noName = !which.recipeId && !draft?.name.trim()
  const badTime = Object.values(bad).some(Boolean)

  const save = useMutation({
    mutationFn: sent => {
      // What is gone altogether is left behind, as the server does.
      const doc = { ...sent.doc, parts: sent.doc.parts.map(p => ({ ...p, steps: p.steps.map(s => ({ ...s, takes: s.takes.filter(k => names[k] != null) })) })) }
      const body = { doc, status: sent.status, ...(which.recipeId ? {} : { name: sent.name.trim() }) }
      return isNew ? api.post('/work/own', body) : api.put(path, { ...body, version: version.current })
    },
    onSuccess: (res, sent) => {
      version.current = res.work.version
      const fresh = draftOf(res)
      // Changed while it was being saved: what is on screen stays, still to save.
      if (now.current === sent.from) history.quietly(() => setDraft(fresh))
      setBase(fresh)
      setOthers(false)
      qc.setQueryData(['work', 'one', which.recipeId || res.work.id], res)
      qc.invalidateQueries({ predicate: othersOf(which.recipeId || res.work.id) })
      if (isNew) onMade(res.work.id, now.current === sent.from ? null : now.current)
    },
    // Saved by someone else meanwhile: read theirs, and the page says so.
    onError: e => { if (e.body?.code === 'stale') qc.invalidateQueries({ queryKey: key }) },
  })
  const remove = useMutation({
    mutationFn: () => api.delete(path),
    onSuccess: () => {
      history.startOver(() => { setDraft(draftOf(null)); setBase(draftOf(null)) })
      onClose()
      // Not asked for again: it is gone. Opened once more, a recipe is read afresh.
      qc.removeQueries({ queryKey: key })
      qc.invalidateQueries({ predicate: othersOf(key[2]) })
    },
  })

  // A step opened from the list: the keyboard and a screen reader go on in its panel, and come back to its row.
  useEffect(() => { if (picked && picked !== write) panelBox.current?.focus({ preventScroll: true }) }, [picked]) // eslint-disable-line react-hooks/exhaustive-deps
  const close = (to = picked) => { setPicked(null); focusRow(to) }

  const title = which.recipeId ? data?.name : draft?.name.trim() || 'New process'
  // Asked again and no answer: what is on screen stays.
  if (error && !data) return <div className="h-full flex flex-col"><PageHeader title="How we work"><Btn onClick={() => leave(onClose)}>Back to the list</Btn></PageHeader><div className="px-6"><ErrorNote error={error} /></div></div>
  if (!ready || !draft) return <div className="p-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>

  const doc = draft.doc
  const setDoc = next => setDraft(d => ({ ...d, doc: typeof next === 'function' ? next(d.doc) : next }))
  const inSteps = (d, id, fn) => ({ ...d, parts: d.parts.map(p => (p.steps.some(s => s.id === id) ? { ...p, steps: fn(p.steps) } : p)) })
  const patchStep = (id, patch) => setDoc(d => inSteps(d, id, steps => steps.map(s => (s.id === id ? { ...s, ...patch } : s))))
  const patchPart = (id, patch) => setDoc(d => ({ ...d, parts: d.parts.map(p => (p.id === id ? { ...p, ...patch } : p)) }))
  const addStep = partId => {
    const id = newId(doc), part = doc.parts.find(p => p.id === partId)
    // The next step is most often at the same station, and most steps wait for nothing.
    const before = part.steps.at(-1) || allSteps(doc).at(-1)
    setDoc(d => ({ ...d, parts: d.parts.map(p => (p.id === partId ? { ...p, steps: [...p.steps, { id, kind: 'other', station_id: before?.station_id ?? null, words: '', hands_secs: null, wait_secs: startingWait('other'), takes: [], picture: null }] } : p)) }))
    setPicked(id)
    setWrite(id)
  }
  const addPart = () => { const id = newId(doc); setDoc(d => ({ ...d, parts: [...d.parts, { id, name: '', together: false, steps: [] }] })); setPicked(id) }
  const copyStep = id => {
    const made = newId(doc)
    setDoc(d => inSteps(d, id, steps => steps.flatMap(s => (s.id === id ? [s, { ...s, id: made, takes: [] }] : [s]))))
    setPicked(made)
  }
  const empty = !allSteps(doc).length
  const headDoc = which.recipeId && !data.work && data.head_doc && empty ? data.head_doc : null
  const step = allSteps(headDoc || doc).find(s => s.id === picked), part = doc.parts.find(p => p.id === picked)
  const change = canManage && !headDoc
  const canAsk = canManage && ask?.canAskAi && !isNew
  const askNow = () => ask.askPepper(empty ? askWrite(title) : askChange(title))
  const times = timesOf(headDoc || doc), total = totalSays(times), untimed = untimedSteps(headDoc || doc)
  const byId = new Map(stations.map(s => [s.id, s]))

  const openStep = id => { setView('steps'); setPicked(id) }
  const gone = (id, next) => { setDoc(next); setPicked(null); const rows = allSteps(doc), i = rows.findIndex(s => s.id === id); const near = rows[i + 1] || rows[i - 1]; if (near) focusRow(near.id) }

  const panel = step && !change ? <StepFacts key={step.id} step={step} stations={stations} names={names} /> : step ? (
    <StepPanel key={step.id} write={write === step.id} doc={doc} step={step} stations={stations} lines={data?.lines} names={names} onChange={p => patchStep(step.id, p)}
      onNudge={by => setDoc(d => nudgeStep(d, step.id, by))} onCopy={() => copyStep(step.id)} onBad={(box, is) => setBad(b => (!!b[box] === is ? b : { ...b, [box]: is }))}
      onDelete={() => gone(step.id, d => inSteps(d, step.id, steps => steps.filter(s => s.id !== step.id)))} />
  ) : part && change ? (
    <PartPanel key={part.id} doc={doc} part={part} onChange={p => patchPart(part.id, p)} onMove={i => setDoc(d => movePart(d, part.id, i))}
      onDelete={() => { setDoc(d => ({ ...d, parts: d.parts.filter(p => p.id !== part.id) })); setPicked(null) }} />
  ) : null

  const about = (
    <div className="space-y-4" data-testid="work-about">
      {!(empty && !headDoc) && (
        <Section title="How long it takes" testid="work-times">
          <p className="text-sm" data-testid="work-total">
            {!total.clock
              ? <span className="text-muted-foreground">Nobody has given a time yet.</span>
              : <><strong className="text-lg tabular-nums" data-testid="work-clock">{total.clock}</strong> from start to ready{total.rest}</>}
          </p>
          <ul className="divide-y">
            {times.stations.map(s => (
              <li key={s.station_id || 'none'} className="flex items-center gap-3 py-2 text-sm">
                <StationTag station={byId.get(s.station_id)} />
                <span className="flex-1 text-muted-foreground">{s.steps === 1 ? '1 step' : s.steps + ' steps'}</span>
                <span className="tabular-nums text-right">{stationTime(s)}</span>
              </li>
            ))}
          </ul>
          {!!total.clock && !!untimed.length && (
            <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="work-untimed">
              <span>A time is missing in</span>
              {untimed.slice(0, 6).map(s => <Btn key={s.id} onClick={() => openStep(s.id)}>Step {stepNo(headDoc || doc, s.id)}</Btn>)}
              {untimed.length > 6 && <span>and {untimed.length - 6} more</span>}
            </div>
          )}
        </Section>
      )}
      {!empty && (
        <Section title={problems.length ? 'Still missing' : 'Every step is written'} testid="work-missing">
          {!!problems.length && (
            <ul className="space-y-1">
              {problems.map((p, i) => (
                <li key={i} className="flex items-center gap-2 text-sm min-h-[48px]">
                  <span className="flex-1">{p.text}</span>
                  {canManage && (p.step_id || p.part_id) && <Btn onClick={() => openStep(p.step_id || p.part_id)}>Open it</Btn>}
                </li>
              ))}
            </ul>
          )}
          <Check checked={status === 'live'} disabled={!canManage || !!stops.length} onChange={on => setDraft(d => ({ ...d, status: on ? 'live' : 'draft' }))} testid="work-checked"
            label="Checked: this is how we do it" hint={stops.length ? 'First put right what is missing above.' : status === 'live' ? 'Untick it if this is no longer how you do it.' : 'Until someone ticks this, everyone sees that it is a draft.'} />
        </Section>
      )}
      {data?.recipe?.method && (
        <Section title="The method as it was typed" hint="On the recipe. It stays as it is.">
          <p className="text-sm whitespace-pre-wrap break-words max-h-72 overflow-y-auto">{data.recipe.method}</p>
        </Section>
      )}
      {canManage && data?.work && (
        asking ? (
          <Ask title={which.recipeId ? 'Delete these steps?' : 'Delete this process?'} text={which.recipeId ? 'They go for every venue. The recipe stays.' : 'It goes for every venue.'} yes="Yes, delete"
            onYes={() => remove.mutate()} onNo={() => setAsking(false)} busy={remove.isPending} error={remove.error} testid="work-delete-ask" />
        ) : <Btn kind="quiet" onClick={() => setAsking(true)} className="text-destructive" data-testid="work-delete"><Trash2 className="w-4 h-4" /> {which.recipeId ? 'Delete these steps' : 'Delete this process'}</Btn>
      )}
    </div>
  )

  const steps = headDoc ? (
    <div className="space-y-3">
      <Note tone="info" testid="work-as-head">These are the steps of {data.recipe.head.name}, which this varies. {data.draft ? 'They are a draft: nobody has checked them yet. ' : ''}{canManage ? 'They follow it until you give this one steps of its own.' : ''}</Note>
      <StepList doc={headDoc} stations={stations} problems={[]} picked={picked} onPick={id => setPicked(p => (p === id ? null : id))} canManage={false} />
      {canManage && <Btn kind="next" onClick={() => setDoc(copyDoc(headDoc))} data-testid="work-own-steps">Give it steps of its own</Btn>}
    </div>
  ) : empty && !canManage ? (
    <EmptyPage icon={ListOrdered} title="No steps yet" text="Nobody has written how this is made." />
  ) : empty && doc.parts.length === 1 ? (
    <EmptyPage icon={ListOrdered} title="No steps yet" testid="work-empty"
      text={stations.length ? 'Write what happens first, and at which station.' + (canAsk ? ' Or let ' + ASSISTANT_NAME + ' write a first draft' + (data?.recipe?.method ? ' from the typed method' : '') + ', for you to check.' : '') : 'First name your stations: the places where things are done.'}>
      {stations.length ? <Btn kind="next" onClick={() => addStep(doc.parts[0].id)} data-testid="work-first-step"><Plus className="w-4 h-4" /> Write the first step</Btn> : <Btn kind="next" onClick={() => leave(onStations)}>Name your stations</Btn>}
      {canAsk && stations.length > 0 && <Btn onClick={askNow}><Sparkles className="w-4 h-4" /> Ask {ASSISTANT_NAME} to write them</Btn>}
    </EmptyPage>
  ) : (
    <StepList doc={doc} stations={stations} problems={problems} picked={picked} onPick={id => setPicked(p => (p === id ? null : id))} onMove={next => setDoc(next)} onAddStep={addStep} onAddPart={addPart} canManage={canManage} />
  )
  // Over the steps at any width: its name when it has one of its own, where it stands, and Pepper.
  const top = (
    <div className="space-y-3 empty:hidden">
      {holdPrint && dirty && <Note testid="work-print-hold">Save your changes first. Paper shows what is saved, as the phones do.</Note>}
      {!which.recipeId && canManage && (
        <Field label="Its name" error={noName && dirty ? 'Give it a name before you save' : undefined}>
          <input value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} maxLength={LIMITS.processName} placeholder="Taking in a delivery" className={inputCls} data-testid="work-name" />
        </Field>
      )}
      {!empty && (
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={STATUS[status].tone} testid="work-status">{STATUS[status].text()}</Chip>
          <span className="flex-1 text-sm text-muted-foreground">{status === 'live' ? 'This is how we do it.' : 'Nobody has checked it yet.'}</span>
          {canAsk && <Btn onClick={askNow} data-testid="work-ask"><Sparkles className="w-4 h-4" /> Change it with {ASSISTANT_NAME}</Btn>}
        </div>
      )}
    </div>
  )
  const panelTitle = step ? 'Step ' + stepNo(headDoc || doc, step.id) : part ? part.name || 'Part ' + (doc.parts.indexOf(part) + 1) : ''

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="work-editor">
      <DesignerBar name={title} back="How we work" onBack={onClose} dirty={dirty} history={history} save={save} saveOff={noName || badTime} saveTestid="work-save"
        onSave={() => save.mutate({ ...draft, status, from: draft })} onDiscard={() => { setDraft(base); setOthers(false); setPicked(null) }} others={others ? 'this process' : null} perm={perm}>
        <Segmented value={view} options={[{ value: 'steps', label: 'Steps' }, { value: 'clock', label: 'Clock' }]} onChange={setView} label="What to show" testid="work-view" />
        {!(empty && !headDoc) && data && <IconBtn icon={Printer} label="Print the steps" onClick={() => (dirty ? setHoldPrint(true) : printProcess(data))} data-testid="work-print" />}
      </DesignerBar>
      {view === 'clock' ? (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10"><div className="max-w-5xl"><Clock doc={headDoc || doc} stations={stations} /></div></div>
      ) : wide ? (
        // Each side scrolls by itself: a long list never takes the open step out of reach.
        <div className="flex-1 min-h-0 px-4 sm:px-6 max-w-[76rem] w-full grid grid-cols-[minmax(360px,1fr)_minmax(340px,1fr)] grid-rows-[minmax(0,1fr)] gap-3">
          <div className="overflow-y-auto px-0.5 pt-1 pb-10 space-y-3">{top}{steps}</div>
          <div className="overflow-y-auto px-0.5 pt-1 pb-10">
            {panel ? (
              <div ref={panelBox} tabIndex={-1} className="outline-none" onKeyDown={e => { if (e.key === 'Escape') close() }}>
                <Section title={panelTitle} actions={<Btn onClick={() => close()} data-testid="work-panel-done">Done</Btn>}>{panel}</Section>
              </div>
            ) : about}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10 space-y-4">{top}{steps}{about}</div>
      )}
      {!wide && panel && view === 'steps' && <Drawer title={panelTitle} onClose={() => close()} dirty={false} footer={<Btn onClick={() => close()}>Done</Btn>}>{panel}</Drawer>}
    </div>
  )
}
