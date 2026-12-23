// The header and the footer every page of the website shares (Website >
// Header, Footer): tenant_site.header_config and footer_config. A page can
// have its own instead, or none (its details in the Page builder).

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { ErrorNote, Section } from '@/components/kit'
import { Loading, NONE, SavePart, usePart } from '@/components/website/parts'
import { LinkCatalogProvider } from './LinkPicker'
import { SiteNamesContext, useWebsiteNames } from './siteNames'

export function SharedChrome({ field, title, hint, currentLabel, saveLabel, Editor }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: site = NONE, isLoading, error } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site') })
  // The group's names (siteNames.js), for the editor's name lines: both are
  // drawn with the Brand name.
  const { data: names = null } = useWebsiteNames()
  const part = usePart({
    id: field,
    saved: site[field] || NONE,
    send: v => api.patch('/website/tenant-site', { [field]: v }),
    done: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })
  const catalog = useMemo(() => ({
    currentBlocks: [], currentLabel, currentPath: null, homeBlocks: site.home_blocks || [], venueSlug: null, venueId: null,
  }), [site.home_blocks, currentLabel])
  if (isLoading) return <Loading />
  if (error) return <ErrorNote error={error} />
  return (
    <SiteNamesContext.Provider value={names}>
      <LinkCatalogProvider value={catalog}>
        <div className="space-y-4">
          <Section title={title} hint={hint}><Editor data={part.value} onChange={part.set} /></Section>
          <SavePart part={part} label={saveLabel} />
        </div>
      </LinkCatalogProvider>
    </SiteNamesContext.Provider>
  )
}
