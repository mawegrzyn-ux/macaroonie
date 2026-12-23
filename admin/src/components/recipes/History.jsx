// src/components/recipes/History.jsx
//
// Recipe history (inventory.recipe-cost-history, migration 379): the kept
// versions of one recipe, newest first, each with what changed and, with
// Costing view, what it cost when saved (the recipe and its prep recipes as
// they were, at that moment's supplier prices; the current one now) and its
// lines at today's prices.
// Loaded on a tap (GET /recipes/:id/history), lazy from RecipeEditor.jsx.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { History as HistoryIcon, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ErrorNote } from '@/components/staff/shared'
import { Card, btn } from '@/components/purchasing/shared'
import { CoverageBadge, pounds, perLabel } from './shared'

const when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function RecipeHistory({ recipeId, venueId, stamp }) {
  const api = useApi()
  const [open, setOpen] = useState(false)
  const { data, isLoading, error } = useQuery({
    queryKey: ['recipe-history', recipeId, venueId || null, stamp],
    queryFn: () => api.get('/recipes/' + recipeId + '/history' + (venueId ? '?venue_id=' + venueId : '')),
    enabled: open,
  })
  return (
    <Card title="History" actions={!open && (
      <button type="button" className={cn(btn.outline, 'h-12')} onClick={() => setOpen(true)} data-testid="recipe-history-open">
        <HistoryIcon className="w-4 h-4" />Show
      </button>
    )}>
      {!open ? (
        <p className="text-sm text-muted-foreground">
          Each change to its lines, portions or what it makes is kept, with what it cost on that day. Tap Show to see them.
        </p>
      ) : isLoading ? (
        <div className="py-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <div className="space-y-2" data-testid="recipe-history">
          {data.venue && <p className="text-xs text-muted-foreground">Costs at {data.venue.name}, at standard prices.</p>}
          <ul className="space-y-2">
            {data.versions.map(v => (
              <li key={v.valid_from} className="rounded-lg border px-3 py-2 text-sm" data-testid="recipe-version">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{when(v.valid_from)}</span>
                  {v.current && <span className="text-xs rounded-full border px-2 py-0.5">Now</span>}
                  <CoverageBadge coverage={v.coverage_then} />
                </div>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {v.changes.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
                {data.costs_shown && (
                  <p className="mt-1" data-testid="recipe-version-cost">
                    {v.per_unit_then == null ? (v.current ? 'Not costed' : 'Not costed when saved')
                      : <>{pounds(v.per_unit_then)} {perLabel(v.unit)} {v.current ? 'now' : 'when saved'}</>}
                    {!v.current && v.per_unit_today_prices != null && (
                      <span className="text-muted-foreground"> · {pounds(v.per_unit_today_prices)} {perLabel(v.unit)} at today&apos;s prices</span>
                    )}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {data.more && <p className="text-xs text-muted-foreground">The 50 newest changes are shown; reports have them all.</p>}
          {data.versions.some(v => v.seeded) && (
            <p className="text-xs text-muted-foreground">
              Recipe history started on 22 Dec 2026. Changes made before then weren&apos;t kept, so the first entry is the recipe as it was on that day.
            </p>
          )}
        </div>
      )}
    </Card>
  )
}
