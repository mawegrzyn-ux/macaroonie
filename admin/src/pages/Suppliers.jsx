// src/pages/Suppliers.jsx
//
// Suppliers (/suppliers, purchasing_setup): a list that says for each when it
// delivers and by when to order, how its orders go and what it sells. One opens
// beside it (?supplier=<id>; components/purchasing/items/SupplierDrawer.jsx).
// A new one (?supplier=new) is the plain form drawn from the route's schema, the
// same one Pepper's open_form opens (Pepper-first 8A3); once saved, its own
// drawer opens for the rest. Words: components/purchasing/itemWords.js. API:
// routes/suppliers.js.

import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronRight, Plus, Search, Truck, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { Btn, Chip, Drawer, EmptyPage, ErrorNote, IconBtn, PageHeader, Pick, ViewOnly, inputCls } from '@/components/kit'
import { usePurchasingMeta, useSuppliers } from '@/components/purchasing/shared'
import { Spinner } from '@/components/purchasing/items/parts'
import { SupplierDrawer } from '@/components/purchasing/items/SupplierDrawer'
import { PlainForm } from '@/components/forms/PlainForm'
import { cantReach, deliverySays, supplierLine, suppliersSays } from '@/components/purchasing/itemWords'

const WHICH = { on: s => s.is_active, off: s => !s.is_active, all: () => true }

function Suppliers() {
  const perm = usePermission('purchasing_setup')
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [which, setWhich] = useState('on')
  const openId = params.get('supplier')
  const setOpenId = id => setParams(id ? { supplier: id } : {}, { replace: true })
  const { data: meta } = usePurchasingMeta()
  const { data: suppliers, isLoading, error } = useSuppliers()
  const canEdit = !!meta?.can_setup

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (suppliers || []).filter(s => WHICH[which](s) && (!q || s.name.toLowerCase().includes(q)
      || (s.email || '').toLowerCase().includes(q) || (s.contact_name || '').toLowerCase().includes(q)))
  }, [suppliers, search, which])
  const off = (suppliers || []).filter(WHICH.off).length
  const nothing = !!suppliers && !suppliers.length
  const add = canEdit && <Btn kind="main" onClick={() => setOpenId('new')} data-testid="supplier-new"><Plus className="w-4 h-4" />New supplier</Btn>

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Suppliers" says={suppliersSays(suppliers) || ' '}>
        <ViewOnly perm={perm} />
        {!nothing && add}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <ErrorNote error={error} />
          {isLoading && <Spinner />}
          {nothing && <EmptyPage icon={Truck} title="No suppliers yet" text="Add the companies you buy from. What each one sells, and for how much, comes after on Items and prices.">{add}</EmptyPage>}
          {suppliers?.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[16rem]">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find by name, contact or email" aria-label="Find a supplier"
                    className={cn(inputCls, 'pl-9 pr-12 [&::-webkit-search-cancel-button]:hidden')} />
                  {search && <IconBtn icon={X} label="Clear" onClick={() => setSearch('')} className="absolute right-0 top-1/2 -translate-y-1/2" />}
                </div>
                {(off > 0 || which !== 'on') && (
                  <Pick value={which} onChange={setWhich} label="Which suppliers"
                    options={[{ value: 'on', label: 'In use (' + (suppliers.length - off) + ')' }, { value: 'off', label: 'Switched off (' + off + ')' }, { value: 'all', label: 'All suppliers (' + suppliers.length + ')' }]} />
                )}
              </div>
              {rows.length ? (
                <ul className="rounded-xl border divide-y overflow-hidden bg-background" data-testid="supplier-list">
                  {rows.map(s => <li key={s.id}><SupplierRow s={s} onOpen={() => setOpenId(s.id)} /></li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground py-4">No supplier matches.</p>}
            </>
          )}
        </div>
      </div>
      {openId === 'new' && (
        <Drawer title="New supplier" subtitle="Its delivery days and what it sells come next." onClose={() => setOpenId(null)}>
          <PlainForm formKey="supplier" onSaved={row => (row?.id ? setOpenId(row.id) : setOpenId(null))} onCancel={() => setOpenId(null)} />
        </Drawer>
      )}
      {openId && openId !== 'new' && <SupplierDrawer key={openId} id={openId} canEdit={canEdit} onClose={() => setOpenId(null)} />}
    </div>
  )
}

export default inRole('purchasing_setup', 'Suppliers', Suppliers)

function SupplierRow({ s, onOpen }) {
  return (
    // kit-ok: a whole row that opens a supplier
    <button type="button" onClick={onOpen} data-testid="supplier-row" className="w-full text-left px-4 py-3 min-h-[72px] flex items-center gap-3 hover:bg-muted touch-manipulation">
      <span className="flex-1 min-w-0 space-y-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-base font-semibold break-words">{s.name}</span>
          {!s.is_active && <Chip>Switched off</Chip>}
          {cantReach(s) && <Chip tone="due">No email address</Chip>}
        </span>
        <span className="block text-sm">{deliverySays(s)}</span>
        <span className="block text-[13px] text-muted-foreground break-words">{supplierLine(s)}</span>
      </span>
      <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
    </button>
  )
}
