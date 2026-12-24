// src/components/stock/WasteForm.jsx
//
// Logging waste (inventory phase 4b, docs/INVENTORY.md 6.3) in three steps:
// what (an inventory item, a prep batch or a menu dish; what was wasted lately
// is there to tap), how much, and why (the group's reasons in WRAP's three
// kinds), then a note and a photo for who wants them (the Office app's camera
// where it has one: photoCapture()). Before it is saved the API says what it
// takes off stock (POST .../waste/preview: a batch or a dish broken into its
// items by its recipe, the value with Costing view, and what it couldn't break
// in); Log waste saves it (Stock use). Used by the Stock page's Waste tab and
// the phone's waste page (MobileStockWaste); loaded with them, on demand.
//
//   WasteForm({ venueId, phone, onSaved })
//   useWastePickers(venueId)   GET /api/stock/venues/:id/waste/pickers

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, Check, Pencil, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, ErrorNote, Field, IconBtn, Note, Pick, SaveError, Segmented, inputCls, pickedCls, useSaveKey } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { photoCapture } from '@/lib/officeApp'
import { ItemFinder, QtyUnit, Spinner, lookAgain, matchItem, pounds, qty, useWasteDay } from '@/components/stock/shared'
import { names, wasteAmount } from '@/components/stock/stockWords'
import { WASTE_KINDS, WASTE_KIND_KEYS } from '@shared/stock.js'

export { KindBadge } from '@/components/stock/shared'

export function useWastePickers(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['stock', venueId, 'waste-pickers'], queryFn: () => api.get(`/stock/venues/${venueId}/waste/pickers`),
    enabled: !!venueId, staleTime: 60_000,
  })
}

const WHAT = [
  { value: 'item', label: 'An item' },
  { value: 'recipe', label: 'A prep batch' },
  { value: 'dish', label: 'A dish' },
]
const ASKS = { item: 'What was it?', recipe: 'Which prep batch?', dish: 'Which dish?' }
// What each kind means, in few words, beside its reasons.
const KIND_WORDS = { spoilage: 'gone off or out of date', preparation: 'lost in the kitchen', plate: 'left or sent back by guests' }
const byName = (x, q) => x.name.toLowerCase().includes(q.trim().toLowerCase())
const dishPlace = d => [d.menu, d.section].filter(Boolean).join(', ')

/** The list a thing is picked from, by what it is. */
function choicesOf(p, what) {
  if (!p) return []
  if (what === 'item') return p.items
  if (what === 'recipe') return p.recipes
  return p.dishes
}

/** What was wasted most in the last seven days (the summary the tab shows), to tap with nothing typed. */
function useLately(venueId, what, choices) {
  const api = useApi()
  const by = what === 'dish' ? 'dish' : 'item'
  const { data } = useQuery({
    queryKey: ['stock', venueId, 'waste-summary', by, ''],
    queryFn: () => api.get(`/stock/venues/${venueId}/waste/summary?by=${by}`),
    enabled: !!venueId && what !== 'recipe', staleTime: 60_000,
  })
  return useMemo(() => {
    const of = new Map(choices.map(x => [x.id, x]))
    return [...(data?.rows || [])].sort((a, b) => b.entries - a.entries).map(r => of.get(r.key)).filter(Boolean).slice(0, 6)
  }, [data, choices])
}

/** A dish's choices as tap-to-pick chips (wave 6, inventory.waste-options): what was on the plate. */
function OptionChips({ dish, value, onChange, testid = 'waste-options' }) {
  if (!dish?.choices?.length) return null
  const on = new Set(value)
  return (
    <div className="space-y-2" data-testid={testid}>
      {dish.choices.map(c => (
        <div key={c.key}>
          <p className="text-[13px] text-muted-foreground mb-1">{c.name}</p>
          <div className="flex flex-wrap gap-2">
            {c.options.map(o => (
              <Btn key={o.id} aria-pressed={on.has(o.id)} data-testid="waste-option" className={cn(on.has(o.id) && pickedCls)}
                onClick={() => onChange(on.has(o.id) ? value.filter(x => x !== o.id) : [...value, o.id])}>
                {o.label}
              </Btn>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The dishes that were in a meal deal, each with its own options (wave 6). */
function DealDishes({ dishes, picks, onChange }) {
  const plain = useMemo(() => dishes.filter(d => !d.deal), [dishes])
  return (
    <div className="space-y-2" data-testid="waste-deal-dishes">
      {picks.map((pk, n) => {
        const d = plain.find(x => x.id === pk.dish_id)
        return (
          <div key={n} className="rounded-xl border bg-background px-3 py-1.5 space-y-2" data-testid="waste-deal-dish">
            <div className="flex items-center gap-2 text-sm">
              <span className="flex-1 font-semibold">{d?.name || 'A dish'}</span>
              <IconBtn icon={X} label={'Take ' + (d?.name || 'it') + ' off'} onClick={() => onChange(picks.filter((_, i) => i !== n))} />
            </div>
            <OptionChips dish={d} value={pk.options} onChange={v => onChange(picks.map((x, i) => (i === n ? { ...x, options: v } : x)))} testid="waste-deal-options" />
          </div>
        )
      })}
      <ItemFinder items={plain} idOf={d => d.id} match={byName} more={dishPlace} placeholder="Add a dish that was in it" scan={false} testid="waste-deal-search" pickTestid="waste-deal-add"
        onPick={d => onChange([...picks, { dish_id: d.id, options: [] }])} />
    </div>
  )
}

/** What this takes off stock, said before it is saved. */
function Preview({ preview, what }) {
  const pv = preview.data
  if (preview.error) return <ErrorNote error={preview.error} />
  return (
    <div className="rounded-xl bg-muted px-4 py-3 text-sm space-y-1 min-h-[3.25rem]" data-testid="waste-preview">
      {!pv ? <p className="text-muted-foreground">Working out what it takes off stock</p> : (
        <>
          {pv.items.length ? (
            <p><span className="font-semibold">Takes off stock:</span> {names(pv.items.map(i => qty(i.qty_base, i.base_unit) + ' of ' + i.name + (i.value != null && pv.items.length > 1 ? ' (' + pounds(i.value) + ')' : '')), 20)}{pv.value != null ? ', worth ' + pounds(pv.value) : ''}.</p>
          ) : <p>It takes nothing off stock: it can&apos;t be broken into items yet. The waste is still logged.</p>}
          {pv.recipe && what === 'dish' && <p className="text-[13px] text-muted-foreground">By the recipe {pv.recipe.name}.</p>}
          {pv.gaps.map(g => <p key={g} className="text-[13px] text-amber-800" data-testid="waste-gap">{g}</p>)}
        </>
      )}
    </div>
  )
}

export default function WasteForm({ venueId, phone = false, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: p, isLoading, error } = useWastePickers(venueId)
  const [what, setWhat] = useState('item')
  const [pickedId, setPickedId] = useState('')
  const [amount, setAmount] = useState(null)
  const [unit, setUnit] = useState('')
  const [typeId, setTypeId] = useState('')
  const [streamId, setStreamId] = useState('')
  const [reasonId, setReasonId] = useState('')
  const [note, setNote] = useState('')
  const [options, setOptions] = useState([])
  const [picks, setPicks] = useState([])
  const [photo, setPhoto] = useState(null)
  const [noting, setNoting] = useState(false)
  const saveKey = useSaveKey(venueId)
  const [last, setLast] = useState(null)   // the last one saved here, until the next is started or it is undone
  const today = useWasteDay(venueId, null)
  const logged = last && today.data?.entries.some(e => e.id === last.id && e.undone_at) ? null : last
  const fileRef = useRef(null)
  useEffect(() => () => { if (photo?.preview) URL.revokeObjectURL(photo.preview) }, [photo])
  const list = useMemo(() => choicesOf(p, what), [p, what])
  const lately = useLately(venueId, what, list)
  const picked = list.find(x => x.id === pickedId) || null
  const units = what === 'item' ? (picked?.units || []).map(u => ({ key: u.key, label: u.label })) : what === 'recipe' ? (picked?.units || []).map(u => ({ key: u, label: u })) : []
  const unitNow = unit || (what === 'item' ? picked?.default_unit : what === 'recipe' ? picked?.unit : null)
  const body = picked && amount > 0 && reasonId ? {
    what, [what === 'item' ? 'item_id' : what === 'recipe' ? 'recipe_id' : 'dish_id']: picked.id, qty: Number(amount),
    ...(what !== 'dish' && unitNow ? { unit: unitNow } : {}),
    ...(what === 'dish' && typeId ? { order_type_id: typeId } : {}),
    ...(what === 'dish' && streamId ? { revenue_stream_id: streamId } : {}),
    ...(what === 'dish' && !picked.deal && options.length ? { options: options.map(id => ({ option_id: id })) } : {}),
    ...(what === 'dish' && picked.deal && picks.length ? { picks: picks.map(x => ({ dish_id: x.dish_id, options: x.options.map(id => ({ option_id: id })) })) } : {}),
    reason_id: reasonId, note: note.trim() || null,
  } : null
  // What it takes off stock, before it is saved. The note changes nothing in it, so typing one asks nothing again.
  const asked = body && { ...body, note: null }
  const preview = useQuery({
    queryKey: ['stock', venueId, 'waste-preview', asked], queryFn: () => api.post(`/stock/venues/${venueId}/waste/preview`, asked),
    enabled: !!asked, staleTime: 30_000, retry: false,
  })
  const started = !!picked || amount != null || !!note.trim() || !!photo
  useUnsavedWork(started)
  const reset = () => {
    setPickedId(''); setAmount(null); setUnit(''); setNote(''); setTypeId(''); setStreamId(''); setOptions([]); setPicks([]); setNoting(false)
    if (fileRef.current) fileRef.current.value = ''
    setPhoto(null)
  }
  const save = useMutation({
    mutationFn: async () => {
      const e = await api.post(`/stock/venues/${venueId}/waste`, { ...body, save_key: saveKey.now() })
      if (!photo?.file) return { ...e, photo_lost: false }
      // The entry stands without its photo: said, never swallowed.
      try { await api.upload(`/stock/waste/${e.id}/photo`, photo.file) } catch { return { ...e, photo_lost: true } }
      return { ...e, photo_lost: false }
    },
    onSuccess: e => { saveKey.next(); reset(); setLast(e); qc.invalidateQueries({ queryKey: ['stock', venueId] }); onSaved?.(e) },
    onError: err => lookAgain(qc, err, venueId, 'waste'),
  })
  const choose = v => { setWhat(v); setPickedId(''); setUnit(''); setAmount(null); setOptions([]); setPicks([]) }
  const pick = x => { setLast(null); save.reset(); setPickedId(x.id); setUnit(''); setOptions([]); setPicks([]) }
  const reasons = p?.reasons || []
  if (isLoading) return <Spinner />
  return (
    <div className="space-y-4" data-testid="waste-form">
      <ErrorNote error={error} />
      {logged && (
        <Note tone={logged.photo_lost ? 'due' : 'done'} testid="waste-saved">
          <span className="font-semibold inline-flex items-center gap-1"><Check className="w-4 h-4" />Logged: {logged.name}, {wasteAmount(logged)}.</span>{' '}
          {logged.again && 'Your last try did get there, so it is logged once. '}
          {logged.photo_lost ? 'Its photo didn\'t get through, so it is logged without one.' : 'If it was a mistake, undo it in the list below.'}
        </Note>
      )}
      {!picked ? (
        <div className="space-y-3">
          <Segmented value={what} onChange={choose} options={WHAT} label="What was wasted" testid="waste-what" />
          <Field label={ASKS[what]} group>
            {p && <ItemFinder key={what} items={list} idOf={x => x.id} match={what === 'item' ? matchItem : byName} lately={lately} latelyWords="Wasted this week" testid="waste-search" pickTestid="waste-pick"
              placeholder={what === 'item' ? 'Name, code or barcode' : 'Name'} scan={what === 'item'} onPick={pick}
              more={what === 'dish' ? dishPlace : what === 'recipe' ? r => (r.status === 'draft' ? 'Draft recipe' : null) : null} />}
          </Field>
        </div>
      ) : (
        // Held while it is being logged: what is typed then would go with the form.
        <ReadOnlyFieldset disabled={save.isPending} className="space-y-4">
          <div className="flex items-center gap-3 rounded-xl border bg-background pl-4 pr-1.5 py-1.5">
            <span className="text-base font-semibold flex-1 min-w-0" data-testid="waste-picked">{picked.name}</span>
            <Btn kind="quiet" onClick={() => { setPickedId(''); setUnit('') }}>Change</Btn>
          </div>
          <Field label={what === 'dish' ? 'How many?' : 'How much?'} group>
            {units.length > 0
              ? <QtyUnit big qty={amount} unit={unitNow} units={units} onQty={setAmount} onUnit={setUnit} label={picked.name} qtyTestid="waste-qty" unitTestid="waste-unit" className="max-w-sm" />
              : <NumInput value={amount} onChange={setAmount} className="w-28 h-14 text-xl font-semibold text-center" aria-label="How many" data-testid="waste-qty" />}
          </Field>
          {what === 'dish' && ((p?.order_types || []).length > 0 || (p?.streams || []).length > 0) && (
            <div className="flex flex-wrap gap-3">
              {(p?.order_types || []).length > 0 && (
                <Field label="Order type">
                  <Pick value={typeId} onChange={setTypeId} label="Order type" data-testid="waste-order-type" options={[{ value: '', label: 'Any' }, ...p.order_types.map(t => ({ value: t.id, label: t.name }))]} />
                </Field>
              )}
              {(p?.streams || []).length > 0 && (
                <Field label="Revenue stream">
                  <Pick value={streamId} onChange={setStreamId} label="Revenue stream" options={[{ value: '', label: 'Any' }, ...p.streams.map(s => ({ value: s.id, label: s.name }))]} />
                </Field>
              )}
            </div>
          )}
          {what === 'dish' && !picked.deal && picked.choices?.length > 0 && (
            <Field label="What was on it (optional)" group><OptionChips dish={picked} value={options} onChange={setOptions} /></Field>
          )}
          {what === 'dish' && picked.deal && (
            <Field label="The dishes that were in it" group><DealDishes dishes={p?.dishes || []} picks={picks} onChange={setPicks} /></Field>
          )}
          <Field label="Why?" group>
            <div className="space-y-3" data-testid="waste-reasons">
              {WASTE_KIND_KEYS.map(k => {
                const of = reasons.filter(r => r.kind === k)
                if (!of.length) return null
                return (
                  <div key={k} className="space-y-1.5">
                    <p className="text-[13px] text-muted-foreground">{WASTE_KINDS[k].label}: {KIND_WORDS[k]}</p>
                    <div className="flex flex-wrap gap-2">
                      {of.map(r => (
                        <Btn key={r.id} onClick={() => setReasonId(r.id)} aria-pressed={reasonId === r.id} data-testid="waste-reason" data-reason={r.name} className={cn(reasonId === r.id && pickedCls)}>{r.name}</Btn>
                      ))}
                    </div>
                  </div>
                )
              })}
              {!reasons.length && <p className="text-sm">No waste reasons are switched on. Someone with Manage on Stock adds them on the Stock page, Settings.</p>}
            </div>
          </Field>
          {(noting || note) && (
            <Field label="Note (optional)">
              <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} autoFocus={noting} placeholder="e.g. The fridge was at 9 degrees" className={inputCls} data-testid="waste-note" />
            </Field>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {photo ? (
              <>
                <img src={photo.preview} alt="The waste" className="h-16 w-16 rounded-lg object-cover border" />
                <Btn kind="quiet" onClick={() => { if (fileRef.current) fileRef.current.value = ''; setPhoto(null) }}><X className="w-4 h-4" />Remove the photo</Btn>
              </>
            ) : <Btn onClick={() => fileRef.current?.click()} data-testid="waste-photo"><Camera className="w-4 h-4" />Add a photo</Btn>}
            {!noting && !note && <Btn onClick={() => setNoting(true)} data-testid="waste-add-note"><Pencil className="w-4 h-4" />Add a note</Btn>}
          </div>
          {body && <Preview preview={preview} what={what} />}
          <Btn kind="main" busy={save.isPending} disabled={!body} className={cn(phone && 'w-full')} onClick={() => save.mutate()} data-testid="waste-save">Log waste</Btn>
        </ReadOnlyFieldset>
      )}
      <input type="file" accept="image/*" capture={photoCapture()} ref={fileRef} className="hidden" data-testid="waste-photo-input"
        onChange={e => { const f = e.target.files?.[0]; if (f) setPhoto({ file: f, preview: URL.createObjectURL(f) }) }} />
      <SaveError error={save.error} also="Log this as well" busy={save.isPending} onAlso={() => { saveKey.next(); save.mutate() }} />
    </div>
  )
}
