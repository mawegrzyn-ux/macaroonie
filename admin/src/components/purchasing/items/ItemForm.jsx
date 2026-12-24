// src/components/purchasing/items/ItemForm.jsx
//
// What an item is: its name, category, how it is counted and kept, its codes
// and notes, whether it is in use (POST /inventory/items, PATCH
// /inventory/items/:id). A new one also takes the group's own fields (step 9d):
// the ones it has to have are asked for here, as on its page. It warns about
// another item with the same name, which staff couldn't tell apart on an order.

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ScanLine } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Field, IconBtn, Note, Pick, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import { useCategories } from '@/components/purchasing/shared'
import { useEdits } from '@/components/purchasing/items/parts'
import { CustomFieldInputs, newRowCustom, useCustomFields } from '@/components/forms/CustomFields'
import { canScan, scanBarcode } from '@/lib/officeApp'
import { STORAGE } from '@shared/procurement.js'
import { barcodeProblem } from '@shared/catalogue.js'
import { COUNTED_IN } from '@/components/purchasing/itemWords'

const EMPTY_ITEM = { name: '', category_id: null, base_unit: 'g', storage: 'ambient', code: '', barcode: '', notes: '', is_active: true }
const FIELDS = Object.keys(EMPTY_ITEM)

export function ItemForm({ item, canEdit, onSaved, onCreated, onOpenItem }) {
  const api = useApi()
  const { data: categories = [] } = useCategories()
  const { data: allItems = [] } = useQuery({ queryKey: ['inv-items'], queryFn: () => api.get('/inventory/items') })
  const stored = item ? Object.fromEntries(FIELDS.map(k => [k, item[k] ?? EMPTY_ITEM[k]])) : EMPTY_ITEM
  const { f: form, set, dirty: changed, settle } = useEdits(stored)
  const { data: cf } = useCustomFields('purchasing.items')
  const defs = (!item && cf?.fields) || []
  const [own, setOwn] = useState({})
  const ownNew = newRowCustom(defs, own)
  const barcodeWrong = form.barcode.trim() ? barcodeProblem(form.barcode) : null
  const hasQuotes = !!item?.quotes?.length
  // Its own units are so many of its base unit, and recipes give it in units of that kind.
  const inRecipes = !!(item?.units?.length || item?.recipe_count)
  // Another item with this name: capitals and spaces at the ends don't count.
  const nameKey = form.name.trim().toLowerCase()
  const twin = nameKey ? allItems.find(i => i.id !== item?.id && i.name.trim().toLowerCase() === nameKey) : null
  const save = useMutation({
    mutationFn: sent => {
      const body = { name: sent.name.trim(), category_id: sent.category_id || null, base_unit: sent.base_unit,
        storage: sent.storage, code: sent.code, barcode: sent.barcode, notes: sent.notes, is_active: sent.is_active,
        ...(defs.length ? { custom: ownNew.custom } : {}) }
      return item ? api.patch(`/inventory/items/${item.id}`, body) : api.post('/inventory/items', body)
    },
    onSuccess: (saved, sent) => { onSaved(saved); if (item) settle(sent) },
  })
  const dirty = changed || (!item && Object.values(own).some(v => v !== '' && v != null))
  const missing = !form.name.trim() ? 'Give it a name.' : barcodeWrong ? 'The barcode isn\'t right.' : Object.keys(ownNew.problems).length ? 'One of your own fields needs filling in.' : null
  const scan = async () => { const code = await scanBarcode().catch(() => null); if (code) set('barcode', code) }
  return (
    <Section title={item ? 'Details' : undefined} testid="inv-item-form">
      <Field label="Name">
        <input className={inputCls} value={form.name} disabled={!canEdit} onChange={e => set('name', e.target.value)} autoFocus={!item && !('ontouchstart' in window)} data-testid="inv-name" />
      </Field>
      {twin && (
        <Note testid="inv-twin-name" className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[14rem]">
            Another item is called {twin.name}{twin.is_active ? '' : ' (switched off)'}. Staff can&apos;t tell two items with one name apart on an order.
            Give this one another name, or use that one.
          </span>
          {onOpenItem && <Btn onClick={() => onOpenItem(twin.merged_into || twin.id)} className="text-foreground" data-testid="inv-twin-open">Open it</Btn>}
        </Note>
      )}
      <Field label="Category" hint="The heading it comes under on lists and orders.">
        <Pick className="w-full" value={form.category_id || ''} disabled={!canEdit} onChange={v => set('category_id', v || null)}
          options={[{ value: '', label: 'No category' }, ...categories.map(c => ({ value: c.id, label: c.name }))]} />
      </Field>
      <Field label="Counted in" group hint={hasQuotes ? 'It stays as it is while it has prices.' : inRecipes ? 'It stays as it is while it has its own units or is in a recipe.' : 'How its packs and usual amounts are measured. It can\'t change once it has a price.'}>
        <Segmented label="Counted in" value={form.base_unit} disabled={!canEdit || hasQuotes || inRecipes} onChange={v => set('base_unit', v)} options={COUNTED_IN} />
      </Field>
      <Field label="How it is kept" group hint="Chilled and frozen items ask for a temperature when a delivery is booked in.">
        <Segmented label="How it is kept" value={form.storage} disabled={!canEdit} onChange={v => set('storage', v)} options={STORAGE.map(s => ({ value: s.key, label: s.label }))} />
      </Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Your own code" hint="If you use one.">
          <input className={inputCls} value={form.code} disabled={!canEdit} onChange={e => set('code', e.target.value)} />
        </Field>
        <Field label="Barcode" group error={barcodeWrong} hint={barcodeWrong ? null : 'The number under the bars, 8 to 14 digits.'}>
          <div className="flex gap-2">
            <input className={cn(inputCls, barcodeWrong && 'border-destructive')} inputMode="numeric" value={form.barcode} disabled={!canEdit} aria-label="Barcode"
              onChange={e => set('barcode', e.target.value)} data-testid="inv-barcode" />
            {canEdit && canScan() && <IconBtn icon={ScanLine} label="Scan the barcode" className="border bg-background" onClick={scan} />}
          </div>
        </Field>
      </div>
      <Field label="Notes"><textarea rows={2} className={cn(inputCls, 'h-auto py-2')} value={form.notes} disabled={!canEdit} onChange={e => set('notes', e.target.value)} /></Field>
      {item && !item.merged_into && <Check checked={form.is_active} disabled={!canEdit} onChange={v => set('is_active', v)} label="In use" hint="Off: it isn't offered on lists and orders. It keeps its prices and history." />}
      {defs.length > 0 && (
        <div className="pt-4 border-t space-y-3" data-testid="inv-new-own-fields">
          <p className="text-sm font-semibold">Your own fields</p>
          <CustomFieldInputs defs={defs} form={own} disabled={!canEdit} problems={ownNew.problems}
            showProblems={Object.keys(own).length > 0} onChange={(k, v) => setOwn(o => ({ ...o, [k]: v }))} />
        </div>
      )}
      {canEdit && (
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(form, { onSuccess: saved => { if (!item) onCreated(saved.id) } })} label={item ? 'Save changes' : 'Add the item'} disabled={!!missing}
          refused={dirty && missing ? <span className="text-amber-800">{missing}</span> : null} testid="inv-item-save" />
      )}
    </Section>
  )
}
