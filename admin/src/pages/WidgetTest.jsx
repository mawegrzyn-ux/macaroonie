// src/pages/WidgetTest.jsx
// Try the booking widget (/widget-test): book as a guest would, on the
// office's own copy of the flow (components/widget/BookingWidget.jsx), and
// send a booking email to yourself. A booking made here is a real one.

import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { inRole } from '@/components/InRole'
import BookingWidget from '@/components/widget/BookingWidget'
import { ColourPicker } from '@/components/ColourPicker'
import { usePageVenue } from '@/components/layout/venue'
import { Btn, DateButton, ErrorNote, Field, Note, PageHeader, PageLink, Pick, Section, Segmented, inputCls } from '@/components/kit'

const NO_VENUES = []
const HEX = /^#[0-9a-fA-F]{6}$/
const GUESTS = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ value: n, label: n + (n === 1 ? ' guest' : ' guests') }))
const LOOKS = [{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]
const EMAILS = [
  { value: 'confirmation', label: 'Booking confirmed' }, { value: 'reminder', label: 'Reminder' },
  { value: 'modification', label: 'Booking changed' }, { value: 'cancellation', label: 'Booking cancelled' },
]

function TryEmail({ venueId, venueName }) {
  const api = useApi()
  const [type, setType] = useState('confirmation')
  const [to, setTo] = useState('')
  const send = useMutation({ mutationFn: body => api.post('/email-templates/send-test', body) })
  // "Sent" is about what was sent: it goes when something is changed.
  const change = fn => v => { send.reset(); fn(v) }
  return (
    <Section title="Send yourself a booking email" hint="With made-up details, as this venue sends it. No booking is made.">
      <Field label="Which one"><Pick value={type} onChange={change(setType)} options={EMAILS} label="Which email" className="w-full" /></Field>
      <Field label="To">
        <input type="email" value={to} onChange={e => change(setTo)(e.target.value)} placeholder="you@example.com" className={inputCls} />
      </Field>
      <ErrorNote error={send.error} />
      {send.isSuccess && <Note tone="done">Sent. Its subject starts with [TEST], and it is listed on Emails sent.</Note>}
      <Btn busy={send.isPending} disabled={!venueId || !to.trim()} onClick={() => send.mutate({ venue_id: venueId, type, to: to.trim().toLowerCase() })}>
        Send it{venueName ? ' as ' + venueName : ''}
      </Btn>
    </Section>
  )
}

function WidgetTest() {
  const api = useApi()
  const [date, setDate] = useState(() => format(addDays(new Date(), 1), 'yyyy-MM-dd'))
  const [covers, setCovers] = useState(2)
  const [theme, setTheme] = useState('light')
  const [accent, setAccent] = useState('#2563eb')
  const [key, setKey] = useState(0)   // the widget starts again
  const again = () => setKey(k => k + 1)
  const { data: venues = NO_VENUES } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues, { onPick: () => again() })
  const venue = venues.find(v => v.id === venueId)
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Try the booking widget" says="Book as a guest would. It makes a real booking and sends the real emails, so cancel it afterwards.">
        <Btn onClick={again}>Start again</Btn>
      </PageHeader>
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden">
        <div className="md:w-[22rem] xl:w-[26rem] shrink-0 md:overflow-y-auto px-4 sm:px-6 pt-1 pb-6 space-y-4">
          <Section title="Start with">
            <Field group label="The day"><DateButton value={date} onChange={v => { setDate(v); again() }} label="The day" /></Field>
            <Field label="How many"><Pick value={covers} onChange={v => { setCovers(Number(v)); again() }} options={GUESTS} label="How many guests" /></Field>
            <Field group label="Look"><Segmented value={theme} options={LOOKS} onChange={setTheme} label="Light or dark" /></Field>
            <ColourPicker label="Its colour" value={accent} onChange={v => HEX.test(v || '') && setAccent(v)} />
          </Section>
          <TryEmail venueId={venueId} venueName={venue?.name} />
          <PageLink to="/website/reservations-widget" title="Its look for guests, and its code" label="Booking widget">
            The colours, fonts and words guests get, and how to put it on another website.
          </PageLink>
        </div>
        <div className={cn('flex-1 min-w-0 min-h-[40rem] md:min-h-0 overflow-y-auto flex items-start justify-center p-6 rounded-tl-xl', theme === 'dark' ? 'bg-zinc-900' : 'bg-ground')}>
          {venueId
            ? <BookingWidget key={key} venueId={venueId} date={date} initialCovers={covers} theme={theme} accentHex={accent} />
            : <p className="text-sm text-muted-foreground">Add a venue first, on the Venues page.</p>}
        </div>
      </div>
    </div>
  )
}

export default inRole('widget_test', 'Try the booking widget', WidgetTest)
