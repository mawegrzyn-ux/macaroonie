// Website > Booking: how the Booking widget looks on this venue's pages, and
// the way to the rest of it. Where it books is the block's own: the venue
// whose page it is on, unless the block says another.

import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Field, PageLink, Section, Segmented } from '@/components/kit'
import { OnPages, SavePart, usePart } from './parts'

const LOOKS = [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]

export function BookingSection({ config }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = useMemo(() => ({ widget_theme: config.widget_theme || 'light' }), [config])
  const part = usePart({
    id: config.venue_id,
    saved,
    send: (v, venue_id) => api.patch('/website/config', { venue_id, widget_theme: v.widget_theme }),
    done: cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })
  return (
    <div className="space-y-4">
      <Section title="Booking" hint="Guests book a table at this venue wherever its pages have the Booking widget block.">
        <Field group label="On this venue's pages the widget is">
          <Segmented value={part.value.widget_theme} options={LOOKS} onChange={widget_theme => part.set({ widget_theme })} label="Light or dark" />
        </Field>
        <OnPages>To put it on a page, add the Booking widget block.</OnPages>
      </Section>
      <PageLink to="/website/reservations-widget" title="Its colours, words and code" label="Booking widget">
        For every venue at once, with the link and the code for another website.
      </PageLink>
      <SavePart part={part} />
    </div>
  )
}
