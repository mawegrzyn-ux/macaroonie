// src/components/reports/builder/SetUp.jsx
//
// The report as somebody says it (docs/REPORTS.md 9), a line at a time:
// show these figures, with a row for each of something, for these days and
// venues, counting everything or only some. Then what is needed less often,
// each folded with a line that says what it is set to (builderWords.js): the
// chart above the table (docs/REPORTS.md 12), the order, a top few, totals;
// columns across the top, comparing, worked-out figures, figures from other
// subjects beside the report's own (docs/REPORTS.md 7.1), and what a tapped
// row opens into (docs/REPORTS.md 8).
//
// Every change goes through an edit in shared/reports/build.js and comes
// back as a whole definition (onChange). The parts that hold fields are drop
// targets of the page's drag context (its shelves): a field dragged from the
// Data panel lands on one, and a shelf's own entries drag into order by
// their grips.
//
//   onOpen   ({ what: 'row', where, id } | { what: 'value', key } |
//             { what: 'calc' } | { what: 'filter', index?, path?, also? } |
//             { what: 'also' }) opens a window
//   onAdd    (shelf, also?) opens the Data panel for that shelf ('rows',
//            'columns', 'values', 'filters', 'drill', 'drillrows'); with
//            `also` (another subject's key) its figures or its own filters
//   onKind   ('summary' | 'list')
//   inputs   what the report asks for when it is opened (paramInputs()), with
//            `starts`, what each starts with, and onStart(key, value)
//   dragNode the Data panel field being dragged (shelves that can't take it dim)
//   dragAlso the other subject it is a field of, when it is one ({ key, label })
//   overShelf the shelf the drag is over

import { useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CalendarDays, GripVertical, X, Plus, Calculator, Undo2 } from 'lucide-react'
import {
  rowName, valueName, valueKindText, filterParts, sortChoices, limitOf, setLimit, setSort, setTotals, setCompare,
  compareProblem, removeRow, removeColumn, removeValue, removeFilter, roomLeft, BUCKET_LABELS,
  pathUses, drillRoom, removeDrillLevel, updateDrillLevel, setDrillRows, viewOptions, setView, openChoices, setOpen,
  updateAlso, removeAlso, valueReaders, usedParams,
} from '@shared/reports/build.js'
import { normaliseReport, rowId, COMPARE_WITH, COMPARE_LABELS, LIMITS } from '@shared/reports/spec.js'
import { resolvePath, pathLabel } from '@shared/reports/paths.js'
import { matchRows } from '@shared/reports/also.js'
import { Btn, Check, Field, IconBtn, Pick, Segmented, inputCls } from '@/components/kit'
import ParamInputs from '@/components/reports/ParamInputs'
import { Fold, ShelfFold } from '@/components/reports/builder/Fold'
import { takeOff } from '@/components/reports/builder/once'
import {
  alsoSays, calcSays, chartSays, columnsSays, compareSays, isWhenOrWhere, limitSays, lowerFirst, orderWords, plainly, sortSays, tapSays, totalsSays,
} from '@/components/reports/builderWords'
import { cn } from '@/lib/utils'

const SORT_LEVELS = 3
const quiet = 'text-sm text-muted-foreground'
const wide = 'flex w-full [&>button]:flex-1'

/**
 * Whether a Data panel field can be dropped on a shelf of this report. A
 * field of another subject of the report (`also`) only goes on Values: its
 * own filters are set on its card, and the report's rows decide its rows.
 */
export function accepts(node, shelf, spec, also = null) {
  if (!node) return false
  if (also) return shelf === 'values' && spec.kind === 'summary' && node.uses.values.length > 0
  const list = spec.kind === 'list'
  if (shelf === 'rows') return list ? !!node.uses.column : !!node.uses.group
  // A table across can't have figures from other subjects.
  if (shelf === 'columns') return !list && !!node.uses.group && !(spec.also || []).length
  if (shelf === 'values') return !list && node.uses.values.length > 0
  if (shelf === 'filters') return !!node.uses.filter
  // What a tapped row opens into: a field to break it down by, a column of the rows behind it.
  if (shelf === 'drill') return !list && !!node.uses.group
  if (shelf === 'drillrows') return !list && !!node.uses.column
  return false
}

// Words typed into a box that the definition trims: the box keeps what was
// typed while it has the focus, so a space at the end of a word isn't lost.
function WordsBox({ value, onChange, label, placeholder, maxLength, testId }) {
  const [text, setText] = useState(value || '')
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(value || '') }, [value, focused])
  return (
    <input type="text" value={text} aria-label={label} placeholder={placeholder} maxLength={maxLength} data-testid={testId}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onChange={e => { setText(e.target.value); onChange(e.target.value) }}
      className={inputCls} />
  )
}

// A whole number typed in; an empty box is allowed on the way to another number.
function CountBox({ value, onChange, min = 1, max, label, testId }) {
  const [text, setText] = useState(String(value ?? ''))
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(String(value ?? '')) }, [value, focused])
  return (
    <input inputMode="numeric" value={text} aria-label={label} data-testid={testId}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onChange={e => {
        const t = e.target.value.replace(/[^0-9]/g, '').slice(0, 3)
        setText(t)
        const n = Number(t)
        if (t !== '' && n >= min && n <= max) onChange(n)
      }}
      className={cn(inputCls, 'w-20 tabular-nums')} />
  )
}

// ── The entries ──────────────────────────────────────────────

// One thing in the report: tap it to change it (onOpen), the cross takes it
// off. `children` are its own controls, between the two.
function Item({ grip = null, label, sub, onOpen, onRemove, removeLabel, children, nodeRef, style, dragging, ids = {}, subId, ...rest }) {
  const words = (
    <>
      <span className="block text-sm leading-tight break-words" data-testid={ids.name}>{label}</span>
      {sub && <span className="block text-xs text-muted-foreground leading-tight mt-0.5 break-words" data-testid={subId}>{sub}</span>}
    </>
  )
  return (
    <li ref={nodeRef} style={style} {...rest} className={cn('flex items-stretch rounded-lg border bg-background', dragging && 'relative z-10 shadow-md opacity-80')}>
      {grip}
      {onOpen ? (
        // kit-ok: the entry itself is the tap target
        <button type="button" onClick={onOpen} data-testid={ids.open || 'shelf-open'}
          className={cn('flex-1 min-w-0 min-h-[52px] py-1.5 text-left touch-manipulation hover:bg-muted', !grip && 'pl-3 rounded-l-lg')}>{words}</button>
      ) : <div className={cn('flex-1 min-w-0 min-h-[52px] py-1.5 flex flex-col justify-center', !grip && 'pl-3')}>{words}</div>}
      {children}
      {onRemove && <IconBtn icon={X} label={removeLabel} onClick={takeOff(onRemove)} data-testid={ids.remove || 'shelf-remove'} className="self-center" />}
    </li>
  )
}

// The same, in an order: dragged by its grip.
function Entry({ id, kind, label, ...rest }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <Item nodeRef={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} dragging={isDragging} label={label}
      removeLabel={'Take ' + label + ' off'} data-testid="shelf-entry" data-id={id} data-kind={kind} {...rest}
      grip={(
        // kit-ok: the drag handle
        <button type="button" {...attributes} {...listeners} aria-label={'Drag ' + label + ' to another place'} data-testid="shelf-grip"
          className="w-12 min-h-[48px] shrink-0 flex items-center justify-center text-muted-foreground cursor-grab active:cursor-grabbing touch-none">
          <GripVertical className="w-4 h-4" />
        </button>
      )} />
  )
}

// Entries in a list, dragged into order when `ids` are given.
function Entries({ ids, children }) {
  if (!ids) return <ul className="space-y-1.5">{children}</ul>
  return (
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      <ul className="space-y-1.5">{children}</ul>
    </SortableContext>
  )
}

// A line of the report: its first words, what it holds and how to add more.
// `shelf` makes it a place to drop a field on; `bare` when it is in a fold already.
function Line({ shelf, title, hint, empty, children, add, over, dimmed, testid, bare = false }) {
  const { setNodeRef } = useDroppable({ id: 'shelf:' + shelf, disabled: !shelf })
  return (
    <section ref={setNodeRef} data-testid={testid || 'shelf-' + shelf} data-over={over ? '1' : '0'}
      className={cn('rounded-xl space-y-2', !bare && 'bg-muted p-3', over && 'ring-2 ring-foreground', dimmed && 'opacity-40')}>
      {title && <h2 className="text-sm font-extrabold">{title}</h2>}
      {hint && <p className={quiet}>{hint}</p>}
      {children}
      {empty && <p className={quiet} data-testid="shelf-empty">{empty}</p>}
      {add}
    </section>
  )
}

const AddBtn = ({ children, ...rest }) => <Btn {...rest}><Plus className="w-4 h-4" /> {children}</Btn>

// ── The folded parts ─────────────────────────────────────────

// What a row opens in the app (docs/REPORTS.md 8): a list's rows, or the
// rows a summary's tapped row lists. Only pages the person can open are
// offered, and each person who opens the report gets only what their own
// role can open. Nothing to offer: the part isn't shown.
function OpenPart({ catalogue, spec, onChange }) {
  const { value, choices, usual } = openChoices(catalogue, spec)
  if (!choices.length) return null
  const list = spec.kind === 'list'
  const what = lowerFirst(catalogue.subjects[spec.subject]?.label || 'rows')
  return (
    <div className="space-y-1" data-testid="setup-open">
      <Field label={list ? 'Tapping a row opens' : 'Tapping one of the rows listed opens'}>
        <Pick value={value} onChange={v => onChange(setOpen(spec, v))} data-testid="open-choice" className="w-full"
          options={choices.map(c => ({ value: c.value, label: c.label }))} />
      </Field>
      <p className={quiet} data-testid="open-hint">
        {value === 'none' || (!value && !usual)
          ? (list ? 'Tapping a row does nothing.' : 'The rows a tapped row lists don\'t open anything.')
          : (list ? 'A tapped row opens on its own page in the app, for people whose role can open that page.'
            : 'When a tapped row lists the ' + what + ' behind it, each of those opens on its own page in the app, for people whose role can open that page.')}
      </p>
    </div>
  )
}

// The chart drawn above the report's table: which kind, and what it draws.
// viewOptions() (shared/reports/build.js) says what there is to choose for
// the report as it stands; every choice is a setView().
function ChartPart({ catalogue, spec, onChange }) {
  const o = viewOptions(catalogue, spec)
  // A kind that doesn't fit the report says why when tapped, and changes nothing.
  const [said, setSaid] = useState(null)
  useEffect(() => { setSaid(null) }, [spec])
  // Back to a table and on to a chart again keeps what the chart drew (while this panel is open).
  const last = useRef(null)
  useEffect(() => { if (spec.view && spec.view.kind !== 'table') last.current = spec.view }, [spec.view])

  const pickKind = kind => {
    const k = o.kinds.find(x => x.kind === kind)
    if (!k.ok) { setSaid(k); return }
    setSaid(null)
    if (k.kind === o.kind) return
    onChange(setView(spec, k.kind === 'table' ? { kind: 'table' } : { ...(o.kind === 'table' ? last.current : null), kind: k.kind }))
  }
  // Values keep the report's own order however they are ticked; one always stays.
  const order = keys => o.values.map(v => v.key).filter(k => keys.includes(k))
  const tickValue = (key, on) => {
    const next = order(on ? [...o.ys, key] : o.ys.filter(k => k !== key))
    if (next.length) onChange(setView(spec, { y: next }))
  }
  const picks = o.values.map(v => ({ value: v.key, label: v.label }))
  const ticks = values => (
    <div data-testid="chart-values">
      {values.map(v => (
        <Check key={v.key} checked={o.ys.includes(v.key)} disabled={o.ys.length === 1 && o.ys[0] === v.key} label={v.label}
          onChange={on => tickValue(v.key, on)} testid="chart-value" />
      ))}
    </div>
  )

  return (
    <div className="space-y-3" data-testid="setup-chart">
      <Segmented value={o.kind} onChange={pickKind} label="Shown as" testid="chart-kinds" className="flex"
        options={o.kinds.map(k => ({
          value: k.kind, testid: 'chart-kind',
          label: <span className={cn(!k.ok && k.kind !== o.kind && 'text-muted-foreground line-through decoration-1')}>{k.kind === 'table' ? 'Table only' : k.label}</span>,
        }))} />
      {said && <p className={quiet} data-testid="chart-why" data-kind={said.kind}>{plainly(said.why)}.</p>}
      {o.why && <p className="text-sm text-amber-800" data-testid="chart-unfit">{plainly(o.why)}. Until then the report shows its table.</p>}

      {o.kind !== 'table' && !o.why && (
        <>
          {o.pick === 'many' && <Field label="Figures to draw" group>{ticks(o.values)}</Field>}
          {o.pick === 'one' && (
            <Field label="Figure to draw">
              <Pick value={o.ys[0] || ''} onChange={v => onChange(setView(spec, { y: [v] }))} data-testid="chart-value-one" className="w-full" options={picks} />
            </Field>
          )}
          {o.pick === 'combo' && (
            <>
              <Field label="The line">
                <Pick value={o.line || ''} onChange={v => onChange(setView(spec, { line: v, y: o.ys.filter(k => k !== v) }))}
                  data-testid="chart-line" className="w-full" options={picks} />
              </Field>
              <Field label="The bars" group>{ticks(o.values.filter(v => v.key !== o.line))}</Field>
            </>
          )}
          {o.xs.length > 0 && (
            <Field label={o.xLabel}>
              <Pick value={o.x || ''} onChange={v => onChange(setView(spec, { x: v }))} data-testid="chart-x" className="w-full"
                options={o.xs.map(x => ({ value: x.id, label: x.label }))} />
            </Field>
          )}
          <div>
            {o.stack && (
              <Check checked={o.stacked} onChange={v => onChange(setView(spec, { stacked: v }))} testid="chart-stacked"
                label={o.kind === 'area' ? 'Stack the areas on each other' : 'Stack the bars on each other'}
                hint={o.kind === 'area' ? <span data-testid="chart-stacked-hint">For figures that add up to a whole. Left off, they are drawn as lines.</span> : null} />
            )}
            {o.sideways && (
              <Check checked={o.sidewaysOn} onChange={v => onChange(setView(spec, { sideways: v }))} testid="chart-sideways" label="Bars go sideways, for long names" />
            )}
            <Check checked={o.tableBelow} onChange={v => onChange(setView(spec, { table_below: v }))} testid="chart-table-below" label="Show the table under the chart" />
          </div>
        </>
      )}
    </div>
  )
}

// The name another subject of the report goes by: its own, else its subject's.
export const alsoName = (catalogue, a) => (a ? a.label || catalogue.subjects[a.subject]?.label || a.subject : '')

// A filter in words, its label strong: "Status is Closed".
const FilterWords = ({ p }) => <>{p.label && <span className="font-medium">{p.label}</span>}{p.label ? p.sep : ''}{p.rest}</>

// One of the report's other subjects: its name, its figures, its own
// filters, and why it can't be lined up when the report's rows don't suit it.
function AlsoCard({ catalogue, spec, a, onChange, onOpen, onAdd, venues, currency }) {
  const subject = catalogue.subjects[a.subject]
  const name = alsoName(catalogue, a)
  const room = roomLeft(spec)
  const values = spec.values.filter(v => v.from === a.key)
  const lined = matchRows(catalogue, spec, a.subject, a.label)
  // Calculations reading its figures stop working when it goes.
  const readers = [...new Map(values.flatMap(v => valueReaders(spec, v.key)).map(r => [r.key, r])).values()]
  // A filter taken off; a choice only it asked for goes with it.
  const dropFilter = i => {
    const next = updateAlso(spec, a.key, { filters: a.filters.filter((_, n) => n !== i) })
    const used = usedParams(next)
    onChange(normaliseReport({ ...next, params: next.params.filter(p => used.has(p.key)) }))
  }
  return (
    <div className="rounded-lg border bg-background p-3 space-y-2" data-testid="also-card" data-key={a.key} data-subject={a.subject}>
      <Field label="Called in the report" hint={a.label && subject ? 'From ' + lowerFirst(subject.label) + '.' : null}>
        <WordsBox value={a.label || ''} label={'What ' + (subject?.label || a.subject) + ' is called in the report'} placeholder={subject?.label || a.subject}
          maxLength={LIMITS.label} testId="also-name" onChange={text => onChange(updateAlso(spec, a.key, { label: text }))} />
      </Field>
      {!subject?.base && (
        <p className="text-sm text-amber-800" role="status" data-testid="also-hidden">
          Your role can&apos;t see {lowerFirst(subject?.label || a.subject)}, so its figures are left out.
        </p>
      )}
      {values.length > 0
        ? <p className={quiet} data-testid="also-values">Shows {values.map(v => valueName(catalogue, spec, v)).join(', ')}.</p>
        : <p className="text-sm text-amber-800" data-testid="also-no-values">Add a figure from it, or take it out.</p>}
      {!lined.ok && (
        <p className="text-sm text-amber-800" role="status" data-testid="also-unlined">
          {lined.missing[0].why} Its figures are left out, and the report can&apos;t be saved like this: change the rows, or take it out.
        </p>
      )}
      {a.filters.length > 0 && (
        <ul className="space-y-1.5" aria-label={'Which of ' + lowerFirst(name) + '\'s rows count'}>
          {a.filters.map((f, i) => {
            const p = filterParts(catalogue, a.subject, f, { params: spec.params, venues, currency })
            const found = f.field ? resolvePath(catalogue, a.subject, f.field) : null
            // A plain filter on a field with a value set here opens its window.
            const opens = !!found?.ok && found.kind === 'field' && !f.param
            return (
              <Item key={i} data-testid="also-filter" data-index={i} label={<FilterWords p={p} />} ids={{ open: 'also-filter-open', remove: 'also-filter-remove' }}
                onOpen={opens ? () => onOpen({ what: 'filter', index: i, also: a.key }) : null}
                onRemove={() => dropFilter(i)} removeLabel={'Count them all again: ' + p.label + p.sep + p.rest} />
            )
          })}
        </ul>
      )}
      {readers.length > 0 && (
        <p className={quiet} data-testid="also-readers">
          Used by {readers.map(v => valueName(catalogue, spec, v)).join(', ')}: taking it out stops {readers.length === 1 ? 'that figure' : 'those figures'} working.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <AddBtn onClick={() => onAdd('values', a.key)} disabled={room.values <= 0 || !subject?.base} data-testid="also-add-value">Add a figure</AddBtn>
        <AddBtn onClick={() => onAdd('filters', a.key)} disabled={a.filters.length >= LIMITS.filters || !subject?.base} data-testid="also-add-filter">Count only some</AddBtn>
        <Btn kind="quiet" onClick={takeOff(() => onChange(removeAlso(spec, a.key)))} data-testid="also-remove" className="text-red-700"><X className="w-4 h-4" /> Take it out</Btn>
      </div>
    </div>
  )
}

// Figures from other subjects beside the report's own (docs/REPORTS.md 7.1).
function AlsoPart({ catalogue, spec, onChange, onOpen, onAdd, venues, currency }) {
  if (spec.kind === 'matrix') {
    return (
      <p className={quiet} data-testid="also-matrix">
        A report with columns across the top can&apos;t have figures from other subjects. Take those columns off to add some.
      </p>
    )
  }
  const also = spec.also || []
  return (
    <div className="space-y-3" data-testid="setup-also">
      <p className={quiet}>
        {also.length
          ? 'They sit beside the report\'s own figures, on the row they belong to. The report\'s days and venues apply to them too.'
          : 'Put another subject\'s figures beside these: the hours on the rota beside sales, or the weather. Up to ' + LIMITS.also + '.'}
      </p>
      {also.map(a => (
        <AlsoCard key={a.key} catalogue={catalogue} spec={spec} a={a} onChange={onChange} onOpen={onOpen} onAdd={onAdd} venues={venues} currency={currency} />
      ))}
      <AddBtn onClick={() => onOpen({ what: 'also' })} disabled={roomLeft(spec).also <= 0} data-testid="also-add">Add another subject</AddBtn>
    </div>
  )
}

// The days and the venues: what the report starts with, and how each is asked for.
function WhenPart({ catalogue, spec, filters, inputs, starts, onStart, onChange, onOpen, onVenues, venues, today, currency }) {
  const subject = catalogue.subjects[spec.subject]
  const twoOf = type => inputs.filter(i => i.type === type).length > 1
  const dated = filters.some(x => x.f.field === 'date' || x.f.op === 'in_period')
  const placed = filters.some(x => x.f.field !== 'date' && x.f.op !== 'in_period')
  const noDays = !!subject?.dated && !dated
  const noVenues = !!onVenues && !placed && venues.length > 1
  if (!filters.length && !noDays && !noVenues) return null
  const asks = filters.some(x => x.f.param && (x.f.op === 'in_period' || venues.length > 1))
  return (
    <Line title={subject?.dated ? (venues.length > 1 && (placed || noVenues) ? 'For these days and venues' : 'For these days') : 'For these venues'} testid="setup-when"
      hint={asks ? 'What it opens with. Whoever opens it can pick others.' : null}
      empty={noDays ? 'Every day there is.' : null}
      add={(noDays || noVenues) && (
        <div className="flex flex-wrap gap-2">
          {noDays && <Btn onClick={() => onOpen({ what: 'filter', path: 'date' })} data-testid="when-add-days"><CalendarDays className="w-4 h-4" /> Choose the days</Btn>}
          {noVenues && <AddBtn onClick={onVenues} data-testid="when-add-venues">Ask which venues</AddBtn>}
        </div>
      )}>
      {filters.length > 0 && (
        <ul className="space-y-2" data-testid="builder-starts">
          {filters.map(({ f, i }) => {
            const input = f.param ? inputs.find(x => x.key === f.param) : null
            const p = filterParts(catalogue, spec.subject, f, { params: spec.params, venues, currency })
            const words = p.label + p.sep + p.rest
            const found = resolvePath(catalogue, spec.subject, f.field)
            const open = found.ok && found.kind === 'field' ? () => onOpen({ what: 'filter', index: i }) : null
            const drop = () => onChange(removeFilter(spec, i))
            // Asked each time: its own button says what it starts with.
            if (input && (input.type === 'period' || venues.length > 1)) {
              return (
                <li key={i} data-testid="shelf-entry" data-kind="filter" data-index={i}>
                  <span className="flex items-center gap-1">
                    <span className="flex-1 min-w-0 flex">
                      <ParamInputs catalogue={catalogue} inputs={[twoOf(input.type) ? { ...input, named: true } : input]} values={starts} venues={venues} today={today} currency={currency} onChange={onStart} />
                    </span>
                    <IconBtn icon={X} label={input.type === 'period' ? 'Take the days off: every day counts' : 'Take the venues off: every venue counts'} onClick={takeOff(drop)} data-testid="shelf-remove" />
                  </span>
                  {open && <Btn kind="quiet" onClick={open} data-testid="shelf-open" className="-ml-2 font-normal text-muted-foreground underline underline-offset-2">Always these days, or ask?</Btn>}
                </li>
              )
            }
            return (
              <Item key={i} data-testid="shelf-entry" data-kind="filter" data-index={i} label={<FilterWords p={p} />}
                sub={f.param ? null : 'Always, whoever opens it'} onOpen={open} onRemove={drop} removeLabel={'Take this off: ' + words} />
            )
          })}
        </ul>
      )}
    </Line>
  )
}

// ── The panel ────────────────────────────────────────────────

export default function SetUp({
  catalogue, spec, onChange, onOpen, onAdd, onKind, onVenues = null, venues = [], currency, today, inputs = [], starts = {}, onStart, foot = null,
  dragNode = null, dragAlso = null, overShelf = null, className,
}) {
  const subject = catalogue.subjects[spec.subject]
  const list = spec.kind === 'list'
  const room = roomLeft(spec)
  const one = subject?.one || 'row'
  const what = lowerFirst(subject?.label || 'rows')
  const dim = shelf => !!dragNode && !accepts(dragNode, shelf, spec, dragAlso)

  // The line under a grouping: what it is when its heading doesn't say (a
  // heading of its own, a day grouped by week), and whether it has a subtotal.
  const rowSub = r => {
    const found = resolvePath(catalogue, spec.subject, r.field)
    const timed = found.ok && found.kind === 'field' && (found.def.type === 'date' || found.def.type === 'moment')
    const bucket = r.bucket || 'day'
    const by = !list && timed ? 'by ' + BUCKET_LABELS[bucket].toLowerCase() : ''
    const own = pathLabel(catalogue, spec.subject, r.field)
    const parts = []
    if (r.label || (by && bucket !== 'day')) parts.push(by ? own + ', ' + by : own)
    else if (by) parts.push('Day by day')
    if (spec.totals.subtotals.includes(rowId(r))) parts.push(parts.length ? 'with a total after each' : 'With a total after each')
    return parts.join(', ')
  }
  // A figure of another subject of the report says whose it is; one with a name of its own, what it is.
  const valueSub = v => [
    v.from ? 'From ' + lowerFirst(alsoName(catalogue, (spec.also || []).find(a => a.key === v.from))) : '',
    v.calc ? v.calc : v.measure && !v.label ? '' : v.label ? valueName(catalogue, spec, { ...v, label: '' }) : valueKindText(v),
    v.hidden ? 'Not shown, only used to work others out' : '',
  ].filter(Boolean).join('. ')

  // ── Filters: the days and venues have a line of their own ──
  const filters = spec.filters.map((f, i) => ({ f, i }))
  const when = filters.filter(({ f }) => isWhenOrWhere(spec, f, catalogue))
  const only = filters.filter(x => !when.includes(x))

  // ── Order ──
  const choices = sortChoices(catalogue, spec)
  const labelOfSort = by => choices.find(c => c.by === by)?.label || pathLabel(catalogue, spec.subject, by)
  const sort = spec.sort.slice(0, SORT_LEVELS)
  const freeChoices = at => choices.filter(c => c.by === sort[at]?.by || !sort.some(s => s.by === c.by))
  const setSortAt = (at, patch) => onChange(setSort(spec, spec.sort.map((s, i) => (i === at ? { ...s, ...patch } : s))))
  const addSort = () => {
    const next = choices.find(c => !spec.sort.some(s => s.by === c.by))
    if (next) onChange(setSort(spec, [...spec.sort, { by: next.by, dir: 'asc' }]))
  }

  // ── Top or bottom few ──
  const limit = limitOf(spec)
  const shown = spec.values.filter(v => !v.hidden)
  const canLimit = !list && spec.rows.length > 0 && shown.length > 0
  const pickLimit = which => onChange(which === 'all' ? setLimit(spec, null) : setLimit(spec, { which, n: limit?.n || 10, by: limit?.by, rest: limit?.rest || '' }))

  const compareWhy = list ? null : compareProblem(catalogue, spec)

  // ── What a tapped row opens into ──
  const down = spec.drill?.down || []
  const drillRows = spec.drill?.rows || []
  const grouped = new Set([...spec.rows, ...spec.columns].map(rowId))
  const usual = subject?.list || []            // the usual columns of a list of these, for this role
  const columnName = path => pathLabel(catalogue, spec.subject, path)

  const rowsLine = (
    <Line shelf="rows" title={list ? 'Show these columns' : 'With a row for each'} over={overShelf === 'rows'} dimmed={dim('rows')}
      empty={!spec.rows.length ? (list ? 'No columns yet.' : 'Nothing: the report is one row with the totals.') : null}
      add={<AddBtn onClick={() => onAdd('rows')} disabled={room.rows <= 0} data-testid="shelf-add-rows">{list ? 'Add a column' : spec.rows.length ? 'Split it further' : 'Split it by something'}</AddBtn>}>
      <Entries ids={spec.rows.map(r => 'row:' + rowId(r))}>
        {spec.rows.map(r => (
          <Entry key={rowId(r)} id={'row:' + rowId(r)} kind="row" label={rowName(catalogue, spec.subject, r)} sub={rowSub(r)}
            onOpen={() => onOpen({ what: 'row', where: 'rows', id: rowId(r) })} onRemove={() => onChange(removeRow(spec, rowId(r)))} />
        ))}
      </Entries>
    </Line>
  )

  return (
    <div className={cn('p-3 space-y-3', className)} data-testid="setup">
      <section className="space-y-1.5" data-testid="setup-kind">
        <Segmented value={list ? 'list' : 'summary'} onChange={onKind} label="Kind of report" className={wide}
          options={[{ value: 'summary', label: 'Summary' }, { value: 'list', label: 'List' }]} />
        <p className={quiet}>{list ? 'One row for each ' + one + ', with the columns you pick.' : 'Figures added up: by day, by dish, by anything.'}</p>
      </section>

      {!list && (
        <Line shelf="values" title="Show these figures" over={overShelf === 'values'} dimmed={dim('values')}
          empty={!spec.values.length ? 'No figures yet.' : null}
          add={<AddBtn onClick={() => onAdd('values')} disabled={room.values <= 0} data-testid="shelf-add-values">Add a figure</AddBtn>}>
          <Entries ids={spec.values.map(v => 'val:' + v.key)}>
            {spec.values.map(v => (
              <Entry key={v.key} id={'val:' + v.key} kind={v.calc ? 'calc' : 'value'} label={valueName(catalogue, spec, v)} sub={valueSub(v)}
                onOpen={() => onOpen({ what: 'value', key: v.key })} onRemove={() => onChange(removeValue(spec, v.key))} />
            ))}
          </Entries>
        </Line>
      )}
      {rowsLine}

      <WhenPart catalogue={catalogue} spec={spec} filters={when} inputs={inputs} starts={starts} onStart={onStart} onChange={onChange} onOpen={onOpen}
        onVenues={onVenues} venues={venues} today={today} currency={currency} />

      <Line shelf="filters" title={only.length ? 'Counting only' : 'Counting'} over={overShelf === 'filters'} dimmed={dim('filters')}
        empty={!only.length ? 'All of the ' + what + '.' : null}
        add={<AddBtn onClick={() => onAdd('filters')} disabled={room.filters <= 0} data-testid="shelf-add-filters">{only.length ? 'Narrow it down more' : 'Count only some'}</AddBtn>}>
        {only.length > 0 && (
          <Entries>
            {only.map(({ f, i }) => {
              const p = filterParts(catalogue, spec.subject, f, { params: spec.params, venues, currency })
              const found = f.field ? resolvePath(catalogue, spec.subject, f.field) : null
              // A plain filter on a field opens its window; filters made of
              // several parts are read here and taken off here.
              return (
                <Item key={i} data-testid="shelf-entry" data-kind="filter" data-index={i} label={<FilterWords p={p} />}
                  sub={f.param ? 'Asked each time the report is opened' : null}
                  onOpen={found?.ok && found.kind === 'field' ? () => onOpen({ what: 'filter', index: i }) : null}
                  onRemove={() => onChange(removeFilter(spec, i))} removeLabel={'Take this off: ' + p.label + p.sep + p.rest} />
              )
            })}
          </Entries>
        )}
      </Line>

      <h2 className="text-sm font-extrabold px-1 pt-2">How it looks</h2>
      {!list && <Fold id="chart" title="Chart" says={chartSays(catalogue, spec)}><ChartPart catalogue={catalogue} spec={spec} onChange={onChange} /></Fold>}

      <Fold id="sort" title="Order" says={sortSays(catalogue, spec)}>
        <div className="space-y-3" data-testid="setup-sort">
          {!sort.length && <p className={quiet}>{sortSays(catalogue, spec)}.</p>}
          {sort.map((s, i) => {
            const ways = orderWords(catalogue, spec, s.by)
            return (
              <div key={s.by} className="space-y-1.5" data-testid="sort-level">
                <div className="flex items-center gap-1">
                  <Pick value={s.by} onChange={v => setSortAt(i, { by: v })} label={i ? 'Then in order of' : 'In order of'} data-testid="sort-by" className="flex-1 min-w-0">
                    {!choices.some(c => c.by === s.by) && <option value={s.by}>{labelOfSort(s.by)}</option>}
                    {freeChoices(i).map(c => <option key={c.by} value={c.by}>{c.label}</option>)}
                  </Pick>
                  <IconBtn icon={X} label={'Stop putting it in order of ' + labelOfSort(s.by)} onClick={takeOff(() => onChange(setSort(spec, spec.sort.filter((_, n) => n !== i))))} data-testid="sort-remove" />
                </div>
                <Pick value={s.dir} onChange={v => setSortAt(i, { dir: v })} label="Which way" data-testid="sort-dir" className="w-full"
                  options={[{ value: 'asc', label: ways.asc }, { value: 'desc', label: ways.desc }]} />
              </div>
            )
          })}
          {sort.length < SORT_LEVELS && sort.length < choices.length && (
            <AddBtn onClick={addSort} data-testid="sort-add">{sort.length ? 'Then by something else' : 'Choose the order'}</AddBtn>
          )}
        </div>
      </Fold>

      {!list && (
        <Fold id="limit" title="How many rows" says={limitSays(catalogue, spec)}>
          <div className="space-y-3" data-testid="setup-limit">
            <Segmented value={limit ? limit.which : 'all'} onChange={pickLimit} disabled={!canLimit} label="How many rows" className={wide}
              options={[{ value: 'all', label: 'Every row' }, { value: 'top', label: 'Top few' }, { value: 'bottom', label: 'Bottom few' }]} />
            {!canLimit && <p className={quiet}>The top or bottom few need a row for each of something, and a figure to go by.</p>}
            {limit && (
              <>
                <div className="flex items-center gap-2">
                  <CountBox value={limit.n} max={LIMITS.top} label="How many rows" testId="limit-n" onChange={n => onChange(setLimit(spec, { ...limit, n }))} />
                  <span className="text-sm shrink-0">by</span>
                  <Pick value={limit.by || ''} onChange={v => onChange(setLimit(spec, { ...limit, by: v }))} label="Ranked by" data-testid="limit-by" className="flex-1 min-w-0"
                    options={shown.map(v => ({ value: v.key, label: valueName(catalogue, spec, v) }))} />
                </div>
                <Check checked={!!limit.rest} testid="limit-rest" label="A last row for everything else"
                  onChange={v => onChange(setLimit(spec, { ...limit, rest: v ? 'Everything else' : '' }))} />
                {limit.rest && (
                  <WordsBox value={limit.rest} label="What everything else is called" placeholder="Everything else" maxLength={LIMITS.label} testId="limit-rest-name"
                    onChange={text => { if (text.trim()) onChange(setLimit(spec, { ...limit, rest: text })) }} />
                )}
                <p className={quiet}>The {limit.n} {limit.which === 'top' ? 'highest' : 'lowest'} are kept, and shown in the order set under Order.</p>
              </>
            )}
          </div>
        </Fold>
      )}

      <Fold id="totals" title="Totals" says={totalsSays(catalogue, spec)}>
        <div className="space-y-1" data-testid="setup-totals">
          <Check checked={spec.totals.grand} onChange={v => onChange(setTotals(spec, { grand: v }))} testid="totals-grand" label="A total row at the bottom" />
          {!list && spec.rows.length > 1 && !spec.limit && (
            <p className={quiet}>For a total after each {lowerFirst(rowName(catalogue, spec.subject, spec.rows[0]))}, tap it under With a row for each.</p>
          )}
        </div>
      </Fold>

      {(!list || openChoices(catalogue, spec).choices.length > 0) && <h2 className="text-sm font-extrabold px-1 pt-2">If you need more</h2>}
      {!list && (
        <>
          <ShelfFold id="columns" shelf="columns" title="Columns across the top" says={columnsSays(catalogue, spec)} added={spec.columns.length}
            over={overShelf === 'columns'} dimmed={dim('columns')}>
            <Line bare shelf="columns" over={overShelf === 'columns'}
              hint={(spec.also || []).length ? 'Not with figures from other subjects.' : 'A column for each of something, to compare side by side: dishes down, venues across. Two at most.'}
              add={<AddBtn onClick={() => onAdd('columns')} disabled={room.columns <= 0 || (spec.also || []).length > 0} data-testid="shelf-add-columns">Add a column for each</AddBtn>}>
              {spec.columns.length > 0 && (
                <Entries ids={spec.columns.map(r => 'col:' + rowId(r))}>
                  {spec.columns.map(r => (
                    <Entry key={rowId(r)} id={'col:' + rowId(r)} kind="column" label={rowName(catalogue, spec.subject, r)} sub={rowSub(r)}
                      onOpen={() => onOpen({ what: 'row', where: 'columns', id: rowId(r) })} onRemove={() => onChange(removeColumn(spec, rowId(r)))} />
                  ))}
                </Entries>
              )}
            </Line>
          </ShelfFold>

          <Fold id="compare" title="Compare with before" says={compareSays(catalogue, spec)}>
            <div className="space-y-2" data-testid="setup-compare">
              <Pick value={spec.compare?.with || ''} onChange={v => onChange(setCompare(spec, v || null))} disabled={!!compareWhy && !spec.compare}
                label="Compare with" data-testid="compare-with" className="w-full"
                options={[{ value: '', label: 'Nothing' }, ...COMPARE_WITH.map(k => ({ value: k, label: COMPARE_LABELS[k] }))]} />
              {compareWhy
                ? <p className={spec.compare ? 'text-sm text-amber-800' : quiet} data-testid="compare-why">{plainly(compareWhy)}.</p>
                : <p className={quiet}>Each figure gets the earlier one beside it, and the change.</p>}
            </div>
          </Fold>

          <Fold id="calc" title="Worked-out figures" says={calcSays(catalogue, spec)}>
            <p className={quiet}>A figure made from the others: a share of the total, one divided by another, a running total. It then sits with the figures above.</p>
            <Btn onClick={() => onOpen({ what: 'calc' })} disabled={room.values <= 0} data-testid="shelf-add-calc"><Calculator className="w-4 h-4" /> Work one out</Btn>
          </Fold>

          <Fold id="also" title="Figures from other subjects" says={alsoSays(catalogue, spec)}>
            <AlsoPart catalogue={catalogue} spec={spec} onChange={onChange} onOpen={onOpen} onAdd={onAdd} venues={venues} currency={currency} />
          </Fold>

          <ShelfFold id="drill" shelf="drill" title="Tapping a row" says={tapSays(catalogue, spec)} added={down.length}
            over={overShelf === 'drill'} dimmed={dim('drill')}>
            <div className="space-y-4" data-testid="setup-drill">
              <Line bare shelf="drill" title="Split a tapped row by" over={overShelf === 'drill'} dimmed={dim('drill')}
                hint={down.length ? 'Whoever taps a row picks one of these to see its figures by.' : 'Nothing yet. With a dish, a server or the hour here, a row can be tapped to see its figures by it.'}
                add={<AddBtn onClick={() => onAdd('drill')} disabled={drillRoom(spec) <= 0} data-testid="shelf-add-drill">Add one</AddBtn>}>
                {down.length > 0 && (
                  <Entries ids={down.map(x => 'drill:' + rowId(x))}>
                    {down.map(x => {
                      const id = rowId(x)
                      const buckets = pathUses(catalogue, spec.subject, x.field).buckets || []
                      const label = rowName(catalogue, spec.subject, x)
                      return (
                        <Entry key={id} id={'drill:' + id} kind="drill" label={label} ids={{ name: 'drill-entry-name' }} subId="drill-entry-sub"
                          sub={grouped.has(id) ? 'The report has a row for each already' : ''} onRemove={() => onChange(removeDrillLevel(spec, id))}>
                          {buckets.length > 0 && (
                            <Pick value={x.bucket || 'day'} onChange={bucket => onChange(updateDrillLevel(spec, id, { bucket }))} label={'Group ' + label + ' by'} data-testid="drill-bucket"
                              className="w-[6.5rem] shrink-0 self-center px-2" options={buckets.map(b => ({ value: b, label: BUCKET_LABELS[b] }))} />
                          )}
                        </Entry>
                      )
                    })}
                  </Entries>
                )}
              </Line>

              {drillRows.length ? (
                <Line bare shelf="drillrows" title={'List the ' + what + ' with'} over={overShelf === 'drillrows'} dimmed={dim('drillrows')}
                  add={(
                    <div className="flex flex-wrap gap-2">
                      <AddBtn onClick={() => onAdd('drillrows')} disabled={drillRows.length >= LIMITS.drill_rows} data-testid="shelf-add-drillrows">Add a column</AddBtn>
                      {usual.length > 0 && <Btn kind="quiet" onClick={() => onChange(setDrillRows(spec, []))} data-testid="drill-rows-usual"><Undo2 className="w-4 h-4" /> Back to the usual columns</Btn>}
                    </div>
                  )}>
                  <Entries ids={drillRows.map(path => 'drillrow:' + path)}>
                    {drillRows.map(path => (
                      <Entry key={path} id={'drillrow:' + path} kind="drillrow" label={columnName(path)} ids={{ name: 'drill-entry-name' }}
                        onRemove={() => onChange(setDrillRows(spec, drillRows.filter(x => x !== path)))} />
                    ))}
                  </Entries>
                </Line>
              ) : (
                // None chosen: the usual columns of a list of these. Choose starts from them.
                <Line bare shelf="drillrows" title={'List the ' + what + ' behind it'} over={overShelf === 'drillrows'} dimmed={dim('drillrows')}
                  add={(
                    <Btn onClick={() => (usual.length ? onChange(setDrillRows(spec, usual)) : onAdd('drillrows'))} data-testid="shelf-add-drillrows">
                      {usual.length ? 'Choose the columns' : 'Add a column'}
                    </Btn>
                  )}>
                  <p className={quiet} data-testid="drill-rows-usual-note">
                    {usual.length
                      ? 'With their usual columns: ' + usual.map(columnName).join(', ') + '.'
                      : 'Your role can\'t see the usual columns, so nothing is listed. Add the columns it should have.'}
                  </p>
                </Line>
              )}
              <OpenPart catalogue={catalogue} spec={spec} onChange={onChange} />
            </div>
          </ShelfFold>
        </>
      )}
      {list && openChoices(catalogue, spec).choices.length > 0 && (
        <Fold id="open" title="Tapping a row" says={tapSays(catalogue, spec)}><OpenPart catalogue={catalogue} spec={spec} onChange={onChange} /></Fold>
      )}
      {foot}
    </div>
  )
}
