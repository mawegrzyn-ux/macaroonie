// src/components/stock/StockSettings.jsx
//
// The Stock page's Settings tab (Stock manage, read only below it), one part
// at a time, each with its own Save:
//   Storage areas    the venue's (drag to order, each with its items in shelf
//                    order: an item can be in two and the count adds them)
//   Key-item lists   the group's, or one venue's own
//   Count days       the venue's rota of counts, for Home
//   Counting rules   a second person approves, blind counts, refunds on other
//                    tills (the group's)
//   Waste reasons    the group's, in WRAP's three kinds (drag to order,
//                    switched off once used)
//   How long food keeps   the group's, once thawed, opened or cut (Keeps.jsx; ?part=keeps)
//   How much to have ready   the group's or the venue's own, for the prep and thaw list (PrepLevels.jsx; ?part=levels)
//   Limits and orders   the variance band (phase 6a), how order lists read
//                    pars (phase 5) and the suggested order's buffer (phase 9a)
//   Central kitchen  whether this venue supplies the others (KitchenSetup.jsx; ?part=kitchen)
// The areas' and reasons' order, a new one and a name save as they are done.
// What a part holds and hasn't saved is kept over a fresh copy (useEdits()),
// and changing part, tab or venue asks first (SaveRow's `dirty`).
//
//   StockSettings({ venueId, canManage })
//   API routes/stockSetup.js: /api/stock/venues/:id/areas, /areas/:id, /key-lists, /settings;
//       routes/stockWaste.js: /api/stock/waste-reasons; routes/stockForecast.js: /api/stock/forecast-settings

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ChevronRight, ListChecks, Pencil, Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Check, Chip, ConfirmDelete, Drawer, ErrorNote, Field, IconBtn, Modal, Pick, SaveRow, Section, Segmented, SortableRows, inputCls } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { ItemFinder, KindBadge, Spinner, StockHead, useEdits, useStockList } from '@/components/stock/shared'
import { count } from '@/components/stock/stockWords'
import { KitchenSetup } from '@/components/stock/KitchenSetup'
import { KeepsSettings } from '@/components/stock/Keeps'
import { PrepLevelsSettings } from '@/components/stock/PrepLevels'
import { WEEKDAYS, WASTE_KINDS, WASTE_KIND_KEYS } from '@shared/stock.js'
import { bufferProblem } from '@shared/forecast.js'

const PARTS = [
  { value: 'areas', label: 'Storage areas' },
  { value: 'lists', label: 'Key-item lists' },
  { value: 'days', label: 'Count days' },
  { value: 'rules', label: 'Counting rules' },
  { value: 'reasons', label: 'Waste reasons' },
  { value: 'keeps', label: 'How long food keeps' },
  { value: 'levels', label: 'How much to have ready' },
  { value: 'limits', label: 'Limits and orders' },
  { value: 'kitchen', label: 'Central kitchen' },
]

function useStockSettings() {
  const api = useApi()
  return useQuery({ queryKey: ['stock', 'settings'], queryFn: () => api.get('/stock/settings') })
}

/** For a settings save's onSuccess: what the server kept is shown at once, then everything that reads it is asked for again. */
function useTook(queryKey = ['stock']) {
  const qc = useQueryClient()
  return changes => {
    qc.setQueryData(['stock', 'settings'], s => s && { ...s, ...changes(s) })
    return qc.invalidateQueries({ queryKey })
  }
}

/** Items in the order they are counted, with a search to add more and a cross to take one off; Save sends the whole list. */
function ItemsEditor({ title, subtitle, venueId, initial, name, own, ownLabel, onSave, saving, error, onClose, canManage, onDelete, deleteMessage }) {
  const { data } = useStockList(venueId)
  const all = data?.items || []
  const [ids, setIds] = useState(initial)
  const [label, setLabel] = useState(name ?? null)
  const [mine, setMine] = useState(!!own)
  const byId = useMemo(() => new Map((data?.items || []).map(i => [i.item_id, i])), [data])
  const rows = useMemo(() => ids.map(id => ({ id, name: byId.get(id)?.name || (data ? 'An item no longer in use' : ' ') })), [ids, byId, data])
  const dirty = ids.join() !== initial.join() || (label !== null && label !== name) || (ownLabel ? mine !== !!own : false)
  return (
    <Drawer title={title} subtitle={subtitle} onClose={onClose} dirty={dirty} saving={saving}
      footer={canManage && <>
        <Btn kind="main" busy={saving} disabled={!dirty || (label !== null && !label.trim())} data-testid="stock-items-save"
          onClick={() => onSave({ item_ids: ids, ...(label !== null ? { name: label.trim() } : {}), ...(ownLabel ? { own: mine } : {}) })}>{name === '' ? 'Make the list' : 'Save changes'}</Btn>
        <Btn disabled={saving} onClick={onClose}>Cancel</Btn>
        {onDelete && <span className="ml-auto"><ConfirmDelete onConfirm={onDelete} label="Delete this list" text="Delete this list" message={deleteMessage} disabled={saving} /></span>}
        {error && <div className="basis-full"><ErrorNote error={error} /></div>}
      </>}>
      <ReadOnlyFieldset disabled={!canManage || saving} className="space-y-4">
        {label !== null && <Field label="Name"><input value={label} onChange={e => setLabel(e.target.value)} maxLength={60} placeholder="e.g. Proteins" className={inputCls} data-testid="stock-list-name" /></Field>}
        {ownLabel && (
          <div data-testid="stock-list-own">
            <Check checked={mine} onChange={setMine} label={ownLabel} hint="Leave it off and every venue can count it. Switched on, other venues' count days that use it are taken off." />
          </div>
        )}
        {canManage && (
          <Field label="Add an item" group>
            <ItemFinder items={all.filter(i => !ids.includes(i.item_id))} testid="stock-items-search" pickTestid="stock-items-add" onPick={i => setIds(x => [...x, i.item_id])} />
          </Field>
        )}
        <div className="space-y-2">
          <p className="text-sm font-semibold">{ids.length ? count(ids.length, 'item') + ', in the order they are counted' : 'Nothing in it yet'}</p>
          {ids.length > 1 && canManage && <p className="text-[13px] text-muted-foreground">Drag them into the order they stand on the shelf.</p>}
          {ids.length > 0 && (
            <SortableRows items={rows} locked={!canManage} onReorder={setIds} renderItem={r => (
              <div className="flex items-center gap-2 min-h-[48px]" data-testid="stock-items-row" data-item={r.name}>
                <span className="flex-1 text-sm">{r.name}</span>
                {canManage && <IconBtn icon={X} label={'Take ' + r.name + ' off'} onClick={() => setIds(x => x.filter(id => id !== r.id))} />}
              </div>
            )} />
          )}
        </div>
      </ReadOnlyFieldset>
    </Drawer>
  )
}

function Areas({ venueId, venue, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: areas, isLoading, error } = useQuery({ queryKey: ['stock', venueId, 'areas'], queryFn: () => api.get(`/stock/venues/${venueId}/areas`), enabled: !!venueId })
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState(null)
  const [editing, setEditing] = useState(null)
  const done = () => qc.invalidateQueries({ queryKey: ['stock', venueId] })
  const add = useMutation({ mutationFn: n => api.post(`/stock/venues/${venueId}/areas`, { name: n }), onSuccess: (_, n) => { setName(x => (x.trim() === n ? '' : x)); done() } })
  const rename = useMutation({ mutationFn: ({ id, name: n }) => api.patch('/stock/areas/' + id, { name: n }), onSuccess: () => { setRenaming(null); done() } })
  const remove = useMutation({ mutationFn: id => api.delete('/stock/areas/' + id), onSuccess: done })
  const order = useMutation({ mutationFn: ids => api.put(`/stock/venues/${venueId}/areas/order`, { ids }), onSettled: done })
  const saveItems = useMutation({ mutationFn: ({ id, item_ids }) => api.put(`/stock/areas/${id}/items`, { item_ids }), onSuccess: () => { setEditing(null); done() } })
  const items = useMemo(() => areas || [], [areas])
  // A name typed and not saved: leaving asks.
  const was = renaming && items.find(a => a.id === renaming.id)?.name
  useUnsavedWork((!!name.trim() && !add.isPending) || (!!renaming && renaming.name.trim() !== was && !rename.isPending))
  return (
    <Section title={'Storage areas' + (venue ? ' at ' + venue : '')} hint="Walk-in, dry store, bar. A count goes area by area, in this order. Something kept in two areas is counted in both, and the count adds them up.">
      <div className="space-y-3" data-testid="stock-areas">
        {isLoading ? <Spinner /> : items.length > 0 && (
          <SortableRows items={items} locked={!canManage} onReorder={ids => order.mutate(ids)} renderItem={a => (
            <div className="flex flex-wrap items-center gap-2 min-h-[48px]" data-testid="stock-area-row" data-area={a.name}>
              {renaming?.id === a.id ? (
                <form className="flex-1 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); if (renaming.name.trim()) rename.mutate({ id: a.id, name: renaming.name.trim() }) }}>
                  <input value={renaming.name} onChange={e => setRenaming({ ...renaming, name: e.target.value })} autoFocus maxLength={60} className={cn(inputCls, 'flex-1 w-auto min-w-[8rem]')} aria-label="Area name" />
                  <Btn type="submit" kind="main" busy={rename.isPending} disabled={!renaming.name.trim()}>Save</Btn>
                  <Btn onClick={() => setRenaming(null)}>Cancel</Btn>
                </form>
              ) : (
                <>
                  <span className="flex-1 min-w-[8rem] text-sm font-semibold">{a.name}</span>
                  <Btn onClick={() => { saveItems.reset(); setEditing(a) }} data-testid="stock-area-items"><ListChecks className="w-4 h-4" />{a.items.length ? count(a.items.length, 'item') : canManage ? 'Add items' : 'No items'}</Btn>
                  {canManage && <IconBtn icon={Pencil} label={'Rename ' + a.name} onClick={() => { rename.reset(); setRenaming({ id: a.id, name: a.name }) }} />}
                  {canManage && <ConfirmDelete onConfirm={() => remove.mutate(a.id)} label={'Delete ' + a.name} disabled={remove.isPending} />}
                </>
              )}
            </div>
          )} />
        )}
        {areas && !items.length && <p className="text-sm">No storage areas yet. Until there are, a count lists everything in one go.</p>}
        {canManage && (
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (name.trim()) add.mutate(name.trim()) }}>
            <input value={name} onChange={e => setName(e.target.value)} maxLength={60} aria-label="A new area" placeholder="e.g. Walk-in fridge" className={cn(inputCls, 'flex-1')} data-testid="stock-area-name" />
            <Btn type="submit" busy={add.isPending} disabled={!name.trim()} data-testid="stock-area-add"><Plus className="w-4 h-4" />Add area</Btn>
          </form>
        )}
        <ErrorNote error={error || add.error || rename.error || remove.error || order.error} />
      </div>
      {editing && (
        <ItemsEditor title={editing.name} subtitle="What is kept here" venueId={venueId} initial={editing.items.map(i => i.item_id)}
          canManage={canManage} saving={saveItems.isPending} error={saveItems.error}
          onSave={b => saveItems.mutate({ id: editing.id, item_ids: b.item_ids })} onClose={() => setEditing(null)} />
      )}
    </Section>
  )
}

/**
 * Key-item lists (wave 6, inventory.count-lists-rota): each the group's, counted at any venue,
 * or this venue's own (shown at this venue only). Saving one sends its venue too (whole save).
 */
function KeyLists({ venueId, venue, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: lists, isLoading, error } = useQuery({ queryKey: ['stock', 'key-lists', venueId], queryFn: () => api.get('/stock/key-lists?venue=' + venueId) })
  const [editing, setEditing] = useState(null)
  const done = () => { setEditing(null); qc.invalidateQueries({ queryKey: ['stock', 'key-lists'] }); qc.invalidateQueries({ queryKey: ['stock', 'settings'] }) }
  const save = useMutation({
    mutationFn: ({ own, ...b }) => {
      const body = { ...b, venue_id: own ? (editing.venue_id || venueId) : null }
      return editing.id ? api.put('/stock/key-lists/' + editing.id, body) : api.post('/stock/key-lists', body)
    },
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: id => api.delete('/stock/key-lists/' + id), onSuccess: done })
  const open = l => { save.reset(); remove.reset(); setEditing(l) }
  return (
    <Section title="Key-item lists" hint="A short list for a quick count: proteins, cheese, what goes missing. Items not on it keep their figures."
      actions={canManage && <Btn onClick={() => open({ id: null, name: '', items: [] })} data-testid="stock-list-new"><Plus className="w-4 h-4" />New list</Btn>}>
      <div className="space-y-2" data-testid="stock-key-lists">
        {isLoading ? <Spinner /> : lists?.length > 0 && (
          <div className="rounded-xl border bg-background divide-y overflow-hidden">
            {lists.map(l => (
              // kit-ok: a whole row that opens a list
              <button key={l.id} type="button" onClick={() => open(l)} data-testid="stock-list-row" data-list={l.name}
                className="w-full flex items-center gap-3 px-4 py-2 min-h-[56px] text-left text-sm hover:bg-muted touch-manipulation">
                <span className="flex-1 min-w-0"><span className="block font-semibold">{l.name}</span><span className="block text-[13px] text-muted-foreground">{count(l.items.length, 'item')}, {l.venue_id ? 'only at ' + l.venue_name : 'at every venue'}</span></span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        )}
        {lists && !lists.length && <p className="text-sm">No key-item lists yet. Make one for what you want to count between full counts.</p>}
        <ErrorNote error={error} />
      </div>
      {editing && (
        <ItemsEditor key={editing.id || 'new'} title={editing.id ? editing.name : 'New key-item list'} subtitle="Key items" venueId={venueId} initial={editing.items.map(i => i.item_id)}
          name={editing.name} own={editing.venue_id} ownLabel={'Only for ' + (editing.venue_name || venue || 'this venue')} canManage={canManage} saving={save.isPending || remove.isPending} error={save.error || remove.error}
          onSave={b => save.mutate(b)} onClose={() => setEditing(null)} onDelete={editing.id ? () => remove.mutate(editing.id) : null} deleteMessage="Counts taken from it stay. Count days that use it are taken off." />
      )}
    </Section>
  )
}

/** How counts are approved and taken, and refunds on other tills: the group's, saved whole. */
function CountingRules({ canManage }) {
  const api = useApi()
  const took = useTook()
  const { data, error } = useStockSettings()
  const saved = data && { second_person_approves: data.second_person_approves, blind_count: data.blind_count, refunds_return_stock: data.refunds_return_stock }
  const { value, dirty, set, sending } = useEdits(saved)
  const save = useMutation({ mutationFn: b => api.put('/stock/settings', b), onSuccess: kept => took(() => kept) })
  return (
    <Section title="Counting rules" hint="For every venue.">
      {!value ? (error ? <ErrorNote error={error} /> : <Spinner />) : (
        <div data-testid="stock-approval" className="space-y-3">
          <ReadOnlyFieldset disabled={!canManage} className="space-y-1">
            <Check checked={value.second_person_approves} onChange={v => set({ second_person_approves: v })} label="A second person approves" hint="Whoever approves a count must be someone who didn't count it or send it in. Approving needs Manage on Stock." />
            <Check checked={value.blind_count} onChange={v => set({ blind_count: v })} label="Blind counts" hint="What is expected stays hidden while counting, so people count what is there. It shows once the count is sent in." />
            <Check checked={value.refunds_return_stock} onChange={v => set({ refunds_return_stock: v })} label="Refunds on other tills give stock back" hint="Leave it off when the food was made and eaten anyway. Switched on, a refund on Loyverse or Square puts back what the dish used." />
          </ReadOnlyFieldset>
          {canManage && <SaveRow testid="stock-approval-save-row" dirty={dirty} mutation={save} onSave={() => save.mutate(value, sending(value))} label={<span data-testid="stock-approval-save">Save counting rules</span>} />}
        </div>
      )}
    </Section>
  )
}

const rotaOf = v => Object.fromEntries((v?.rota || []).map(r => [r.weekday, r.kind === 'key' ? r.key_list_id : 'full']))
/** The rota as the API takes it: [{ weekday, kind, key_list_id }]. */
const rotaBody = rota => Object.entries(rota).filter(([, v]) => v).map(([d, v]) => ({ weekday: Number(d), kind: v === 'full' ? 'full' : 'key', key_list_id: v === 'full' ? null : v }))

/** The venue's own settings are saved whole (rota and par_mode): each part sends the other as it is saved. */
function useVenueSettings(venueId) {
  const api = useApi()
  const took = useTook(['stock', 'settings'])
  const { data, error } = useStockSettings()
  const mine = data?.venues?.find(v => v.venue_id === venueId)
  const save = useMutation({ mutationFn: b => api.put(`/stock/venues/${venueId}/settings`, b), 
    onSuccess: kept => took(s => ({ venues: s.venues.map(v => (v.venue_id === kept.venue_id ? { ...v, ...kept } : v)) })) })
  return { mine, error, save }
}

/**
 * The venue's count rota (wave 6, inventory.count-lists-rota): any weekdays, each a full count or
 * a key-item list's (the group's or the venue's own). Home shows a count due on each, and chases
 * one nobody took until a count that covers it is sent in.
 */
function CountDays({ venueId, canManage }) {
  const api = useApi()
  const { mine, error, save } = useVenueSettings(venueId)
  const lists = useQuery({ queryKey: ['stock', 'key-lists', venueId], queryFn: () => api.get('/stock/key-lists?venue=' + venueId) })
  const { value, dirty, set, sending } = useEdits(mine && { rota: rotaOf(mine) })
  const day = (d, v) => { const { [d]: was, ...rest } = value.rota; set({ rota: v ? { ...rest, [d]: v } : rest }) }
  const options = [{ value: '', label: 'No count' }, { value: 'full', label: 'Full count' },
    ...(lists.data || []).map(l => ({ value: l.id, label: 'Key items: ' + l.name + (l.venue_id ? '' : ' (every venue)') }))]
  return (
    <Section title={'Count days' + (mine ? ' at ' + mine.name : '')} hint="On these days Home says a count is due. If nobody takes it, Home keeps asking until a count that covers it is sent in.">
      {!value ? (error ? <ErrorNote error={error} /> : <Spinner />) : (
        <div data-testid="stock-count-day" className="space-y-4">
          <ReadOnlyFieldset disabled={!canManage}>
            <div className="grid gap-3 sm:grid-cols-2" data-testid="stock-count-rota">
              {[1, 2, 3, 4, 5, 6, 0].map(d => (
                <Field key={d} label={WEEKDAYS[d]}>
                  <Pick value={value.rota[d] || ''} onChange={v => day(d, v)} label={WEEKDAYS[d]} options={options} className="w-full" data-testid="stock-count-weekday" data-day={d} />
                </Field>
              ))}
            </div>
          </ReadOnlyFieldset>
          <ErrorNote error={lists.error} />
          {canManage && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate({ rota: rotaBody(value.rota), par_mode: mine.par_mode ?? null }, sending(value))} label={<span data-testid="stock-count-day-save">Save count days</span>} />}
        </div>
      )}
    </Section>
  )
}

/** How the venue's order lists read their pars (phase 5): up to par, the par as it is, or up to par once counted. */
function Pars({ venueId, canManage }) {
  const { mine, error, save } = useVenueSettings(venueId)
  const { value, dirty, set, sending } = useEdits(mine && { par_mode: mine.par_mode ?? '' })
  return (
    <Section title={'Usual amounts on orders' + (mine ? ' at ' + mine.name : '')} hint="What Fill in the usual amounts asks for on an order. An item's usual amount is its par.">
      {!value ? (error ? <ErrorNote error={error} /> : <Spinner />) : (
        <div className="space-y-4">
          <ReadOnlyFieldset disabled={!canManage}>
            <Field label="It orders" hint={value.par_mode ? undefined : mine.counted ? 'Stock has been counted here, so now it is up to the usual amount.' : 'Nothing has been counted here yet, so for now it is the whole amount.'}>
              <Pick value={value.par_mode} onChange={v => set({ par_mode: v })} label="What Fill in the usual amounts orders" data-testid="stock-par-mode" className="w-full sm:w-auto" options={[
                { value: '', label: 'Up to the usual amount once stock is counted here, the whole of it before that' },
                { value: 'up_to', label: 'Up to the usual amount: less what is on hand and on order' },
                { value: 'order', label: 'The whole usual amount, whatever is on the shelf' },
              ]} />
            </Field>
          </ReadOnlyFieldset>
          {canManage && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate({ rota: rotaBody(rotaOf(mine)), par_mode: value.par_mode || null }, sending(value))} label={<span data-testid="stock-par-mode-save">Save what it orders</span>} />}
        </div>
      )}
    </Section>
  )
}

const KINDS = WASTE_KIND_KEYS.map(k => ({ value: k, label: WASTE_KINDS[k].label }))

function ReasonEditor({ reason, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [r, setR] = useState(reason)
  const dirty = r.name !== reason.name || r.kind !== reason.kind || r.is_active !== reason.is_active
  const save = useMutation({
    mutationFn: () => api.put('/stock/waste-reasons/' + r.id, { name: r.name.trim(), kind: r.kind, is_active: r.is_active }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['stock'] }); onClose() },
  })
  return (
    <Modal title={'Change ' + reason.name} onClose={onClose} dirty={dirty} saving={save.isPending}
      footer={<><Btn kind="main" busy={save.isPending} disabled={!dirty || !r.name.trim()} onClick={() => save.mutate()} data-testid="waste-reason-save">Save changes</Btn><Btn onClick={onClose}>Cancel</Btn></>}>
      <Field label="Reason"><input value={r.name} onChange={e => setR({ ...r, name: e.target.value })} maxLength={60} className={inputCls} /></Field>
      <Field label="Kind" group hint={WASTE_KINDS[r.kind].hint}><Segmented value={r.kind} onChange={v => setR({ ...r, kind: v })} options={KINDS} label="Kind" /></Field>
      <Check checked={r.is_active} onChange={v => setR({ ...r, is_active: v })} label="Offered when someone logs waste" hint={reason.used > 0 ? 'It is on ' + count(reason.used, 'entry', 'entries') + ', so it can\'t be deleted. Switch it off to stop offering it.' : undefined} />
      <ErrorNote error={save.error} />
    </Modal>
  )
}

/**
 * The group's waste reasons (phase 4b), each of WRAP's three kinds, dragged
 * into the order the waste form lists them (saved as it is dropped). A reason
 * already on logged waste is switched off, never deleted.
 */
function WasteReasons({ canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: reasons, isLoading, error } = useQuery({ queryKey: ['stock', 'waste-reasons'], queryFn: () => api.get('/stock/waste-reasons') })
  const [name, setName] = useState('')
  const [kind, setKind] = useState('preparation')
  const [editing, setEditing] = useState(null)
  const done = () => qc.invalidateQueries({ queryKey: ['stock'] })
  const add = useMutation({ mutationFn: b => api.post('/stock/waste-reasons', b), onSuccess: (_, b) => { setName(x => (x.trim() === b.name ? '' : x)); done() } })
  const remove = useMutation({ mutationFn: id => api.delete('/stock/waste-reasons/' + id), onSuccess: done })
  const order = useMutation({ mutationFn: ids => api.put('/stock/waste-reasons/order', { ids }), onSettled: done })
  // A reason typed and not added: leaving asks.
  useUnsavedWork(!!name.trim() && !add.isPending)
  const items = useMemo(() => reasons || [], [reasons])
  return (
    <Section title="Waste reasons" hint="For every venue, in the order the waste form shows them. Spoilage is gone off or out of date, preparation is lost in the kitchen, plate is what guests leave or send back.">
      <div className="space-y-3" data-testid="waste-reasons-card">
        {isLoading ? <Spinner /> : items.length > 0 && (
          <SortableRows items={items} locked={!canManage} onReorder={ids => order.mutate(ids)} renderItem={r => (
            <div className="flex flex-wrap items-center gap-2 min-h-[48px]" data-testid="waste-reason-row" data-reason={r.name}>
              <span className={cn('flex-1 min-w-[8rem] text-sm font-semibold', !r.is_active && 'text-muted-foreground')}>{r.name}
                {r.used > 0 && <span className="block text-[13px] font-normal text-muted-foreground">On {count(r.used, 'entry', 'entries')}</span>}
              </span>
              {!r.is_active && <Chip testid="waste-reason-off">Switched off</Chip>}
              <KindBadge kind={r.kind} />
              {canManage && <IconBtn icon={Pencil} label={'Change ' + r.name} onClick={() => setEditing(r)} />}
              {canManage && (r.used ? <span className="w-12" aria-hidden="true" /> : <ConfirmDelete onConfirm={() => remove.mutate(r.id)} label={'Delete ' + r.name} disabled={remove.isPending} />)}
            </div>
          )} />
        )}
        {canManage && (
          <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (name.trim()) add.mutate({ name: name.trim(), kind }) }}>
            <input value={name} onChange={e => setName(e.target.value)} maxLength={60} aria-label="A new reason" placeholder="e.g. Fridge failed" className={cn(inputCls, 'flex-1 w-auto min-w-[12rem]')} data-testid="waste-reason-name" />
            <Pick value={kind} onChange={setKind} label="Kind" options={KINDS} data-testid="waste-reason-kind" />
            <Btn type="submit" busy={add.isPending} disabled={!name.trim()} data-testid="waste-reason-add"><Plus className="w-4 h-4" />Add reason</Btn>
          </form>
        )}
        <ErrorNote error={error || add.error || remove.error || order.error} />
      </div>
      {editing && <ReasonEditor key={editing.id} reason={editing} onClose={() => setEditing(null)} />}
    </Section>
  )
}

/** The variance band (phase 6a): when a venue's period, and an item in it, is flagged. Saved on its own. */
function VarianceBand({ canManage }) {
  const api = useApi()
  const took = useTook()
  const { data, error } = useStockSettings()
  const { value, dirty, set, sending } = useEdits(data?.variance)
  const save = useMutation({
    mutationFn: v => api.put('/stock/variance-settings', { band_pct: Number(v.band_pct), item_pct: Number(v.item_pct), item_pounds: Number(v.item_pounds) }),
    onSuccess: kept => took(() => ({ variance: kept })),
  })
  const bad = value && ['band_pct', 'item_pct', 'item_pounds'].some(k => value[k] == null || !Number.isFinite(Number(value[k])) || Number(value[k]) < 0)
  const box = (key, label) => <NumInput value={value[key]} onChange={v => set({ [key]: v })} className="w-20 text-center" aria-label={label} data-testid={'variance-band-' + key} />
  return (
    <Section title="When the Variance tab flags something" hint="For every venue.">
      {!value ? (error ? <ErrorNote error={error} /> : <Spinner />) : (
        <div data-testid="stock-variance-band" className="space-y-4 text-sm">
          <ReadOnlyFieldset disabled={!canManage} className="space-y-3">
            <p className="flex flex-wrap items-center gap-2">Flag a venue when more than {box('band_pct', 'Percent of sales')} % of its food and drink sales can&apos;t be explained.</p>
            <p className="flex flex-wrap items-center gap-2">Flag an item when more than {box('item_pct', 'Percent of what sales took')} % of what sales took, and more than £ {box('item_pounds', 'Pounds')}, can&apos;t be explained.</p>
          </ReadOnlyFieldset>
          <p className="text-[13px] text-muted-foreground">An item has to be over both, missing or over. Most groups start at 1%, 3% and £50.</p>
          {canManage && <SaveRow dirty={!!dirty} mutation={save} disabled={!!bad} refused={bad ? <span className="text-amber-800">Fill in every number first.</span> : null} onSave={() => save.mutate(value, sending(value))} label={<span data-testid="variance-band-save">Save limits</span>} />}
        </div>
      )}
    </Section>
  )
}

// The suggested order's buffer (inventory phase 9a, migration 319): a share of the forecast added on top
// before what is on hand and on order is taken off. Saved on its own (PUT /api/stock/forecast-settings).
function Buffer({ canManage }) {
  const api = useApi()
  const took = useTook()
  const { data, error } = useStockSettings()
  const { value, dirty, set, sending } = useEdits(data?.buffer_pct == null ? null : { buffer_pct: Number(data.buffer_pct) })
  const save = useMutation({ mutationFn: v => api.put('/stock/forecast-settings', { buffer_pct: Number(v.buffer_pct) }), onSuccess: kept => took(() => kept) })
  const problem = value ? bufferProblem(value.buffer_pct) : null
  return (
    <Section title="Suggested orders" hint="For every venue.">
      {!value ? (error ? <ErrorNote error={error} /> : <Spinner />) : (
        <div data-testid="stock-buffer" className="space-y-4 text-sm">
          <ReadOnlyFieldset disabled={!canManage}>
            <p className="flex flex-wrap items-center gap-2">Order <NumInput value={value.buffer_pct} onChange={v => set({ buffer_pct: v })} className="w-20 text-center" aria-label="Percent more than the forecast" data-testid="stock-buffer-pct" /> % more than sales are forecast to use, to be safe.</p>
          </ReadOnlyFieldset>
          <p className="text-[13px] text-muted-foreground">Suggest on an order adds it to the forecast up to the delivery after next, then takes off what is on hand and on order. It is 10% unless you change it.</p>
          {canManage && <SaveRow dirty={dirty} mutation={save} disabled={!!problem} refused={problem ? <span className="text-amber-800">{problem}.</span> : null} onSave={() => save.mutate(value, sending(value))} label={<span data-testid="stock-buffer-save">Save the extra</span>} />}
        </div>
      )}
    </Section>
  )
}

export default function StockSettings({ venueId, canManage }) {
  const [params] = useSearchParams()
  const [part, setPart] = useState(PARTS.some(p => p.value === params.get('part')) ? params.get('part') : 'areas')
  const leave = useLeaveQuestion()
  const { data } = useStockSettings()
  const venue = data?.venues?.find(v => v.venue_id === venueId)?.name
  return (
    <div className="space-y-4" data-testid="stock-settings">
      <StockHead says={'How stock is kept and counted' + (venue ? ' at ' + venue : '') + ', and the rules every venue shares.'} />
      <Segmented value={part} options={PARTS} label="Settings" testid="stock-settings-parts" onChange={v => { if (v !== part) leave(() => setPart(v)) }} />
      {part === 'areas' && <Areas venueId={venueId} venue={venue} canManage={canManage} />}
      {part === 'lists' && <KeyLists venueId={venueId} venue={venue} canManage={canManage} />}
      {part === 'days' && <CountDays venueId={venueId} canManage={canManage} />}
      {part === 'rules' && <CountingRules canManage={canManage} />}
      {part === 'reasons' && <WasteReasons canManage={canManage} />}
      {part === 'keeps' && <KeepsSettings venueId={venueId} canManage={canManage} />}
      {part === 'levels' && <PrepLevelsSettings key={venueId} venueId={venueId} venue={venue} many={(data?.venues?.length || 0) > 1} canManage={canManage} />}
      {part === 'limits' && <><VarianceBand canManage={canManage} /><Pars venueId={venueId} canManage={canManage} /><Buffer canManage={canManage} /></>}
      {part === 'kitchen' && <KitchenSetup venueId={venueId} venue={venue} canManage={canManage} />}
    </div>
  )
}
