// src/components/recipes/MissingSizes.jsx
//
// Units without a size (inventory.item-sizes-in-bulk, 23 Dec 2026): every
// unit recipe lines use that their inventory item has no size for (a goods
// dish's "1 each" of an item kept in grams, "a clove" of garlic), each once
// with the recipes using it (GET /api/recipes/missing-sizes, missingSizes()
// in shared/costing.js). Each row gives the unit a size and saves it as the
// item's own unit (POST /api/inventory/items/:id/units, Purchasing setup
// manage), so every recipe using it is costed. Shown above the recipe list
// when there are any, folded until tapped.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ErrorNote } from '@/components/staff/shared'
import { Card, NumInput, btn } from '@/components/purchasing/shared'

const BASE_WORDS = { g: 'g', ml: 'ml', each: 'each' }
const few = list => (list.length <= 3 ? list.join(', ') : list.slice(0, 3).join(', ') + ' and ' + (list.length - 3) + ' more')

export function MissingSizes() {
  const api = useApi()
  const { canManage } = usePermission('purchasing_setup')
  const [open, setOpen] = useState(false)
  const { data } = useQuery({ queryKey: ['recipes-missing-sizes'], queryFn: () => api.get('/recipes/missing-sizes'), staleTime: 30_000 })
  const units = data?.units || []
  if (!units.length) return null
  return (
    <Card title={'Units without a size (' + units.length + ')'} bodyClass="p-0">
      <div data-testid="missing-sizes">
        <button type="button" className="w-full min-h-12 px-4 py-2 flex items-center gap-2 text-left text-sm touch-manipulation" onClick={() => setOpen(o => !o)}
          aria-expanded={open} data-testid="missing-sizes-toggle">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          Recipes give these items in a unit with no size, so those lines can&apos;t be costed. Give each a size once and every recipe using it is costed.
        </button>
        {open && (
          <ul className="divide-y border-t">
            {units.map(u => <SizeRow key={u.item_id + '|' + u.unit} u={u} canManage={canManage} />)}
          </ul>
        )}
      </div>
    </Card>
  )
}

function SizeRow({ u, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [qty, setQty] = useState(null)
  const save = useMutation({
    mutationFn: () => api.post('/inventory/items/' + u.item_id + '/units', { name: u.unit, base_qty: Number(qty) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recipes-missing-sizes'] })
      qc.invalidateQueries({ queryKey: ['recipes'] })
      qc.invalidateQueries({ queryKey: ['recipe'] })
    },
  })
  return (
    <li className="px-4 py-3 flex flex-wrap items-center gap-3" data-testid="missing-size-row">
      <div className="flex-1 min-w-[12rem]">
        <p className="text-sm font-medium">{u.item}: {u.unit}</p>
        <p className="text-xs text-muted-foreground">{u.lines === 1 ? 'One line' : u.lines + ' lines'}, in {few(u.recipes)}</p>
      </div>
      {canManage ? (
        <div className="flex items-center gap-2">
          <span className="text-sm">1 {u.unit} =</span>
          <NumInput value={qty} onChange={setQty} className="w-24" aria-label={'How many ' + BASE_WORDS[u.base_unit] + ' in one ' + u.unit} data-testid="missing-size-qty" />
          <span className="text-sm">{BASE_WORDS[u.base_unit] || u.base_unit}</span>
          <button type="button" className={cn(btn.primary, 'h-12')} disabled={!(Number(qty) > 0) || save.isPending} onClick={() => save.mutate()} data-testid="missing-size-save">
            {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />}Save
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Someone with Purchasing setup manage gives it a size on the Inventory page.</p>
      )}
      {save.error && <div className="w-full"><ErrorNote error={save.error} /></div>}
    </li>
  )
}
