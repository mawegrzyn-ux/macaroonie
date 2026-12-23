// src/pages/PosSetup.jsx
//
// Store tech (pos_setup module): one page per part, each its own link in the
// main menu's Store tech section (/pos/<key>, TABS below; /pos opens Tills).
// Per venue: tills and pairing, which till layout the tills use,
// revenue streams (with the order types each offers, and whether they take
// covers and use courses), which charges checks get (the matrix on Charges), printers and what
// prints where, the venue hub (linking, updates, Hub first), kitchen screens (stations, the kitchen flows, pairing),
// self-order kiosks, staff PINs, receipts and payments, the Cash Recon link.
// Company-wide: till layouts (the designer: /pos/layouts/:id), order types, discounts, charges (the list),
// order flows (prompts and things added by themselves; the designer: /pos/flows/:id), till roles and courses.
// The floor plan has its own page (/pos/floor). docs/POS.md.
//
// Designers have their own pages and menu entries (migration 241), no longer
// a part of another page: the kiosk designer (/pos/kiosk-designs, the designs;
// each edited at /pos/kiosk-designs/:id), the kitchen flow designer
// (/pos/kitchen-flow) and the receipt & ticket designer (/pos/print-designs;
// each design at /pos/print-designs/:id). Kiosks, Kitchen screens and Printing
// link to them.

import { useParams, useSearchParams, Navigate } from 'react-router-dom'
import {
  Loader2, MonitorSmartphone, Waypoints, ListOrdered, Printer, ReceiptText, CreditCard, CookingPot,
  TabletSmartphone, KeyRound, ShieldCheck, UtensilsCrossed, Receipt, ArrowRightLeft, RefreshCw, Server, BadgePercent, PanelsTopLeft, HandCoins, Workflow,
  Paintbrush, Route, ScrollText, Activity,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { PageHeader, usePosVenue, usePosSetup, ErrorNote } from '@/components/pos/shared'
import TillsSection from '@/components/pos/TillsSection'
import TillLayoutsSection from '@/components/pos/TillLayoutsSection'
import RevenueStreamsSection from '@/components/pos/RevenueStreamsSection'
import OrderTypesSection from '@/components/pos/OrderTypesSection'
import DiscountsSection from '@/components/pos/DiscountsSection'
import ChargesSection from '@/components/pos/ChargesSection'
import OrderFlowsSection from '@/components/pos/OrderFlowsSection'
import PrintersSection from '@/components/pos/PrintersSection'
import HubSection from '@/components/pos/HubSection'
import { TechBoardSection } from '@/components/pos/TechBoardSection'
import PrintingSection, { PrintDesignsSection } from '@/components/pos/PrintingSection'
import CardMachinesSection from '@/components/pos/CardMachinesSection'
import KitchenSection, { KitchenFlowSection } from '@/components/pos/KitchenSection'
import KiosksSection, { KioskDesignsSection } from '@/components/pos/KiosksSection'
import StaffSection from '@/components/pos/StaffSection'
import RolesSection from '@/components/pos/RolesSection'
import CoursesSection from '@/components/pos/CoursesSection'
import { ReceiptSettingsSection, ReconSection } from '@/components/pos/SettingsSection'
import { DeviceUpdatesSection } from '@/components/pos/DeviceUpdatesSection'
import { TechTab } from '@/components/pos/TechPage'

// The keys are the page addresses (/pos/tills ...): the main menu (ROUTE_CATALOG
// and DEFAULT_NAV_TREE, from the page records in shared/nav/<area>.js) links to each one.
export const TABS = [
  // readOnly: a page that only shows (no View-only notice, nothing greyed out).
  // own: the part draws its whole page itself, in a TechPage (components/pos/TechPage.jsx).
  { key: 'board', label: 'Device status', icon: Activity, readOnly: true, wide: true, render: p => <TechBoardSection {...p} /> },
  { key: 'tills', label: 'Tills', icon: MonitorSmartphone, render: p => <TillsSection {...p} /> },
  { key: 'layouts', label: 'Till layouts', icon: PanelsTopLeft, render: p => <TillLayoutsSection {...p} /> },
  { key: 'streams', label: 'Revenue streams', icon: Waypoints, render: p => <RevenueStreamsSection {...p} /> },
  { key: 'types', label: 'Order types', icon: ListOrdered, render: p => <OrderTypesSection {...p} /> },
  { key: 'discounts', label: 'Discounts', icon: BadgePercent, render: p => <DiscountsSection {...p} /> },
  { key: 'charges', label: 'Charges', icon: HandCoins, render: p => <ChargesSection {...p} /> },
  { key: 'flows', label: 'Order flows', icon: Workflow, render: p => <OrderFlowsSection {...p} /> },
  { key: 'hub', label: 'Venue hub', icon: Server, render: p => <HubSection {...p} /> },
  { key: 'printers', label: 'Printers', icon: Printer, render: p => <PrintersSection {...p} /> },
  { key: 'printing', label: 'What prints where', icon: ReceiptText, render: p => <PrintingSection {...p} /> },
  { key: 'print-designs', label: 'Receipt & ticket designer', icon: ScrollText, render: p => <PrintDesignsSection {...p} /> },
  { key: 'cards', label: 'Card machines', icon: CreditCard, render: p => <CardMachinesSection {...p} /> },
  { key: 'updates', label: 'Device updates', icon: RefreshCw, render: p => <DeviceUpdatesSection {...p} /> },
  { key: 'kitchen', label: 'Kitchen screens', icon: CookingPot, wide: true, render: p => <KitchenSection {...p} /> },
  { key: 'kitchen-flow', label: 'Kitchen flow designer', icon: Route, wide: true, render: p => <KitchenFlowSection {...p} /> },
  { key: 'kiosks', label: 'Kiosks', icon: TabletSmartphone, render: p => <KiosksSection {...p} /> },
  { key: 'kiosk-designs', label: 'Kiosk designer', icon: Paintbrush, render: p => <KioskDesignsSection {...p} /> },
  { key: 'staff', label: 'Till staff and PINs', icon: KeyRound, render: p => <StaffSection {...p} /> },
  { key: 'roles', label: 'Till roles', icon: ShieldCheck, render: p => <RolesSection {...p} /> },
  { key: 'courses', label: 'Courses', icon: UtensilsCrossed, render: p => <CoursesSection {...p} /> },
  { key: 'receipts', label: 'Receipts and payments', icon: Receipt, render: p => <ReceiptSettingsSection {...p} /> },
  { key: 'recon', label: 'Till to cash-up', icon: ArrowRightLeft, render: p => <ReconSection {...p} /> },
]

export default function PosSetup() {
  const { tab: key } = useParams()
  const [params] = useSearchParams()
  const tab = TABS.find(t => t.key === key)
  const { venues, venueId, isLoading: venuesLoading } = usePosVenue()
  const { data: setup, isLoading, error } = usePosSetup(tab ? venueId : null)
  const { canManage } = usePermission('pos_setup')

  // /pos, an old /pos?tab=... link (store opening follow-ups keep them) or a
  // part that doesn't exist: open the right page.
  if (!tab) {
    const old = TABS.find(t => t.key === params.get('tab'))
    return <Navigate to={'/pos/' + (old || TABS[0]).key} replace />
  }

  if (tab.own && setup) return <TechTab.Provider value={tab}>{tab.render({ venueId, setup, canManage })}</TechTab.Provider>
  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader icon={tab.icon} title={tab.label}>
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        <div className={cn('mx-auto p-4 space-y-4', tab.wide ? 'max-w-6xl' : 'max-w-3xl')}>
          {!venuesLoading && !venues.length && <p className="text-sm text-muted-foreground">Add a venue first.</p>}
          <ErrorNote error={error} />
          {(isLoading || venuesLoading) && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
          {setup && !canManage && !tab.readOnly && <ReadOnlyNotice what="the store tech setup" />}
          {setup && (
            <ReadOnlyFieldset disabled={!canManage && !tab.readOnly} className="space-y-4">
              {tab.render({ venueId, setup, canManage })}
            </ReadOnlyFieldset>
          )}
        </div>
      </div>
    </div>
  )
}
