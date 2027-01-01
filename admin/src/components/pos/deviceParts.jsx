// The parts Store tech's device pages share (Tills, Venue hub, Printers, Card
// machines, Remote access): the setup kept up to date while a page is open,
// numbered steps, a line to copy, a window's last row. (Folded settings: Fold in shared.jsx.)
// What they say comes from deviceWords.js.

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Copy, Minus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, ErrorNote } from '@/components/kit'
import { withBoard } from '@shared/deviceWords.js'
import { usePosVenues } from './shared'

/** The time, moving on every 30 seconds, for "last seen 5 minutes ago". */
export function useNow(every = 30_000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(t)
  }, [every])
  return now
}

/**
 * The setup with its devices and printers as they are now: the page's own copy
 * is read once, so what Device status reads (GET /tech-board, every minute)
 * goes over it whenever that is newer. Every 5 seconds while something linked
 * hasn't been heard from, so a device just linked is seen to work.
 */
export function useLiveSetup(venueId, setup) {
  const api = useApi()
  const qc = useQueryClient()
  const board = useQuery({
    queryKey: ['tech-board', venueId], queryFn: () => api.get('/tech-board/venues/' + venueId), enabled: !!venueId,
    refetchInterval: q => ((q.state.data?.devices || []).some(d => d.paired && !d.last_seen_at && Date.now() - new Date(d.paired_at).getTime() < 5 * 60_000) ? 5_000 : 60_000),
  })
  const readAt = qc.getQueryState(['pos-setup', venueId])?.dataUpdatedAt || 0
  const newer = board.dataUpdatedAt > readAt
  const live = useMemo(() => (newer ? withBoard(setup, board.data) : setup), [setup, board.data, newer])
  const now = Math.max(useNow(), board.dataUpdatedAt, readAt)
  return { setup: live, now }
}

/** " at Ware" for the title of a window that adds something to a venue; '' for a group with one. */
export function useAtVenue(venueId) {
  const { venues } = usePosVenues()
  const name = venues.length > 1 && venues.find(v => v.id === venueId)?.name
  return name ? ' at ' + name : ''
}

/** After a device is linked, changed or taken off: both copies are read again. */
export function useSetupChanged(venueId) {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
    qc.invalidateQueries({ queryKey: ['tech-board', venueId] })
  }
}

/** Something to do in order: <Steps><Step title="On the tablet">…</Step></Steps>. */
export const Steps = ({ children, className, testid }) => <ol className={cn('space-y-5 [counter-reset:step]', className)} data-testid={testid}>{children}</ol>
export function Step({ title, children }) {
  return (
    <li className="flex gap-3 [counter-increment:step]">
      <span aria-hidden="true" className="w-8 h-8 shrink-0 rounded-full bg-foreground text-background text-sm font-bold flex items-center justify-center before:content-[counter(step)]" />
      <div className="flex-1 min-w-0 pt-1 space-y-2">
        <p className="text-sm font-semibold">{title}</p>
        {children}
      </div>
    </li>
  )
}

/** An address or a command to take to another computer: `what` names it on the button. */
export function CopyLine({ text, shown = text, what, testid, copyTestid }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* it is on screen to copy by hand */ }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="flex-1 min-w-[12rem] rounded-lg border bg-background px-3 py-3 text-sm font-mono font-semibold break-all select-all" data-testid={testid}>{shown}</code>
      <Btn onClick={copy} title={'Copy ' + what} data-testid={copyTestid}>{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy'}</Btn>
    </div>
  )
}

/** Names and what they are: rows of [label, value]; an empty value leaves its row out. */
export function Facts({ rows }) {
  return (
    <dl className="rounded-lg border bg-background divide-y text-sm">
      {rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => (
        <div key={k} className="flex flex-wrap gap-x-3 px-3 py-2">
          <dt className="w-36 shrink-0 text-muted-foreground">{k}</dt>
          <dd className="flex-1 min-w-[10rem] break-words font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The last row of a window that saves: its button, Cancel, and beside them
 * (`why`) what is still missing, else what went wrong: with something missing
 * the form has changed since, and the old refusal isn't about it. The first moments after a
 * tap answer nothing, so a button that changes its meaning isn't tapped twice.
 */
export function WindowFoot({ label, onSave, busy, disabled, onCancel, cancel = 'Cancel', error, why, testid, children }) {
  return (
    <>
      <Btn kind="main" busy={!!busy} disabled={disabled} onClick={onSave} data-testid={testid}>{label}</Btn>
      {onCancel && <Btn disabled={!!busy} onClick={onCancel}>{cancel}</Btn>}
      {children}
      {(error || why) && <div className="basis-full">{why ? <p className="text-sm text-muted-foreground">{why}</p> : <ErrorNote error={error} />}</div>}
    </>
  )
}

/** A button that asks before it does something that can't be undone: the question takes its row. */
export function AskFirst({ label, title, text, yes, onYes, mutation, disabled, testid }) {
  const [asking, setAsking] = useState(false)
  if (!asking) return <Btn disabled={disabled} onClick={() => { mutation.reset(); setAsking(true) }} data-testid={testid}>{label}</Btn>
  return (
    <Ask title={title} text={text} yes={yes} busy={mutation.isPending} error={mutation.error} testid={testid + '-ask'} className="basis-full"
      onYes={onYes ?? (() => mutation.mutate())} onNo={() => setAsking(false)} />
  )
}

// Each state's mark (as on the hexagons), so the list never reads by colour alone.
const MARK = { ok: Check, warn: AlertTriangle, bad: X, muted: Minus }
const MARK_FILL = { ok: 'bg-[#15803d] text-white', warn: 'bg-[#fbbf24] text-[#1c1917]', bad: 'bg-[#b91c1c] text-white', muted: 'bg-[#cbd5e1] text-[#1e293b]' }

/** A tile's state (shared/techBoard.js TONES) as its mark in its colour. */
export function ToneMark({ tone, className }) {
  const Icon = MARK[tone] || Minus
  return (
    <span className={cn('inline-flex items-center justify-center w-6 h-6 rounded-full shrink-0', MARK_FILL[tone], className)} aria-hidden="true">
      <Icon className="w-4 h-4" strokeWidth={3} />
    </span>
  )
}
