// src/components/layout/AppShell.jsx
//
// The office's shell (docs/OFFICE_UI.md 5): the group's menu as a rail of
// labelled keys (Rail.jsx), the bar above every page with the venue, Find a
// page and Pepper (WhereBar.jsx), the page on its white sheet, and what every
// page shares: Pepper's drawer, the search window, Leave without saving?, the
// shared device's person.
import { useState, useEffect, useLayoutEffect, useMemo, useCallback } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useAuth0 } from '@auth0/auth0-react'
import { useQuery } from '@tanstack/react-query'
import PageErrorBoundary from '@/components/PageErrorBoundary'
import FromReport from '@/components/reports/FromReport'
import { AskContext, AskOverlay, isAskShortcut } from '@/components/layout/AskBar'
import { useLeaveGuardRoot, LeaveGuardProvider, goNow } from '@/components/layout/leaveGuard'
import { useApi, getSelectedTenant, setSelectedTenant } from '@/lib/api'
import { usePageUse } from '@/lib/usage'
import { offAtSignOut, backAtSignIn } from '@/lib/push'
import { PLATFORM_SECTION } from '@/components/layout/platformPages'
import TenantSwitcherModal from '@/components/TenantSwitcherModal'
import MobileSuggestModal from '@/components/MobileSuggestModal'
import MobileViewToggle from '@/components/MobileViewToggle'
import { SharedDeviceLayer } from '@/components/SharedDevice'
import AssistantDrawer from '@/components/ai/AssistantDrawer'
import { useAiStatus } from '@/components/ai/ChatView'
import { Btn, Note } from '@/components/kit'
import { applySiteTheme, useGroupLook } from '@/contexts/SettingsContext'
import Rail from './Rail'
import WhereBar from './WhereBar'
import { OfficeVenueProvider, PracticeEnds } from './venue'
import { useNewVersion } from '@/lib/newVersion'

export default function AppShell() {
  const { user, logout } = useAuth0()
  const location         = useLocation()
  const api              = useApi()

  // The menu, the group and what the person may do. The menu comes already
  // pruned to their role (api/src/routes/nav.js); nothing here adds to it but
  // the platform's own pages, for platform admins.
  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn:  () => api.get('/me'),
    staleTime: 120_000,
  })
  const availableTenants  = me?.available_tenants ?? []
  const currentTenant     = me?.current_tenant
  const canSwitchTenant   = availableTenants.length > 1 || (availableTenants.length > 0 && !currentTenant)

  useEffect(() => {
    if (me?.site_theme) applySiteTheme(me.site_theme)
  }, [me?.site_theme])
  useGroupLook(me)

  const [switcherOpen, setSwitcherOpen] = useState(false)

  // AI assistant drawer (migration 148): shown when the server has it set
  // up, the tenant has it on and this person has the ai_assistant module.
  const { data: aiStatus } = useAiStatus()
  const canAskAi = !!aiStatus?.can_chat
  const [aiOpen, setAiOpen] = useState(false)
  // A tablet that only wakes this page still gets new versions (lib/newVersion.js).
  useNewVersion(aiOpen)

  // The ask bar (Pepper-first step 2c, components/layout/AskBar.jsx): a
  // window opened by the bar's Find a page, Ctrl or Cmd+K, or / when no box
  // has the cursor. Its words go into Pepper's remembered chat in the drawer
  // (pepperAsk, AssistantDrawer's ask).
  const [barOpen, setBarOpen] = useState(false)
  const [pepperAsk, setPepperAsk] = useState(null)
  const openBar = useCallback(() => setBarOpen(true), [])
  // opts.files: chat files to send with the words; opts.fresh: in a new chat
  // (a capture opened from For review, migration 281).
  const askPepper = useCallback((words, opts = {}) => {
    setBarOpen(false)
    setPepperAsk({ text: words, id: Date.now(), files: opts.files || null, fresh: !!opts.fresh })
    setAiOpen(true)
  }, [])
  const ask = useMemo(() => ({ openBar, askPepper, canAskAi }), [openBar, askPepper, canAskAi])
  useEffect(() => {
    const onKey = e => { if (isAskShortcut(e)) { e.preventDefault(); openBar() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openBar])
  useEffect(() => { setBarOpen(false) }, [location.pathname])

  // The office's look (index.css, :root[data-office]) is on while the office
  // is on the page. On <html>, for the windows drawn straight into <body>.
  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-office', '')
    return () => document.documentElement.removeAttribute('data-office')
  }, [])
  // Leave without saving? for the menu's links, the search and another venue (leaveGuard.jsx).
  const leave = useLeaveGuardRoot()

  // The usage record (lib/usage.js): pages opened; the bar records its searches.
  usePageUse()

  // Another restaurant, and signing out: asked about here, before anything
  // changes, never by the browser once it has (goNow()).
  const askThenGo = go => { if (!leave.ask(() => goNow(go), { everything: true })) goNow(go) }
  function handleLogout() {
    // This browser's notices go off first (lib/push.js): a reminder's words would come up for whoever is next.
    const go = () => offAtSignOut(api, user?.sub).finally(() => goNow(() => {
      try { localStorage.removeItem('maca_auth0_org_hint') } catch {}
      logout({ logoutParams: { returnTo: window.location.origin } })
    }))
    if (!leave.ask(go, { everything: true })) go()
  }
  useEffect(() => { backAtSignIn(api, user?.sub).catch(() => {}) }, [api, user?.sub])
  function switchTenant(tenantId) {
    if (!tenantId) return
    setSwitcherOpen(false)
    askThenGo(() => { setSelectedTenant(tenantId); window.location.reload() })
  }

  const platform = useMemo(() => (me?.is_platform_admin ? [PLATFORM_SECTION] : []), [me?.is_platform_admin])

  return (
    <AskContext.Provider value={ask}>
    <LeaveGuardProvider value={leave.ask}>
    <OfficeVenueProvider tenantId={getSelectedTenant() ?? currentTenant?.id}>
    <div className="flex h-screen overflow-hidden bg-ground">
      <Rail me={me} extra={platform} user={user} onSwitch={canSwitchTenant ? () => setSwitcherOpen(true) : null} onSignOut={handleLogout} />
      <div className="flex-1 min-w-0 flex flex-col">
        <WhereBar onAskPepper={() => setAiOpen(true)} />
        <main className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden bg-page rounded-tl-[var(--tray)]">
          {/* A record a report opened: the way back to the report above its page. */}
          <FromReport />
          {me && !currentTenant && availableTenants.length > 0 && (
            <Note className="m-4 flex flex-wrap items-center gap-3" testid="shell-no-group">
              <span className="flex-1 min-w-[12rem]">No restaurant is chosen, so the pages are empty.</span>
              <Btn onClick={() => setSwitcherOpen(true)}>Choose a restaurant</Btn>
            </Note>
          )}
          <PageErrorBoundary key={location.pathname}>
            <PracticeEnds><Outlet /></PracticeEnds>
          </PageErrorBoundary>
        </main>
      </div>
      {switcherOpen && (
        <TenantSwitcherModal
          tenants={availableTenants}
          currentTenantId={currentTenant?.id}
          onPick={switchTenant}
          onClose={() => setSwitcherOpen(false)}
          title="Switch restaurant"
          subtitle="Pick which restaurant to work in."
        />
      )}
      <MobileSuggestModal />
      <MobileViewToggle target="mobile" />
      {/* A shared device: Who is this?, the person and Lock (migration 280). */}
      <SharedDeviceLayer />
      <AssistantDrawer open={aiOpen} onClose={() => setAiOpen(false)} ask={pepperAsk} onAsked={() => setPepperAsk(null)} />
      {barOpen && <AskOverlay onClose={() => setBarOpen(false)} />}
      {leave.question}
    </div>
    </OfficeVenueProvider>
    </LeaveGuardProvider>
    </AskContext.Provider>
  )
}
