// pages/ReservationsWidget.jsx
//
// Booking widget (/website/reservations-widget, migration 241): how the
// booking widget looks and what it says, for every venue, beside the widget
// itself. Every Booking widget block and every copy on another website takes
// these unless the block says otherwise. Another website gets it from Put it
// on another website (components/website/WidgetCode.jsx).
//
// The address is under /website on purpose: nginx sends everything that
// starts with /reservations to the API (the guests' widget), so a page at
// /reservations-widget would be the API's 404 on a reload.
//
// Kept in tenant_site.widget_settings (one JSONB column), read and saved with
// GET and PATCH /website/tenant-site.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { usePageVenue } from '@/components/layout/venue'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { FontPicker } from '@/components/website-builder/FontPicker'
import { LinkCatalogProvider, LinkPicker } from '@/components/website-builder/LinkPicker'
import { useWebsiteNames } from '@/components/website-builder/siteNames'
import { Box, ColourRow, Fold, Line, Rows, Slide, Words } from '@/components/website-builder/editors/parts'
import { ThemeColourPicker } from '@/components/website-builder/ThemeColourPicker'
import { Btn, Check, ErrorNote, Field, PageHeader, ViewOnly, inputCls } from '@/components/kit'
import { NONE, OfficeLink, OnOff, SavePart, usePart } from '@/components/website/parts'
import { WidgetCode } from '@/components/website/WidgetCode'
import { BIGGER_PARTY, WIDGET_DEFAULTS, buildEmbedSrc } from '@/components/website/widgetAddress'
import { buttonsProblem } from '@/components/website/partsWords'
import { FONT_OPTIONS } from '@shared/fonts.js'
import { usingLine } from '@shared/businessNames.js'

const NO_VENUES = []
// A button after booking goes to a page or another website: the widget is a
// page of its own, with no parts or pop-ups to go to.
const BUTTON_LINKS = { currentBlocks: [], currentLabel: null, currentPath: null, homeBlocks: [], venueSlug: null, venueId: null, popups: false }
const FILL_INS = [
  ['{{guest_name}}', 'Their name'], ['{{date}}', 'The day'], ['{{time}}', 'The time'], ['{{covers}}', 'How many guests'],
  ['{{venue_name}}', 'The venue'], ['{{reference}}', 'The booking reference'], ['{{email}}', 'Their email'],
]

function FontRow({ label, hint, value, onChange, placeholder }) {
  return <Field group label={label} hint={hint}><FontPicker fonts={FONT_OPTIONS} value={value} onChange={onChange} placeholder={placeholder} /></Field>
}

/** A fold whose settings are locked for View only: it still opens. */
function Part({ locked, children, ...fold }) {
  return <Fold {...fold}><ReadOnlyFieldset disabled={locked}><div className="space-y-4">{children}</div></ReadOnlyFieldset></Fold>
}

/** The words after a booking, with what fills itself in put where the cursor is. */
function AfterWords({ value, onChange }) {
  const box = useRef(null)
  function putIn(word) {
    const el = box.current
    const from = el?.selectionStart ?? value.length, to = el?.selectionEnd ?? value.length
    onChange(value.slice(0, from) + word + value.slice(to))
    requestAnimationFrame(() => { if (el) { el.focus(); el.selectionStart = el.selectionEnd = from + word.length } })
  }
  return (
    <div className="space-y-2">
      <Field label="Words under the booking" hint="Written as HTML: paragraphs, bold, lists and links.">
        <textarea ref={box} value={value} onChange={e => onChange(e.target.value)} rows={5} maxLength={5000}
          placeholder={'<p>See you soon, {{guest_name}}!</p>'} className={cn(inputCls, 'h-auto py-2')} />
      </Field>
      <Field group label="Put in, filled in for each guest">
        <div className="flex flex-wrap gap-2">
          {FILL_INS.map(([word, name]) => <Btn key={word} onClick={() => putIn(word)}>{name}</Btn>)}
        </div>
      </Field>
    </div>
  )
}

/** The widget as guests see it, a moment after the last change: a letter typed doesn't start it again. */
function Preview({ src, fresh }) {
  const [shown, setShown] = useState(src)
  useEffect(() => { const t = setTimeout(() => setShown(src), 600); return () => clearTimeout(t) }, [src])
  return <iframe key={fresh} src={shown} title="Booking widget preview" className="w-full h-full rounded-xl border bg-white" data-testid="rw-preview" />
}

function BookingWidgetPage() {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('website')
  const { canManage } = perm
  const { data: site = NONE, isLoading, error } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site') })
  const { data: venues = NO_VENUES } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues'), staleTime: 60_000 })
  // The settings are every venue's; the venue in the bar is the one shown.
  const [venueId] = usePageVenue(venues, { keepsWork: true })
  // The group's website name, read live (shared/businessNames.js): what an empty name shows.
  const { data: names } = useWebsiteNames()
  const [sharing, setSharing] = useState(false)
  const [fresh, setFresh] = useState(0)   // the widget starts again after a save, from what is kept

  const saved = useMemo(() => ({ ...WIDGET_DEFAULTS, ...(site.widget_settings || {}) }), [site.widget_settings])
  const part = usePart({
    saved,
    // An empty box is kept as nothing, so the widget uses its own.
    send: v => api.patch('/website/tenant-site', { widget_settings: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === '' ? null : x])) }),
    done: () => { setFresh(n => n + 1); return qc.invalidateQueries({ queryKey: ['tenant-site'] }) },
  })
  const { value: v } = part
  const set = k => x => part.set({ [k]: x })
  const address = (id, settings) => buildEmbedSrc({ tenantId: site.tenant_id, subdomain: site.subdomain_slug, venueId: id, settings, theme: site.theme })
  const bigger = v.large_party_text?.trim() !== '' || !v.large_party_text   // a single space hides the line
  const ctas = v.confirmation_ctas || []

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="reservations-widget-page">
      <PageHeader title="Booking widget" says={<span data-testid="rw-intro">{'How guests book on your website' + (venues.length > 1 ? ', the same at every venue.' : '.')}</span>}>
        <ViewOnly perm={perm} />
        <OfficeLink to="/website/builder" testid="rw-page-builder-link">Page builder</OfficeLink>
        {venues.length > 0 && !isLoading && !error && <Btn onClick={() => setSharing(true)} data-testid="rw-share">Put it on another website</Btn>}
      </PageHeader>
      {isLoading && <div className="px-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>}
      {error && <div className="px-6"><ErrorNote error={error} /></div>}
      {!isLoading && !error && (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden">
          <div className="md:w-[25rem] xl:w-[30rem] shrink-0 flex flex-col min-h-0">
            <div className="flex-1 md:overflow-y-auto px-4 sm:px-6 pt-1 pb-6">
              <ReadOnlyFieldset disabled={!canManage}>
                <div className="space-y-4 pb-2">
                  <OnOff title="Your name at the top" checked={v.header_show !== false} onChange={set('header_show')} />
                  {v.header_show !== false && (
                    <>
                      <div>
                        <Line label="Name" hint="Empty: your website's name." value={v.header_text} onChange={set('header_text')} maxLength={120} placeholder={names?.website?.name || ''} />
                        {!v.header_text && usingLine(names?.website) && <p className="text-sm text-muted-foreground mt-1" data-testid="widget-header-using">{usingLine(names.website)}</p>}
                      </div>
                      <Line label="Line under it" value={v.subheader_text} onChange={set('subheader_text')} maxLength={160} placeholder="Book a table" />
                    </>
                  )}
                  <OnOff title="A line for bigger parties" hint="Under the number of guests." checked={bigger} onChange={on => set('large_party_text')(on ? BIGGER_PARTY : ' ')} />
                  {bigger && <Words label="What it says" rows={2} value={v.large_party_text} onChange={set('large_party_text')} maxLength={300} placeholder={BIGGER_PARTY} />}
                </div>
              </ReadOnlyFieldset>
              <div>

                <Part locked={!canManage} id="widget-colours" title="Button, lines and corners" says="The colours and how round the corners are.">
                  <ColourRow label="Button" none="Your brand" hint="As usual: your main brand colour." value={v.button_bg} onChange={set('button_bg')} />
                  <ColourRow label="Words on the button" none="White" hint="As usual: white." value={v.button_fg} onChange={set('button_fg')} />
                  <Slide label="Corners of the button" min={0} max={40} value={v.button_radius_px ?? 8} onChange={set('button_radius_px')} />
                  <ColourRow label="Lines" hint="Round the boxes and choices. As usual: your website's lines." value={v.border_colour} onChange={set('border_colour')} />
                  <Slide label="Corners of the boxes" min={0} max={40} value={v.card_radius_px ?? 8} onChange={set('card_radius_px')} />
                </Part>

                <Part locked={!canManage} id="widget-letters" title="Letters" says="The words, the calendar and the times.">
                  <FontRow label="Font" hint="As usual: your brand's font for text." value={v.font_family} onChange={set('font_family')} placeholder={site.font_family || 'Your brand\'s font'} />
                  <Slide label="Size" min={11} max={22} value={v.font_size_px ?? 16} onChange={set('font_size_px')} />
                  <FontRow label="Font of the calendar" value={v.font_calendar_family} onChange={set('font_calendar_family')} placeholder="The font above" />
                  <Slide label="Size in the calendar" min={10} max={28} value={v.font_calendar_size_px ?? 15} onChange={set('font_calendar_size_px')} />
                  <FontRow label="Font of the times" value={v.font_slots_family} onChange={set('font_slots_family')} placeholder="The font above" />
                  <Slide label="Size of the times" min={10} max={28} value={v.font_slots_size_px ?? 14} onChange={set('font_slots_size_px')} />
                </Part>

                <Part locked={!canManage} id="widget-days" title="Colours of the days" says="Days with tables free, and closed days.">
                  <ColourRow label="Open days" value={v.cal_open_bg} onChange={set('cal_open_bg')} />
                  <ColourRow label="Open days, the number" value={v.cal_open_fg} onChange={set('cal_open_fg')} />
                  <ColourRow label="Open days, the line round" value={v.cal_open_border} onChange={set('cal_open_border')} />
                  <ColourRow label="Closed days" value={v.cal_closed_bg} onChange={set('cal_closed_bg')} />
                  <ColourRow label="Closed days, the number" value={v.cal_closed_fg} onChange={set('cal_closed_fg')} />
                  <ColourRow label="Closed days, the line round" value={v.cal_closed_border} onChange={set('cal_closed_border')} />
                </Part>

                <Part locked={!canManage} id="widget-thanks" title="After booking" says="What a guest sees once the table is theirs.">
                  <Line label="Heading" value={v.confirmation_heading} onChange={set('confirmation_heading')} maxLength={200} placeholder="You're booked!" />
                  <AfterWords value={v.confirmation_body_html || ''} onChange={set('confirmation_body_html')} />
                  <Field group label="Buttons under the words">
                    <LinkCatalogProvider value={BUTTON_LINKS}>
                      <Rows items={ctas} onChange={set('confirmation_ctas')} name="button" add="Add a button" max={4} empty="No buttons."
                        fresh={() => ({ label: '', url: '', bg: 'primary', fg: '' })}
                        render={(cta, put) => (
                          <>
                            <Box name="Words on the button" value={cta.label} maxLength={80} onChange={x => put({ ...cta, label: x })} />
                            <LinkPicker value={cta.url} onChange={x => put({ ...cta, url: x })} placeholder="Where it goes" />
                            <Field group label="Its colour"><ThemeColourPicker value={cta.bg} onChange={x => put({ ...cta, bg: x })} noneLabel="As usual" /></Field>
                            <Field group label="Its words"><ThemeColourPicker value={cta.fg} onChange={x => put({ ...cta, fg: x })} noneLabel="As usual" /></Field>
                          </>
                        )} />
                    </LinkCatalogProvider>
                  </Field>
                </Part>

                <Part locked={!canManage} id="widget-support" title="For Macaroonie support" says={v.debug_enabled ? 'On: guests see it too.' : 'Off.'}>
                  <Check checked={!!v.debug_enabled} onChange={set('debug_enabled')} label="Show how the widget is set up" hint="Shows its workings at the top, to guests too. Leave it off unless support asks." />
                </Part>
              </div>
            </div>
            <div className="px-4 sm:px-6 py-3 border-t empty:hidden"><SavePart part={part} refused={buttonsProblem(ctas)} loose /></div>
          </div>
          <div className="flex-1 min-w-0 min-h-[44rem] md:min-h-0 flex flex-col gap-2 pl-4 pr-4 sm:pr-6 md:pl-0 pb-6">
            <p className="text-sm text-muted-foreground">{venues.length > 1 ? 'What guests see at ' + (venues.find(x => x.id === venueId)?.name || 'your venue') : 'What guests see'}{part.dirty ? ', with your changes. Guests get them once you save.' : ''}</p>
            {venueId
              ? <Preview fresh={fresh} src={address(venueId, v)} />
              : <p className="text-sm text-muted-foreground">Add a venue first, on the Venues page.</p>}
          </div>
        </div>
      )}
      {sharing && <WidgetCode venues={venues} venueId={venueId} addressOf={id => address(id, part.dirty ? saved : v)} unsaved={part.dirty} onClose={() => setSharing(false)} />}
    </div>
  )
}

export default inRole('website', 'Booking widget', BookingWidgetPage)
