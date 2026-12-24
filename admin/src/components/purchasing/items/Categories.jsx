// src/components/purchasing/items/Categories.jsx
//
// The headings items come under on order lists and orders, in the order they are
// shown (drag), each renamed or deleted in its row. API: /inventory/categories.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, ConfirmDelete, ErrorNote, Modal, SortableRows, inputCls } from '@/components/kit'
import { useCategories } from '@/components/purchasing/shared'
import { Spinner } from '@/components/purchasing/items/parts'
import { count } from '@/components/purchasing/itemWords'

export function CategoriesModal({ onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const { data: categories, error } = useCategories()
  const [name, setName] = useState('')
  const [failed, setFailed] = useState(0)   // a drop that wasn't kept: the rows go back to how they are
  useUnsavedWork(!!name.trim())
  const inval = () => { for (const k of ['inv-categories', 'inv-items', 'inv-item', 'order-list']) qc.invalidateQueries({ queryKey: [k] }) }
  const add = useMutation({ mutationFn: n => api.post('/inventory/categories', { name: n }), onSuccess: (_, n) => { setName(now => (now.trim() === n ? '' : now)); inval() } })
  const reorder = useMutation({ mutationFn: ids => api.patch('/inventory/categories/reorder', { ids }), onSuccess: inval, onError: () => setFailed(n => n + 1) })
  const del = useMutation({ mutationFn: id => api.delete(`/inventory/categories/${id}`), onSuccess: inval })
  const go = () => { if (name.trim() && !add.isPending) add.mutate(name.trim()) }
  return (
    <Modal title="Categories" onClose={() => leave(onClose)} dirty={false} testid="inv-categories" footer={<Btn onClick={() => leave(onClose)}>Done</Btn>}>
      <p className="text-sm">The headings items come under on order lists and orders. Drag them into the order you want.</p>
      <ErrorNote error={error || add.error || reorder.error || del.error} />
      {!categories ? !error && <Spinner /> : !categories.length ? <p className="text-sm text-muted-foreground">None yet.</p> : (
        <SortableRows key={failed} items={categories} onReorder={ids => reorder.mutate(ids)}
          renderItem={c => <CategoryRow c={c} onSaved={inval} onDelete={() => del.mutate(c.id)} deleting={del.isPending} />} />
      )}
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); go() }}>
        <input className={inputCls + ' flex-1 min-w-[10rem]'} value={name} onChange={e => setName(e.target.value)} placeholder="New category" aria-label="New category" maxLength={200} />
        <Btn type="submit" disabled={!name.trim()} busy={add.isPending}><Plus className="w-4 h-4" />Add</Btn>
      </form>
    </Modal>
  )
}

function CategoryRow({ c, onSaved, onDelete, deleting }) {
  const api = useApi()
  const [typed, setTyped] = useState(null)
  const name = typed ?? c.name
  const changed = !!name.trim() && name.trim() !== c.name
  useUnsavedWork(changed)
  const save = useMutation({
    mutationFn: n => api.patch(`/inventory/categories/${c.id}`, { name: n }),
    onSuccess: async (_, n) => { await onSaved(); setTyped(now => (now?.trim() === n ? null : now)) },
  })
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input className={inputCls + ' flex-1 min-w-[9rem]'} value={name} onChange={e => setTyped(e.target.value)} onBlur={() => { if (!name.trim()) setTyped(null) }} aria-label="Category name" />
        {changed && <Btn busy={save.isPending} onClick={() => save.mutate(name.trim())}>Save</Btn>}
        <span className="text-[13px] text-muted-foreground whitespace-nowrap">{count(c.item_count, 'item')}</span>
        <ConfirmDelete label={'Delete ' + c.name} disabled={deleting} onConfirm={onDelete} message={c.item_count ? 'Its ' + count(c.item_count, 'item') + (c.item_count === 1 ? ' stays' : ' stay') + ', with no category.' : null} />
      </div>
      <ErrorNote error={save.error} />
    </div>
  )
}
