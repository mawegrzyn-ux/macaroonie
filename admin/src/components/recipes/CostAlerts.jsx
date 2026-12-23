// src/components/recipes/CostAlerts.jsx
//
// Price creep on the Menu margins page (inventory phase 7b, migration 315;
// docs/INVENTORY.md 8.2): a line across the page when supplier price changes
// took dishes over their cost target or limit and nobody has marked them seen
// yet ("4 dishes crossed 35% since 1 Dec: Chicken thighs up 12%"), at the
// page's venue (every venue on the group's prices). See them opens a drawer
// of the alerts of the last 90 days (back to the oldest not seen yet, when
// that is older, so what the line counts is listed): each dish at its venue
// and order type, its cost % before and after, what moved (each item's cost
// per kg, litre or each, and what it did to a serving), where the change came
// from, and who marked it seen. Mark as seen (Costing manage, on the line,
// which asks, or in the drawer) clears every unseen alert at the venue for
// everyone. ?alerts=1 opens the drawer (Home's card links here); &alert= (a
// report row) marks that alert in it.
// Loaded on demand by pages/MenuMargins.jsx.
// API: routes/costAlerts.js (/api/cost-alerts). The line's words come from the
// API (alertSummary() in shared/priceCreep.js); the page shows them.

import { useCallback, useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { TrendingDown, TrendingUp, Check } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Chip, Drawer, ErrorNote, Field, Note, inputCls } from '@/components/kit'
import { pounds, Waiting } from '@/components/recipes/shared'
import { perBaseText } from '@shared/costing.js'
import { moveWords, dayWords, CREEP_SOURCES } from '@shared/priceCreep.js'
import { alertSays, backUnder } from './marginWords'

const DAYS = 90
// Days of the person's own calendar: in summer the UTC day is still yesterday just after midnight.
const dayFrom = n => format(addDays(new Date(), n), 'yyyy-MM-dd')
// Snoozed to a day still to come: from that day on it is on the page again.
const isAsleep = a => !!a.snoozed_until && a.snoozed_until > dayFrom(0)
const signed = p => (p == null ? '' : (p < 0 ? '-' : '+') + pounds(Math.abs(p)))

function useMarkSeen(venueId) {
  const api = useApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.post('/cost-alerts/seen', venueId ? { venue_id: venueId } : {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cost-alerts'] }),
  })
}

export default function CostAlerts({ venueId = '', canManage = false, open = false, alertId = '', onOpen, onClose }) {
  const api = useApi()
  const q = venueId ? '?venue_id=' + venueId : ''
  const summary = useQuery({ queryKey: ['cost-alerts', 'summary', venueId], queryFn: () => api.get('/cost-alerts/summary' + q) })
  const seen = useMarkSeen(venueId)
  const [asking, setAsking] = useState(false)
  const s = summary.data
  const some = s?.count > 0 || s?.back_under > 0
  useEffect(() => { setAsking(false) }, [venueId, some])
  return (
    <>
      <ErrorNote error={summary.error} />
      {some && !asking && (
        <Note tone={s.count > 0 ? 'due' : 'done'} testid="cost-alerts-banner" className="flex flex-wrap items-center gap-3">
          {s.count > 0 ? <TrendingUp className="w-5 h-5 shrink-0" aria-hidden="true" /> : <TrendingDown className="w-5 h-5 shrink-0" aria-hidden="true" />}
          <p className="flex-1 min-w-[14rem] font-medium" data-testid="cost-alerts-words">{s.count > 0 ? s.words : backUnder(s.back_under)}</p>
          <Btn className="text-foreground" onClick={onOpen} data-testid="cost-alerts-open">See them</Btn>
          {canManage && <Btn kind="quiet" onClick={() => { seen.reset(); setAsking(true) }} data-testid="cost-alerts-seen"><Check className="w-4 h-4" />Mark as seen</Btn>}
        </Note>
      )}
      {some && asking && (
        <Ask title="Mark these as seen for everyone?" text={'They go from here and from Home. The list of what changed keeps them for ' + DAYS + ' days.'} yes="Yes, mark as seen" danger={false}
          busy={seen.isPending} error={seen.error} onYes={() => seen.mutate()} onNo={() => setAsking(false)} testid="cost-alerts-seen-ask" />
      )}
      {open && <AlertList key={venueId} venueId={venueId} canManage={canManage} alertId={alertId} onClose={onClose} oldest={s?.since || ''} unseenCount={s?.count || 0} />}
    </>
  )
}

function AlertList({ venueId, canManage, alertId, onClose, oldest = '', unseenCount = 0 }) {
  const api = useApi()
  // The last 90 days, or back to the oldest alert nobody has seen (the line counts those).
  const [recent] = useState(() => dayFrom(-DAYS))
  const since = oldest && oldest < recent ? oldest : recent
  const params = new URLSearchParams({ since, limit: '200', ...(venueId ? { venue_id: venueId } : {}) }).toString()
  const list = useQuery({ queryKey: ['cost-alerts', 'list', params], queryFn: () => api.get('/cost-alerts?' + params) })
  const seen = useMarkSeen(venueId)
  // The notes typed and not saved, by alert: closing asks.
  const [typed, setTyped] = useState({})
  const onTyped = useCallback((id, yes) => setTyped(t => (!!t[id] === yes ? t : { ...t, [id]: yes })), [])
  const alerts = list.data?.alerts || []
  // Every unseen alert at the venue, as the line's Mark as seen does, also any beyond the list.
  const unseen = Math.max(alerts.filter(a => !a.seen_at).length, unseenCount)
  const span = since === recent ? 'in the last ' + DAYS + ' days' : 'since ' + dayWords(since)
  return (
    <Drawer title="What price changes did" onClose={onClose} wide dirty={Object.values(typed).some(Boolean)}
      footer={canManage && unseen > 0 ? (
        <Btn kind="main" busy={seen.isPending} onClick={() => seen.mutate()} data-testid="cost-alerts-seen-all"><Check className="w-4 h-4" />Mark {unseen} as seen for everyone</Btn>
      ) : null}>
      <div className="space-y-3" data-testid="cost-alerts-list">
        <p className="text-sm">Dishes a price or a recipe change took over their cost target, or back under it, {span}.</p>
        <ErrorNote error={list.error || seen.error} />
        {list.isLoading ? <Waiting /> : !list.error && !alerts.length ? (
          <p className="text-sm text-muted-foreground">None: no dish crossed its cost target.</p>
        ) : alerts.map(a => <AlertCard key={a.id} a={a} prices={list.data?.sees_prices} marked={a.id === alertId} canManage={canManage} onTyped={onTyped} />)}
      </div>
    </Drawer>
  )
}

function AlertCard({ a, prices, marked, canManage, onTyped }) {
  const causes = Array.isArray(a.causes) ? a.causes : []
  const asleep = isAsleep(a)
  return (
    <section className={cn('rounded-xl bg-muted px-4 py-3 space-y-2', marked && 'ring-2 ring-foreground')} data-testid="cost-alert">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-extrabold flex-1 min-w-0">{a.name}</h3>
        <Chip tone={a.seen_at ? 'plain' : 'due'}>{a.seen_at ? 'Seen by ' + (a.seen_by || 'someone') : 'Not seen yet'}</Chip>
      </div>
      <p className="text-sm">{alertSays(a)}</p>
      <p className="text-sm text-muted-foreground">{[a.venue, a.menu, a.order_type].filter(Boolean).join(', ')}, {dayWords(a.day)}.</p>
      {causes.length > 0 ? (
        <ul className="text-sm rounded-xl bg-background divide-y">
          {causes.map(c => (
            <li key={c.item_id || c.name} className="px-3 py-2">
              <span className="font-semibold">{moveWords(c)}</span>
              <span className="block text-muted-foreground tabular-nums">
                {'From ' + (c.before == null ? 'no price' : perBaseText(c.before, c.base_unit)) + ' to ' + (c.after == null ? 'no price' : perBaseText(c.after, c.base_unit))}
                {c.effect != null && ', ' + signed(c.effect) + ' a serving'}
                {prices && c.quote_after?.supplier ? ' (' + [c.quote_after.supplier, c.quote_after.pack].filter(Boolean).join(', ') + ')' : ''}.
              </span>
            </li>
          ))}
        </ul>
      ) : a.cause ? <p className="text-sm">{a.cause}</p> : null}
      <p className="text-sm text-muted-foreground">
        {CREEP_SOURCES[a.source] || 'A price change'}{a.changed_by ? ', by ' + a.changed_by : ''}.
        {asleep ? ' Out of sight until ' + dayWords(a.snoozed_until) + (a.snoozed_by ? ', by ' + a.snoozed_by : '') + '.' : ''}
      </p>
      {a.note && <p className="text-sm rounded-xl bg-background px-3 py-2" data-testid="cost-alert-note">{a.note}{a.noted_by ? <span className="block text-muted-foreground">{a.noted_by}</span> : null}</p>}
      {canManage && <AlertActions a={a} onTyped={onTyped} />}
    </section>
  )
}

// inventory.cost-alerts-more: snooze an alert to a day (off the page's line and Home until then), and a note on it.
const SNOOZES = [{ days: 1, label: 'Tomorrow' }, { days: 7, label: 'In a week' }, { days: 30, label: 'In a month' }]

function AlertActions({ a, onTyped }) {
  const api = useApi()
  const qc = useQueryClient()
  const [doing, setDoing] = useState(null)   // 'note' | 'snooze'
  const [note, setNote] = useState(a.note || '')
  const done = () => { setDoing(null); return qc.invalidateQueries({ queryKey: ['cost-alerts'] }) }
  const snooze = useMutation({ mutationFn: until => api.post('/cost-alerts/' + a.id + '/snooze', { until }), onSuccess: done })
  const save = useMutation({ mutationFn: () => api.put('/cost-alerts/' + a.id + '/note', { note: note.trim() || null }), onSuccess: done })
  const typed = doing === 'note' && note.trim() !== (a.note || '')
  useEffect(() => { onTyped(a.id, typed) }, [typed, a.id, onTyped])
  return (
    <div className="space-y-3">
      {!doing && (
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => { setNote(a.note || ''); setDoing('note') }} data-testid="cost-alert-note-open">{a.note ? 'Change the note' : 'Add a note'}</Btn>
          {isAsleep(a)
            ? <Btn busy={snooze.isPending} onClick={() => snooze.mutate(null)} data-testid="cost-alert-unsnooze">Show it again now</Btn>
            : <Btn onClick={() => setDoing('snooze')} data-testid="cost-alert-snooze-open">Remind me later</Btn>}
        </div>
      )}
      {doing === 'snooze' && (
        <Field label="Out of sight, for everyone, until" group>
          <div className="flex flex-wrap gap-2">
            {SNOOZES.map(o => <Btn key={o.days} disabled={snooze.isPending} onClick={() => snooze.mutate(dayFrom(o.days))} data-testid="cost-alert-snooze">{o.label}</Btn>)}
            <Btn kind="quiet" onClick={() => setDoing(null)}>Cancel</Btn>
          </div>
        </Field>
      )}
      {doing === 'note' && (
        <div className="space-y-2">
          <Field label="Note, for your team">
            <textarea className={cn(inputCls, 'h-auto min-h-[72px] py-2')} maxLength={500} value={note} onChange={e => setNote(e.target.value)}
              placeholder="What you found out, or what you'll do" data-testid="cost-alert-note-text" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Btn kind="next" busy={save.isPending} disabled={!typed} onClick={() => save.mutate()} data-testid="cost-alert-note-save">Save the note</Btn>
            <Btn onClick={() => setDoing(null)}>Cancel</Btn>
          </div>
        </div>
      )}
      <ErrorNote error={snooze.error || save.error} />
    </div>
  )
}
