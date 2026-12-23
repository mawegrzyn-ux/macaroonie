// src/components/recipes/History.jsx
//
// Recipe history (inventory.recipe-cost-history, migration 379): the kept
// versions of one recipe, newest first, each with what changed and, with
// Costing view, what it cost when saved (the recipe and its prep recipes as
// they were, at that moment's supplier prices; the current one now) and its
// lines at today's prices.
// Loaded once it is opened (GET /recipes/:id/history), lazy from RecipeEditor.jsx.

import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Chip, ErrorNote } from '@/components/kit'
import { COVERAGE, Fold, Waiting, pounds, perLabel } from './shared'

const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function RecipeHistory(props) {
  return (
    <Fold id="recipe-history" title="History" says="Each change to its ingredients or what it makes, with what it cost that day" testid="recipe-history">
      <Versions {...props} />
    </Fold>
  )
}

function Versions({ recipeId, venueId, stamp }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({
    queryKey: ['recipe-history', recipeId, venueId || null, stamp],
    queryFn: () => api.get('/recipes/' + recipeId + '/history' + (venueId ? '?venue_id=' + venueId : '')),
  })
  if (isLoading) return <Waiting />
  if (error) return <ErrorNote error={error} />
  return (
    <>
      <ul className="divide-y rounded-xl border overflow-hidden">
        {data.versions.map(v => (
          <li key={v.valid_from} className="px-3 py-2 text-sm bg-background space-y-1" data-testid="recipe-version">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{when(v.valid_from)}</span>
              {v.current && <Chip>Now</Chip>}
              {v.coverage_then !== 'full' && <Chip tone="due">{COVERAGE[v.coverage_then] || COVERAGE.none}</Chip>}
            </p>
            <ul className="list-disc pl-5 text-muted-foreground">
              {v.changes.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
            {data.costs_shown && (
              <p data-testid="recipe-version-cost">
                {v.per_unit_then == null ? (v.current ? 'Not costed' : 'Not costed when saved')
                  : <>{pounds(v.per_unit_then)} {perLabel(v.unit)} {v.current ? 'now' : 'when saved'}</>}
                {!v.current && v.per_unit_today_prices != null && (
                  <span className="text-muted-foreground">, {pounds(v.per_unit_today_prices)} {perLabel(v.unit)} at today&apos;s prices</span>
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {data.venue ? 'Costs at ' + data.venue.name + ', at standard prices. ' : ''}
        {data.more ? 'The 50 newest changes are shown; reports have them all. ' : ''}
        {data.versions.some(v => v.seeded) ? 'Changes made before recipe history started weren\'t kept: the first entry is the recipe as it was then, dated at its last change.' : ''}
      </p>
    </>
  )
}
