// src/pages/Rota.jsx
//
// Weekly rota (/rota, `rota` module): staff as rows, days as columns.
// Day-parts mode = ON/OFF per shift; hourly mode = start/end periods.
// Below the grid: hours and pay per person (with overrides and "Fill Cash
// Recon wages") for people with `rota_pay`, and tips (pots, shares, moves)
// for people with `rota_tips`; each shows on its own. Components live in components/staff/rota.jsx and are shared
// with the Rota dashboard widgets.

import { useState } from 'react'
import { useWeekNav } from '@/components/cashRecon/widgets'
import { useVenues, useVenueChoice } from '@/components/staff/shared'
import { RotaGrid, RotaPayTable, RotaTipsTable, useRotaPerms, useRotaWeek } from '@/components/staff/rota'
import { rotaSentence } from '@/components/staff/rotaWords'
import { PayHeader, TipsHeader } from '@/components/staff/rotaWidgets'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { usePermission } from '@/hooks/usePermission'
import { PageHeader, Section, ViewOnly } from '@/components/kit'
import { inRole } from '@/components/InRole'

function Rota() {
  const { data: venues = [], isSuccess: venuesLoaded } = useVenues()
  const [venueId, setVenueId] = useVenueChoice(venues)
  const { ctx, element: weekNav, setWeekStart } = useWeekNav()
  // ?venue=&week= from a link (Pepper's open_page, lib/deepLink.js): set once,
  // a venue only when it is one of the tenant's.
  useDeepLink('/rota', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueId(l.venue)
      if (l.week) setWeekStart(l.week)
    },
  })
  usePepperPage({ venueId, week: ctx.weekStart })
  const perm = usePermission('rota')
  const { data: week } = useRotaWeek(venueId, ctx.weekStart)
  const [draft, setDraft] = useState(null) // what is on the grid and not saved yet
  const { canEditRota, canSeePay, canEditPay, canSeeTips, canEditTips } = useRotaPerms()

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Rota" says={week ? rotaSentence(draft ? { ...week, entries: draft } : week) + (draft ? ' Not saved yet.' : '') : ' '}>
        <ViewOnly perm={perm} />
        {weekNav}
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        {venueId && (
          <div className="px-4 sm:px-6 pt-1 pb-10 space-y-6">
            <RotaGrid venueId={venueId} weekStart={ctx.weekStart} canEdit={canEditRota} onDraft={setDraft} />
            {(canSeePay || canSeeTips) && (
              <div className={canSeePay && canSeeTips ? 'grid gap-6 xl:grid-cols-2' : 'grid gap-6'}>
                {canSeePay && (
                  <Section title="Hours and pay" actions={<PayHeader venueId={venueId} ctx={ctx} />}>
                    <RotaPayTable venueId={venueId} weekStart={ctx.weekStart} canEdit={canEditPay} />
                  </Section>
                )}
                {canSeeTips && (
                  <Section title="Tips" actions={<TipsHeader venueId={venueId} ctx={ctx} />}>
                    <RotaTipsTable venueId={venueId} weekStart={ctx.weekStart} canEdit={canEditTips} />
                  </Section>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default inRole('rota', 'Rota', Rota)
