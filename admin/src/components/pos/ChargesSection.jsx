// src/components/pos/ChargesSection.jsx
//
// Store tech > Charges (migration 231, shared/pos/charges.js).
//
// The company's list (shared by every location): a service charge, a
// packaging or delivery fee, a cup deposit... Each is a percent or an
// amount; optional or not; from a number of guests; with a VAT rate or none;
// on the whole check, or only on the dishes and menu sections it names (a cup
// deposit on hot drinks: an amount for each one, or once while there is
// one); in the order set here.
//
// Below, this location's matrix: for each revenue stream, the order types it
// offers, and on each the charges a till check of that stream and type gets
// when it opens (and when its order type or stream changes to them). One
// Save for the whole matrix. Staff can also put a charge from the list on
// one check (the Charges window on the till, or a till layout button).

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { HandCoins, Loader2, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useTaxLookups, rateLabel } from '@/components/menus/TaxBox'
import { DishPicker, catalogNames } from '@/components/menus/DishPicker'
import { CHARGES_MAX, CHARGE_PERCENT_MAX, CHARGE_AMOUNT_MAX, MIN_COVERS_MAX, chargeValueText } from '@shared/pos/charges.js'
import { Btn, Check, EmptyPage, ErrorNote, Field, IconBtn, Note, NumberBox, Pick, Section, Segmented, SortableRows, inputCls } from '@/components/kit'
import { DraftSave, EditWindow, GoTo, Picks, useDraft } from './shared'
import { TechPage } from './TechPage'
import { chargeProblem, chargeSays, chargeWhere, chargesSentence } from './tillWords'

const KINDS = [{ value: 'percent', label: 'A percent' }, { value: 'amount', label: 'An amount' }]
const BASES = [{ value: 'check', label: 'The whole check' }, { value: 'dishes', label: 'Some dishes' }]
const PERS = [{ value: 'check', label: 'Once' }, { value: 'dish', label: 'For each dish' }]
const NONE = []
const LIMITS = { maxPercent: CHARGE_PERCENT_MAX, maxAmount: CHARGE_AMOUNT_MAX }

function ChargeModal({ charge, list, catalog, onClose, onSaved }) {
  const api = useApi()
  const { rates } = useTaxLookups()
  const [start] = useState({
    name: charge?.name || '',
    kind: charge?.kind || 'percent',
    value: charge ? Number(charge.value) : null,
    optional: charge ? !!charge.optional : true,
    min_covers: charge?.min_covers || 0,
    tax_rate_id: charge?.tax_rate_id || null,
    basis: charge?.basis || 'check',
    per: charge?.per || 'check',
    item_ids: charge?.item_ids || [],
    section_ids: charge?.section_ids || [],
  })
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  // Allowed, but Cash Recon and the reports count charges with one name together.
  const twin = list.some(y => y.id !== charge?.id && y.name.trim().toLowerCase() === form.name.trim().toLowerCase())
  const known = rates.find(r => r.id === form.tax_rate_id)
  const body = () => ({
    name: form.name.trim(), kind: form.kind, value: form.kind === 'amount' ? Math.round(form.value) : form.value,
    optional: form.optional, min_covers: form.min_covers || 0, tax_rate_id: form.tax_rate_id || null,
    basis: form.basis, per: form.kind === 'amount' ? form.per : 'check',
    item_ids: form.basis === 'dishes' ? form.item_ids : [], section_ids: form.basis === 'dishes' ? form.section_ids : [],
  })
  const save = useMutation({
    mutationFn: () => charge ? api.patch(`/pos/charges/${charge.id}`, body()) : api.post('/pos/charges', body()),
    onSuccess: () => { onSaved(); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/charges/${charge.id}`), onSuccess: () => { onSaved(); onClose() } })
  const some = form.basis === 'dishes'
  return (
    <EditWindow title={charge ? charge.name : 'New charge'} isNew={!charge} saveLabel={charge ? 'Save changes' : 'Add the charge'} onClose={onClose}
      dirty={JSON.stringify(form) !== JSON.stringify(start)} problem={chargeProblem(form, LIMITS)} save={save} onSave={() => save.mutate()} saveTestid="charge-save"
      remove={charge && {
        label: 'Delete it', title: 'Delete ' + charge.name + '?', yes: 'Yes, delete it', mutation: remove,
        text: 'No new check gets it, at any venue. Checks that already have it keep it.',
      }}>
      <Field label="Name" hint="As the till, the bill and the reports show it.">
        <input className={inputCls} value={form.name} maxLength={60} autoFocus={!charge} onChange={e => set({ name: e.target.value })}
          placeholder="e.g. Service charge, Packaging, Cup deposit" data-testid="charge-name" />
      </Field>
      {twin && <Note testid="charge-twin">Another charge has this name. The cash-up and the reports count the two together.</Note>}
      <Field group label="What it adds">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Segmented value={form.kind} options={KINDS} label="A percent or an amount" onChange={v => v !== form.kind && set({ kind: v, value: null })} />
          {form.kind === 'percent'
            ? <span className="inline-flex items-center gap-2">
                <NumberBox value={form.value} decimals={2} max={999} onChange={v => set({ value: v })} ariaLabel="Percent" placeholder="12.5" /> % of {some ? 'those dishes' : 'the check'}, after discounts
              </span>
            : <span className="inline-flex items-center gap-2">
                £ <NumberBox value={form.value == null ? null : (form.value / 100).toFixed(2)} decimals={2} max={99999}
                  onChange={v => set({ value: v == null ? null : Math.round(v * 100) })} ariaLabel="Amount in pounds" placeholder="0.50" />
              </span>}
        </div>
      </Field>
      <Field group label="On what" hint="Some dishes: only a check with one of them gets it, like a cup deposit on hot drinks. A whole menu section counts dishes added to it later too.">
        <Segmented value={form.basis} options={BASES} label="On what" onChange={v => set({ basis: v })} />
      </Field>
      {some && (
        <div data-testid="charge-dishes">
          {catalog
            ? <DishPicker catalog={catalog} allowSections itemIds={form.item_ids} sectionIds={form.section_ids} title="Dishes it is on"
                emptyLabel="Pick dishes or sections" onChange={v => set(v)} />
            : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
        </div>
      )}
      {form.kind === 'amount' && (
        <Field group label="How often" hint={form.per === 'dish'
          ? 'For each ' + (some ? 'of those dishes' : 'dish') + ' on the check: 2 coffees, 2 deposits.'
          : 'Once, while the check has ' + (some ? 'one of those dishes' : 'a dish') + '.'}>
          <Segmented value={form.per} options={PERS} label="How often" onChange={v => set({ per: v })} />
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="From how many guests">
        <span className="font-medium">Only on checks of</span>
        <NumberBox value={form.min_covers} max={MIN_COVERS_MAX} onChange={v => set({ min_covers: v ?? 0 })} ariaLabel="From this many guests" className="w-20" />
        <span className="font-medium">or more guests</span>
        <span className="basis-full text-muted-foreground">{form.min_covers ? 'A smaller check gets it once it has that many guests.' : '0: on every check, whatever its number of guests.'}</span>
      </div>
      <Check label="Staff can take it off the bill" checked={form.optional} onChange={v => set({ optional: v })}
        hint="Off: taking it off needs a manager every time." />
      <Field label="VAT on it" hint="A service charge guests can refuse usually has none in the UK; one they must pay usually does. Check with your accountant.">
        <Pick value={form.tax_rate_id || ''} label="VAT on the charge" data-testid="charge-vat" onChange={v => set({ tax_rate_id: v || null })} className="max-w-full">
          <option value="">No VAT</option>
          {rates.filter(r => r.is_active || r.id === form.tax_rate_id).map(r => <option key={r.id} value={r.id}>{rateLabel(r)}</option>)}
          {form.tax_rate_id && !known && <option value={form.tax_rate_id}>A rate that was removed</option>}
        </Pick>
      </Field>
      <p className="text-sm text-muted-foreground">Tills change straight away. Checks that already have it keep it as it was.</p>
    </EditWindow>
  )
}

/** The charges' `where` at this venue as sorted "streamId|typeId|chargeId" cells. */
const cellsOf = charges => charges.flatMap(x => (x.where || []).map(w => w.stream + '|' + w.type + '|' + x.id)).sort()

/**
 * The location's matrix: per revenue stream, the order types it offers
 * (and any it no longer offers that still have charges here), each with the
 * charges as chips to switch on or off.
 */
function ChargeMatrix({ venueId, setup, charges, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = useMemo(() => ({ cells: cellsOf(charges) }), [charges])
  const draft = useDraft(saved)
  const { set } = draft
  const { cells } = draft.form
  const types = setup.order_types || []
  const typeName = id => types.find(t => t.id === id)?.name || 'An order type taken off'
  const streams = (setup.revenue_streams || []).filter(s => s.is_active)
  const toggle = cell => set(f => ({ cells: f.cells.includes(cell) ? f.cells.filter(c => c !== cell) : [...f.cells, cell].sort() }))
  const save = useMutation({
    // A charge or stream deleted meanwhile takes its cells with it.
    mutationFn: ({ cells: list }) => api.put(`/pos/venues/${venueId}/charge-rules`, {
      rules: list.map(c => c.split('|'))
        .filter(([stream, , id]) => charges.some(x => x.id === id) && (setup.revenue_streams || []).some(s => s.id === stream))
        .map(([stream, type, id]) => ({ charge_id: id, revenue_stream_id: stream, order_type_id: type })),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }),
  })
  // A type the stream offers, and still on the list (the till offers no removed type).
  const live = id => !!types.find(t => t.id === id && t.is_active)
  const rowsOf = s => {
    const offered = (s.order_types || []).filter(x => x.enabled && live(x.order_type_id)).map(x => x.order_type_id)
    const leftOver = [...new Set(cells.filter(c => c.startsWith(s.id + '|')).map(c => c.split('|')[1]))].filter(t => !offered.includes(t))
    return [...offered.map(t => ({ type: t, offered: true })), ...leftOver.map(t => ({ type: t, offered: false }))]
  }
  return (
    <Section title={'Which checks get them at ' + (setup.venue?.name || 'this venue')}
      hint="A check gets the ones picked here for its revenue stream and order type when it opens, and again when either changes. Checks already open keep theirs.">
      {!streams.length && <p className="text-sm">There are no revenue streams here yet. Add one on <GoTo to="/pos/streams">Revenue streams</GoTo>.</p>}
      <div className="space-y-6" data-testid="charge-matrix">
        {streams.map(s => (
          <div key={s.id} data-testid="matrix-stream" data-name={s.name}>
            <h3 className="text-base font-extrabold flex items-center gap-2 mb-2">
              {s.colour && <span className="w-2.5 h-5 rounded-full" style={{ background: s.colour }} />}{s.name}
            </h3>
            <div className="space-y-3">
              {rowsOf(s).map(({ type, offered }) => (
                <div key={type} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="matrix-row" data-type={typeName(type)}>
                  <div className="w-36 shrink-0 text-sm font-medium">
                    {typeName(type)}
                    {!offered && <span className="block text-sm font-normal text-amber-800">{live(type) ? 'Not offered here now' : 'Taken off the list'}</span>}
                  </div>
                  <div className="flex-1 basis-60 min-w-0">
                    <Picks label={'Charges on ' + typeName(type) + ' at ' + s.name} disabled={!canManage} testid="matrix-cell"
                      value={cells.filter(c => c.startsWith(s.id + '|' + type + '|')).map(c => c.split('|')[2])}
                      onToggle={id => toggle(s.id + '|' + type + '|' + id)}
                      options={charges.map(x => ({ value: x.id, label: x.name, hint: chargeValueText(x), data: { 'data-charge': x.name } }))} />
                  </div>
                </div>
              ))}
              {!rowsOf(s).length && <p className="text-sm text-muted-foreground">It offers no order types.</p>}
            </div>
          </div>
        ))}
      </div>
      {canManage && <DraftSave draft={draft} save={save} quiet label={<span data-testid="matrix-save">Save which checks get them</span>} />}
    </Section>
  )
}

export default function ChargesSection({ venueId, setup, canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const charges = setup.charges || NONE
  const catalogQ = useQuery({ queryKey: ['pos-charges-catalog'], queryFn: () => api.get('/pos/charges/catalog') })
  const catalog = catalogQ.data
  const names = useMemo(() => catalogNames(catalog), [catalog])
  const { rates } = useTaxLookups()
  const [editing, setEditing] = useState(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-setup'] })
  const reorder = useMutation({ mutationFn: ids => api.put('/pos/charges/order', { ids }), onSettled: refresh })
  const venue = setup.venue?.name || 'this venue'
  const rate = x => (x.tax_rate_id ? rateLabel(rates.find(r => r.id === x.tax_rate_id)) || 'a rate that was removed' : null)
  const add = <Btn kind="main" onClick={() => setEditing('new')} data-testid="charge-new"><Plus className="w-4 h-4" /> New charge</Btn>
  return (
    <TechPage says={chargesSentence(charges, venue)} tools={canManage && charges.length > 0 && charges.length < CHARGES_MAX && add}>
      <ErrorNote error={reorder.error || catalogQ.error} />
      {!charges.length && (
        <EmptyPage icon={HandCoins} title="No charges yet" text="Add the ones checks get: a service charge, a packaging fee, a cup deposit on hot drinks.">{canManage && add}</EmptyPage>
      )}
      {charges.length > 0 && (
        <SortableRows items={charges} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
          renderItem={x => {
            const where = chargeWhere(x, setup.revenue_streams || [], setup.order_types || [])
            return (
              <div className="flex items-center gap-3 min-h-[56px] py-1" data-testid="charge-list-row" data-name={x.name}>
                <div className="flex-1 min-w-0">
                  <p className="text-base font-semibold break-words">{x.name}</p>
                  <p className="text-sm" data-testid="charge-detail">{chargeSays(x, { names, rate: rate(x) })}</p>
                  <p className="text-sm text-muted-foreground break-words" data-testid="charge-where">{where ? 'Goes on checks here by itself: ' + where + '.' : 'Not on any check here by itself.'}</p>
                </div>
                {canManage && <IconBtn icon={Pencil} label={'Change ' + x.name} onClick={() => setEditing(x)} />}
              </div>
            )
          }} />
      )}
      {charges.length >= CHARGES_MAX && <p className="text-sm text-muted-foreground">That is all the list can take: {CHARGES_MAX}. Delete one to add another.</p>}
      {charges.length > 0 && <ChargeMatrix key={venueId} venueId={venueId} setup={setup} charges={charges} canManage={canManage} />}
      <p className="text-sm text-muted-foreground">
        The list is the same at every venue; which checks get them is each venue&apos;s own. Staff can add any of them to one check on the till, and
        a <GoTo to="/pos/layouts">till layout</GoTo> can have a button for one.
        Where their money goes in the cash-up is set on <GoTo to="/pos/recon">Till to cash-up</GoTo>.
      </p>
      {editing && <ChargeModal charge={editing === 'new' ? null : editing} list={charges} catalog={catalog} onClose={() => setEditing(null)} onSaved={refresh} />}
    </TechPage>
  )
}
