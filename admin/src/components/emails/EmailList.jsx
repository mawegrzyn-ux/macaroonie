// components/emails/EmailList.jsx (emails)
//
// Every email a guest gets, by what it is about: how it reads in the inbox,
// whose words it has (the group's own, a venue's own or the standard ones),
// and whether it isn't being sent somewhere. Tapping one opens the designer.
//
// Venues with words of their own, reminders switched off and a service with
// no key are each venue's: with a venue picked only it is asked about, else
// every venue, up to VENUES_ASKED of them (past that the page says to pick
// one). What it all comes to in words is emailWords.js.

import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQueries, useQuery } from '@tanstack/react-query'
import { ChevronRight, Loader2, Mail, Palette } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, ErrorNote, Field, Note, Pick, Section, btnCls } from '@/components/kit'
import { GROUPS } from '@shared/emails/index.js'
import { commonValues, fieldMap, fillLine } from '@shared/emailDesign.js'
import { notSent, offChip, switchedOff, whoseWords } from './emailWords'

const VENUES_ASKED = 12

/** Each venue's own designs and email settings: { designsAt: { [kind]: [names] }, off }. */
export function useVenueEmails(venues, venueId) {
  const api = useApi()
  const asked = venueId ? venues.filter(v => v.id === venueId) : venues.length <= VENUES_ASKED ? venues : []
  const contexts = useQueries({ queries: asked.map(v => ({ queryKey: ['email-context', v.id], queryFn: () => api.get('/email-templates/context?venue_id=' + v.id), staleTime: 30_000 })) })
  const settings = useQueries({ queries: asked.map(v => ({ queryKey: ['email-settings', v.id], queryFn: () => api.get('/email-templates/settings/' + v.id), staleTime: 30_000 })) })
  const designsAt = {}
  asked.forEach((v, i) => {
    for (const d of contexts[i].data?.designs || []) if (d.venue_id === v.id) designsAt[d.kind] = [...(designsAt[d.kind] || []), v.name]
  })
  return {
    designsAt,
    off: notSent(asked.map((v, i) => ({ venue: v.name, id: v.id, settings: settings[i].data }))),
    // Too many to ask about at once: nothing is claimed about any of them.
    unasked: venues.length > 0 && !asked.length,
    error: [...contexts, ...settings].find(q => q.error)?.error || null,
  }
}

function Row({ icon: Icon, title, text, chips, onOpen, kind }) {
  return (
    // kit-ok: the whole row opens the email
    <button type="button" onClick={onOpen} data-testid="email-row" data-kind={kind}
      className="w-full flex items-center gap-3 px-4 py-3 min-h-[64px] text-left hover:bg-accent touch-manipulation">
      <Icon className="w-5 h-5 shrink-0 text-muted-foreground" />
      <span className="flex-1 min-w-0">
        <span className="block text-base font-semibold">{title}</span>
        <span className="block text-sm text-muted-foreground truncate">{text}</span>
      </span>
      <span className="flex flex-wrap justify-end gap-1.5 max-w-[45%]">{chips.map(c => <Chip key={c.label} tone={c.tone}>{c.label}</Chip>)}</span>
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </button>
  )
}

/**
 * ctx: GET /email-templates/context for the venue picked, or the group.
 * at: useVenueEmails()'s answer. onVenue(id | null), onOpen(kind id | 'look').
 */
export function EmailList({ venues, venueId, onVenue, ctx, error, at, me, onOpen, onSettings }) {
  const api = useApi()
  const designs = ctx?.designs || []
  const brand = useMemo(() => commonValues(ctx?.brand), [ctx?.brand])
  // A week's failures, said here so nobody has to go and look.
  const { data: week } = useQuery({
    queryKey: ['email-monitoring', 'summary', '', 7], queryFn: () => api.get('/email-monitoring/summary?days=7'), staleTime: 60_000,
  })
  const failed = (week?.local?.failed ?? 0) + (week?.local?.bounced ?? 0)
  const venueName = venues.find(v => v.id === venueId)?.name || null

  return (
    <div className="space-y-4" data-testid="email-list">
      {at.off.all.map(({ id, venue, why }) => (
        <Note key={id} tone="late" testid="email-cant-send">
          <span className="flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[14rem]"><strong>No emails go out from {venue}.</strong> Its own email service isn&apos;t set up: {why}.</span>
            <Btn className="text-foreground" onClick={() => onSettings(id)}>Set it up</Btn>
          </span>
        </Note>
      ))}
      {failed > 0 && (
        <Note tone="late" testid="email-week-failed">
          {/* Counted for the whole group, so the page opens on every venue. */}
          <span className="flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[14rem]"><strong>{failed} {failed === 1 ? 'email' : 'emails'} failed in the last 7 days.</strong> Tests count too.</span>
            <Link to="/email-monitoring?venue=every" className={btnCls('plain', 'text-foreground')} data-testid="email-week-which">See which, and why</Link>
          </span>
        </Note>
      )}
      {venues.length > 1 && (
        <Field label="Show the words sent at" hint={at.unasked ? 'Pick a venue to see whether it has words of its own, and whether its reminders go out.' : undefined}>
          <Pick value={venueId || ''} label="Show the words sent at" onChange={v => onVenue(v || null)} data-testid="email-location" className="max-w-full"
            options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
        </Field>
      )}
      <ErrorNote error={error || at.error} />
      {!ctx && !error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {ctx && GROUPS.map(g => (
        <Section key={g.area} title={g.label} bodyClass="p-2 space-y-0 divide-y"
          hint={switchedOff(g.area, me?.enabled_modules) ? g.label + (/s$/.test(g.label) ? ' are' : ' is') + ' switched off for your group.' : undefined}>
          {g.kinds.map(k => {
            const groupRow = designs.find(d => d.kind === k.id && !d.venue_id)
            const venueRow = venueId ? designs.find(d => d.kind === k.id && d.venue_id === venueId) : null
            const shown = venueRow || groupRow || k.builtIn
            const sample = { ...brand, ...(k.sample?.fields || {}), ...(venueName ? { venue_name: venueName } : {}) }
            const off = offChip(at.off.byKind[k.id], venues.length, !!venueId)
            return (
              <Row key={k.id} kind={k.id} icon={Mail} title={k.label} onOpen={() => onOpen(k.id)}
                text={fillLine(shown.subject, sample, fieldMap(k.fields)) || 'No subject yet'}
                chips={[...(off ? [{ label: off, tone: 'due' }] : []),
                  ...whoseWords({ groupRow, venueRow, atVenue: !!venueId, ownAt: k.venue === false ? [] : at.designsAt[k.id] })]} />
            )
          })}
        </Section>
      ))}
      {ctx && (
        <Section title="Round every email" bodyClass="p-2 space-y-0">
          <Row kind="look" icon={Palette} title="The look" text="Your logo at the top, your details at the foot, and the fonts" onOpen={() => onOpen('look')}
            chips={[ctx.look ? { label: 'Your own look', tone: 'info' } : { label: 'Standard look', tone: 'plain' }]} />
        </Section>
      )}
    </div>
  )
}
