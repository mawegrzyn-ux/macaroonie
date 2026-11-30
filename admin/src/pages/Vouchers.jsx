// src/pages/Vouchers.jsx
//
// Gift vouchers (/vouchers; gift vouchers step V1, migration 327;
// docs/VOUCHERS.md). Tabs in the address (?tab=): Designs (what is sold;
// ?design=<id> opens one) and Settings. Later steps add the vouchers
// themselves (V2), the card designer (V3), printed card batches (V4) and
// sales.
//
// Module vouchers: View sees everything here, Manage changes it (the API's
// gates are the real check). The rules are shared/vouchers.js; the API is
// routes/vouchers.js.

import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Ticket, Loader2, Settings2, LayoutGrid } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { PageHeader, ErrorNote } from '@/components/staff/shared'
import DesignsTab from '@/components/vouchers/DesignsTab'
import DesignEditor from '@/components/vouchers/DesignEditor'
import SettingsTab from '@/components/vouchers/SettingsTab'
import { Note, StatusChip } from '@/components/vouchers/parts'

const TABS = [
  { value: 'designs', label: 'Designs', icon: LayoutGrid },
  { value: 'settings', label: 'Settings', icon: Settings2 },
]

export default function Vouchers() {
  const api = useApi()
  const perm = usePermission('vouchers')
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(t => t.value === params.get('tab')) ? params.get('tab') : 'designs'
  const designId = tab === 'designs' ? params.get('design') : null
  const setTab = t => setParams(p => {
    const n = new URLSearchParams(p)
    n.delete('design')
    if (t === 'designs') n.delete('tab'); else n.set('tab', t)
    return n
  })
  const openDesign = id => setParams(p => { const n = new URLSearchParams(p); n.delete('tab'); n.set('design', id); return n })
  const closeDesign = () => setParams(p => { const n = new URLSearchParams(p); n.delete('design'); return n })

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
                    <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)}
                      data-testid={'vch-tab-' + t.value}
                      className={cn('h-12 px-4 text-sm font-medium touch-manipulation inline-flex items-center gap-2 whitespace-nowrap',
                        tab === t.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>
                      <t.icon className="w-4 h-4" /> {t.label}
                    </button>
                  ))}
                </div>
              </div>
              {!perm.canManage && <ReadOnlyNotice what="gift vouchers" />}
              <ErrorNote error={settings.error || designs.error} />
              {settings.data && !settings.data.enabled && tab === 'designs' && !designId && (
                <Note tone="blue" testId="vch-off-note">
                  Gift vouchers are off: nothing reaches guests yet. Set up what you sell here, then switch them on in{' '}
                  <button type="button" className="underline font-medium touch-manipulation" onClick={() => setTab('settings')}>Settings</button>.
                </Note>
              )}
              {tab === 'designs' && !designId && designs.data && (
                <DesignsTab designs={designs.data} canManage={perm.canManage} onOpen={openDesign} />
              )}
              {tab === 'designs' && designId && (
                <DesignEditor key={designId} id={designId} catalog={catalog.data} canManage={perm.canManage} onBack={closeDesign} onOpen={openDesign} />
              )}
              {tab === 'settings' && settings.data && <SettingsTab data={settings.data} canManage={perm.canManage} />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
