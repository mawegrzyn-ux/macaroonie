// src/components/purchasing/items/ItemDrawer.jsx
//
// One item, open beside the table (/inventory?item=<id>, or item=new):
//   Prices            who sells it, which one is ordered (Sellers.jsx)
//   About it          its details, the group's own fields, the order lists it
//                     is on, deleting it (ItemForm.jsx)
//   Units and yield   yield, usual units, its own units, energy (units.jsx)
// ?part=about or ?part=units opens it there. A part holding something not saved
// asks before another part, another item or the way out drops it (SaveRow's
// dirty and useLeaveQuestion()), so the drawer itself never guesses.

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { useVenues } from '@/components/staff/shared'
import { useLeaveQuestion, useShellLeave } from '@/components/layout/leaveGuard'
import { Btn, ConfirmDelete, Drawer, ErrorNote, Note, Section, Tabs, btnCls } from '@/components/kit'
import { usePurchasingMeta } from '@/components/purchasing/shared'
import { CustomFieldsCard } from '@/components/forms/CustomFields'
import { UnitsCard } from '@/components/purchasing/units'
import { ItemForm } from '@/components/purchasing/items/ItemForm'
import { Sellers } from '@/components/purchasing/items/Sellers'
import { MERGE_NEEDS, MergeWindow, useCanMerge } from '@/components/purchasing/items/MergeWindow'
import { Substitutes } from '@/components/purchasing/items/Substitutes'
import { Spinner } from '@/components/purchasing/items/parts'
import { itemSubtitle } from '@/components/purchasing/itemWords'

const PARTS = [{ key: 'prices', label: 'Prices' }, { key: 'about', label: 'About it' }, { key: 'units', label: 'Units and yield' }]

export function ItemDrawer({ itemId, canEdit, onCreated, onClose, onOpenItem }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const shell = useShellLeave()
  const [params] = useSearchParams()
  const { data: item, isLoading, error } = useQuery({
    queryKey: ['inv-item', itemId], queryFn: () => api.get(`/inventory/items/${itemId}`), enabled: !!itemId,
  })
  const { data: venues = [] } = useVenues()
  const { data: meta } = usePurchasingMeta()
  const [part, setPart] = useState(() => (PARTS.some(p => p.key === params.get('part')) ? params.get('part') : 'prices'))
  const [merging, setMerging] = useState(false)
  const [merged, setMerged] = useState(null)
  const canMerge = useCanMerge(canEdit)
  const close = () => leave(onClose)

  const refresh = updated => {
    if (updated?.id) qc.setQueryData(['inv-item', updated.id], old => ({ ...old, ...updated }))
    for (const k of ['inv-items', 'inv-categories', 'quote-history']) qc.invalidateQueries({ queryKey: [k] })
  }

  if (!itemId) {
    return (
      <Drawer wide title="New item" subtitle="Something you buy. Its price comes next." onClose={close} dirty={false}>
        <ItemForm item={null} canEdit={canEdit} onOpenItem={id => leave(() => onOpenItem(id))} onSaved={refresh} onCreated={onCreated} />
      </Drawer>
    )
  }
  if (!item) {
    return (
      <Drawer wide title="Item" onClose={onClose} dirty={false}>
        {isLoading ? <Spinner /> : <ErrorNote error={error?.status === 404 ? 'This item isn\'t here any more.' : error} />}
      </Drawer>
    )
  }
  return (
    <Drawer wide title={item.name} subtitle={itemSubtitle(item)} onClose={close} dirty={false}>
      {item.merged_into ? (
        <Note testid="item-merged" className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[14rem]">Made part of {item.merged_into_name}. What was recorded for it stays under this name; use {item.merged_into_name} from now on.</span>
          <Btn onClick={() => leave(() => onOpenItem(item.merged_into))} className="text-foreground">Open {item.merged_into_name}</Btn>
        </Note>
      ) : !item.is_active && <Note>Switched off: it isn&apos;t offered on lists and orders. Switch it on under About it.</Note>}
      {merged && <Note tone="done" testid="merge-done">{merged} Its prices are below.</Note>}
      {!item.merged_into && <Tabs value={part} tabs={PARTS} onChange={k => { setMerged(null); if (k !== part) leave(() => setPart(k)) }} label={item.name} testid="item-parts" />}
      {/* One merged into another is only its history: there is nothing here to change or to buy. */}
      {part === 'prices' && !item.merged_into && <Sellers item={item} venues={venues} canEdit={canEdit} canMark={!!meta?.can_mark_stock} onSaved={refresh} />}
      {part === 'prices' && !item.merged_into && <Substitutes item={item} canEdit={canEdit} onSaved={refresh} />}
      {part === 'about' && !item.merged_into && (
        <>
          <ItemForm item={item} canEdit={canEdit} onOpenItem={id => leave(() => onOpenItem(id))} onSaved={refresh} />
          <CustomFieldsCard objectKey="purchasing.items" values={item.custom} canEdit={canEdit}
            onSave={async custom => refresh(await api.patch('/inventory/items/' + item.id, { custom }))} />
          {item.lists?.length > 0 && (
            <Section title="On these order lists">
              <div className="flex flex-wrap gap-2">
                {item.lists.map(l => (
                  <Link key={l.id} to={`/purchasing/lists?list=${l.id}`} onClick={shell.link(`/purchasing/lists?list=${l.id}`)} className={btnCls('plain')}>{l.name}</Link>
                ))}
              </div>
            </Section>
          )}
          {canEdit && item.is_active && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex-1 min-w-[14rem] text-sm text-muted-foreground">You have it twice, under two names? {canMerge ? 'Make the two one: prices, recipes and lists come together.' : MERGE_NEEDS}</p>
              {canMerge && <Btn onClick={() => leave(() => setMerging(true))} data-testid="item-merge">Make it one with another</Btn>}
            </div>
          )}
          {merging && <MergeWindow item={item} onClose={() => setMerging(false)} onMerged={(id, said) => { setMerging(false); if (id === item.id) { setMerged(said); setPart('prices') } else onOpenItem(id) }} />}
          {canEdit && <DeleteItem item={item} onDeleted={onClose} />}
        </>
      )}
      {/* Kept across the item's other saves: its parts follow the stored item themselves. */}
      {part === 'units' && !item.merged_into && <UnitsCard key={item.id} item={item} canEdit={canEdit} onSaved={refresh} />}
    </Drawer>
  )
}

/** Deleting: an item something keeps (an order, a recipe, a count) is switched off instead, and says so. */
function DeleteItem({ item, onDeleted }) {
  const api = useApi()
  const qc = useQueryClient()
  const del = useMutation({
    mutationFn: () => api.delete(`/inventory/items/${item.id}`),
    onSuccess: r => {
      qc.invalidateQueries({ queryKey: ['inv-items'] })
      if (!r.deleted) qc.invalidateQueries({ queryKey: ['inv-item', item.id] })
    },
  })
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground flex-1">
          {del.data?.archived
            ? <span className="text-amber-800" role="status">It is on an order, in a recipe or in a stock count, so it was switched off instead of deleted.</span>
            : 'An item that was ever ordered, counted or put in a recipe is switched off instead of deleted.'}
        </p>
        <ConfirmDelete text="Delete this item" label="Delete item" confirmLabel="Yes, delete it" onConfirm={() => del.mutate(undefined, { onSuccess: r => { if (r.deleted) onDeleted() } })} disabled={del.isPending} />
      </div>
      <ErrorNote error={del.error} />
    </div>
  )
}
