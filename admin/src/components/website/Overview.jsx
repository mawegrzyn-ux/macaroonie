// What the Website page opens on: every part and how it stands, a tile for
// each group of them (partGroups()). A row opens its part. The lines are
// partLine() (websiteWords.js), from what is saved.

import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { isLegalPage } from '@shared/sitePages.js'
import { Section } from '@/components/kit'
import { partGroups, partLine, pagesLine } from './websiteWords'

const ROWS = 'p-0 pb-2 space-y-0'

function Row({ label, line, onClick, testid }) {
  return (
    // kit-ok: the whole row opens the part
    <button type="button" onClick={onClick} data-testid={testid}
      className="w-full min-h-[60px] px-4 py-2 flex items-center gap-3 text-left touch-manipulation hover:bg-accent">
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className={cn('block text-sm break-words line-clamp-2', line?.tone === 'due' ? 'text-amber-800' : 'text-muted-foreground')}>{line?.text || '\u00a0'}</span>
      </span>
      <ChevronRight className="w-5 h-5 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** venuePart: what stands in the venue's tile when the venue has no page yet. */
export function Overview({ site, dns, config, venue, several, pages, venuePart, onOpen }) {
  const api = useApi()
  const navigate = useNavigate()
  const source = config?.opening_hours_source || 'venue'
  // The query the Opening hours part reads, so it opens with the week there.
  const { data: hours } = useQuery({
    queryKey: ['website-hours', venue?.id, source],
    queryFn: () => api.get('/website/opening-hours?venue_id=' + venue.id),
    enabled: !!venue?.id && !!config?.id,
  })
  // And the ones PDF menus and Allergens read.
  const { data: menus } = useQuery({
    queryKey: ['website-menus', venue?.id],
    queryFn: () => api.get('/website/menus?venue_id=' + venue.id),
    enabled: !!venue?.id && !!config?.id,
  })
  const { data: allergens } = useQuery({
    queryKey: ['website-allergens', venue?.id],
    queryFn: () => api.get('/website/allergens?venue_id=' + venue.id),
    enabled: !!venue?.id && !!config?.id,
  })
  const has = { site, config, hours, menus, allergens, dns, legalPages: pages?.filter(isLegalPage) }
  const [ofVenue, ofSite, once] = partGroups({ venueName: venue?.name, several })
  const rows = g => g.parts.map(p => <Row key={p.key} label={p.label} line={partLine(p.key, has)} onClick={() => onOpen(p.key)} testid={'website-row-' + p.key} />)
  return (
    <div className="grid md:grid-cols-2 gap-4 items-start max-w-5xl" data-testid="website-overview">
      <div className="space-y-4">
        {venuePart
          ? <Section title={ofVenue.label}>{venuePart}</Section>
          : <Section title={ofVenue.label} bodyClass={ROWS}>{rows(ofVenue)}</Section>}
        <Section title={once.label} bodyClass={ROWS}>{rows(once)}</Section>
      </div>
      <Section title={ofSite.label} bodyClass={ROWS}>
        <Row label="Pages" line={{ text: pagesLine(pages) }} onClick={() => navigate('/website/builder')} testid="website-row-pages" />
        {rows(ofSite)}
      </Section>
    </div>
  )
}
