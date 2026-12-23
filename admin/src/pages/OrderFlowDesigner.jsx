// src/pages/OrderFlowDesigner.jsx
//
// One order flow (/pos/flows/:id, migration 235; shared/pos/orderFlows.js),
// built a step at a time: When it acts, If the order matches, Then what it
// does, Where it runs and, for a question, its Look on each kind of screen
// (components/pos/PromptLook.jsx). Each step says in words what it is set to
// (components/pos/orderFlowWords.js) and opens to change it, one at a time;
// the whole flow is the sentence above them. Beside the steps is what staff or
// guests see: the question in the look of the screen picked above it, or the
// lines the flow puts on an order. Explicit Save (components/layout/
// designer.jsx has the top row, Undo and Redo); a flow switched on must be
// able to run (its problems listed), one switched off can be saved half done.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ChevronDown, ChevronRight, Clock, Filter, ListChecks, Loader2, Lock, MapPin, Palette, Plus, Sparkles, Unlock, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { DesignerBar, freshCopy, useUndo } from '@/components/layout/designer'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Check, ErrorNote, Field, IconBtn, Note, NumberBox, PageHeader, Pick, Section, Segmented, SortableRows, Switch, inputCls } from '@/components/kit'
import { Picks, money } from '@/components/pos/shared'
import { FLOW_KIND_OPTIONS, useOrderFlowsCatalog } from '@/components/pos/OrderFlowsSection'
import { Cards } from '@/components/pos/flowParts'
import { flowSentence, ifLines, namesOf, placesOf, thenLines, whenLine, whereWords } from '@/components/pos/orderFlowWords'
import { DishPicker, DishPickerModal } from '@/components/menus/DishPicker'
import { LookPanel, PromptPreview, lookLines, lookApps } from '@/components/pos/PromptLook'
import {
  normaliseOrderFlow, newOrderFlow, flowProblems, flowWarnings,
  channelKey, FLOW_NAME_MAX, ASK_TITLE_MAX, ASK_MESSAGE_MAX, ASK_CHOICES_MAX, FLOW_ADDS_MAX, FLOW_ADD_QTY_MAX,
  FLOW_APPS, APP_NAMES,
} from '@shared/pos/orderFlows.js'
import { chargeValueText } from '@shared/pos/charges.js'

const TRIGGERS = [
  { value: 'dish_added', label: 'When a dish is added', hint: 'The question comes up straight after the dish goes on the order.' },
  { value: 'checkout', label: 'At checkout', hint: 'It comes up once on the order, before anyone pays, and payment carries on after it.' },
]
const PICKS = [
  { value: 'one', label: 'One of them' },
  { value: 'several', label: 'As many as they like' },
]

/** A flow normalised, without its place in the list: what is checked and compared for changes. */
function cleanFlow(f) {
  const n = normaliseOrderFlow(f)
  if (!n) return null
  delete n.sort_order
  return n
}

/**
 * A flow as the designer edits it: normalised, but its words (the name, the
 * question, the line under it) as typed, since normalising trims them and
 * would eat a space typed at the end. Saving tidies them.
 */
function asDraft(f) {
  const n = cleanFlow(f)
  if (!n) return null
  const typed = (v, dflt) => (typeof v === 'string' ? v : dflt)
  return {
    ...n,
    name: typed(f.name, n.name),
    ask: n.ask ? { ...n.ask, title: typed(f.ask?.title, n.ask.title), message: typed(f.ask?.message, n.ask.message) } : n.ask,
  }
}

const STEPS = [
  { key: 'when', title: 'When', icon: Clock },
  { key: 'if', title: 'If', icon: Filter },
  { key: 'then', title: 'Then', icon: Sparkles },
  { key: 'where', title: 'Where', icon: MapPin },
  { key: 'look', title: 'Look', icon: Palette },
]

/** A step: what it is set to, in words; open, what changes it. */
function Step({ step, n, lines, empty, open, onOpen, next, onNext, children }) {
  const Icon = step.icon
  // Opened by Next after a long step folded away above it: its heading comes back into sight.
  const head = useRef(null)
  const was = useRef(open)
  useEffect(() => {
    if (open && !was.current) head.current?.scrollIntoView({ block: 'nearest' })
    was.current = open
  }, [open])
  return (
    <section className={cn('rounded-2xl border-2 bg-background', open ? 'border-foreground' : 'border-border')}>
      {/* kit-ok: the whole heading opens the step */}
      <button ref={head} type="button" onClick={onOpen} aria-expanded={open} data-testid={'box-' + step.key}
        className="w-full text-left flex items-start gap-3 px-4 py-3 min-h-[64px] rounded-2xl touch-manipulation hover:bg-muted">
        <span className={cn('w-8 h-8 rounded-full flex items-center justify-center text-sm font-extrabold shrink-0', open ? 'bg-foreground text-background' : 'bg-muted')}>{n}</span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 text-base font-extrabold"><Icon className="w-4 h-4 text-muted-foreground" /> {step.title}</span>
          {lines.length
            ? lines.map((l, i) => <span key={i} className="block text-sm" data-testid={'box-' + step.key + '-line'}>{l}</span>)
            : <span className="block text-sm text-muted-foreground">{empty}</span>}
        </span>
        {open ? <ChevronDown className="w-5 h-5 mt-1 text-muted-foreground shrink-0" /> : <ChevronRight className="w-5 h-5 mt-1 text-muted-foreground shrink-0" />}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 space-y-4" data-testid="of-panel">
          {children}
          {next && <Btn onClick={onNext} data-testid="of-next">Next: {next} <ArrowRight className="w-4 h-4" /></Btn>}
        </div>
      )}
    </section>
  )
}

const toggle = (list, v) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])

// ── The steps ───────────────────────────────────────────────

function WhenPanel({ f, set, setKind }) {
  return (
    <>
      <Field group label="What should it do?">
        <Cards value={f.kind} options={FLOW_KIND_OPTIONS} onChange={v => v !== f.kind && setKind(v)} label="What should it do?" />
      </Field>
      {f.kind === 'ask' ? (
        <>
          <Field group label="When does it ask?">
            <Cards value={f.trigger} options={TRIGGERS} onChange={v => set({ trigger: v })} label="When does it ask?" testid="when-hint" />
          </Field>
          {f.trigger === 'dish_added' && (
            <Check label="Ask every time" checked={f.ask.every_time} onChange={v => set({ ask: { ...f.ask, every_time: v } })}
              hint="Without this it asks once on an order. With it, each time one of the dishes in the next step is added." />
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="when-hint">
          It acts as soon as an order matches the next step. When the order stops matching, what it added comes off again, but a dish only until it is sent to the kitchen.
        </p>
      )}
    </>
  )
}

function IfPanel({ f, set, catalog }) {
  const m = f.match
  const setMatch = patch => set({ match: { ...m, ...patch } })
  const known = new Set((catalog?.channels || []).map(c => channelKey(c.name)))
  const strays = catalog ? m.stream_names.filter(n => !known.has(channelKey(n))) : []
  const hasName = n => m.stream_names.some(x => channelKey(x) === channelKey(n))
  const flipName = n => setMatch({ stream_names: hasName(n) ? m.stream_names.filter(x => channelKey(x) !== channelKey(n)) : [...m.stream_names, n] })
  const streams = [
    ...(catalog?.channels || []).map(c => ({ value: channelKey(c.name), name: c.name, label: c.name, hint: 'at ' + (c.venues.length === 1 ? c.venues[0].name : c.venues.length + ' venues') })),
    ...strays.map(n => ({ value: channelKey(n), name: n, label: n, hint: 'no venue has it now' })),
  ]
  const types = (catalog?.order_types || []).filter(t => t.is_active || m.type_ids.includes(t.id))
  const strayTypes = catalog ? m.type_ids.filter(id => !types.some(t => t.id === id)) : []
  const dishAdded = f.kind === 'ask' && f.trigger === 'dish_added'
  return (
    <>
      <p className="text-sm text-muted-foreground">Pick only what matters. An order has to match each thing you pick, and any one choice within it will do. With nothing picked, it is every order.</p>
      <div data-testid="if-dishes">
        <Field group label={dishAdded ? 'The dish added is' : 'The order has'} hint={dishAdded ? 'With nothing picked, any dish sets it off.' : 'A whole section counts dishes added to it later too.'}>
          <DishPicker catalog={catalog} allowSections itemIds={m.item_ids} sectionIds={m.section_ids} title={dishAdded ? 'The dish added is' : 'The order has'}
            emptyLabel="Pick dishes or sections" onChange={v => setMatch({ item_ids: v.item_ids, section_ids: v.section_ids })} />
        </Field>
      </div>
      <Field group label="The order type is">
        <div data-testid="if-types">
          <Picks label="The order type is" testid="if-type" value={m.type_ids} onToggle={id => setMatch({ type_ids: toggle(m.type_ids, id) })} options={[
            ...types.map(t => ({ value: t.id, label: t.name, hint: t.is_active ? undefined : 'switched off' })),
            ...strayTypes.map(id => ({ value: id, label: 'An order type no longer there' })),
          ]} />
        </div>
      </Field>
      <Field group label="The revenue stream is" hint="By name, so it means every venue's stream of that name.">
        <div data-testid="if-channels">
          {streams.length
            ? <Picks label="The revenue stream is" testid="if-channel" value={m.stream_names.map(channelKey)} options={streams} onToggle={k => flipName(streams.find(s => s.value === k).name)} />
            : <p className="text-sm text-muted-foreground">There are no revenue streams yet. They are made on the Revenue streams page.</p>}
        </div>
      </Field>
      <div data-testid="if-not-dishes">
        <Field group label="Not when the order has" hint="One of these is enough to stop it.">
          <DishPicker catalog={catalog} allowSections itemIds={m.not_item_ids} sectionIds={m.not_section_ids} title="Not when the order has"
            emptyLabel="Pick dishes or sections" onChange={v => setMatch({ not_item_ids: v.item_ids, not_section_ids: v.section_ids })} />
        </Field>
      </div>
      {f.kind === 'ask' && (
        <Check label="Not when the order has one of the dishes offered" checked={f.ask.skip_if_has} onChange={v => set({ ask: { ...f.ask, skip_if_has: v } })}
          hint="Someone who has a drink already isn't asked about drinks." />
      )}
      <p className="text-sm text-muted-foreground">Dishes that an order flow put on never count here, so one flow can&apos;t set off another.</p>
    </>
  )
}

function AskThen({ f, set, catalog, names, readOnly }) {
  const [picking, setPicking] = useState(false)
  const ids = f.ask.item_ids
  const setIds = next => set({ ask: { ...f.ask, item_ids: next.slice(0, ASK_CHOICES_MAX) } })
  return (
    <>
      <Field label="The question">
        <input className={inputCls} value={f.ask.title} maxLength={ASK_TITLE_MAX} data-testid="then-title" placeholder="e.g. Add a drink?"
          onChange={e => set({ ask: { ...f.ask, title: e.target.value } })} />
      </Field>
      <Field label="A line under it, if you like">
        <input className={inputCls} value={f.ask.message} maxLength={ASK_MESSAGE_MAX} data-testid="then-message" placeholder="e.g. Our lemonade is made fresh every morning."
          onChange={e => set({ ask: { ...f.ask, message: e.target.value } })} />
      </Field>
      <Field group label="The dishes it offers" hint={ids.length ? 'They show in this order: drag to change it. One that is sold out, or on no menu showing now, is left out.' : undefined}>
        <div className="space-y-2" data-testid="then-offered">
          {ids.length > 0 && (
            <SortableRows items={ids.map(id => ({ id }))} locked={readOnly} onReorder={setIds}
              renderItem={({ id }) => (
                <div className="flex items-center gap-2 min-h-[48px]" data-testid="then-offered-row">
                  <span className="flex-1 min-w-0 text-sm break-words">{names.items[id] || 'A dish no longer on the menu'}</span>
                  {names.prices[id] != null && <span className="text-sm text-muted-foreground tabular-nums">{money(names.prices[id])}</span>}
                  {!readOnly && <IconBtn icon={X} label={'Take out ' + (names.items[id] || 'the dish')} onClick={() => setIds(ids.filter(x => x !== id))} />}
                </div>
              )} />
          )}
          <Btn onClick={() => setPicking(true)} data-testid="then-offered-pick"><ListChecks className="w-4 h-4" /> {ids.length ? 'Change the dishes' : 'Pick the dishes'}</Btn>
          {ids.length >= ASK_CHOICES_MAX && <p className="text-sm text-muted-foreground">A question offers up to {ASK_CHOICES_MAX} dishes.</p>}
        </div>
      </Field>
      {ids.length > 1 && (
        <Field group label="They can pick">
          <Segmented value={f.ask.pick} options={PICKS} onChange={v => set({ ask: { ...f.ask, pick: v } })} label="They can pick" />
        </Field>
      )}
      <p className="text-sm text-muted-foreground">No thanks is always there. A dish with choices to make opens them once it is picked.</p>
      {picking && (
        <DishPickerModal catalog={catalog} title="The dishes it offers" itemIds={ids} sectionIds={[]}
          onCancel={() => setPicking(false)}
          onDone={v => {
            // Keep the order of the ones already there; new ones go last.
            const picked = new Set(v.item_ids)
            setIds([...ids.filter(id => picked.has(id)), ...v.item_ids.filter(id => !ids.includes(id))])
            setPicking(false)
          }} />
      )}
    </>
  )
}

function AddThen({ f, set, catalog, names, readOnly }) {
  const [picking, setPicking] = useState(false)
  const adds = f.adds
  const setAdds = next => set({ adds: next.slice(0, FLOW_ADDS_MAX) })
  const patchAt = (i, patch) => setAdds(adds.map((a, j) => (j === i ? { ...a, ...patch } : a)))
  const charges = (catalog?.charges || []).filter(c => !adds.some(a => a.kind === 'charge' && a.charge_id === c.id))
  const full = adds.length >= FLOW_ADDS_MAX
  const chargeOf = id => (catalog?.charges || []).find(c => c.id === id)
  return (
    <>
      <div className="space-y-2" data-testid="then-adds">
        {adds.map((a, i) => (
          <div key={a.kind + (a.item_id || a.charge_id)} className="rounded-xl bg-muted p-3 space-y-1" data-testid="then-add">
            <div className="flex flex-wrap items-center gap-2">
              {a.kind === 'dish' && (
                <span data-testid="then-add-qty">
                  <NumberBox value={a.qty} min={1} max={FLOW_ADD_QTY_MAX} onChange={v => patchAt(i, { qty: v || 1 })} ariaLabel={'How many ' + (names.items[a.item_id] || 'of the dish')} className="w-16" />
                </span>
              )}
              <span className="flex-1 min-w-[8rem] text-sm font-semibold break-words">
                {a.kind === 'charge'
                  ? (names.charges[a.charge_id] || 'A charge no longer on the list') + (chargeOf(a.charge_id) ? ', ' + chargeValueText(chargeOf(a.charge_id)) : '')
                  : (names.items[a.item_id] || 'A dish no longer on the menu')}
              </span>
              {a.kind === 'dish' && names.prices[a.item_id] != null && <span className="text-sm text-muted-foreground tabular-nums">{money(names.prices[a.item_id] * a.qty)}</span>}
              {!readOnly && <IconBtn icon={X} label="Take it out of the flow" onClick={() => setAdds(adds.filter((_, j) => j !== i))} />}
            </div>
            <Check label="It can be taken off" checked={a.removable} onChange={v => patchAt(i, { removable: v })}
              hint={a.removable
                ? 'By staff, and by guests on a kiosk or online. Taken off, it stays off that order.'
                : 'Only a manager can take it off, each time.' + (a.kind === 'charge' ? ' This goes before what the Charges page says.' : '')} />
          </div>
        ))}
        {!adds.length && <p className="text-sm text-muted-foreground">Nothing yet. Add a dish or a charge.</p>}
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Btn onClick={() => setPicking(true)} disabled={full} data-testid="then-add-dish"><Plus className="w-4 h-4" /> Add a dish</Btn>
          <Pick value="" disabled={full || !charges.length} data-testid="then-add-charge" label="Add a charge"
            onChange={v => v && setAdds([...adds, { kind: 'charge', charge_id: v, removable: true }])}>
            <option value="">{charges.length ? 'Add a charge' : 'No more charges to add'}</option>
            {charges.map(c => <option key={c.id} value={c.id}>{c.name}, {chargeValueText(c)}</option>)}
          </Pick>
        </div>
      )}
      {full && <p className="text-sm text-muted-foreground">A flow adds up to {FLOW_ADDS_MAX} things.</p>}
      <p className="text-sm text-muted-foreground">Charges are made on the Charges page. One the venue puts on the order already isn&apos;t put on twice.</p>
      {picking && (
        <DishPickerModal catalog={catalog} title="Dishes it adds" itemIds={[]} sectionIds={[]}
          onCancel={() => setPicking(false)}
          onDone={v => {
            const fresh = v.item_ids.filter(id => !adds.some(a => a.kind === 'dish' && a.item_id === id))
            setAdds([...adds, ...fresh.map(id => ({ kind: 'dish', item_id: id, qty: 1, removable: true }))])
            setPicking(false)
          }} />
      )}
    </>
  )
}

function WherePanel({ f, set, catalog }) {
  const venues = catalog?.venues || []
  return (
    <>
      <Field group label="It runs on">
        <div data-testid="where-apps">
          <Picks label="It runs on" value={f.apps} options={FLOW_APPS.map(a => ({ value: a, label: APP_NAMES[a], data: { 'data-testid': 'where-app-' + a } }))}
            onToggle={a => set({ apps: FLOW_APPS.filter(x => (x === a ? !f.apps.includes(a) : f.apps.includes(x))) })} />
        </div>
      </Field>
      <Field group label="At">
        <Segmented value={f.venue_ids == null ? 'all' : 'some'} onChange={v => set({ venue_ids: v === 'all' ? null : (f.venue_ids || []) })} label="At"
          options={[{ value: 'all', label: 'Every venue' }, { value: 'some', label: 'Only some venues' }]} />
      </Field>
      {f.venue_ids != null && (
        <div data-testid="where-venues">
          <Picks label="Venues" testid="where-venue" value={f.venue_ids} onToggle={id => set({ venue_ids: toggle(f.venue_ids, id) })} options={venues.map(v => ({ value: v.id, label: v.name }))} />
        </div>
      )}
      {f.apps.includes('till') && (
        <DevicePicks f={f} set={set} venues={venues} list={catalog?.tills || []} field="till_ids"
          word="till" words="tills" allLabel="Every till there" someLabel="Only some tills" testid="where-till" />
      )}
      {f.apps.includes('kiosk') && (
        <DevicePicks f={f} set={set} venues={venues} list={catalog?.kiosks || []} field="kiosk_ids"
          word="kiosk" words="kiosks" allLabel="Every kiosk there" someLabel="Only some kiosks" testid="where-kiosk" />
      )}
      {f.apps.includes('online') && (
        <p className="text-sm text-muted-foreground" data-testid="where-online-note">
          An online order is checked again as it is placed, so a guest can&apos;t leave out what the flow adds unless it can be taken off.
        </p>
      )}
    </>
  )
}

/** Every till (or kiosk) at the venues, or the ones picked, by venue. */
function DevicePicks({ f, set, venues, list, field, word, words, allLabel, someLabel, testid }) {
  const picked = f[field]
  const shown = list.filter(t => f.venue_ids == null || f.venue_ids.includes(t.venue_id) || picked?.includes(t.id))
  const byVenue = venues.map(v => ({ ...v, devices: shown.filter(t => t.venue_id === v.id) })).filter(v => v.devices.length)
  const label = words[0].toUpperCase() + words.slice(1)
  return (
    <>
      <Field group label={label}>
        <Segmented value={picked == null ? 'all' : 'some'} onChange={v => set({ [field]: v === 'all' ? null : (picked || []) })} label={label}
          options={[{ value: 'all', label: allLabel }, { value: 'some', label: someLabel }]} />
      </Field>
      {picked != null && (
        <div className="space-y-3" data-testid={testid + 's'}>
          {byVenue.map(v => (
            <Field key={v.id} group label={v.name}>
              <Picks label={label + ' at ' + v.name} testid={testid} value={picked} onToggle={id => set({ [field]: toggle(picked, id) })}
                options={v.devices.map(t => ({ value: t.id, label: t.name, hint: t.short_code || undefined }))} />
            </Field>
          ))}
          {!byVenue.length && <p className="text-sm text-muted-foreground">There are no {words} {f.venue_ids == null ? 'yet' : 'at these venues'}.</p>}
          {byVenue.length > 0 && !picked.length && <p className="text-sm text-amber-800">Pick at least one {word}.</p>}
        </div>
      )}
    </>
  )
}

// ── What staff and guests see ───────────────────────────────

function Preview({ f, names, look }) {
  if (f.kind === 'ask') return <PromptPreview f={f} names={names} {...look} />
  return (
    <Section title="On the order" hint={f.apps.includes('kiosk') || f.apps.includes('online')
      ? 'What staff see. Guests see them on their order too, with Remove on the ones they may take off.'
      : 'What staff see.'}>
      <div className="rounded-xl border bg-background divide-y" data-testid="preview-order">
        <div className="px-3 py-3 text-sm text-muted-foreground">The dishes on the order</div>
        {f.adds.map(a => (
          <div key={a.kind + (a.item_id || a.charge_id)} className="px-3 py-2.5 flex items-center gap-2" data-testid="preview-line">
            {a.removable ? <Unlock className="w-4 h-4 text-muted-foreground shrink-0" /> : <Lock className="w-4 h-4 text-muted-foreground shrink-0" />}
            <span className="flex-1 min-w-0 text-sm font-medium">
              {a.kind === 'dish'
                ? (a.qty > 1 ? a.qty + ' x ' : '') + (names.items[a.item_id] || 'A dish no longer on the menu')
                : names.charges[a.charge_id] || 'A charge no longer on the list'}
              <span className="block font-normal text-muted-foreground">Added by {f.name.trim() || 'this flow'}{a.removable ? '' : ', a manager to take off'}</span>
            </span>
            {a.kind === 'dish' && names.prices[a.item_id] != null && <span className="text-sm tabular-nums">{money(names.prices[a.item_id] * a.qty)}</span>}
          </div>
        ))}
        {!f.adds.length && <div className="px-3 py-3 text-sm text-muted-foreground">What the flow adds shows here.</div>}
      </div>
    </Section>
  )
}

// ── The page ─────────────────────────────────────────────────

// A flow of its own each time: a draft never goes along to another.
export default inRole('pos_setup', 'Order flow', function OrderFlowDesigner() {
  const { id } = useParams()
  return <Designer key={id} id={id} />
})

function Designer({ id }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const perm = usePermission('pos_setup')
  const { canManage } = perm
  const { data: saved, error, isLoading } = useQuery({ queryKey: ['order-flow', id], queryFn: () => api.get('/pos/order-flows/' + id) })
  const { data: catalog, error: catalogError } = useOrderFlowsCatalog()
  const [draft, setDraft] = useState(null)
  const now = useRef(null)
  now.current = draft
  const history = useUndo(draft, setDraft, { key: id, off: !canManage })
  const [part, setPart] = useState('when')
  // The screens whose look is edited and previewed, and the kiosk design the kiosk look is shown in.
  const [lookApp, setLookApp] = useState('till')
  const [kioskId, setKioskId] = useState(null)
  // What the other kind had, so switching kind and back loses nothing.
  const stash = useRef({})

  // A fresh copy: a draft nobody has touched follows it, one being changed
  // stays and the page says that someone else saved it. Discard shows `saved`.
  const last = useRef(null)
  const [others, setOthers] = useState(false)
  useEffect(() => {
    if (!saved) return
    const was = last.current
    last.current = saved
    const how = now.current && was ? freshCopy({ base: cleanFlow(was), draft: cleanFlow(now.current), fresh: cleanFlow(saved) }) : 'take'
    if (how === 'take') history.takeIn({ draft: now.current && cleanFlow(now.current), fresh: cleanFlow(saved) }, () => setDraft(asDraft(saved)))
    if (how !== 'same') setOthers(how === 'theirs')
  }, [saved]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: draft => api.put('/pos/order-flows/' + id, { ...draft, name: draft.name.trim() || saved.name }),
    onSuccess: (out, sent) => {
      // As the server tidied it, unless something was changed while it was saving.
      if (now.current === sent) history.quietly(() => setDraft(asDraft(out)))
      last.current = out
      setOthers(false)
      qc.setQueryData(['order-flow', id], out)
      qc.invalidateQueries({ queryKey: ['order-flow', id] })
      qc.invalidateQueries({ queryKey: ['order-flows'] })
    },
  })

  const names = useMemo(() => namesOf(catalog), [catalog])
  const places = useMemo(() => placesOf(catalog), [catalog])
  // Checked and compared tidied (the words trimmed), shown as typed.
  const clean = draft && cleanFlow(draft)
  const dirty = !!(draft && saved) && JSON.stringify(clean) !== JSON.stringify(cleanFlow(saved))
  useUnsavedWork(dirty)

  if (isLoading || !draft) {
    return (
      <div className="flex flex-col h-full">
        <PageHeader title="Order flow"><Btn onClick={() => navigate('/pos/flows')}>Back to Order flows</Btn></PageHeader>
        <div className="px-4 sm:px-6"><ErrorNote error={error} />{!error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}</div>
      </div>
    )
  }

  const f = draft
  const set = patch => setDraft(d => asDraft({ ...d, ...patch }))
  const setKind = kind => {
    stash.current[f.kind] = f.kind === 'ask' ? { ask: f.ask, trigger: f.trigger } : { adds: f.adds }
    const back = stash.current[kind]
    const fresh = newOrderFlow(f.id, kind)
    setDraft(asDraft({
      ...f, kind,
      trigger: kind === 'ask' ? (back?.trigger || 'dish_added') : 'match',
      ask: kind === 'ask' ? (back?.ask || fresh.ask) : null,
      adds: kind === 'add' ? (back?.adds || []) : [],
    }))
  }
  const problems = flowProblems(clean)
  // Switched off is said by the switch itself; what the menus and tills say waits for them.
  const warnings = catalog ? flowWarnings(clean, { ...places, names }).filter(w => w.code !== 'off') : []
  const blocked = f.on && problems.length > 0
  const panelProps = { f, set, setKind, catalog, names, readOnly: !canManage }
  const apps = lookApps(f)
  const look = {
    app: apps.includes(lookApp) ? lookApp : apps[0], setApp: setLookApp,
    themes: catalog?.themes, kioskId, setKioskId,
  }
  const steps = STEPS.filter(s => s.key !== 'look' || f.kind === 'ask')
  const lines = {
    when: [whenLine(clean)], if: ifLines(clean, names), then: thenLines(clean, names), where: [whereWords(clean, names)],
    look: f.kind === 'ask' ? lookLines(clean) : [],
  }
  const panels = { when: WhenPanel, if: IfPanel, then: f.kind === 'ask' ? AskThen : AddThen, where: WherePanel }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <DesignerBar name={f.name.trim() || saved.name} back="Order flows" onBack={() => navigate('/pos/flows')} backTestid="of-back" perm={perm}
        dirty={dirty} history={history} save={save} onSave={() => save.mutate(draft)} saveTestid="of-save" saveOff={blocked}
        onDiscard={() => { setDraft(asDraft(saved)); setOthers(false); save.reset() }} discardTestid="of-discard" others={others && 'this flow'}>
        <Switch words checked={f.on} disabled={!canManage} label={f.on ? 'Switch the flow off' : 'Switch the flow on'} onChange={v => set({ on: v })} testid="of-on" />
      </DesignerBar>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10" data-testid="of-scroller">
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[minmax(0,1fr)_400px] items-start max-w-6xl">
          <div className="space-y-4 min-w-0">
            <p className="text-lg font-medium" data-testid="of-sentence">{catalog ? flowSentence(clean, names) : ' '}</p>
            <ErrorNote error={catalogError} />
            {problems.length > 0 && (
              <Note tone={f.on ? 'late' : 'due'} testid="of-notes" className="space-y-1">
                <p className="font-semibold" data-testid="of-problem-note">
                  {f.on ? 'Put this right to save it switched on, or switch it off and finish it later.' : 'Before it can be switched on:'}
                </p>
                {problems.map(p => <p key={p.code} data-testid="of-problem" data-code={p.code}>{p.message}.</p>)}
              </Note>
            )}
            {warnings.length > 0 && (
              <Note testid="of-warnings" className="space-y-1">{warnings.map(w => <p key={w.code + w.message} data-testid="of-warning" data-code={w.code}>{w.message}.</p>)}</Note>
            )}
            <div className="space-y-2.5" data-testid="of-canvas">
              {steps.map((s, i) => {
                const Panel = panels[s.key]
                const next = steps[i + 1]
                return (
                  <Step key={s.key} step={s} n={i + 1} lines={lines[s.key]} empty="Every order." open={part === s.key} onOpen={() => setPart(p => (p === s.key ? null : s.key))}
                    next={next?.title} onNext={() => setPart(next.key)}>
                    {/* The Look step has its own read-only part: its choice of screens stays usable for viewers. */}
                    {s.key === 'look'
                      ? <LookPanel f={f} set={set} readOnly={!canManage} {...look} />
                      : <ReadOnlyFieldset disabled={!canManage} className="space-y-4"><Panel {...panelProps} /></ReadOnlyFieldset>}
                  </Step>
                )
              })}
            </div>
            <ReadOnlyFieldset disabled={!canManage}>
              <Field label="The flow's name" hint="Staff see it beside a dish or charge the flow added.">
                <input className={inputCls} value={f.name} maxLength={FLOW_NAME_MAX} onChange={e => set({ name: e.target.value })} data-testid="of-name" />
              </Field>
            </ReadOnlyFieldset>
          </div>
          <div className="space-y-4 min-w-0 md:sticky md:top-0"><Preview f={f} names={names} look={look} /></div>
        </div>
      </div>
    </div>
  )
}
