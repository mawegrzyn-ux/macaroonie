// src/components/pos/SettingsSection.jsx
//
// Store tech > Receipts and payments, and Till to cash-up. Each group has
// its own Save and sends only its own fields, of those what was changed. Settings are per venue
// (pos_settings); tills pick changes up straight away (pos.config over the
// socket, else on their next poll).

import { useMemo } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { TimeSelect } from '@/components/staff/shared'
import { Check, EmptyPage, Field, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import { MANAGER_ACTIONS } from '@shared/pos/permissions.js'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { DraftSave, GoTo, Picks, useDraft } from './shared'
import { TechPage } from './TechPage'
import { changedOnly, receiptsSentence, reconSentence } from './tillWords'

const LOGOUTS = [
  { value: 0, label: 'Never' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 120, label: '2 minutes' },
  { value: 300, label: '5 minutes' },
]

/**
 * One group's form and its Save: `read` takes its fields from the venue's
 * settings, `body` is what it sends. A field of the same name in both is left
 * out while it isn't changed (changedOnly()).
 */
function useGroup(venueId, settings, read, body) {
  const api = useApi()
  const qc = useQueryClient()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const saved = useMemo(() => read(settings), [settings])
  const draft = useDraft(saved)
  const save = useMutation({
    mutationFn: form => {
      const changed = changedOnly(saved, form)
      return api.patch(`/pos/venues/${venueId}/settings`, Object.fromEntries(Object.entries(body(form)).filter(([k]) => !(k in form) || k in changed)))
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }),
  })
  return { ...draft, save }
}

/** A group's Save. */
const GroupSave = ({ group, canManage, ...rest }) => canManage && <DraftSave draft={group} save={group.save} {...rest} />

function OnTheReceipt({ venueId, settings, venue, canManage }) {
  const g = useGroup(venueId, settings,
    s => ({ receipt_name: s.receipt_name || '', receipt_address: (s.receipt_address || []).join('\n'), vat_number: s.vat_number || '' }),
    f => ({
      vat_number: f.vat_number.trim() || null,
      receipt_name: f.receipt_name.trim() || null,
      receipt_address: f.receipt_address.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 6),
    }))
  const { form, set } = g
  const lines = form.receipt_address.split('\n').filter(l => l.trim()).length
  return (
    <Section title="At the top of the receipt">
      <Field label="Name" hint={'Empty: ' + venue + '.'}>
        <input className={inputCls} value={form.receipt_name} maxLength={80} placeholder={venue} onChange={e => set({ receipt_name: e.target.value })} />
      </Field>
      <Field label="Address" hint="Up to 6 lines." error={lines > 6 ? 'Only the first 6 lines are printed.' : null}>
        <textarea className={cn(inputCls, 'h-auto py-2')} rows={3} value={form.receipt_address} onChange={e => set({ receipt_address: e.target.value })} />
      </Field>
      <Field label="VAT number">
        <input className={cn(inputCls, 'w-56')} value={form.vat_number} maxLength={40} onChange={e => set({ vat_number: e.target.value })} />
      </Field>
      <p className="text-sm text-muted-foreground">
        The rest of what receipts, bills and kitchen tickets say, and how they look, is on <GoTo to="/pos/printing">What prints where</GoTo>.
      </p>
      <GroupSave group={g} canManage={canManage} label="Save the receipt" testid="receipt-top-save" />
    </Section>
  )
}

function Paying({ venueId, settings, canManage }) {
  const g = useGroup(venueId, settings,
    s => ({ tenders: s.tenders.map(t => ({ ...t })), tips_enabled: !!s.tips_enabled }),
    f => ({ tenders: f.tenders.map(t => ({ key: t.key, label: t.label.trim() || t.key, enabled: t.enabled })), tips_enabled: f.tips_enabled }))
  const { form, set } = g
  const setTender = (key, patch) => set(f => ({ tenders: f.tenders.map(t => (t.key === key ? { ...t, ...patch } : t)) }))
  const unnamed = form.tenders.some(t => t.enabled && !t.label.trim())
  const refused = !form.tenders.some(t => t.enabled) ? 'Tick at least one way to pay.' : unnamed ? 'Give every way to pay you use a name.' : null
  return (
    <Section title="Ways to pay" hint="What staff can tap on Pay, and the name each has on the till and in reports.">
      <div className="rounded-xl border bg-background divide-y">
        {form.tenders.map(t => (
          <div key={t.key} className="flex items-center gap-3 px-3 py-1.5">
            {/* The tick's words are the box beside it: a name to type can't sit inside a tick's label. */}
            <label className="w-12 h-12 flex items-center justify-center shrink-0 cursor-pointer touch-manipulation">
              <input type="checkbox" className="w-5 h-5 accent-[hsl(var(--primary-ink,var(--primary)))]" checked={t.enabled} aria-label={'Use ' + t.label} onChange={e => setTender(t.key, { enabled: e.target.checked })} />
            </label>
            <input className={cn(inputCls, 'flex-1 min-w-0', !t.enabled && 'text-muted-foreground')} value={t.label} maxLength={30} aria-label={'Name for ' + t.key} onChange={e => setTender(t.key, { label: e.target.value })} />
          </div>
        ))}
      </div>
      <Check label="Ask for a tip when paying" checked={form.tips_enabled} onChange={v => set({ tips_enabled: v })} />
      <p className="text-sm text-muted-foreground">
        A card payment goes to the till&apos;s own card machine when it has one (<GoTo to="/pos/cards">Card machines</GoTo>). With none, staff take it on any machine and the till writes it down.
        Gift vouchers aren&apos;t on this list: tills offer them while they are switched on, by the name in Gift vouchers, Settings.
      </p>
      <GroupSave group={g} canManage={canManage} label="Save ways to pay" refused={refused} testid="tenders-save" />
    </Section>
  )
}

function TheDay({ venueId, settings, canManage }) {
  const g = useGroup(venueId, settings,
    s => ({ day_starts_at: String(s.day_starts_at || '04:00').slice(0, 5), auto_logout_secs: s.auto_logout_secs }),
    f => ({ day_starts_at: f.day_starts_at, auto_logout_secs: f.auto_logout_secs }))
  const { form, set } = g
  const options = LOGOUTS.some(o => o.value === form.auto_logout_secs) ? LOGOUTS : [...LOGOUTS, { value: form.auto_logout_secs, label: form.auto_logout_secs + ' seconds' }]
  return (
    <Section title="The day and signing out">
      <Field label="The trading day starts at" hint="A sale before this time counts for the day before.">
        <TimeSelect value={form.day_starts_at} step={30} onChange={v => set({ day_starts_at: v })} label="Trading day starts at" />
      </Field>
      <Field group label="Sign staff out when nobody has tapped for" hint="The till goes back to the PIN screen.">
        <Segmented value={form.auto_logout_secs} options={options} label="Sign staff out after" onChange={v => set({ auto_logout_secs: v })} />
      </Field>
      <GroupSave group={g} canManage={canManage} label="Save the day" testid="day-save" />
    </Section>
  )
}

function NeedsManager({ venueId, settings, canManage }) {
  const g = useGroup(venueId, settings,
    s => ({ approvals: Object.fromEntries(MANAGER_ACTIONS.map(a => [a.key, !!s.approvals?.[a.key]])) }),
    f => ({ approvals: f.approvals }))
  const { form, set } = g
  return (
    <Section title="What needs a manager every time" testid="manager-approvals"
      hint="Ticked: someone who can approve types their PIN, whatever the person's own role allows. Not ticked: the person's role decides.">
      <div>
        {MANAGER_ACTIONS.map(a => (
          <Check key={a.key} label={a.label} hint={a.hint} checked={form.approvals[a.key]} onChange={v => set(f => ({ approvals: { ...f.approvals, [a.key]: v } }))} />
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Who can approve, and what each role may do, is on <GoTo to="/pos/roles">Till roles</GoTo>.</p>
      <GroupSave group={g} canManage={canManage} label="Save what needs a manager" testid="approvals-save" />
    </Section>
  )
}

export function ReceiptSettingsSection({ venueId, setup, canManage = true }) {
  const venue = setup.venue?.name || 'This venue'
  const p = { venueId, settings: setup.settings, venue, canManage }
  return (
    <TechPage says={receiptsSentence(setup.settings, venue)}>
      {/* A venue at a time: another one starts its forms again. */}
      <div key={venueId} className="space-y-6">
        <Paying {...p} />
        <OnTheReceipt {...p} />
        <TheDay {...p} />
        <NeedsManager {...p} />
      </div>
      <Section title="Set on other pages">
        <p className="text-sm" data-testid="charges-note">
          What is added to the bill, like a service charge or packaging, is on <GoTo to="/pos/charges">Charges</GoTo>.
          Discounts the till offers by name are on <GoTo to="/pos/discounts">Discounts</GoTo>.
        </p>
        <p className="text-sm" data-testid="covers-note">
          Whether tills ask how many guests, use courses, print a receipt when a check is paid, and how they ask for the order type,
          name and tent number, is set for each <GoTo to="/pos/streams">revenue stream</GoTo>. A till can have its own (<GoTo to="/pos/tills">Tills</GoTo>).
        </p>
        <p className="text-sm" data-testid="order-numbers-note">
          Every till and kiosk numbers its own checks and orders, so two never have the same number, even with no internet.
          Change a device&apos;s numbers on <GoTo to="/pos/tills">Tills</GoTo> or <GoTo to="/pos/kiosks">Kiosks</GoTo>.
        </p>
      </Section>
    </TechPage>
  )
}

const GROUPS = ['income', 'takings', 'sc']
const clean = m => Object.fromEntries(Object.entries(m).filter(([, v]) => v?.length).map(([k, v]) => [k, [...v].sort()]).sort())
// The stored map with its lists sorted and the empty ones left out, so that ticking something and unticking it again isn't a change.
const mapOf = settings => Object.fromEntries(GROUPS.map(g => [g, clean(settings.recon_map?.[g] || {})]))

/** One part of the cash-up: its lines, and what the till puts in each. */
function Lines({ title, hint, lines, options, value, onChange }) {
  if (!lines.length) return null
  return (
    <div>
      <h3 className="text-base font-extrabold">{title}</h3>
      <p className="text-sm text-muted-foreground mb-3">{hint}</p>
      <div className="space-y-4">
        {lines.map(l => (
          <div key={l.id} className="flex flex-col sm:flex-row gap-x-4 gap-y-1">
            <p className="sm:w-44 sm:pt-3 shrink-0 text-sm font-medium break-words">{l.name}</p>
            <Picks options={options} value={value[l.id] || []} label={'Into ' + l.name}
              onToggle={v => { const on = value[l.id] || []; onChange(clean({ ...value, [l.id]: on.includes(v) ? on.filter(x => x !== v) : [...on, v] })) }} />
          </div>
        ))}
      </div>
    </div>
  )
}

function FillLines({ venueId, setup, canManage }) {
  const g = useGroup(venueId, setup.settings, mapOf, f => ({ recon_map: { income: clean(f.income), takings: clean(f.takings), sc: clean(f.sc) } }))
  const { form, set } = g
  const f = setup.recon_fields
  const incomeOptions = [
    { value: 'all', label: 'All sales' },
    ...setup.revenue_streams.map(r => ({ value: r.id, label: r.name })),
    { value: '-refunds', label: 'Take refunds off' },
    // Gift vouchers sold, less those refunded, by kind (docs/VOUCHERS.md 7):
    // money ones for a source that isn't sales, dish ones for one that is.
    { value: 'money_vouchers_sold', label: 'Money vouchers sold' },
    { value: 'item_vouchers_sold', label: 'Item vouchers sold' },
  ]
  // The venue's tenders, then a gift voucher taken (tender gift_voucher in
  // shared/pos/checks.js, tracked: the venue doesn't set it up in its tenders).
  const tenderOptions = [
    ...setup.settings.tenders.map(t => ({ value: t.key, label: t.label })),
    { value: 'gift_voucher', label: 'Gift vouchers taken' },
  ]
  // Charges by name (Store tech > Charges): one can go to a tip pot's source
  // and another (a packaging fee) nowhere. All charges = every one together.
  const chargeNames = [...new Set([
    ...(setup.charges || []).map(x => x.name),
    ...Object.values(form.sc || {}).flat().filter(v => typeof v === 'string' && v.startsWith('charge:')).map(v => v.slice(7)),
  ])]
  const scOptions = [
    { value: 'service_charge', label: 'All charges' },
    ...chargeNames.map(n => ({ value: 'charge:' + n, label: n })),
    { value: 'tips', label: 'Tips' },
  ]
  return (
    <Section title="What goes into each line" hint="Tap everything the till should add up for a line of the cash-up. A line with nothing tapped is left for you to fill in." bodyClass="space-y-8">
      <Lines title="Income" hint="Sales after discounts, without charges and tips. Money vouchers sold belong on a line that doesn't count as sales."
        lines={f.income} options={incomeOptions} value={form.income} onChange={v => set({ income: v })} />
      <Lines title="Takings" hint="Money taken each way, with tips, less refunds. Gift vouchers taken belong on a line that isn't cash."
        lines={f.takings} options={tenderOptions} value={form.takings} onChange={v => set({ takings: v })} />
      <Lines title="Charges and tips" hint="Pick charges by name, or all of them together."
        lines={f.sc} options={scOptions} value={form.sc} onChange={v => set({ sc: v })} />
      <GroupSave group={g} canManage={canManage} label="Save what goes where" testid="recon-map-save" />
    </Section>
  )
}

function FillWhen({ venueId, settings, canManage }) {
  const g = useGroup(venueId, settings, s => ({ auto: !!s.recon_auto_fill }), f => ({ recon_auto_fill: f.auto }))
  return (
    <Section title="When it is filled in">
      <Check label="Fill the cash-up as the day is closed on the till" checked={g.form.auto} onChange={v => g.set({ auto: v })}
        hint="Off: fill it from Till reports when you are ready. Either way, a day already sent in is never changed." />
      <GroupSave group={g} canManage={canManage} testid="recon-auto-save" />
    </Section>
  )
}

export function ReconSection({ venueId, setup, canManage = true }) {
  const venue = setup.venue?.name || 'this venue'
  const f = setup.recon_fields
  const empty = GROUPS.every(g => !f[g].length)
  const leave = useShellLeave()
  return (
    <TechPage says={reconSentence(f, setup.settings.recon_map, !!setup.settings.recon_auto_fill, venue)}>
      {empty
        ? <EmptyPage title="The cash-up has no lines yet" text="Say what the cash-up at this venue is made of first: its income, how money is taken, and its charges and tips. That is behind the cog on the Cash-up page.">
            <Link to="/cash-recon" onClick={leave.link('/cash-recon')} className={btnCls('plain')}>Open Cash-up</Link>
          </EmptyPage>
        : <FillLines key={'map' + venueId} venueId={venueId} setup={setup} canManage={canManage} />}
      <FillWhen key={'when' + venueId} venueId={venueId} settings={setup.settings} canManage={canManage} />
    </TechPage>
  )
}
