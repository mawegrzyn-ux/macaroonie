// src/components/recipes/Scenarios.jsx
//
// Menu margins' Scenarios tab (inventory phase 7a, docs/INVENTORY.md 8.2):
// what if prices or costs changed? A scenario is a menu at a venue (and
// revenue stream) and order type with changes in order: prices or costs up
// or down by a percentage or a figure, or set, for a dish, a section or every
// dish. Its figures come from the server (scenarioFigures() in
// shared/scenarios.js on the menu's draft): every dish before and after, and
// the weighted cost % and GP at the real mix (units sold over the last days,
// from usage from sales). The builder works the figures out as it is changed
// (POST /api/cost-scenarios/preview, a read); Save keeps it (Costing manage).
// The tab is the list of saved ones (open, copy, delete, which asks), or one
// open (?scenario=<id> or new): what it is for, its changes, what they do,
// then every dish. Export CSV.
//
// Push prices writes a saved scenario's new prices into the menu's DRAFT:
// a preview of every price that will change first (and where the menu is
// sold), then a confirm. Publishing stays a separate step on the Menus page.
// It needs Menus manage as well as Costing manage. Net sales and GP at the
// mix need till reports view as well (the server leaves them out).
//
//   Scenarios({ choices, start, canManage, tell })   choices: GET
//   /api/menu-margins's; start: where a new one begins (what Margins shows);
//   tell(words) puts the tab's sentence in the page's header.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check as Tick, CheckCircle2, ChevronRight, Copy, Download, Plus, Scale, Upload } from 'lucide-react'
import { useApi } from '@/lib/api'
import { saveFile } from '@/lib/officeApp'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { answersNow } from '@/components/kit/rules'
import { Ask, Btn, Check, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, Note, Pick, SaveRow, Section, Segmented, SortableRows, btnCls, inputCls } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { penceText, pctText, pounds, BASES, Fold, Waiting, rowCls } from '@/components/recipes/shared'
import { MIX_DAY_CHOICES, MIX_DAYS, ROUND_TO, changeProblem, changeWords, scenarioCsv } from '@shared/scenarios.js'
import { CostPct, FigureTable, Figures, GroupRow, cellCls, useTell } from './marginParts'
import { dayText, daysWords, menuOnlyChanges, moneyWords, qtyWords, scenarioLine, scenarioSays, scenariosSays } from './marginWords'

let keySeq = 0
const newKey = () => 'c' + (++keySeq)
const blank = start => ({ name: '', menu_id: start.menu_id || '', venue_id: start.venue_id || null, revenue_stream_id: start.revenue_stream_id || null, order_type_id: start.order_type_id || null, mix_days: MIX_DAYS, changes: [], notes: null, basis: 'standard' })
const toLocal = c => ({
  key: newKey(), what: c.what, applies: c.applies, section_id: c.section_id ?? null, dish_id: c.dish_id ?? null, how: c.how,
  dir: c.how !== 'set' && Number(c.value) < 0 ? 'down' : 'up', amount: c.value == null ? null : Math.abs(Number(c.value)),
  round_to: c.round_to ?? 1, round: c.round ?? 'nearest',
})
const toApi = c => ({
  what: c.what, applies: c.applies, section_id: c.applies === 'section' ? c.section_id : null, dish_id: c.applies === 'dish' ? c.dish_id : null,
  how: c.how, value: c.amount == null ? null : (c.how !== 'set' && c.dir === 'down' ? -c.amount : c.amount),
  round_to: c.what === 'price' && c.how !== 'set' ? Number(c.round_to || 1) : null, round: c.what === 'price' && c.how !== 'set' ? (c.round || 'nearest') : null,
})
const fromServer = s => ({
  name: s.name, menu_id: s.menu_id, venue_id: s.venue_id ?? null, revenue_stream_id: s.revenue_stream_id ?? null, order_type_id: s.order_type_id ?? null,
  mix_days: s.mix_days, changes: (s.changes || []).map(toLocal), notes: s.notes ?? null, basis: s.basis || 'standard',
})
const bodyOf = d => ({ ...d, name: d.name.trim(), changes: d.changes.map(toApi) })
const sameBody = (a, b) => JSON.stringify(bodyOf(a)) === JSON.stringify(bodyOf(b))
const ROUND_WORDS = { 1: '1p', 5: '5p', 10: '10p', 50: '50p', 100: '£1' }

export default function Scenarios({ choices, start = {}, canManage, tell }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const menusPerm = usePermission('menus')
  const [params, setParams] = useSearchParams()
  const openId = params.get('scenario') || ''
  const now = useRef(openId)
  now.current = openId
  const justSaved = useRef(null)   // the new one, whose page opens as saved
  const setOpen = id => setParams(p => {
    const next = new URLSearchParams(p)
    if (id) next.set('scenario', id); else next.delete('scenario')
    return next
  }, { replace: true })
  const list = useQuery({ queryKey: ['cost-scenarios'], queryFn: () => api.get('/cost-scenarios') })
  const isNew = openId === 'new'
  const saved = useQuery({ queryKey: ['cost-scenarios', openId], queryFn: () => api.get('/cost-scenarios/' + openId), enabled: !!openId && !isNew })
  const refresh = () => qc.invalidateQueries({ queryKey: ['cost-scenarios'] })
  const del = useMutation({ mutationFn: id => api.delete('/cost-scenarios/' + id), onSuccess: refresh })
  const copy = useMutation({
    mutationFn: id => api.post('/cost-scenarios/' + id + '/copy', {}),
    onSuccess: s => { refresh(); if (!now.current) setOpen(s.id) },
  })
  useTell(openId ? null : tell, scenariosSays(list.data?.scenarios))
  if (openId) {
    return (
      <div className="space-y-4" data-testid="margins-scenarios">
        {isNew || saved.data?.scenario ? (
          <Builder key={openId} id={isNew ? null : openId} server={isNew ? null : saved.data.scenario} start={start} choices={choices} tell={tell}
            canManage={canManage} canPush={canManage && menusPerm.canManage}
            // An answer that comes back after someone has gone back to the list doesn't open it again.
            onSaved={s => { refresh(); if (now.current === 'new') { justSaved.current = s.id; setOpen(s.id) } }} fresh={justSaved.current === openId} onClose={() => leave(() => setOpen(''))} />
        ) : (
          <>
            <div><Btn onClick={() => setOpen('')}><ArrowLeft className="w-4 h-4" />All scenarios</Btn></div>
            {saved.isLoading && <Waiting />}
            <ErrorNote error={saved.error} />
          </>
        )}
      </div>
    )
  }
  const rows = list.data?.scenarios || []
  return (
    <div className="space-y-4" data-testid="margins-scenarios">
      <ErrorNote error={list.error || del.error || copy.error} />
      {list.isLoading && <Waiting />}
      {list.data && !rows.length && (
        <EmptyPage icon={Scale} title="No scenarios yet" testid="scenario-none"
          text="Say what would change, like every main up 5%, and see what it does to the cost and the gross profit at what really sold." />
      )}
      {rows.length > 0 && (
        <ul className="rounded-xl border divide-y overflow-hidden" data-testid="scenario-list">
          {rows.map(s => (
            <li key={s.id} className="flex flex-wrap items-center bg-background" data-testid="scenario-row" data-name={s.name}>
              {/* kit-ok: the whole row is one tap target */}
              <button type="button" className={cn(rowCls, 'flex-1 min-w-[16rem]')} onClick={() => setOpen(s.id)}>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{s.name}</span>
                  <span className="block text-sm text-muted-foreground">{scenarioLine(s)}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
              {canManage && (
                <span className="flex items-center gap-1 px-3 py-1">
                  <Btn busy={copy.isPending && copy.variables === s.id} disabled={copy.isPending} onClick={() => copy.mutate(s.id)} data-testid="scenario-copy"><Copy className="w-4 h-4" />Copy</Btn>
                  <ConfirmDelete label={'Delete ' + s.name} confirmLabel="Yes, delete it" onConfirm={() => del.mutate(s.id)} disabled={del.isPending} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Builder({ id, server, start, choices, tell, canManage, canPush, fresh, onSaved, onClose }) {
  const api = useApi()
  const [draft, setDraft] = useState(() => (server ? fromServer(server) : blank(start)))
  // What it was last saved as (a new one: as it opened). A fresh copy takes the draft's place, unless something was changed since.
  const [base, setBase] = useState(draft)
  const baseRef = useRef(base)
  const take = d => {
    const was = baseRef.current
    baseRef.current = d
    setBase(d)
    setDraft(x => (sameBody(x, was) ? d : x))
  }
  useEffect(() => { if (server) take(fromServer(server)) }, [server?.updated_at])
  const dirty = canManage && !sameBody(draft, base)
  const set = patch => setDraft(d => ({ ...d, ...patch }))
  // The figures follow the builder, a moment after the last change (a read: nothing is saved).
  const ready = draft.changes.filter(c => !changeProblem(toApi(c)))
  const previewBody = useMemo(() => ({ ...bodyOf({ ...draft, changes: ready }), name: draft.name.trim() || 'Scenario' }), [JSON.stringify(draft)])
  const [asked, setAsked] = useState(previewBody)
  // inventory.margins-basis-more: the costs it is worked out on (standard, last paid, average paid), saved with it.
  const basis = draft.basis || 'standard'
  useEffect(() => { const t = setTimeout(() => setAsked(previewBody), 400); return () => clearTimeout(t) }, [JSON.stringify(previewBody)])
  const preview = useQuery({
    queryKey: ['cost-scenarios', 'preview', JSON.stringify(asked)], queryFn: () => api.post('/cost-scenarios/preview', asked),
    enabled: !!asked.menu_id, placeholderData: prev => prev,
  })
  const save = useMutation({
    mutationFn: sent => (id ? api.put('/cost-scenarios/' + id, bodyOf(sent)) : api.post('/cost-scenarios', bodyOf(sent))),
    onSuccess: (s, sent) => { baseRef.current = sent; take(fromServer(s)); setSavedAt(Date.now()); onSaved(s) },
  })
  const [savedAt, setSavedAt] = useState(() => (fresh ? Date.now() : 0))
  const [pushing, setPushing] = useState(false)
  const [menuAsk, setMenuAsk] = useState(null)   // another menu picked, while changes are for this one's dishes
  const venue = choices.venues.find(v => v.id === draft.venue_id)
  const fig = preview.data?.figures
  const sales = !!preview.data?.sees_sales
  const sections = fig?.sections || []
  const dishes = fig?.dishes || []
  const incomplete = draft.changes.length - ready.length
  const priceChanges = draft.changes.some(c => c.what === 'price')
  const items = useMemo(() => draft.changes.map(c => ({ id: c.key, c })), [draft.changes])
  const working = preview.isFetching || JSON.stringify(asked) !== JSON.stringify(previewBody)
  const says = scenarioSays({ figures: fig, sales, changes: ready.length, days: draft.mix_days })
  useTell(tell, says)
  const lost = menuOnlyChanges(draft.changes)
  const toMenu = menu_id => { setMenuAsk(null); set({ menu_id, changes: draft.changes.filter(c => c.applies === 'all') }) }
  const refused = !draft.name.trim() ? 'Give it a name to save it.' : incomplete > 0 ? (incomplete === 1 ? 'A change isn\'t finished.' : incomplete + ' changes aren\'t finished.') : null
  const mix = preview.data?.mix
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Btn onClick={onClose} data-testid="scenario-back"><ArrowLeft className="w-4 h-4" />All scenarios</Btn>
        <h2 className="flex-1 min-w-[10rem] text-lg font-extrabold">{draft.name.trim() || 'New scenario'}</h2>
        {fig && <Btn onClick={() => downloadCsv(draft.name || 'scenario', fig, sales)} data-testid="scenario-csv"><Download className="w-4 h-4" />Export CSV</Btn>}
      </div>
      <Section title="What it is for">
        <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
          <div className="flex flex-wrap items-end gap-3" data-testid="scenario-details">
            <Field label="Name"><input className={cn(inputCls, 'w-52')} value={draft.name} maxLength={120} onChange={e => set({ name: e.target.value })} placeholder="Spring prices" data-testid="scenario-name" /></Field>
            <Field label="Menu"><Pick value={draft.menu_id} label="Menu" className="max-w-[13rem]" onChange={v => (lost ? setMenuAsk(v) : toMenu(v))} data-testid="scenario-menu" options={choices.menus.map(m => ({ value: m.id, label: m.name }))} /></Field>
            <Field label="Venue"><Pick value={draft.venue_id || ''} label="Venue" className="max-w-[13rem]" onChange={v => set({ venue_id: v || null, revenue_stream_id: null })} data-testid="scenario-venue"
              options={[{ value: '', label: 'Every venue, the group\'s prices' }, ...choices.venues.map(v => ({ value: v.id, label: v.name }))]} /></Field>
            {venue?.streams?.length > 0 && (
              <Field label="Revenue stream"><Pick value={draft.revenue_stream_id || ''} label="Revenue stream" className="max-w-[11rem]" onChange={v => set({ revenue_stream_id: v || null })} data-testid="scenario-stream"
                options={[{ value: '', label: 'Any' }, ...venue.streams.map(s => ({ value: s.id, label: s.name }))]} /></Field>
            )}
            <Field label="Order type"><Pick value={draft.order_type_id || ''} label="Order type" className="max-w-[11rem]" onChange={v => set({ order_type_id: v || null })} data-testid="scenario-type"
              options={[{ value: '', label: 'Any' }, ...choices.order_types.map(t => ({ value: t.id, label: t.name }))]} /></Field>
          </div>
        </ReadOnlyFieldset>
        {menuAsk && (
          <Ask title={'Change the menu to ' + (choices.menus.find(m => m.id === menuAsk)?.name || 'another') + '?'} yes="Yes, change the menu" danger={false}
            text={(lost === 1 ? '1 change is' : lost + ' changes are') + ' for a section or a dish of this menu, and ' + (lost === 1 ? 'goes' : 'go') + ' from the scenario.'}
            onYes={() => toMenu(menuAsk)} onNo={() => setMenuAsk(null)} />
        )}
        <Fold id="scenario-more" className="bg-background" title="Sales, costs and notes"
          says={'What sold in the last ' + draft.mix_days + ' days, at ' + (basis === 'last' ? 'the last price paid' : basis === 'average' ? 'the average price paid' : 'today\'s supplier prices') + (draft.notes ? '. Has notes' : '') + '.'}>
          <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
            <Field label="At what sold in the last" group>
              <Segmented value={String(draft.mix_days)} label="Sales of the last" onChange={v => set({ mix_days: Number(v) })} options={MIX_DAY_CHOICES.map(n => ({ value: String(n), label: n + ' days' }))} testid="scenario-days" />
            </Field>
            <Field label="Costs at" group hint={BASES.find(b => b.key === basis)?.hint}>
              <Segmented value={basis} label="Costs at" onChange={b => set({ basis: b })} options={BASES.map(b => ({ value: b.key, label: b.label }))} testid="scenario-basis" />
            </Field>
            <Field label="Notes"><input className={inputCls} value={draft.notes || ''} maxLength={1000} onChange={e => set({ notes: e.target.value || null })} placeholder="What this is for" /></Field>
          </ReadOnlyFieldset>
        </Fold>
      </Section>

      <Section title="What would change" hint={draft.changes.length > 1 ? 'Each applies on top of the ones above it.' : null}>
        {draft.changes.length > 0 && (
          <div data-testid="scenario-changes">
            <SortableRows items={items} locked={!canManage}
              onReorder={ids => set({ changes: ids.map(k => draft.changes.find(c => c.key === k)) })}
              renderItem={({ c }) => (
                <ChangeRow c={c} sections={sections} dishes={dishes} disabled={!canManage}
                  onChange={patch => set({ changes: draft.changes.map(x => (x.key === c.key ? { ...x, ...patch } : x)) })}
                  onRemove={() => set({ changes: draft.changes.filter(x => x.key !== c.key) })} />
              )} />
          </div>
        )}
        {incomplete > 0 && <p className="text-sm text-amber-800">{incomplete === 1 ? 'A change isn\'t finished' : incomplete + ' changes aren\'t finished'}: the figures leave {incomplete === 1 ? 'it' : 'them'} out until {incomplete === 1 ? 'it is' : 'they are'}.</p>}
        {!draft.changes.length && !canManage && <p className="text-sm">Nothing changes in it.</p>}
        {canManage && (
          <Btn onClick={() => set({ changes: [...draft.changes, toLocal({ what: 'price', applies: 'all', how: 'percent', value: 5, round_to: 1, round: 'nearest' })] })} data-testid="scenario-add-change">
            <Plus className="w-4 h-4" />{draft.changes.length ? 'Add another change' : 'Add a change'}
          </Btn>
        )}
      </Section>

      <ErrorNote error={preview.error} />
      {preview.isLoading && !!asked.menu_id && <Waiting />}
      {/* With nothing sold there is nothing to total: the header says so. */}
      {fig && (fig.total.before.units > 0 || fig.total.left_out_units > 0) && <WhatItDoes total={fig.total} sales={sales} working={working} leftOut={fig.left_out} mix={mix} where={preview.data.where} />}

      {canManage && (
        <div className="flex flex-wrap items-center gap-3">
          {/* One filled button: Save while something isn't saved, then the prices' way to the menu. */}
          {(dirty || !id || !(canPush && priceChanges)) ? (
            // "Saved" is said below, also once Push has taken this button's place.
            <SaveRow dirty={dirty} mutation={{ isPending: save.isPending, isSuccess: false, error: save.error }} onSave={() => save.mutate(draft)} disabled={!!refused} label={id ? 'Save changes' : 'Save the scenario'} testid="scenario-save"
              refused={refused ? <span className="text-amber-800">{refused}</span> : null} />
          ) : (
            <Btn kind="main" onClick={() => { if (answersNow(savedAt, Date.now())) setPushing(true) }} data-testid="scenario-push"><Upload className="w-4 h-4" />Push prices to the menu&apos;s draft</Btn>
          )}
          {!!savedAt && !dirty && !save.isPending && <span role="status" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700"><Tick className="w-4 h-4" />Saved</span>}
          {canPush && priceChanges && dirty && id && <span className="text-sm text-muted-foreground">Then push its prices to the menu&apos;s draft.</span>}
          {!canPush && priceChanges && <span className="text-sm text-muted-foreground">Pushing prices to a menu needs Menus manage as well.</span>}
          {server?.pushed_at && !dirty && <span className="text-sm text-muted-foreground">Last pushed {new Date(server.pushed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</span>}
        </div>
      )}

      {fig && dishes.length > 0 && (
        <div className={cn(working && 'opacity-60')}>
          <FigureTable testid="scenario-table" head={[{ label: 'Dish' }, { label: 'Sold', right: true }, { label: 'Price', right: true }, { label: 'Cost', right: true }, { label: 'Gross profit each', right: true }, { label: 'Cost %', right: true }]}>
            {sections.filter(s => dishes.some(d => d.section_id === s.section_id)).map(s => (
              <SectionRows key={s.section_id} section={s} dishes={dishes.filter(d => d.section_id === s.section_id)} sales={sales} />
            ))}
          </FigureTable>
        </div>
      )}
      <Fold id="scenario-how" title="How this is worked out" says="From the menu's draft, its recipes and what really sold.">
        <p className="text-sm">
          Prices are the menu&apos;s draft, which is what Push prices changes. A dish has one price on a menu wherever it is sold: the venue, revenue
          stream and order type decide its VAT, its recipe and which sales are counted.
        </p>
        <p className="text-sm">
          Each dish counts as many times as it sold, at its menu price before VAT and its cost now. Dishes with no cost or no price are left out of both sides, never counted at nothing.
        </p>
      </Fold>
      {pushing && <PushModal id={id} onClose={() => setPushing(false)} />}
    </>
  )
}

/** A change as a sentence with its blanks: "The price of [every dish] goes [up] by [5] [%], to the [nearest] [5p]." */
function ChangeRow({ c, sections, dishes, disabled, onChange, onRemove }) {
  const problem = changeProblem(toApi(c))
  if (disabled) {
    const names = { sections: Object.fromEntries(sections.map(s => [s.section_id, s.section])), dishes: Object.fromEntries(dishes.map(d => [d.dish_id, d.name])) }
    return <p className="text-sm font-medium px-2 py-3" data-testid="scenario-change">{changeWords(toApi(c), names)}.</p>
  }
  const word = t => <span className="text-sm">{t}</span>
  const goes = c.how === 'set' ? 'set' : c.dir
  return (
    <div className="flex items-start gap-2 py-1" data-testid="scenario-change">
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
        <Pick value={c.what} label="Price or cost" onChange={v => onChange({ what: v })} data-testid="change-what" options={[{ value: 'price', label: 'The price' }, { value: 'cost', label: 'The cost' }]} />
        {word('of')}
        <Pick value={c.applies} label="Of what" onChange={v => onChange({ applies: v })} data-testid="change-applies" options={[{ value: 'all', label: 'every dish' }, { value: 'section', label: 'a section' }, { value: 'dish', label: 'one dish' }]} />
        {c.applies === 'section' && (
          <Pick value={c.section_id || ''} label="Section" className="max-w-[13rem]" onChange={v => onChange({ section_id: v || null })} data-testid="change-section"
            options={[{ value: '', label: 'Pick a section' }, ...sections.map(s => ({ value: s.section_id, label: s.section }))]} />
        )}
        {c.applies === 'dish' && (
          <Pick value={c.dish_id || ''} label="Dish" className="max-w-[14rem]" onChange={v => onChange({ dish_id: v || null })} data-testid="change-dish"
            options={[{ value: '', label: 'Pick a dish' }, ...dishes.map(d => ({ value: d.dish_id, label: d.name + (d.section ? ' (' + d.section + ')' : '') }))]} />
        )}
        <Pick value={goes} label="Up, down or set" data-testid="change-dir"
          onChange={v => onChange(v === 'set' ? { how: 'set' } : { dir: v, how: c.how === 'set' ? 'amount' : c.how })} options={[{ value: 'up', label: 'goes up by' }, { value: 'down', label: 'goes down by' }, { value: 'set', label: 'becomes' }]} />
        {c.how === 'set' && word('£')}
        <NumInput value={c.amount} onChange={v => onChange({ amount: v })} className="w-20" aria-label="How much" data-testid="change-value" />
        {c.how !== 'set' && (
          <Pick value={c.how} label="Per cent or pounds" onChange={v => onChange({ how: v })} data-testid="change-how" options={[{ value: 'percent', label: '%' }, { value: 'amount', label: '£' }]} />
        )}
        {c.what === 'price' && c.how !== 'set' && (
          <>
            {word('rounded')}
            <Pick value={c.round || 'nearest'} label="Round which way" onChange={v => onChange({ round: v })} options={[{ value: 'nearest', label: 'to the nearest' }, { value: 'up', label: 'up to the next' }, { value: 'down', label: 'down to the last' }]} />
            <Pick value={String(c.round_to || 1)} label="Round to" onChange={v => onChange({ round_to: Number(v) })} options={ROUND_TO.map(n => ({ value: String(n), label: ROUND_WORDS[n] }))} />
          </>
        )}
        {problem && <p className="basis-full text-sm text-amber-800">{problem}.</p>}
      </div>
      <ConfirmDelete label="Take this change out" confirmLabel="Yes, take it out" onConfirm={onRemove} />
    </div>
  )
}

const Becomes = () => <ArrowRight className="inline w-4 h-4 mx-1 text-muted-foreground" aria-label="becomes" />

function WhatItDoes({ total, sales, working, leftOut, mix, where }) {
  const b = total.before, a = total.after
  const move = (key, label, f, tone) => ({
    key, label, tone, value: b[key] == null && a[key] == null ? 'Not known' : b[key] === a[key] ? f(a[key]) : <>{f(b[key])}<Becomes />{f(a[key])}</>,
  })
  const gp = total.change.gp_pence
  return (
    <Section title="What it does" hint={mix ? 'At what sold ' + daysWords(mix.from, mix.to) + (where ? ', ' + where : '') + '.' : null} className={cn(working && 'opacity-60')}>
      {b.units > 0 && <div className="[&_.bg-muted]:bg-background">
        <Figures testid="scenario-total" items={[
          sales && gp != null && { key: 'change', value: gp === 0 ? 'No change' : moneyWords(Math.abs(gp)) + (gp > 0 ? ' more' : ' less'), label: 'gross profit', tone: gp > 0 ? 'text-emerald-700' : gp < 0 ? 'text-red-700' : '', testid: 'scenario-gp-change' },
          move('cost_pct', 'cost %, all dishes together', pctText),
          sales && move('gp_pence', 'gross profit', moneyWords),
          sales && move('net_pence', 'taken before VAT', moneyWords),
          move('cost_pence', 'of ingredients', moneyWords),
        ].filter(Boolean)} />
      </div>}
      {total.left_out_units > 0 && (
        <p className="text-sm text-amber-900">
          {qtyWords(total.left_out_units)} sold {total.left_out_units === 1 ? 'is' : 'are'} left out, with no cost or no price
          {leftOut?.length > 0 && ': ' + leftOut.slice(0, 6).map(l => l.name + ' (' + qtyWords(l.units) + ', ' + l.why + ')').join(', ') + (leftOut.length > 6 ? ' and more' : '')}.
        </p>
      )}
      {!sales && b.units > 0 && <p className="text-sm text-muted-foreground">What was taken and the gross profit are the till&apos;s figures: they need the till reports in your role as well.</p>}
    </Section>
  )
}

const move = (b, a, f) => (b === a ? f(a) : f(b) + ' to ' + f(a))

function SectionRows({ section, dishes, sales }) {
  const says = [section.units ? qtyWords(section.units) + ' sold' : null,
    sales && section.before.gp_pence != null ? 'cost ' + move(section.before.cost_pct, section.after.cost_pct, pctText) + ', gross profit ' + move(section.before.gp_pence, section.after.gp_pence, moneyWords) : null].filter(Boolean).join(', ')
  return (
    <tbody>
      <GroupRow cols={6} title={section.section || 'A section'} says={says} />
      {dishes.map(d => {
        const more = [d.typical_picks?.length ? 'At its usual picks: ' + d.typical_picks.join(', ') : null, d.why_out ? 'Left out: ' + d.why_out : null, ...(d.skipped || [])].filter(Boolean).join('. ')
        return (
          <tr key={d.dish_id} className="border-b" data-testid="scenario-row-dish" data-name={d.name} data-changed={d.price_changed || d.cost_changed ? 'yes' : 'no'}>
            <td className="py-2 pr-2 align-top">
              <span className="font-semibold">{d.name}</span>{d.kind === 'deal' && <span className="text-muted-foreground">, meal deal</span>}
              {more && <span className="block text-muted-foreground">{more}.</span>}
            </td>
            <td className={cellCls}>{qtyWords(d.units)}</td>
            <Cell b={d.before.price_pence} a={d.after.price_pence} f={penceText} />
            <Cell b={d.before.cost} a={d.after.cost} f={pounds} />
            <Cell b={d.before.gp_pence} a={d.after.gp_pence} f={penceText} />
            <td className={cn(cellCls, 'pr-0')}><CostPct pct={d.after.cost_pct} from={d.before.cost_pct} band={d.after.band} /></td>
          </tr>
        )
      })}
    </tbody>
  )
}

/** A figure, or what it was and what it becomes. */
function Cell({ b, a, f }) {
  const say = v => (v == null ? 'Not known' : f(v))
  return (
    <td className={cellCls}>
      {b === a || (b == null && a == null) ? say(a) : <><span className="font-semibold">{say(a)}</span><span className="block text-xs text-muted-foreground">was {say(b)}</span></>}
    </td>
  )
}

/** Push prices: every price that will change first, where the menu is sold, then a confirm. Publishing stays on the Menus page. */
function PushModal({ id, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  // inventory.push-prices-more: other menus holding the same dishes take the same changes (by name).
  const [also, setAlso] = useState([])
  const [undoing, setUndoing] = useState(false)
  const plan = useQuery({
    queryKey: ['cost-scenarios', id, 'push', also.join(',')], queryFn: () => api.post('/cost-scenarios/' + id + '/push/preview', also.length ? { menu_ids: also } : {}),
    staleTime: 0, gcTime: 0, placeholderData: prev => prev,
  })
  const doneAt = useRef(0)
  const done = () => { doneAt.current = Date.now(); setUndoing(false); qc.invalidateQueries({ queryKey: ['cost-scenarios'] }); qc.invalidateQueries({ queryKey: ['menu-margins'] }) }
  const push = useMutation({
    mutationFn: () => api.post('/cost-scenarios/' + id + '/push', { stamp: plan.data.stamp, ...(also.length ? { menu_ids: also } : {}) }),
    onSuccess: done,
  })
  const undo = useMutation({ mutationFn: () => api.post('/cost-scenarios/' + id + '/push/undo', {}), onSuccess: done })
  const p = plan.data
  const where = p ? (p.sold_at.venue ? 'the menu of ' + p.sold_at.venue : 'a menu sold at every venue') + (p.sold_at.streams.length ? ', through ' + p.sold_at.streams.join(', ') : '') : ''
  const many = (p?.menus || []).length > 1
  const n = p?.prices?.length || 0
  const toggle = mid => setAlso(a => (a.includes(mid) ? a.filter(x => x !== mid) : [...a, mid]))
  // These take the place of Push under the finger: the second tap of a double tap does nothing.
  const settled = fn => e => { if (answersNow(doneAt.current, Date.now())) fn?.(e); else e.preventDefault() }
  return (
    <Modal title="Push prices to the menu's draft" onClose={onClose} dirty={false} footer={push.isSuccess || undo.isSuccess ? (
      <>
        <Link to={p.publish_page} className={btnCls('main')} onClick={settled()} data-testid="push-open-menu">Open the menu to publish</Link>
        {push.isSuccess && !undo.isSuccess && <Btn busy={undo.isPending} onClick={settled(() => undo.mutate())} data-testid="push-undo">Undo</Btn>}
        <Btn onClick={onClose}>Close</Btn>
      </>
    ) : (
      <>
        <Btn kind="main" busy={push.isPending} disabled={!n || plan.isFetching || undoing} onClick={() => push.mutate()} data-testid="push-confirm">
          Push {n || ''} {n === 1 ? 'price' : 'prices'} to the {many ? 'drafts' : 'draft'}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>
    )}>
      {plan.isLoading ? <Waiting /> : plan.error ? <ErrorNote error={plan.error} /> : undo.isSuccess ? (
        <div className="space-y-3" data-testid="push-undone">
          <p className="text-sm flex items-start gap-2"><CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />{undo.data.message}</p>
          {undo.data.kept.length > 0 && (
            <ul className="text-sm text-amber-900 space-y-1">
              {undo.data.kept.map((k, i) => <li key={i}>{k.dish}{k.label ? ': ' + k.label : ''}{k.menu ? ' (' + k.menu + ')' : ''}: {k.why === 'gone' ? 'no longer on the menu' : 'now ' + penceText(k.now_pence) + ', changed since the push'}, kept.</li>)}
            </ul>
          )}
        </div>
      ) : push.isSuccess ? (
        <div className="space-y-3" data-testid="push-done">
          <p className="text-sm font-semibold flex items-start gap-2"><CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />{push.data.pushed} {push.data.pushed === 1 ? 'price is' : 'prices are'} in {(push.data.menus || []).length > 1 ? push.data.menus.map(m => m.name).join(', ') + ' (the drafts)' : p.menu.name + '\'s draft'}.</p>
          <p className="text-sm">Nothing is live yet: guests, tills and online ordering keep the live prices until the menu is published. Publish it on the Menus page when you are ready, now or at a date and time. Undo puts back each price that is still as pushed.</p>
        </div>
      ) : (
        <div className="space-y-4" data-testid="push-preview">
          <p className="text-sm">These prices change in <strong>{p.menu.name}</strong>&apos;s draft ({where}). Each dish has one price on the menu, so the new price applies wherever the menu is sold.</p>
          <Note tone="info">
            Nothing goes live until you publish the menu on the Menus page.
            {p.unpublished > 0 && ' The draft already has ' + p.unpublished + (p.unpublished === 1 ? ' change' : ' changes') + ' that aren\'t live: publishing puts those live too.'}
          </Note>
          {!n ? <p className="text-sm">No price on the draft changes with this scenario.</p> : (
            <ul className="divide-y rounded-xl border text-sm" data-testid="push-prices">
              {p.prices.map((x, i) => (
                <li key={i} className="flex items-center gap-2 px-4 py-2" data-testid="push-price">
                  <span className="flex-1 min-w-0"><span className="font-semibold">{x.dish}{x.label ? ': ' + (x.group ? x.group + ' ' : '') + x.label : ''}</span><span className="block text-muted-foreground">{[many ? x.menu : null, x.section].filter(Boolean).join(', ')}</span></span>
                  <span className="tabular-nums whitespace-nowrap">{penceText(x.from_pence)}<Becomes /><strong>{penceText(x.to_pence)}</strong></span>
                </li>
              ))}
            </ul>
          )}
          {p.skipped.length > 0 && <ul className="text-sm text-amber-900 space-y-1">{p.skipped.map((s, i) => <li key={i}>{s}.</li>)}</ul>}
          {(p.other_menus || []).length > 0 && (
            <div data-testid="push-other-menus">
              <p className="text-sm font-semibold">The same dishes on other menus</p>
              <p className="text-sm text-muted-foreground">Tick a menu to change its dishes of the same name too (sections by their title).</p>
              {p.other_menus.map(m => <Check key={m.id} checked={also.includes(m.id)} onChange={() => toggle(m.id)} label={m.name} testid="push-other-menu" />)}
            </div>
          )}
          {p.last_push && (undoing ? (
            <Ask title={'Undo the push of ' + dayText(new Date(p.last_push.at).toISOString()) + '?'} text={(p.last_push.prices === 1 ? 'The price it changed goes' : 'The ' + p.last_push.prices + ' prices it changed go') + ' back to what they were, in the draft. One changed since is kept.'}
              yes="Yes, undo it" busy={undo.isPending} error={undo.error} onYes={() => undo.mutate()} onNo={() => setUndoing(false)} testid="push-undo-ask" />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex-1 min-w-[12rem] text-sm">Its prices were pushed on {dayText(new Date(p.last_push.at).toISOString())}{p.last_push.by ? ' by ' + p.last_push.by : ''}.</p>
              <Btn onClick={() => { undo.reset(); setUndoing(true) }} data-testid="push-undo-last">Undo that push</Btn>
            </div>
          ))}
        </div>
      )}
      <ErrorNote error={push.error || (undoing ? null : undo.error)} />
    </Modal>
  )
}

function downloadCsv(name, fig, sales) {
  // A dish or section named =... or +... never runs as a formula in a spreadsheet (scenarioCsv()).
  const blob = new Blob([scenarioCsv(fig, { sales })], { type: 'text/csv;charset=utf-8' })
  // A browser's download, or the Office app's share sheet (lib/officeApp.jsx).
  saveFile(blob, 'scenario-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.csv').catch(() => {})
}
