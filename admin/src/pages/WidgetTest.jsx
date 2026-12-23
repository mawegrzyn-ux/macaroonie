// src/pages/WidgetTest.jsx
//
// Try the booking widget (/widget-test, module widget_test): a
// live widget preview running the real booking flow at the venue in the bar
// above, beside what it starts with, how it looks and a test email. A booking made here is a real one (POST
// /api/bookings), so the page says so first. The code for a website is on the
// Booking widget page (Share & embed), which builds it from the saved look.

import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { CalendarCheck, Mail, RefreshCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import BookingWidget from '@/components/widget/BookingWidget'
import { usePageVenue } from '@/components/layout/venue'
import { addDays, dayAt } from '@/components/bookings/testDataWords'
import { testFailed } from '@/components/emails/sentWords'
import { Btn, DateButton, EmptyPage, ErrorNote, Field, Note, PageHeader, PageLink, Pick, Section, Segmented, inputCls } from '@/components/kit'

const GUESTS = [1, 2, 3, 4, 5, 6, 7, 8]

function WidgetTest() {
  const api = useApi()
  const emails = usePermission('email_templates')
  const website = usePermission('website')
  const [picked, setPicked] = useState(null)   // a day; null: tomorrow at the venue
  const [covers, setCovers] = useState(2)
  const [theme, setTheme] = useState('light')
  const [accent, setAccent] = useState('#2563eb')
  const [round, setRound] = useState(0)        // a new number starts the widget again
  const { data: venues = [], isSuccess } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  const venue = venues.find(v => v.id === venueId)
  const date = picked || addDays(dayAt(venue?.timezone), 1)

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Try the booking widget" says={venue ? 'Book a table at ' + venue.name + ' the way a guest does.' : ' '}>
        {venue && <Btn onClick={() => setRound(r => r + 1)}><RefreshCw className="w-4 h-4" /> Start again</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        {isSuccess && !venues.length && <div className="max-w-4xl"><EmptyPage icon={CalendarCheck} title="Add a venue first" text="The widget books tables at a venue." /></div>}
        {venue && (
          <div className="max-w-6xl space-y-4">
            <Note testid="widget-real"><strong>This is the real thing.</strong> A booking you make here is kept on the Timeline, and the guest gets its emails. Cancel it when you have seen enough.</Note>
            <div className="grid gap-4 md:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)] items-start">
              <div className="space-y-4">
                <Section title="It starts with">
                  <Field group label="Day"><DateButton value={date} label="Day" onChange={setPicked} /></Field>
                  <Field label="Guests"><Pick value={covers} onChange={v => setCovers(Number(v))} options={GUESTS.map(n => ({ value: n, label: String(n) }))} /></Field>
                </Section>
                <Section title="How it looks here" hint="Only on this page, to try a look out.">
                  <Field group label="Background"><Segmented value={theme} onChange={setTheme} label="Background" options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></Field>
                  <Field group label="Colour">
                    <div className="flex items-center gap-2">
                      <input type="color" value={/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#2563eb'} aria-label="Pick a colour" onChange={e => setAccent(e.target.value)} className="w-12 h-12 shrink-0 rounded-lg border cursor-pointer" />
                      <input value={accent} aria-label="Colour code" onChange={e => setAccent(e.target.value.trim())} className={cn(inputCls, 'font-mono')} />
                    </div>
                  </Field>
                </Section>
                {emails.canManage && <TestEmail key={venueId} venueId={venueId} />}
              </div>
              <div className={cn('rounded-xl border p-4 sm:p-8 flex justify-center min-h-[32rem]', theme === 'dark' ? 'bg-zinc-900' : 'bg-ground')} data-testid="widget-preview">
                <BookingWidget key={[venueId, date, covers, round].join('|')} venueId={venueId} date={date} initialCovers={covers} theme={theme} accentHex={accent} />
              </div>
            </div>
            {website.canView && (
              <PageLink to="/website/reservations-widget" title="Put it on your website" label="Open Booking widget">Its colours and fonts, and the code to paste into another website, are there.</PageLink>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default inRole('widget_test', 'Try the booking widget', WidgetTest)

const EMAILS = [
  { value: 'confirmation', label: 'Booking confirmed' }, { value: 'reminder', label: 'Booking reminder' },
  { value: 'modification', label: 'Booking changed' }, { value: 'cancellation', label: 'Booking cancelled' },
]

/** One booking email with made-up details, through the venue's own sender. */
function TestEmail({ venueId }) {
  const api = useApi()
  const [type, setType] = useState('confirmation')
  const [to, setTo] = useState('')
  const address = to.trim().toLowerCase()
  const send = useMutation({ mutationFn: () => api.post('/email-templates/send-test', { venue_id: venueId, type, to: address }) })
  const change = fn => v => { fn(v); send.reset() }
  return (
    <Section title="Send a test email" hint="With made-up details. No booking is made.">
      <form className="space-y-4" noValidate onSubmit={e => { e.preventDefault(); if (address && !send.isPending) send.mutate() }}>
        <Field label="Which email"><Pick value={type} onChange={change(setType)} options={EMAILS} className="w-full" /></Field>
        <Field label="Send it to"><input type="email" value={to} onChange={e => change(setTo)(e.target.value)} placeholder="you@example.com" className={inputCls} /></Field>
        <Btn type="submit" busy={send.isPending} disabled={!address}><Mail className="w-4 h-4" /> Send the test</Btn>
        {send.isSuccess && <Note tone="done">Sent to {address}. Its subject starts with [TEST], and it is listed on Emails sent.</Note>}
        <ErrorNote error={send.error && testFailed(send.error)} />
      </form>
    </Section>
  )
}
