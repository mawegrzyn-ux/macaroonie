// src/components/mobile/MobileShell.jsx
//
// Layout shell for the /mobile/* section — a phone-portrait-first area of
// the same admin SPA (same Auth0 session, same API, same deploy). It swaps
// the page's PWA manifest + icons to a distinct "Macaroonie Office" identity
// while any /mobile route is mounted, so "Add to Home Screen" installs a
// separate-looking app even though it's the same origin and bundle.
//
// New mobile-optimised modules register in mobile/registry.js and get a
// tile on the hub screen automatically — this shell + registry pair is the
// reusable piece, not a one-off page.

import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth0 } from '@auth0/auth0-react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, LayoutGrid } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePageUse } from '@/lib/usage'
import { backAtSignIn } from '@/lib/push'
import { useNewVersion } from '@/lib/newVersion'
import MobileMenu from '@/components/mobile/MobileMenu'
import { DueStrip } from '@/components/home/Reminders'
import { applySiteTheme, useGroupLook } from '@/contexts/SettingsContext'
import { MOBILE_MODULES } from '@/mobile/registry'
import { IS_OPS_HOST } from '@/lib/hosts'
import PageErrorBoundary from '@/components/PageErrorBoundary'
import { SharedDeviceLayer } from '@/components/SharedDevice'
import { PracticeEnds } from '@/components/layout/venue'
import { useSharedGoesToHub, useWidgetStart } from '@/lib/officeApp'

// Lets a mobile page (e.g. a full-page detail drilled into from a list —
// see MobileCashUp's day view) suppress this shell's own header when it
// needs to render a single unified header of its own (back arrow + a
// page-specific title/status/action + sign out) instead of stacking a
// second header underneath this one. The shell keeps rendering its own
// header by default; a page opts out only while it's actually mounted.
const HeaderVisibilityContext = createContext({ setHidden: () => {} })

export function useHideMobileHeader() {
  const { setHidden } = useContext(HeaderVisibilityContext)
  useEffect(() => {
    setHidden(true)
    return () => setHidden(false)
  }, [setHidden])
}

// The header's three-dot menu (shared device, this device, switch location,
// notices, sign out), for a page that hides the shell header and draws its own.
export { MobileMenu }

const MAIN_MANIFEST_HREF = '/manifest.webmanifest'
// On ops.<domain> the phone app has the whole origin, so its manifest's
// scope is / (lib/hosts.js); elsewhere it shares the origin with the admin.
const MOBILE_MANIFEST_HREF = IS_OPS_HOST ? '/ops.webmanifest' : '/mobile.webmanifest'
const MAIN_TOUCH_ICON = '/apple-touch-icon.png'
const MOBILE_TOUCH_ICON = '/mobile-apple-touch-icon.png'
const MAIN_THEME_COLOR = '#630812'
const MOBILE_THEME_COLOR = '#0f5c4f'

function useMobileManifest() {
  useEffect(() => {
    const manifestLink = document.querySelector('link[rel="manifest"]')
    const touchIconLink = document.querySelector('link[rel="apple-touch-icon"]')
    const themeMeta = document.querySelector('meta[name="theme-color"]')
    const titleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]')

    const prevManifest = manifestLink?.getAttribute('href') ?? MAIN_MANIFEST_HREF
    const prevTouchIcon = touchIconLink?.getAttribute('href') ?? MAIN_TOUCH_ICON
    const prevTheme = themeMeta?.getAttribute('content') ?? MAIN_THEME_COLOR
    const prevTitle = titleMeta?.getAttribute('content') ?? 'Macaroonie'

    manifestLink?.setAttribute('href', MOBILE_MANIFEST_HREF)
    touchIconLink?.setAttribute('href', MOBILE_TOUCH_ICON)
    themeMeta?.setAttribute('content', MOBILE_THEME_COLOR)
    titleMeta?.setAttribute('content', 'Macaroonie Office')

    return () => {
      manifestLink?.setAttribute('href', prevManifest)
      touchIconLink?.setAttribute('href', prevTouchIcon)
      themeMeta?.setAttribute('content', prevTheme)
      titleMeta?.setAttribute('content', prevTitle)
    }
  }, [])
}

export default function MobileShell() {
  useMobileManifest()
  // The usage record (lib/usage.js): the phone pages opened.
  usePageUse()

  const location = useLocation()
  const api = useApi()
  // The same person signed in again on this phone: their notices come here again (lib/push.js).
  const { user } = useAuth0()
  useEffect(() => { backAtSignIn(api, user?.sub).catch(() => {}) }, [api, user?.sub])

  // /mobile mounts under its own shell, never AppShell — so the site-accent
  // theme AppShell applies from GET /me has to be fetched here too, or the
  // H&S Dashboard widget headers (which use --site-accent) fall back to the
  // hardcoded default colour instead of the tenant's actual brand colour.
  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => api.get('/me'),
    staleTime: 120_000,
  })
  useEffect(() => {
    if (me?.site_theme) applySiteTheme(me.site_theme)
  }, [me?.site_theme])
  useGroupLook(me)

  const isHub = location.pathname === '/mobile' || location.pathname === '/mobile/'
  const activeModule = MOBILE_MODULES.find(m => location.pathname.startsWith(m.path))
  const title = isHub ? 'Office' : (activeModule?.label ?? 'Office')
  // A picture shared to the Office app while another phone page is open: the
  // hub takes it into Capture (MobileHub, lib/officeApp.jsx).
  const navigate = useNavigate()
  useSharedGoesToHub(isHub, () => navigate('/mobile'))
  // A tap on one of the app's home screen widgets: Pepper or Capture opens.
  useWidgetStart(!!me, navigate)
  // New versions, on a phone that only wakes the app (lib/newVersion.js).
  useNewVersion()

  // The group this phone works in, beside the title on every page; the
  // three-dot menu (MobileMenu) holds switch location and the rest.
  const tenant = me?.current_tenant

  const [headerHidden, setHeaderHidden] = useState(false)
  const headerVisibility = useMemo(() => ({ setHidden: setHeaderHidden }), [])

  return (
    <div
      className="flex flex-col bg-page text-foreground"
      style={{ height: '100dvh' }}
    >
      {!headerHidden && (
        <header
          className="shrink-0 flex items-center gap-1.5 border-b px-2 bg-background z-10"
          style={{ paddingTop: 'max(0.375rem, env(safe-area-inset-top))', paddingBottom: '0.375rem' }}
        >
          {isHub ? (
            <span className="w-12 h-12 flex items-center justify-center shrink-0">
              <span className="w-10 h-10 flex items-center justify-center rounded-lg bg-[#0f5c4f]/10 text-[#0f5c4f]">
                <LayoutGrid className="w-5 h-5" />
              </span>
            </span>
          ) : (
            <NavLink
              to="/mobile"
              className="w-12 h-12 flex items-center justify-center rounded-lg hover:bg-accent shrink-0 touch-manipulation"
              aria-label="Back to Office home"
            >
              <ArrowLeft className="w-5 h-5" />
            </NavLink>
          )}
          <div className="flex-1 min-w-0 flex items-baseline gap-2">
            <h1 className="shrink-0 max-w-[60%] text-base font-semibold truncate">{title}</h1>
            {tenant && (
              <span className="min-w-0 truncate text-sm font-medium text-[#0f5c4f]" data-testid="mobile-tenant-name">
                {tenant.name}
              </span>
            )}
          </div>
          <MobileMenu />
        </header>
      )}
      {/* A page that draws its own header is full-screen work: the strip waits until it is left. */}
      {!headerHidden && <DueStrip />}

      <main className="flex-1 overflow-y-auto overscroll-contain">
        <HeaderVisibilityContext.Provider value={headerVisibility}>
          <PageErrorBoundary key={location.pathname}>
            <PracticeEnds><Outlet /></PracticeEnds>
          </PageErrorBoundary>
        </HeaderVisibilityContext.Provider>
      </main>
      {/* A shared device: Who is this? (migration 280); the person and Lock are in the menu. */}
      <SharedDeviceLayer pill={false} />
    </div>
  )
}
