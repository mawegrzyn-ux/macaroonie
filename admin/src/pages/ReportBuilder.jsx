// src/pages/ReportBuilder.jsx
//
// The report builder (docs/REPORTS.md 9):
//
//   /reports/new                 what do you want to know? (a question to
//                                start from, or what the report is about)
//   /reports/new?subject=<key>   a new report about that
//   /reports/new?from=<id>       a new report that starts as a copy of one
//                                (a starter, or a report the person can't change)
//   /reports/:id/edit            a saved report
//
// Set up says the report a line at a time (show these figures, with a row
// for each, for these days, counting these), with what is rarely needed
// folded under it; the preview beside it is the report as it runs now, a
// moment after each change, with its sentence (shared/reports/describe.js)
// over it. The Data panel (everything a report about its subject can use)
// is put away until asked for: fields drag from it onto the lines. With less
// room the three are parts to switch between, and fields are added with a
// tap. The preview can be tapped into the way the saved report can
// (components/reports/drill.jsx), so what a tapped row opens is tried here
// before it is saved.
//
// A summary can also put figures from other subjects beside its own (sales
// beside the hours on the rota, or the weather): Set up adds one, and the
// Data panel switches to its data to add its figures and its own filters
// (docs/REPORTS.md 7.1).
//
// The builder never writes a definition by hand: every change is an edit in
// shared/reports/build.js, which gives back a whole checked definition.
// Nothing is saved until Save, which asks for a name when there is none. The
// page's words are components/reports/builderWords.js.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import {
  DndContext, DragOverlay, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, pointerWithin, closestCenter,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { ArrowLeft, ArrowRight, Check as Tick, CopyPlus, Eye, FileBarChart, LayoutGrid, Loader2, Pencil, Search, X } from 'lucide-react'
import {
  dataTree, startReport, paramInputs, setParamDefault, setKind, addRow, addColumn, addValue, addFilter,
  moveRow, moveColumn, moveValue, roomLeft, addDrillLevel, moveDrillLevel, setDrillRows,
  addAlso, alsoChoices, alsoProblems, treeNodes,
} from '@shared/reports/build.js'
import { normaliseReport, reportProblems, rowId, LIMITS } from '@shared/reports/spec.js'
import { describeReport } from '@shared/reports/describe.js'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { usePepperPage } from '@/lib/pepperPage'
import { useVenues } from '@/components/staff/shared'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion, useShellLeave, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, EmptyPage, Field, IconBtn, Modal, Note, PageHeader, PageLink, Pick, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import ResultCard from '@/components/reports/ResultCard'
import { DrillTrail, DrillWindow, drillBody, drillChoices, stepOf } from '@/components/reports/drill'
import DataPanel from '@/components/reports/builder/DataPanel'
import SetUp, { accepts, alsoName } from '@/components/reports/builder/SetUp'
import { Fold } from '@/components/reports/builder/Fold'
import { RowWindow, ValueWindow, FilterWindow } from '@/components/reports/builder/Windows'
import { Problems, reportPath, editPath, retryUnlessRefused } from '@/components/reports/shared'
import { DescribeCard, SmartAnswer } from '@/components/reports/SmartBuild'
import { areaSays, areasOf, findSubjects, lowerFirst, plainly, questionsFor, saveSays, suggestName } from '@/components/reports/builderWords'
import { useAiStatus } from '@/components/ai/ChatView'
import { cn } from '@/lib/utils'

const WIDE = 860          // Set up and the report side by side from this much room
const PREVIEW_ROWS = 200
const PREVIEW_WAIT = 600  // ms after the last change before the preview runs

// The room the page has (the app's own menu takes some), not the window's.
function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    setWidth(el.getBoundingClientRect().width)
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, width]
}

const shelfOf = id => {
  const s = String(id)
  if (s.startsWith('shelf:')) return s.slice(6)
  if (s.startsWith('fold:')) return s.slice(5)
  if (s.startsWith('row:')) return 'rows'
  if (s.startsWith('col:')) return 'columns'
  if (s.startsWith('val:')) return 'values'
  if (s.startsWith('drill:')) return 'drill'
  if (s.startsWith('drillrow:')) return 'drillrows'
  return null
}
// The shelf itself (or the fold it is put away in), rather than one of its entries.
const isShelf = id => /^(shelf|fold):/.test(String(id))
// The two lists that say what a tapped row opens into.
const drillShelf = shelf => shelf === 'drill' || shelf === 'drillrows'
const NO_STEPS = []

// Where a drag is: the entry under the pointer, else the shelf under it,
// else (the keyboard) whatever is nearest.
const collide = args => {
  const hits = pointerWithin(args)
  if (!hits.length) return closestCenter(args)
  const entries = hits.filter(h => !isShelf(h.id))
  return entries.length ? entries : hits
}

const SHELF_TITLES = {
  rows: 'A row for each', columns: 'A column for each', values: 'Add a figure', filters: 'Count only some',
  drill: 'Split a tapped row by', drillrows: 'A column of the rows behind a tapped row',
}
const ACROSS_ALSO = 'A report with figures from other subjects can\'t have columns across the top. Take them out of the report first'

// ── What do you want to know? ────────────────────────────────

const page = 'flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10'

// A thing to tap that opens a report about it.
function Choice({ to, state, title, about, onGo, ...rest }) {
  return (
    // kit-ok: the whole tile is one tap target
    <Link to={to} state={state} onClick={e => onGo(e, to, state)} {...rest}
      className="flex items-center gap-3 min-h-[56px] rounded-lg border bg-background px-4 py-2.5 touch-manipulation hover:bg-accent">
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold leading-tight">{title}</span>
        {about && <span className="block text-sm text-muted-foreground mt-0.5 leading-snug">{about}</span>}
      </span>
      <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </Link>
  )
}

function SubjectPicker({ catalogue }) {
  const location = useLocation()
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const { link: leaveLink } = useShellLeave()
  const { data: ai } = useAiStatus()
  const [q, setQ] = useState('')
  const areas = useMemo(() => areasOf(catalogue), [catalogue])
  const questions = useMemo(() => questionsFor(catalogue), [catalogue])
  const found = useMemo(() => (q.trim() ? findSubjects(catalogue, q) : null), [catalogue, q])
  // What Pepper built: kept in this page's history entry (SmartBuild.jsx).
  const smart = location.state?.smart
  if (smart && typeof smart === 'object') return <SmartAnswer catalogue={catalogue} smart={smart} />
  const pepper = !!ai?.can_chat && areas.length > 0
  // Words typed to Pepper and not sent are asked about first.
  const onGo = (e, to, state) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return
    e.preventDefault()
    leave(() => navigate(to, { state }))
  }
  const subjectTile = s => (
    <Choice key={s.key} to={'/reports/new?subject=' + encodeURIComponent(s.key)} title={s.label} about={s.about} onGo={onGo}
      data-testid="report-new-subject" data-subject={s.key} />
  )
  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="report-new">
      <PageHeader title="New report" says="Say what you want to know, and change the answer until it is right. Nothing is kept until you save it.">
        <Btn onClick={() => leave(() => navigate('/reports'))}>Back to Reports</Btn>
      </PageHeader>
      <div className={page}>
        <div className="max-w-4xl space-y-4">
          {!areas.length && (
            <EmptyPage icon={FileBarChart} title="Nothing to report on yet" testid="report-new-none"
              text="Your role can't see any of the areas reports are made from. An owner or admin can give access on the Roles and access page." />
          )}
          {pepper && <DescribeCard catalogue={catalogue} />}
          {questions.length > 0 && (
            <Section title={pepper ? 'Or start from a question' : 'What do you want to know?'} testid="report-new-questions">
              <div className="grid gap-2 sm:grid-cols-2">
                {questions.map(x => (
                  <Choice key={x.key} to={'/reports/new?subject=' + encodeURIComponent(x.subject)} state={{ draft: { spec: x.spec, name: '', description: '' } }}
                    title={x.ask} onGo={onGo} data-testid="report-new-question" data-key={x.key} />
                ))}
              </div>
            </Section>
          )}
          {areas.length > 0 && (
            <Section title={questions.length ? 'Something else' : 'What is the report about?'} hint="Pick what to count. What belongs to it (its venue, its server, its dishes) can be in the report too.">
              <label className="relative block">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search: voids, no-shows, fridge checks" aria-label="Search what a report can be about"
                  data-testid="report-new-search" className={cn(inputCls, 'pl-9')} />
              </label>
              {found && (
                <div className="space-y-2" data-testid="report-new-found">
                  {found.slice(0, 20).map(subjectTile)}
                  {!found.length && <p className="text-sm text-muted-foreground">Nothing here is about &ldquo;{q.trim()}&rdquo;. Try another word, or open an area below.</p>}
                </div>
              )}
              {(!found || !found.length) && areas.map(a => (
                <div key={a.key} data-testid="report-new-area" data-area={a.key}>
                  <Fold id={'area-' + a.key} title={a.label} says={areaSays(a)} className="bg-background border">
                    <div className="grid gap-2 sm:grid-cols-2">{a.subjects.map(subjectTile)}</div>
                  </Fold>
                </div>
              ))}
            </Section>
          )}
          <PageLink to="/reports" onClick={leaveLink('/reports')} title="There may be one already" label="See the reports">Open one that is close and choose Customise to make your own from it.</PageLink>
        </div>
      </div>
    </div>
  )
}

function Cant({ children, back = '/reports' }) {
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Reports">
        <Link to={back} className={btnCls()}><ArrowLeft className="w-4 h-4" /> Back</Link>
      </PageHeader>
      <div className={page}><div className="max-w-3xl space-y-3">{children}</div></div>
    </div>
  )
}

// ── The builder ──────────────────────────────────────────────

const snapshot = (name, description, spec) => JSON.stringify([name.trim(), description.trim(), spec])
const KIND_PARTS = ['kind', 'rows', 'columns', 'values', 'sort', 'limit', 'totals', 'compare', 'view']

function Builder({ catalogue, id, from, initial }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: venues = [] } = useVenues()

  const [spec, setSpec] = useState(initial.spec)
  const [name, setName] = useState(initial.name)
  const [description, setDescription] = useState(initial.description)
  const [saved, setSaved] = useState(() => snapshot(initial.name, initial.description, initial.spec))
  const dirty = snapshot(name, description, spec) !== saved

  const subject = catalogue.subjects[spec.subject]
  const tree = useMemo(() => dataTree(catalogue, spec.subject), [catalogue, spec.subject])
  // The Data panel shows the report's own data, or one of its other
  // subjects' (the one picked, while it is still in the report).
  const trees = useMemo(() => new Map(), [catalogue])
  const treeOf = key => {
    if (!trees.has(key)) trees.set(key, dataTree(catalogue, key))
    return trees.get(key)
  }
  const others = (spec.also || []).filter(a => catalogue.subjects[a.subject]?.base)
  const [dataSubject, setDataSubject] = useState(null)
  const dataAlso = others.find(a => a.key === dataSubject) || null
  const panelAlso = a => (a ? { key: a.key, label: alsoName(catalogue, a) } : null)
  // Pepper's "ask about this page": what the report is about, and the saved
  // report when it is one (the draft on screen isn't sent).
  usePepperPage({ report: { id: id || undefined, subject: spec.subject }, label: String(name || '').trim() || undefined })
  const list = spec.kind === 'list'
  const problems = useMemo(() => reportProblems(spec), [spec])
  // Other subjects the report's rows can't be lined up with: the preview
  // leaves their figures out with a note, and saving is refused.
  const unlined = useMemo(() => alsoProblems(catalogue, spec), [catalogue, spec])

  // ── Layout: side by side with room, a part at a time without ──
  const [boxRef, width] = useWidth()
  const wide = width >= WIDE
  const [showData, setShowData] = useState(false)
  const [tab, setTab] = useState('setup')

  // ── A line said for a moment (a drop that can't go there) ──
  const [said, setSaid] = useState(null)
  const saidTimer = useRef(null)
  useEffect(() => () => clearTimeout(saidTimer.current), [])
  const say = text => {
    clearTimeout(saidTimer.current)
    setSaid(text)
    saidTimer.current = setTimeout(() => setSaid(null), 3500)
  }

  const change = next => { if (next && next !== spec) setSpec(next) }

  // ── Summary or list: each keeps what it had while the page is open ──
  const stash = useRef({})
  const switchKind = kind => {
    const now = list ? 'list' : 'summary'
    if (kind === now) return
    stash.current[now] = Object.fromEntries(KIND_PARTS.map(k => [k, spec[k]]))
    const kept = stash.current[kind]
    change(kept ? normaliseReport({ ...spec, ...kept }) : setKind(spec, kind, catalogue))
  }

  // ── Windows ──
  const [win, setWin] = useState(null)
  const apply = next => { change(next); setWin(null) }

  // A column for the rows behind a tapped row. With none chosen yet the
  // usual columns of a list of these are the ones it joins. `overId`: the
  // entry it was dropped on, whose place it takes.
  const addDrillRow = (node, overId = null) => {
    const chosen = spec.drill?.rows || []
    const base = chosen.length ? chosen : subject?.list || []
    if (base.includes(node.path)) return { ok: false, text: chosen.length ? 'It is one of the columns already' : 'It is one of the usual columns already' }
    if (base.length >= LIMITS.drill_rows) return { ok: false, text: 'The rows take ' + LIMITS.drill_rows + ' columns at most' }
    const next = [...base]
    const to = overId?.startsWith('drillrow:') ? base.indexOf(overId.slice(9)) : -1
    next.splice(to === -1 ? next.length : to, 0, node.path)
    change(setDrillRows(spec, next))
    return { ok: true, text: 'The rows behind a tapped row now show it' }
  }

  // Another subject added: the Data panel switches to its data and its
  // figures are offered straight away (it needs one to run).
  const pickAlso = key => {
    const next = addAlso(spec, key)
    if (next === spec) {
      setWin(null)
      say('A report takes figures from ' + LIMITS.also + ' other subjects at most')
      return
    }
    const had = new Set((spec.also || []).map(a => a.key))
    const added = next.also.find(a => !had.has(a.key))
    change(next)
    if (!added) { setWin(null); return }
    setDataSubject(added.key)
    setWin({ what: 'add', mode: 'values', also: added.key })
  }

  // What a tap in the Data panel does; what it says back, the panel says for a moment.
  const act = a => {
    const node = a.node
    if (a.type === 'row') {
      const next = addRow(spec, a.ref)
      if (next === spec) {
        const there = spec.rows.some(r => rowId(r) === rowId(a.ref))
        return { ok: false, text: there ? 'It is in the report already' : list ? 'A list takes ' + LIMITS.list_columns + ' columns at most' : 'A report can be split ' + LIMITS.rows + ' ways at most' }
      }
      change(next)
      return { ok: true, text: list ? 'Added as a column' : 'The report has a row for each' }
    }
    if (a.type === 'column') {
      if ((spec.also || []).length) return { ok: false, text: ACROSS_ALSO }
      const next = addColumn(spec, a.ref)
      if (next === spec) {
        const there = spec.columns.some(r => rowId(r) === rowId(a.ref))
        return { ok: false, text: there ? 'It is across the top already' : 'Two at most can go across the top' }
      }
      change(next)
      return { ok: true, text: 'The report has a column for each' }
    }
    if (a.type === 'value') {
      const next = addValue(spec, a.value)
      if (next === spec) return { ok: false, text: roomLeft(spec).values <= 0 ? 'A report takes ' + LIMITS.values + ' figures at most' : 'That figure is in the report already' }
      change(next)
      return { ok: true, text: 'Added' }
    }
    if (a.type === 'drill') {
      const next = addDrillLevel(spec, a.ref)
      if (next === spec) {
        const there = (spec.drill?.down || []).some(x => rowId(x) === rowId(a.ref))
        return { ok: false, text: there ? 'A tapped row can be split by it already' : 'A tapped row can be split ' + LIMITS.drill_down + ' ways at most' }
      }
      change(next)
      return { ok: true, text: 'A tapped row can now be split by it' }
    }
    if (a.type === 'drillrow') return addDrillRow(node)
    if (a.type === 'filter' && a.also) {
      // One of another subject's own filters: a value set here, never asked for.
      setWin({ what: 'filter', path: node.path, also: a.also })
      return null
    }
    if (a.type === 'filter') {
      if (node.uses.filter === 'venues') {
        if (spec.filters.some(f => f.field === node.path)) return { ok: false, text: 'The report already asks which venues' }
        const next = addFilter(spec, { field: node.path, op: 'in' }, { ask: true, venues: true })
        if (next === spec) return { ok: false, text: 'A report can be narrowed down ' + LIMITS.filters + ' ways at most' }
        change(next)
        return { ok: true, text: 'The report now asks which venues' }
      }
      setWin({ what: 'filter', path: node.path })
    }
    return null
  }

  // ── Dragging ──
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const [dragNode, setDragNode] = useState(null)
  const [dragAlso, setDragAlso] = useState(null)     // the other subject a dragged field is from
  const [overShelf, setOverShelf] = useState(null)
  const endDrag = () => { setDragNode(null); setDragAlso(null); setOverShelf(null) }

  // A field of another subject goes on Values only, as one of its figures.
  const dropAlsoNode = (node, shelf, overId, also) => {
    if (!accepts(node, shelf, spec, also)) {
      say(shelf === 'values' ? node.full + ' can\'t be added up'
        : 'Figures from ' + lowerFirst(also.label) + ' go under Show these figures. To count only some of it, use its card under Figures from other subjects')
      return
    }
    let next = addValue(spec, { ...node.uses.values[0], from: also.key })
    if (next === spec) { say(roomLeft(spec).values <= 0 ? 'A report takes ' + LIMITS.values + ' figures at most' : 'That figure is in the report already'); return }
    if (overId.startsWith('val:')) {
      const to = next.values.findIndex(v => 'val:' + v.key === overId)
      if (to !== -1) next = moveValue(next, next.values.length - 1, to)
    }
    change(next)
  }

  const dropNode = (node, shelf, overId, also = null) => {
    if (also) { dropAlsoNode(node, shelf, overId, also); return }
    if (!accepts(node, shelf, spec)) {
      if (shelf === 'columns' && (spec.also || []).length && node.uses.group) { say(ACROSS_ALSO); return }
      say(shelf === 'values' ? (list ? 'A list adds nothing up: choose Summary for that' : node.full + ' can\'t be added up')
        : shelf === 'filters' ? 'The report can\'t be narrowed down by ' + node.full
          : shelf === 'drill' ? 'A row can\'t be split by ' + node.full + ': it is a figure'
            : shelf === 'drillrows' ? node.full + ' can\'t be a column of the rows behind a row'
              : list ? node.full + ' can\'t be a column of a list' : 'There can\'t be a row for each ' + node.full + ': it is a figure, so drop it under Show these figures')
      return
    }
    if (shelf === 'drill') {
      const ref = { field: node.path }
      let next = addDrillLevel(spec, ref)
      if (next === spec) { const r = act({ type: 'drill', node, ref }); if (r && !r.ok) say(r.text); return }
      if (overId.startsWith('drill:')) {
        const to = next.drill.down.findIndex(x => 'drill:' + rowId(x) === overId)
        const at = next.drill.down.findIndex(x => rowId(x) === rowId(ref))
        if (to !== -1 && at !== -1) next = moveDrillLevel(next, at, to)
      }
      change(next)
      return
    }
    if (shelf === 'drillrows') {
      const r = addDrillRow(node, overId)
      if (!r.ok) say(r.text)
      return
    }
    if (shelf === 'rows' || shelf === 'columns') {
      const ref = { field: node.path }
      const part = shelf
      const prefix = shelf === 'rows' ? 'row:' : 'col:'
      let next = shelf === 'rows' ? addRow(spec, ref) : addColumn(spec, ref)
      if (next === spec) { const r = act({ type: shelf === 'rows' ? 'row' : 'column', node, ref }); if (r && !r.ok) say(r.text); return }
      // Dropped on an entry: it takes that entry's place.
      if (overId.startsWith(prefix)) {
        const to = next[part].findIndex(r => prefix + rowId(r) === overId)
        const at = next[part].findIndex(r => rowId(r) === rowId(ref))
        if (to !== -1 && at !== -1) next = shelf === 'rows' ? moveRow(next, at, to) : moveColumn(next, at, to)
      }
      change(next)
      return
    }
    if (shelf === 'values') {
      let next = addValue(spec, node.uses.values[0])
      if (next === spec) { say(roomLeft(spec).values <= 0 ? 'A report takes ' + LIMITS.values + ' figures at most' : 'That figure is in the report already'); return }
      if (overId.startsWith('val:')) {
        const to = next.values.findIndex(v => 'val:' + v.key === overId)
        if (to !== -1) next = moveValue(next, next.values.length - 1, to)
      }
      change(next)
      return
    }
    const r = act({ type: 'filter', node })
    if (r && !r.ok) say(r.text)
  }

  const onDragEnd = ({ active, over }) => {
    endDrag()
    if (!over) return
    const a = String(active.id)
    const o = String(over.id)
    const target = shelfOf(o)
    if (!target) return
    if (a.startsWith('node:')) {
      const node = active.data.current?.node
      if (node) dropNode(node, target, o, active.data.current?.also || null)
      return
    }
    const home = shelfOf(a)
    if (home === target && drillShelf(home)) {
      if (a === o || isShelf(o)) return
      if (home === 'drill') {
        const ids = (spec.drill?.down || []).map(x => 'drill:' + rowId(x))
        change(moveDrillLevel(spec, ids.indexOf(a), ids.indexOf(o)))
        return
      }
      const paths = [...(spec.drill?.rows || [])]
      const at = paths.indexOf(a.slice(9))
      const to = paths.indexOf(o.slice(9))
      if (at === -1 || to === -1) return
      paths.splice(to, 0, ...paths.splice(at, 1))
      change(setDrillRows(spec, paths))
      return
    }
    // What a tapped row opens into is its own two lists: nothing moves between them and the report.
    if (drillShelf(home) || drillShelf(target)) {
      say(drillShelf(home) && drillShelf(target) ? 'Those are two lists. Add it to the other one with its own button'
        : drillShelf(home) ? 'That list is for tapped rows. To have it in the report itself, add it there'
          : 'To set what a tapped row opens into, add it there with its own button')
      return
    }
    if (home === target) {
      if (a === o || isShelf(o)) return
      const ids = home === 'rows' ? spec.rows.map(r => 'row:' + rowId(r)) : home === 'columns' ? spec.columns.map(r => 'col:' + rowId(r)) : spec.values.map(v => 'val:' + v.key)
      const at = ids.indexOf(a)
      const to = ids.indexOf(o)
      if (at === -1 || to === -1) return
      change(home === 'rows' ? moveRow(spec, at, to) : home === 'columns' ? moveColumn(spec, at, to) : moveValue(spec, at, to))
      return
    }
    // A grouping carried between the rows and across the top.
    if (home === 'rows' && target === 'columns') {
      const entry = spec.rows.find(r => 'row:' + rowId(r) === a)
      const next = entry ? addColumn(spec, entry) : spec
      if (next === spec) say((spec.also || []).length ? ACROSS_ALSO : 'Two at most can go across the top')
      else change(next)
      return
    }
    if (home === 'columns' && target === 'rows') {
      const entry = spec.columns.find(r => 'col:' + rowId(r) === a)
      const next = entry ? addRow(spec, entry) : spec
      if (next === spec) say('A report can be split ' + LIMITS.rows + ' ways at most')
      else change(next)
      return
    }
    say(home === 'values' ? 'A figure stays with the figures. To split the report by something, add it there' : 'That isn\'t a figure. Use Add a figure to add one')
  }

  // ── The preview: the report as it is, a moment after the last change ──
  const [live, setLive] = useState(spec)
  useEffect(() => {
    const t = setTimeout(() => setLive(spec), PREVIEW_WAIT)
    return () => clearTimeout(t)
  }, [spec])
  const liveOk = useMemo(() => !reportProblems(live).length, [live])
  // The preview can be tapped into like the saved report. Where it has been
  // tapped to belongs to the definition it was tapped in: any change to the
  // report starts again from the report itself.
  const [drillAt, setDrillAt] = useState({ for: null, steps: NO_STEPS })
  const steps = drillAt.for === live ? drillAt.steps : NO_STEPS
  const drill = useMemo(() => drillBody(steps), [steps])
  const [tappedAt, setTappedAt] = useState(null)       // a row waiting for what to open it into
  const tapped = tappedAt?.for === live ? tappedAt.target : null
  const fresh = useRef(false)
  const previewQ = useQuery({
    queryKey: ['report-preview', live, drill],
    queryFn: () => api.post('/reports/preview', { spec: live, rows: PREVIEW_ROWS, ...(drill.length ? { drill } : {}), ...(fresh.current ? { fresh: true } : {}) }),
    enabled: liveOk,
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 60_000,
  })
  const result = previewQ.data
  const today = result?.meta?.today
  const currency = result?.meta?.currency
  const waiting = live !== spec || previewQ.isFetching
  const refresh = () => {
    fresh.current = true
    previewQ.refetch().finally(() => { fresh.current = false })
  }
  // One thing a row can open into: a tap goes there. More: the window asks.
  const openInto = (target, choice) => { setDrillAt({ for: live, steps: [...steps, stepOf(target, choice)] }); setTappedAt(null) }
  const onTap = target => {
    if (!target) return
    const choices = drillChoices(result)
    if (choices.length === 1) openInto(target, choices[0])
    else if (choices.length) setTappedAt({ for: live, target })
  }
  const backToStep = n => { setDrillAt({ for: live, steps: steps.slice(0, n) }); setTappedAt(null) }

  const inputs = useMemo(() => paramInputs(catalogue, spec), [catalogue, spec])
  const starts = Object.fromEntries(spec.params.map(p => [p.key, p.default]))

  // ── Saving ──
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  // Why it wasn't saved is said until something is changed.
  // Behind a window that says nothing about it, it waits: taking what the window changed doesn't count as seen.
  const errorSeen = useRef(false)
  useEffect(() => { if (errorSeen.current) setSaveError(null) }, [spec, name, description])
  useEffect(() => { errorSeen.current = !!saveError && (errorSeen.current || !win || win.what === 'details' || win.what === 'saveas') }, [saveError, win])
  const [justSaved, setJustSaved] = useState(!!location.state?.saved)
  useEffect(() => {
    if (!justSaved) return undefined
    const t = setTimeout(() => setJustSaved(false), 4000)
    return () => clearTimeout(t)
  }, [justSaved])

  const whyNot = problems.length ? 'It can\'t be saved until something is added: the report says what.'
    : unlined.length ? 'It can\'t be saved yet: ' + lowerFirst(plainly(unlined[0])).replace(/\.$/, '') + '.'
      : null
  const canSave = !whyNot && !saving && (!id || dirty)

  // `called`: { name, description } from the window that asks for them.
  const save = async ({ asNew = false, newName = null, called = null } = {}) => {
    const sent = { spec, name: called?.name ?? name, description: called?.description ?? description }
    if (called) { setName(called.name); setDescription(called.description) }
    setSaving(true)
    setSaveError(null)
    try {
      const body = { name: (newName ?? sent.name).trim(), description: sent.description.trim() || null, spec }
      if (id && !asNew) {
        const out = await api.put('/reports/' + encodeURIComponent(id), body)
        qc.setQueryData(['report', id], { report: out.report })
        qc.invalidateQueries({ queryKey: ['reports'] })
        qc.removeQueries({ queryKey: ['report-run', id] })
        const kept = normaliseReport(out.report.spec)
        // Changed while it was being saved: that stays, not saved yet.
        setSpec(now => (now === sent.spec ? kept : now))
        setSaved(snapshot(sent.name, sent.description, kept))
        setJustSaved(true)
        // Only the window that asked for the name: another opened meanwhile stays.
        setWin(w => (w?.what === 'details' ? null : w))
      } else {
        const out = await api.post('/reports', { ...body, ...(!asNew && initial.starterKey ? { starter_key: initial.starterKey } : {}) })
        qc.setQueryData(['report', out.report.id], { report: out.report })
        qc.invalidateQueries({ queryKey: ['reports'] })
        if (!alive.current) return
        setWin(null)
        // Saved: nothing here is unsaved any more, so the page may be left.
        setSaved(snapshot(sent.name, sent.description, spec))
        navigate(editPath(out.report.id), { replace: !id, state: { saved: true } })
      }
    } catch (error) {
      setSaveError(error)
    } finally {
      setSaving(false)
    }
  }
  // A report with no name is asked for one, with a name ready to take.
  const pressSave = () => { setSaveError(null); if (name.trim()) save(); else setWin({ what: 'details', save: true }) }

  // ── Leaving with changes not saved: the page's own Back asks here, the rest of the office through the leave guard ──
  const [leaving, setLeaving] = useState(null)
  const go = to => (dirty ? setLeaving(to) : navigate(to))
  useUnsavedWork(dirty)
  // A report Pepper built goes back to its answer (the page before), still there.
  const backTo = id ? reportPath(id) : from ? reportPath(from) : initial.fromSmart ? -1 : '/reports'

  // ── The three parts ──
  const dataPart = (
    <div className="h-full flex flex-col min-h-0">
      {others.length > 0 && (
        <div className="px-2 pt-2 shrink-0">
          <Pick value={dataAlso?.key || ''} onChange={v => setDataSubject(v || null)} label="Whose fields to show" data-testid="data-subject" className="w-full"
            options={[{ value: '', label: subject?.label + ': the report\'s own' }, ...others.map(a => ({ value: a.key, label: alsoName(catalogue, a) }))]} />
        </div>
      )}
      <div className="flex-1 min-h-0">
        <DataPanel key={dataAlso?.key || 'main'} tree={dataAlso ? treeOf(dataAlso.subject) : tree} spec={spec} also={panelAlso(dataAlso)}
          onAct={act} drag={wide} className="h-full" />
      </div>
    </div>
  )
  // The venues, for a report that doesn't ask for them (any more).
  const venueNode = useMemo(() => treeNodes(tree).find(n => n.uses.filter === 'venues' && n.trail.length <= 1) || null, [tree])
  const askVenues = venueNode && !spec.filters.some(f => f.field === venueNode.path) ? () => { const said = act({ type: 'filter', node: venueNode }); if (said && !said.ok) say(said.text) } : null
  const setupPart = (
    <SetUp catalogue={catalogue} spec={spec} onChange={change} onOpen={setWin} onAdd={(mode, also) => setWin({ what: 'add', mode, also: also || null })} onKind={switchKind}
      venues={venues} currency={currency} today={today} inputs={inputs} starts={starts} onStart={(key, value) => change(setParamDefault(spec, key, value))} onVenues={askVenues}
      dragNode={dragNode} dragAlso={dragAlso} overShelf={overShelf} className={wide ? null : 'max-w-2xl'}
      foot={wide && !showData && (
        <Btn kind="quiet" onClick={() => setShowData(true)} data-testid="builder-data-show"><LayoutGrid className="w-4 h-4" /> Show every field, to drag in</Btn>
      )} />
  )
  const about = describeReport(catalogue, spec, { venues, currency, periodText: result && !waiting && !steps.length ? result.meta?.period?.text : null })
  const previewPart = (
    <div className="p-3 space-y-3" data-testid="builder-preview" data-waiting={waiting ? '1' : '0'}>
      {problems.length > 0 ? (
        <Note testid="builder-problems">
          <p className="font-semibold">There is nothing to show yet</p>
          {problems.map((p, i) => <p key={i}>{plainly(p)}.</p>)}
        </Note>
      ) : <p className="text-base" data-testid="builder-says">{about}</p>}

      {steps.length > 0 && (
        <div data-testid="builder-drilled">
          <p className="text-sm text-muted-foreground mb-1.5">What a tapped row opens. All goes back to the report, and so does any change to it.</p>
          <DrillTrail steps={steps} onGo={backToStep} />
        </div>
      )}

      {!problems.length && previewQ.error && !previewQ.isFetching && <Problems error={previewQ.error} title={steps.length ? 'That can\'t be shown' : 'This report can\'t be shown'} />}

      {!problems.length && !result && previewQ.isFetching && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" data-testid="report-loading" aria-label="Working it out" />}

      {result && !(previewQ.error && !previewQ.isFetching) && (
        <ResultCard result={result} fetching={previewQ.isFetching} stale={waiting || problems.length > 0} onRefresh={problems.length ? null : refresh} onTap={onTap}
          more={'The saved report shows up to 5,000, and its file has them all.'} />
      )}
    </div>
  )

  const adding = win?.what === 'add' ? win.mode : null
  // Adding to one of the report's other subjects (gone meanwhile: nothing to add to).
  const addingAlso = adding && win.also ? others.find(a => a.key === win.also) || null : null
  const addingTitle = addingAlso
    ? (adding === 'values' ? 'Add a figure from ' : 'Count only some of ') + lowerFirst(alsoName(catalogue, addingAlso))
    : list && adding === 'rows' ? 'Add a column' : SHELF_TITLES[adding]
  const filterAlso = win?.what === 'filter' && win.also ? (spec.also || []).find(a => a.key === win.also) || null : null

  return (
    <div className="relative flex flex-col h-full overflow-hidden" data-testid="report-builder" data-layout={wide ? 'wide' : 'tabs'} data-dirty={dirty ? '1' : '0'}>
      <PageHeader title={<span className="inline-flex items-start gap-1"><IconBtn icon={ArrowLeft} label="Back" onClick={() => go(backTo)} className="-ml-3 -my-2" /><span>{name.trim() || 'New report'}</span></span>}
        says={(
          <span data-testid="builder-save-note" role="status" className={cn(justSaved && !dirty && 'text-emerald-700')}>
            {justSaved && !dirty && <Tick className="w-4 h-4 inline -mt-0.5 mr-1" />}{saveSays({ id, dirty, saving, why: whyNot })}
          </span>
        )}>
        <Btn onClick={() => setWin({ what: 'details' })} disabled={saving} data-testid="builder-details"><Pencil className="w-4 h-4" /> Name</Btn>
        {id && <Btn onClick={() => go(reportPath(id))} data-testid="builder-view"><Eye className="w-4 h-4" /> Open the report</Btn>}
        {id && (
          <Btn onClick={() => { setSaveError(null); setWin({ what: 'saveas' }) }} disabled={!!problems.length || !!unlined.length || saving} data-testid="builder-save-as">
            <CopyPlus className="w-4 h-4" /> Save as a copy
          </Btn>
        )}
        <Btn kind="main" onClick={pressSave} busy={saving} disabled={!canSave} data-testid="builder-save">{id ? 'Save changes' : 'Save'}</Btn>
      </PageHeader>

      {leaving && (
        <div className="px-4 sm:px-6 pb-3 shrink-0">
          <Ask title="Leave without saving?" text={id ? 'What you changed in this report is lost.' : 'This report isn\'t kept.'} yes="Leave without saving" no="Keep editing"
            onYes={() => navigate(leaving)} onNo={() => setLeaving(null)} testid="builder-leave" />
        </div>
      )}
      {saveError && !win && <div className="px-4 sm:px-6 pb-3 shrink-0"><Problems error={saveError} title="The report wasn't saved" /></div>}

      <DndContext sensors={sensors} collisionDetection={collide}
        onDragStart={({ active }) => { setDragNode(active.data.current?.node || null); setDragAlso(active.data.current?.also || null) }}
        onDragOver={({ over }) => setOverShelf(over ? shelfOf(over.id) : null)}
        onDragEnd={onDragEnd} onDragCancel={endDrag}>
        {/* A new report moves to its own page as it is saved: nothing is typed into this one meanwhile. */}
        <div ref={boxRef} className="flex-1 min-h-0 flex flex-col" {...(saving && !id ? { inert: '' } : {})}>
          {!wide && (
            <div className="px-3 pb-2 shrink-0">
              <Segmented value={tab} onChange={setTab} label="Parts of the builder"
                options={[
                  { value: 'setup', label: 'Set up', testid: 'builder-tab-setup' },
                  { value: 'preview', testid: 'builder-tab-preview', label: <>The report{problems.length > 0 && <span className="ml-1.5 inline-block w-2 h-2 rounded-full bg-amber-500 align-middle" role="img" aria-label="Nothing to show yet" />}</> },
                  { value: 'data', label: 'Every field', testid: 'builder-tab-data' },
                ]} />
            </div>
          )}

          {wide ? (
            <div className="flex-1 min-h-0 flex">
              {showData && (
                <aside className="w-60 shrink-0 border-r flex flex-col min-h-0" data-testid="builder-data">
                  <div className="flex items-center gap-1 pl-3 pr-1 shrink-0">
                    <h2 className="flex-1 text-sm font-extrabold">{dataAlso ? alsoName(catalogue, dataAlso) : subject?.label}</h2>
                    <IconBtn icon={X} label="Put the fields away" onClick={() => setShowData(false)} data-testid="builder-data-hide" />
                  </div>
                  <div className="flex-1 min-h-0">{dataPart}</div>
                </aside>
              )}
              <aside className={cn('shrink-0 overflow-y-auto', width >= 1000 ? 'w-[24rem]' : 'w-[20.5rem]')} data-testid="builder-setup">{setupPart}</aside>
              <main className="flex-1 min-w-0 overflow-y-auto">{previewPart}</main>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto" data-testid={'builder-part-' + tab}>
              {tab === 'data' && <div className="h-full">{dataPart}</div>}
              {tab === 'setup' && setupPart}
              {tab === 'preview' && previewPart}
            </div>
          )}
        </div>

        <DragOverlay dropAnimation={null}>
          {dragNode && (
            <div className="px-3 py-2 rounded-lg border bg-background shadow-lg text-sm font-medium max-w-[16rem] truncate" data-testid="builder-dragging">{dragNode.full}</div>
          )}
        </DragOverlay>
      </DndContext>

      {/* Said over the page for a moment: it never moves what is under it.
          On a phone it sits above the floating Mobile view button. */}
      {said && (
        <p className="absolute left-1/2 -translate-x-1/2 bottom-4 touch:max-[700px]:bottom-[4.5rem] z-40 max-w-[min(32rem,calc(100%-2rem))] rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 shadow-lg pointer-events-none"
          role="status" data-testid="builder-said">{said}</p>
      )}

      {tapped && result && !waiting && !problems.length && (
        <DrillWindow result={result} target={tapped} onPick={choice => openInto(tapped, choice)} onClose={() => setTappedAt(null)} />
      )}

      {adding && (!win.also || addingAlso) && (
        <Modal title={addingTitle} onClose={() => setWin(null)} dirty={false}
          footer={<Btn kind="main" onClick={() => setWin(null)} data-testid="adding-done">Done</Btn>}>
          <DataPanel key={addingAlso?.key || 'main'} tree={addingAlso ? treeOf(addingAlso.subject) : tree} spec={spec} mode={adding} also={panelAlso(addingAlso)}
            onAct={act} autoFocus={false} className="h-[56vh] -m-2" />
        </Modal>
      )}
      {win?.what === 'also' && <AlsoWindow catalogue={catalogue} spec={spec} onPick={pickAlso} onClose={() => setWin(null)} />}
      {win?.what === 'row' && <RowWindow key={win.where + ':' + win.id} catalogue={catalogue} spec={spec} where={win.where} id={win.id} onApply={apply} onClose={() => setWin(null)} />}
      {win?.what === 'value' && <ValueWindow key={win.key} catalogue={catalogue} spec={spec} valueKey={win.key} onApply={apply} onClose={() => setWin(null)} />}
      {win?.what === 'calc' && <ValueWindow catalogue={catalogue} spec={spec} valueKey={null} onApply={apply} onClose={() => setWin(null)} />}
      {win?.what === 'filter' && (!win.also || filterAlso) && (
        <FilterWindow key={(win.also || '') + ':' + (win.index ?? 'new:' + win.path)} catalogue={catalogue} spec={spec} index={win.index ?? null} path={win.path ?? null}
          also={filterAlso?.key || null} today={today} onApply={apply} onClose={() => setWin(null)} />
      )}
      {win?.what === 'details' && (
        <DetailsWindow name={name} description={description} suggested={suggestName(catalogue, spec)} forSave={!!win.save} saving={saving} error={saveError}
          about={subject ? 'It is about ' + lowerFirst(subject.label) + '. ' + (subject.about || '') : ''} onClose={() => setWin(null)}
          onDone={called => { if (win.save) save({ called }); else { setName(called.name); setDescription(called.description); setWin(null) } }} />
      )}
      {win?.what === 'saveas' && <SaveAsWindow name={name} saving={saving} error={saveError} onSave={newName => save({ asNew: true, newName })} onClose={() => setWin(null)} />}
    </div>
  )
}

// Which subject's figures to put beside the report's own. One whose rows
// can't be lined up with the report's groupings as they are says why.
function AlsoWindow({ catalogue, spec, onPick, onClose }) {
  const [q, setQ] = useState('')
  const choices = useMemo(() => alsoChoices(catalogue, spec), [catalogue, spec])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shows = c => {
    const text = (c.label + ' ' + (catalogue.subjects[c.key]?.about || '')).toLowerCase()
    return words.every(w => text.includes(w))
  }
  const groups = catalogue.areas
    .map(a => ({ ...a, choices: choices.filter(c => c.area === a.key && shows(c)) }))
    .filter(g => g.choices.length)
  return (
    <Modal title="Figures from another subject" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Its figures sit beside the report&apos;s own, on the row they belong to. The report&apos;s days and venues apply to them too.
      </p>
      <label className="relative block">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search the subjects"
          data-testid="also-search" className={cn(inputCls, 'pl-9')} />
      </label>
      {!groups.length && <p className="text-sm text-muted-foreground" data-testid="also-none">Nothing is about that. Try another word.</p>}
      {groups.map(g => (
        <section key={g.key} data-testid="also-area" data-area={g.key}>
          <h3 className="text-sm font-extrabold mb-1.5">{g.label}</h3>
          <div className="space-y-1.5">
            {g.choices.map(c => (
              // kit-ok: the whole row is one tap target
              <button key={c.key} type="button" disabled={!c.ok} onClick={() => onPick(c.key)} data-testid="also-choice" data-subject={c.key} data-ok={c.ok ? '1' : '0'}
                className="w-full min-h-[48px] rounded-lg border bg-background px-3 py-2 text-left touch-manipulation hover:bg-accent disabled:hover:bg-background">
                <span className={cn('block text-sm font-medium leading-tight', !c.ok && 'text-muted-foreground')}>
                  {c.label}{c.key === spec.subject ? ' (again, counting only some)' : ''}
                </span>
                {c.ok
                  ? catalogue.subjects[c.key]?.about && <span className="block text-sm text-muted-foreground mt-0.5 leading-snug">{catalogue.subjects[c.key].about}</span>
                  : <span className="block text-sm text-amber-800 mt-0.5 leading-snug" data-testid="also-why">{c.why}</span>}
              </button>
            ))}
          </div>
        </section>
      ))}
    </Modal>
  )
}

// What the report is called and what it is for. Opened by Save for one with
// no name yet, it has a name ready and saves (`forSave`); opened by its own
// button it only changes them.
function DetailsWindow({ name, description, suggested, forSave, saving, error, about, onDone, onClose }) {
  const [text, setText] = useState(name || (forSave ? suggested : ''))
  const [what, setWhat] = useState(description)
  const ok = !saving && (!forSave || !!text.trim())
  const done = () => { if (ok) onDone({ name: text, description: what }) }
  return (
    <Modal title={forSave ? 'What is the report called?' : 'Name and what it is for'} onClose={onClose} testid="builder-name-window"
      footer={(
        <>
          <Btn kind="main" onClick={done} busy={saving} disabled={!ok} data-testid="builder-details-done">{forSave ? 'Save the report' : 'Done'}</Btn>
          <Btn onClick={onClose} disabled={saving}>Cancel</Btn>
        </>
      )}>
      <form onSubmit={e => { e.preventDefault(); e.stopPropagation(); done() }}>
        <Field label="Name">
          <input type="text" value={text} onChange={e => setText(e.target.value)} maxLength={LIMITS.name} placeholder={suggested} data-testid="builder-name" className={inputCls} />
        </Field>
      </form>
      <Field label="What it is for (optional)" hint="Shown under its name on the Reports page and when it is opened.">
        <textarea value={what} onChange={e => setWhat(e.target.value)} rows={3} maxLength={1000} data-testid="builder-description" className={cn(inputCls, 'h-auto py-2')} />
      </Field>
      {about && <p className="text-sm text-muted-foreground">{about}</p>}
      {!forSave && <p className="text-sm text-muted-foreground">Nothing is kept until you save the report.</p>}
      <Problems error={error} title="The report wasn't saved" />
    </Modal>
  )
}

function SaveAsWindow({ name, saving, error, onSave, onClose }) {
  const [text, setText] = useState((name.trim() || 'Report') + ' (copy)')
  const ok = !!text.trim() && !saving
  return (
    <Modal title="Save as a copy" onClose={onClose}
      footer={(
        <>
          <Btn kind="main" busy={saving} disabled={!ok} onClick={() => onSave(text)} data-testid="save-as-go">Save as a copy</Btn>
          <Btn onClick={onClose} disabled={saving}>Cancel</Btn>
        </>
      )}>
      <p className="text-sm text-muted-foreground">
        The report as you see it now, with any changes you haven&apos;t saved, becomes a new report of yours. The one you opened stays as it was last saved.
      </p>
      <form onSubmit={e => { e.preventDefault(); e.stopPropagation(); if (ok) onSave(text) }}>
        <Field label="Name of the copy">
          <input type="text" value={text} onChange={e => setText(e.target.value)} maxLength={LIMITS.name} data-testid="save-as-name" className={inputCls} />
        </Field>
      </form>
      <Problems error={error} title="The report wasn't saved" />
    </Modal>
  )
}

// ── The page: what to build on ───────────────────────────────

function ReportBuilder() {
  const { id } = useParams()
  const [query] = useSearchParams()
  const from = id ? null : query.get('from')
  const subjectKey = id || from ? null : query.get('subject')
  const api = useApi()
  const { canUse, loaded } = usePermission('reports')

  const catQ = useQuery({ queryKey: ['report-catalogue'], queryFn: () => api.get('/reports/catalogue'), staleTime: 5 * 60_000, retry: retryUnlessRefused })
  const source = id || from
  const reportQ = useQuery({
    queryKey: ['report', source], queryFn: () => api.get('/reports/' + encodeURIComponent(source)), enabled: !!source, retry: retryUnlessRefused,
  })
  const catalogue = catQ.data
  const report = reportQ.data?.report
  // A report the smart builder handed over (Open in the builder), not saved yet.
  const location = useLocation()
  const draft = !source && subjectKey ? location.state?.draft : null

  // What the builder opens on, worked out once for each thing it can open on.
  const initial = useMemo(() => {
    if (!catalogue) return null
    if (source) {
      if (!report) return null
      const copy = !id
      return {
        name: copy && report.kind !== 'starter' ? (report.name + ' (copy)').slice(0, LIMITS.name) : report.name,
        description: report.description || '',
        spec: normaliseReport(report.spec),
        starterKey: copy ? (report.starter_key || (report.kind === 'starter' ? String(report.id).replace(/^starter:/, '') : null)) : null,
      }
    }
    if (subjectKey && catalogue.subjects[subjectKey]?.base) {
      if (draft?.spec?.subject === subjectKey) {
        return {
          name: String(draft.name || '').slice(0, LIMITS.name), description: String(draft.description || '').slice(0, 1000),
          spec: normaliseReport(draft.spec), starterKey: null, fromSmart: true,
        }
      }
      return { name: '', description: '', spec: startReport(catalogue, subjectKey), starterKey: null }
    }
    return null
  }, [catalogue, report, source, id, subjectKey, draft]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loaded && !canUse) return <Navigate replace to={id ? reportPath(id) : '/reports'} />
  if (catQ.error || reportQ.error) {
    return <Cant back={id ? reportPath(id) : '/reports'}><Problems error={catQ.error || reportQ.error} title="The report can't be opened to change" /></Cant>
  }
  if (!loaded || !catalogue || (source && !report)) return <div className="p-6" data-testid="builder-loading"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>

  // A starter, or someone else's report: build on a copy of it.
  if (id && (report.kind === 'starter' || !report.can_edit)) return <Navigate replace to={'/reports/new?from=' + encodeURIComponent(id)} />
  if (!source && !subjectKey) return <SubjectPicker catalogue={catalogue} />
  if (!initial || !catalogue.subjects[initial.spec.subject]?.base) {
    return (
      <Cant back={source ? reportPath(source) : '/reports/new'}>
        <p className="text-sm" data-testid="builder-cant">
          {source ? 'This report is about something your role can\'t see, so it can\'t be changed here.' : 'Your role can\'t make a report about that.'}
          {' '}An owner or admin can give access on the Roles and access page.
        </p>
      </Cant>
    )
  }
  return <Builder key={source || subjectKey} catalogue={catalogue} id={id || null} from={from} initial={initial} />
}

export default inRole('reports', 'Reports', ReportBuilder)
