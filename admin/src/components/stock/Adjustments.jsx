// src/components/stock/Adjustments.jsx
//
// The Stock page's Adjustments tab (inventory phase 4a, docs/INVENTORY.md
// 6.4): a figure put right for what fits no other record, always with a reason
// (Stock manage): the item, taken off or added, how much in one of its units,
// and why; the window says what on hand becomes before it is saved. An
// adjustment is never edited or deleted: Reverse adds the same quantity the
// other way (asks first), dated at the adjustment it reverses so a count since
// then keeps its figure. Values with Costing view. Below Stock manage the tab
// is read only.
//
//   Adjustments({ venueId, canManage })
//   API GET/POST /api/stock/venues/:venueId/adjustments, POST /api/stock/adjustments/:id/reverse

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PenLine, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Modal, SaveError, Segmented, inputCls, pickedCls, useSaveKey } from '@/components/kit'
import { ItemFinder, QtyUnit, Spinner, StockHead, lookAgain, pounds, qty, signedBase, useStockList, when } from '@/components/stock/shared'
import { adjustmentsSays } from '@/components/stock/stockWords'
import { entriesToBase } from '@shared/stock.js'

const REASONS = ['Found in another area', 'Damaged in storage', 'Used for staff food', 'Sample or tasting', 'Correction of a mistake']
const onHand = i => (i.on_hand == null ? 'Not counted yet' : qty(i.on_hand, i.base_unit) + ' on hand')

function NewAdjustment({ venueId, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, error } = useStockList(venueId)
  const [itemId, setItemId] = useState('')
  const [sign, setSign] = useState('off')
  const [amount, setAmount] = useState(null)
  const [unit, setUnit] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const saveKey = useSaveKey(venueId)
  const items = data?.items || []
  const item = items.find(i => i.item_id === itemId) || null
  const save = useMutation({
    mutationFn: () => api.post(`/stock/venues/${venueId}/adjustments`, {
      item_id: itemId, qty: (sign === 'off' ? -1 : 1) * Number(amount), unit: unit || item.default_unit, reason: reason.trim(), note: note.trim() || null, save_key: saveKey.now(),
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['stock'] }); onClose() },
    onError: err => lookAgain(qc, err, venueId, 'adjustments'),
  })
  const ready = item && amount > 0 && reason.trim()
  // What on hand becomes, by the same sizes the API reads (entriesToBase()).
  const base = item && amount > 0 ? entriesToBase([{ qty: amount, unit: unit || item.default_unit }], item.units, item).qty_base : null
  const after = base != null && item.on_hand != null ? item.on_hand + (sign === 'off' ? -base : base) : null
  return (
    <Modal title="Put a figure right" onClose={onClose} dirty={!!(itemId || reason || note)} saving={save.isPending} testid="stock-adjust-form"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!ready} onClick={() => save.mutate()} data-testid="stock-adjust-save">Save the adjustment</Btn>
        <Btn disabled={save.isPending} onClick={onClose}>Cancel</Btn>
      </>}>
      {!item ? (
        <>
          <Field label="Which item?" group>
            <ItemFinder items={items} more={onHand} testid="stock-adjust-search" pickTestid="stock-adjust-pick" onPick={i => { setItemId(i.item_id); setUnit(i.default_unit) }} />
          </Field>
          <p className="text-[13px] text-muted-foreground">Thrown away? Log it as waste instead. Sent to another venue? Send it as a transfer.</p>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3 rounded-xl border pl-4 pr-1.5 py-1.5">
            <span className="flex-1 min-w-0"><span className="block text-base font-semibold">{item.name}</span><span className="block text-[13px] text-muted-foreground">{onHand(item)}</span></span>
            <Btn kind="quiet" onClick={() => { setItemId(''); setUnit('') }}>Change</Btn>
          </div>
          <Field label="How much?" group>
            <div className="space-y-2">
              <Segmented value={sign} onChange={setSign} label="Take off or add" options={[{ value: 'off', label: 'Take off' }, { value: 'on', label: 'Add' }]} testid="stock-adjust-sign" />
              <QtyUnit big qty={amount} unit={unit || item.default_unit} units={item.units} onQty={setAmount} onUnit={setUnit} label={item.name} qtyTestid="stock-adjust-qty" className="max-w-sm" />
              {after != null && <p className="text-sm" data-testid="stock-adjust-after">On hand goes from {qty(item.on_hand, item.base_unit)} to <strong>{qty(after, item.base_unit)}</strong>.</p>}
              {after < 0 && sign === 'off' && <p className="text-sm text-amber-800" data-testid="stock-adjust-below">That takes it below zero, and there can&apos;t be less than nothing on the shelf. Check the amount and its unit.</p>}
              {item.on_hand == null && <p className="text-sm text-amber-800">It has never been counted here. On hand starts from its first count, so an adjustment before that changes nothing.</p>}
            </div>
          </Field>
          <Field label="Why?" group>
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {REASONS.map(r => <Btn key={r} aria-pressed={reason === r} className={cn(reason === r && pickedCls)} onClick={() => setReason(r)}>{r}</Btn>)}
              </div>
              <input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} aria-label="Why" placeholder="Or say it in your own words" className={inputCls} data-testid="stock-adjust-reason" />
            </div>
          </Field>
          <Field label="Note (optional)">
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} className={inputCls} />
          </Field>
        </>
      )}
      <ErrorNote error={error} />
      <SaveError error={save.error} busy={save.isPending} onAlso={() => { saveKey.next(); save.mutate() }} />
    </Modal>
  )
}

export default function Adjustments({ venueId, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState(null)
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock', venueId, 'adjustments'], queryFn: () => api.get(`/stock/venues/${venueId}/adjustments`), enabled: !!venueId,
  })
  const reverse = useMutation({
    mutationFn: id => api.post(`/stock/adjustments/${id}/reverse`, {}),
    onSuccess: () => { setAsking(null); qc.invalidateQueries({ queryKey: ['stock'] }) },
  })
  const rows = data || []
  const add = canManage && <Btn kind="main" onClick={() => setAdding(true)} data-testid="stock-adjust-new"><PenLine className="w-4 h-4" />Put a figure right</Btn>
  return (
    <div className="space-y-4" data-testid="stock-adjustments">
      <StockHead says={adjustmentsSays(data)}>{rows.length > 0 && add}</StockHead>
      <ErrorNote error={error} />
      {isLoading ? <Spinner /> : data && !rows.length ? (
        <EmptyPage icon={PenLine} title="Nothing put right yet" text="When on hand is out for a reason nothing else covers, such as stock found in another area or used for staff food, put it right here and say why.">{add}</EmptyPage>
      ) : data && (
        <div className="rounded-xl border bg-background divide-y overflow-hidden" data-testid="stock-adjust-rows">
          {rows.map(r => (
            <div key={r.id} className="px-4 py-3 space-y-2" data-testid="stock-adjust-row" data-item={r.item_name}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[48px] text-sm">
                <span className="flex-1 min-w-[12rem]">
                  <span className="block font-semibold">{r.item_name}</span>
                  <span className="block">{r.reason}{r.note ? ': ' + r.note : ''}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {when(r.adjusted_at)}{r.adjusted_by ? ' by ' + r.adjusted_by : ''}
                    {r.reverses_id && r.created_at ? '. Reversed ' + when(r.created_at) + ', on the date of the one it takes back' : ''}
                  </span>
                </span>
                <span className="text-right tabular-nums">
                  <span className={cn('block text-base font-semibold', r.reversed && 'line-through text-muted-foreground')}>{signedBase(r.qty_base, r.base_unit)}</span>
                  {r.value != null && <span className="block text-[13px] text-muted-foreground">{pounds(r.value)}</span>}
                </span>
                {r.reversed && <Chip>Reversed</Chip>}
                {canManage && !r.reversed && !r.reverses_id && asking !== r.id && (
                  <Btn kind="quiet" onClick={() => { reverse.reset(); setAsking(r.id) }} data-testid="stock-adjust-reverse"><Undo2 className="w-4 h-4" />Reverse</Btn>
                )}
              </div>
              {asking === r.id && (
                <Ask testid="stock-adjust-reverse" title="Reverse this adjustment?" text={'Stock of ' + r.item_name + ' changes by ' + signedBase(-r.qty_base, r.base_unit) + '. Both stay in the list.'} yes="Yes, reverse it" no="Keep it"
                  busy={reverse.isPending} error={reverse.error} onYes={() => reverse.mutate(r.id)} onNo={() => setAsking(null)} />
              )}
            </div>
          ))}
        </div>
      )}
      {adding && <NewAdjustment venueId={venueId} onClose={() => setAdding(false)} />}
    </div>
  )
}
