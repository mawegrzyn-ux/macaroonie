// Website > Venues page: the list of the group's venues guests can open,
// and where a booking made from a page that isn't one venue's goes.

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Field, Pick, Section, inputCls } from '@/components/kit'
import { OnOff, SavePart, usePart } from './parts'

const HEADING = 'Our locations'

export function TenantLocationsSection({ tenantSite }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const saved = useMemo(() => ({
    heading: tenantSite.locations_heading || HEADING,
    intro: tenantSite.locations_intro || '',
    hide: !!tenantSite.hide_locations_index,
    venue: tenantSite.default_widget_venue_id || '',
  }), [tenantSite])
  const part = usePart({
    saved,
    send: v => api.patch('/website/tenant-site', {
      locations_heading: v.heading || null,
      locations_intro: v.intro || null,
      hide_locations_index: v.hide,
      default_widget_venue_id: v.venue || null,
    }),
    done: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })
  const { value: v, set } = part
  return (
    <div className="space-y-4">
      <Section title="Venues page" hint="One page that lists every venue, for guests who haven't picked one. With one venue there is no list: guests go straight to it.">
        <OnOff title="Guests can open the list" hint={v.hide ? 'The page is off, and the footer leaves your venues out.' : 'It is at /locations on your website. The footer lists your venues too.'}
          checked={!v.hide} onChange={on => set({ hide: !on })} />
        {!v.hide && (
          <>
            <Field label="Its heading">
              <input value={v.heading} onChange={e => set({ heading: e.target.value })} maxLength={200} placeholder={HEADING} className={inputCls} />
            </Field>
            <Field label="A line or two under it" hint="Leave it empty for none.">
              <textarea value={v.intro} onChange={e => set({ intro: e.target.value })} rows={3} className={cn(inputCls, 'h-auto py-2')} />
            </Field>
          </>
        )}
      </Section>
      <Section title="Booking from the home page" hint="For a Booking widget on a page that isn't one venue's. On a venue's own page it always books there.">
        <Field label="A guest books at">
          <Pick value={v.venue} onChange={x => set({ venue: x })} label="A guest books at"
            options={[{ value: '', label: 'The venue they pick' }, ...venues.map(x => ({ value: x.id, label: x.name }))]} />
        </Field>
      </Section>
      <SavePart part={part} />
    </div>
  )
}
