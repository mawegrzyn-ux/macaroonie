// How we work, the list: every recipe, and the group's own processes, with
// how long each takes and where it stands. Tapping one opens its steps.

import { useMemo } from 'react'
import { ChevronRight, ListOrdered, Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Chip, EmptyPage, Pick, Segmented, inputCls } from '@/components/kit'
import { StationTag } from './parts'
import { workMatches } from '@shared/work/steps.js'
import { KIND_WORDS, STATUS, timeLine } from './workWords'

const KINDS = [{ value: '', label: 'All' }, { value: 'dish', label: 'Dishes' }, { value: 'prep', label: 'Prep' }, { value: 'own', label: 'Processes' }]
const STATES = [
  { value: '', label: 'With or without steps' }, { value: 'without', label: 'No steps yet' }, { value: 'with', label: 'With steps' },
  { value: 'draft', label: 'Drafts to check' }, { value: 'live', label: 'Checked' }, { value: 'missing', label: 'Something missing' },
]

export const NO_FILTERS = { q: '', kind: '', state: '', station: '' }

/** filters are the page's, so that they are still there on the way back from a dish. */
export function WorkList({ works, stations, filters, onFilters, onOpen }) {
  const { q, kind, state, station } = filters
  const set = key => value => onFilters({ ...filters, [key]: value })
  const byId = useMemo(() => new Map(stations.map(s => [s.id, s])), [stations])
  const shown = works.filter(w => workMatches(w, { q, kind, state, station }))
  if (!works.length) return <EmptyPage icon={ListOrdered} title="No recipes yet" text="The steps of a dish belong to its recipe. Add recipes on the Recipes page, or write a process of your own, such as taking in a delivery." />
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative flex-1 min-w-[12rem] max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
          <input value={q} onChange={e => set('q')(e.target.value)} placeholder="Find a dish" aria-label="Find a dish" className={cn(inputCls, 'pl-9')} data-testid="work-search" />
        </span>
        <Segmented value={kind} options={KINDS} onChange={set('kind')} label="Which kind" />
        <Pick value={state} onChange={set('state')} options={STATES} label="With or without steps" data-testid="work-state" />
        {stations.length > 0 && <Pick value={station} onChange={set('station')} options={[{ value: '', label: 'Any station' }, ...stations.map(s => ({ value: s.id, label: 'At ' + s.name }))]} label="Station" />}
      </div>
      {!shown.length && (
        <div className="flex flex-wrap items-center gap-3 py-2">
          <p className="text-sm text-muted-foreground">Nothing matches.</p>
          <Btn onClick={() => onFilters(NO_FILTERS)} data-testid="work-clear">Clear the search and filters</Btn>
        </div>
      )}
      <div className="rounded-xl border bg-background divide-y overflow-hidden" data-testid="work-list" hidden={!shown.length}>
        {shown.map(w => {
          const s = STATUS[w.status]
          return (
            // kit-ok: the whole row is one tap target
            <button key={w.recipe_id || w.work_id} type="button" onClick={() => onOpen(w)} data-testid="work-row"
              className="w-full min-h-[60px] px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-left hover:bg-muted office:hover:bg-accent touch-manipulation">
              <span className="flex-1 min-w-[12rem]">
                <span className="block text-sm font-semibold break-words">{w.name}</span>
                <span className="block text-xs text-muted-foreground">{[KIND_WORDS[w.kind], w.category, timeLine(w)].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {w.stations.slice(0, 4).map(id => <StationTag key={id} station={byId.get(id)} />)}
                {w.stations.length > 4 && <span className="text-xs text-muted-foreground">and {w.stations.length - 4} more</span>}
              </span>
              <span className="flex items-center gap-2">
                {w.problems > 0 && <Chip tone="due">{w.problems === 1 ? '1 thing missing' : w.problems + ' things missing'}</Chip>}
                <Chip tone={s.tone}>{s.text(w)}</Chip>
                <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
