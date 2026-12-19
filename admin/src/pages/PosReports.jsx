// src/pages/PosReports.jsx
//
// Till reports (/pos/reports, pos_reports): trading days with their X / Z
// figures and the Cash Recon fill, every check with its full history
// (event by event), changes the till made that the server refused
// (conflicts), the print queue, and the kitchen's speed of service (kds_log:
// every bump and remake from the kitchen screens). Figures come from
// dayFigures() in shared/pos/reports.js, the same code the till's X / Z
// report uses.
//
// ?check=<id>&venue=<id> opens a check, ?day=<id>&venue=<id> a trading day
// (a report's row links here: docs/REPORTS.md 8, lib/linked.js).

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { BarChart3, Loader2, ChevronLeft, AlertTriangle, CheckCircle2, Download, CalendarDays } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn, openPicker } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { checkTotals, modifierText, groupModifiers } from '@shared/pos/pricing.js'
import { TENDERS } from '@shared/pos/checks.js'
import { numberText } from '@shared/pos/numbers.js'
import { chargeLabel } from '@shared/pos/charges.js'
import { allergyText } from '@shared/pos/allergy.js'
import { voucherDayLines } from '@shared/pos/tickets.js'
import { PageHeader, VenueSelect, usePosVenue, ErrorNote, Btn, Segmented, money, inputCls } from '@/components/pos/shared'
import { useLinked } from '@/lib/linked'

const TABS = [
  { value: 'days', label: 'Days' },
  { value: 'checks', label: 'Checks' },
  { value: 'conflicts', label: 'Refused changes' },
  { value: 'print', label: 'Print queue' },
  { value: 'kitchen', label: 'Kitchen' },
]
const tenderLabel = k => TENDERS.find(t => t.key === k)?.label || k
const when = iso => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
const time = iso => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '')
const dayLabel = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

function Card({ title, children, actions }) {
  return (
    <section className="rounded-xl border bg-background overflow-hidden">
      <div className="px-4 py-3 section-head flex items-center gap-3">
        <h2 className="text-sm font-semibold flex-1">{title}</h2>
        {actions}
      </div>
      <div className="p-4">{children}</div>
    </section>
  )
}

function Rows({ rows }) {
  return (
    <dl className="divide-y text-sm">
      {rows.filter(Boolean).map(([k, v, strong], i) => (
        <div key={i} className={cn('flex justify-between gap-3 py-1.5', strong && 'font-semibold')}>
          <dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums text-right">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

// ── Days ─────────────────────────────────────────────────────────

function DayDetail({ venueId, dayId, onBack, onShowChecks }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('pos_reports')
  const { data: day, isLoading, error } = useQuery({
    queryKey: ['pos-day', venueId, dayId], queryFn: () => api.get(`/pos/venues/${venueId}/days/${dayId}`),
  })
  const fill = useMutation({
    mutationFn: () => api.post(`/pos/venues/${venueId}/days/${dayId}/fill-recon`, {}),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pos-day', venueId, dayId] }); qc.invalidateQueries({ queryKey: ['pos-days', venueId] }) },
  })
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" />
  if (error) return <ErrorNote error={error} />
  const f = day.figures
  const staffName = id => day.names.staff[id] || 'Unknown'
  const streamName = id => day.names.revenue_streams[id] || 'No revenue stream'
  const typeName = id => day.names.order_types[id] || 'No order type'
  const diff = day.declared_cash != null ? day.declared_cash - f.cash_expected : null
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Btn onClick={onBack} data-testid="day-back"><ChevronLeft className="w-4 h-4" /> Days</Btn>
        <h2 className="text-base font-semibold flex-1">
          {dayLabel(day.business_date)} · {day.live ? 'open now (X)' : day.is_generated ? 'test day' : 'Z ' + day.z_number}
        </h2>
        <Btn onClick={onShowChecks} data-testid="day-checks">Checks</Btn>
      </div>
      {day.live && <p className="text-sm text-muted-foreground">The day is still open: these figures are as of now. They're fixed when the day is closed on a till.</p>}
      {day.is_generated && (
        <p className="text-sm text-amber-800 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2" data-testid="day-test-note">
          Test sales made on the Test data page. Its checks aren't on any till, it has no Z number and it doesn't go into Cash Recon.
        </p>
      )}
      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Sales">
          <Rows rows={[
            ['Before discounts', money(f.sales.gross)],
            f.sales.discounts ? ['Discounts', '−' + money(f.sales.discounts)] : null,
            ['Sales', money(f.sales.net)],
            f.sales.service_charge ? ['Charges', money(f.sales.service_charge)] : null,
            ['Total', money(f.sales.total), true],
            ['Of which VAT', money(f.sales.vat_total)],
            ['Checks', f.counts.closed + (f.counts.open ? ' (+' + f.counts.open + ' open)' : '')],
            ['Covers', f.covers],
            ['Average check', money(f.sales.average_check)],
            f.covers ? ['Per cover', money(f.sales.per_cover)] : null,
          ]} />
        </Card>
        <Card title="Payments">
          <Rows rows={[
            ...f.tenders.map(t => [t.label + ' (' + t.count + ')', money(t.amount) + (t.refunds ? ' − ' + money(t.refunds) : '')]),
            f.tips ? ['Tips', money(f.tips)] : null,
            ['Takings', money(f.takings), true],
            f.takings_money != null && f.takings_money !== f.takings ? ['Money taken (without gift vouchers)', money(f.takings_money)] : null,
            ['Cash expected', money(f.cash_expected)],
            day.declared_cash != null ? ['Cash counted', money(day.declared_cash)] : null,
            diff != null ? ['Difference', (diff > 0 ? '+' : '') + money(diff), true] : null,
          ]} />
        </Card>
        {voucherDayLines(f.vouchers).length > 0 && (
          <Card title="Gift vouchers">
            {/* A line the ticket indents (two spaces) belongs to the one above it. */}
            <Rows rows={voucherDayLines(f.vouchers).map(([label, p]) => [label.startsWith('  ') ? <span className="pl-4">{label.trim()}</span> : label, money(p)])} />
          </Card>
        )}
        <Card title="Revenue streams">
          <Rows rows={f.revenue_streams.length ? f.revenue_streams.map(r => [streamName(r.id), money(r.net)]) : [['None yet', '']]} />
        </Card>
        <Card title="Order types">
          <Rows rows={f.order_types.length ? f.order_types.map(r => [typeName(r.id) + ' (' + r.checks + ')', money(r.net)]) : [['None yet', '']]} />
        </Card>
        <Card title="VAT">
          <Rows rows={f.vat.length ? f.vat.map(v => [(v.item_vouchers ? 'Item vouchers sold ' : '') + v.rate + '% on ' + money(v.net), money(v.vat)]) : [['None yet', '']]} />
        </Card>
        <Card title="Staff">
          <Rows rows={f.staff.length ? f.staff.map(s => [staffName(s.id), money(s.total) + (s.tips ? ' + ' + money(s.tips) + ' tips' : '')]) : [['None yet', '']]} />
        </Card>
        <Card title="Discounts and comps">
          <Rows rows={f.discounts.length ? f.discounts.map(d => [d.name + (d.comp && !/^comp/i.test(d.name) ? ' (comp)' : '') + ' × ' + d.count, money(d.amount)]) : [['None', '']]} />
        </Card>
        {(f.charges || []).length > 0 && (
          <Card title="Charges">
            <ul className="divide-y text-sm" data-testid="report-charges">
              {f.charges.map(x => (
                <li key={x.name} className="py-1.5">
                  <div className="flex justify-between gap-2"><span>{x.name}{x.count ? ' × ' + x.count : ''}</span><span className="tabular-nums">{money(x.amount)}</span></div>
                  {x.removed > 0 && <p className="text-xs text-muted-foreground">Taken off {x.removed} × ({money(x.removed_value)})</p>}
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title={'Voids (' + f.voids.count + ')'}>
          {f.voids.lines.length ? (
            <ul className="divide-y text-sm">
              {f.voids.lines.map((v, i) => (
                <li key={i} className="py-1.5">
                  <div className="flex justify-between gap-2"><span>{v.qty} × {v.name}</span><span className="tabular-nums">{money(v.value)}</span></div>
                  <p className="text-xs text-muted-foreground">Check {v.number} · {v.reason}{v.waste ? ' · wasted' : ''} · {staffName(v.by)}{v.approved_by ? ', approved by ' + staffName(v.approved_by) : ''}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">None</p>}
        </Card>
        {f.cancelled?.count > 0 && (
          <Card title={'Cancelled orders (' + f.cancelled.count + ')'}>
            <ul className="divide-y text-sm" data-testid="report-cancelled">
              {f.cancelled.lines.map((c, i) => (
                <li key={i} className="py-1.5">
                  <div className="flex justify-between gap-2"><span>Check {c.order_no != null ? '#' + c.order_no : c.number}</span><span className="tabular-nums">{money(c.value)}</span></div>
                  <p className="text-xs text-muted-foreground">{c.reason} · {staffName(c.by)}{c.approved_by ? ', approved by ' + staffName(c.approved_by) : ''}</p>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title={'Refunds (' + f.refunds.count + ')'}>
          {f.refunds.lines.length ? (
            <ul className="divide-y text-sm">
              {f.refunds.lines.map((r, i) => (
                <li key={i} className="py-1.5">
                  <div className="flex justify-between gap-2"><span>Check {r.number} · {tenderLabel(r.tender)}</span><span className="tabular-nums">{money(r.amount)}</span></div>
                  <p className="text-xs text-muted-foreground">{r.reason} · {staffName(r.by)}{r.approved_by ? ', approved by ' + staffName(r.approved_by) : ''}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">None</p>}
        </Card>
        <Card title="Best sellers">
          <Rows rows={f.items.length ? f.items.slice(0, 15).map(i => [i.qty + ' × ' + i.name, money(i.net)]) : [['None yet', '']]} />
        </Card>
        {!!f.open_checks.length && (
          <Card title={'Open checks (' + f.open_checks.length + ')'}>
            <Rows rows={f.open_checks.map(c => ['Check ' + (c.order_no != null ? '#' + c.order_no : c.number) + (c.tab_name ? ' · ' + c.tab_name : ''), money(c.balance) + ' to pay'])} />
          </Card>
        )}
      </div>
      {!day.live && !day.is_generated && (
        <Card title="Cash Recon">
          <div className="space-y-3 text-sm">
            {day.recon_filled_at
              ? <p className="flex items-center gap-2 text-green-700"><CheckCircle2 className="w-4 h-4" /> Filled {when(day.recon_filled_at)}.</p>
              : day.recon_error
                ? <p className="flex items-center gap-2 text-amber-700"><AlertTriangle className="w-4 h-4" /> Not filled: {day.recon_error}.</p>
                : <p className="text-muted-foreground">Not filled yet.</p>}
            <p className="text-xs text-muted-foreground">Writes the mapped figures (Store tech, Cash Recon link) into the Cash Recon day for {dayLabel(day.business_date)}. Fields that aren't mapped are left alone; a submitted Cash Recon day isn't changed.</p>
            {canManage && (
              <Btn variant="primary" disabled={fill.isPending} onClick={() => fill.mutate()}>
                {fill.isPending && <Loader2 className="w-4 h-4 animate-spin" />} {day.recon_filled_at ? 'Fill Cash Recon again' : 'Fill Cash Recon'}
              </Btn>
            )}
            {fill.data && !fill.data.filled && (
              <p className="text-amber-700">{fill.data.skipped === 'not_mapped' ? 'Nothing is mapped to Cash Recon yet.' : 'The Cash Recon day is already submitted: unsubmit it first.'}</p>
            )}
            <ErrorNote error={fill.error} />
          </div>
        </Card>
      )}
    </div>
  )
}

function DaysTab({ venueId, onShowChecks, openDay = null, onLinkDone }) {
  const api = useApi()
  const [dayId, setDayId] = useState(openDay)
  const { data: days = [], isLoading, error } = useQuery({ queryKey: ['pos-days', venueId], queryFn: () => api.get(`/pos/venues/${venueId}/days`) })
  if (dayId) return <DayDetail venueId={venueId} dayId={dayId} onBack={() => { setDayId(null); onLinkDone?.() }} onShowChecks={() => { onLinkDone?.(); onShowChecks(dayId) }} />
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" />
  return (
    <div className="space-y-3">
      <ErrorNote error={error} />
      {!days.length && <p className="text-sm text-muted-foreground">No trading days yet. A day starts with the first sale on a till.</p>}
      {!!days.length && (
        <div className="rounded-xl border bg-background divide-y">
          {days.map(d => (
            <button key={d.id} type="button" onClick={() => setDayId(d.id)}
              className="w-full text-left flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted touch-manipulation">
              <div className="flex-1 min-w-[160px]">
                <p className="text-sm font-medium">{dayLabel(d.business_date)}</p>
                <p className="text-xs text-muted-foreground">
                  {d.closed_at ? (d.is_generated ? 'Test day' : 'Z ' + d.z_number) + ' · closed ' + time(d.closed_at) : 'Open now'} · {d.checks} checks
                </p>
              </div>
              {d.is_generated && (
                <span className="text-xs rounded-full px-2 py-0.5 border text-amber-800 border-amber-300 bg-amber-50" data-testid="day-test">Test sales</span>
              )}
              {d.closed_at && !d.is_generated && (
                <span className={cn('text-xs rounded-full px-2 py-0.5 border', d.recon_filled_at ? 'text-green-700 border-green-300 bg-green-50' : d.recon_error ? 'text-amber-700 border-amber-300 bg-amber-50' : 'text-muted-foreground')}>
                  {d.recon_filled_at ? 'In Cash Recon' : d.recon_error ? 'Cash Recon not filled' : 'Cash Recon not filled'}
                </span>
              )}
              <span className="text-sm font-semibold tabular-nums w-24 text-right">{d.closed_at ? money(d.total) : ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Checks ───────────────────────────────────────────────────────

function eventText(e, lines, names, lookups = {}) {
  const p = e.payload || {}
  const lineName = id => lines[id]?.name || 'an item'
  switch (e.type) {
    case 'check.opened': return 'Opened' + (p.covers ? ' for ' + p.covers : '') + (p.tab_name ? ' as ' + p.tab_name : '')
    case 'check.covers_set': return 'Covers set to ' + p.covers
    case 'check.table_moved': return 'Moved to another table'
    case 'check.tables_joined': return 'Tables combined'
    case 'check.tables_split': return 'Table split off'
    case 'check.server_changed': return 'Given to ' + (names[p.server_id] || 'someone else')
    case 'check.stream_set': return 'Revenue stream changed to ' + (lookups.revenue_streams?.[p.revenue_stream_id] || 'another')
    case 'check.order_type_set': return 'Order type ' + (lookups.order_types?.[p.order_type_id] || 'changed') + (p.tab_name ? ', name ' + p.tab_name : '') + (p.tent ? ', tent ' + p.tent : '')
    case 'check.tent_set': return p.tent ? 'Tent ' + p.tent : 'Tent number removed'
    case 'check.renamed': return 'Renamed ' + (p.tab_name || '(no name)')
    case 'check.note_set': return 'Note: ' + (p.note || '(removed)')
    case 'check.allergy_set': return p.allergy ? 'Allergy flag: ' + allergyText(p.allergy) : 'Allergy flag taken off'
    case 'line.added': return 'Added ' + p.line.qty + ' × ' + p.line.name + ' ' + money(p.line.unit_price * p.line.qty)
    case 'line.changed': return 'Changed ' + lineName(p.line_id) + (p.qty != null ? ' to ' + p.qty : '')
    case 'line.deleted': return 'Deleted ' + lineName(p.line_id) + ' (not sent)'
    case 'lines.sent': return 'Sent ' + p.line_ids.length + ' item' + (p.line_ids.length === 1 ? '' : 's') + (p.held_course_ids?.length ? ', some courses held' : '')
    case 'course.fired': return 'Fired a course'
    case 'line.voided': return 'Voided ' + (p.qty ? p.qty + ' × ' : '') + lineName(p.line_id) + ': ' + p.reason
    case 'discount.applied': return (p.discount.comp ? 'Comp ' : p.discount.preset_id ? 'Discount from the list: ' : 'Discount ') + (p.discount.name || '') + (p.discount.type === 'percent' ? ' ' + p.discount.value + '%' : p.discount.type === 'amount' ? ' ' + money(p.discount.value) : '') + (p.discount.reason ? ': ' + p.discount.reason : '')
    case 'discount.removed': return 'Discount removed'
    case 'promotions.set': return p.promotions.length ? 'Offers: ' + p.promotions.map(x => x.name).join(', ') : 'Offers removed'
    case 'charge.added': return 'Charge added: ' + chargeLabel(p.charge)
    case 'charge.removed': return 'Took off ' + (lookups.charges?.[p.charge_id] || 'a charge') + (p.reason ? ': ' + p.reason : '')
    case 'charge.restored': return 'Put back ' + (lookups.charges?.[p.charge_id] || 'a charge')
    case 'lines.moved': return 'Moved ' + p.line_ids.length + ' item' + (p.line_ids.length === 1 ? '' : 's') + ' to another check'
    case 'check.merged': return 'Merged into another check'
    case 'bill.printed': return 'Bill printed'
    case 'payment.added': return 'Paid ' + money(p.payment.amount) + ' ' + tenderLabel(p.payment.tender) + (p.payment.tip ? ' + ' + money(p.payment.tip) + ' tip' : '')
    case 'payment.voided': return 'Payment taken back: ' + p.reason
    case 'check.closed': return p.cancel_reason ? 'Order cancelled: ' + p.cancel_reason : 'Closed' + (p.print_receipt ? ', receipt printed' : '')
    case 'check.reopened': return 'Reopened: ' + p.reason
    case 'refund.added': return 'Refund ' + money(p.refund.amount) + ' ' + tenderLabel(p.refund.tender) + ': ' + p.refund.reason
    default: return e.type
  }
}

function CheckDetail({ checkId, onBack, staffNames, onDay = null }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['pos-check', checkId], queryFn: () => api.get(`/pos/checks/${checkId}`) })
  // Opened by a link: the list behind it is the check's own day.
  const dayOf = data?.day_id
  useEffect(() => { if (dayOf && onDay) onDay(dayOf) }, [dayOf]) // eslint-disable-line react-hooks/exhaustive-deps
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" />
  if (error) return (
    <div className="space-y-3">
      <Btn onClick={onBack} data-testid="check-back"><ChevronLeft className="w-4 h-4" /> Checks</Btn>
      <ErrorNote error={error} />
    </div>
  )
  const c = data.check
  const t = checkTotals(c)
  const lines = Object.fromEntries(c.lines.map(l => [l.id, l]))
  for (const e of data.events) if (e.type === 'line.added') lines[e.payload.line.id] = lines[e.payload.line.id] || e.payload.line
  // Charge names for the history, from the check and every event that carried charges.
  const charges = Object.fromEntries((c.charges || []).map(x => [x.id, x.name]))
  for (const e of data.events) {
    for (const x of [...(e.payload?.charges || []), ...(e.payload?.charge ? [e.payload.charge] : [])]) charges[x.id] = charges[x.id] || x.name
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Btn onClick={onBack} data-testid="check-back"><ChevronLeft className="w-4 h-4" /> Checks</Btn>
        <h2 className="text-base font-semibold flex-1">Check {numberText(c)}{c.order_no != null ? ' · order #' + c.order_no : ''} · {c.status}</h2>
      </div>
      <p className="text-sm text-muted-foreground" data-testid="check-details">
        {[
          data.names.order_types[c.order_type_id] || 'No order type',
          c.tab_name && 'name ' + c.tab_name,
          c.tent && 'tent ' + c.tent,
          data.names.revenue_streams[c.revenue_stream_id] || 'no revenue stream',
        ].filter(Boolean).join(' · ')}
      </p>
      <div className="grid md:grid-cols-2 gap-4 items-start">
        <Card title="Items">
          <ul className="divide-y text-sm">
            {c.lines.map(l => (
              <li key={l.id} className={cn('py-1.5', l.status === 'voided' && 'text-muted-foreground line-through')}>
                <div className="flex justify-between gap-2"><span>{l.qty} × {l.name}</span><span className="tabular-nums">{money(l.qty * l.unit_price)}</span></div>
                {!!l.modifiers?.length && <p className="text-xs text-muted-foreground">{groupModifiers(l.modifiers).map(modifierText).filter(Boolean).join(', ')}</p>}
                {l.note && <p className="text-xs text-muted-foreground">Note: {l.note}</p>}
              </li>
            ))}
            {!c.lines.length && <li className="py-1.5 text-muted-foreground">No items</li>}
          </ul>
          <div className="mt-3 pt-3 border-t">
            <Rows rows={[
              t.discount ? ['Discounts', '−' + money(t.discount)] : null,
              ...t.charges.map(x => {
                if (x.amount) return [chargeLabel(x), money(x.amount)]
                if (!x.removed || !x.would_be) return null
                const why = (c.charges || []).find(y => y.id === x.id)?.reason
                return [chargeLabel(x) + ' taken off' + (why ? ': ' + why : ''), <span className="line-through">{money(x.would_be)}</span>]
              }),
              ['Total', money(t.total), true],
              ['Paid', money(t.paid)],
              t.tips ? ['Tips', money(t.tips)] : null,
              t.refunded ? ['Refunded', money(t.refunded)] : null,
              t.balance ? ['To pay', money(t.balance), true] : null,
            ]} />
          </div>
        </Card>
        <Card title="History">
          <ol className="space-y-2 text-sm">
            {data.events.map(e => (
              <li key={e.id} className="flex gap-3">
                <span className="text-xs text-muted-foreground tabular-nums w-12 shrink-0 pt-0.5">{time(e.client_at || e.created_at)}</span>
                <span className="flex-1">
                  {eventText(e, lines, { ...(data.names.staff || {}), ...staffNames }, { ...data.names, charges })}
                  <span className="block text-xs text-muted-foreground">{e.staff_name || 'Unknown'}{e.approver_name ? ', approved by ' + e.approver_name : ''}</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  )
}

function ChecksTab({ venueId, dayId, setDayId, openCheck = null, onLinkDone }) {
  const api = useApi()
  const [status, setStatus] = useState('')
  const [checkId, setCheckId] = useState(openCheck)
  const { data: days = [] } = useQuery({ queryKey: ['pos-days', venueId], queryFn: () => api.get(`/pos/venues/${venueId}/days`) })
  const effectiveDay = dayId || days[0]?.id || ''
  const qs = new URLSearchParams({ ...(effectiveDay ? { day_id: effectiveDay } : {}), ...(status ? { status } : {}) }).toString()
  const { data: checks = [], isLoading, error } = useQuery({
    queryKey: ['pos-checks', venueId, effectiveDay, status], queryFn: () => api.get(`/pos/venues/${venueId}/checks?${qs}`),
  })
  const staffNames = Object.fromEntries(checks.map(c => [c.server_id, c.server_name]))
  if (checkId) {
    return <CheckDetail checkId={checkId} onBack={() => { setCheckId(null); onLinkDone?.() }} staffNames={staffNames}
      onDay={checkId === openCheck ? setDayId : null} />
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <select className={cn(inputCls, 'w-auto')} value={effectiveDay} onChange={e => setDayId(e.target.value)} aria-label="Day">
          {days.map(d => <option key={d.id} value={d.id}>{dayLabel(d.business_date)}{d.closed_at ? '' : ' (open)'}</option>)}
        </select>
        <select className={cn(inputCls, 'w-auto')} value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
          <option value="">Every check</option>
          <option value="open">Open</option>
          <option value="closed">Closed</option>
          <option value="void">Void</option>
          <option value="merged">Merged</option>
        </select>
      </div>
      <ErrorNote error={error} />
      {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" /> : !checks.length
        ? <p className="text-sm text-muted-foreground">No checks.</p>
        : (
          <div className="rounded-xl border bg-background divide-y">
            {checks.map(c => (
              <button key={c.id} type="button" onClick={() => setCheckId(c.id)}
                className="w-full text-left flex items-center gap-3 px-4 py-2.5 hover:bg-muted touch-manipulation min-h-[52px]">
                <span className="w-16 tabular-nums" data-testid="report-check-no">
                  <span className="block text-sm font-semibold">{c.order_no != null ? '#' + c.order_no : numberText(c)}</span>
                  {c.order_no != null && c.number_code && <span className="block text-[11px] text-muted-foreground">{numberText(c)}</span>}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm truncate">{c.table_label ? (c.table_label.includes(' + ') ? 'Tables ' : 'Table ') + c.table_label : c.tab_name || (c.mode === 'counter' ? 'Counter' : 'Tab')}</span>
                  <span className="block text-xs text-muted-foreground truncate">
                    {[c.order_type_name, c.tent && 'tent ' + c.tent, c.server_name].filter(Boolean).join(' · ')} · {time(c.opened_at)}{c.closed_at ? '–' + time(c.closed_at) : ''}
                  </span>
                </span>
                <span className={cn('text-xs rounded-full px-2 py-0.5 border', c.status === 'open' ? 'text-blue-700 border-blue-300 bg-blue-50' : c.status === 'closed' ? 'text-muted-foreground' : c.cancel_reason ? 'text-red-700 border-red-300 bg-red-50' : 'text-amber-700 border-amber-300 bg-amber-50')}
                  title={c.cancel_reason || undefined}>{c.cancel_reason ? 'cancelled' : c.status}</span>
                <span className="w-20 text-right text-sm tabular-nums">{money(c.total)}</span>
              </button>
            ))}
          </div>
        )}
    </div>
  )
}

// ── Refused changes ──────────────────────────────────────────────

function ConflictRow({ c, onResolved }) {
  const api = useApi()
  const { canManage } = usePermission('pos_reports')
  const [note, setNote] = useState('')
  const resolve = useMutation({ mutationFn: () => api.patch(`/pos/conflicts/${c.id}`, { resolution: note.trim() }), onSuccess: onResolved })
  const p = c.payload || {}
  // A kitchen screen's switch of the kitchen flow: the screen is who made it.
  const isSwitch = c.type === 'kitchen.flow_switched'
  const what = c.type === 'line.added' ? 'Add ' + p.line?.qty + ' × ' + p.line?.name
    : isSwitch ? 'Switch the kitchen flow to ' + (c.flow_name || 'a flow deleted since') + (c.through_hub ? ' (taken by the venue hub first)' : '')
      : eventText({ type: c.type, payload: p }, {}, {})
  return (
    <div className="px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0 text-sm">
          <p className="font-medium">{what}</p>
          <p className="text-xs text-muted-foreground">
            {c.check_number ? 'Check ' + (c.check_order_no != null ? '#' + c.check_order_no : numberText({ number: c.check_number, number_code: c.check_number_code })) + ' (' + c.check_status + ') · ' : ''}{(isSwitch ? c.device_name : c.staff_name) || 'Unknown'} · {when(c.client_at || c.created_at)}
          </p>
          <p className="text-xs text-amber-800 mt-0.5">Refused: {c.error}</p>
        </div>
      </div>
      {c.resolved_at ? (
        <p className="text-xs text-green-700">Dealt with {when(c.resolved_at)}{c.resolved_by ? ' by ' + c.resolved_by : ''}: {c.resolution}</p>
      ) : !canManage ? (
        <p className="text-xs text-muted-foreground">Not dealt with yet.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <input className={cn(inputCls, 'flex-1 min-w-[200px]')} value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="What was done, e.g. added to the next check" aria-label="What was done" />
          <Btn disabled={!note.trim() || resolve.isPending} onClick={() => resolve.mutate()}>Mark dealt with</Btn>
          <ErrorNote error={resolve.error} />
        </div>
      )}
    </div>
  )
}

function ConflictsTab({ venueId }) {
  const api = useApi()
  const qc = useQueryClient()
  const [all, setAll] = useState(false)
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['pos-conflicts', venueId, all], queryFn: () => api.get(`/pos/venues/${venueId}/conflicts${all ? '?all=1' : ''}`),
  })
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Changes a till made while it couldn't reach the others, and that couldn't be applied when it caught up: e.g. an item added to a check another till had already closed. The till showed "Not saved"; here you can see what to sort out. A kitchen screen's switch of the kitchen flow that was refused is here too: one the venue hub took with the internet down counted at the venue until the cloud refused it.
      </p>
      <Segmented value={all ? 'all' : 'open'} options={[{ value: 'open', label: 'To deal with' }, { value: 'all', label: 'All' }]} onChange={v => setAll(v === 'all')} />
      <ErrorNote error={error} />
      {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" /> : !data.length
        ? <p className="text-sm text-muted-foreground">Nothing to deal with.</p>
        : <div className="rounded-xl border bg-background divide-y">{data.map(c => <ConflictRow key={c.id} c={c} onResolved={() => qc.invalidateQueries({ queryKey: ['pos-conflicts', venueId] })} />)}</div>}
    </div>
  )
}

// ── Print queue ──────────────────────────────────────────────────

function PrintTab({ venueId }) {
  const api = useApi()
  const { data = [], isLoading, error } = useQuery({ queryKey: ['pos-print-jobs', venueId], queryFn: () => api.get(`/pos/venues/${venueId}/print-jobs`) })
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Kitchen tickets and other jobs for the venue's network printers. They print through the venue hub, which isn't set up yet, so they wait here as "queued". Tills print bills and receipts in their own browser meanwhile.
      </p>
      <ErrorNote error={error} />
      {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" /> : !data.length
        ? <p className="text-sm text-muted-foreground">Nothing in the queue.</p>
        : (
          <div className="rounded-xl border bg-background divide-y">
            {data.map(j => (
              <div key={j.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="w-14 text-xs text-muted-foreground tabular-nums">{time(j.created_at)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{j.title || j.kind}</span>
                  <span className="block text-xs text-muted-foreground">{j.printer_name || 'Printer removed'}{j.attempts ? ' · ' + j.attempts + ' tries' : ''}{j.error ? ' · ' + j.error : ''}</span>
                </span>
                <span className={cn('text-xs rounded-full px-2 py-0.5 border', j.status === 'printed' ? 'text-green-700 border-green-300 bg-green-50' : j.status === 'failed' ? 'text-red-700 border-red-300 bg-red-50' : 'text-muted-foreground')}>{j.status}</span>
              </div>
            ))}
          </div>
        )}
    </div>
  )
}

// ── Kitchen (speed of service) ──────────────────────────────────

const isoDate = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
const mmss = secs => (secs == null ? '-' : Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'))

function DateBox({ label, value, onChange }) {
  return (
    <label className="relative inline-flex items-center gap-2 h-11 px-3 rounded-lg border bg-background text-sm touch-manipulation cursor-pointer">
      <CalendarDays className="w-4 h-4 text-muted-foreground" />
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{dayLabel(value)}</span>
      <input type="date" value={value} onChange={e => e.target.value && onChange(e.target.value)} onClick={openPicker}
        className="absolute inset-0 opacity-0 cursor-pointer" aria-label={label} />
    </label>
  )
}

// Kitchen flow timers (migration 265, OUTSTANDING 44.9): drawn on the flow
// as dotted arrows; worked out from the period's kitchen orders.
function TimersCard({ timers, capped }) {
  const flows = [...new Set(timers.map(t => t.flow_id))]
  return (
    <Card title="Flow timers">
      <div className="space-y-4" data-testid="kitchen-timers">
        {flows.map(id => {
          const list = timers.filter(t => t.flow_id === id)
          const f = list[0]
          return (
            <div key={id}>
              <p className="text-xs font-semibold mb-1">{f.flow_name}{f.flow_in_use ? ' (in use)' : ''}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3">Timer</th><th className="py-2 pr-3 text-right">Counted</th>
                      <th className="py-2 pr-3 text-right">Average</th><th className="py-2 pr-3 text-right">Middle</th><th className="py-2 pr-3 text-right">9 in 10 within</th>
                      <th className="py-2 pr-3 text-right">Slowest</th><th className="py-2 text-right">On time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {list.map(t => (
                      <tr key={t.id} data-testid="kitchen-timer">
                        <td className="py-2 pr-3">
                          <p className="font-medium">{t.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {(t.from_name === 'Orders in' ? 'Sent' : t.from_when === 'done' ? t.from_name + ' done' : 'Reaches ' + (t.from_name || 'a removed box'))}
                            {' to ' + (t.to_name || 'a removed box') + ' tapped done · each ' + (t.per === 'ticket' ? 'ticket' : 'dish')}
                          </p>
                          {t.missing && <p className="text-xs text-amber-800">This location has no station for one of its boxes, so it counts nothing here.</p>}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{t.count}</td>
                        <td className="py-2 pr-3 text-right tabular-nums font-semibold">{mmss(t.avg_secs)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{mmss(t.median_secs)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{mmss(t.p90_secs)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums" title={(t.slowest || []).map(r => 'Order ' + (r.number || '?') + (r.item ? ' ' + r.item : '') + ': ' + mmss(r.seconds)).join(', ')}>
                          {mmss(t.max_secs)}{t.slowest?.[0]?.number ? <span className="block text-xs text-muted-foreground">order {t.slowest[0].number}</span> : null}
                        </td>
                        <td className={cn('py-2 text-right tabular-nums', t.count > 0 && t.on_time_pct < 80 && 'text-amber-800 font-semibold')}>
                          {t.count ? t.on_time_pct + '%' : '-'} <span className="text-xs text-muted-foreground font-normal">({t.target_mins} min)</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground mt-3">
        Timers are set in Store tech, Kitchen screens, on the flow (Add a timer). A dish counts once it is tapped done at the timer's end, whichever flow sent it, if it passed both points; per ticket, once every dish of the order going that way is.
        {capped ? ' Only the first 20,000 kitchen orders of these days are counted: pick fewer days.' : ''}
      </p>
    </Card>
  )
}

function KitchenTab({ venueId }) {
  const api = useApi()
  const today = new Date()
  const [from, setFrom] = useState(isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)))
  const [to, setTo] = useState(isoDate(today))
  const [downloading, setDownloading] = useState(false)
  const { data, isLoading, error } = useQuery({
    queryKey: ['kitchen-report', venueId, from, to],
    queryFn: () => api.get(`/pos/venues/${venueId}/kitchen-report?from=${from}&to=${to}`),
  })
  const stations = data?.stations || []
  const hours = data?.hours || []
  const hourList = [...new Set(hours.map(h => h.hour))].sort((a, b) => a - b)
  const maxAvg = Math.max(1, ...hours.map(h => h.avg_secs || 0))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <DateBox label="From" value={from} onChange={v => { setFrom(v); if (v > to) setTo(v) }} />
        <DateBox label="To" value={to} onChange={v => { setTo(v); if (v < from) setFrom(v) }} />
        <Btn disabled={downloading} onClick={async () => {
          setDownloading(true)
          try { await api.download(`/pos/venues/${venueId}/kitchen-report.csv?from=${from}&to=${to}`, `kitchen-${from}-to-${to}.csv`) } finally { setDownloading(false) }
        }}>
          {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Download CSV
        </Btn>
      </div>
      <ErrorNote error={error} />
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" />}
      {data && (
        <>
          <Card title="Speed of service by station">
            {!stations.length
              ? <p className="text-sm text-muted-foreground">No tickets bumped on the kitchen screens in these days.</p>
              : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="kitchen-report-table">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="py-2 pr-3">Station</th><th className="py-2 pr-3 text-right">Tickets</th><th className="py-2 pr-3 text-right">Dishes</th>
                        <th className="py-2 pr-3 text-right">Average</th><th className="py-2 pr-3 text-right">Middle</th><th className="py-2 pr-3 text-right">9 in 10 within</th>
                        <th className="py-2 pr-3 text-right">Slowest</th><th className="py-2 pr-3 text-right">On time</th><th className="py-2 text-right">Late</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {stations.map(st => (
                        <tr key={st.station_id || st.name}>
                          <td className="py-2 pr-3 font-medium">{st.name || 'Removed station'}{st.kind === 'expo' ? ' (pass)' : ''}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{st.tickets}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{st.items}</td>
                          <td className="py-2 pr-3 text-right tabular-nums font-semibold">{mmss(st.avg_secs)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{mmss(st.median_secs)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{mmss(st.p90_secs)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{mmss(st.max_secs)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{st.tickets ? Math.round(st.on_time * 100 / st.tickets) + '%' : '-'} <span className="text-xs text-muted-foreground">({st.target_mins} min)</span></td>
                          <td className={cn('py-2 text-right tabular-nums', st.late > 0 && 'text-red-700 font-semibold')}>{st.late}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            <p className="text-xs text-muted-foreground mt-3">A ticket's time runs from its dishes reaching the screen (or their course being fired) to the bump. Tickets brought back don't count. At the pass it is the whole order.</p>
          </Card>
          {(data.timers || []).length > 0 && <TimersCard timers={data.timers} capped={data.timers_capped} />}
          {hourList.length > 0 && (
            <Card title="Average time by hour">
              <div className="space-y-3">
                {stations.map(st => (
                  <div key={st.station_id || st.name}>
                    <p className="text-xs font-semibold mb-1">{st.name}</p>
                    <div className="flex items-end gap-1 h-28">
                      {hourList.map(h => {
                        const row = hours.find(x => x.hour === h && x.station_id === st.station_id)
                        const pctH = row ? Math.max(4, Math.round((row.avg_secs / maxAvg) * 100)) : 0
                        return (
                          <div key={h} className="flex-1 min-w-[18px] flex flex-col items-center justify-end h-full" title={row ? `${h}:00 · ${row.tickets} tickets · ${mmss(row.avg_secs)}` : `${h}:00`}>
                            <span className="text-[10px] tabular-nums text-muted-foreground">{row ? mmss(row.avg_secs) : ''}</span>
                            <div className={cn('w-full rounded-t', row && row.avg_secs > st.target_mins * 60 ? 'bg-amber-500' : 'bg-primary')} style={{ height: pctH + '%' }} />
                            <span className="text-[10px] text-muted-foreground mt-0.5">{h}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
          <Card title={'Remakes (' + data.remakes.length + ')'}>
            {!data.remakes.length
              ? <p className="text-sm text-muted-foreground">No remakes.</p>
              : (
                <div className="divide-y text-sm">
                  {data.remakes.map((r, i) => (
                    <div key={i} className="flex flex-wrap gap-x-3 py-1.5">
                      <span className="tabular-nums text-muted-foreground w-28">{when(r.at)}</span>
                      <span className="font-medium flex-1">{r.item_name}</span>
                      <span className="text-muted-foreground">{r.station}{r.order_number ? ' · order ' + r.order_number : ''}</span>
                      <span>{r.reason || ''}</span>
                    </div>
                  ))}
                </div>
              )}
          </Card>
        </>
      )}
    </div>
  )
}

export default function PosReports() {
  const { venues, venueId, setVenueId, isLoading } = usePosVenue()
  // A check or a trading day a link asks for (a report's row): its venue first.
  const linked = useLinked('check', 'day', 'venue')
  const [tab, setTab] = useState(linked.check ? 'checks' : 'days')
  const [dayId, setDayId] = useState(null)
  const linkVenue = linked.venue && venues.some(v => v.id === linked.venue) ? linked.venue : null
  useEffect(() => { if (linkVenue && linkVenue !== venueId) setVenueId(linkVenue) }, [linkVenue]) // eslint-disable-line react-hooks/exhaustive-deps
  const here = !!linkVenue && linkVenue === venueId
  // The tabs wait for the link's venue, so the other venue's list never flashes up.
  const ready = !!venueId && (!linkVenue || here)
  const openCheck = here ? linked.check : null
  const openDay = here && !linked.check ? linked.day : null
  const pickVenue = id => { linked.clear(); setVenueId(id) }
  const pickTab = t => { linked.clear(); setTab(t) }
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader icon={BarChart3} title="Till reports">
        <VenueSelect venues={venues} venueId={venueId} onChange={pickVenue} />
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-4 space-y-4">
          <div className="overflow-x-auto"><Segmented value={tab} options={TABS} onChange={pickTab} /></div>
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" />}
          {!isLoading && !venues.length && <p className="text-sm text-muted-foreground">Add a venue first.</p>}
          {linked.venue && !isLoading && venues.length > 0 && !linkVenue && (
            <p className="text-sm text-muted-foreground" data-testid="link-not-found">That venue isn't one of yours any more, so its check or day can't be shown.</p>
          )}
          {ready && tab === 'days' && (
            <DaysTab key={venueId + ':' + (openDay || '')} venueId={venueId} openDay={openDay} onLinkDone={linked.clear}
              onShowChecks={id => { setDayId(id); setTab('checks') }} />
          )}
          {ready && tab === 'checks' && (
            <ChecksTab key={venueId + ':' + (openCheck || '')} venueId={venueId} dayId={dayId} setDayId={setDayId} openCheck={openCheck} onLinkDone={linked.clear} />
          )}
          {ready && tab === 'conflicts' && <ConflictsTab venueId={venueId} />}
          {ready && tab === 'print' && <PrintTab venueId={venueId} />}
          {ready && tab === 'kitchen' && <KitchenTab key={venueId} venueId={venueId} />}
        </div>
      </div>
    </div>
  )
}
