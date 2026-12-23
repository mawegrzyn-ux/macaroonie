// The bar above every office page (docs/OFFICE_UI.md 5.2): which venue the
// page is about, and the way to any other page or to Pepper.

import { Building2, ChevronDown, Search, Sparkles, Store } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAsk } from '@/components/layout/AskBar'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { useOfficeVenue } from './venue'

const pill = 'h-12 rounded-full bg-background shadow-[0_0_0_1px_hsl(212_12%_80%)] flex items-center gap-2.5 px-4 touch-manipulation'

function Where() {
  const { venues, venue, venueId, pick, dropsWork, inUse } = useOfficeVenue()
  // Another venue closes what is open for this one: asked about when it holds work not saved.
  const leave = useLeaveQuestion()
  const choose = id => (dropsWork() ? leave(() => pick(id)) : pick(id))
  if (!venues.length) return null
  if (!inUse) {
    return (
      <span className="h-12 px-2 flex items-center gap-2.5 font-semibold text-muted-foreground min-w-0" data-testid="where-group">
        <Building2 className="w-5 h-5 shrink-0" /><span className="truncate">{venues.length > 1 ? 'Every venue' : venues[0].name}</span>
      </span>
    )
  }
  if (venues.length === 1) {
    return (
      <span className="h-12 px-2 flex items-center gap-2.5 font-bold min-w-0" data-testid="where-venue">
        <Store className="w-5 h-5 shrink-0" /><span className="truncate">{venue?.name}</span>
      </span>
    )
  }
  return (
    <label className={cn(pill, 'relative font-bold min-w-0 max-w-[20rem] cursor-pointer hover:bg-accent')}>
      <Store className="w-5 h-5 shrink-0" />
      <span className="truncate" aria-hidden="true">{venue?.name}</span>
      <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
      <select value={venueId} onChange={e => choose(e.target.value)} aria-label="Venue" data-testid="where-venue"
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer rounded-full">
        {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
      </select>
    </label>
  )
}

export default function WhereBar({ onAskPepper }) {
  const ask = useAsk()
  return (
    <div className="shrink-0 h-[72px] flex items-center gap-3 pl-5 pr-6" data-testid="where-bar">
      <Where />
      <span className="flex-1" />
      <button type="button" onClick={ask?.openBar} data-testid="ask-open"
        className={cn(pill, 'w-[340px] min-w-[3rem] shrink text-left text-muted-foreground hover:bg-accent')}>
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
