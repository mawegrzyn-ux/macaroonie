// src/components/recipes/DrinksCard.jsx
//
// Which menu sections are drinks (inventory.drink-cost, 23 Dec 2026), on Menu
// margins' Margins tab: every food and drink section of every menu, ticked
// when it holds drinks. A section nobody has ticked or unticked goes by its
// name, then its menu's (shared/drinks.js). What is ticked goes in drink cost
// %, the rest in food cost %. One Save, sent whole.
//
//   DrinksCard({ canManage })   API GET / PUT /api/menu-margins/drinks

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Check, ErrorNote, SaveRow, Section } from '@/components/kit'

const ticksOf = sections => Object.fromEntries((sections || []).map(s => [s.section_id, s.drink]))

export default function DrinksCard({ canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['menu-margins', 'drinks'], queryFn: () => api.get('/menu-margins/drinks') })
  const [ticks, setTicks] = useState({})
  useEffect(() => { if (data) setTicks(ticksOf(data.sections)) }, [data])
  const save = useMutation({
    mutationFn: () => api.put('/menu-margins/drinks', { sections: data.sections.map(s => ({ section_id: s.section_id, drink: !!ticks[s.section_id] })) }),
    onSuccess: r => { qc.setQueryData(['menu-margins', 'drinks'], r) },
  })
  const sections = data?.sections || []
  const dirty = sections.some(s => !!ticks[s.section_id] !== s.drink)
  const menus = [...new Map(sections.map(s => [s.menu_id, s.menu])).entries()]
  return (
    <Section title="Drinks" hint="Tick the menu sections that are drinks, so food cost % and drink cost % are kept apart." testid="drinks-card">
      {isLoading && <Loader2 className="w-5 h-5 animate-spin" />}
      <ErrorNote error={error} />
      {data && !sections.length && <p className="text-sm text-muted-foreground">No menu sections yet.</p>}
      {menus.map(([id, name]) => (
        <div key={id} data-testid="drinks-menu" data-menu={name}>
          <p className="text-sm font-semibold">{name}</p>
          <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {sections.filter(s => s.menu_id === id).map(s => (
              <Check key={s.section_id} checked={!!ticks[s.section_id]} disabled={!canManage} label={s.title || 'No name'} testid={'drinks-' + s.title}
                onChange={on => setTicks(t => ({ ...t, [s.section_id]: on }))} />
            ))}
          </div>
        </div>
      ))}
      {sections.length > 0 && (
        <p className="text-sm text-muted-foreground">
          The first ticks come from the names of your sections. A meal deal counts where its own section does, drinks in it included. Retail goods are in neither figure.
          A change works the last two weeks out again within minutes; a closed stock period keeps what it was closed with.
        </p>
      )}
      {canManage && sections.length > 0 && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} testid="drinks-save" />}
    </Section>
  )
}
