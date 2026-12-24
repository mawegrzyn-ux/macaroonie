// src/components/purchasing/noOrder.jsx
//
// Supplier orders' settings, and deliveries that come without an order (migration 238):
//
//   PurchasingSettingsButton  Settings in the Deliveries tab's tools (Supplier orders
//                             setup manage): who may book in a delivery without an
//                             order (off / anyone who books deliveries in / only Order
//                             approval), and how much goes without approval.
//   NoOrderSupplierModal      the first step: which supplier it came from
//                             (switched-on suppliers, with a price or not).
//   noOrderPo()               the order the booking in form works on until it is
//                             saved (no id, no lines).
//
// The form itself is ReceiveForm (receive.jsx); saving it posts to
// /api/purchasing/venues/:venueId/deliveries.

import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Settings, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Btn, ErrorNote, Field, IconBtn, Modal, NumberBox, Pick } from '@/components/kit'
import { useVenues } from '@/components/staff/shared'
import { IS_TOUCH } from '@/components/purchasing/shared'
import { FindBox, RowBtn, Rows, Spinner } from './deliveryParts'
import { count } from './deliveryWords'

const CHOICES = [
  { key: 'off', label: 'Nobody', hint: 'Deliveries are only booked in against an order.' },
  { key: 'anyone', label: 'Anyone who books deliveries in', hint: 'People with Manage on Supplier orders or on Order approval.' },
  { key: 'approvers', label: 'Only people with Order approval', hint: 'People who send their orders for approval can\'t.' },
]

/** Settings, for people with Supplier orders setup (Manage). */
export function PurchasingSettingsButton({ meta }) {
  const [open, setOpen] = useState(false)
  if (!meta?.can_setup) return null
  return (
    <>
      <Btn onClick={() => setOpen(true)} data-testid="purchasing-settings" aria-label="Supplier orders settings"><Settings className="w-4 h-4" />Settings</Btn>
      {open && <PurchasingSettingsModal onClose={() => setOpen(false)} />}
    </>
  )
}

function PurchasingSettingsModal({ onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({
    queryKey: ['purchasing-settings'], queryFn: () => api.get('/purchasing/settings'), staleTime: 0, gcTime: 0,
  })
  const [value, setValue] = useState(null)
  const current = value ?? data?.receive_without_order ?? 'off'
  // undefined: not touched. null: off, every order without approval asks.
  const [typed, setTyped] = useState(undefined)
  // How much goes without approval is an approver's to set.
  const mayLimit = usePermission('purchasing_approve').canManage
  const upTo = typed === undefined ? data?.place_up_to ?? null : typed
  // Venues and suppliers with an answer of their own, whole: one row each, 'x' while who it is for isn't picked.
  const [own, setOwn] = useState(null)
  const rules = own ?? (data?.no_order_rules || []).map(r => ({ venue_id: r.venue_id, supplier_id: r.supplier_id, who: r.who }))
  const { data: venues = [] } = useVenues()
  const { data: suppliers = [] } = useQuery({ queryKey: ['suppliers'], queryFn: () => api.get('/suppliers') })
  const save = useMutation({
    mutationFn: () => api.put('/purchasing/settings', { receive_without_order: current, no_order_rules: rules, ...(mayLimit ? { place_up_to: upTo > 0 ? upTo : null } : {}) }),
    onSuccess: saved => {
      qc.setQueryData(['purchasing-settings'], saved)
      qc.invalidateQueries({ queryKey: ['purchasing-meta'] })
      onClose()
    },
  })
  const pickedAll = rules.every(r => r.venue_id || r.supplier_id)
  const changed = !!data && (own !== null || current !== data.receive_without_order || (upTo > 0 ? upTo : null) !== data.place_up_to)
  const free = (k, id, i) => !rules.some((x, j) => j !== i && x[k] === id)
  return (
    <Modal title="Supplier orders settings" onClose={onClose} dirty={changed && !save.isPending}
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!changed || !pickedAll} onClick={() => save.mutate()} data-testid="purchasing-settings-save">Save changes</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <ErrorNote error={error} />
      {isLoading ? <Spinner /> : data && (
        <fieldset disabled={save.isPending} className="space-y-6 min-w-0">
          <div className="space-y-2">
            <p className="text-sm font-semibold">Who may book in a delivery that has no order?</p>
            <p className="text-[13px] text-muted-foreground">Extras the driver brought, a standing delivery nobody orders here, a cash and carry run.</p>
            <Rows role="group" aria-label="Who may book in a delivery that has no order" data-testid="no-order-setting">
              {CHOICES.map(c => <RowBtn key={c.key} on={current === c.key} data-k={c.key} onClick={() => setValue(c.key)} title={c.label} hint={c.hint} />)}
            </Rows>
          </div>
          <div className="space-y-2" data-testid="no-order-rules">
            <p className="text-sm font-semibold">Somewhere it is different?</p>
            <p className="text-[13px] text-muted-foreground">A venue or a supplier can have its own answer. A supplier&apos;s comes before a venue&apos;s.</p>
            {rules.map((r, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2" data-testid="no-order-rule">
                <Pick className="flex-1 min-w-[11rem]" label="Which venue or supplier" value={r.supplier_id ? 's:' + r.supplier_id : r.venue_id ? 'v:' + r.venue_id : ''}
                  onChange={v => setOwn(rules.map((x, j) => (j === i ? { who: x.who, venue_id: v.startsWith('v:') ? v.slice(2) : null, supplier_id: v.startsWith('s:') ? v.slice(2) : null } : x)))}>
                  <option value="">Pick one</option>
                  <optgroup label="Venues">{venues.filter(v => free('venue_id', v.id, i)).map(v => <option key={v.id} value={'v:' + v.id}>{v.name}</option>)}</optgroup>
                  <optgroup label="Suppliers">{suppliers.filter(s => s.is_active !== false || r.supplier_id === s.id).filter(s => free('supplier_id', s.id, i)).map(s => <option key={s.id} value={'s:' + s.id}>{s.name}</option>)}</optgroup>
                </Pick>
                <Pick className="flex-1 min-w-[11rem]" label="Who may there" value={r.who} onChange={who => setOwn(rules.map((x, j) => (j === i ? { ...x, who } : x)))} options={CHOICES.map(c => ({ value: c.key, label: c.label }))} />
                <IconBtn icon={X} label="Take it off" onClick={() => setOwn(rules.filter((_, j) => j !== i))} />
              </div>
            ))}
            <Btn onClick={() => setOwn([...rules, { venue_id: null, supplier_id: null, who: current === 'anyone' ? 'approvers' : 'anyone' }])} data-testid="no-order-rule-add"><Plus className="w-4 h-4" />Add a venue or supplier</Btn>
          </div>
          <Field label="Orders placed without approval, up to (£, before VAT)" group={!mayLimit}
            hint="People with Manage on Supplier orders who can't approve may place orders up to this themselves. Left empty, every order of theirs asks.">
            {mayLimit
              ? <span data-testid="purchasing-place-up-to"><NumberBox value={upTo} onChange={setTyped} decimals={2} max={1000000} placeholder="Always ask" className="w-40" ariaLabel="Orders placed without approval, up to, in pounds" /></span>
              : <p className="text-sm" data-testid="purchasing-place-up-to-fixed">{upTo > 0 ? '£' + upTo : 'Always ask'}. Only someone with Order approval can change it.</p>}
          </Field>
        </fieldset>
      )}
    </Modal>
  )
}

/** Which supplier a delivery without an order came from. */
export function NoOrderSupplierModal({ venueId, onPick, onClose }) {
  const api = useApi()
  const [search, setSearch] = useState('')
  // Only those this person may book in from here (their own answer, the venue's, else the group's).
  const { data: all = [], isLoading, error } = useQuery({
    queryKey: ['purchasing-venue-suppliers', venueId, 'all'],
    queryFn: () => api.get(`/purchasing/venues/${venueId}/suppliers?all=1`),
  })
  const data = useMemo(() => all.filter(s => s.no_order), [all])
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? data.filter(s => s.name.toLowerCase().includes(q)) : data
  }, [data, search])
  return (
    <Modal title="Who brought it?" onClose={onClose} dirty={false}>
      {data.length > 8 && <FindBox value={search} onChange={setSearch} placeholder="Find a supplier" autoFocus={!IS_TOUCH} />}
      {isLoading && <Spinner />}
      <ErrorNote error={error} />
      {shown.length > 0 && (
        <Rows data-testid="no-order-suppliers">
          {shown.map(s => (
            <RowBtn key={s.id} onClick={() => onPick(s)} data-testid="no-order-supplier" data-id={s.id} title={s.name}
              hint={s.prices ? count(s.prices, 'item') + ' in the price list' : 'Nothing in the price list: add things as they came packed'} />
          ))}
        </Rows>
      )}
      {!isLoading && !error && !shown.length && (
        <p className="text-sm">{search ? 'No supplier has that name.' : all.length ? 'You can\'t book in a delivery without an order here. Ask someone with Order approval.' : 'There are no suppliers yet. Someone with Supplier orders setup adds them on the Suppliers page.'}</p>
      )}
    </Modal>
  )
}

/** The order a delivery that has none is booked in on until it is saved. */
export function noOrderPo({ venueId, supplier, showPrices, today, zone }) {
  return {
    id: null, no_order: true, number: null, status: 'sent',
    venue_id: venueId, supplier_id: supplier.id, supplier_name: supplier.name,
    delivery_date: today, today, timezone: zone, show_prices: !!showPrices,
    lines: [], delivery_check: null, receive_notes: '', supplier_ref: null,
  }
}
