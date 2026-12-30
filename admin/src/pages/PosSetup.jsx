// src/pages/PosSetup.jsx
//
// Store tech (pos_setup module): one page per part, each its own link in the
// main menu's Store tech section (/pos/<key>, TABS below; /pos opens Device status).
// Per venue: tills and linking them, which till layout the tills use,
// revenue streams (with the order types each offers, and whether they take
// covers and use courses), which charges checks get (the matrix on Charges), printers and what
// prints where, the venue hub (linking, updates, Hub first), kitchen screens (stations, the kitchen flows, linking),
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
import { Loader2 } from 'lucide-react'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ErrorNote, PageHeader } from '@/components/kit'
import { usePosVenue, usePosSetup } from '@/components/pos/shared'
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
import DisplaysSection, { DisplayDesignsSection } from '@/components/pos/DisplaysSection'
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
  // Each part draws its whole page itself, in a TechPage (components/pos/TechPage.jsx).
  { key: 'board', label: 'Device status', readOnly: true, wide: true, render: p => <TechBoardSection {...p} /> },
  { key: 'tills', label: 'Tills', render: p => <TillsSection {...p} /> },
  { key: 'layouts', label: 'Till layouts', render: p => <TillLayoutsSection {...p} /> },
  { key: 'streams', label: 'Revenue streams', render: p => <RevenueStreamsSection {...p} /> },
  { key: 'types', label: 'Order types', render: p => <OrderTypesSection {...p} /> },
  { key: 'discounts', label: 'Discounts', render: p => <DiscountsSection {...p} /> },
  { key: 'charges', label: 'Charges', render: p => <ChargesSection {...p} /> },
  { key: 'flows', label: 'Order flows', render: p => <OrderFlowsSection {...p} /> },
  { key: 'hub', label: 'Venue hub', render: p => <HubSection {...p} /> },
  { key: 'printers', label: 'Printers', render: p => <PrintersSection {...p} /> },
  { key: 'printing', label: 'What prints where', render: p => <PrintingSection {...p} /> },
  { key: 'print-designs', label: 'Receipt & ticket designer', render: p => <PrintDesignsSection {...p} /> },
  { key: 'cards', label: 'Card machines', render: p => <CardMachinesSection {...p} /> },
  { key: 'updates', label: 'Device updates', render: p => <DeviceUpdatesSection {...p} /> },
  { key: 'kitchen', label: 'Kitchen screens', wide: true, render: p => <KitchenSection {...p} /> },
  { key: 'kitchen-flow', label: 'Kitchen flow designer', wide: true, render: p => <KitchenFlowSection {...p} /> },
  { key: 'kiosks', label: 'Kiosks', render: p => <KiosksSection {...p} /> },
  { key: 'kiosk-designs', label: 'Kiosk designer', render: p => <KioskDesignsSection {...p} /> },
  { key: 'displays', label: 'Customer displays', render: p => <DisplaysSection {...p} /> },
  { key: 'display-designs', label: 'Customer display designer', render: p => <DisplayDesignsSection {...p} /> },
  { key: 'staff', label: 'Till staff and PINs', render: p => <StaffSection {...p} /> },
  { key: 'roles', label: 'Till roles', render: p => <RolesSection {...p} /> },
  { key: 'courses', label: 'Courses', render: p => <CoursesSection {...p} /> },
  { key: 'receipts', label: 'Receipts and payments', render: p => <ReceiptSettingsSection {...p} /> },
  { key: 'recon', label: 'Till to cash-up', render: p => <ReconSection {...p} /> },
]

// One part's page. The venue's setup is read once here; the part draws the rest.
function Part({ tab }) {
  const { venues, venueId, isLoading: venuesLoading } = usePosVenue()
  const { data: setup, isLoading, error } = usePosSetup(venueId)
  const { canManage } = usePermission('pos_setup')
  if (setup) return <TechTab.Provider value={tab}>{tab.render({ venueId, setup, canManage })}</TechTab.Provider>
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title={tab.label} />
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {!venuesLoading && !venues.length && <p className="text-sm text-muted-foreground">Add a venue first.</p>}
          <ErrorNote error={error} />
          {(isLoading || venuesLoading) && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
        </div>
      </div>
    </div>
  )
}
// Each says by its own name when Store tech isn't in the person's role.
const PAGES = Object.fromEntries(TABS.map(tab => [tab.key, inRole('pos_setup', tab.label, () => <Part tab={tab} />)]))

export default function PosSetup() {
  const { tab: key } = useParams()
  const [params] = useSearchParams()
  // /pos, an old /pos?tab=... link (store opening follow-ups keep them) or a
  // part that doesn't exist: open the right page.
  if (!Object.hasOwn(PAGES, key ?? '')) {
    const old = TABS.find(t => t.key === params.get('tab'))
    return <Navigate to={'/pos/' + (old || TABS[0]).key} replace />
  }
  const Page = PAGES[key]
  return <Page />
}
