// src/pages/Vouchers.jsx
//
// Gift vouchers (/vouchers; gift vouchers step V1, migration 327;
// docs/VOUCHERS.md). Tabs in the address (?tab=): Vouchers (find one, and
// the record of every voucher, step V2; ?voucher=<id> opens one in a
// drawer), Sales (website and office purchases, step W1; ?sale=<id> opens
// one, its vouchers open in the drawer on that tab, and an owner or admin
// refunds a website sale there; from the W1 review fixes a voucher's drawer
// opens its sale, Open its sale), Designs (what is sold; ?design=<id> opens
// one, whose The card opens the card designer, pages/VoucherDesigner.jsx,
// step V3), Printed cards (batches of cards to print, step V4; ?batch=<id>
// opens one, and one of its cards opens in the voucher drawer on that tab)
// and Settings. Closing a design (its All designs button, Delete) keeps
// tab=designs, so it lands on the Designs list, also when the design was
// reached back from the designer.
//
// Module vouchers: View sees everything here, Use also sends a voucher again
// (V5), Manage changes it, and an owner or admin with Manage also issues
// from the office, adjusts, holds, cancels and forgets (the API's gates are
// the real check). The rules are shared/vouchers.js; the API is
// routes/vouchers.js; the page's words are components/vouchers/voucherWords.js.
//
// The open design editor and the Settings tab hold changes not saved until
// their Save (the kit's SaveRow says so to the office's leave guard); a tab
// and the editor's own way back go through the same question the menu asks
// (useLeaveQuestion()). The browser's Back leaves without asking (no router
// blocker in the app).

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, Chip, ErrorNote, Note, PageHeader, Tabs, ViewOnly } from '@/components/kit'
import VouchersTab from '@/components/vouchers/VouchersTab'
import VoucherDrawer from '@/components/vouchers/VoucherDrawer'
import IssueModal from '@/components/vouchers/IssueModal'
import DesignsTab from '@/components/vouchers/DesignsTab'
import DesignEditor from '@/components/vouchers/DesignEditor'
import SettingsTab from '@/components/vouchers/SettingsTab'
import BatchesTab from '@/components/vouchers/BatchesTab'
import SalesTab from '@/components/vouchers/SalesTab'
import { Spinner } from '@/components/vouchers/parts'
import { vouchersSentence } from '@/components/vouchers/voucherWords'

const TABS = [
  { key: 'vouchers', label: 'Vouchers' },
  { key: 'sales', label: 'Sales' },
  { key: 'designs', label: 'Designs' },
  { key: 'batches', label: 'Printed cards' },
  { key: 'settings', label: 'Settings' },
]

function Vouchers() {
  const api = useApi()
  const leave = useLeaveQuestion()
  const perm = usePermission('vouchers')
  const [params, setParams] = useSearchParams()
  const [issuing, setIssuing] = useState(false)
  const [issued, setIssued] = useState(0)
  // ?design=<id> opens the Designs tab with it; no tab is Vouchers.
  const asked = TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : null
  const tab = asked || (params.get('design') ? 'designs' : 'vouchers')
  const designId = tab === 'designs' ? params.get('design') : null
  // A voucher opens in its drawer on the Vouchers tab, on Printed cards from a
  // batch's cards, or on Sales from a sale's vouchers.
  const voucherId = tab === 'vouchers' || tab === 'batches' || tab === 'sales' ? params.get('voucher') : null
  const batchId = tab === 'batches' ? params.get('batch') : null
  const saleId = tab === 'sales' ? params.get('sale') : null
  const go = change => setParams(p => { const n = new URLSearchParams(p); change(n); return n })
  const setTab = t => leave(() => go(n => {
    for (const k of ['design', 'voucher', 'batch', 'sale', 'expiring']) n.delete(k)
    if (t === 'vouchers') n.delete('tab'); else n.set('tab', t)
  }))
  const openDesign = id => go(n => { n.set('tab', 'designs'); n.set('design', id) })
  // Back to the Designs list: tab=designs, or a design reached from the card
  // designer (whose address had none) would close onto the Vouchers tab.
  const closeDesign = () => go(n => { n.delete('design'); n.set('tab', 'designs') })
  const openVoucher = id => go(n => { n.delete('tab'); n.set('voucher', id) })
  const closeVoucher = () => go(n => n.delete('voucher'))
  const openBatch = id => go(n => { n.set('tab', 'batches'); n.set('batch', id) })
  const closeBatch = () => go(n => { n.delete('batch'); n.delete('voucher') })
  const openCard = id => go(n => n.set('voucher', id))
  const openSale = id => go(n => { n.set('tab', 'sales'); n.set('sale', id) })
  const closeSale = () => go(n => { n.delete('sale'); n.delete('voucher') })
  // From the voucher drawer (W1 review fixes): its sale on the Sales tab, the drawer closed.
  const saleOfVoucher = id => go(n => { n.delete('voucher'); n.delete('batch'); n.delete('design'); n.set('tab', 'sales'); n.set('sale', id) })

  const settings = useQuery({ queryKey: ['vouchers', 'settings'], queryFn: () => api.get('/vouchers/settings') })
  const designs = useQuery({ queryKey: ['vouchers', 'designs'], queryFn: () => api.get('/vouchers/designs') })
  const totals = useQuery({ queryKey: ['vouchers', 'summary'], queryFn: () => api.get('/vouchers/summary') })
  const catalog = useQuery({ queryKey: ['vouchers', 'catalog'], queryFn: () => api.get('/vouchers/catalog'), staleTime: 60_000 })

  const { canManage, canUse, isOwnerOrAdmin } = perm
  const on = settings.data?.enabled
  const canIssue = canManage && isOwnerOrAdmin
  const says = settings.data && totals.data ? vouchersSentence(totals.data, on) : ' '
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="vouchers-page">
      <PageHeader title="Gift vouchers" says={says}>
        {/* Use sends a voucher again from the Vouchers tab (V5), so only the other tabs are View only for it. */}
        <ViewOnly perm={perm} level={tab === 'vouchers' ? 'canUse' : 'canManage'} />
        {settings.data && <Chip tone={on ? 'done' : 'plain'} testid="vch-status">{on ? 'Switched on' : 'Switched off'}</Chip>}
        {canIssue && tab === 'vouchers' && designs.data && <Btn onClick={() => setIssuing(true)} data-testid="vch-issue-open"><Plus className="w-4 h-4" /> Sell a voucher</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <Tabs value={tab} tabs={TABS} onChange={setTab} label="Gift vouchers" testid="vch-tabs" />
          <ErrorNote error={settings.error || designs.error} />
          {settings.isLoading || designs.isLoading ? <Spinner /> : (
            <>
              {settings.data && !on && tab !== 'settings' && !designId && (
                <Note tone="info" testid="vch-off-note" className="flex flex-wrap items-center gap-3">
                  <span className="flex-1 min-w-[14rem]">Gift vouchers are off: nothing reaches guests yet. Say what you sell in Designs, then switch them on in Settings.</span>
                  <Btn onClick={() => setTab('settings')}>Open Settings</Btn>
                </Note>
              )}
              {tab === 'vouchers' && (
                <VouchersTab designs={designs.data} settings={settings.data} totals={totals} canIssue={canIssue} issued={issued}
                  onIssue={() => setIssuing(true)} onSettings={() => setTab('settings')} onOpen={openVoucher} />
              )}
              {tab === 'batches' && (
                <BatchesTab designs={designs.data} canManage={canManage} isOwnerOrAdmin={isOwnerOrAdmin}
                  batchId={batchId} onOpen={openBatch} onBack={closeBatch} onOpenVoucher={openCard} />
              )}
              {tab === 'sales' && (
                <SalesTab designs={designs.data} canManage={canManage} isOwnerOrAdmin={isOwnerOrAdmin}
                  saleId={saleId} onOpen={openSale} onBack={closeSale} onOpenVoucher={openCard} />
              )}
              {tab === 'designs' && !designId && designs.data && (
                <DesignsTab designs={designs.data} canManage={canManage} onOpen={openDesign} />
              )}
              {tab === 'designs' && designId && (
                <DesignEditor key={designId} id={designId} catalog={catalog.data} canManage={canManage} onBack={closeDesign} onOpen={openDesign} />
              )}
              {tab === 'settings' && settings.data && <SettingsTab data={settings.data} canManage={canManage} />}
            </>
          )}
        </div>
      </div>
      {voucherId && (
        <VoucherDrawer key={voucherId} id={voucherId} catalog={catalog.data} canManage={canManage} canUse={canUse}
          isOwnerOrAdmin={isOwnerOrAdmin} onClose={closeVoucher} onOpenSale={saleOfVoucher} saleOpen={saleId} />
      )}
      {issuing && <IssueModal designs={designs.data || []} settings={settings.data} onClose={() => setIssuing(false)} onIssued={() => setIssued(n => n + 1)} />}
    </div>
  )
}

export default inRole('vouchers', 'Gift vouchers', Vouchers)
