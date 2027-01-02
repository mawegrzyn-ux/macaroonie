// src/components/ai/ChatView.jsx
//
// Pepper, the staff AI assistant chat (migration 148), shared by the
// assistant drawer (AssistantDrawer.jsx, opened from the menu's Ask
// Pepper), the Pepper page (/ai) and the phone app (/mobile/assistant).
// Talks to /api/ai:
// POST /chat runs a turn, streamed (api.stream): the reply's text shows as it
// is written, with a line for what Pepper is doing and each step and card as
// it happens; the `done` event then brings the whole conversation as display
// items, which replace the live ones. If the connection drops, the chat
// reloads the conversation and keeps asking while it is still `running`.
// A proposed change comes back as an `action` card, and nothing
// changes until the person presses its Confirm button
// (POST /actions/:id/confirm). Outcome notes for the model are not shown:
// the card itself shows the result. Photos, screenshots, PDFs and text files
// can go with a message (attach button, camera on touch devices, paste, or
// drop onto the chat): see ./attachments.jsx. Links Pepper gives to pages of
// the app ([Rota](/rota), from its open_page tool) open in the app; other
// links show as plain text. open_page's result also shows as a nav card
// (NavCard: the page, where it sits in the menu, the venue, day or tab it
// opens at, and Open), built by the server from its own result. With web search on for the group (Settings), an
// answer that used the web lists the pages it cites under it (Sources: the
// only outside links in the chat, opened in a new tab) and each search shows
// as a line with what was searched for.
// ask ({ text, voice, files }, the phone's Pepper page): a question from the phone's
// home, sent once when the chat opens; onAsked() then lets the parent forget it.
// files: chat files already uploaded (a capture opened from For review).
// With pageAware (the drawer only), each message also says which page the
// person is on, and the venue and day or week that page shows
// (usePepperPage(), lib/pepperPage.js), so "who is on here?" needs no venue
// or date; on a report page, which report and period are open. A chip above
// the message box shows what goes; tapping it stops sending it for this chat.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { Send, Loader2, Check, X, Sparkles, Search, CircleAlert, Paperclip, Camera, Upload, MapPin, Globe, ExternalLink, ClipboardCheck, Volume2, VolumeX } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePepperPageContext } from '@/lib/pepperPage'
import { useAttachments, PendingFiles, MessageFiles, ACCEPT } from './attachments'
import { ASSISTANT_NAME, MESSAGE_MAX } from '@shared/assistant.js'
import { sameOriginPath } from '@shared/links.js'
import { FORMS, FormOpener, Go } from '@/components/forms/FormSheet'
import * as LucideIcons from 'lucide-react'
import { canListen, canSpeak, listen, speak, stopSpeaking, readAloudOn, setReadAloud, yesOrNo } from '@/lib/speech'
import { useMic, MicButton } from './mic'
import ActionCard from './ActionCard'
// Pictures, tables, charts and diagrams (artifacts.jsx): loaded when a chat has one.
const ArtifactCard = lazy(() => import('./artifacts'))
const ARTIFACTS = new Set(['picture', 'table', 'chart', 'diagram', 'deck'])

/**
 * The chat, the message being sent and the turn streaming in, as one keyed
 * list: a card that came in during the turn has the same key (its
 * tool_use_id) once the chat is read back at the end, so React keeps it, and
 * a deck being stepped through or shown full screen stays as it is. A card
 * already back in the chat (read again during the turn) shows once.
 */
function rowsOf(shown, pending, live) {
  const rows = shown.map((item, i) => ({ item, key: item.id || item.tool_use_id || 's' + i }))
  const keys = new Set(rows.map(r => r.key))
  if (pending) rows.push({ pending: true, key: 'pending' })
  live.forEach((item, i) => {
    const key = item.key || item.id || item.tool_use_id || 'l' + i
    if (!keys.has(key)) rows.push({ item, key, live: true })
  })
  return rows
}

function Artifact({ item, linkFor, onKeep = null }) {
  return (
    <Suspense fallback={<div className="h-24 rounded-lg border bg-background flex items-center justify-center"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>}>
      <ArtifactCard item={item} linkFor={linkFor} onKeep={onKeep} />
    </Suspense>
  )
}
import { photoCapture } from '../../lib/officeApp'

const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
const chatGone = err => err?.status === 404 && err.body?.code === 'conversation_gone'

const SUGGESTIONS = [
  'Brief me on today',
  'What is booked for tonight?',
  'Who is working today?',
  'Which H&S checks are still to do today?',
  'How did yesterday\'s cash up balance?',
  'Mark the Pad Thai sold out for today',
  'How do I set up tip pots?',
]

// The parents key ChatView by conversation id, so a new chat's view is
// replaced when the chat gets its id: a notice or error from that first turn
// is handed to the new view here.
const carried = new Map()

// Pages where "this page" means nothing to Pepper.
const NO_PAGE = /^\/(ai|mobile)(\/|$)/

/** The nav label of the page at `path`: the longest matching route in the tenant's nav tree. */
function navLabel(tree, path) {
  let best = null
  const walk = nodes => {
    for (const n of nodes || []) {
      const r = n.route
      if (r && (path === r || (r !== '/' && path.startsWith(r + '/'))) && (!best || r.length > best.route.length)) best = n
      walk(n.children)
    }
  }
  walk(tree)
  return best?.label ?? null
}

/** "/food-safety" -> "Food safety", for a page that isn't in the nav. */
function pathLabel(path) {
  const words = path.split('/').filter(s => s && !/^[0-9a-f-]{20,}$/i.test(s)).join(' ').replace(/[-_]+/g, ' ')
  return words ? words[0].toUpperCase() + words.slice(1) : 'Home'
}

/** What the drawer sends about the page on screen, and how the chip words it. */
function usePageContext(enabled) {
  const api = useApi()
  const { pathname } = useLocation()
  const ctx = usePepperPageContext()
  const on = enabled && !NO_PAGE.test(pathname)
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000, enabled: on })
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues'), enabled: on && !!ctx?.venue_id })
  return useMemo(() => {
    if (!on) return null
    // `label` is the page's own name for what it shows (a report's name), for
    // the chip only: the server names things itself.
    const { label: shown, ...sent } = ctx || {}
    const page = { path: readablePath(pathname), ...sent }
    const label = navLabel(me?.nav_tree, pathname) || pathLabel(pathname)
    const venue = ctx?.venue_id ? venues.find(v => v.id === ctx.venue_id)?.name : null
    const when = ctx?.date ? format(parseISO(ctx.date), 'EEE d MMM')
      : ctx?.week ? 'week of ' + format(parseISO(ctx.week), 'd MMM')
      : periodText(ctx?.report)
    return { page, text: [label, shown, venue, when].filter(Boolean).join(' · ') }
  }, [on, pathname, ctx, me, venues])
}

// The address as it reads: a starter report's id holds a colon, which the
// address bar keeps as %3A (/reports/starter%3Atill_sales_by_day).
function readablePath(pathname) {
  try { return decodeURIComponent(pathname) } catch { return pathname }
}

// A report's period on the chip: "1 Nov to 13 Nov", or one day.
function periodText(report) {
  if (!report?.from || !report?.to) return null
  try {
    const from = format(parseISO(report.from), 'd MMM')
    return report.from === report.to ? from : from + ' to ' + format(parseISO(report.to), 'd MMM')
  } catch { return null }
}

export function useAiStatus() {
  const api = useApi()
  return useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status'), staleTime: 60_000 })
}

export default function ChatView({ conversationId, onConversationId, className, pageAware = false, suggestions = SUGGESTIONS, linkFor = null, talkMode = false, ask = null, onAsked = null, start = null, onStarted = null, sendFrom = null }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [draft, setDraft]     = useState('')
  const [pending, setPending] = useState(null)   // { text, files } being sent, shown at once
  const [live, setLive]       = useState([])     // the turn as it streams in
  const [activity, setActivity] = useState('')   // what Pepper is doing right now
  const [notice, setNotice]   = useState(() => carried.get(conversationId ?? null)?.notice ?? null)   // the turn stopped early or was refused
  const [error, setError]     = useState(() => carried.get(conversationId ?? null)?.error ?? null)
  const [dragging, setDragging] = useState(false)
  const listRef   = useRef(null)
  const stick     = useRef(true)    // keep the list scrolled to the end
  const started   = useRef(null)    // the conversation the streaming turn is in
  const sending   = useRef(false)
  const fileInput = useRef(null)
  const camInput  = useRef(null)
  const box       = useRef(null)
  const dragDepth = useRef(0)
  const att = useAttachments()
  const [usePage, setUsePage] = useState(true)
  const pageCtx = usePageContext(pageAware)
  // sendFrom: the phone's own place ({ path, venue_id }), where there is no page to be asked about.
  const sentPage = sendFrom ?? (usePage ? pageCtx?.page : undefined)
  const { data: status } = useAiStatus()
  // Voice (OUTSTANDING 44 item 12): the mic (./mic.jsx: tap to dictate into
  // the box, hold to talk and send on release), answers read aloud on this
  // device if switched on (talkMode, the phone), and a spoken yes for check
  // cards when the group allows it.
  const [hearing, setHearing] = useState(null)   // null | 'confirm': listening for yes or no
  const [heard, setHeard] = useState('')         // the words heard for yes or no
  const [aloud, setAloud] = useState(() => readAloudOn())
  const stopHearing = useRef(null)
  const listenable = canListen()

  const { data: conv, isLoading, error: convError } = useQuery({
    queryKey: ['ai-conversation', conversationId],
    queryFn:  () => api.get('/ai/conversations/' + conversationId),
    enabled:  !!conversationId,
    // A turn still running (another tab, or a stream that dropped): look
    // again until it's done.
    refetchInterval: q => (q.state.data?.running && !sending.current ? 3000 : false),
    retry: (n, err) => !chatGone(err) && n < 1,
  })
  // The remembered chat has gone (cleared after the group's days, deleted
  // on another device, another group's or another person's): this is a new
  // chat, and the first message starts one.
  const liveId = chatGone(convError) ? null : conversationId
  const items = liveId ? (conv?.items ?? []) : []
  const running = !!conv?.running

  useEffect(() => { carried.delete(conversationId ?? null) }, [conversationId])

  // A null conversation_id: a new chat's only message was refused and taken
  // back out, so there is no chat to show.
  function apply(res) {
    if (res.conversation_id) {
      qc.setQueryData(['ai-conversation', res.conversation_id], old => ({
        ...(old || {}), id: res.conversation_id, title: res.title ?? old?.title, closed: res.closed ?? old?.closed,
        running: false, items: res.items,
      }))
    }
    // This view's own chat (a new one getting its id): the page keeps the view mounted.
    if ((res.conversation_id ?? null) !== (conversationId ?? null)) onConversationId?.(res.conversation_id ?? null, { same: true })
    qc.invalidateQueries({ queryKey: ['ai-conversations'] })
    qc.invalidateQueries({ queryKey: ['ai-status'] })
    // This month's use on the Settings tab (replies, units, web searches).
    qc.invalidateQueries({ queryKey: ['ai-settings'] })
  }

  function onEvent(ev) {
    if (ev.type === 'start') { started.current = ev.conversation_id; return }
    if (ev.type === 'activity') { setActivity(ev.text); return }
    setLive(list => {
      if (ev.type === 'text') {
        const i = list.findIndex(x => x.key === ev.key)
        if (i < 0) return [...list, { type: 'assistant', key: ev.key, text: ev.delta }]
        const next = list.slice()
        next[i] = { ...next[i], text: next[i].text + ev.delta }
        return next
      }
      if (ev.type === 'discard') return list.filter(x => !x.key?.startsWith(ev.key))
      if (ev.type === 'step') return [...list, { type: 'step', text: ev.text, web: !!ev.web }]
      if (ev.type === 'card') return [...list, ev.card]
      return list
    })
    if (ev.type === 'step' || ev.type === 'card') setActivity('')
  }

  function endTurn() {
    sending.current = false
    setPending(null)
    setLive([])
    setActivity('')
  }

  const send = useMutation({
    mutationFn: async ({ message, files, page, voice }) => {
      const body = id => ({
        conversation_id: id || undefined, message, attachments: files.map(f => f.id),
        ...(page ? { page } : {}),
        ...(voice ? { voice: true } : {}),
      })
      try {
        return await api.stream('/ai/chat', body(liveId), onEvent)
      } catch (err) {
        // The chat went while it was being opened: the message starts a new one.
        if (liveId && chatGone(err) && !started.current) return api.stream('/ai/chat', body(null), onEvent)
        throw err
      }
    },
    onMutate:   ({ message, files }) => {
      sending.current = true
      started.current = null
      stick.current = true
      setPending({ text: message, files }); setError(null); setNotice(null)
    },
    onSuccess:  (res, { files, voice }) => {
      endTurn()
      att.discard(files)
      setNotice(res.notice || null)
      if (res.notice && res.conversation_id && res.conversation_id !== conversationId) carried.set(res.conversation_id, { notice: res.notice })
      apply(res)
      if (voice) afterSpokenTurn(res.items || [])
    },
    onError:    (err, { message, files }) => {
      endTurn()
      // Once the turn had started, the message is in the chat (unless
      // Claude couldn't take it and it was withdrawn).
      const inChat = !!started.current && !err.body?.withdrawn
      const shown = err.lost
        ? 'The connection dropped. ' + ASSISTANT_NAME + ' may still be working on it: the chat will update when it\'s done.'
        : (err.message || 'Something went wrong')
      setError(shown)
      if (inChat) {
        att.discard(files)
        if (started.current !== conversationId) {
          carried.set(started.current, { error: shown })
          onConversationId?.(started.current)
        }
        qc.invalidateQueries({ queryKey: ['ai-conversation', started.current] })
        qc.invalidateQueries({ queryKey: ['ai-conversations'] })
        return
      }
      setDraft(d => d || message)
      // A refused message leaves its files unsent, so they go back on the
      // message box; after a server error they may be in the chat already.
      if (err.status && err.status < 500) att.restore(files)
      else att.discard(files)
      if (conversationId) qc.invalidateQueries({ queryKey: ['ai-conversation', conversationId] })
    },
  })

  const decide = useMutation({
    // word: what was typed on a destructive card; values: fields changed on the card (step 4b).
    mutationFn: ({ id, how, via, word, values }) => api.post(`/ai/actions/${id}/${how}`, {
      ...(via ? { via } : {}), ...(word != null ? { word } : {}), ...(values ? { values } : {}),
    }),
    // How we work or the kitchen flow designer stands open beside the chat while Pepper changes it: they read it again.
    onSuccess:  res => { setError(null); apply(res); for (const key of ['work', 'pos-setup', 'prep-times', 'reminders']) qc.invalidateQueries({ queryKey: [key] }) },
    onError:    err => {
      setError(err.message || 'Something went wrong')
      if (conversationId) qc.invalidateQueries({ queryKey: ['ai-conversation', conversationId] })
    },
  })

  // A form opened from a form card was saved (step 3c): the server keeps
  // the line with the chat, so it is still there after a reload.
  const formSaved = async (toolUseId, summary) => {
    if (!conversationId) throw new Error('The chat has no id yet.')
    const res = await api.post(`/ai/conversations/${conversationId}/forms/${toolUseId}`, { summary })
    apply(res)
  }

  // A table or chart card kept as a report or put on a dashboard: the server
  // builds the report from the answer stored with the card and keeps what
  // was done in the chat.
  const cardKept = async (toolUseId, body) => {
    if (!conversationId) throw new Error('The chat has no id yet.')
    const res = await api.post(`/ai/conversations/${conversationId}/cards/${toolUseId}/keep`, body)
    apply(res)
    qc.invalidateQueries({ queryKey: ['reports'] })
    return res
  }

  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [items.length, pending, send.isPending, live, activity, notice])

  function onScroll(e) {
    const el = e.currentTarget
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  function submit(text, { voice = false, files: given = null } = {}) {
    const message = (text ?? draft).trim()
    if ((!message && !att.ready.length && !given?.length) || send.isPending || running || att.uploading) return
    // given: files already uploaded elsewhere (a capture opened from For review).
    const files = (given || att.take()).filter(f => f.status === 'ready')
    setDraft('')
    send.mutate({ message, files, page: sentPage, voice })
  }

  // ── Voice ──────────────────────────────────────────────
  const mic = useMic({
    draft, setDraft,
    onSend: text => submit(text, { voice: true }),
    onError: setError, onStart: () => setError(null),
    blocked: send.isPending || running || hearing === 'confirm',
  })
  // A question asked on the phone's home (AskPepperBar) or in the ask bar,
  // sent here once, as if typed (or said) in this chat: each ask once (the
  // chat stays open across asks), and only once a turn still running ends.
  const asked = useRef(null)
  useEffect(() => {
    if (!ask?.text || asked.current === ask || send.isPending || running) return
    asked.current = ask
    onAsked?.()
    submit(ask.text, { voice: !!ask.voice, files: ask.files?.length ? ask.files.map((f, n) => ({ ...f, key: 'ask-' + n, status: 'ready' })) : null })
  }, [ask, send.isPending, running])   // eslint-disable-line react-hooks/exhaustive-deps
  // Opened by a tap on the Office app's Ask Pepper widget ({ open: 'type' |
  // 'talk' }): the microphone on, as a tap on it, or the box ready to type
  // (also when Pepper is still answering, or nothing here can listen). A tick
  // later: StrictMode runs an effect twice, and two microphones would be one
  // whose end reads as the other's.
  useEffect(() => {
    if (!start) return undefined
    const t = setTimeout(() => {
      if (start.open !== 'talk' || !listenable || !mic.start()) box.current?.focus()
      onStarted?.()
    }, 0)
    return () => clearTimeout(t)
  }, [start])   // eslint-disable-line react-hooks/exhaustive-deps
  // After a spoken turn: read the answer aloud (if on for this device), then
  // offer a check card to be confirmed by a spoken yes (if the group allows).
  async function afterSpokenTurn(list) {
    const lastUser = list.map(i => i.type).lastIndexOf('user')
    const turnItems = list.slice(lastUser + 1)
    const answer = turnItems.filter(i => i.type === 'assistant').map(i => i.text).join(' ')
    const card = turnItems.find(i => i.type === 'action' && i.status === 'pending' && i.voice_ok)
    if (readAloudOn() && answer) await speak(answer)
    if (!card || !status?.voice_confirm || !canListen()) return
    // Each part a sentence of its own, without doubling a full stop or a question mark.
    const read = [card.title, ...(card.lines || []), ...(card.warnings || []), 'Say yes to save it, or no.']
      .map(p => String(p).trim()).filter(Boolean).map(p => (/[.?!]$/.test(p) ? p : p + '.')).join(' ')
    if (canSpeak()) await speak(read)
    setHearing('confirm'); setHeard('')
    let said = ''
    stopHearing.current = listen({
      onText: t => { said = t; setHeard(t) },
      onEnd: () => {
        setHearing(null); stopHearing.current = null; setHeard('')
        const answerIs = yesOrNo(said)
        if (answerIs === 'yes') decide.mutate({ id: card.id, how: 'confirm', via: 'voice' })
        else if (answerIs === 'no') decide.mutate({ id: card.id, how: 'cancel' })
      },
      onError: m => setError(m),
    })
  }
  useEffect(() => () => { stopHearing.current?.(); stopSpeaking() }, [])


  const hasFiles = e => Array.from(e.dataTransfer?.types || []).includes('Files')
  const dropProps = {
    onDragEnter: e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth.current++; setDragging(true) },
    onDragOver:  e => { if (hasFiles(e)) e.preventDefault() },
    onDragLeave: e => { if (!hasFiles(e)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false) },
    onDrop:      e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth.current = 0; setDragging(false); att.add(e.dataTransfer.files) },
  }

  // A screenshot pasted into the message box is attached; pasted text is
  // left to the box as normal.
  function onPaste(e) {
    const pasted = Array.from(e.clipboardData?.files || [])
    if (!pasted.length) return
    e.preventDefault()
    att.add(pasted)
  }

  const canSend = (!!draft.trim() || att.ready.length > 0) && !send.isPending && !running && !att.uploading

  const shown = items.filter(i => i.type !== 'note')
  const empty = !shown.length && !pending
  const working = send.isPending || running
  // A guest's details were erased from this chat (customer anonymise): it
  // can be read, not continued.
  const closed = !!conv?.closed

  return (
    <div className={cn('relative flex flex-col min-h-0 h-full', className)} {...dropProps}>
      {dragging && (
        <div className="absolute inset-2 z-20 rounded-lg border-2 border-dashed border-primary bg-background/90 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-8 h-8 text-primary" />
          <p className="font-medium text-sm">Drop to attach</p>
          <p className="text-xs text-muted-foreground">Photos, screenshots, PDFs, Word, Excel, PowerPoint, text or CSV files</p>
        </div>
      )}
      <div ref={listRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-3 sm:px-4 py-4 space-y-3">
        {conversationId && isLoading && (
          <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        )}
        {empty && !isLoading && (
          <div className="text-center py-6">
            <Sparkles className="w-8 h-8 mx-auto text-primary mb-2" />
            <p className="font-medium">Ask {ASSISTANT_NAME}</p>
            <p className="text-sm text-muted-foreground mb-4">Bookings, customers, the rota and staff, cash up and wages, online orders, sold out and the till, H&S checks, menus, supplier orders and the website. Attach a photo, a PDF, or a Word, Excel or PowerPoint file to work from.{status?.web_search ? ' ' + ASSISTANT_NAME + ' can look things up on the web too, and shows its sources.' : ''} You confirm every change.</p>
            <div className="flex flex-col gap-2 max-w-sm mx-auto">
              {suggestions.map(s => (
                <button key={s} type="button" onClick={() => submit(s)}
                  className="text-sm text-left px-3 min-h-[44px] rounded-md border hover:bg-accent touch-manipulation">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {rowsOf(shown, pending, live).map(row => (row.pending
          ? <UserBubble key={row.key} text={pending.text} files={pending.files} local />
          : <ChatItem key={row.key} item={row.item} decide={decide} busy={row.live || working} linkFor={linkFor} onFormSaved={formSaved} onKeep={row.live ? null : cardKept} />))}
        {working && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite" data-testid="chat-activity">
            <Loader2 className="w-4 h-4 animate-spin" />
            {send.isPending ? (activity || 'Working on it...') : 'Still working on the last message...'}
          </div>
        )}
        {notice && !working && (
          <p className="text-sm text-muted-foreground italic" data-testid="chat-notice">{notice}</p>
        )}
        {error && (
          <div className="flex items-start gap-2 text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
            <CircleAlert className="w-4 h-4 mt-0.5 shrink-0" /> <span>{error}</span>
          </div>
        )}
      </div>

      {closed ? (
        <div className="border-t bg-background p-3 flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-[200px] text-sm text-muted-foreground">
            A guest&apos;s details were erased from this chat, so it can&apos;t carry on.
          </p>
          <button type="button" onClick={() => onConversationId?.(null)}
            className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium touch-manipulation">
            Start a new chat
          </button>
        </div>
      ) : (
        <div className="border-t bg-background">
          {pageCtx && (
            <div className="px-2 sm:px-3 pt-2">
              <button type="button" onClick={() => setUsePage(v => !v)} aria-pressed={usePage}
                title={usePage ? ASSISTANT_NAME + ' is told which page you are on. Tap to stop.' : 'Tap to tell ' + ASSISTANT_NAME + ' which page you are on.'}
                className={cn('max-w-full inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-full border text-xs touch-manipulation',
                  usePage ? 'border-primary/40 bg-primary/5 text-foreground' : 'text-muted-foreground line-through decoration-muted-foreground/60')}>
                <MapPin className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span className="truncate">{usePage ? 'About: ' : 'Not sending: '}{pageCtx.text}</span>
                {usePage && <X className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />}
              </button>
            </div>
          )}
          {talkMode && listenable && (
            <div className="px-2 sm:px-3 pt-2 flex items-center gap-2" data-testid="chat-talk">
              <p className="flex-1 min-w-0 text-xs text-muted-foreground" aria-live="polite" data-testid="chat-talk-heard">
                {hearing === 'confirm' ? (heard || 'Listening for yes or no...')
                  : mic.state ? '' : 'Tap the microphone to dictate, or hold it to talk and let go to send.'}
              </p>
              {canSpeak() && (
                <button type="button" aria-pressed={aloud} data-testid="chat-read-aloud"
                  onClick={() => { setReadAloud(!aloud); setAloud(!aloud); if (aloud) stopSpeaking() }}
                  className={cn('shrink-0 inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-full border text-xs touch-manipulation',
                    aloud ? 'border-primary/40 bg-primary/5' : 'text-muted-foreground')}>
                  {aloud ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  {aloud ? 'Reading answers aloud' : 'Read answers aloud'}
                </button>
              )}
            </div>
          )}
          {mic.state === 'hold' && (
            <p className="px-3 pt-2 text-xs font-medium text-red-700" aria-live="polite" data-testid="chat-mic-hold">
              Recording: let go to send.
            </p>
          )}
          <PendingFiles files={att.files} onRemove={att.remove} />
          {att.notice && <p className="px-3 pt-1 text-xs text-amber-700">{att.notice}</p>}
          <form
            className="p-2 sm:p-3 flex items-end gap-1.5 sm:gap-2"
            onSubmit={e => { e.preventDefault(); submit() }}
          >
            <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden"
              onChange={e => { att.add(e.target.files); e.target.value = '' }} />
            <input ref={camInput} type="file" accept="image/*" capture={photoCapture()} className="hidden"
              onChange={e => { att.add(e.target.files); e.target.value = '' }} />
            <button type="button" onClick={() => fileInput.current?.click()} disabled={working}
              className="w-12 h-12 shrink-0 rounded-md border flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40 touch-manipulation"
              aria-label="Attach a photo, screenshot or file" title="Attach a photo, screenshot or file">
              <Paperclip className="w-4 h-4" />
            </button>
            {listenable && <MicButton mic={mic} disabled={working || hearing === 'confirm'} prominent={talkMode} />}
            {IS_TOUCH && (
              <button type="button" onClick={() => camInput.current?.click()} disabled={working}
                className="w-12 h-12 shrink-0 rounded-md border flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40 touch-manipulation"
                aria-label="Take a photo">
                <Camera className="w-4 h-4" />
              </button>
            )}
            <textarea
              ref={box}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onPaste={onPaste}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
              rows={Math.min(5, Math.max(1, draft.split('\n').length))}
              maxLength={MESSAGE_MAX}
              placeholder={att.files.length ? 'Add a message...' : 'Ask ' + ASSISTANT_NAME + '...'}
              className="flex-1 min-w-0 resize-none rounded-md border bg-background px-3 py-2.5 text-sm min-h-[48px] focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button type="submit" disabled={!canSend}
              className="w-12 h-12 shrink-0 rounded-md bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-40 touch-manipulation"
              aria-label="Send">
              {working ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

function ChatItem({ item, decide, busy = false, linkFor = null, onFormSaved = null, onKeep = null }) {
  if (item.type === 'user') return <UserBubble text={item.text} files={item.attachments} />
  if (item.type === 'assistant') {
    if (!item.text.trim()) return null
    return (
      <div className="max-w-[92%] text-sm leading-relaxed" data-testid="chat-answer">
        <RichText text={item.text} linkFor={linkFor} />
        <Sources sources={item.sources} />
      </div>
    )
  }
  if (item.type === 'step') {
    const Icon = item.web ? Globe : Search
    return (
      <div className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid={item.web ? 'chat-web-step' : undefined}>
        <Icon className="w-3 h-3 mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{item.text}</span>
      </div>
    )
  }
  if (item.type === 'action') {
    // A done card can show what it made under it (make_picture's picture).
    if (!item.shown) return <ActionCard card={item} decide={decide} busy={busy} />
    return (
      <div className="space-y-2">
        <ActionCard card={item} decide={decide} busy={busy} />
        {ARTIFACTS.has(item.shown.type) && <Artifact item={item.shown} linkFor={linkFor} />}
      </div>
    )
  }
  if (ARTIFACTS.has(item.type)) return <Artifact item={item} linkFor={linkFor} onKeep={onKeep} />
  if (item.type === 'form') return <FormCard card={{ ...item.form, tool_use_id: item.tool_use_id, saved: item.saved }} linkFor={linkFor} onFormSaved={onFormSaved} />
  if (item.type === 'nav') return <NavCard pages={item.pages} linkFor={linkFor} />
  return null
}

/** Pepper's nav card (open_page, Pepper-first step 2c): each page offered,
 *  where it sits in the menu, the venue, day, week or tab its link opens at,
 *  and Open. Built by the server from its own result (the tool's display()),
 *  never from the model's words; only links into the app. */
function NavCard({ pages, linkFor }) {
  const list = (pages || []).flatMap(p => {
    const link = appPath(p?.link)
    return link ? [{ ...p, link }] : []
  })
  if (!list.length) return null
  return (
    <div className="rounded-lg border bg-background overflow-hidden" data-testid="chat-nav-card">
      {list.map((p, i) => {
        const Icon = LucideIcons[p.icon] || LucideIcons.Link2
        return (
          <div key={p.link} className={cn('flex flex-wrap items-center gap-3 px-3 py-2.5', i > 0 && 'border-t')} data-testid="chat-nav-page" data-link={p.link}>
            <span className="w-9 h-9 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0"><Icon className="w-4 h-4" /></span>
            <div className="min-w-0 flex-[1_1_9rem]">
              <p className="text-sm font-medium leading-tight break-words" data-testid="chat-nav-name">
                {p.page}
                {p.standard && <span className="font-normal text-muted-foreground" data-testid="chat-nav-standard"> ({p.standard})</span>}
              </p>
              {p.section && <p className="text-xs text-muted-foreground leading-tight mt-0.5" data-testid="chat-nav-section">{p.section}</p>}
              {p.opens_at?.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1" data-testid="chat-nav-at">
                  {p.opens_at.map(a => <span key={a} className="rounded-full border bg-muted/40 px-2 py-0.5 text-xs">{a}</span>)}
                </div>
              )}
            </div>
            <Go to={p.link} linkFor={linkFor} data-testid="chat-nav-open"
              className="ml-auto min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 touch-manipulation">
              Open <LucideIcons.ChevronRight className="w-4 h-4" />
            </Go>
          </div>
        )
      })}
    </div>
  )
}

/** What Pepper filled in on a form card, by the fields' labels (a list's rows by their names). */
function filledLabels(meta, values) {
  if (!meta || !values) return []
  return Object.entries(values).flatMap(([k, v]) => {
    const f = meta.fields?.[k]
    if (!f) return []
    if (f.type === 'list') return (Array.isArray(v) ? v : []).map(r => r.name || f.label)
    return [f.label]
  })
}

/** Pepper's form card (open_form, OUTSTANDING 44 item 3): the form, its venue
 *  and day, and Open, which opens the same sheet as the tasks on Home
 *  over the chat. Built by the server from what it found, never from the
 *  model's words. */
function FormCard({ card, linkFor, onFormSaved }) {
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState(false)
  // F9 (step 3c): after Save, a line of what was saved with Edit. Kept with
  // the chat by the server (card.saved); shown at once from here.
  const [local, setLocal] = useState(null)
  const [keepError, setKeepError] = useState(null)
  const meta = FORMS[card.form]
  if (!meta) return null
  const saved = local ?? card.saved?.summary ?? null
  const onSaved = summary => {
    setLocal(summary)
    setKeepError(null)
    if (card.tool_use_id && onFormSaved) {
      onFormSaved(card.tool_use_id, summary).catch(err => {
        console.error(err)
        setKeepError(err.message || 'It couldn\'t be kept in the chat.')
      })
    }
  }
  // A plain form's field labels come with the card (its route's schema, Pepper-first 8A3).
  const labels = meta?.plain ? (Array.isArray(card.labels) ? card.labels.filter(l => typeof l === 'string') : []) : filledLabels(meta, card.values)
  return (
    <div className="rounded-lg border bg-background overflow-hidden" data-testid="chat-form-card" data-form={card.form} data-saved={saved ? 'yes' : 'no'}>
      <div className="section-head px-3 py-2 text-sm font-semibold flex items-center gap-2">
        <ClipboardCheck className="w-4 h-4 shrink-0" /> <span className="min-w-0 truncate">{card.title}</span>
      </div>
      <div className="px-3 py-2 text-sm text-muted-foreground">
        {card.venue}{card.read_only ? ' · read only for you' : ''}
      </div>
      {saved ? (
        <div className="px-3 pb-3 flex flex-wrap items-center gap-2">
          <p className="flex-[1_1_12rem] min-w-0 text-sm flex items-start gap-1.5" data-testid="chat-form-saved">
            <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span className="min-w-0 break-words"><span className="font-medium">Saved:</span> {saved}</span>
          </p>
          <button type="button" onClick={() => setOpen(true)} data-testid="chat-form-edit"
            className="ml-auto min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation">
            Edit
          </button>
          {keepError && <p className="w-full text-xs text-muted-foreground" data-testid="chat-form-keep-error">Not kept in the chat: {keepError}</p>}
        </div>
      ) : (
        <>
          {labels.length > 0 && (
            <p className="px-3 pb-2 text-xs text-violet-700 flex items-start gap-1.5" data-testid="chat-form-filled">
              <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Filled in by {ASSISTANT_NAME}: {labels.join(', ')}. Check each one before you save.</span>
            </p>
          )}
          <div className="px-3 pb-3">
            <button type="button" onClick={() => { setOpen(true); setOpened(true) }} data-testid="chat-form-open"
              className="w-full min-h-[48px] rounded-md bg-primary text-primary-foreground font-medium text-sm flex items-center justify-center gap-2 touch-manipulation">
              {opened ? 'Open again' : 'Open'}
            </button>
          </div>
        </>
      )}
      {open && (
        // Pepper's values go in only the first time: once saved, Edit opens the form as it is.
        <FormOpener form={{ form: card.form, ref: card.ref, task: { title: card.title }, values: saved ? undefined : card.values }}
          venueId={card.venue_id} date={card.date} onClose={() => setOpen(false)} onSaved={onSaved} linkFor={linkFor} />
      )}
    </div>
  )
}

const hostOf = url => {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}
const SOURCES_SHOWN = 4

/** The web pages an answer cites (Pepper's web search), as links that open
 *  in a new tab: the only links in the chat that leave the app. */
function Sources({ sources }) {
  const [all, setAll] = useState(false)
  const list = (sources || []).filter(s => /^https?:\/\//i.test(s?.url || ''))
  if (!list.length) return null
  const shown = all ? list : list.slice(0, SOURCES_SHOWN)
  return (
    <div className="mt-2 rounded-md border bg-background overflow-hidden" data-testid="chat-sources">
      <div className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground flex items-center gap-1.5">
        <Globe className="w-3.5 h-3.5" /> {list.length === 1 ? 'Source' : 'Sources'}
      </div>
      <ul>
        {shown.map((s, i) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" data-testid="chat-source"
              className="flex items-center gap-2 min-h-[48px] px-3 py-1 hover:bg-accent touch-manipulation">
              <span className="w-4 shrink-0 text-xs text-muted-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-primary underline underline-offset-2">{s.title || hostOf(s.url)}</span>
                <span className="block truncate text-xs text-muted-foreground">{hostOf(s.url)}</span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
            </a>
          </li>
        ))}
      </ul>
      {list.length > SOURCES_SHOWN && (
        <button type="button" onClick={() => setAll(v => !v)} data-testid="chat-sources-more"
          className="w-full min-h-[48px] px-3 border-t text-xs text-left text-muted-foreground hover:bg-accent touch-manipulation">
          {all ? 'Show fewer' : 'Show all ' + list.length}
        </button>
      )}
    </div>
  )
}

function UserBubble({ text, files, local = false }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-lg bg-primary text-primary-foreground px-3 py-2 text-sm whitespace-pre-wrap break-words">
        <MessageFiles files={files} local={local} />
        {text}
      </div>
    </div>
  )
}

/** Paragraphs, "- " / "1. " lists, **bold** and [links](/page); everything
 *  else plain text. Only links to a page of the app (a path starting with
 *  one /) are clickable: Pepper's open_page links. */
export function RichText({ text, linkFor = null }) {
  const blocks = String(text || '').split(/\n{2,}/)
  return (
    <div className="space-y-2">
      {blocks.map((b, i) => {
        const lines = b.split('\n')
        const md = markdownTable(lines)
        if (md) {
          return (
            <div key={i} className="space-y-2">
              {md.before && <p className="whitespace-pre-wrap break-words"><Inline text={md.before} linkFor={linkFor} /></p>}
              <MarkdownTable table={md} linkFor={linkFor} />
              {md.after && <p className="whitespace-pre-wrap break-words"><Inline text={md.after} linkFor={linkFor} /></p>}
            </div>
          )
        }
        if (lines.every(l => /^\s*([-*]|\d+\.)\s+/.test(l))) {
          const ordered = /^\s*\d+\./.test(lines[0])
          const List = ordered ? 'ol' : 'ul'
          return (
            <List key={i} className={cn('pl-5 space-y-0.5', ordered ? 'list-decimal' : 'list-disc')}>
              {lines.map((l, j) => <li key={j}><Inline text={l.replace(/^\s*([-*]|\d+\.)\s+/, '')} linkFor={linkFor} /></li>)}
            </List>
          )
        }
        return <p key={i} className="whitespace-pre-wrap break-words"><Inline text={b} linkFor={linkFor} /></p>
      })}
    </div>
  )
}

// A markdown table in a paragraph of an answer (| a | b |, then |---|---|,
// then rows), with the words before and after it: { before, head, align,
// rows, after }, or null when there is none.
const cellsOf = line => {
  let t = line.trim()
  if (t.startsWith('|')) t = t.slice(1)
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1)
  return t.split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim())
}
const isRule = line => {
  if (!line?.includes('-') || !line.includes('|')) return false
  const c = cellsOf(line)
  return c.length > 0 && c.every(x => /^:?-{2,}:?$/.test(x))
}
function markdownTable(lines) {
  const at = lines.findIndex((l, k) => l.includes('|') && isRule(lines[k + 1]))
  if (at < 0) return null
  const head = cellsOf(lines[at])
  const rule = cellsOf(lines[at + 1])
  if (head.length !== rule.length || head.length > 12) return null
  let end = at + 2
  while (end < lines.length && lines[end].includes('|')) end++
  const align = rule.map(c => (c.endsWith(':') ? 'right' : 'left'))
  return {
    before: lines.slice(0, at).join('\n').trim(),
    head, align,
    rows: lines.slice(at + 2, end).slice(0, 100).map(l => { const c = cellsOf(l); return head.map((_, j) => c[j] ?? '') }),
    after: lines.slice(end).join('\n').trim(),
  }
}

function MarkdownTable({ table, linkFor }) {
  return (
    <div className="overflow-x-auto rounded-md border" data-testid="chat-md-table">
      <table className="w-full text-sm border-collapse">
        <thead className="bg-muted">
          <tr>{table.head.map((h, j) => <th key={j} scope="col" className={cn('px-3 py-1.5 text-xs font-semibold whitespace-nowrap', table.align[j] === 'right' ? 'text-right' : 'text-left')}><Inline text={h} linkFor={linkFor} /></th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i} className="border-t">
              {r.map((c, j) => <td key={j} className={cn('px-3 py-1.5 align-top', table.align[j] === 'right' ? 'text-right tabular-nums whitespace-nowrap' : 'break-words')}><Inline text={c} linkFor={linkFor} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const LINK_RE = /(\[[^\]\n]{1,120}\]\([^)\s]{1,300}\))/g

/**
 * A link Pepper gives as a page of the app (/rota?venue=...), as the path to
 * open, or null. A leading slash alone isn't enough: /\host is another site
 * to the browser, and the router leaves the page for it (sameOriginPath()).
 */
const appPath = href => (typeof href === 'string' && href.startsWith('/')
  ? sameOriginPath(href, window.location.origin)
  : null)

function Inline({ text, linkFor }) {
  return String(text).split(LINK_RE).flatMap((chunk, i) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(chunk)
    if (link) {
      const [, label, href] = link
      const path = appPath(href)
      return path
        ? [<Go key={'l' + i} to={path} linkFor={linkFor} className="text-primary underline underline-offset-2 font-medium">{label}</Go>]
        : [<span key={'l' + i}>{label} ({href})</span>]
    }
    return chunk.split(/(\*\*[^*]+\*\*)/g).map((p, j) => p.startsWith('**') && p.endsWith('**') && p.length > 4
      ? <strong key={i + '-' + j}>{p.slice(2, -2)}</strong>
      : <span key={i + '-' + j}>{p}</span>)
  })
}
