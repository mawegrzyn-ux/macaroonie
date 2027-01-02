// The bar above every office page (docs/OFFICE_UI.md 5.2): which venue the
// page is about, what is late there, the person's own reminders that are due, and the way to any other page or to
// Pepper.

import { Link, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, ChevronDown, Search, Sparkles, Store } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useAsk } from '@/components/layout/AskBar'
import { useLeaveQuestion, useShellLeave } from '@/components/layout/leaveGuard'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { DueReminders } from '@/components/home/Reminders'
import { PracticeSwitch } from './PracticeSwitch'
import { canPractise, useOfficeVenue, usePracticePlace } from './venue'

/** On a venue for training (Venues, Change): its figures aren't in a total of every venue. */
const Training = ({ at }) => (at?.is_training ? <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-[13px] font-bold text-amber-900" data-testid="where-training">Training</span> : null)

const pill = 'h-12 rounded-full bg-background shadow-[0_0_0_1px_hsl(212_12%_80%)] flex items-center gap-2.5 px-4 touch-manipulation'

function Where() {
  const api = useApi()
  const { venues, venue, venueId, pick, dropsWork, inUse } = useOfficeVenue()
  const place = usePracticePlace()
  // Another venue closes what is open for this one: asked about when it holds work not saved.
  const leave = useLeaveQuestion()
  const choose = id => (place.here ? leave(() => place.go(id)) : dropsWork() ? leave(() => pick(id)) : pick(id))
  // The practice view is of a real venue: the bar names that one, and offers the real ones only.
  const real = place.here ? place.venues : venues
  const at = place.here ? place.live : venue
  // Someone limited to certain venues (Logins): "every venue" is only theirs.
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  if (!venues.length) return me?.venues_limited ? <span className="px-2 text-sm font-semibold text-muted-foreground" data-testid="where-none">Your login has no venue. Ask an owner to add one.</span> : null
  if (!inUse && !place.here) {
    return (
      <span className="h-12 px-2 flex items-center gap-2.5 font-semibold text-muted-foreground min-w-0" data-testid="where-group">
        <Building2 className="w-5 h-5 shrink-0" /><span className="truncate">{venues.length > 1 ? (me?.venues_limited ? 'Your venues' : 'Every venue') : venues[0].name}</span>
      </span>
    )
  }
  if (real.length < 2) {
    return (
      <span className="h-12 px-2 flex items-center gap-2.5 font-bold min-w-0" data-testid="where-venue">
        <Store className="w-5 h-5 shrink-0" /><span className="truncate">{at?.name}</span><Training at={at} />
      </span>
    )
  }
  return (
    <label className={cn(pill, 'relative font-bold min-w-0 max-w-[20rem] cursor-pointer hover:bg-accent')}>
      <Store className="w-5 h-5 shrink-0" />
      <span className="truncate" aria-hidden="true">{at?.name}</span>
      <Training at={at} />
      <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
      <select value={place.here ? at?.id ?? '' : venueId} onChange={e => choose(e.target.value)} aria-label="Venue" data-testid="where-venue"
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer rounded-full">
        {real.map(v => <option key={v.id} value={v.id}>{v.name}{v.is_training ? ' (training)' : ''}</option>)}
      </select>
    </label>
  )
}

// What is late at this venue, on every page but Home, which lists it. The feed
// is Home's own (['ops-today', venueId]), read every five minutes from here.
function Late() {
  const api = useApi()
  const { pathname } = useLocation()
  const { venueId, venue } = useOfficeVenue()
  const leave = useShellLeave()
  const away = pathname !== '/'
  const { data } = useQuery({
    queryKey: ['ops-today', venueId], queryFn: () => api.get('/ops/today?venue_id=' + venueId),
    enabled: away && !!venueId, staleTime: 120_000, refetchInterval: 300_000, retry: false,
  })
  const late = (data?.tasks || []).filter(t => t.group === 'late').length
  if (!away || !late) return null
  return (
    <Link to="/" onClick={leave.link('/')} data-testid="where-late" title={late + (late === 1 ? ' task' : ' tasks') + ' late at ' + (venue?.name || 'this venue')}
      className="h-12 px-4 shrink-0 rounded-full bg-red-100 text-red-800 text-sm font-bold flex items-center touch-manipulation hover:bg-red-200">
      {late} {late === 1 ? 'task' : 'tasks'} late
    </Link>
  )
}

export default function WhereBar({ onAskPepper }) {
  const ask = useAsk()
  const { pathname } = useLocation()
  // The practice view's own things take the room of what is late, which isn't this restaurant's.
  const practises = canPractise(pathname)
  return (
    <div className="shrink-0 h-[72px] flex items-center gap-3 pl-5 pr-6" data-testid="where-bar">
      <Where />
      {practises && <PracticeSwitch />}
      <span className="flex-1" />
      {!practises && <Late />}
      <DueReminders />
      <button type="button" onClick={ask?.openBar} data-testid="ask-open"
        className={cn(pill, 'w-[340px] min-w-[3rem] text-left text-muted-foreground hover:bg-accent', practises ? 'shrink-[9999]' : 'shrink')}>
        <Search className="w-5 h-5 shrink-0" />
        <span className="flex-1 truncate">{ask?.canAskAi ? 'Find a page or ask ' + ASSISTANT_NAME : 'Find a page'}</span>
        <kbd className="hidden notouch:inline-block text-[13px] font-sans font-semibold border rounded-md px-1.5 py-0.5 shrink-0">Ctrl K</kbd>
      </button>
      {ask?.canAskAi && (
        <button type="button" onClick={onAskPepper} aria-label={'Ask ' + ASSISTANT_NAME} title={'Ask ' + ASSISTANT_NAME} data-testid="where-pepper"
          className={cn(pill, 'w-12 px-0 justify-center text-primary hover:bg-accent')}>
          <Sparkles className="w-5 h-5" />
        </button>
      )}
    </div>
  )
}
