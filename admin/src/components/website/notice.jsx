// Website > Notice across the site: a strip at the top of every page of the site. It shows as
// soon as it is saved, live and preview, with no publish (SITE_BANNER_FIELDS
// in shared/siteConfig.js).

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { LinkCatalogProvider, LinkPicker } from '@/components/website-builder/LinkPicker'
import { ErrorNote, Field, Section, Segmented, inputCls } from '@/components/kit'
import { Loading, NONE, OnOff, SavePart, usePart } from './parts'
import { NOTICE_KINDS, noticeProblem } from './partsWords'

// The strip's own colours (api/src/views/site/shared/head.eta).
const LOOK = {
  info: { background: '#eef6ff', color: '#1e40af', borderColor: '#bfdbfe' },
  warn: { background: '#fff7ed', color: '#9a3412', borderColor: '#fdba74' },
  alert: { background: '#fef2f2', color: '#991b1b', borderColor: '#fecaca' },
}
// The strip is on every page: its link has no page of its own to go to a part of.
const NOT_ON_A_PAGE = { currentBlocks: [], currentLabel: null, currentPath: null, homeBlocks: [], venueSlug: null, venueId: null }
const KINDS = NOTICE_KINDS.map(k => ({ ...k, testid: 'banner-severity-' + k.value }))

export function BrandBannerSection() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: brand = NONE, isLoading, error } = useQuery({ queryKey: ['brand-defaults'], queryFn: () => api.get('/website/brand-defaults') })
  const saved = useMemo(() => ({
    banner_enabled: !!brand.banner_enabled,
    banner_text: brand.banner_text ?? '',
    banner_link_url: brand.banner_link_url ?? '',
    banner_link_text: brand.banner_link_text ?? '',
    banner_severity: brand.banner_severity ?? 'info',
  }), [brand])
  const part = usePart({
    saved,
    send: v => {
      const body = { ...v, banner_text: v.banner_text || null, banner_link_url: v.banner_link_url || null, banner_link_text: v.banner_link_text || null }
      return brand.id ? api.patch('/website/brand-defaults', body) : api.post('/website/brand-defaults', body)
    },
    done: () => { for (const key of ['tenant-site', 'brand-defaults']) qc.invalidateQueries({ queryKey: [key] }) },
  })
  const { value: v, set } = part
  if (isLoading) return <Loading />
  if (error) return <ErrorNote error={error} />
  return (
    <div className="space-y-4" data-testid="emergency-banner-section">
      <Section title="Notice across the site" hint="A strip across the top of every page, every venue's too. Guests see it as soon as you save: there is nothing to publish.">
        <OnOff title="Show the notice" checked={v.banner_enabled} onChange={on => set({ banner_enabled: on })} />
        {v.banner_enabled && (
          <>
            <Field label="What it says">
              <input value={v.banner_text} onChange={e => set({ banner_text: e.target.value })} maxLength={500} placeholder="We are closed on 25 December" className={inputCls} />
            </Field>
            <Field group label="It is">
              <Segmented value={v.banner_severity} options={KINDS} onChange={x => set({ banner_severity: x })} label="What kind of notice" />
            </Field>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field group label="Tapping it opens" hint="Leave it empty for no link.">
                <LinkCatalogProvider value={NOT_ON_A_PAGE}>
                  <LinkPicker value={v.banner_link_url} onChange={x => set({ banner_link_url: x })} placeholder="Nothing" />
                </LinkCatalogProvider>
              </Field>
              {v.banner_link_url && (
                <Field label="The words to tap">
                  <input value={v.banner_link_text} onChange={e => set({ banner_link_text: e.target.value })} maxLength={100} placeholder="Learn more" className={inputCls} />
                </Field>
              )}
            </div>
            {v.banner_text.trim() && (
              <div>
                <p className="text-sm font-medium mb-1">Guests see</p>
                <p className="rounded-lg border px-4 py-2.5 text-center text-sm font-medium break-words" style={LOOK[v.banner_severity] || LOOK.info} data-testid="notice-preview">
                  {v.banner_text}
                  {v.banner_link_url && <span className="ml-3 underline font-bold">{v.banner_link_text || 'Learn more'}</span>}
                </p>
              </div>
            )}
          </>
        )}
      </Section>
      <SavePart part={part} refused={noticeProblem(v)} />
    </div>
  )
}
