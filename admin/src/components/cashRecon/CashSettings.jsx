// src/components/cashRecon/CashSettings.jsx
//
// How a venue cashes up: when it sends in, what fills the figures by itself,
// and the lists a day is made of (where sales come from, how people pay,
// service charges, petty cash categories). One list part draws all four
// (SettingsList); LISTS says what each is and what its form asks.

import { useContext, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Link2, Pencil, Plus, Trash2 } from 'lucide-react'
import { isSales } from '@shared/cashRecon.js'
import { rateKeys } from '@shared/amounts.js'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import {
  Ask, Btn, Check, Chip, ErrorNote, Field, IconBtn, PageHeader, Pick, SaveRow, Section, Segmented, SortableRows, Switch, Tabs, btnCls,
} from '@/components/kit'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { LoyverseSettings } from '@/components/cashRecon/Loyverse'
import { GloriaFoodSettings } from '@/components/cashRecon/GloriaFood'
import { DeliveryAppsSettings } from '@/components/cashRecon/DeliveryApps'
import { RetrieveSettings } from '@/components/cashRecon/Retrieve'
import { CashReadOnly, SC_EFFECTS, TextInput, parseNum } from './parts'

const options = pairs => pairs.map(([value, label]) => ({ value, label }))
const INCOME_TYPES = options([['pos', 'The till'], ['delivery', 'Delivery'], ['other', 'Other']])
const CHANNEL_TYPES = options([['cash', 'Cash'], ['card', 'Card'], ['voucher', 'Voucher'], ['online', 'Online'], ['other', 'Other']])
const SC_TYPES = options([['tips', 'Tips'], ['service_charge', 'Service charge']])
const COLOURS = [['#ef4444', 'Red'], ['#f97316', 'Orange'], ['#eab308', 'Yellow'], ['#22c55e', 'Green'], ['#3b82f6', 'Blue'], ['#8b5cf6', 'Violet'], ['#ec4899', 'Pink'], ['#6b7280', 'Grey']]
const wordsOf = (list, v) => list.find(o => o.value === v)?.label

const Type = ({ vals, set, types }) => (
  <Field label="Kind">
    <Pick value={vals.type ?? ''} onChange={type => set({ type: type || undefined })} className="w-full h-12">
      <option value="">Pick one</option>
      {types.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
    </Pick>
  </Field>
)
const Hint = ({ vals, set, eg }) => (
  <Field label="A line under its name on the day" hint="Optional: where to find the figure.">
    <TextInput placeholder={eg} value={vals.tooltip ?? ''} onChange={v => set({ tooltip: v || null })} />
  </Field>
)

// The four lists: `field` in the config, `path` in the API, `group` in what
// other systems fill (GET .../cash-recon/links).
const LISTS = {
  income: {
    field: 'income_sources', path: 'income-sources', group: 'income', title: 'Income', typed: INCOME_TYPES,
    hint: 'Where your sales come from: each till and each app, as its own line on the day.', add: 'Add one', none: 'Nothing here yet. Add each till and app you take sales on.',
    chips: i => (i.exclude_from_recon ? 'Not counted' : !isSales(i) ? 'Not sales' : null),
    Form: ({ vals, set }) => (
      <>
        <Type vals={vals} set={set} types={INCOME_TYPES} />
        <Field label="VAT, %"><TextInput value={String(vals.vat_rate ?? '0')} onChange={v => set({ vat_rate: rateKeys(v) })} className="w-28 text-right" /></Field>
        {parseNum(vals.vat_rate) > 0 && <Check checked={!!vals.vat_inclusive} onChange={v => set({ vat_inclusive: v })} label="The figure includes its VAT" />}
        <Check checked={!vals.exclude_from_recon} onChange={v => set({ exclude_from_recon: !v })} label="Counts in the cash-up" hint="Off, it is written down on the day and left out of every total." />
        {!vals.exclude_from_recon && (
          <Check checked={isSales(vals)} onChange={v => set({ counts_as_sales: v })} label="Counts as sales" hint="Off for money in that isn't a sale, such as gift vouchers sold. The day still balances with it, as Other money in." />
        )}
        <Hint vals={vals} set={set} eg="Net sales on the end of day report" />
      </>
    ),
  },
  channels: {
    field: 'payment_channels', path: 'payment-channels', group: 'takings', title: 'Takings', typed: CHANNEL_TYPES,
    hint: 'The ways people pay: what you count at the end of the day, each on its own line.', add: 'Add one', none: 'Nothing here yet. Add cash, and each card machine.',
    chips: i => (i.counts_as_cash === false ? 'Not cash' : null),
    Form: ({ vals, set }) => (
      <>
        <Type vals={vals} set={set} types={CHANNEL_TYPES} />
        <Check checked={vals.counts_as_cash ?? (vals.type ? vals.type === 'cash' : true)} onChange={v => set({ counts_as_cash: v })} label="It is cash" hint="Notes and coins you count and bank. Off for cards, vouchers and online payments." />
        <Hint vals={vals} set={set} eg="The total on till 1's card machine" />
      </>
    ),
  },
  sc: {
    field: 'sc_sources', path: 'sc-sources', group: 'sc', title: 'Service charges and tips', typed: SC_TYPES,
    hint: 'Money for the staff that goes through the till.', add: 'Add one', none: 'Nothing here yet. Add service charge or tips if they go through your till.',
    chips: () => null,
    Form: ({ vals, set }) => (
      <>
        <Type vals={vals} set={set} types={SC_TYPES} />
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Effect on takings"><Pick value={vals.takings_effect ?? 'none'} onChange={v => set({ takings_effect: v })} options={SC_EFFECTS} className="w-full h-12" /></Field>
          <Field label="Effect on income"><Pick value={vals.income_effect ?? 'none'} onChange={v => set({ income_effect: v })} options={SC_EFFECTS} className="w-full h-12" /></Field>
        </div>
        <p className="text-sm text-muted-foreground">Add it when it was counted with the takings but isn&apos;t in the sales. Take it off when it is in the sales but was paid out of the till. Otherwise No effect.</p>
        <Hint vals={vals} set={set} eg="12.5% on every bill" />
      </>
    ),
  },
  expenses: {
    field: 'expense_categories', path: 'expense-categories', group: null, title: 'Petty cash categories', typed: [],
    hint: 'What money out of the till is spent on, to pick from on an expense.', add: 'Add a category', none: 'No categories yet. Expenses work without them.',
    chips: () => null, dot: i => i.colour,
    Form: ({ vals, set }) => (
      <Field label="Colour" group>
        <div className="flex flex-wrap gap-2 items-center">
          {COLOURS.map(([c, name]) => (
            // kit-ok: a colour to pick
            <button key={c} type="button" aria-label={name} aria-pressed={vals.colour === c} onClick={() => set({ colour: vals.colour === c ? null : c })}
              style={{ backgroundColor: c }} className={cn('w-12 h-12 rounded-lg touch-manipulation', vals.colour === c && 'ring-2 ring-offset-2 ring-foreground')} />
          ))}
          <Btn onClick={() => set({ colour: null })} aria-pressed={!vals.colour}>No colour</Btn>
        </div>
      </Field>
    ),
  },
}

export function SettingsView({ venueId, onBack }) {
  const [tab, setTab] = useState('general')
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const { canManage } = usePermission('cash_recon')
  const { data: config, error } = useQuery({
    queryKey: ['cash-recon-config', venueId],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/config`),
    enabled: !!venueId,
  })
  const refetch = () => qc.invalidateQueries({ queryKey: ['cash-recon-config', venueId] })
  const pick = key => leave(() => setTab(key))

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Cash-up settings" says="What a day's cash-up asks for at this venue, and what fills in by itself.">
        <Btn onClick={() => leave(onBack)}><ArrowLeft className="w-4 h-4" /> The week</Btn>
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-16 pt-1 space-y-4">
        <Tabs value={tab} onChange={pick} className="flex-wrap" tabs={[
          { key: 'general', label: 'How it works' }, { key: 'income', label: 'Income' }, { key: 'channels', label: 'Takings' },
          { key: 'sc', label: 'Service charges' }, { key: 'expenses', label: 'Petty cash' }, { key: 'loyverse', label: 'Loyverse' }, { key: 'gloriafood', label: 'GloriaFood' },
          { key: 'delivery_apps', label: 'Deliveroo and Just Eat' },
        ]} />
        {!canManage && <ReadOnlyNotice what="these settings" />}
        <ErrorNote error={error} />
        <CashReadOnly.Provider value={!canManage}>
          <div className="max-w-3xl space-y-4">
            {config && tab === 'general' && <HowItWorks venueId={venueId} settings={config.venue_settings} onSaved={refetch} />}
            {config && LISTS[tab] && <SettingsList key={tab} venueId={venueId} list={LISTS[tab]} items={config[LISTS[tab].field] ?? []} onSaved={refetch} onOpenTab={pick} />}
          </div>
          {tab === 'loyverse' && <LoyverseSettings venueId={venueId} config={config} />}
          {tab === 'gloriafood' && <GloriaFoodSettings venueId={venueId} config={config} />}
          {tab === 'delivery_apps' && config && <DeliveryAppsSettings key={venueId} venueId={venueId} config={config} />}
        </CashReadOnly.Provider>
      </div>
    </div>
  )
}

/** When days are sent in, and the fill from the tills. Owners and admins only, on the API too. */
function HowItWorks({ venueId, settings, onSaved }) {
  const api = useApi()
  const { isOwnerOrAdmin, canManage } = usePermission('cash_recon')
  const mine = isOwnerOrAdmin && canManage
  const was = { submit_mode: settings?.submit_mode ?? 'daily', allow_bulk_submit: settings?.allow_bulk_submit ?? false }
  const [typed, setTyped] = useState({}) // what differs from what is saved, until Save
  const now = { ...was, ...typed }
  const mode = now.submit_mode
  const dirty = now.submit_mode !== was.submit_mode || now.allow_bulk_submit !== was.allow_bulk_submit
  const save = useMutation({ mutationFn: body => api.patch(`/venues/${venueId}/cash-recon/settings`, body), onSuccess: async () => { await onSaved?.(); setTyped({}) } })
  return (
    <>
      <Section title="When days are sent in" hint="A day that is sent in is locked. An owner or admin can open it again.">
        <div className="space-y-2" data-testid="cash-submit-mode" data-mode={mode}>
          <Segmented value={mode} label="When days are sent in" disabled={!mine || save.isPending} onChange={v => setTyped(t => ({ ...t, submit_mode: v }))}
            options={[{ value: 'daily', label: 'Each day', testid: 'cash-submit-mode-daily' }, { value: 'weekly', label: 'Once a week', testid: 'cash-submit-mode-weekly' }]} />
          <p className="text-sm text-muted-foreground">
            {mode === 'weekly'
              ? 'Days are filled in as you go, and the whole week is sent in at once, from the week or the phone. Home asks for last week from the Monday.'
              : 'Every day is sent in on its own, once it is counted.'}
          </p>
        </div>
        <div className="flex items-start justify-between gap-4 border-t pt-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Send in empty days with the week</p>
            <p className="text-sm text-muted-foreground mt-0.5">On, Send in the week also sends the open days with nothing entered, as days with no takings. Off, only days with figures go.</p>
          </div>
          <Switch checked={now.allow_bulk_submit} disabled={!mine || save.isPending} label="Send in empty days with the week" onChange={v => setTyped(t => ({ ...t, allow_bulk_submit: v }))} />
        </div>
        {mine && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(now)} testid="cash-submit-save" />}
      </Section>
      <RetrieveSettings venueId={venueId} onSaved={onSaved} />
    </>
  )
}

// ── What other systems fill ─────────────────────────────────────────────────
//
// GET .../cash-recon/links (services/reconLinks.js): which lines tills and
// kiosks, Loyverse or GloriaFood fill, and with what. Read on every tab visit,
// since the Loyverse and GloriaFood tabs change it.

/** "Net sales − Refunds", "Card machine + Card". */
const termsText = terms => terms
  .map((t, i) => (i === 0 ? (t.sign < 0 ? '− ' : '') : (t.sign < 0 ? ' − ' : ' + ')) + t.label)
  .join('')

/** Above a list: the systems that fill its lines and where to change that. */
function LinkedSystems({ links, group, onOpenTab }) {
  const used = new Set(Object.entries(links?.fields || {}).filter(([key]) => key.startsWith(group + ':')).flatMap(([, entries]) => entries.map(e => e.source)))
  const sources = (links?.sources || []).filter(s => used.has(s.key))
  if (!sources.length) return null
  return (
    <div className="rounded-lg border bg-background p-3 space-y-2" data-testid="recon-linked-systems">
      <p className="text-sm"><span className="font-semibold">Some lines fill in by themselves.</span> They say below what fills them; the rest are typed in on the day. To change what fills a line:</p>
      <div className="flex flex-wrap gap-2">
        {sources.map(s => (s.where.route
          ? <Link key={s.key} to={s.where.route} className={btnCls('plain')} data-source={s.key} title={s.note}>{s.label}: {s.where.label}</Link>
          : <Btn key={s.key} onClick={() => onOpenTab(s.where.tab)} data-source={s.key} title={s.note}>{s.label}: {s.where.label}</Btn>))}
      </div>
    </div>
  )
}

/** One list: drag it into the order the day shows, switch a line off, change it, delete it. */
function SettingsList({ venueId, list, items, onSaved, onOpenTab }) {
  const api = useApi()
  const readOnly = useContext(CashReadOnly)
  const [open, setOpen] = useState(null) // 'new' or an item's id while its form shows
  const base = `/venues/${venueId}/cash-recon/config/${list.path}`
  const { data: links } = useQuery({
    queryKey: ['cash-recon-links', venueId],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/links`),
    enabled: !!venueId && !!list.group,
    staleTime: 0,
  })
  const change = useMutation({ mutationFn: work => work(), onSettled: onSaved })
  const [going, setGoing] = useState(null) // the line asked about

  return (
    <Section title={list.title} hint={list.hint} testid={'cash-list-' + list.path}
      actions={!readOnly && open !== 'new' && <Btn onClick={() => { change.reset(); setOpen('new') }}><Plus className="w-4 h-4" /> {list.add}</Btn>}>
      {list.group && <LinkedSystems links={links} group={list.group} onOpenTab={onOpenTab} />}
      <ErrorNote error={change.error} />
      {open === 'new' && <ItemForm list={list} onClose={() => setOpen(null)}
        save={vals => api.post(base, { ...vals, sort_order: items.length })} onSaved={() => { setOpen(null); onSaved() }} />}
      {!items.length && open !== 'new' && <p className="text-sm text-muted-foreground">{list.none}</p>}
      {items.length > 0 && (
        <SortableRows items={items} locked={readOnly || (open !== null && open !== 'new')} onReorder={ids => change.mutate(() => api.put(base + '/reorder', { ids }))}
          renderItem={item => (open === item.id
            ? <ItemForm list={list} item={item} onClose={() => setOpen(null)} save={vals => api.put(`${base}/${item.id}`, vals)} onSaved={() => { setOpen(null); onSaved() }} />
            : (
              <div className="flex flex-wrap items-center gap-2 py-1" data-item={item.name}>
                <div className={cn('flex-1 min-w-[9rem]', !item.is_active && 'text-muted-foreground')}>
                  <p className="flex flex-wrap items-center gap-2 text-base font-medium">
                    {list.dot?.(item) && <span className="w-4 h-4 rounded-full shrink-0" style={{ backgroundColor: list.dot(item) }} />}
                    {item.name}
                    {item.type && <Chip>{wordsOf(list.typed, item.type) ?? item.type}</Chip>}
                    {list.chips(item) && <Chip tone="due">{list.chips(item)}</Chip>}
                    {!item.is_active && <Chip>Not in use</Chip>}
                  </p>
                  {(links?.fields?.[list.group + ':' + item.id] ?? []).map(e => (
                    <p key={e.source} data-testid="recon-linked" data-source={e.source} className="flex items-start gap-1 text-sm text-muted-foreground">
                      <Link2 className="w-3.5 h-3.5 mt-0.5 shrink-0" /><span>Filled by {e.label}: {termsText(e.terms)}</span>
                    </p>
                  ))}
                </div>
                <Switch checked={!!item.is_active} disabled={readOnly || change.isPending} label={'Use ' + item.name} onChange={v => change.mutate(() => api.patch(`${base}/${item.id}`, { is_active: v }))} />
                {!readOnly && (
                  <>
                    <IconBtn icon={Pencil} label={'Change ' + item.name} onClick={() => { change.reset(); setOpen(item.id) }} />
                    <IconBtn icon={Trash2} label={'Delete ' + item.name} disabled={change.isPending} onClick={() => { change.reset(); setGoing(item.id) }} />
                  </>
                )}
                {going === item.id && (
                  <Ask className="basis-full" title={'Delete ' + item.name + '?'} text="If past days have it, they keep it and it is switched off instead." yes="Yes, delete" busy={change.isPending} testid="cash-item-delete"
                    onYes={() => { setGoing(null); change.mutate(() => api.delete(`${base}/${item.id}`)) }} onNo={() => setGoing(null)} />
                )}
              </div>
            ))} />
      )}
    </Section>
  )
}

/** The form of one line of a list. */
function ItemForm({ list, item, save, onSaved, onClose }) {
  const [vals, setVals] = useState(() => ({ ...(item ?? {}) }))
  const [touched, setTouched] = useState(false)
  const set = patch => { setTouched(true); setVals(p => ({ ...p, ...patch })) }
  const go = useMutation({ mutationFn: () => save(vals), onSuccess: onSaved })
  useUnsavedWork(touched && !go.isSuccess)
  const { Form } = list
  const ready = !!vals.name?.trim() && (!list.typed.length || !!vals.type)
  return (
    <div className="rounded-lg border-2 border-foreground bg-background p-4 space-y-3" data-testid="cash-item-form">
      <Field label="Name"><TextInput value={vals.name ?? ''} onChange={v => set({ name: v })} /></Field>
      <Form vals={vals} set={set} />
      <ErrorNote error={go.error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" busy={go.isPending} disabled={!ready} onClick={() => go.mutate()}>{item ? 'Save' : 'Add it'}</Btn>
        <Btn disabled={go.isPending} onClick={onClose}>Cancel</Btn>
      </div>
    </div>
  )
}
