// src/pages/OrderingSettings.jsx
//
// Online ordering setup (/orders/settings, module web_ordering_setup), at the
// venue in the bar above. It opens on whether guests can order here and what
// still stops them (components/orders/setupWords.js), then five parts
// (?part=): Taking orders (collection, delivery or both), Menus and times (the week and the days with times
// of their own), Delivery (the areas by postcode, with a charge and a
// smallest order each), Payment, Messages. One Save for all of them, in sight on each (PUT /api/orders/settings/:venueId).
//
// The whole settings row is saved, and staff pause or take orders later from
// the orders board while this page is open: Save reads the row again and
// sends it with only what was changed here (keepChanges()).
//
// Back from Stripe's own sign-up the address carries ?stripe=, which the
// Stripe account card reads: the page opens on Payment then.

import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Loader2, Mail, Plus, ShoppingBag, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import StripeAccountCard, { useStripeAccount } from '@/components/orders/StripeAccountCard'
import AddressLookup from '@/components/orders/AddressLookup'
import { usePageVenue } from '@/components/layout/venue'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { PriceInput } from '@/components/menus/shared'
import { todayIn } from '@/components/orders/shared'
import { MAX_AREAS } from '@shared/delivery.js'
import {
  DAY_NAMES, DAY_ORDER, daysProblem, deliveryUnpaid, HOURS_TITLE, keepChanges, MOST_WINDOWS, moveDay, newArea, newDay, phoneStops, GUEST_MAY, postcodesProblem, postcodesText, setupProblem, setupSentence,
  sortDays, tipsOf, tipsProblem, toSave, WAYS, WAYS_HINT, waysOf, whatStops, windowsOf, withDay, withPostcodes, withWays,
} from '@/components/orders/setupWords'
import {
  Btn, Check, Chip, DateButton, EmptyPage, ErrorNote, Field, IconBtn, Note, NumberBox, PageHeader, Pick, SaveRow, Section, Segmented, SortableRows, Switch, Tabs, ViewOnly, inputCls,
} from '@/components/kit'

const PARTS = [
  { key: 'orders', label: 'Taking orders' }, { key: 'hours', label: 'Menus and times' }, { key: 'delivery', label: 'Delivery' }, { key: 'payment', label: 'Payment' }, { key: 'messages', label: 'Messages' },
]

/** An on or off with its words; it waits for Save. */
function SwitchRow({ title, hint, children, ...rest }) {
  return (
    <div className="py-3 space-y-2">
      <div className="flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <p className="text-base font-semibold">{title}</p>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
        <Switch label={title} words {...rest} />
      </div>
      {children}
    </div>
  )
}

/** A setting said as a sentence with a blank in it. */
const Sentence = ({ children, hint }) => (
  <div className="py-3">
    <div className="flex flex-wrap items-center gap-2 text-base">{children}</div>
    {hint && <p className="text-sm text-muted-foreground mt-1">{hint}</p>}
  </div>
)

/** A day's times, or that it takes no orders, with Add times. name: the day as it is said. */
function Times({ name, windows, onChange, canManage, none = 'No orders' }) {
  const set = (i, patch) => onChange(windows.map((w, j) => (j === i ? { ...w, ...patch } : w)))
  return (
    <>
      <div className="flex-1 min-w-[19rem] space-y-2">
        {!windows.length && <p className="text-base text-muted-foreground leading-[48px]">{none}</p>}
        {windows.map((w, i) => (
          <div key={i} className="flex items-center gap-2">
            <input type="time" value={w.open} aria-label={name + ' from'} onChange={e => set(i, { open: e.target.value })} className={cn(inputCls, 'w-36')} />
            <span>to</span>
            <input type="time" value={w.close} aria-label={name + ' until'} onChange={e => set(i, { close: e.target.value })} className={cn(inputCls, 'w-36')} />
            {canManage && <IconBtn icon={Trash2} label={'Take off ' + name + ' ' + w.open + ' to ' + w.close} onClick={() => onChange(windows.filter((_, j) => j !== i))} />}
          </div>
        ))}
      </div>
      {canManage && windows.length < MOST_WINDOWS && (
        <Btn onClick={() => onChange([...windows, { open: '17:00', close: '21:30' }])} aria-label={'Add times on ' + name}><Plus className="w-4 h-4" /> Add times</Btn>
      )}
    </>
  )
}

const DayHours = ({ day, ...rest }) => (
  <div className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3" data-testid={'ordering-day-' + day}>
    <span className="w-28 shrink-0 text-base font-semibold leading-[48px]">{DAY_NAMES[day]}</span>
    <Times name={DAY_NAMES[day]} {...rest} />
  </div>
)

const dayAfter = date => new Date(Date.parse(date + 'T12:00:00Z') + 86400_000).toISOString().slice(0, 10)

/** Dates with times of their own (New Year's Eve), or none at all (closed). */
function SpecialDays({ settings, today, canManage, onChange }) {
  const days = settings.special_days || []
  const set = (date, patch) => onChange(sortDays(days.map(d => (d.date === date ? { ...d, ...patch } : d))))
  const add = () => {
    let date = dayAfter(today)
    while (days.some(d => d.date === date)) date = dayAfter(date)
    onChange(sortDays([...days, newDay(settings, date)]))
  }
  const wrong = daysProblem(days)
  return (
    <Section title="Days with times of their own" testid="ordering-special-days" bodyClass="px-4 py-1 space-y-0 divide-y"
      hint="New Year's Eve, a bank holiday, a day you are closed. On that date these times are used, not the week's."
      actions={canManage && <Btn onClick={add} data-testid="ordering-add-day"><Plus className="w-4 h-4" /> Add a day</Btn>}>
      {!days.length && <p className="py-3 text-base text-muted-foreground">None. The week&apos;s times are used every day.</p>}
      {days.map(d => {
        const name = d.name || d.date
        return (
          <div key={d.date} className="py-4 space-y-3" data-testid={'ordering-special-' + d.date}>
            <div className="flex flex-wrap items-end gap-3">
              <DateButton value={d.date} min={today} label={'Date of ' + name} onChange={date => { if (date !== d.date && !days.some(x => x.date === date)) set(d.date, moveDay(settings, d, date)) }} disabled={!canManage} />
              <Field label="What it is called" className="flex-1 min-w-[12rem]">
                <input value={d.name} maxLength={60} placeholder="e.g. New Year's Eve" onChange={e => set(d.date, { name: e.target.value })} className={inputCls} />
              </Field>
              {canManage && <IconBtn icon={Trash2} label={'Take off ' + name} onClick={() => onChange(days.filter(x => x.date !== d.date))} />}
            </div>
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
              <Times name={name} windows={d.windows} canManage={canManage} none="Closed: no orders that day" onChange={windows => set(d.date, { windows })} />
            </div>
            {d.windows.length > 0 && (
              <Check checked={d.early} onChange={early => set(d.date, { early })} label="Guests can order for it already"
                hint="However far ahead it is. The ordering page says so." />
            )}
            {wrong?.date === d.date && <p className="text-sm text-red-700">{wrong.text}</p>}
          </div>
        )
      })}
    </Section>
  )
}

/** One area: the postcodes, what delivery there costs and the smallest order for it. */
function Area({ area, index, venueMinimum, canManage, onChange, onRemove }) {
  const name = area.name || 'Area ' + (index + 1)
  const [typing, setTyping] = useState(false)
  const wrong = postcodesProblem(area)
  return (
    <div className="py-4 space-y-3" data-testid={'delivery-area-' + index}>
      <div className="flex items-end gap-3">
        <Field label="Name (optional)" className="flex-1">
          <input value={area.name} maxLength={60} placeholder={'e.g. Ware town'} onChange={e => onChange({ ...area, name: e.target.value })} className={inputCls} />
        </Field>
        {canManage && <IconBtn icon={Trash2} label={'Take off ' + name} onClick={onRemove} />}
      </div>
      <Field label="Postcodes" error={!typing && wrong} hint="A whole postcode (SG12 9DP), or the start of one (SG12 9, SG12). Commas between them.">
        <textarea rows={2} value={postcodesText(area)} className={cn(inputCls, 'h-auto py-2 uppercase')} spellCheck={false} data-testid={'delivery-postcodes-' + index}
          onFocus={() => setTyping(true)} onChange={e => onChange(withPostcodes(area, e.target.value))}
          onBlur={() => { setTyping(false); if (!wrong && area.text != null) { const { text: _text, ...rest } = area; onChange(rest) } }} />
      </Field>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Field label="Delivery charge" hint="£0.00: free.">
          <span className="flex items-center gap-2 text-base">£ <PriceInput pence={area.fee_pence} aria-label={'Delivery charge, ' + name} onChange={v => onChange({ ...area, fee_pence: Math.max(0, v ?? 0) })} className={cn(inputCls, 'w-28')} /></span>
        </Field>
        <Field label="Smallest order" hint={'Empty: the smallest order on Payment' + (venueMinimum ? ' (£' + (venueMinimum / 100).toFixed(2) + ').' : ' (none).')}>
          <span className="flex items-center gap-2 text-base">£ <PriceInput pence={area.min_order_pence} aria-label={'Smallest order, ' + name} onChange={v => onChange({ ...area, min_order_pence: v == null ? null : Math.max(0, v) })} className={cn(inputCls, 'w-28')} /></span>
        </Field>
      </div>
    </div>
  )
}

/** The tips offered, kept as typed until the box is left with nothing wrong in it: one that can't be offered stays, and is named. typed: null while the box says what is set. */
function TipsBox({ value, typed, onType, tried }) {
  const [typing, setTyping] = useState(false)
  const wrong = typed === null ? null : tipsProblem(typed)
  return (
    <Field label="Tips to offer, in %" hint="Up to five whole numbers, with a comma between them." error={(!typing || tried) && wrong}>
      <input value={typed ?? value.join(', ')} inputMode="text" data-testid="ordering-tips" className={cn(inputCls, 'max-w-xs block')}
        onFocus={() => setTyping(true)} onBlur={() => { setTyping(false); if (typed !== null && !wrong) onType(null) }} onChange={e => onType(e.target.value)} />
    </Field>
  )
}

function OrderingSettings() {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const perm = usePermission('web_ordering_setup')
  const { canManage } = perm
  const { canView: canSeeEmails } = usePermission('email_templates')
  const { data: venues = [], isSuccess: venuesIn } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId] = usePageVenue(venues)
  const venue = venues.find(v => v.id === venueId)

  const settingsPath = '/orders/settings/' + venueId
  const q = useQuery({ queryKey: ['ordering-settings', venueId], queryFn: () => api.get(settingsPath), enabled: !!venueId })
  const { data: site } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site').catch(() => null) })
  const { data: stripe } = useStripeAccount()
  const { canView: canSeeTexts } = usePermission('texts')
  const { data: texts } = useQuery({ queryKey: ['texts-account'], queryFn: () => api.get('/texts/account'), enabled: canSeeTexts })

  // What is being changed, at the venue it belongs to: `base` is the settings it started from.
  const [form, setForm] = useState(null)
  useEffect(() => {
    if (!q.data) return
    const now = q.data.settings
    setForm(x => (x?.venueId === venueId ? { venueId, base: now, f: keepChanges(x.base, x.f, now) } : { venueId, base: now, f: now }))
  }, [q.data, venueId])
  const mine = form?.venueId === venueId && q.data ? form : null
  const f = mine?.f
  const setF = fn => setForm(x => ({ ...x, f: fn(x.f) }))
  const set = (k, v) => { setTried(false); setF(s => ({ ...s, [k]: v })) }
  const setWays = v => { setTried(false); setF(s => withWays(s, v)) }
  // The tips as typed at this venue while one can't be offered (TipsBox).
  const [typedTips, setTips] = useState(null)
  const tips = typedTips?.venueId === venueId ? typedTips.text : null
  // Asking for a tip with none to offer shows guests nothing: refused, unless it was saved so before.
  const none = b => b?.tips_enabled && !b.tip_percents.length
  const wrongTips = f?.tips_enabled && (tips !== null || (none(f) && !none(mine.base))) ? tipsProblem(tips ?? '') : null
  const dirty = !!f && (JSON.stringify(f) !== JSON.stringify(mine.base) || !!wrongTips)

  const [tried, setTried] = useState(false)   // Save was pressed with something to put right
  const save = useMutation({
    mutationFn: async ({ path, before, f: changed }) => api.put(path, toSave(keepChanges(before, changed, (await api.get(path)).settings))),
    onSuccess: (row, v) => {
      setForm(x => (x?.venueId === v.venueId ? { ...x, base: v.f } : x))
      qc.invalidateQueries({ queryKey: ['ordering-settings', v.venueId] })
      qc.invalidateQueries({ queryKey: ['orders', v.venueId] })
    },
  })
  const problem = f ? setupProblem(f) || (wrongTips && { text: wrongTips, part: 'payment' }) : null
  const asked = params.get('part')
  const part = PARTS.some(p => p.key === asked) ? asked : params.has('stripe') ? 'payment' : 'orders'
  const [paySeen, setPaySeen] = useState(false)
  useEffect(() => { if (part === 'payment') setPaySeen(true) }, [part])
  // ?stripe= is spent by then: kept in the address, the Stripe card would act on it again.
  const setPart = p => setParams(old => { const n = new URLSearchParams(old); n.delete('stripe'); if (p === 'orders') n.delete('part'); else n.set('part', p); return n }, { replace: true })
  const onSave = () => {
    if (problem) { setTried(true); setPart(problem.part); return }
    save.mutate({ path: settingsPath, venueId, before: mine.base, f })
  }
  const go = to => leave(() => navigate(to))

  const siteHost = site?.custom_domain && site?.custom_domain_verified ? site.custom_domain
    : site?.subdomain_slug ? `${site.subdomain_slug}.macaroonie.com` : null
  const orderUrl = siteHost && venue ? `https://${siteHost}/${venues.length > 1 ? `locations/${venue.slug}/order` : 'order'}` : null
  const facts = s => ({ settings: s, menus: q.data?.online_menus || [], site, gateways: q.data?.gateways, stripeReady: stripe ? !!stripe.ready : null })
  const saved = q.data?.settings
  const stops = f ? whatStops(facts(f)) : []
  const ways = f ? waysOf(f) : 'collection'
  const collects = ways !== 'delivery'
  const delivers = ways !== 'collection'
  // Where delivery is all there is, this is said above the parts with what else stops guests.
  const unpaid = f && collects ? deliveryUnpaid({ settings: f, gateways: q.data?.gateways, stripeReady: stripe ? !!stripe.ready : null }) : null
  const areas = f?.delivery_areas || []
  const status = !saved ? null : !saved.is_enabled ? ['plain', 'Off'] : saved.is_paused ? ['due', 'Paused'] : ['done', 'On']

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Online ordering setup" says={saved && venue ? setupSentence({ venue: venue.name, settings: saved, stops: whatStops(facts(saved)) }) : ' '}>
        <ViewOnly perm={perm} />
        {status && <Chip tone={status[0]} testid="ordering-status">{status[1]}</Chip>}
        <Btn onClick={() => go('/orders')}>Online orders</Btn>
      </PageHeader>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <ErrorNote error={q.error} />
          {venuesIn && !venues.length && <EmptyPage icon={ShoppingBag} title="Add a venue first" text="Each venue takes its own online orders." />}
          {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {f && (
            <>
              {stops.length > 0 && (
                <Section title={f.is_enabled ? 'What stops guests from ordering' : 'To do before you switch it on'} bodyClass="px-4 py-0 space-y-0 divide-y" testid="ordering-stops">
                  {stops.map(s => (
                    <div key={s.key} className="flex flex-wrap items-center gap-3 py-3" data-testid={'ordering-stop-' + s.key}>
                      <p className="flex-1 min-w-[14rem] text-base">{s.text}</p>
                      {(s.to || s.part !== part) && <Btn onClick={() => (s.to ? go(s.to) : setPart(s.part))}>{s.go}</Btn>}
                    </div>
                  ))}
                </Section>
              )}
              <Tabs value={part} tabs={PARTS} onChange={setPart} label="Online ordering setup" testid="ordering-parts" />
              {part === 'hours' && (
                <Section title="Menus" hint="A dish with no price, or switched off for ordering on its own page, is left out."
                  actions={<Btn onClick={() => go('/menus/times')} data-testid="ordering-menu-times">Change on Menu times</Btn>}>
                  {!q.data.online_menus.length
                    ? <p className="text-base" data-testid="ordering-no-menus">No menu is on the website at this venue yet.</p>
                    : (
                      <ul className="divide-y" data-testid="ordering-menus">
                        {q.data.online_menus.map(m => (
                          <li key={m.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5 text-base">
                            <span className="font-semibold flex-1 min-w-[8rem]">{m.name}</span>
                            <span className="text-sm text-muted-foreground">{m.times || 'At any time'}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                </Section>
              )}
              <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
                {part === 'orders' && (
                  <Section title="Taking orders" bodyClass="px-4 py-1 space-y-0 divide-y">
                    <SwitchRow title="Take online orders" checked={f.is_enabled} onChange={v => set('is_enabled', v)} testid="ordering-on"
                      hint="Guests order on your website. Nothing changes there until this is on.">
                      {orderUrl && f.is_enabled && (
                        <a href={orderUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 min-h-[48px] text-base underline underline-offset-2 break-all touch-manipulation">
                          {orderUrl} <ExternalLink className="w-4 h-4 shrink-0" />
                        </a>
                      )}
                    </SwitchRow>
                    <div className="py-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div className="flex-1 min-w-[18rem]">
                          <p className="text-base font-semibold">How guests get their order</p>
                          <p className="text-sm text-muted-foreground" data-testid="ordering-ways-hint">{WAYS_HINT[ways]}</p>
                        </div>
                        <Segmented value={ways} options={WAYS} onChange={setWays} disabled={!canManage} label="How guests get their order" testid="ordering-ways" />
                      </div>
                      {collects && delivers && !areas.length && (
                        <div className="flex flex-wrap items-center gap-3" data-testid="ordering-no-areas">
                          <p className="flex-1 min-w-[14rem] text-base">Say which postcodes you deliver to, and what it costs.</p>
                          <Btn onClick={() => setPart('delivery')}>Open Delivery</Btn>
                        </div>
                      )}
                    </div>
                    <SwitchRow title="Pause for now" checked={f.is_paused} onChange={v => set('is_paused', v)} testid="ordering-paused"
                      hint="Guests still see the menu but can't order. It stays paused until someone resumes it, here or on Online orders.">
                      {f.is_paused && (
                        <Field label="What guests read while it is paused (optional)">
                          <input value={f.pause_message || ''} maxLength={300} onChange={e => set('pause_message', e.target.value || null)} placeholder="e.g. We are very busy. Try again in half an hour." className={inputCls} />
                        </Field>
                      )}
                    </SwitchRow>
                    <SwitchRow title="Accept new orders without asking" checked={f.auto_accept} onChange={v => set('auto_accept', v)} testid="ordering-auto"
                      hint="When this is off, a new order waits on Online orders until someone accepts it." />
                    <SwitchRow title="Phone orders at the till" checked={f.phone_orders} onChange={v => set('phone_orders', v)} testid="ordering-phone"
                      hint="A guest rings, staff take the order at the till, and the guest gets a text with a link to pay. It goes to the kitchen once they have paid. It works while online orders are off or paused.">
                      {f.phone_orders && (
                        <div className="space-y-2">
                          <Sentence hint="Then the order is dropped, and staff can send a new link. For a chosen time it ends sooner, when the kitchen would have to start.">
                            The guest has <NumberBox value={f.phone_pay_mins} min={5} max={240} ariaLabel="Minutes to pay a phone order" onChange={v => set('phone_pay_mins', v ?? 30)} /> minutes to pay.
                          </Sentence>
                          <div role="group" aria-label="What guests may change before they pay" data-testid="ordering-guest-may">
                            <p className="text-sm font-medium">Before they pay, guests may change</p>
                            <p className="text-sm text-muted-foreground">The link then has a Change my order button. Prices, times and your delivery areas are checked again. They can always add an allergy, and never take one off.</p>
                            {GUEST_MAY.map(x => (
                              <Check key={x.key} label={x.label} hint={x.hint} checked={f.phone_guest_may.includes(x.key)} testid={'guest-may-' + x.key}
                                onChange={on => set('phone_guest_may', GUEST_MAY.map(y => y.key).filter(k => (k === x.key ? on : f.phone_guest_may.includes(k))))} />
                            ))}
                          </div>
                          {phoneStops({ settings: f, gateways: q.data.gateways, stripeReady: stripe ? !!stripe.ready : null, texts }).map(t => <Note key={t} testid="ordering-phone-stop">{t}</Note>)}
                        </div>
                      )}
                    </SwitchRow>
                  </Section>
                )}

                {part === 'hours' && (
                  <>
                    <Section title={HOURS_TITLE[ways]} hint="Filled in from your opening hours the first time. A day can have more than one time: lunch and dinner, say." bodyClass="px-4 py-1 space-y-0 divide-y">
                      {DAY_ORDER.map(day => <DayHours key={day} day={day} windows={windowsOf(f, day)} canManage={canManage} onChange={ws => set('hours', withDay(f, day, ws))} />)}
                    </Section>
                    <SpecialDays settings={f} today={todayIn(venue?.timezone)} canManage={canManage} onChange={days => set('special_days', days)} />
                    <Section title="Choosing a time" bodyClass="px-4 py-1 space-y-0 divide-y">
                      <Sentence hint="How long the kitchen needs.">
                        An order is ready <NumberBox value={f.lead_time_mins} max={240} ariaLabel="Minutes to make an order" onChange={v => set('lead_time_mins', v ?? 0)} /> minutes after it comes in, at the earliest.
                      </Sentence>
                      <Sentence>
                        Guests choose a time every <Pick value={f.slot_interval_mins} label="Minutes between times" onChange={v => set('slot_interval_mins', Number(v))} options={[5, 10, 15, 20, 30, 60].map(n => ({ value: n, label: String(n) }))} /> minutes.
                      </Sentence>
                      <Sentence hint="Empty: no limit. Guests can't pick a time that is full.">
                        Take at most <NumberBox value={f.max_orders_per_slot} min={1} max={500} ariaLabel="Orders for each time" placeholder="any" onChange={v => set('max_orders_per_slot', v)} /> orders for each time.
                      </Sentence>
                      <Sentence hint="0: today only.">
                        Guests can order <NumberBox value={f.max_days_ahead} max={14} ariaLabel="Days ahead" onChange={v => set('max_days_ahead', v ?? 0)} /> days ahead.
                      </Sentence>
                      <Check checked={f.allow_asap} onChange={v => set('allow_asap', v)} label="Guests can ask for it as soon as possible" className="py-3" />
                    </Section>
                  </>
                )}

                {part === 'delivery' && (
                  <>
                    <Section title="Delivery" bodyClass="px-4 py-1 space-y-0 divide-y">
                      <div className="py-3 space-y-2" data-testid="delivery-state">
                        <div className="flex flex-wrap items-center gap-4">
                          <div className="flex-1 min-w-[16rem]">
                            <p className="text-base font-semibold">{!delivers ? 'Delivery is off: guests can only collect' : collects ? 'Guests choose collection or delivery' : 'Every order is delivered'}</p>
                            <p className="text-sm text-muted-foreground">{delivers ? 'Guests type their postcode to see whether you deliver there, and what it costs. ' : ''}You bring the order to them: no courier is booked.</p>
                          </div>
                          {delivers ? <Btn onClick={() => setPart('orders')}>Change</Btn> : canManage && <Btn onClick={() => setWays('both')} data-testid="delivery-offer">Offer delivery</Btn>}
                        </div>
                        {unpaid && <Note testid="delivery-unpaid">{unpaid}</Note>}
                      </div>
                      <SwitchRow title="Guests can pay the driver" checked={f.delivery_pay_on_arrival} onChange={v => set('delivery_pay_on_arrival', v)} testid="delivery-at-door"
                        hint="When this is off, a delivery is paid online when it is ordered." />
                    </Section>
                    <Section title="Where you deliver, and what it costs" testid="delivery-areas" bodyClass="px-4 py-1 space-y-0 divide-y"
                      hint={(collects ? 'A guest whose postcode is in none of these can only collect.' : 'A guest whose postcode is in none of these can\'t order.') + ' Where two fit, the closer one counts: SG12 9 before SG12.'}
                      actions={canManage && areas.length < MAX_AREAS && <Btn onClick={() => set('delivery_areas', [...areas, newArea(crypto.randomUUID())])} data-testid="delivery-add-area"><Plus className="w-4 h-4" /> Add an area</Btn>}>
                      {!areas.length && <p className="py-3 text-base text-muted-foreground">Add an area for each charge: the postcodes nearest you, then the ones further away.</p>}
                      {areas.map((a, i) => (
                        <Area key={a.id} area={a} index={i} venueMinimum={f.min_order_pence} canManage={canManage}
                          onChange={next => set('delivery_areas', areas.map(x => (x.id === a.id ? next : x)))}
                          onRemove={() => set('delivery_areas', areas.filter(x => x.id !== a.id))} />
                      ))}
                    </Section>
                    <Section title="Delivery times" hint="Guests pick from the hours on Menus and times." bodyClass="px-4 py-1 space-y-0 divide-y">
                      <Sentence hint={'The time a guest picks is when it reaches them. As soon as possible is about ' + ((f.lead_time_mins || 0) + (f.delivery_travel_mins || 0)) + ' minutes.'}>
                        Allow <NumberBox value={f.delivery_travel_mins} max={180} ariaLabel="Minutes on the road" onChange={v => set('delivery_travel_mins', v ?? 0)} /> minutes on the road.
                      </Sentence>
                      <Sentence hint="Empty: no limit of their own. They count towards the orders for each time too.">
                        Take at most <NumberBox value={f.max_deliveries_per_slot} min={1} max={500} ariaLabel="Deliveries for each time" placeholder="any" onChange={v => set('max_deliveries_per_slot', v)} /> deliveries for each time.
                      </Sentence>
                    </Section>
                    <Section title="What guests read about delivery">
                      <Field label="Delivery message (optional)" hint="On the ordering page when they choose Delivery, and in the Delivery confirmed and Order on its way emails.">
                        <textarea value={f.delivery_instructions || ''} onChange={e => set('delivery_instructions', e.target.value || null)} rows={3} maxLength={500}
                          placeholder="e.g. Our driver calls when they are outside." className={cn(inputCls, 'h-auto py-2')} />
                      </Field>
                    </Section>
                  </>
                )}

                {/* Kept while another part is looked at: keys typed for Stripe save by themselves, and stay until they do. */}
                {(part === 'payment' || paySeen) && (
                  <div className={cn('space-y-6', part !== 'payment' && 'hidden')}>
                    <Section title="How guests pay">
                      <div className="space-y-1">
                        {(q.data.gateways || []).map(g => {
                          const on = f.payment_methods.includes(g.key)
                          return (
                            <div key={g.key}>
                              <Check checked={on} label={g.adminLabel} hint={g.description} testid={'ordering-pay-' + g.key}
                                onChange={v => set('payment_methods', v ? [...f.payment_methods, g.key] : f.payment_methods.filter(k => k !== g.key))} />
                              {g.key === 'demo' && on && <Note className="ml-8">Test payments take no money. Turn this off before you take real orders.</Note>}
                              {g.key === 'stripe' && on && stripe && !stripe.ready && (
                                <Note className="ml-8" testid="stripe-not-ready">Guests won&apos;t see this until your Stripe account, below, can take payments.</Note>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      {f.payment_methods.length > 1 && (
                        <Field group label="In which order guests see them">
                          <PayOrder keys={f.payment_methods} gateways={q.data.gateways || []} locked={!canManage} onChange={keys => set('payment_methods', keys)} />
                        </Field>
                      )}
                    </Section>
                    {(q.data.gateways || []).some(g => g.key === 'stripe') && (
                      <Section title="Your Stripe account" hint="For the whole group. It saves by itself."><StripeAccountCard module="web_ordering_setup" purpose="ordering" /></Section>
                    )}
                    <Section title="Smallest order and tips" bodyClass="px-4 py-1 space-y-0 divide-y">
                      <Sentence hint="£0.00: no smallest order.">
                        Guests order for £ <PriceInput pence={f.min_order_pence} aria-label="Smallest order" onChange={v => set('min_order_pence', Math.max(0, v ?? 0))} className={cn(inputCls, 'w-28')} /> or more.
                      </Sentence>
                      <SwitchRow title="Ask guests for a tip" checked={f.tips_enabled} onChange={v => set('tips_enabled', v)} hint="Shown at checkout. A guest can always say no.">
                        {f.tips_enabled && (
                          <TipsBox value={f.tip_percents} typed={tips ?? (wrongTips ? '' : null)} tried={tried} onType={text => { setTips({ venueId, text }); if (text !== null) set('tip_percents', tipsOf(text)) }} />
                        )}
                      </SwitchRow>
                    </Section>
                    <Section title="Tax and reports" testid="ordering-tax">
                      <div className="grid sm:grid-cols-2 gap-4">
                        {collects && (
                          <Field label="Collection orders are" hint="It decides the tax (Menus, Tax rates) and how the order shows in the kitchen.">
                            <Pick value={f.order_type_ids?.collection || ''} label="Order type for collection" className="w-full" onChange={v => set('order_type_ids', { ...(f.order_type_ids || {}), collection: v || null })}
                              options={[...(f.order_type_ids?.collection ? [] : [{ value: '', label: 'No order type' }]), ...(q.data.order_types || []).filter(t => t.is_active || Object.values(f.order_type_ids || {}).includes(t.id)).map(t => ({ value: t.id, label: t.name }))]} />
                          </Field>
                        )}
                        {delivers && (
                          <Field label="Delivery orders are" hint={(collects ? 'As for collection.' : 'It decides the tax (Menus, Tax rates) and how the order shows in the kitchen.') + ' The delivery charge takes the highest VAT rate in the order.'}>
                            <Pick value={f.order_type_ids?.delivery || ''} label="Order type for delivery" className="w-full" onChange={v => set('order_type_ids', { ...(f.order_type_ids || {}), delivery: v || null })}
                              options={[...(f.order_type_ids?.delivery ? [] : [{ value: '', label: 'No order type' }]), ...(q.data.order_types || []).filter(t => t.is_active || Object.values(f.order_type_ids || {}).includes(t.id)).map(t => ({ value: t.id, label: t.name }))]} />
                          </Field>
                        )}
                        <StreamPick f={f} set={set} streams={q.data.revenue_streams || []} />
                      </div>
                    </Section>
                  </div>
                )}

                {part === 'messages' && (
                  <Section title="What guests read">
                    {collects && (
                      <Field label="Collection instructions" hint="On the ordering page, and in the Order confirmed and Order ready emails if their design has the Collection instructions field.">
                        <textarea value={f.collection_instructions || ''} onChange={e => set('collection_instructions', e.target.value || null)} rows={3} maxLength={1000}
                          placeholder="e.g. Come to the takeaway window on Church Street." className={cn(inputCls, 'h-auto py-2')} />
                      </Field>
                    )}
                    <Field label="Confirmation email note" hint={'In the ' + (collects ? 'Order confirmed' : 'Delivery confirmed') + ' email if its design has the Confirmation email note field. Left empty, its line is left out.'}>
                      <textarea value={f.confirmation_note || ''} onChange={e => set('confirmation_note', e.target.value || null)} rows={3} maxLength={1000} className={cn(inputCls, 'h-auto py-2')} />
                    </Field>
                  </Section>
                )}
              </ReadOnlyFieldset>
              {part === 'delivery' && delivers && <AddressLookup canManage={canManage} />}

              {part === 'messages' && canSeeEmails && (
                <Section title="The emails about an order" hint="Change their words and how they look on the Emails page.">
                  <div className="flex flex-wrap items-center gap-3" data-testid="ordering-email-links">
                    {[...(collects ? [['order.confirmation', 'Order confirmed'], ['order.ready', 'Order ready']] : []), ...(delivers ? [['order.delivery', 'Delivery confirmed'], ['order.sent', 'Order on its way']] : []), ['order.cancelled', 'Order cancelled']].map(([kind, label]) => (
                      <Btn key={kind} onClick={() => go(`/email-templates?kind=${kind}&venue=${venueId}`)}><Mail className="w-4 h-4" /> {label}</Btn>
                    ))}
                  </div>
                </Section>
              )}
              {canManage && (
                <div className="sticky -bottom-10 z-10 bg-page py-3 border-t" data-testid="ordering-save-row">
                  <SaveRow dirty={dirty} mutation={save} mine={save.variables?.venueId === venueId && !(save.isSuccess && dirty)} onSave={onSave} label="Save changes"
                    refused={tried && problem && <span className="text-red-700" data-testid="ordering-refused">Not saved. {problem.text}</span>}>
                    {dirty && <Btn disabled={save.isPending} onClick={() => { setTried(false); setTips(null); save.reset(); setF(() => mine.base) }}>Undo changes</Btn>}
                  </SaveRow>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function StreamPick({ f, set, streams }) {
  const shown = streams.filter(r => r.is_active || r.id === f.revenue_stream_id)
  if (!shown.length) return null
  return (
    <Field label="Count online sales under" hint="A revenue stream from Store tech, for reports and for tax that differs by stream.">
      <Pick value={f.revenue_stream_id || ''} label="Revenue stream for online orders" className="w-full" onChange={v => set('revenue_stream_id', v || null)}
        options={[{ value: '', label: 'No revenue stream' }, ...shown.map(r => ({ value: r.id, label: r.name }))]} />
    </Field>
  )
}

function PayOrder({ keys, gateways, locked, onChange }) {
  const [items, setItems] = useState([])
  useEffect(() => { setItems(keys.map(k => ({ id: k, name: gateways.find(g => g.key === k)?.label || k }))) }, [keys, gateways])
  return <SortableRows items={items} locked={locked} onReorder={onChange} renderItem={g => <span className="text-base flex items-center min-h-[48px]">{g.name}</span>} />
}

export default inRole('web_ordering_setup', 'Online ordering setup', OrderingSettings)
