// src/components/recipes/Coverage.jsx
//
// What to fix (?fix=1), behind the Recipes tab's sentence "62% of the last
// 30 days' sales can be costed" (inventory phase 3, docs/INVENTORY.md 5.6,
// principle 7: effort follows value): the dishes not costed yet, most sold
// first, each with how to fix it and a button to the place it is fixed: link
// a recipe (the dish's page), finish the recipe (the recipe), add an option
// rule (the Options tab), map another till's item (Item mapping). Then the
// units without a size (MissingSizes.jsx), and folded the share by channel
// (till, kiosk, online, other tills) and by venue.
// The rule is the API's (salesCoverage() in shared/costing.js, GET
// /api/recipes/coverage); pounds only for people with till reports view (as
// in the report subject Recipe coverage), the share of sales for everyone else.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, ErrorNote, Note, Section, ViewOnly, btnCls } from '@/components/kit'
import { SALE_CHANNELS } from '@shared/costing.js'
import { MissingSizes, useMissingSizes } from './MissingSizes'
import { Fold, Frame, VenuePick, Waiting, penceText } from './shared'
import { coverageSentence, soldSays } from './recipeWords'

const SHOW = 8

/** How much of what was sold can be costed, at a venue or every venue. */
export function useCoverage(venueId, enabled = true) {
  const api = useApi()
  return useQuery({
    queryKey: ['recipe-coverage', venueId], enabled,
    queryFn: () => api.get('/recipes/coverage' + (venueId ? '?venue_id=' + venueId : '')),
    placeholderData: prev => prev,
  })
}

const share = p => (p == null ? 'nothing' : p + '%')

export function WhatToFix({ venueId, onVenue, onClose, onOpenDish, onOpenRecipe, onOpenOption, perm }) {
  const [all, setAll] = useState(false)
  // A size typed under Units without a size and not saved: the office's question asks before going on.
  const leave = useLeaveQuestion()
  const { data, isLoading, error } = useCoverage(venueId)
  const { data: sizes } = useMissingSizes()
  const money = !!data?.can?.money
  const dishes = data?.dishes || []
  const shown = all ? dishes : dishes.slice(0, SHOW)
  const open = fn => id => leave(() => fn(id))
  const done = data?.sold && !dishes.length
  return (
    <Frame title="What to fix" says={data ? <span data-testid="recipe-coverage-title">{coverageSentence(data)}</span> : ' '} testid="recipe-coverage-card" tools={(
      <>
        <ViewOnly perm={perm} />
        <VenuePick venueId={venueId} onVenue={onVenue} className="max-w-[14rem]" testid="recipe-coverage-venue" />
        <Btn onClick={() => leave(onClose)} data-testid="recipe-coverage-back"><ChevronLeft className="w-4 h-4" /> All recipes</Btn>
      </>
    )}>
      <ErrorNote error={error} />
      {data?.training_note && <Note tone="info" testid="training-note">{data.training_note}.</Note>}
      {isLoading && <Waiting />}
      {done && <Note tone="done" testid="recipe-coverage-done">Every dish sold can be costed.{sizes?.units?.length ? ' Some units still have no size: see below.' : ''}</Note>}
      {data && !data.sold && <Note tone="info">What is sold on the till, the kiosks, online or another till you have linked shows here when it can&apos;t be costed.</Note>}
      {dishes.length > 0 && (
        <Section title="Dishes that can't be costed yet" hint="The most sold first: the top few make the most difference." bodyClass="p-0 space-y-0">
          <ul className="divide-y rounded-xl border overflow-hidden" data-testid="recipe-coverage-dishes">
            {shown.map(d => (
              <UncostedRow key={d.dish_id || 'n:' + d.name} d={d} money={money} onOpenDish={open(onOpenDish)} onOpenRecipe={open(onOpenRecipe)} onOpenOption={open(onOpenOption)} />
            ))}
          </ul>
          {dishes.length > SHOW && (
            <div className="p-3">
              <Btn onClick={() => setAll(a => !a)} data-testid="recipe-coverage-more">{all ? 'Show the first ' + SHOW : 'Show all ' + dishes.length}</Btn>
            </div>
          )}
        </Section>
      )}
      <MissingSizes />
      {data?.sold && (
        <>
          <Fold id="coverage-where" title="By till and by venue" testid="recipe-coverage-channels"
            says={Object.entries(data.channels).map(([k, c]) => (SALE_CHANNELS[k] || k) + ' ' + share(c.percent)).join(', ')}>
            <dl className="text-sm space-y-1 max-w-sm">
              {Object.entries(data.channels).map(([k, c]) => (
                <div key={k} className="flex justify-between gap-3"><dt>{SALE_CHANNELS[k] || k}</dt><dd className="font-semibold tabular-nums">{share(c.percent)}</dd></div>
              ))}
            </dl>
            {!venueId && data.venues.length > 1 && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Pick a venue to see its own dishes.</p>
                <div className="flex flex-wrap gap-2">
                  {data.venues.map(v => (
                    <Btn key={v.id} onClick={() => onVenue(v.id)} data-testid="recipe-coverage-venue-chip">{v.name} <span className="font-semibold tabular-nums">{share(v.percent)}</span></Btn>
                  ))}
                </div>
              </div>
            )}
          </Fold>
          <Fold id="coverage-how" title="How this is worked out">
            <p className="text-sm">
              A dish sold counts as costed when its recipe where it was sold (the venue, the revenue stream and the order type) has nothing left to fix and its options say what they do.
              {money && <> {penceText(data.costed_pence)} of {penceText(data.total_pence - data.left_out_pence)} sold can be costed.</>}
              {' '}Services, open items, dishes no longer on a menu and test till sales are left out.
            </p>
          </Fold>
        </>
      )}
    </Frame>
  )
}

function UncostedRow({ d, money, onOpenDish, onOpenRecipe, onOpenOption }) {
  const kinds = [...new Set(d.fixes.map(f => f.kind))]
  const recipeFix = d.fixes.find(f => f.kind === 'recipe' && f.recipe_id)
  const optionFix = d.fixes.find(f => f.kind === 'option' && f.option_id && !String(f.option_id).startsWith('v:'))
  const partFix = d.fixes.find(f => f.kind === 'deal' && f.dish_id)
  return (
    <li className="px-4 py-3 space-y-2 bg-background" data-testid="recipe-coverage-dish" data-name={d.name}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span className="flex-1 min-w-[12rem]">
          <span className="block font-semibold break-words">{d.name}</span>
          <span className="block text-sm text-muted-foreground">{soldSays(d)}</span>
        </span>
        <span className="text-sm tabular-nums font-semibold" data-testid="recipe-coverage-value">
          {money ? penceText(d.sales_pence) : d.share_pct != null ? d.share_pct + '% of sales' : ''}
        </span>
      </div>
      <ul className="text-sm text-muted-foreground space-y-0.5">
        {d.fixes.slice(0, 4).map((f, i) => <li key={i}>{f.text}</li>)}
        {d.fixes.length > 4 && <li>and {d.fixes.length - 4} more</li>}
      </ul>
      <div className="flex flex-wrap gap-2">
        {d.dish_id && (kinds.includes('link') || kinds.includes('option')) && (
          <Btn onClick={() => onOpenDish(d.dish_id)} data-testid="recipe-coverage-open-dish">{kinds.includes('link') ? 'Link a recipe' : 'Open the dish'}</Btn>
        )}
        {recipeFix && <Btn onClick={() => onOpenRecipe(recipeFix.recipe_id)} data-testid="recipe-coverage-open-recipe">Open {d.recipe?.name || 'the recipe'}</Btn>}
        {optionFix && <Btn onClick={() => onOpenOption(optionFix.option_id)}>Say what the option does</Btn>}
        {partFix && <Btn onClick={() => onOpenDish(partFix.dish_id)}>Open the dish in the deal</Btn>}
        {kinds.includes('map') && <Link to={d.fixes.some(f => f.source) ? '/integrations/mapping?connection=' + d.fixes.find(f => f.source).source : '/integrations/mapping'} className={btnCls('plain')}>Item mapping</Link>}
      </div>
    </li>
  )
}
