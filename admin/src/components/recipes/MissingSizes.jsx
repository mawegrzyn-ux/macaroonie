// src/components/recipes/MissingSizes.jsx
//
// Units without a size (inventory.item-sizes-in-bulk, 23 Dec 2026): every
// unit recipe lines use that their inventory item has no size for (a goods
// dish's "1 each" of an item kept in grams, "a clove" of garlic), each once
// with the recipes using it (GET /api/recipes/missing-sizes, missingSizes()
// in shared/costing.js). Each row gives the unit a size and saves it as the
// item's own unit (POST /api/inventory/items/:id/units, Supplier orders setup
// manage), so every recipe using it is costed. Shown on What to fix when
// there are any (Coverage.jsx).

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { NumInput } from '@/components/purchasing/shared'
import { Btn, ErrorNote, Note, Section } from '@/components/kit'
import { few } from './recipeWords'

const BASE_WORDS = { g: 'g', ml: 'ml', each: 'each' }

export function useMissingSizes(enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: ['recipes-missing-sizes'], queryFn: () => api.get('/recipes/missing-sizes'), staleTime: 30_000, enabled })
}

export function MissingSizes() {
  const { canManage } = usePermission('purchasing_setup')
  const [saved, setSaved] = useState(null)
  const { data, error } = useMissingSizes()
  const units = data?.units || []
  if (error) return <ErrorNote error={error} />
  if (!units.length && !saved) return null
  return (
    <Section title="Units without a size" testid="missing-sizes" bodyClass="p-0 space-y-0"
      hint={canManage ? 'Recipes use these units and nobody has said how much one is. Say it once and every recipe using it is costed.'
        : 'Recipes use these units and nobody has said how much one is. Someone who can manage Supplier orders setup gives each a size on the Items and prices page.'}>
      {units.length > 0 && (
        <ul className="divide-y rounded-xl border overflow-hidden">
          {units.map(u => <SizeRow key={u.item_id + '|' + u.unit} u={u} canManage={canManage} onSaved={setSaved} />)}
        </ul>
      )}
      {saved && <div className="p-3"><Note tone="done" testid="missing-size-saved">Saved: {saved}.</Note></div>}
    </Section>
  )
}

function SizeRow({ u, canManage, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const [qty, setQty] = useState(null)
  const base = BASE_WORDS[u.base_unit] || u.base_unit
  const save = useMutation({
    mutationFn: n => api.post('/inventory/items/' + u.item_id + '/units', { name: u.unit, base_qty: Number(n) }),
    onSuccess: (_, n) => {
      onSaved('1 ' + u.unit + ' of ' + u.item + ' is ' + Number(n) + ' ' + base)
      for (const k of ['recipes-missing-sizes', 'recipes', 'recipe', 'recipe-coverage', 'recipe-pickers']) qc.invalidateQueries({ queryKey: [k] })
    },
  })
  useUnsavedWork(qty != null && !save.isPending && !save.isSuccess)
  return (
    <li className="px-4 py-3 flex flex-wrap items-center gap-3 bg-background" data-testid="missing-size-row">
      <div className="flex-1 min-w-[12rem]">
        <p className="font-semibold">{u.item}: {u.unit}</p>
        <p className="text-sm text-muted-foreground">{u.lines === 1 ? 'One line' : u.lines + ' lines'}, in {few(u.recipes)}</p>
      </div>
      {canManage && (
        <div className="flex items-center gap-2 text-sm">
          <span>1 {u.unit} is</span>
          <NumInput value={qty} onChange={setQty} className="w-24" aria-label={'How many ' + base + ' in one ' + u.unit} data-testid="missing-size-qty" />
          <span>{base}</span>
          <Btn busy={save.isPending} disabled={!(Number(qty) > 0) || save.isSuccess} onClick={() => save.mutate(qty)} data-testid="missing-size-save">Save</Btn>
        </div>
      )}
      {save.error && <div className="w-full"><ErrorNote error={save.error} /></div>}
    </li>
  )
}
