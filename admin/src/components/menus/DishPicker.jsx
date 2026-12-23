// src/components/menus/DishPicker.jsx
//
// Choosing dishes (and whole sections) from the menus: the chosen ones as
// removable chips plus a button, the menu tree in its own modal. Used by
// Promotions and Loyalty (rewards, stamp cards). The catalog is
// { menus: [{ id, name, sections: [{ id, title, items: [{ id, name }] }] }] },
// as GET /api/promotions/catalog and GET /api/loyalty/catalog return it.

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ListChecks, Loader2, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Check, Modal, inputCls } from '@/components/kit'

const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

/** { id: name } for every dish and section in the catalog. */
export function catalogNames(catalog) {
  const items = {}, sections = {}
  for (const m of catalog?.menus || []) {
    for (const s of m.sections) {
      sections[s.id] = s.title
      for (const i of s.items) items[i.id] = i.name
    }
  }
  return { items, sections }
}

/**
 * The editor page shows only what is chosen (chips, each removable) and a
 * button; the menu tree opens in its own modal, where Done keeps the ticks
 * and Cancel drops them. With allowSections a whole section can be ticked,
 * which covers dishes added to it later too.
 */
export function DishPicker({ catalog, itemIds, sectionIds = [], onChange, allowSections, title = 'Choose dishes', emptyLabel = 'Choose dishes' }) {
  const [open, setOpen] = useState(false)
  const names = useMemo(() => catalogNames(catalog), [catalog])
  const sections = allowSections ? sectionIds : []
  const count = itemIds.length + sections.length
  const remove = (kind, id) => onChange({
    item_ids: kind === 'item' ? itemIds.filter(x => x !== id) : itemIds,
    section_ids: kind === 'section' ? sectionIds.filter(x => x !== id) : sectionIds,
  })
  const chip = (kind, id, label) => (
    <Btn key={kind + id} onClick={() => remove(kind, id)} aria-label={'Remove ' + label} className="max-w-full"><span className="truncate">{label}</span> <X className="w-4 h-4 shrink-0" /></Btn>
  )
  return (
    <div className="space-y-2">
      {count > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {sections.map(id => chip('section', id, (names.sections[id] || 'Removed section') + ', the whole section'))}
          {itemIds.map(id => chip('item', id, names.items[id] || 'Removed dish'))}
        </div>
      )}
      <Btn onClick={() => setOpen(true)}>
        <ListChecks className="w-4 h-4" /> {count ? 'Change the dishes' : emptyLabel}
      </Btn>
      {open && (
        <DishPickerModal catalog={catalog} title={title} allowSections={allowSections}
          itemIds={itemIds} sectionIds={sections}
          onCancel={() => setOpen(false)}
          onDone={v => { onChange(v); setOpen(false) }} />
      )}
    </div>
  )
}

export function DishPickerModal({ catalog, title, allowSections, itemIds, sectionIds, onCancel, onDone }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState({})
  const [itemSet, setItemSet] = useState(() => new Set(itemIds))
  const [sectionSet, setSectionSet] = useState(() => new Set(sectionIds))
  const needle = q.trim().toLowerCase()
  const flip = (set, setter, id) => {
    const next = new Set(set)
    next.has(id) ? next.delete(id) : next.add(id)
    setter(next)
  }
  const count = itemSet.size + sectionSet.size

  return (
    <Modal title={title} onClose={onCancel} dirty={count !== itemIds.length + sectionIds.length || itemIds.some(id => !itemSet.has(id)) || sectionIds.some(id => !sectionSet.has(id))} testid="dish-picker"
      footer={<>
        <Btn kind="main" onClick={() => onDone({ item_ids: [...itemSet], section_ids: [...sectionSet] })}>{count ? 'Use the ' + count + ' chosen' : 'Choose none'}</Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
        {count > 0 && <Btn kind="quiet" className="ml-auto" onClick={() => { setItemSet(new Set()); setSectionSet(new Set()) }}>Untick them all</Btn>}
      </>}>
      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a dish" aria-label="Find a dish" autoFocus={!IS_TOUCH} className={cn(inputCls, 'pl-9')} />
      </label>
      {(catalog?.menus || []).map(m => {
        const sections = m.sections.map(s => ({
          ...s, items: needle ? s.items.filter(i => i.name.toLowerCase().includes(needle)) : s.items,
        })).filter(s => !needle || s.items.length || s.title.toLowerCase().includes(needle))
        if (!sections.length) return null
        return (
          <section key={m.id} className="space-y-1">
            <p className="text-base font-extrabold">{m.name}</p>
            <div className="rounded-xl border divide-y overflow-hidden">
              {sections.map(s => {
                const expanded = needle || open[s.id]
                const whole = !!allowSections && sectionSet.has(s.id)
                const picked = s.items.filter(i => itemSet.has(i.id)).length
                return (
                  <div key={s.id}>
                    {/* kit-ok: a heading that opens its part */}
                    <button type="button" onClick={() => setOpen(o => ({ ...o, [s.id]: !o[s.id] }))} aria-expanded={!!expanded}
                      className="w-full flex items-center gap-2 px-4 min-h-[52px] text-left text-sm touch-manipulation">
                      <span className="flex-1 font-semibold">{s.title}</span>
                      <span className="text-muted-foreground">{whole ? 'All of it' : picked > 0 ? picked + ' chosen' : ''}</span>
                      {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                    {expanded && (
                      <div className="px-4 pb-2">
                        {allowSections && <Check checked={whole} onChange={() => flip(sectionSet, setSectionSet, s.id)} label="The whole section" hint="Dishes added to it later count too." />}
                        {s.items.map(i => <Check key={i.id} checked={itemSet.has(i.id) || whole} disabled={whole} onChange={() => flip(itemSet, setItemSet, i.id)} label={i.name} />)}
                        {!s.items.length && <p className="text-sm text-muted-foreground py-2">No dishes.</p>}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
      {!catalog && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {catalog && !catalog.menus?.length && <p className="text-sm text-muted-foreground">No menus yet.</p>}
    </Modal>
  )
}
