// src/components/ai/PepperGaps.jsx
// The Docs page section "What Pepper can't do yet", drawn from the lists in
// shared/pepperGaps (one file per area) and loaded only when the section is
// on the page (pages/docs/pepper-gaps.jsx): the lists are large, and the
// admin's main bundle is close to its limit (CLAUDE.md rule 24).

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Btn, Chip, Field, Note, Pick, Segmented, Section, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'
import { H3, P, Mono } from '@/pages/docs/parts.jsx'
import {
  GAP_AREAS, GAP_LINES, STATE_WORDS, KIND_WORDS, SIZE_WORDS, WORTH_WORDS, RISK_WORDS, NOTE_WORDS, CHECK_WORDS,
  STATES, SIZES, WORTH, RISKS, NOTE_KINDS, areaCounts, countLines, lookAndChange, filterLines, stateOf, isGap, byWorth, viaReports,
} from '@shared/pepperGaps/index.js'
import { SUMMARY, FIRST, STEPS, HOW, NOT_CHECKED, KEEPING } from '@shared/pepperGaps/summary.js'
import { ACROSS, THEMES } from '@shared/pepperGaps/across.js'

const STATE_TONE = { yes: 'done', part: 'due', form: 'info', page: 'plain', no: 'late', purpose: 'plain' }
// The bar's colours: the done, due and late families, and two greys.
const STATE_BAR = { yes: 'bg-emerald-600', part: 'bg-amber-500', form: 'bg-sky-600', page: 'bg-slate-500', no: 'bg-red-600', purpose: 'bg-slate-300' }
const BAR_ORDER = ['yes', 'part', 'form', 'page', 'no', 'purpose']
const WORTH_TONE = { high: 'due', medium: 'info', low: 'plain' }
const PAGE = 30
const LIST_ID = 'pepper-gaps-list'

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)
const share = (n, of) => (of ? Math.round((n / of) * 100) : 0)

function Figure({ n, words, tone }) {
  return (
    <div className="rounded-xl border bg-background px-3 py-3" data-testid="gaps-figure">
      <div className={cn('text-2xl font-extrabold tabular-nums', tone)}>{n}</div>
      <div className="text-sm text-muted-foreground leading-snug">{words}</div>
    </div>
  )
}

const barName = counts => BAR_ORDER.filter(s => counts[s]).map(s => counts[s] + ' ' + STATE_WORDS[s].toLowerCase()).join(', ')

/** An area's lines by state as one thin bar, each part as wide as its share. The
 *  numbers beside it say the same, so nothing is told by colour alone. */
function StateBar({ counts }) {
  return (
    <div className="flex h-2 w-full gap-0.5" role="img" aria-label={barName(counts)}>
      {BAR_ORDER.map(s => (counts[s]
        ? <span key={s} className={cn('h-2 rounded-full', STATE_BAR[s])} style={{ width: (counts[s] / counts.total) * 100 + '%' }} title={counts[s] + ' ' + STATE_WORDS[s].toLowerCase()} />
        : null))}
    </div>
  )
}

// The table's columns: the gaps in all, then each state with its colour.
const COLS = [
  ['yes', 'Does it'], ['part', 'Part'], ['form', 'Form'], ['page', 'Link only'], ['no', 'Can\'t'], ['purpose', 'Left out on purpose'],
]
const GRID = 'grid grid-cols-[minmax(0,1fr)_3rem_repeat(5,2.75rem)_4rem] items-center gap-x-1'

function AreaTable({ rows, onPick }) {
  return (
    <div className="rounded-xl border bg-background overflow-hidden" data-testid="gaps-areas" role="table" aria-label="How far Pepper gets, area by area">
      <div className={cn(GRID, 'px-2 py-2 section-head text-xs items-end')} role="row">
        <span className="pl-3" role="columnheader">Area</span>
        <span className="text-right font-semibold" role="columnheader">Gaps</span>
        {COLS.map(([s, words]) => (
          <span key={s} className="flex flex-col items-end gap-1 text-right leading-tight" role="columnheader">
            <span className={cn('h-2 w-2 rounded-full', STATE_BAR[s])} aria-hidden="true" />{words}
          </span>
        ))}
      </div>
      {rows.map(r => (
        <div key={r.area} className="border-t px-2 pb-2 first:border-t-0" data-testid="gaps-area-row" data-area={r.area} role="row">
          <div className={GRID}>
            <Btn kind="quiet" className="justify-start min-w-0 h-12 text-left" onClick={() => onPick(r.area)} title={'Show the lines of ' + r.label} role="cell">
              <span className="truncate">{r.label}</span>
            </Btn>
            <span className="text-right text-sm font-semibold tabular-nums" role="cell">{r.gaps}</span>
            {COLS.map(([s]) => <span key={s} className="text-right text-sm tabular-nums text-muted-foreground" role="cell">{r[s] || ''}</span>)}
          </div>
          <div className="px-3"><StateBar counts={r} /></div>
        </div>
      ))}
    </div>
  )
}

function Row({ label, children }) {
  if (!children) return null
  return (
    <div className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <div className="text-sm font-semibold">{label}</div>
      <div className="text-sm text-muted-foreground leading-relaxed break-words">{children}</div>
    </div>
  )
}

const mono = list => list.map((x, i) => <span key={x}>{i ? ', ' : ''}<Mono>{x}</Mono></span>)

function LineDetail({ line }) {
  const purpose = line.onPurpose
  return (
    <div className="space-y-2 border-t bg-muted/30 px-4 py-3" data-testid="gaps-line-detail">
      {purpose && (
        <Note tone="info">
          <strong>Left out on purpose.</strong> {purpose.why} Decided in: {purpose.where}.
          {purpose.again ? <> A question for the owner: {purpose.again}</> : null}
        </Note>
      )}
      <Row label="What is missing">{line.pepper !== 'yes' ? line.missing : null}</Row>
      <Row label="Someone would say">{line.says ? <>&ldquo;{line.says}&rdquo;</> : null}</Row>
      <Row label="To build on">{line.buildOn}</Row>
      <Row label="Size and worth">
        {line.size || line.worth ? [line.size && SIZE_WORDS[line.size] + ' to build', line.worth && WORTH_WORDS[line.worth], line.who].filter(Boolean).join('. ') + '.' : null}
      </Row>
      <Row label="Risk">{line.risk?.length || line.riskNote ? [(line.risk || []).map(r => RISK_WORDS[r]).join(', '), line.riskNote].filter(Boolean).join('. ') : null}</Row>
      <Row label="Pepper's tools">{line.tools?.length ? mono(line.tools) : null}</Row>
      <Row label="Who can ask">{viaReports(line) ? 'Only someone with Use on Reports, as well as the page\'s own permission: Pepper answers this through the report tools.' : null}</Row>
      <Row label="Form">{line.form ? <Mono>{line.form}</Mono> : null}</Row>
      <Row label="The page's routes">{line.routes?.length ? mono(line.routes) : null}</Row>
      <Row label="Note">{line.note}</Row>
      <Row label="How we know">{line.proof} ({CHECK_WORDS[line.check] || line.check}.)</Row>
    </div>
  )
}

function Line({ line, open, onToggle }) {
  const state = stateOf(line)
  const Arrow = open ? ChevronDown : ChevronRight
  return (
    <div className="border-t first:border-t-0" data-testid="gaps-line" data-id={line.id} data-state={state}>
      <Btn kind="quiet" className="h-auto min-h-[56px] w-full justify-start gap-3 rounded-none px-3 py-2 text-left whitespace-normal" aria-expanded={open} onClick={onToggle}>
        <Arrow className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium leading-snug">{line.what}</span>
          <span className="block text-sm font-normal text-muted-foreground">
            {line.where}{line.guest ? ' (a guest)' : ''} &middot; {KIND_WORDS[line.kind]}
            {isGap(line) && line.size ? <> &middot; {SIZE_WORDS[line.size].toLowerCase()} &middot; {WORTH_WORDS[line.worth].toLowerCase()}</> : null}
          </span>
        </span>
        <Chip tone={STATE_TONE[state]}>{STATE_WORDS[state]}</Chip>
      </Btn>
      {open && <LineDetail line={line} />}
    </div>
  )
}

const opt = (words, values, all) => [{ value: '', label: all }, ...values.map(v => ({ value: v, label: words[v] }))]

function Lines({ filters, setFilters, picked, clearPicked }) {
  const [open, setOpen] = useState(() => new Set())
  const [shown, setShown] = useState(PAGE)
  const set = patch => { setFilters(f => ({ ...f, ...patch })); setShown(PAGE) }
  const lines = useMemo(() => {
    if (picked) return GAP_LINES.filter(l => picked.ids.includes(l.id))
    const state = filters.view === 'gaps' ? (filters.state || 'gaps') : filters.view === 'purpose' ? 'purpose' : filters.state
    const out = filterLines(GAP_LINES, { ...filters, state })
    return filters.view === 'gaps' ? [...out].sort(byWorth) : out
  }, [filters, picked])
  const toggle = id => setOpen(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  const stateOptions = filters.view === 'gaps'
    ? opt(STATE_WORDS, ['part', 'form', 'page', 'no'], 'Every kind of gap')
    : opt(STATE_WORDS, [...STATES, 'purpose'], 'Any')
  return (
    <div id={LIST_ID} className="space-y-3 scroll-mt-4">
      {picked ? (
        <Note tone="info">
          Showing the {plural(lines.length, 'line', 'lines')} of &ldquo;{picked.title}&rdquo;.{' '}
          <Btn kind="plain" className="ml-2" onClick={clearPicked} data-testid="gaps-clear-picked">Show every line again</Btn>
        </Note>
      ) : (
        <div className="space-y-3 rounded-xl border bg-background p-3" data-testid="gaps-filters">
          <Segmented label="Which lines" value={filters.view} testid="gaps-view"
            onChange={view => set({ view, state: '' })}
            options={[{ value: 'gaps', label: 'Gaps' }, { value: 'purpose', label: 'Left out on purpose' }, { value: 'all', label: 'Everything' }]} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Area">
              <Pick label="Area" className="w-full" value={filters.area} onChange={area => set({ area })} data-testid="gaps-area"
                options={[{ value: '', label: 'Every area' }, ...GAP_AREAS.map(a => ({ value: a.area, label: a.label }))]} />
            </Field>
            {filters.view !== 'purpose' && (
              <Field label="How far Pepper gets">
                <Pick label="How far Pepper gets" className="w-full" value={filters.state} onChange={state => set({ state })} options={stateOptions} data-testid="gaps-state" />
              </Field>
            )}
            <Field label="Size to build">
              <Pick label="Size to build" className="w-full" value={filters.size} onChange={size => set({ size })} options={opt(SIZE_WORDS, SIZES, 'Any size')} data-testid="gaps-size" />
            </Field>
            <Field label="Worth to a restaurant">
              <Pick label="Worth to a restaurant" className="w-full" value={filters.worth} onChange={worth => set({ worth })} options={opt(WORTH_WORDS, WORTH, 'Any')} data-testid="gaps-worth" />
            </Field>
            <Field label="Risk">
              <Pick label="Risk" className="w-full" value={filters.risk} onChange={risk => set({ risk })} options={opt(RISK_WORDS, RISKS, 'Any, or none')} data-testid="gaps-risk" />
            </Field>
            <Field label="Who does it">
              <Pick label="Who does it" className="w-full" value={filters.who} onChange={who => set({ who })} data-testid="gaps-who"
                options={[{ value: '', label: 'Staff and guests' }, { value: 'staff', label: 'Staff' }, { value: 'guests', label: 'Guests' }]} />
            </Field>
          </div>
          <Field label="Find" hint="Words in what is done, where, what is missing, a tool or a route.">
            <input className={inputCls} value={filters.text} onChange={e => set({ text: e.target.value })} placeholder="refund, table, print..." data-testid="gaps-find" />
          </Field>
        </div>
      )}
      <p className="text-sm text-muted-foreground" data-testid="gaps-count">
        {plural(lines.length, 'line', 'lines')}{filters.view === 'gaps' && !picked ? ', the ones worth most and smallest to build first' : ''}.
      </p>
      {lines.length ? (
        <div className="rounded-xl border bg-background overflow-hidden">
          {lines.slice(0, shown).map(l => <Line key={l.id} line={l} open={open.has(l.id)} onToggle={() => toggle(l.id)} />)}
        </div>
      ) : <Note tone="info">No line fits. Take a filter away.</Note>}
      {lines.length > shown && (
        <Btn kind="plain" onClick={() => setShown(n => n + PAGE)} data-testid="gaps-more">Show {Math.min(PAGE, lines.length - shown)} more</Btn>
      )}
    </div>
  )
}

const ACROSS_ID = 'pepper-gaps-across'
const acrossAt = id => 'pepper-gaps-across-' + id

function Across({ open, setOpen }) {
  return (
    <div id={ACROSS_ID} className="space-y-4">
      {THEMES.map(t => {
        const items = ACROSS.filter(a => a.theme === t.key)
        if (!items.length) return null
        return (
          <Section key={t.key} title={t.label} hint={t.hint} bodyClass="p-0 space-y-0" testid="gaps-theme">
            {items.map(a => {
              const isOpen = open === a.id
              const Arrow = isOpen ? ChevronDown : ChevronRight
              return (
                <div key={a.id} id={acrossAt(a.id)} className="border-t first:border-t-0 scroll-mt-4" data-testid="gaps-across" data-id={a.id}>
                  <Btn kind="quiet" className="h-auto min-h-[56px] w-full justify-start gap-3 rounded-none px-3 py-2 text-left whitespace-normal" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : a.id)}>
                    <Arrow className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 font-medium leading-snug">{a.title}</span>
                    <Chip tone={a.onPurpose ? 'plain' : WORTH_TONE[a.worth]}>{a.onPurpose ? STATE_WORDS.purpose : WORTH_WORDS[a.worth]}</Chip>
                  </Btn>
                  {isOpen && (
                    <div className="space-y-2 border-t bg-muted/30 px-4 py-3">
                      <p className="text-sm text-muted-foreground leading-relaxed">{a.detail}</p>
                      {a.onPurpose && <Note tone="info"><strong>Left out on purpose.</strong> {a.onPurpose.why} Decided in: {a.onPurpose.where}.{a.onPurpose.again ? ' A question for the owner: ' + a.onPurpose.again : ''}</Note>}
                      <Row label="Examples">{a.examples?.length ? <ul className="list-disc pl-5 space-y-1">{a.examples.map(e => <li key={e}>{e}</li>)}</ul> : null}</Row>
                      <Row label="Someone would say">{a.says ? <>&ldquo;{a.says}&rdquo;</> : null}</Row>
                      <Row label="To build on">{a.buildOn}</Row>
                      <Row label="Size and worth">{a.worth && !a.onPurpose ? [a.waits ? 'Being built elsewhere' : SIZE_WORDS[a.size] + ' to build', WORTH_WORDS[a.worth], a.who?.replace(/\.$/, '')].filter(Boolean).join('. ') + '.' : null}</Row>
                      <Row label="Risk">{a.risk?.length || a.riskNote ? [(a.risk || []).map(r => RISK_WORDS[r]).join(', '), a.riskNote].filter(Boolean).join('. ') : null}</Row>
                      <Row label="How we know">{a.proof}</Row>
                    </div>
                  )}
                </div>
              )
            })}
          </Section>
        )
      })}
    </div>
  )
}

const NOTE_ORDER = ['bug', 'words', 'stale', 'who', 'limit']

function ToolNotes() {
  const [kind, setKind] = useState('')
  const [area, setArea] = useState('')
  const [shown, setShown] = useState(PAGE)
  const all = useMemo(() => GAP_AREAS.flatMap(a => a.toolNotes.map(n => ({ ...n, area: a.area, label: a.label }))), [])
  // What looks wrong first, then the words, and the plain limits last.
  const notes = all.filter(n => (!kind || n.kind === kind) && (!area || n.area === area))
    .sort((a, b) => NOTE_ORDER.indexOf(a.kind) - NOTE_ORDER.indexOf(b.kind))
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="What kind">
          <Pick label="What kind" className="w-full" value={kind} onChange={v => { setKind(v); setShown(PAGE) }} options={opt(NOTE_WORDS, NOTE_KINDS, 'Every kind')} data-testid="gaps-note-kind" />
        </Field>
        <Field label="Area">
          <Pick label="Area" className="w-full" value={area} onChange={v => { setArea(v); setShown(PAGE) }}
            options={[{ value: '', label: 'Every area' }, ...GAP_AREAS.filter(a => a.toolNotes.length).map(a => ({ value: a.area, label: a.label }))]} />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">{plural(notes.length, 'note', 'notes')} on {plural(new Set(notes.map(n => n.tool)).size, 'tool', 'tools')}.</p>
      <div className="rounded-xl border bg-background overflow-hidden">
        {notes.slice(0, shown).map((n, i) => (
          <div key={n.tool + i} className="border-t px-4 py-3 first:border-t-0" data-testid="gaps-tool-note">
            <div className="flex flex-wrap items-center gap-2">
              <Mono>{n.tool}</Mono>
              <Chip tone={n.kind === 'bug' ? 'late' : n.kind === 'limit' ? 'plain' : 'due'}>{NOTE_WORDS[n.kind]}</Chip>
              <span className="text-sm text-muted-foreground">{n.label}</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{n.note}</p>
          </div>
        ))}
      </div>
      {notes.length > shown && <Btn kind="plain" onClick={() => setShown(s => s + PAGE)}>Show {Math.min(PAGE, notes.length - shown)} more</Btn>}
    </div>
  )
}

export default function PepperGaps() {
  const [filters, setFilters] = useState({ view: 'gaps', area: '', state: '', size: '', worth: '', risk: '', who: '', text: '' })
  const [picked, setPicked] = useState(null)
  const total = useMemo(() => countLines(GAP_LINES), [])
  const rows = useMemo(() => areaCounts().sort((a, b) => b.gaps - a.gaps || (a.label < b.label ? -1 : 1)), [])
  const toList = () => document.getElementById(LIST_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const pickArea = area => { setPicked(null); setFilters(f => ({ ...f, view: 'all', state: '', area })); toList() }
  const pickLines = (title, ids) => { setPicked({ title, ids }); toList() }
  const known = useMemo(() => new Set(GAP_LINES.map(l => l.id)), [])
  const linesOf = ids => (ids || []).filter(id => known.has(id))
  const checks = useMemo(() => GAP_LINES.reduce((n, l) => ({ ...n, [l.check]: n[l.check] + 1 }), { read: 0, second: 0, ran: 0 }), [])
  const reach = useMemo(() => lookAndChange(GAP_LINES), [])
  const [openAcross, setOpenAcross] = useState(null)
  const showAcross = id => {
    setOpenAcross(id)
    // After the render that opens it, or it scrolls to where the item was.
    requestAnimationFrame(() => document.getElementById(acrossAt(id))?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  return (
    <div className="space-y-6" data-testid="pepper-gaps">
      <div>
        <H3 className="mt-0">In two minutes</H3>
        {SUMMARY.map(p => <P key={p}>{p}</P>)}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Figure n={total.total} words={'things a person can do, on ' + plural(new Set(GAP_LINES.map(l => l.page).filter(Boolean)).size, 'page', 'pages')} />
          <Figure n={total.yes} words={'Pepper does (' + share(total.yes, total.total) + '%)'} tone="text-emerald-700" />
          <Figure n={total.part} words="it does part of" tone="text-amber-800" />
          <Figure n={total.form} words="it opens the form for" />
          <Figure n={total.page + total.no} words={'it can only link to, or can\'t do (' + total.no + ' with no page to link)'} tone="text-red-700" />
          <Figure n={total.purpose} words="are left out on purpose" />
        </div>
        <p className="mt-3 text-sm text-muted-foreground leading-relaxed" data-testid="gaps-reach">
          Of the {reach.look.total} things staff can look at, Pepper answers {reach.look.reached} in full or in part ({share(reach.look.reached, reach.look.total)}%).
          Of the {reach.change.total} things staff can change, it makes {reach.change.reached} ({share(reach.change.reached, reach.change.total)}%).
        </p>
      </div>

      <div>
        <H3>The gaps worth closing first</H3>
        <ol className="space-y-3">
          {FIRST.map((f, i) => (
            <li key={f.title} className="rounded-xl border bg-background px-4 py-3" data-testid="gaps-first">
              <div className="flex flex-wrap items-start gap-2">
                <span className="text-lg font-extrabold tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1 font-semibold leading-snug">{f.title}</span>
                {f.size && <Chip>{SIZE_WORDS[f.size]} to build</Chip>}
              </div>
              <p className="mt-1 text-sm text-muted-foreground leading-relaxed">{f.why}</p>
              <div className="mt-1 -ml-3 flex flex-col items-start">
                {linesOf(f.lines).length > 0 && (
                  <Btn kind="quiet" onClick={() => pickLines(f.title, linesOf(f.lines))} data-testid="gaps-first-lines">
                    <span className="underline underline-offset-4">Show its {plural(linesOf(f.lines).length, 'line', 'lines')}</span>
                  </Btn>
                )}
                {(f.across || []).map(id => ACROSS.find(a => a.id === id)).filter(Boolean).map(a => (
                  <Btn key={a.id} kind="quiet" className="h-auto min-h-[48px] py-2 text-left whitespace-normal" onClick={() => showAcross(a.id)} data-testid="gaps-first-across">
                    <span className="underline underline-offset-4">{a.title}</span>
                  </Btn>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div>
        <H3>A suggested order, in small steps</H3>
        <ol className="space-y-2">
          {STEPS.map((s, i) => (
            <li key={s.title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2" data-testid="gaps-step">
              <span className="text-sm font-extrabold tabular-nums text-muted-foreground">{i + 1}</span>
              <span className="text-sm leading-relaxed"><strong>{s.title}.</strong> <span className="text-muted-foreground">{s.what}</span></span>
            </li>
          ))}
        </ol>
      </div>

      <div className="space-y-3">
        <H3>Area by area</H3>
        <P>
          Tap an area to see its lines. The areas with the most gaps come first. A gap is a line Pepper does part of, opens
          the form for, only links to, or can&apos;t do, and that wasn&apos;t left out on purpose.
        </P>
        <AreaTable rows={rows} onPick={pickArea} />
      </div>

      <div className="space-y-3">
        <H3>Every line</H3>
        <P>
          One line for each thing a person can do. A gap is a line Pepper doesn&apos;t fully do and that wasn&apos;t left out on
          purpose. Tap a line for what is missing, what someone would say, what there is to build on, its size, worth and risk,
          and how we know.
        </P>
        <Lines filters={filters} setFilters={setFilters} picked={picked} clearPicked={() => setPicked(null)} />
      </div>

      <div className="space-y-3">
        <H3>Gaps that are not about one feature</H3>
        <P>What holds across the areas: what Pepper can say but not change, many things at once, undo, the phone, doing things later, files, and the connectors.</P>
        <Across open={openAcross} setOpen={setOpenAcross} />
      </div>

      <div className="space-y-3">
        <H3>What was found about the tools themselves</H3>
        <P>
          Beside the lines: a tool whose description says other than its code does, a tool the page has moved on from,
          one that asks another permission than its page, and limits such as one thing at a time.
        </P>
        <ToolNotes />
      </div>

      <div>
        <H3>How this was checked</H3>
        {HOW.map(p => <P key={p}>{p}</P>)}
        <P>
          Of the {total.total} lines, {checks.ran} had their tool run, {checks.second} more were checked by a second reader, and {checks.read} rest
          on one reader: most of those were added by the second.
        </P>
        <P>What was not checked:</P>
        <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {NOT_CHECKED.map(n => <li key={n}>{n}</li>)}
        </ul>
        <H3>Keeping it true</H3>
        {KEEPING.map(p => <P key={p}>{p}</P>)}
      </div>
    </div>
  )
}
