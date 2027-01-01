// src/components/cashRecon/DeliveryApps.jsx
//
// Deliveroo and Just Eat orders for the cash-up (migration 448). Another tool
// reads the two partner pages and sends each day's orders once a day.
//
//   DeliveryAppsSettings      Cash-up settings > Deliveroo and Just Eat: the
//                             address and the key for the other tool, whether
//                             each day came in, and what fills each line
//   DeliveryAppsFillModal     the fill window (reconShared)
//   DeliveryAppsOrdersButton  a day's orders, on the day view: read only
//   DeliveryAppsDayNote       on a day already sent in whose figures now differ
//
// What counts and what isn't known is shared/deliveryApps.js: a figure that
// is null is shown as not known, never as nought.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, Copy, KeyRound, ReceiptText } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { APPS, FIGURES, termLabel } from '@shared/deliveryApps.js'
import { Ask, Btn, Chip, ErrorNote, Field, IconBtn, Modal, Note, Pick, SaveRow, Section, Segmented, Switch, btnCls, inputCls } from '@/components/kit'
import { DAY_STARTS, MappingGroups, ReconFillModal, SummaryRow, money, useReconLinkPerms } from './reconShared'

const when = iso => (iso ? format(new Date(iso), 'd MMM, HH:mm') : '')
const dayName = d => format(parseISO(d), 'EEE d MMM')
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const notKnown = <span className="text-amber-800">not known</span>
const amount = (v, cur) => (v == null ? notKnown : money(v, cur))

export function useDeliveryAppsLink(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['delivery-apps-link', venueId],
    queryFn: () => api.get(`/delivery-apps/venues/${venueId}/link`),
    enabled: !!venueId,
    staleTime: 60_000,
  })
}

// ── Settings ─────────────────────────────────────────────────────────────────

const draftOf = (link, usualStart) => ({
  is_on: link?.is_on ?? true, rung_up_on_till: link?.rung_up_on_till ?? null, day_starts_at: link?.day_starts_at ?? usualStart ?? '00:00',
  mappings: { income: {}, takings: {}, sc: {}, ...(link?.mappings || {}) },
})

export function DeliveryAppsSettings({ venueId, config }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canSetup, ready } = useReconLinkPerms()
  const { data, error } = useDeliveryAppsLink(venueId)
  const link = data?.link ?? null
  // By value: a new key or a report coming in must not drop what is being changed.
  const saved = JSON.stringify(draftOf(link, data?.usual_start))
  const base = useMemo(() => JSON.parse(saved), [saved])
  const [draft, setDraft] = useState(base)
  // A save of one part leaves what is being changed in the other.
  const was = useRef(base)
  useEffect(() => {
    const before = was.current
    was.current = base
    setDraft(d => Object.fromEntries(Object.keys(base).map(k => [k, JSON.stringify(d[k]) === JSON.stringify(before[k]) ? base[k] : d[k]])))
  }, [base])
  const [picking, setPicking] = useState(null) // { group, id, name }
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['cash-retrieve', venueId] })
    return qc.invalidateQueries({ queryKey: ['delivery-apps-link', venueId] })
  }
  const save = useMutation({
    mutationFn: body => api.put(`/delivery-apps/venues/${venueId}/link`, body),
    // What was saved as it came back: the same terms in another key order are no change.
    onSuccess: r => { setDraft(d => ({ ...draftOf(r.link, data?.usual_start), rung_up_on_till: d.rung_up_on_till })); return refresh() },
  })
  const saveTill = useMutation({ mutationFn: body => api.put(`/delivery-apps/venues/${venueId}/link`, body), onSuccess: refresh })
  // The question about the till has its own Save.
  const mine = d => JSON.stringify({ ...d, rung_up_on_till: null })
  const dirty = mine(draft) !== mine(base)
  const setField = (group, id, terms) => setDraft(d => {
    const g = { ...d.mappings[group] }
    if (terms.length) g[id] = terms
    else delete g[id]
    return { ...d, mappings: { ...d.mappings, [group]: g } }
  })
  if (error) return <ErrorNote error={error} />
  if (!data) return null

  return (
    <div className="max-w-3xl space-y-4" data-testid="delivery-apps-settings">
      <p className="text-sm text-muted-foreground">
        Another tool reads your Deliveroo and Just Eat pages and sends each day&apos;s orders here, usually the morning after.
        They fill in the cash-up. They are records of past days: they never reach the kitchen or the live orders.
      </p>
      {ready && !canSetup && <Note tone="info">Only owners and admins can change this. You can see how it is set up.</Note>}
      <KeySection venueId={venueId} data={data} canSetup={canSetup} onMade={refresh} />
      <Arrivals venueId={venueId} />
      <Section title="Are these orders rung up on a till too?" testid="delivery-apps-till"
        hint="So the sales figures, the forecast and stock count each order once. The cash-up fills in the same either way.">
        {draft.rung_up_on_till == null && <Note>Until you answer, these orders are left out of the sales figures and take nothing off stock.</Note>}
        <Segmented label="Rung up on a till too" value={draft.rung_up_on_till == null ? null : draft.rung_up_on_till ? 'yes' : 'no'} disabled={!canSetup}
          onChange={v => setDraft(d => ({ ...d, rung_up_on_till: v === 'yes' }))}
          options={[{ value: 'no', label: 'No, only on the apps', testid: 'rung-no' }, { value: 'yes', label: 'Yes, on a till as well', testid: 'rung-yes' }]} />
        {draft.rung_up_on_till === true && <p className="text-sm text-muted-foreground">The till&apos;s sale counts, so these orders don&apos;t count again.</p>}
        {draft.rung_up_on_till === false && <p className="text-sm text-muted-foreground">They count as Delivery apps. Their dishes come off stock once each name is matched to one of yours.</p>}
        <div className="flex flex-wrap items-center gap-3">
          {canSetup && <SaveRow dirty={draft.rung_up_on_till !== base.rung_up_on_till} mutation={saveTill} onSave={() => saveTill.mutate({ ...base, rung_up_on_till: draft.rung_up_on_till })} testid="delivery-apps-till-save" />}
          {link?.last_push_at && <Link to="/integrations/mapping?connection=delivery_apps" className={btnCls('plain')}>Match the dish names</Link>}
        </div>
      </Section>
      <Section title="What fills each line" testid="delivery-apps-mapping"
        hint="Each line of the cash-up is filled with the figures you add to it. A line with none is never changed.">
        <div className="text-sm text-muted-foreground space-y-1">
          <p><strong className="text-foreground">Deliveroo</strong> shows only a subtotal for each order. Orders adds those up. Gross and net sales are Deliveroo&apos;s own figures for the day.</p>
          <p><strong className="text-foreground">Just Eat</strong> shows what each guest paid. Orders adds that up, with fees and after discounts.</p>
          <p>Neither app sends VAT, and the commission comes only on their weekly invoice, so neither can be filled in here.</p>
        </div>
        <MappingGroups config={config} mappings={draft.mappings} termLabel={termLabel} readOnly={!canSetup} emptyText="Typed in by hand"
          onChange={setField} onAdd={(group, f) => setPicking({ group, id: f.id, name: f.name })} />
        <Field label="The day starts at" hint="An order placed before this time counts on the day before.">
          <Pick value={draft.day_starts_at} disabled={!canSetup} onChange={v => setDraft(d => ({ ...d, day_starts_at: v }))}
            options={[...new Set([draft.day_starts_at, ...DAY_STARTS])].sort().map(t => ({ value: t, label: t }))} className="w-32" />
        </Field>
        <div className="flex items-start justify-between gap-4 border-t pt-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Take in new orders</p>
            <p className="text-sm text-muted-foreground mt-0.5">Off, the key stops working and nothing more comes in. What is here already stays.</p>
          </div>
          <Switch checked={draft.is_on} disabled={!canSetup} label="Take in new orders" onChange={v => setDraft(d => ({ ...d, is_on: v }))} />
        </div>
        {canSetup && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate({ ...draft, rung_up_on_till: base.rung_up_on_till })} testid="delivery-apps-save" />}
      </Section>
      {picking && (
        <FigurePicker name={picking.name} onClose={() => setPicking(null)}
          onPick={term => { setField(picking.group, picking.id, [...(draft.mappings[picking.group]?.[picking.id] || []), term]); setPicking(null) }} />
      )}
    </div>
  )
}

function CopyLine({ label, value, testid }) {
  const [copied, setCopied] = useState(null)
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied('yes') } catch { setCopied('no') }
  }
  return (
    <Field label={label} error={copied === 'no' ? 'It could not be copied. Press and hold the text to copy it.' : undefined}>
      <div className="flex gap-2">
        <input readOnly value={value} onFocus={e => e.target.select()} className={cn(inputCls, 'font-mono min-w-0')} aria-label={label} data-testid={testid} />
        <Btn onClick={copy}><Copy className="w-4 h-4" /> {copied === 'yes' ? 'Copied' : 'Copy'}</Btn>
      </div>
    </Field>
  )
}

function KeySection({ venueId, data, canSetup, onMade }) {
  const api = useApi()
  const { link, address } = data
  const [asking, setAsking] = useState(false)
  const [made, setMade] = useState(null)
  const make = useMutation({
    mutationFn: () => api.post(`/delivery-apps/venues/${venueId}/key`, {}),
    onSuccess: r => { setAsking(false); setMade(r.key); onMade() },
  })
  return (
    <Section title="The address and the key" hint="The other tool needs both. Each venue has a key of its own, and the key says which venue the orders are for." testid="delivery-apps-key">
      <CopyLine label="The address" value={address} testid="delivery-apps-address" />
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm flex-1 min-w-[12rem]">
          {link?.has_key
            ? <>The key ends in <strong>{link.key_hint}</strong>, made {when(link.key_made_at)}{link.key_made_by ? ' by ' + link.key_made_by : ''}. {!link.is_on && <Chip tone="due">Switched off</Chip>}</>
            : 'There is no key yet, so nothing can come in.'}
        </p>
        {canSetup && !asking && (
          <Btn kind={link?.has_key ? 'plain' : 'next'} busy={make.isPending} onClick={() => (link?.has_key ? setAsking(true) : make.mutate())} data-testid="delivery-apps-make-key">
            <KeyRound className="w-4 h-4" /> {link?.has_key ? 'Replace the key' : 'Make a key'}
          </Btn>
        )}
      </div>
      {asking && (
        <Ask title="Replace the key?" text="The old key stops working at once. Nothing comes in until the new one is in the other tool." yes="Yes, make a new key"
          busy={make.isPending} onYes={() => make.mutate()} onNo={() => setAsking(false)} testid="delivery-apps-replace" />
      )}
      <ErrorNote error={make.error} />
      <div className="text-sm border-t pt-4 space-y-1">
        <p className="font-semibold">What to put in the other tool</p>
        <ol className="list-decimal pl-5 space-y-1 text-muted-foreground">
          <li>The address above, as the place to send the daily report (a POST of JSON).</li>
          <li>The key, sent with each report as <code className="text-foreground">Authorization: Bearer</code> and then the key. If it asks for a token or a secret, paste only the key.</li>
          <li>Ask it to send one report, then look below: the day should say it came in.</li>
        </ol>
      </div>
      {link?.last_push_at && <p className="text-sm text-muted-foreground">Last report {when(link.last_push_at)}{link.sent_as ? ', sent as "' + link.sent_as + '"' : ''}.</p>}
      {link?.last_error && <Note tone="late" testid="delivery-apps-error">{link.last_error} ({when(link.last_error_at)})</Note>}
      <p className="text-sm text-muted-foreground">
        Each report is kept as it came for a year, with people&apos;s names taken out after {data.names_days} days. The orders stay.
      </p>
      {made && (
        <Modal title="The new key" onClose={() => setMade(null)} losing="The key is shown only now. Without it you have to make another." testid="delivery-apps-made"
          footer={<Btn kind="main" onClick={() => setMade(null)}>It is in the other tool</Btn>}>
          <p className="text-sm">Copy it into the other tool now. It isn&apos;t shown again, and nobody can look it up here. Don&apos;t send it in a chat or an email.</p>
          <CopyLine label="The key" value={made} testid="delivery-apps-new-key" />
        </Modal>
      )}
    </Section>
  )
}

/** What one app's day amounts to: [tone, words, more]. */
function appState(a, arrived) {
  if (!arrived) return ['due', 'Not in yet']
  if (a.status === 'signed_out') return ['late', 'Signed out', 'Log in to ' + a.label + ' again in the other tool']
  if (a.status === 'error') return ['late', 'Could not be read']
  if (a.status == null) return ['due', 'Not in the report']
  if (a.unread) return ['late', plural(a.unread, 'order') + ' could not be read', 'So its orders are not filled in']
  if (!a.reported) return ['due', 'Came without its orders']
  return ['done', plural(a.orders, 'order')]
}
/** What needs a look on an app's day that did come in. */
function looks(a) {
  return [
    a.several_days && 'Its report held other days too, so its totals are not used. Send one report for each day',
    a.unknown && plural(a.unknown, 'order') + ' with a status we don\'t know, not counted',
    a.no_amount && plural(a.no_amount, 'order') + ' with no amount',
    a.missing && plural(a.missing, 'order') + ' sent before but not the last time, still counted',
    a.reported && a.app_orders != null && a.app_orders !== a.orders && a.label + ' says ' + plural(a.app_orders, 'order') + ', ' + a.orders + ' counted here',
  ].filter(Boolean)
}

function Arrivals({ venueId }) {
  const api = useApi()
  const { data, error } = useQuery({ queryKey: ['delivery-apps-arrivals', venueId], queryFn: () => api.get(`/delivery-apps/venues/${venueId}/arrivals`), refetchInterval: 60_000 })
  const [open, setOpen] = useState(null)
  return (
    <Section title="Did each day come in?" hint="The last two weeks, newest first. A day that didn't come in is not known: it is never filled in as nought." testid="delivery-apps-arrivals">
      <ErrorNote error={error} />
      {data && !data.days.length && <p className="text-sm text-muted-foreground">Nothing has come in yet.</p>}
      {data?.days.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {data.days.map(d => (
            <li key={d.date} className="p-3 flex flex-wrap items-start gap-x-3 gap-y-2" data-testid={'arrival-' + d.date}>
              <span className="w-28 shrink-0 text-sm font-semibold pt-0.5">{dayName(d.date)}</span>
              <div className="flex-1 min-w-[14rem] space-y-1">
                {!d.arrived && <Chip tone={d.due ? 'plain' : 'late'}>{d.due ? 'Due this morning' : 'Did not come in'}</Chip>}
                {!d.arrived && d.apps.some(a => a.listed > 0) && <p className="text-sm text-muted-foreground">{plural(d.apps.reduce((n, a) => n + a.listed, 0), 'order')} came with another day&apos;s report. This day needs a report of its own.</p>}
                {d.arrived && d.apps.map(a => {
                  const [tone, text, more] = appState(a, true)
                  return (
                    <div key={a.source} className="text-sm">
                      <span className="inline-flex flex-wrap items-center gap-2"><span>{a.label}</span><Chip tone={tone}>{text}</Chip></span>
                      {[more, ...looks(a)].filter(Boolean).map(t => <p key={t} className="text-muted-foreground">{t}.</p>)}
                    </div>
                  )
                })}
                {d.sent_in_different && <Note>Already sent in, and these orders now say something else: {differs(d.sent_in_different, data.currency)}.</Note>}
              </div>
              <Btn onClick={() => setOpen(d.date)}>See the orders</Btn>
            </li>
          ))}
        </ul>
      )}
      {open && <DayOrders venueId={venueId} date={open} onClose={() => setOpen(null)} />}
    </Section>
  )
}
const differs = (lines, cur) => lines.map(l => `${l.name} has ${money(l.now, cur)}, the orders say ${money(l.orders, cur)}`).join('; ')

function FigurePicker({ name, onPick, onClose }) {
  const [sign, setSign] = useState(1)
  return (
    <Modal title={'Add to ' + name} onClose={onClose} dirty={false} testid="delivery-apps-picker">
      <Segmented value={sign} onChange={setSign} label="Add or take off" options={[{ value: 1, label: 'Add' }, { value: -1, label: 'Take off' }]} />
      {Object.entries(FIGURES).map(([app, figures]) => (
        <div key={app}>
          <h3 className="text-sm font-semibold pb-1">{APPS[app]}</h3>
          <div className="space-y-2">
            {Object.entries(figures).map(([kind, f]) => (
              <Btn key={kind} onClick={() => onPick({ sign, kind, ref: app })} data-testid={`pick-${app}-${kind}`} className="w-full h-auto min-h-[3rem] py-2 justify-start text-left whitespace-normal shrink">
                <span><span className="block">{f.label}</span><span className="block font-normal text-muted-foreground">{f.hint}</span></span>
              </Btn>
            ))}
          </div>
        </div>
      ))}
    </Modal>
  )
}

// ── Filling in ───────────────────────────────────────────────────────────────

const SOURCE = { name: 'Deliveroo and Just Eat', path: '/delivery-apps', valueKey: 'source', settingsHint: 'Cash-up settings > Deliveroo and Just Eat' }

export function DeliveryAppsFillModal({ venueId, dates, onClose, onApplied }) {
  return (
    <ReconFillModal source={SOURCE} venueId={venueId} dates={dates} onClose={onClose} onApplied={onApplied} termLabel={termLabel}
      subtitle={data => [data.last_push_at ? 'Last report ' + when(data.last_push_at) : 'No report has come in yet', 'The day starts at ' + data.day_starts_at].join(' · ')}
      hasSales={d => d.orders > 0 && d.apps.some(a => a.reported)}
      fillable={d => d.known} notFillable="Not in yet"
      notices={data => (data.days.some(d => d.apps.some(a => !a.reported && a.listed > 0))
        ? <Note className="m-4 mb-0">Some of these orders came with another day&apos;s report, so they are only part of the day. It can&apos;t be filled in until its own report comes.</Note> : null)}
      summary={(days, currency) => Object.entries(APPS).map(([key, label]) => (
        <SummaryRow key={key} label={label} days={days} render={d => {
          const a = d.apps.find(x => x.source === key)
          const [tone, text] = appState(a, a.status != null || a.listed > 0)
          return (
            <>
              <div>{amount(a.figures.orders, currency)}</div>
              <div className={tone === 'done' ? 'text-muted-foreground' : 'text-amber-800'}>{text}</div>
              {looks(a).map(t => <div key={t} className="text-amber-800">{t}</div>)}
            </>
          )
        }} />
      ))}
    />
  )
}

// ── A day's orders ───────────────────────────────────────────────────────────

const move = (date, n) => { const x = new Date(date + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

function useDay(venueId, date, enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: ['delivery-apps-day', venueId, date], queryFn: () => api.get(`/delivery-apps/venues/${venueId}/day?date=${date}`), enabled: enabled && !!venueId && !!date })
}

export function DeliveryAppsOrdersButton({ venueId, date }) {
  const { data } = useDeliveryAppsLink(venueId)
  const [open, setOpen] = useState(false)
  if (!data?.link?.last_push_at || !date) return null
  return (
    <>
      <Btn onClick={() => setOpen(true)} data-testid="delivery-apps-orders"><ReceiptText className="w-4 h-4" /> Deliveroo and Just Eat</Btn>
      {open && <DayOrders venueId={venueId} date={date} onClose={() => setOpen(false)} />}
    </>
  )
}

/** On a day already sent in: its orders came or changed afterwards. */
export function DeliveryAppsDayNote({ venueId, date, sentIn }) {
  const { data: link } = useDeliveryAppsLink(venueId)
  const { data } = useDay(venueId, date, sentIn && !!link?.link?.last_push_at)
  if (!sentIn || !data?.sent_in_different) return null
  return (
    <Note testid="delivery-apps-day-note">
      This day is sent in, and the Deliveroo and Just Eat figures here now say something else: {differs(data.sent_in_different, data.currency)}. Open the day again to fill them in.
    </Note>
  )
}

function DayOrders({ venueId, date: first, onClose }) {
  const [date, setDate] = useState(first)
  const { data: d, error } = useDay(venueId, date)
  const cur = d?.currency
  const clock = iso => new Intl.DateTimeFormat('en-GB', { timeZone: d.timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
  return (
    <Modal title="Deliveroo and Just Eat orders" onClose={onClose} dirty={false} wide testid="delivery-apps-day">
      <div className="flex items-center gap-2">
        <IconBtn icon={ChevronLeft} label="The day before" onClick={() => setDate(x => move(x, -1))} />
        <p className="flex-1 text-center text-sm font-semibold">{format(parseISO(date), 'EEEE d MMMM yyyy')}</p>
        <IconBtn icon={ChevronRight} label="The day after" onClick={() => setDate(x => move(x, 1))} />
      </div>
      <ErrorNote error={error} />
      {d?.sent_in_different && <Note>This day is already sent in, and the orders now say something else: {differs(d.sent_in_different, cur)}.</Note>}
      {d && (
        <div className="grid sm:grid-cols-2 gap-3">
          {d.apps.map(a => <AppFigures key={a.source} a={a} cur={cur} />)}
        </div>
      )}
      {d && !d.orders.length && <p className="text-sm text-muted-foreground">No orders for this day have come in.</p>}
      {d?.orders.length > 0 && (
        <ul className="divide-y rounded-lg border" data-testid="delivery-apps-orders-list">
          {d.orders.map(o => <OrderRow key={o.id} o={o} cur={cur} clock={clock} />)}
        </ul>
      )}
      {d?.refunds.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold pb-1">Refunds that day</h3>
          <ul className="divide-y rounded-lg border">
            {d.refunds.map(r => (
              <li key={r.id} className="px-3 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{r.source_label} {r.order_number}</span>
                <span className="text-muted-foreground flex-1">{[r.reason, r.status].filter(Boolean).join(' · ')}</span>
                {!r.counts && <Chip>{r.order_left_out ? 'Its order isn\'t counted' : 'Not counted'}</Chip>}
                <span className="font-semibold tabular-nums">{amount(r.refund_pence == null ? null : r.refund_pence / 100, cur)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-sm text-muted-foreground">Cancelled, rejected and refunded orders are listed and not counted. Customers&apos; names are never sent with the orders.</p>
    </Modal>
  )
}

function AppFigures({ a, cur }) {
  const [tone, text, more] = appState(a, a.status != null || a.listed > 0)
  return (
    <div className="rounded-lg border p-3 space-y-1 text-sm" data-testid={'delivery-app-' + a.source}>
      <p className="flex flex-wrap items-center gap-2 font-semibold">{a.label} <Chip tone={tone}>{text}</Chip></p>
      {Object.entries(FIGURES[a.source]).map(([k, f]) => (
        <p key={k} className="flex justify-between gap-3"><span className="text-muted-foreground">{f.label}</span><span className="tabular-nums">{amount(a.figures[k], cur)}</span></p>
      ))}
      {[more, ...looks(a)].filter(Boolean).map(t => <p key={t} className="text-amber-800">{t}.</p>)}
    </div>
  )
}

const PARTS = [['subtotal_pence', 'Subtotal'], ['delivery_fee_pence', 'Delivery fee'], ['service_fee_pence', 'Service fee'], ['discount_pence', 'Discounts'], ['stampcard_pence', 'StampCards'], ['total_pence', 'Total']]

function OrderRow({ o, cur, clock }) {
  return (
    <li>
      <details className="group">
        <summary className="min-h-[3.5rem] px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm cursor-pointer touch-manipulation">
          <span className="w-12 tabular-nums">{clock(o.placed_at)}</span>
          <span className="flex-1 min-w-[8rem]">
            <span className="font-semibold">{o.source_label} {o.order_number}</span>
            <span className="block text-muted-foreground">{[o.service, o.payment].filter(Boolean).join(' · ')}</span>
          </span>
          {!o.counts && <Chip tone={o.unknown ? 'due' : 'late'}>{o.unknown ? (o.status ? '"' + o.status + '"' : 'No status') + ': needs a look' : o.why_not}</Chip>}
          {o.missing && <Chip tone="due">Not in the last report</Chip>}
          <span className={cn('font-semibold tabular-nums', !o.counts && 'line-through text-muted-foreground font-normal')}>{amount(o.amount_pence == null ? null : o.amount_pence / 100, cur)}</span>
        </summary>
        <div className="px-3 pb-3 space-y-2 text-sm">
          {o.items.map((i, n) => (
            <p key={n} className="flex justify-between gap-3"><span>{i.qty} x {i.name}</span>{i.total_pence != null && <span className="tabular-nums">{money(i.total_pence / 100, cur)}</span>}</p>
          ))}
          <div className="border-t pt-2">
            {PARTS.filter(([k]) => o[k] != null).map(([k, label]) => (
              <p key={k} className="flex justify-between gap-3 text-muted-foreground"><span>{label}</span><span className="tabular-nums">{money(o[k] / 100, cur)}</span></p>
            ))}
          </div>
        </div>
      </details>
    </li>
  )
}
