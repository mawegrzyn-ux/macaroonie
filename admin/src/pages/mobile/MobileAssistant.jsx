// src/pages/mobile/MobileAssistant.jsx
//
// The staff AI assistant on a phone (/mobile/assistant): the same ChatView
// as the admin's Ask AI drawer and the AI assistant page, full screen, with
// earlier chats behind a button. Shares the remembered conversation
// (maca_ai_conversation) with the drawer. A question asked on the phone's
// home (AskPepperBar) arrives in the address's state and is sent in this
// chat once. A tap on the Office app's Ask Pepper widget opens it with the box
// ready to type or the microphone on (useStartState(), lib/officeApp.jsx).
//
// Every message says which venue the phone is at (pageNote() in the API's
// ai/chat.js), so "the walk-in is reading 3" needs no venue said. On a person's own
// phone: the one picked here or on Today (one choice, maca_today_venue), else the
// only one there is. On a shared device: the venue it belongs to, or one picked
// here for now, which isn't kept for the next person. With none of those nothing
// is sent and Pepper asks. A question handed over from the phone's home waits for
// the venues to have come, or it would go without one.
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, History, Sparkles } from 'lucide-react'
import ChatView, { useAiStatus } from '@/components/ai/ChatView'
import { opsLink } from '@/mobile/today'
import { keepVenue, readVenue } from '@/lib/todayVenue'
import { useApi } from '@/lib/api'
import { useSharedDevice } from '@/lib/sharedDevice'
import { useStartState } from '@/lib/officeApp'
import { ConversationList, useRememberedConversation } from '@/components/ai/AssistantDrawer'
import { cn } from '@/lib/utils'
import { ASSISTANT_NAME } from '@shared/assistant.js'

/** The venue this phone is at, for Pepper: { id ('' when it isn't known), pick, venues (to pick from), ready (they have come, or can't) }. */
function useVenueHere() {
  const api = useApi()
  const { device } = useSharedDevice()
  const [picked, setPicked] = useState('')
  const { data: venues = [], isFetched } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const known = id => !!id && venues.some(v => v.id === id)
  const id = [picked, device ? device.venue_id : readVenue(), venues.length === 1 ? venues[0].id : ''].find(known) ?? ''
  return { id, pick: v => { if (!device) keepVenue(v); setPicked(v) }, venues, ready: isFetched }
}

export default function MobileAssistant() {
  const { data: status } = useAiStatus()
  const [conversationId, setConversationId, chatKey] = useRememberedConversation()
  const [showList, setShowList] = useState(false)
  const { id: venueId, pick: setVenueId, venues, ready } = useVenueHere()
  const location = useLocation()
  const navigate = useNavigate()
  const [ask, setAsk] = useState(() => location.state?.ask || null)
  // Taken off the address at once, so Back or a reload doesn't send it again.
  useEffect(() => {
    if (location.state?.ask) navigate(location.pathname, { replace: true, state: null })
    // A capture opened from For review (migration 281) starts a new chat.
    if (location.state?.ask?.fresh) setConversationId(null)
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const [start, startDone] = useStartState('open')
  useEffect(() => { if (start) setShowList(false) }, [start])
  const askHere = !ready || (ask?.fresh && conversationId) ? null : ask

  if (status && !status.can_chat) {
    return (
      <div className="p-6 text-center space-y-2">
        <Sparkles className="w-8 h-8 mx-auto text-muted-foreground" />
        <p className="font-medium">{ASSISTANT_NAME} isn't available</p>
        <p className="text-sm text-muted-foreground">
          {!status.configured ? 'The AI chat isn\'t set up on this server yet.'
            : !status.enabled ? 'An owner has switched the staff assistant off.'
            : 'You don\'t have access to ' + ASSISTANT_NAME + '. Ask an owner.'}
        </p>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-background">
      <div className="flex items-center gap-2 px-2 py-1 border-b shrink-0">
        <button type="button" onClick={() => setShowList(v => !v)}
          className={cn('min-h-[48px] px-3 rounded-md flex items-center gap-2 text-sm touch-manipulation', showList && 'bg-accent')}>
          <History className="w-4 h-4 shrink-0" /> <span className="whitespace-nowrap">Earlier chats</span>
        </button>
        {venues.length > 1 && (
          <select value={venueId} onChange={e => setVenueId(e.target.value)} aria-label="The venue you are at" data-testid="mai-venue"
            className={cn('flex-1 min-w-0 min-h-[48px] border rounded-md px-2 text-sm bg-background touch-manipulation', !venueId && 'text-muted-foreground')}>
            {!venueId && <option value="" disabled>Which venue?</option>}
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        )}
        <button type="button" onClick={() => { setConversationId(null); setShowList(false) }}
          className="min-h-[48px] px-3 rounded-md flex items-center gap-2 text-sm touch-manipulation ml-auto">
          <Plus className="w-4 h-4 shrink-0" /> <span className="whitespace-nowrap">New chat</span>
        </button>
      </div>
      {showList ? (
        <div className="flex-1 overflow-y-auto">
          <ConversationList activeId={conversationId} onPick={id => { setConversationId(id); setShowList(false) }} />
        </div>
      ) : (
        <ChatView key={chatKey} conversationId={conversationId} onConversationId={setConversationId} className="flex-1" linkFor={opsLink} talkMode
          sendFrom={{ path: '/mobile/assistant', ...(venueId ? { venue_id: venueId } : {}) }}
          ask={askHere} onAsked={() => setAsk(null)} start={status?.can_chat ? start : null} onStarted={startDone} />
      )}
    </div>
  )
}
