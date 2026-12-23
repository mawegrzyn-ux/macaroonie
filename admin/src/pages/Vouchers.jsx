// src/pages/Vouchers.jsx
//
// Gift vouchers (/vouchers; gift vouchers step V1, migration 327;
// docs/VOUCHERS.md). Tabs in the address (?tab=): Vouchers (the record of
// every voucher, step V2; ?voucher=<id> opens one in a drawer), Designs
// (what is sold; ?design=<id> opens one, whose The card opens the card
// designer, pages/VoucherDesigner.jsx, step V3), Printed cards (batches of
// cards to print, step V4; ?batch=<id> opens one, and one of its cards opens
// in the voucher drawer on that tab), Sales (website and office purchases,
// step W1; ?sale=<id> opens one, its vouchers open in the drawer on that tab,
// and an owner or admin refunds a website sale there; from the W1 review
// fixes a voucher's drawer opens its sale, Open its sale) and Settings.
// Closing a design (its Designs button, Discard changes, Delete) keeps
// tab=designs, so it lands on the Designs list, also when the design was
// reached back from the designer.
//
// Module vouchers: View sees everything here, Use also sends a voucher again
// (V5), Manage changes it, and an owner or admin with Manage also issues
// from the office, adjusts, holds, cancels and forgets (the API's gates are
// the real check). The rules are shared/vouchers.js; the API is
// routes/vouchers.js.
//
// The open design editor and the Settings tab say when they have changes not
// saved (onDirty); a tab button then asks "Open <tab> without saving?"
// before it closes them, as the editor's own Back button does. One question
// at a time: a tab's question closes the editor's (tabAsking), and the
// editor's Back closes the tab's (onAsk). A reload or closing the browser tab
// asks too (beforeunload), and so do the sidebar and the search, which read
// the same listener (components/layout/leaveGuard.jsx). The browser's Back
// leaves without asking (no router blocker in the app).

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Ticket, Loader2, Settings2, LayoutGrid, Wallet, Layers, Receipt } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { PageHeader, ErrorNote } from '@/components/staff/shared'
import VouchersTab from '@/components/vouchers/VouchersTab'
import VoucherDrawer from '@/components/vouchers/VoucherDrawer'
import DesignsTab from '@/components/vouchers/DesignsTab'
import DesignEditor from '@/components/vouchers/DesignEditor'
import SettingsTab from '@/components/vouchers/SettingsTab'
import BatchesTab from '@/components/vouchers/BatchesTab'
import SalesTab from '@/components/vouchers/SalesTab'
import { Note, StatusChip, btn } from '@/components/vouchers/parts'

const TABS = [
  { value: 'vouchers', label: 'Vouchers', icon: Wallet },
  { value: 'sales', label: 'Sales', icon: Receipt },
  { value: 'designs', label: 'Designs', icon: LayoutGrid },
  { value: 'batches', label: 'Printed cards', icon: Layers },
  { value: 'settings', label: 'Settings', icon: Settings2 },
]
/** What each tab's View only bar says the role can see (ReadOnlyNotice): every tab names its own. */
const TAB_WORDS = { vouchers: 'gift vouchers', sales: 'the sales', designs: 'the designs', batches: 'the printed cards', settings: 'these settings' }

export default function Vouchers() {
  const api = useApi()
  const perm = usePermission('vouchers')
  const [params, setParams] = useSearchParams()
  // ?design=<id> opens the Designs tab with it; no tab is Vouchers.
  const asked = TABS.some(t => t.value === params.get('tab')) ? params.get('tab') : null
  const tab = asked || (params.get('design') ? 'designs' : 'vouchers')
  const designId = tab === 'designs' ? params.get('design') : null
  // A voucher opens in its drawer on the Vouchers tab, on Printed cards from a
  // batch's cards, or on Sales from a sale's vouchers.
  const voucherId = tab === 'vouchers' || tab === 'batches' || tab === 'sales' ? params.get('voucher') : null
  const batchId = tab === 'batches' ? params.get('batch') : null
  const saleId = tab === 'sales' ? params.get('sale') : null
  const setTab = t => setParams(p => {
    const n = new URLSearchParams(p)
    n.delete('design')
    n.delete('voucher')
    n.delete('batch')
    n.delete('sale')
    if (t === 'vouchers') n.delete('tab'); else n.set('tab', t)
    return n
  })
  const openDesign = id => setParams(p => { const n = new URLSearchParams(p); n.set('tab', 'designs'); n.set('design', id); return n })
  // Back to the Designs list: tab=designs, or a design reached from the card
  // designer (whose address had none) would close onto the Vouchers tab.
  const closeDesign = () => setParams(p => { const n = new URLSearchParams(p); n.delete('design'); n.set('tab', 'designs'); return n })
  const openVoucher = id => setParams(p => { const n = new URLSearchParams(p); n.delete('tab'); n.set('voucher', id); return n })
  const closeVoucher = () => setParams(p => { const n = new URLSearchParams(p); n.delete('voucher'); return n })
  const openBatch = id => setParams(p => { const n = new URLSearchParams(p); n.set('tab', 'batches'); n.set('batch', id); return n })
  const closeBatch = () => setParams(p => { const n = new URLSearchParams(p); n.delete('batch'); n.delete('voucher'); return n })
  const openCard = id => setParams(p => { const n = new URLSearchParams(p); n.set('voucher', id); return n })
  const openSale = id => setParams(p => { const n = new URLSearchParams(p); n.set('tab', 'sales'); n.set('sale', id); return n })
  const closeSale = () => setParams(p => { const n = new URLSearchParams(p); n.delete('sale'); n.delete('voucher'); return n })
  // From the voucher drawer (W1 review fixes): its sale on the Sales tab, the drawer closed.
  const saleOfVoucher = id => setParams(p => {
    const n = new URLSearchParams(p)
    n.delete('voucher')
    n.delete('batch')
    n.delete('design')
    n.set('tab', 'sales')
    n.set('sale', id)
    return n
  })
  // Changes not saved in the open editor or the Settings tab, and the tab a
  // tap is waiting to open until the person says what to do with them.
  const [dirty, setDirty] = useState(false)
  const [pendingTab, setPendingTab] = useState(null)
  const goTab = t => {
    if (t === tab && !designId && !voucherId && !batchId && !saleId) return
    if (dirty) setPendingTab(t)
    else setTab(t)
  }
  const discard = () => { const t = pendingTab; setPendingTab(null); setDirty(false); setTab(t) }
  // Saved meanwhile: nothing left to ask about.
  useEffect(() => { if (!dirty) setPendingTab(null) }, [dirty])
  // A reload or a closed browser tab asks too, as in the card designer.
  useEffect(() => {
    if (!dirty) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const settings = useQuery({ queryKey: ['vouchers', 'settings'], queryFn: () => api.get('/vouchers/settings'), enabled: perm.canView })
  const designs = useQuery({ queryKey: ['vouchers', 'designs'], queryFn: () => api.get('/vouchers/designs'), enabled: perm.canView })
  const catalog = useQuery({ queryKey: ['vouchers', 'catalog'], queryFn: () => api.get('/vouchers/catalog'), enabled: perm.canView, staleTime: 60_000 })

  const loading = !perm.loaded || (perm.canView && (settings.isLoading || designs.isLoading))
  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="vouchers-page">
      <PageHeader icon={Ticket} title="Gift vouchers">
        {settings.data && (settings.data.enabled
          ? <StatusChip tone="green" testId="vch-status">On</StatusChip>
          : <StatusChip testId="vch-status">Off</StatusChip>)}
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-4 space-y-4">
          {loading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto my-10" /> : !perm.canView ? (
            <p className="text-sm text-muted-foreground" data-testid="vch-no-access">Your role can&apos;t see gift vouchers: it needs Gift vouchers view.</p>
          ) : (
            <>
              <div className="overflow-x-auto -mx-1 px-1">
                <div className="inline-flex rounded-lg border overflow-hidden bg-background" role="tablist" aria-label="Gift vouchers">
                  {TABS.map(t => (
                    <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => goTab(t.value)}
                      data-testid={'vch-tab-' + t.value}
                      className={cn('h-12 px-4 text-sm font-medium touch-manipulation inline-flex items-center gap-2 whitespace-nowrap',
                        tab === t.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>
                      <t.icon className="w-4 h-4" /> {t.label}
                    </button>
                  ))}
                </div>
              </div>
              {pendingTab && (
                <Note testId="vch-tab-leave">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="flex-1 min-w-0">Open {TABS.find(t => t.value === pendingTab)?.label} without saving? Your changes here aren&apos;t saved yet.</span>
                    <button type="button" className={btn} onClick={discard} data-testid="vch-tab-discard">Discard changes</button>
                    <button type="button" className={btn} onClick={() => setPendingTab(null)} data-testid="vch-tab-keep">Keep editing</button>
                  </span>
                </Note>
              )}
              {/* View only for View; Use sends a voucher again from the Vouchers tab (V5), so only the other tabs are View only for it. */}
              {!(tab === 'vouchers' ? perm.canUse : perm.canManage) && (
                <ReadOnlyNotice what={TAB_WORDS[tab] || 'these settings'} />
              )}
              <ErrorNote error={settings.error || designs.error} />
              {settings.data && !settings.data.enabled && tab !== 'settings' && !designId && (
                <Note tone="blue" testId="vch-off-note">
                  Gift vouchers are off: nothing reaches guests yet. Set up what you sell in Designs, then switch them on in{' '}
                  <button type="button" className="underline font-medium touch-manipulation" onClick={() => goTab('settings')}>Settings</button>.
                </Note>
              )}
              {tab === 'vouchers' && (
                <VouchersTab designs={designs.data} settings={settings.data} canManage={perm.canManage}
                  isOwnerOrAdmin={perm.isOwnerOrAdmin} onOpen={openVoucher} />
              )}
              {tab === 'batches' && (
                <BatchesTab designs={designs.data} canManage={perm.canManage} isOwnerOrAdmin={perm.isOwnerOrAdmin}
                  batchId={batchId} onOpen={openBatch} onBack={closeBatch} onOpenVoucher={openCard} />
              )}
              {tab === 'sales' && (
                <SalesTab designs={designs.data} canManage={perm.canManage} isOwnerOrAdmin={perm.isOwnerOrAdmin}
                  saleId={saleId} onOpen={openSale} onBack={closeSale} onOpenVoucher={openCard} />
              )}
              {(tab === 'vouchers' || tab === 'batches' || tab === 'sales') && voucherId && (
                <VoucherDrawer key={voucherId} id={voucherId} catalog={catalog.data} canManage={perm.canManage} canUse={perm.canUse}
                  isOwnerOrAdmin={perm.isOwnerOrAdmin} onClose={closeVoucher} onOpenSale={saleOfVoucher} saleOpen={saleId} />
              )}
              {tab === 'designs' && !designId && designs.data && (
                <DesignsTab designs={designs.data} canManage={perm.canManage} onOpen={openDesign} />
              )}
              {tab === 'designs' && designId && (
                <DesignEditor key={designId} id={designId} catalog={catalog.data} canManage={perm.canManage} onBack={closeDesign} onOpen={openDesign} onDirty={setDirty}
                  tabAsking={!!pendingTab} onAsk={() => setPendingTab(null)} />
              )}
              {tab === 'settings' && settings.data && <SettingsTab data={settings.data} canManage={perm.canManage} onDirty={setDirty} />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
