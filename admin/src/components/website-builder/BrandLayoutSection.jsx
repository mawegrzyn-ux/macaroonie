// Look and layout > How wide your pages are: the width of the page's blocks
// and the space at their sides (theme.spacing), the group's or a venue's own
// look. The rest of the theme is sent back as it is.

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { ErrorNote, Section } from '@/components/kit'
import { Loading, NONE, SavePart, usePart } from '@/components/website/parts'
import { BrandLayoutFields } from './BrandLayoutFields'
import { DEFAULT_BOXED_STEP, DEFAULT_BOXED_STEPS, DEFAULT_CONTAINER_MAX_PX } from './boxedLayout'

const withDefaults = s => ({
  container_max_px: s?.container_max_px ?? DEFAULT_CONTAINER_MAX_PX,
  boxed_step: s?.boxed_step ?? DEFAULT_BOXED_STEP,
  boxed_step_mobile: s?.boxed_step_mobile ?? null,
  boxed_steps: Array.isArray(s?.boxed_steps) && s.boxed_steps.length === DEFAULT_BOXED_STEPS.length ? s.boxed_steps : DEFAULT_BOXED_STEPS.map(x => ({ ...x })),
  section_y_px: s?.section_y_px ?? 72,
  section_y_mobile_px: s?.section_y_mobile_px ?? 48,
  gap_px: s?.gap_px ?? 24,
})

export function BrandLayoutSection({ venueId = null }) {
  const api = useApi()
  const qc = useQueryClient()
  const queryKey = venueId ? ['website-config', venueId] : ['brand-defaults']
  const { data: brand = NONE, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => api.get(venueId ? '/website/config?venue_id=' + venueId : '/website/brand-defaults'),
  })
  const saved = useMemo(() => withDefaults(brand.theme?.spacing), [brand.theme])
  const part = usePart({
    id: venueId || '',
    saved,
    send: (v, id) => {
      const theme = { ...(brand.theme || {}), spacing: { ...(brand.theme?.spacing || {}), ...v } }
      if (id) return api.patch('/website/config?venue_id=' + id, { theme })
      return brand.id ? api.patch('/website/brand-defaults', { theme }) : api.post('/website/brand-defaults', { theme })
    },
    done: (_, id) => {
      qc.invalidateQueries({ queryKey: id ? ['website-config', id] : ['brand-defaults'] })
      qc.invalidateQueries({ queryKey: id ? ['website-configs'] : ['tenant-site'] })
    },
  })
  // Never drawn before the theme is read: its save sends the whole theme back.
  if (isLoading) return <Loading />
  if (error) return <ErrorNote error={error} />
  return (
    <Section title="How wide your pages are">
      <BrandLayoutFields theme={{ spacing: part.value }} setPath={(_, key, value) => part.set({ [key]: value })} />
      <SavePart part={part} label="Save the layout" loose />
    </Section>
  )
}
