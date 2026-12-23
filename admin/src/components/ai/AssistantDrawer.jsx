// src/components/ai/AssistantDrawer.jsx
//
// Pepper (the staff AI assistant) as a panel on the right, opened from the
// sidebar's "Ask Pepper" button on any page (so staff can keep the timeline in view).
// Each message says which page is behind the panel (ChatView pageAware).
// The open conversation is remembered per browser (maca_ai_conversation).
// `ask` ({ text, id }, from the ask bar through AppShell): those words sent
// into the remembered chat, as the phone's Pepper page does (a new chat when
// none is remembered; the owner's choice, 23 Nov 2026); `onAsked` lets
// AppShell forget them once sent.
import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { X, Plus, History, Sparkles, Trash2, Pencil, Download, Loader2, Search } from 'lucide-react'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import ChatView from './ChatView'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { chatExportName, cleanTitle, chatSearchWords, TITLE_MAX } from '@shared/chatExport.js'
import { appSaid } from '@/lib/officeApp'

const KEY = 'maca_ai_conversation'

export function useRememberedConversation() {
  // view: the key for the page's ChatView. It changes when another chat is
  // opened or a new one started, never when the open chat's own first turn
  // gives it its id (ChatView passes { same: true }): a remount there would
  // throw away what the person is using, such as a deck shown full screen.
  const [chat, setChat] = useState(() => {
    let id = null
    try { id = localStorage.getItem(KEY) || null } catch { /* no storage */ }
    return { id, view: 0 }
  })
  function set(next, how) {
    const id = next ?? null
    setChat(c => ({ id, view: how?.same || id === c.id ? c.view : c.view + 1 }))
    try { next ? localStorage.setItem(KEY, next) : localStorage.removeItem(KEY) } catch {}
  }
  return [chat.id, set, 'chat-' + chat.view]
}

/** Recent conversations: find one by name, open one, name it (an explicit
 *  Save), export it as a Markdown file, or delete it (an inline double confirm).
 *  The search asks the server (GET /ai/conversations?q=), so it finds a chat
 *  older than the 30 the list shows. */
export function ConversationList({ activeId, onPick, className }) {
  const api = useApi()
  const qc  = useQueryClient()
  // One row at a time is being named or deleted.
  const [confirmId, setConfirmId] = useState(null)
  const [renaming, setRenaming] = useState(null)        // { id, title }
  const [exporting, setExporting] = useState(null)      // the chat being exported
  const [problem, setProblem] = useState(null)          // { id, text }
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')                        // what was asked for, a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => setQ(chatSearchWords(search).join(' ')), 250)
    return () => clearTimeout(t)
  }, [search])
  const { data: list = [], isFetching, isSuccess } = useQuery({
    queryKey: ['ai-conversations', q],
    queryFn: () => api.get('/ai/conversations' + (q ? '?q=' + encodeURIComponent(q) : '')),
    placeholderData: prev => prev,
  })
  const del = useMutation({
    mutationFn: id => api.delete('/ai/conversations/' + id),
    onSuccess: (_r, id) => {
      setConfirmId(null)
      qc.invalidateQueries({ queryKey: ['ai-conversations'] })
      if (id === activeId) onPick(null)
    },
  })
  const rename = useMutation({
    mutationFn: ({ id, title }) => api.patch('/ai/conversations/' + id, { title }),
    onSuccess: () => {
      setRenaming(null)
      setProblem(null)
      qc.invalidateQueries({ queryKey: ['ai-conversations'] })
    },
    onError: (err, { id }) => setProblem({ id, text: err?.body?.error || 'Couldn\'t save the name. Try again.' }),
  })
  async function exportChat(c) {
    setExporting(c.id)
    setProblem(null)
    try {
      await api.download('/ai/conversations/' + c.id + '/export', chatExportName(c.title))
    } catch (err) {
      setProblem({ id: c.id, text: appSaid(err) || err?.body?.error || 'Couldn\'t export this chat. Try again.' })
    } finally {
      setExporting(null)
    }
  }
  function startRename(c) {
    setConfirmId(null)
    setProblem(null)
    setRenaming({ id: c.id, title: c.title || '' })
  }
  function saveName() {
    const title = cleanTitle(renaming.title)
    if (!title) { setProblem({ id: renaming.id, text: 'Give the chat a name.' }); return }
    rename.mutate({ id: renaming.id, title })
  }

  const searching = !!search.trim()
  if (!list.length && !searching && !q && isSuccess) return <p className={cn('text-sm text-muted-foreground p-3', className)}>No conversations yet.</p>
  return (
    <div className={className}>
    <div className="p-2 border-b">
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input type="search" value={search} maxLength={TITLE_MAX} aria-label="Find a chat by its name"
          placeholder="Find a chat by its name" data-testid="chat-search"
          onChange={e => setSearch(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape' && search) { e.stopPropagation(); setSearch('') } }}
          className="w-full h-12 pl-9 pr-12 rounded-md border bg-background text-sm touch-manipulation [&::-webkit-search-cancel-button]:hidden" />
        {searching && (
          <button type="button" onClick={() => setSearch('')} aria-label="Clear the search" title="Clear the search"
            className="absolute right-0 top-0 w-12 h-12 flex items-center justify-center text-muted-foreground hover:text-foreground touch-manipulation">
            {isFetching ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
          </button>
        )}
      </div>
    </div>
    {searching && q && !list.length && !isFetching && (
      <p className="text-sm text-muted-foreground p-3" data-testid="chat-search-none">No chat has a name with those words.</p>
    )}
    <ul className="divide-y">
      {list.map(c => (
        <li key={c.id} className={cn(c.id === activeId && 'bg-accent')} data-testid="chat-list-row">
          {confirmId === c.id ? (
            <div className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="flex-1">Delete this chat?</span>
              <button type="button" onClick={() => del.mutate(c.id)}
                className="min-h-[48px] px-3 rounded-md bg-destructive text-destructive-foreground text-xs touch-manipulation">Delete</button>
              <button type="button" onClick={() => setConfirmId(null)}
                className="min-h-[48px] px-3 rounded-md border text-xs touch-manipulation">Keep</button>
            </div>
          ) : renaming?.id === c.id ? (
            <form className="flex flex-wrap items-center gap-2 px-3 py-2" data-testid="chat-rename"
              onSubmit={e => { e.preventDefault(); saveName() }}>
              <input autoFocus value={renaming.title} maxLength={TITLE_MAX} aria-label="Chat name"
                onChange={e => { setRenaming(r => ({ ...r, title: e.target.value })); setProblem(null) }}
                onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); setProblem(null) } }}
                className="flex-1 min-w-[10rem] h-12 px-3 rounded-md border bg-background text-sm touch-manipulation" />
              <button type="submit" disabled={rename.isPending}
                className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm touch-manipulation disabled:opacity-60">
                {rename.isPending ? 'Saving...' : 'Save'}
              </button>
              <button type="button" onClick={() => { setRenaming(null); setProblem(null) }}
                className="min-h-[48px] px-3 rounded-md border text-sm touch-manipulation">Cancel</button>
            </form>
          ) : (
            <div className="flex items-center">
              <button type="button" onClick={() => onPick(c.id)}
                className="flex-1 min-w-0 text-left px-3 py-2 min-h-[48px] touch-manipulation">
                <div className="text-sm truncate" data-testid="chat-list-title">{c.title || 'New chat'}</div>
                <div className="text-xs text-muted-foreground">
                  {format(new Date(c.updated_at), 'd MMM, HH:mm')}{c.closed && ' · closed (guest details erased)'}
                </div>
              </button>
              <button type="button" onClick={() => startRename(c)}
                className="shrink-0 w-12 h-12 flex items-center justify-center text-muted-foreground hover:text-foreground touch-manipulation"
                aria-label="Name this chat" title="Name this chat">
                <Pencil className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => exportChat(c)} disabled={exporting === c.id}
                className="shrink-0 w-12 h-12 flex items-center justify-center text-muted-foreground hover:text-foreground touch-manipulation disabled:opacity-60"
                aria-label="Export this chat" title="Export this chat (Markdown)">
                {exporting === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              </button>
              <button type="button" onClick={() => { setRenaming(null); setProblem(null); setConfirmId(c.id) }}
                className="shrink-0 w-12 h-12 flex items-center justify-center text-muted-foreground hover:text-destructive touch-manipulation"
                aria-label="Delete chat" title="Delete chat">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )}
          {problem?.id === c.id && (
            <p className="px-3 pb-2 text-xs text-red-700" role="alert">{problem.text}</p>
          )}
        </li>
      ))}
    </ul>
    </div>
  )
}

export default function AssistantDrawer({ open, onClose, ask = null, onAsked = null }) {
  const [conversationId, setConversationId, chatKey] = useRememberedConversation()
  const [showHistory, setShowHistory] = useState(false)
  // Words from the ask bar carry on the remembered chat: shown as soon as
  // they arrive (the list of earlier chats closes), sent once by ChatView.
  useEffect(() => { if (ask?.id) setShowHistory(false) }, [ask?.id])
  // A fresh ask (a capture opened from For review) starts a new chat; until
  // then the chat that is open doesn't take it.
  useEffect(() => { if (ask?.fresh && conversationId) setConversationId(null) }, [ask?.id])   // eslint-disable-line react-hooks/exhaustive-deps
  const askHere = ask?.fresh && conversationId ? null : ask

  useEffect(() => {
    if (!open) return
    // A window open under it took the Escape: one press closes one thing.
    const onKey = e => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40 sm:hidden" onClick={onClose} />
      <aside className="fixed top-0 right-0 bottom-0 z-50 w-full sm:w-[420px] bg-background border-l shadow-xl flex flex-col">
        <div className="h-14 shrink-0 flex items-center gap-1 px-2 border-b">
          <Sparkles className="w-4 h-4 text-primary ml-2" />
          <span className="font-semibold text-sm flex-1 ml-1">{ASSISTANT_NAME}</span>
          <button type="button" onClick={() => setShowHistory(v => !v)}
            className={cn('w-11 h-11 flex items-center justify-center rounded-md hover:bg-accent touch-manipulation', showHistory && 'bg-accent')}
            aria-label="Earlier chats" title="Earlier chats">
            <History className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => { setConversationId(null); setShowHistory(false) }}
            className="w-11 h-11 flex items-center justify-center rounded-md hover:bg-accent touch-manipulation"
            aria-label="New chat" title="New chat">
            <Plus className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose}
            className="w-11 h-11 flex items-center justify-center rounded-md hover:bg-accent touch-manipulation"
            aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {showHistory ? (
          <div className="flex-1 overflow-y-auto">
            <ConversationList activeId={conversationId} onPick={id => { setConversationId(id); setShowHistory(false) }} />
          </div>
        ) : (
          <ChatView key={chatKey} conversationId={conversationId} onConversationId={setConversationId} className="flex-1" pageAware
            ask={askHere} onAsked={onAsked} />
        )}
      </aside>
    </>
  )
}
