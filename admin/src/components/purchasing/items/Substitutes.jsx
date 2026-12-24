// src/components/purchasing/items/Substitutes.jsx
//
// What can be ordered instead of an item when its supplier is out of it, in the
// order it is offered (PUT /inventory/items/:id/substitutes, the whole list on
// Save). The order form then swaps to the first that can come, in one tap.

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { IconBtn, SaveRow, Section, SortableRows } from '@/components/kit'
import { ItemFinder } from '@/components/stock/shared'
import { itemSubtitle } from '@/components/purchasing/itemWords'

const same = (a, b) => a.length === b.length && a.every((x, i) => x.item_id === b[i].item_id)

export function Substitutes({ item, canEdit, onSaved }) {
  const api = useApi()
  const { data: all = [] } = useQuery({ queryKey: ['inv-items'], queryFn: () => api.get('/inventory/items'), enabled: canEdit })
  const stored = item.substitutes || []
  const [edited, setEdited] = useState(null)
  const list = edited || stored
  const rows = useMemo(() => list.map(s => ({ ...s, id: s.item_id })), [list])
  const save = useMutation({
    mutationFn: sent => api.put(`/inventory/items/${item.id}/substitutes`, { item_ids: sent.map(s => s.item_id) }),
    // What was changed while it was on its way stays.
    onSuccess: (r, sent) => { onSaved({ id: item.id, substitutes: r.substitutes }); setEdited(now => (now && !same(now, sent) ? now : null)) },
  })
  if (!canEdit && !stored.length) return null
  const has = new Set([item.id, ...list.map(s => s.item_id)])
  const row = s => (
    <div className="flex items-center gap-2 min-h-[48px]" data-testid="substitute">
      <span className="flex-1 text-sm font-medium">{s.name}{s.is_active === false && <span className="font-normal text-muted-foreground"> (switched off, not offered)</span>}</span>
      {canEdit && <IconBtn icon={X} label={`Take ${s.name} off`} onClick={() => setEdited(list.filter(x => x.item_id !== s.item_id))} />}
    </div>
  )
  return (
    <Section title="What can stand in for it" hint="When its supplier is out of it, an order can swap to the first of these that can come, for the same amount." testid="substitutes">
      {list.length > 0 && (
        <SortableRows items={rows} locked={!canEdit || list.length < 2} renderItem={row}
          onReorder={ids => setEdited(ids.map(id => list.find(s => s.item_id === id)))} />
      )}
      {canEdit && list.length < 10 && (
        <ItemFinder items={all.filter(i => i.is_active && i.base_unit === item.base_unit && !has.has(i.id))} idOf={i => i.id} scan={false}
          match={(i, s) => i.name.toLowerCase().includes(s.trim().toLowerCase())} more={itemSubtitle} placeholder="Find an item to add"
          onPick={i => setEdited([...list, { item_id: i.id, name: i.name, is_active: true }])} testid="substitute-find" pickTestid="substitute-pick" />
      )}
      {canEdit && <SaveRow dirty={!!edited && !same(edited, stored)} mutation={save} onSave={() => save.mutate(list)} testid="substitutes-save" />}
    </Section>
  )
}
