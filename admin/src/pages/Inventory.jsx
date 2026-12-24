// src/pages/Inventory.jsx
//
// Items and prices (/inventory, purchasing_setup; Inventory until 23 Dec 2026):
// everything the business buys, each item with any number of supplier prices
// ("quotes" in the code: a pack size and a price per pack). An item has no price
// of its own; what it costs comes from its quotes. Which quote is ordered: a
// venue's choice, else the group's choice, else the cheapest per kg / litre /
// each (chooseQuote() in shared/procurement.js, same as the API).
//
// The page is a table to compare in (ItemTable), a row for each supplier an item
// comes from, with one search and three lists to narrow it. An item opens beside
// it (?item=<id>, or new; &part=about | units: ItemDrawer). The tools opened now
// and then are behind More (MoreWindow): a supplier's new prices by code, an
// import, the check, switching several off or on, categories. The parts are in
// components/purchasing/items/, the check, switch and price update windows in
// components/purchasing/catalogue.jsx, the words in itemWords.js.
//
// ?q= starts the search with those words (Pepper's link to an item: by its name,
// never its id). ?tab=stock, the address stock on hand had here, goes to /stock.
// API: routes/inventory.js.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { MoreHorizontal, Package, Plus, ScanLine, Search, Upload, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { Btn, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Pick, ViewOnly, btnCls, inputCls } from '@/components/kit'
import { useCategories, usePurchasingMeta, useSuppliers } from '@/components/purchasing/shared'
import { CatalogueCheckModal, PriceUpdateModal, SwitchItemsModal } from '@/components/purchasing/catalogue'
import { CategoriesModal } from '@/components/purchasing/items/Categories'
import { ImportModal } from '@/components/purchasing/items/ImportModal'
import { ItemDrawer } from '@/components/purchasing/items/ItemDrawer'
import { ItemTable } from '@/components/purchasing/items/ItemTable'
import { MoreWindow } from '@/components/purchasing/items/MoreWindow'
import { Spinner } from '@/components/purchasing/items/parts'
import { canScan, scanBarcode } from '@/lib/officeApp'
import { WHICH, count, itemsSays, whichChoices } from '@/components/purchasing/itemWords'

/** Its name, own code or barcode, or a supplier's code, product name or barcode for it. */
function matches(i, q) {
  if (!q) return true
  const scan = q.replace(/\s+/g, '')
  return i.name.toLowerCase().includes(q) || (i.code || '').toLowerCase().includes(q) || i.barcode === scan
    || i.quotes.some(x => (x.supplier_code || '').toLowerCase().includes(q) || (x.product_name || '').toLowerCase().includes(q) || x.barcode === scan)
}

function Inventory() {
  const api = useApi()
  const perm = usePermission('purchasing_setup')
  const [params, setParams] = useSearchParams()
  const asked = params.get('q')
  const [search, setSearch] = useState(asked || '')
  useEffect(() => { if (asked) setSearch(asked) }, [asked])
  const [categoryId, setCategoryId] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [which, setWhich] = useState('active')
  const [win, setWin] = useState(null)              // 'more', or the tool picked there
  // Choosing several items to switch off or on at once.
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState(() => new Set())
  const [switching, setSwitching] = useState(null)
  const [switched, setSwitched] = useState(null)
  const openId = params.get('item')
  const setOpenId = id => setParams(id ? { item: id } : {}, { replace: true })

  const { data: meta } = usePurchasingMeta()
  const { data: items, isLoading, error } = useQuery({ queryKey: ['inv-items'], queryFn: () => api.get('/inventory/items') })
  const { data: categories = [] } = useCategories()
  const { data: suppliers = [] } = useSuppliers()
  const canEdit = !!meta?.can_setup

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (items || []).filter(i => WHICH[which](i) && matches(i, q)
      && (categoryId === 'none' ? !i.category_id : !categoryId || i.category_id === categoryId)
      && (!supplierId || i.quotes.some(x => x.supplier_id === supplierId)))
  }, [items, search, categoryId, supplierId, which])

  const toggle = id => setPicked(p => {
    const next = new Set(p)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()) }
  const allShown = rows.length > 0 && rows.every(i => picked.has(i.id))
  const narrowed = !!(search.trim() || categoryId || supplierId || which !== 'active')
  const pickTool = key => {
    setSwitched(null)
    if (key === 'select') { setWin(null); setSelecting(true) } else setWin(key)
  }

  // A tool opened from More has nothing to give the keyboard back to (that window is gone): it goes to More.
  const moreBtn = useRef(null)
  const was = useRef(win)
  useEffect(() => {
    if (was.current && !win && document.activeElement === document.body) moreBtn.current?.focus({ preventScroll: true })
    was.current = win
  }, [win])

  if (params.get('tab') === 'stock') return <Navigate to="/stock" replace />
  const nothing = !!items && !items.length
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Items and prices" says={itemsSays(items) || ' '}>
        <ViewOnly perm={perm} />
        <Btn ref={moreBtn} onClick={() => setWin('more')} data-testid="inv-more"><MoreHorizontal className="w-4 h-4" />More</Btn>
        {canEdit && !nothing && <Btn kind="main" onClick={() => setOpenId('new')} data-testid="inv-new"><Plus className="w-4 h-4" />New item</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-6xl space-y-4">
          <ErrorNote error={error} />
          {isLoading && <Spinner />}
          {nothing && (
            <EmptyPage icon={Package} title="No items yet"
              text={suppliers.length ? 'Add what you buy, then who sells it, in what pack and for how much. Or bring in a whole price list from a spreadsheet.'
                : 'An item is something you buy. Add who you buy from first, or bring in a whole price list from a spreadsheet: it adds the suppliers too.'}>
              {canEdit && (suppliers.length
                ? <Btn kind="main" onClick={() => setOpenId('new')}><Plus className="w-4 h-4" />New item</Btn>
                : <Link to="/suppliers?supplier=new" className={btnCls('main')}><Plus className="w-4 h-4" />Add a supplier</Link>)}
              {canEdit && <Btn onClick={() => setWin('import')}><Upload className="w-4 h-4" />Import from a spreadsheet</Btn>}
            </EmptyPage>
          )}
          {items?.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[16rem]">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find by name, code or barcode" aria-label="Find an item"
                    className={cn(inputCls, 'pl-9 pr-12 [&::-webkit-search-cancel-button]:hidden')} data-testid="inv-search" />
                  {search && <IconBtn icon={X} label="Clear" onClick={() => setSearch('')} className="absolute right-0 top-1/2 -translate-y-1/2" />}
                </div>
                {/* In the Macaroonie Office app: the camera reads a barcode into the search. */}
                {canScan() && (
                  <IconBtn icon={ScanLine} label="Scan a barcode" className="border bg-background" data-testid="inv-scan"
                    onClick={async () => { const code = await scanBarcode().catch(() => null); if (code) setSearch(code) }} />
                )}
                <Pick value={which} onChange={setWhich} label="Which items" options={whichChoices(items, which)} data-testid="inv-which" />
                <Pick value={categoryId} onChange={setCategoryId} label="Category"
                  options={[{ value: '', label: 'Every category' }, ...categories.map(c => ({ value: c.id, label: c.name })), { value: 'none', label: 'No category' }]} />
                <Pick value={supplierId} onChange={setSupplierId} label="Supplier"
                  options={[{ value: '', label: 'Every supplier' }, ...suppliers.map(s => ({ value: s.id, label: s.name }))]} />
              </div>
              {switched && <Note tone="done" testid="inv-switched">{switched}</Note>}
              {selecting && <Note tone="info">Tap the items to pick them, then switch them off or on at the bottom.</Note>}
              {rows.length ? <ItemTable rows={rows} onOpen={selecting ? toggle : setOpenId} picked={selecting ? picked : null} /> : (
                <div className="py-4 flex flex-wrap items-center gap-3" data-testid="inv-none">
                  <p className="text-sm text-muted-foreground">No item matches.</p>
                  {narrowed && <Btn onClick={() => { setSearch(''); setCategoryId(''); setSupplierId(''); setWhich('active') }}>Show every item in use</Btn>}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {selecting && (
        <div className="border-t bg-background px-4 sm:px-6 py-2 flex flex-wrap items-center gap-2 shrink-0" data-testid="inv-select-bar">
          <span className="text-sm font-semibold mr-auto" data-testid="inv-picked">{picked.size} picked</span>
          <Btn disabled={!rows.length} data-testid="inv-pick-all"
            onClick={() => setPicked(p => {
              const next = new Set(p)
              for (const i of rows) { if (allShown) next.delete(i.id); else next.add(i.id) }
              return next
            })}>
            {allShown ? 'Clear the ones shown' : 'Pick all ' + rows.length + ' shown'}
          </Btn>
          <Btn disabled={!picked.size} onClick={() => setSwitching(false)} data-testid="inv-switch-off">Switch off</Btn>
          <Btn disabled={!picked.size} onClick={() => setSwitching(true)} data-testid="inv-switch-on">Switch on</Btn>
          <Btn kind="quiet" onClick={stopSelecting} data-testid="inv-select-done">Done</Btn>
        </div>
      )}

      {openId && (
        <ItemDrawer key={openId} itemId={openId === 'new' ? null : openId} canEdit={canEdit}
          onCreated={id => setOpenId(id)} onClose={() => setOpenId(null)} onOpenItem={setOpenId} />
      )}
      {win === 'more' && <MoreWindow canEdit={canEdit} onPick={pickTool} onClose={() => setWin(null)} />}
      {win === 'import' && <ImportModal onClose={() => setWin(null)} />}
      {win === 'categories' && <CategoriesModal onClose={() => setWin(null)} />}
      {win === 'check' && <CatalogueCheckModal canEdit={canEdit} onOpenItem={setOpenId} onClose={() => setWin(null)} />}
      {win === 'prices' && <PriceUpdateModal suppliers={suppliers} onClose={() => setWin(null)} />}
      {switching !== null && (
        <SwitchItemsModal ids={[...picked]} named={(items || []).filter(i => picked.has(i.id)).map(i => i.name)} on={switching} onClose={() => setSwitching(null)}
          onDone={r => {
            setSwitched('Switched ' + count(r.updated, 'item') + ' ' + (switching ? 'on.' : 'off.'))
            setSwitching(null)
            stopSelecting()
          }} />
      )}
    </div>
  )
}

export default inRole('purchasing_setup', 'Items and prices', Inventory)
