// src/pages/OrderLists.jsx
//
// Order lists (/purchasing/lists, purchasing_setup): what a venue orders from,
// e.g. "Daily fresh" or "Weekly dry goods". The lists are on the left, in the
// order staff see them (drag), the open one beside them (?list=<id>; with none
// asked for, the first): its items by category, in the order they are on the
// order form (drag within a category), and the usual amount of each at each
// venue ("par" in the code), typed in packs and kept in the item's base unit.
// A list can mix suppliers: each item is ordered at its chosen price and the
// order is split by supplier when it is placed. Its name, venues and note, and
// copying or deleting it, are behind Name and venues. Words: itemWords.js. API:
// routes/purchasing.js (lists).

import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check as Tick, ClipboardList, Plus, Search, Settings2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useVenues } from '@/components/staff/shared'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { inRole } from '@/components/InRole'
import {
  Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, IconBtn, Modal, PageHeader, Pick, SaveRow, SortableRows, ViewOnly, inputCls, pickedCls,
} from '@/components/kit'
import { NumInput, useCategories, usePurchasingMeta } from '@/components/purchasing/shared'
import { Spinner, useEdits } from '@/components/purchasing/items/parts'
import { itemLine, listLine, listsSays, packWords, perWords, sellers } from '@/components/purchasing/itemWords'

// Side by side, the amounts of this many venues fit beside an item's name.
const VENUES_ABREAST = 2

function OrderLists() {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('purchasing_setup')
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const asked = params.get('list')
  const setOpen = id => setParams(id ? { list: id } : {}, { replace: true })
  const [creating, setCreating] = useState(false)
  const [failed, setFailed] = useState(0)   // a drop that wasn't kept: the lists go back to how they are
  const { data: meta } = usePurchasingMeta()
  const { data: lists, isLoading, error } = useQuery({ queryKey: ['order-lists'], queryFn: () => api.get('/purchasing/lists') })
  const { data: venues = [] } = useVenues()
  const canEdit = !!meta?.can_setup
  const reorder = useMutation({
    mutationFn: ids => api.patch('/purchasing/lists/reorder', { ids }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['order-lists'] }), onError: () => setFailed(n => n + 1),
  })
  const venueNames = l => venues.filter(v => l.venue_ids.includes(v.id)).map(v => v.name)
  // With none in the address the first one is open, and stays the open one when another is dragged to the top.
  const opened = useRef(null)
  if (asked) opened.current = asked
  else if (lists?.length && !lists.some(l => l.id === opened.current)) opened.current = lists[0].id
  const openId = asked || opened.current
  // On a phone the open one isn't on the page until it is tapped: only the address says it is.
  const go = id => { if (id === openId) { if (id !== asked) setOpen(id) } else leave(() => setOpen(id)) }
  const nothing = !!lists && !lists.length
  const add = canEdit && <Btn kind="main" onClick={() => leave(() => setCreating(true))} data-testid="list-new"><Plus className="w-4 h-4" />New list</Btn>
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Order lists" says={listsSays(lists) || ' '}>
        <ViewOnly perm={perm} />
        {!nothing && add}
      </PageHeader>
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-6xl space-y-4">
          <ErrorNote error={error || reorder.error} />
          {isLoading && <Spinner />}
          {nothing && (
            <EmptyPage icon={ClipboardList} title="No order lists yet" text="A list is what a venue orders from: your items, from any supplier, with the usual amount of each. Make one for every day and one for the dry store, for example.">
              {add}
            </EmptyPage>
          )}
          {lists?.length > 0 && (
            <div className="grid md:grid-cols-[15rem_minmax(0,1fr)] lg:grid-cols-[17rem_minmax(0,1fr)] gap-4 items-start">
              <div className={cn(asked && 'hidden md:block')} data-testid="lists">
                <SortableRows key={failed} items={lists} locked={!canEdit} onReorder={ids => reorder.mutate(ids)} renderItem={l => (
                  // kit-ok: a whole row that opens a list
                  <button type="button" onClick={() => go(l.id)} aria-current={openId === l.id || undefined} data-testid="list-row"
                    className={cn('w-full text-left rounded-lg px-3 py-2 min-h-[56px] touch-manipulation', openId === l.id ? 'bg-foreground text-background' : 'hover:bg-muted')}>
                    <span className="block text-sm font-semibold break-words">{l.name}</span>
                    <span className={cn('block text-[13px]', openId === l.id ? 'opacity-80' : 'text-muted-foreground')}>{l.is_active ? listLine(l, venueNames(l)) : 'Switched off'}</span>
                  </button>
                )} />
              </div>
              <div className={cn('min-w-0', !asked && 'hidden md:block')}>
                <Btn kind="quiet" className="md:hidden mb-2" onClick={() => leave(() => setOpen(null))}><ArrowLeft className="w-4 h-4" />All lists</Btn>
                <OpenList key={openId} listId={openId} venues={venues} venueNames={venueNames} canEdit={canEdit} onOpen={setOpen} />
              </div>
            </div>
          )}
        </div>
      </div>
      {creating && <NewList venues={venues} onClose={() => setCreating(false)} onCreated={id => { setCreating(false); setOpen(id) }} />}
    </div>
  )
}

export default inRole('purchasing_setup', 'Order lists', OrderLists)

/** Which venues: each a button that stays pressed. */
function VenuePicks({ venues, value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2">
      {venues.map(v => {
        const on = value.includes(v.id)
        return (
          <Btn key={v.id} aria-pressed={on} onClick={() => onChange(on ? value.filter(x => x !== v.id) : [...value, v.id])} className={cn(on && pickedCls)}>
            {on && <Tick className="w-4 h-4" />}{v.name}
          </Btn>
        )
      })}
    </div>
  )
}

function NewList({ venues, onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState(null)
  const venueIds = picked ?? (venues.length === 1 ? [venues[0].id] : [])
  const create = useMutation({
    mutationFn: () => api.post('/purchasing/lists', { name: name.trim(), venue_ids: venueIds }),
    onSuccess: l => { qc.setQueryData(['order-list', l.id], l); qc.invalidateQueries({ queryKey: ['order-lists'] }) },
  })
  return (
    <Modal title="New order list" onClose={onClose} dirty={!!name.trim() || !!picked} testid="list-new-window"
      footer={<>
        <Btn kind="main" disabled={!name.trim()} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: l => onCreated(l.id) })}>Make the list</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {create.error && <div className="basis-full"><ErrorNote error={create.error} /></div>}
      </>}>
      <Field label="Name" hint="Daily fresh, Weekly dry goods or Drinks, for example."><input className={inputCls} value={name} onChange={e => setName(e.target.value)} maxLength={200} /></Field>
      <Field label="Venues that order from it" group><VenuePicks venues={venues} value={venueIds} onChange={setPicked} /></Field>
      <p className="text-sm text-muted-foreground">Its items come next.</p>
    </Modal>
  )
}

/** Items by category, in the order they come on the order form. */
function groupItems(items, categories) {
  const sortOf = new Map(categories.map(c => [c.id, c.sort_order]))
  const groups = new Map()
  for (const it of items) {
    const key = it.category_id || 'none'
    if (!groups.has(key)) groups.set(key, { key, name: it.category_name || 'No category', sort: it.category_id ? (sortOf.get(it.category_id) ?? 9998) : 9999, items: [] })
    groups.get(key).items.push({ ...it, id: it.item_id })
  }
  return [...groups.values()].sort((a, b) => a.sort - b.sort)
}

const parKey = (itemId, venueId) => itemId + '|' + venueId

function OpenList({ listId, venues, venueNames, canEdit, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: list, isLoading, error } = useQuery({ queryKey: ['order-list', listId], queryFn: () => api.get(`/purchasing/lists/${listId}`) })
  const { data: categories = [] } = useCategories()
  const [win, setWin] = useState(null)      // 'add' | 'settings'
  const [failed, setFailed] = useState(0)
  const [showing, setShowing] = useState(null)
  const latest = useRef(0)
  const refresh = saved => {
    if (saved?.id) qc.setQueryData(['order-list', saved.id], saved)
    qc.invalidateQueries({ queryKey: ['order-lists'] })
  }
  // The whole list goes each time, so a change is drawn (and built on) at once: a second one made
  // while the first is on its way holds both, and only the last answer is taken.
  const setItems = useMutation({
    mutationFn: ({ ids }) => api.put(`/purchasing/lists/${listId}/items`, { item_ids: ids }),
    scope: { id: 'order-list-items-' + listId },
    onMutate: ({ ids }) => {
      const n = ++latest.current
      qc.setQueryData(['order-list', listId], old => {
        const by = new Map(old.items.map(i => [i.item_id, i]))
        return { ...old, items: ids.map(id => by.get(id)).filter(Boolean) }
      })
      return { n }
    },
    onSuccess: (saved, _, { n }) => { if (n === latest.current) refresh(saved) },
    onError: () => { setFailed(x => x + 1); qc.invalidateQueries({ queryKey: ['order-list', listId] }) },
  })
  // The usual amounts, changed here and not saved yet: { 'item|venue': base units }.
  const stored = useMemo(() => Object.fromEntries((list?.items || []).flatMap(i => Object.entries(i.pars || {}).map(([v, n]) => [parKey(i.item_id, v), n]))), [list])
  const { f: pars, set: setPar, changed, settle } = useEdits(stored)
  const onIt = new Set((list?.items || []).map(i => i.item_id))
  const waiting = changed.filter(k => onIt.has(k.split('|')[0]))
  const savePars = useMutation({
    mutationFn: sent => api.put(`/purchasing/lists/${listId}/pars`, {
      pars: Object.entries(sent).map(([k, n]) => ({ item_id: k.split('|')[0], venue_id: k.split('|')[1], par_base: n ?? null })),
    }),
    onSuccess: (saved, sent) => { refresh(saved); settle(sent) },
  })
  const groups = useMemo(() => groupItems(list?.items || [], categories), [list, categories])
  if (isLoading || !list) {
    return error ? <ErrorNote error={error.status === 404 ? 'This list isn\'t here any more. Open another one.' : error} /> : <Spinner />
  }
  const its = venues.filter(v => list.venue_ids.includes(v.id))
  const shown = its.length <= VENUES_ABREAST ? its : [its.find(v => v.id === showing) || its[0]]
  const ids = list.items.map(i => i.item_id)
  const drop = (g, moved) => setItems.mutate({ ids: groups.flatMap(x => (x.key === g.key ? moved : x.items.map(i => i.item_id))) })
  return (
    <div className="space-y-4" data-testid="open-list">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[12rem]">
          <h2 className="text-lg font-extrabold break-words">{list.name}</h2>
          <p className="text-sm text-muted-foreground">{listLine(list, venueNames(list))}.</p>
        </div>
        {!list.is_active && <Chip className="self-center">Switched off</Chip>}
        <Btn onClick={() => setWin('settings')} data-testid="list-settings"><Settings2 className="w-4 h-4" />Name and venues</Btn>
        {canEdit && list.items.length > 0 && <Btn onClick={() => setWin('add')} data-testid="list-add"><Plus className="w-4 h-4" />Add items</Btn>}
      </div>
      {list.notes && <p className="text-sm">Note for staff: {list.notes}</p>}
      <ErrorNote error={setItems.error} />
      {!list.items.length ? (
        <EmptyPage title="Nothing on this list yet" text="Pick the items this list is for. They can come from any supplier.">
          {canEdit && <Btn onClick={() => setWin('add')} data-testid="list-add"><Plus className="w-4 h-4" />Add items</Btn>}
        </EmptyPage>
      ) : (
        <>
          {its.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm flex-1 min-w-[14rem]">The usual amount of each, in packs. On an order, one tap fills them in.</p>
              {its.length > VENUES_ABREAST && <Pick value={shown[0].id} onChange={setShowing} label="The usual amounts of" options={its.map(v => ({ value: v.id, label: v.name }))} data-testid="list-venue" />}
            </div>
          ) : <p className="text-sm text-amber-800">No venue orders from this list yet. Pick them under Name and venues.</p>}
          {groups.map((g, n) => (
            <section key={g.key} className="space-y-1.5">
              <div className="flex items-end gap-2 pr-2">
                <h3 className="flex-1 text-sm font-semibold">{g.name}</h3>
                {(n === 0 || shown.length > 1) && shown.map(v => <span key={v.id} className="w-36 text-[13px] font-medium text-muted-foreground break-words">{v.name}</span>)}
                {canEdit && <span className="w-12" />}
              </div>
              <SortableRows key={failed} items={g.items} locked={!canEdit} onReorder={moved => drop(g, moved)} renderItem={it => (
                <ItemRow it={it} venues={shown} pars={pars} canEdit={canEdit} onPar={(vid, base) => setPar(parKey(it.item_id, vid), base)}
                  onRemove={() => setItems.mutate({ ids: ids.filter(x => x !== it.item_id) })} />
              )} />
            </section>
          ))}
          {canEdit && its.length > 0 && (
            <div className="sticky -bottom-10 -mx-1 px-1 py-3 bg-background border-t">
              <SaveRow dirty={waiting.length > 0} mutation={savePars} onSave={() => savePars.mutate(Object.fromEntries(waiting.map(k => [k, pars[k]])))} label="Save the amounts" testid="list-pars-save" />
            </div>
          )}
        </>
      )}
      {win === 'add' && (
        <AddItems list={list} onClose={() => setWin(null)}
          onAdd={more => setItems.mutateAsync({ ids: [...ids, ...more] })} />
      )}
      {win === 'settings' && <ListSettings list={list} venues={venues} canEdit={canEdit} onSaved={refresh} onClose={() => setWin(null)} onOpen={onOpen} />}
    </div>
  )
}

function ItemRow({ it, venues, pars, canEdit, onPar, onRemove }) {
  const q = it.quote
  const pb = q?.pack_base_qty
  return (
    <div className="flex flex-wrap items-center gap-2 py-0.5" data-testid="list-item" data-item={it.name}>
      <div className="flex-1 min-w-[9rem]">
        <p className="text-sm font-semibold break-words">{it.name}{!it.is_active && <Chip className="ml-2">Switched off</Chip>}</p>
        <p className="text-[13px] text-muted-foreground">{q ? q.supplier_name + ', ' + packWords(q) : <span className="text-amber-800">No price yet</span>}</p>
      </div>
      {venues.map(v => {
        const base = pars[parKey(it.item_id, v.id)]
        const packs = base == null ? null : pb ? Math.round((base / pb) * 1000) / 1000 : base
        return (
          <span key={v.id} className="w-36 flex items-center gap-2">
            <NumInput value={packs} disabled={!canEdit} className="w-20" placeholder="None" aria-label={`Usual amount of ${it.name} at ${v.name}`}
              onChange={n => onPar(v.id, n == null ? null : pb ? Math.round(n * pb * 10000) / 10000 : n)} />
            <span className="text-[13px] text-muted-foreground">{pb ? (packs === 1 ? 'pack' : 'packs') : it.base_unit}</span>
          </span>
        )
      })}
      {canEdit && <ConfirmDelete label={'Take ' + it.name + ' off the list'} confirmLabel="Yes, take it off" onConfirm={onRemove} />}
    </div>
  )
}

function AddItems({ list, onClose, onAdd }) {
  const api = useApi()
  const { data: items, error } = useQuery({ queryKey: ['inv-items'], queryFn: () => api.get('/inventory/items') })
  const { data: categories = [] } = useCategories()
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [picked, setPicked] = useState([])
  const add = useMutation({ mutationFn: () => onAdd(picked) })
  const onList = new Set(list.items.map(i => i.item_id))
  const q = search.trim().toLowerCase()
  const free = (items || []).filter(i => i.is_active && !onList.has(i.id))
  const rows = free.filter(i => (!categoryId || i.category_id === categoryId)
    && (!q || i.name.toLowerCase().includes(q) || (i.code || '').toLowerCase().includes(q) || i.quotes.some(x => (x.supplier_code || '').toLowerCase().includes(q))))
  const all = rows.length > 0 && rows.every(r => picked.includes(r.id))
  const toggle = id => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]))
  return (
    <Modal title={'Add items to ' + list.name} onClose={onClose} dirty={picked.length > 0} testid="list-add-window"
      footer={<>
        <Btn kind="main" disabled={!picked.length} busy={add.isPending} onClick={() => add.mutate(undefined, { onSuccess: onClose })} data-testid="list-add-go">{picked.length ? 'Add ' + picked.length + (picked.length === 1 ? ' item' : ' items') : 'Add items'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {add.error && <div className="basis-full"><ErrorNote error={add.error} /></div>}
      </>}>
      <ErrorNote error={error} />
      {!items ? !error && <Spinner /> : !free.length ? (
        <p className="text-sm">Every item in use is on this list. <Link to="/inventory?item=new" className="font-medium underline">Add a new one</Link> on Items and prices.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[12rem]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input type="search" className={cn(inputCls, 'pl-9 pr-12 [&::-webkit-search-cancel-button]:hidden')} value={search} onChange={e => setSearch(e.target.value)} placeholder="Find by name or code" aria-label="Find an item" />
              {search && <IconBtn icon={X} label="Clear" onClick={() => setSearch('')} className="absolute right-0 top-1/2 -translate-y-1/2" />}
            </div>
            <Pick value={categoryId} onChange={setCategoryId} label="Category" options={[{ value: '', label: 'Every category' }, ...categories.map(c => ({ value: c.id, label: c.name }))]} />
          </div>
          {!rows.length ? <p className="text-sm text-muted-foreground">No item matches.</p> : (
            <>
              <Btn kind="quiet" className="-ml-3" onClick={() => setPicked(p => (all ? p.filter(id => !rows.some(r => r.id === id)) : [...new Set([...p, ...rows.map(r => r.id)])]))}>
                {all ? 'Clear the ones shown' : 'Pick all ' + rows.length + ' shown'}
              </Btn>
              <div className="rounded-xl border divide-y">
                {rows.map(i => {
                  const s = sellers(i).pick
                  return (
                    <Check key={i.id} checked={picked.includes(i.id)} onChange={() => toggle(i.id)} label={i.name} className="px-4"
                      hint={itemLine({ ...i, list_count: 0 }) + '. ' + (s ? s.supplier_name + ', ' + packWords(s) + ', ' + perWords(s.price, s.pack_base_qty, i.base_unit) + '.' : 'No price yet.')} />
                  )
                })}
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  )
}

/** A list's name, venues, note and switch; copying and deleting it. */
function ListSettings({ list, venues, canEdit, onSaved, onClose, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const stored = { name: list.name, notes: list.notes || '', is_active: list.is_active, venue_ids: list.venue_ids }
  const { f, set, changed, dirty, settle } = useEdits(stored)
  const save = useMutation({
    mutationFn: async sent => {
      let saved = await api.patch(`/purchasing/lists/${list.id}`, { name: sent.name.trim(), notes: sent.notes, is_active: sent.is_active })
      if (changed.includes('venue_ids')) saved = await api.put(`/purchasing/lists/${list.id}/venues`, { venue_ids: sent.venue_ids })
      return saved
    },
    onSuccess: (saved, sent) => { onSaved(saved); settle(sent) },
  })
  const copy = useMutation({ mutationFn: () => api.post(`/purchasing/lists/${list.id}/duplicate`), onSuccess: onSaved })
  const del = useMutation({
    mutationFn: () => api.delete(`/purchasing/lists/${list.id}`),
    // Gone from the page at once: the next one opens, not this one again until the lists are read.
    onSuccess: () => {
      qc.setQueryData(['order-lists'], was => was?.filter(l => l.id !== list.id))
      qc.invalidateQueries({ queryKey: ['order-lists'] })
    },
  })
  const busy = copy.isPending || del.isPending
  return (
    <Modal title={list.name} onClose={onClose} dirty={canEdit && dirty} testid="list-settings-window">
      <Field label="Name" error={!f.name.trim() ? 'Give it a name.' : null}><input className={inputCls} value={f.name} disabled={!canEdit} onChange={e => set('name', e.target.value)} maxLength={200} /></Field>
      <Field label="Venues that order from it" group>
        {canEdit ? <VenuePicks venues={venues} value={f.venue_ids} onChange={v => set('venue_ids', v)} />
          : <p className="text-sm">{venues.filter(v => f.venue_ids.includes(v.id)).map(v => v.name).join(', ') || 'None yet'}</p>}
      </Field>
      <Field label="Note for staff" hint="Shown at the top of the order."><textarea rows={2} className={cn(inputCls, 'h-auto py-2')} value={f.notes} disabled={!canEdit} onChange={e => set('notes', e.target.value)} /></Field>
      <Check checked={f.is_active} disabled={!canEdit} onChange={v => set('is_active', v)} label="In use" hint="Off: nobody can start an order from it. Its items and amounts stay." />
      {canEdit && (
        <>
          <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(f)} disabled={!f.name.trim()} label="Save changes" testid="list-details-save" />
          <div className="pt-4 border-t flex flex-wrap items-center gap-2">
            {/* The copy opens in its place: amounts typed on this list and not saved ask first. */}
            <Btn onClick={() => leave(() => copy.mutate(undefined, { onSuccess: l => { onClose(); onOpen(l.id) } }))} busy={copy.isPending} disabled={busy} data-testid="list-copy">Copy this list</Btn>
            <span className="flex-1" />
            <ConfirmDelete text="Delete this list" label="Delete list" confirmLabel="Yes, delete it" message="Its usual amounts go with it. Orders already made stay." disabled={busy} onConfirm={() => del.mutate(undefined, { onSuccess: () => { onClose(); onOpen(null) } })} />
          </div>
          <ErrorNote error={copy.error || del.error} />
        </>
      )}
    </Modal>
  )
}
