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
import { Settings } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { Btn, ErrorNote, Field, Modal, NumberBox } from '@/components/kit'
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
  const save = useMutation({
    mutationFn: () => api.put('/purchasing/settings', { receive_without_order: current, ...(mayLimit ? { place_up_to: upTo > 0 ? upTo : null } : {}) }),
    onSuccess: saved => {
      qc.setQueryData(['purchasing-settings'], saved)
      qc.invalidateQueries({ queryKey: ['purchasing-meta'] })
      onClose()
    },
  })
  const changed = !!data && (current !== data.receive_without_order || (upTo > 0 ? upTo : null) !== data.place_up_to)
  return (
    <Modal title="Supplier orders settings" onClose={onClose} dirty={changed && !save.isPending}
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!changed} onClick={() => save.mutate()} data-testid="purchasing-settings-save">Save changes</Btn>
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
  const { data = [], isLoading, error } = useQuery({
    queryKey: ['purchasing-venue-suppliers', venueId, 'all'],
    queryFn: () => api.get(`/purchasing/venues/${venueId}/suppliers?all=1`),
  })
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
              hint={s.prices ? count(s.prices, 'product') + ' in the price list' : 'Nothing in the price list: add things as they came packed'} />
          ))}
        </Rows>
      )}
      {!isLoading && !error && !shown.length && (
        <p className="text-sm">{search ? 'No supplier has that name.' : 'There are no suppliers yet. Someone with Supplier orders setup adds them on the Suppliers page.'}</p>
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
