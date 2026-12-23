// src/pages/Review.jsx
//
// For review (/review, Pepper-first step 5c; reports/AI first back office
// strategy.md "For review"): two tabs.
//
//   Waiting          everything the person has to look at before it takes
//                    effect (GET /api/ai/review): Pepper's Confirm cards left
//                    unanswered (they wait WAIT_DAYS), supplier orders waiting
//                    for their approval, invoices Pepper read for a delivery
//                    not booked in. Each shows what it is, where it came from,
//                    the change (before and after), and its answers:
//                      a card     Approve = its own Confirm (the typed word
//                                 for a destructive one), Change it in the
//                                 chat, Reject = its Cancel
//                      an order   Check and approve opens it on the Purchasing
//                                 page; Send back takes a note (its own route)
//                      an invoice Book the delivery in opens it on its page
//                      a capture  a photo, a voice note or a line kept on the
//                                 phone (migration 281): Open in Pepper (a new
//                                 chat with it attached), or Dismiss
//                    Cards of one kind of class reversible can be approved
//                    together: one Confirm each, never money, pay, allergens
//                    or a deletion (those are never reversible).
//   Done by Pepper   the existing log (pages/PepperDone.jsx, embedded).
//
// What is answered stays in its place and says how it went: the server's list
// no longer has it, and a change that didn't go through would go without a
// word (outcomeOf(), components/ai/pepperWords.js).
//
// Not behind inRole(): someone who approves supplier orders and has no Pepper
// has things waiting here too, and each part is gated by the server.
//
// Loaded on demand (rule 24): admin/src/routes/pepper.jsx.

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox, Loader2, Check, X, Pencil, ChevronRight, Sparkles, Truck, FileText, CircleAlert, Camera, Mic, Type } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { BeforeAfter } from '@/components/ai/ActionCard'
import { useAiStatus } from '@/components/ai/ChatView'
import { useAsk } from '@/components/layout/AskBar'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { RISK, agoWords, cantAsk, outcomeOf, reviewSentence, togetherWords, waitsWords } from '@/components/ai/pepperWords'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Note, PageHeader, Tabs, btnCls, errorText, inputCls } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'

const PepperDone = React.lazy(() => import('@/pages/PepperDone'))

const CHAT_KEY = 'maca_ai_conversation'   // the chat the Pepper page opens (AssistantDrawer.jsx)
const KIND_ICON = { card: Sparkles, supplier_order: Truck, invoice: FileText, capture: Camera }
const CAPTURE_ICON = { photo: Camera, voice: Mic, text: Type }
const PART_NAMES = { cards: ASSISTANT_NAME + '\'s changes', supplier_orders: 'supplier orders to approve', invoices: 'invoices to book in', captures: 'photos and notes' }
const keyOf = i => i.kind + i.id
// A row that was just answered got shorter: the second tap of a double tap would land on the next one's button.
const SETTLE_MS = 400

const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />

export default function Review() {
  const [params, setParams] = useSearchParams()
  const pepper = usePermission('ai_assistant')
  const tab = params.get('tab') === 'done' && pepper.canView ? 'done' : 'waiting'
  const api = useApi()
  const leave = useLeaveQuestion()
  const waiting = useQuery({ queryKey: ['ai-review'], queryFn: () => api.get('/ai/review'), refetchInterval: 60_000 })
  const pick = t => leave(() => setParams(t === 'waiting' ? {} : { tab: t }, { replace: true }))
  const named = (key, words) => ({ key, label: <span data-testid={'review-tab-' + key}>{words}</span> })

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="review">
      <PageHeader title="For review" says={reviewSentence(waiting.data)} />
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {pepper.canView && (
            <Tabs value={tab} onChange={pick} tabs={[{ ...named('waiting', 'Waiting'), count: waiting.data?.count }, named('done', 'Done by ' + ASSISTANT_NAME)]} />
          )}
          {tab === 'waiting' ? <Waiting q={waiting} onDone={pepper.canView ? () => pick('done') : null} />
            : <React.Suspense fallback={<Spinner />}><PepperDone embedded /></React.Suspense>}
        </div>
      </div>
    </div>
  )
}

function Waiting({ q, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const d = q.data
  // What was answered here: { key: { item, at, done, ok, text } }. `done` false: it was refused and still waits.
  const [answers, setAnswers] = useState({})
  const [run, setRun] = useState(null)      // Approve all: { tool, label, total, outcomes, busy }
  const movedAt = useRef(0)

  const items = useMemo(() => {
    const now = d?.items || []
    const here = new Set(now.map(keyOf))
    const settled = a => a && (a.done || !here.has(keyOf(a.item)))
    const list = now.filter(i => !settled(answers[keyOf(i)]))
    for (const a of Object.values(answers).filter(settled).sort((x, y) => x.at - y.at)) list.splice(Math.min(a.at, list.length), 0, { ...a.item, outcome: a })
    return list
  }, [d, answers])
  const pending = items.filter(i => !i.outcome)
  // Cards that can be approved together: reversible ones of one kind, two or more.
  const groups = useMemo(() => {
    const by = new Map()
    for (const i of pending) if (i.kind === 'card' && i.together) by.set(i.tool, [...(by.get(i.tool) || []), i])
    return [...by.values()].filter(g => g.length > 1 && !(run?.busy && run.tool === g[0].tool))
  }, [items, run])   // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => { for (const k of ['ai-review', 'ai-review-count', 'pepper-done', 'ai-conversation', 'ops-today']) qc.invalidateQueries({ queryKey: [k] }) }
  // One answer: sends it and keeps how it went on the row. said: what the server sent back → { ok, text }.
  async function send(item, path, body, said) {
    const at = items.findIndex(i => keyOf(i) === keyOf(item))
    let out, reply = null
    try {
      reply = await api.post(path, body || {})
      out = { done: true, ...said(reply) }
    } catch (e) {
      out = { done: false, ok: false, text: errorText(e) }
    }
    movedAt.current = Date.now()
    setAnswers(a => ({ ...a, [keyOf(item)]: { item, at, ...out } }))
    return { ...out, reply }
  }
  async function answer(item, path, body, said) {
    if (Date.now() - movedAt.current < SETTLE_MS) return null
    const out = await send(item, path, body, said)
    refresh()
    return out
  }
  const approve = (item, body = {}) => [item, `/ai/actions/${item.id}/confirm`, body, r => outcomeOf(item.id, r?.items)]
  async function approveAll(group) {
    const is = { tool: group[0].tool, label: group[0].label, total: group.length, outcomes: [], busy: true }
    setRun(is)
    const outcomes = []
    for (const item of group) {
      outcomes.push(await send(...approve(item)))
      setRun({ ...is, outcomes: [...outcomes] })
    }
    setRun({ ...is, outcomes, busy: false })
    refresh()
  }

  if (q.isLoading) return <Spinner />
  if (!d) return <ErrorNote error={q.error} />
  const answerProps = { onAnswer: answer, approve }
  return (
    <div className="space-y-4" data-testid="review-waiting">
      {q.error && <ErrorNote error={{ message: 'This list may be out of date: ' + errorText(q.error) }} />}
      {run && (
        <Note tone={run.busy ? 'info' : run.outcomes.some(o => !o.ok) ? 'late' : 'done'} testid="review-together-result">
          {run.busy ? run.outcomes.length + ' of ' + run.total + ' approved so far.' : togetherWords(run.outcomes)}
        </Note>
      )}
      {groups.map(g => <Together key={g[0].tool} group={g} busy={!!run?.busy} onYes={() => approveAll(g)} />)}
      {!items.length ? (
        <EmptyPage icon={Inbox} title="Nothing is waiting for you" testid="review-empty"
          text={'Changes ' + ASSISTANT_NAME + ' suggests that you don\'t answer straight away wait here, with supplier orders to approve and deliveries to book in.'} />
      ) : (
        <ul className="space-y-3" data-testid="review-list">
          {items.map(i => (i.outcome
            ? <Outcome key={keyOf(i)} item={i} onDone={i.kind === 'card' && i.outcome.ok && !i.outcome.quiet ? onDone : null} />
            : <Item key={keyOf(i)} item={i} first={i === pending[0]} refused={answers[keyOf(i)]?.text} {...answerProps} />))}
        </ul>
      )}
      {d.errors?.length > 0 && (
        <Note>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[14rem]">Couldn&apos;t load {d.errors.map(e => PART_NAMES[e.part] || e.part).join(', ')} just now, so there may be more.</span>
            <Btn className="text-foreground" busy={q.isFetching} onClick={() => q.refetch()}>Try again</Btn>
          </div>
        </Note>
      )}
      <div className="text-sm text-muted-foreground space-y-1">
        {d.not_included?.length > 0 && <p data-testid="review-not-included">Not shown, because your role can&apos;t answer them: {d.not_included.map(p => PART_NAMES[p] || p).join(', ')}.</p>}
        <p>Menus and price lists read from a photo aren&apos;t here: you check those on their own pages as they are read.</p>
      </div>
    </div>
  )
}

/** Several of one kind that are easy to put right: one yes for all of them. */
function Together({ group, busy, onYes }) {
  const [sure, setSure] = useState(false)
  const n = group.length
  if (sure) {
    return <Ask testid="review-together" danger={false} title={'Approve all ' + n + '?'} text={group.map(g => g.title).join('. ') + '.'} yes={'Yes, approve all ' + n} no="Not yet"
      onYes={() => { setSure(false); onYes() }} onNo={() => setSure(false)} />
  }
  return (
    <div className="rounded-xl bg-muted px-4 py-3 flex flex-wrap items-center gap-3" data-testid="review-together">
      <p className="text-sm flex-1 min-w-[14rem]"><span className="font-semibold">{n} of these are the same: {group[0].label}.</span> They are easy to put right, so you can approve them in one go.</p>
      <Btn disabled={busy} onClick={() => setSure(true)} data-testid="review-together-start">Approve all {n}</Btn>
    </div>
  )
}

/** Answered: how it went, in the place it had. */
function Outcome({ item, onDone }) {
  const o = item.outcome
  return (
    <li className={cn('rounded-xl border px-4 py-3 flex flex-wrap items-start gap-x-3 gap-y-2', o.ok ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50')}
      role="status" data-testid="review-outcome" data-ok={o.ok ? '1' : '0'}>
      {o.ok ? <Check className="w-5 h-5 shrink-0 mt-0.5 text-emerald-700" /> : <CircleAlert className="w-5 h-5 shrink-0 mt-0.5 text-red-700" />}
      <div className="flex-1 min-w-[14rem] text-sm">
        <p className="font-semibold">{item.title}</p>
        <p className={o.ok ? 'text-emerald-900' : 'text-red-800'}>{o.text}</p>
      </div>
      {onDone && <Btn onClick={onDone}>See what changed</Btn>}
    </li>
  )
}

function Item({ item, first, refused, onAnswer, approve }) {
  const Icon = (item.kind === 'capture' && CAPTURE_ICON[item.capture]) || KIND_ICON[item.kind] || Inbox
  const risk = item.class && RISK[item.class]
  const parts = { item, first, refused, onAnswer, approve }
  return (
    <li className="rounded-xl border bg-background p-4 flex gap-3" data-testid="review-item" data-kind={item.kind}>
      <span className="w-11 h-11 rounded-lg bg-muted flex items-center justify-center shrink-0"><Icon className="w-5 h-5" /></span>
      <div className="flex-1 min-w-0 space-y-3">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-base font-bold flex-1 min-w-[12rem]">{item.title}</h2>
            {risk && <Chip tone={risk.tone}>{risk.label}</Chip>}
          </div>
          <p className="text-sm text-muted-foreground">{item.source}{item.at ? ', ' + agoWords(item.at) : ''}. {waitsWords(item)}</p>
        </div>
        {item.lines?.length > 0 && <div className="text-sm space-y-0.5">{item.lines.map((l, n) => <p key={n} className="break-words">{l}</p>)}</div>}
        <BeforeAfter before={item.before} after={item.after} />
        {item.warnings?.length > 0 && <Note>{item.warnings.map((w, n) => <p key={n}>{w}</p>)}</Note>}
        {item.kind === 'card' ? <CardAnswers {...parts} /> : item.kind === 'supplier_order' ? <OrderAnswers {...parts} />
          : item.kind === 'capture' ? <CaptureAnswers {...parts} />
          : <Link to={item.open} className={btnCls(first ? 'main' : 'next')} data-testid="review-open">Book the delivery in <ChevronRight className="w-4 h-4" /></Link>}
      </div>
    </li>
  )
}

function CardAnswers({ item, first, refused, onAnswer, approve }) {
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const [word, setWord] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [busy, setBusy] = useState(null)      // 'yes' | 'no'
  const needsWord = item.class === 'destructive'
  async function go(which, ...how) {
    setBusy(which)
    await onAnswer(...how)
    setBusy(null)
  }
  const edit = () => leave(() => {
    try { localStorage.setItem(CHAT_KEY, item.conversation_id) } catch { /* no storage: the chat opens on its list */ }
    navigate('/ai')
  })
  if (rejecting) {
    return <Ask testid="review-reject" title="Reject it?" text="Nothing changes, and it goes from this list." yes="Yes, reject it" no="Keep it"
      busy={busy === 'no'} error={refused ? { message: refused } : null} onNo={() => setRejecting(false)}
      onYes={() => go('no', item, `/ai/actions/${item.id}/cancel`, {}, () => ({ ok: true, quiet: true, text: 'Rejected. Nothing changed.' }))} />
  }
  return (
    <div className="space-y-3">
      {needsWord && (
        <Field label={<>To approve this one, type <span className="font-bold">{item.confirm_word}</span></>}>
          <input value={word} onChange={e => setWord(e.target.value)} data-testid="review-word" autoComplete="off" autoCapitalize="off" spellCheck={false} className={cn(inputCls, 'max-w-xs')} />
        </Field>
      )}
      {refused && <ErrorNote error={{ message: refused }} />}
      <div className="flex flex-wrap gap-2">
        <Btn kind={needsWord ? 'danger' : first ? 'main' : 'next'} busy={busy === 'yes'} disabled={needsWord && !word.trim()} data-testid="review-approve"
          onClick={() => go('yes', ...approve(item, needsWord ? { word } : {}))}>
          {item.confirm_label && item.confirm_label !== 'Confirm' ? item.confirm_label : 'Approve'}
        </Btn>
        <Btn disabled={!!busy} onClick={edit} data-testid="review-edit"><Pencil className="w-4 h-4" /> Change it in the chat</Btn>
        <Btn disabled={!!busy} onClick={() => setRejecting(true)} data-testid="review-reject"><X className="w-4 h-4" /> Reject</Btn>
      </div>
    </div>
  )
}

/** A capture (migration 281): its photo, Open in Pepper (a new chat with it), Dismiss. */
function CaptureAnswers({ item, first, refused, onAnswer }) {
  const api = useApi()
  const ask = useAsk()
  const navigate = useNavigate()
  // Opened with no chat to go to, the note would leave the list and be lost.
  const cant = cantAsk(useAiStatus().data)
  const [src, setSrc] = useState(null)
  const [noPhoto, setNoPhoto] = useState(false)
  const [dismissing, setDismissing] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!item.photo) return
    let url = null
    api.blob(item.photo).then(b => { url = URL.createObjectURL(b); setSrc(url) }).catch(() => setNoPhoto(true))
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [item.photo])   // eslint-disable-line react-hooks/exhaustive-deps
  async function go(path, text) {
    setBusy(true)
    const out = await onAnswer(item, `/ai/captures/${item.id}/${path}`, {}, () => ({ ok: true, text }))
    setBusy(false)
    return out
  }
  async function open() {
    const out = await go('open', 'Opened in ' + ASSISTANT_NAME + ', in a new chat.')
    const r = out?.done && out.reply
    if (!r) return
    if (ask?.askPepper) ask.askPepper(r.text, { files: r.files, fresh: true })
    else navigate('/mobile/assistant', { state: { ask: { text: r.text, files: r.files, fresh: true } } })
  }
  return (
    <div className="space-y-3">
      {item.photo && (src
        ? <img src={src} alt="The photo kept" className="max-h-56 max-w-full rounded-lg border object-contain" data-testid="review-capture-photo" />
        : noPhoto ? <p className="text-sm text-red-700">The photo couldn&apos;t be loaded. Reload the page to try again.</p>
        : <div className="h-24 w-32 rounded-lg bg-muted animate-pulse" />)}
      {dismissing ? (
        <Ask testid="review-capture-dismiss" title="Take it off the list?" text="Nobody has to do anything with it after that." yes="Yes, dismiss it" no="Keep it"
          busy={busy} error={refused ? { message: refused } : null} onYes={() => go('dismiss', 'Taken off the list.')} onNo={() => setDismissing(false)} />
      ) : (
        <>
          {refused && !cant && <ErrorNote error={{ message: refused }} />}
          {cant && <p className="text-sm" data-testid="review-capture-cant">It waits here. {cant}</p>}
          <div className="flex flex-wrap gap-2">
            <Btn kind={first && !cant ? 'main' : 'next'} busy={busy} disabled={!!cant} onClick={open} data-testid="review-capture-open">Open in {ASSISTANT_NAME}</Btn>
            <Btn disabled={busy} onClick={() => setDismissing(true)} data-testid="review-capture-dismiss"><X className="w-4 h-4" /> Dismiss</Btn>
          </div>
        </>
      )}
    </div>
  )
}

function OrderAnswers({ item, first, refused, onAnswer }) {
  const [note, setNote] = useState('')
  const [returning, setReturning] = useState(false)
  const [busy, setBusy] = useState(false)
  useUnsavedWork(returning && !!note.trim())
  async function sendBack() {
    setBusy(true)
    await onAnswer(item, `/purchasing/orders/${item.id}/return`, { note: note.trim() }, () => ({ ok: true, text: 'Sent back with your note.' }))
    setBusy(false)
  }
  if (!returning) {
    return (
      <div className="flex flex-wrap gap-2">
        <Link to={item.open} className={btnCls(first ? 'main' : 'next')} data-testid="review-open">Check and approve <ChevronRight className="w-4 h-4" /></Link>
        <Btn onClick={() => setReturning(true)} data-testid="review-reject">Send back</Btn>
      </div>
    )
  }
  return (
    <div className="space-y-3 max-w-lg">
      <Field label="Why is it going back?" hint="Whoever asked for it sees this.">
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={2000} disabled={busy} autoFocus placeholder="e.g. We have two cases of these already"
          className={cn(inputCls, 'h-auto py-2 resize-y')} data-testid="review-note" />
      </Field>
      {refused && <ErrorNote error={{ message: refused }} />}
      <div className="flex flex-wrap gap-2">
        <Btn kind="danger" busy={busy} disabled={!note.trim()} onClick={sendBack} data-testid="review-send-back">Send it back</Btn>
        <Btn disabled={busy} onClick={() => { setReturning(false); setNote('') }}>Cancel</Btn>
      </div>
    </div>
  )
}
