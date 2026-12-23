// Website > Visitor numbers: Google Analytics and the Meta Pixel, and the
// group's own social pages.

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { ErrorNote, Field, Section, inputCls } from '@/components/kit'
import { Loading, NONE, SavePart, usePart } from './parts'
import { SOCIAL_PLATFORMS, socialProblem } from './partsWords'

/** The boxes for the social pages, a venue's or the group's. */
export function SocialBoxes({ links, onChange }) {
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      {SOCIAL_PLATFORMS.map(p => (
        <Field key={p.key} label={p.label}>
          <input inputMode="url" autoCapitalize="none" value={links?.[p.key] || ''} placeholder={p.placeholder}
            onChange={e => onChange({ ...links, [p.key]: e.target.value })} className={inputCls} />
        </Field>
      ))}
    </div>
  )
}

export function BrandAnalyticsSection() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: brand = NONE, isLoading, error } = useQuery({ queryKey: ['brand-defaults'], queryFn: () => api.get('/website/brand-defaults') })
  const saved = useMemo(() => ({
    ga4_measurement_id: brand.ga4_measurement_id ?? '',
    fb_pixel_id: brand.fb_pixel_id ?? '',
    social_links: brand.social_links ?? {},
  }), [brand])
  const part = usePart({
    saved,
    send: v => {
      const body = { ...v, ga4_measurement_id: v.ga4_measurement_id.trim() || null, fb_pixel_id: v.fb_pixel_id.trim() || null }
      return brand.id ? api.patch('/website/brand-defaults', body) : api.post('/website/brand-defaults', body)
    },
    done: () => qc.invalidateQueries({ queryKey: ['brand-defaults'] }),
  })
  const { value: v, set } = part
  if (isLoading) return <Loading />
  if (error) return <ErrorNote error={error} />
  return (
    <div className="space-y-4">
      <Section title="Visitor numbers" hint="Counted on your live website once you publish. The preview never counts, so your own checks aren't in the numbers.">
        <Field label="Google Analytics" hint="The measurement ID, from Google Analytics under Admin, Data streams.">
          <input value={v.ga4_measurement_id} onChange={e => set({ ga4_measurement_id: e.target.value })} maxLength={50} placeholder="G-XXXXXXXXXX" className={inputCls} />
        </Field>
        <Field label="Meta Pixel" hint="For Facebook and Instagram adverts. The number is in Meta's Events Manager.">
          <input value={v.fb_pixel_id} onChange={e => set({ fb_pixel_id: e.target.value })} maxLength={50} inputMode="numeric" placeholder="1234567890" className={inputCls} />
        </Field>
      </Section>
      <Section title="Your social pages" hint="For every venue. A venue with a page of its own has it under Contact, and that one is used there.">
        <SocialBoxes links={v.social_links} onChange={social_links => set({ social_links })} />
      </Section>
      <SavePart part={part} refused={socialProblem(v.social_links)} />
    </div>
  )
}
