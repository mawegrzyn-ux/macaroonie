// src/components/TenantGate.jsx
// After Auth0 identity login, pick a restaurant. The pick is stored in
// localStorage and sent as X-Tenant-Id — no second Auth0 login.
// A sign-in that needs renewing (shared/signIn.js) replaces the app with Your
// sign-in needs renewing and Sign in again (13 Dec 2026): lib/api.js has
// usually sent the person to sign in already, and shows this when its guard
// holds a second trip back.

import { useEffect, useRef, useState } from 'react'
import { useAuth0 } from '@auth0/auth0-react'
import { useQuery } from '@tanstack/react-query'
import { needsSignIn } from '@shared/signIn.js'
import { useApi, getSelectedTenant, setSelectedTenant, onSignInNeeded, renewSignIn } from '@/lib/api'
import TenantSwitcherModal from '@/components/TenantSwitcherModal'

// The organisation picked on Auth0's login screen wins once per login:
// the stored pick (the last restaurant used in this browser) would
// otherwise send another restaurant on every request. The key is the login
// session and its organisation, so a refreshed token doesn't count as a new
// login and switching in the sidebar afterwards sticks.
const LOGIN_ORG_KEY = 'maca_login_org'
const appliedLogin = () => { try { return localStorage.getItem(LOGIN_ORG_KEY) } catch { return null } }
const markLogin = key => { try { localStorage.setItem(LOGIN_ORG_KEY, key) } catch {} }

function Screen({ children }) {
  return (
    <div className="flex items-center justify-center min-h-screen bg-page px-4">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  )
}

export default function TenantGate({ children }) {
  const { user, logout, getIdTokenClaims, loginWithRedirect } = useAuth0()
  const api = useApi()
  const [selected, setSelected] = useState(() => getSelectedTenant())
  const tried = useRef(new Set())

  // Any call, on any page, that found the sign-in needs renewing.
  const [renewal, setRenewal] = useState(false)
  useEffect(() => onSignInNeeded(() => setRenewal(true)), [])

  // { org, key } of this login; undefined until read, null when none.
  const [login, setLogin] = useState(undefined)
  useEffect(() => {
    let live = true
    if (!getIdTokenClaims) { setLogin(null); return }
    getIdTokenClaims()
      .then(c => {
        if (!live) return
        const org = c?.org_id || null
        setLogin(org ? { org, key: org + '|' + (c.sid || c.auth_time || c.iat || '') } : null)
      })
      .catch(() => live && setLogin(null))
    return () => { live = false }
    // Read once: the claims belong to this page load's login.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { data: me, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['me', selected ?? 'none'],
    queryFn:  () => api.get('/me'),
    retry:    1,
  })

  const tenants = me?.available_tenants ?? []
  const selectedIsValid = !!(selected && me?.current_tenant?.id === selected)

  // A login with an organisation not applied yet in this browser: its
  // restaurant replaces the stored pick (once).
  const freshLogin = login && appliedLogin() !== login.key ? login : null
  const loginTenant = me && freshLogin ? tenants.find(t => t.auth0_org_id === freshLogin.org) : null
  useEffect(() => {
    if (!me || !freshLogin) return
    markLogin(freshLogin.key)
    if (loginTenant && loginTenant.id !== selected) {
      tried.current.add(loginTenant.id)
      setSelectedTenant(loginTenant.id)
      setSelected(loginTenant.id)
    }
  }, [me, freshLogin, loginTenant, selected])
  const switchingToLogin = !!(loginTenant && loginTenant.id !== selected)

  // Same candidate logic the effect below acts on, computed at render time
  // too so we know — before the effect has had a chance to run — whether
  // this user is about to be auto-signed into a tenant. A single-tenant
  // user (or an invite-link org match) should never see the picker flash
  // on screen even for one frame; only a genuine "which one?" case (no
  // stored history, more than one tenant) should render the modal.
  const byOrgCandidate = me && user?.org_id
    ? tenants.find(t => t.auth0_org_id === user.org_id)
    : null
  const autoSelectCandidate = byOrgCandidate
    || (me && !me.is_platform_admin && tenants.length === 1 ? tenants[0] : null)
  const willAutoSelect = !selectedIsValid && !!autoSelectCandidate

  useEffect(() => {
    if (!me || selectedIsValid || !autoSelectCandidate) return
    if (tried.current.has(autoSelectCandidate.id)) return
    tried.current.add(autoSelectCandidate.id)
    setSelectedTenant(autoSelectCandidate.id)
    setSelected(autoSelectCandidate.id)
  }, [me, selectedIsValid, autoSelectCandidate])

  function pick(id) {
    tried.current.add(id)
    setSelectedTenant(id)
    setSelected(id)
  }

  function signOut() {
    logout({ logoutParams: { returnTo: window.location.origin } })
  }

  if (renewal || needsSignIn(error)) {
    return (
      <Screen>
        <div data-testid="signin-renewal">
          <h1 className="text-lg font-semibold mb-1">Your sign-in needs renewing</h1>
          <p className="text-sm text-muted-foreground mb-4">
            Sign in again to carry on. You&apos;ll come back to this page, usually without typing anything.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="signin-again"
              onClick={() => renewSignIn(loginWithRedirect, { force: true })}
              className="flex-1 min-h-[48px] text-sm font-medium rounded px-3 py-2 bg-primary text-primary-foreground touch-manipulation"
            >
              Sign in again
            </button>
            <button
              type="button"
              onClick={signOut}
              className="flex-1 min-h-[48px] text-sm rounded px-3 py-2 border touch-manipulation"
            >
              Sign out
            </button>
          </div>
        </div>
      </Screen>
    )
  }

  if (!error && (login === undefined || switchingToLogin
      || (!selectedIsValid && (isLoading || isFetching || !me || willAutoSelect)))) {
    return (
      <Screen>
        <p className="text-sm text-muted-foreground animate-pulse text-center">Loading…</p>
      </Screen>
    )
  }

  if (error) {
    return (
      <Screen>
        <h1 className="text-lg font-semibold mb-1">Couldn’t load your restaurants</h1>
        <p className="text-sm text-muted-foreground mb-4">{error.message || 'Please try again.'}</p>
        <div className="flex gap-2">
          <button
            onClick={() => refetch()}
            className="flex-1 text-sm rounded px-3 py-2 bg-primary text-primary-foreground"
          >
            Retry
          </button>
          <button
            onClick={signOut}
            className="flex-1 text-sm rounded px-3 py-2 border"
          >
            Sign out
          </button>
        </div>
      </Screen>
    )
  }

  // Platform admin with no tenants yet — let them through to /platform.
  if (me.is_platform_admin && tenants.length === 0) return children

  if (tenants.length === 0) {
    return (
      <Screen>
        <h1 className="text-lg font-semibold mb-1">No restaurant yet</h1>
        <p className="text-sm text-muted-foreground mb-4">
          You’re signed in as {me.email || user?.email || 'this account'}, but you haven’t
          been invited to a restaurant. Ask your manager to invite you from Team.
        </p>
        <button onClick={signOut} className="w-full text-sm rounded px-3 py-2 border">
          Sign out
        </button>
      </Screen>
    )
  }

  // Genuine "which one?" case — more than one tenant and no valid stored
  // pick (first login on this browser, or a previously-picked tenant this
  // account no longer belongs to). Shown as a modal, not a full page —
  // there's nothing behind it yet, but it's still the same dismissible-free
  // component AppShell's "Change tenant" button reuses later.
  if (!selectedIsValid) {
    return (
      <TenantSwitcherModal
        tenants={tenants}
        currentTenantId={selected}
        onPick={pick}
        title="Choose a restaurant"
        subtitle={`Signed in as ${me.email || user?.email}. Pick where you want to work — you can switch later from the sidebar.`}
        footer={
          <button
            onClick={signOut}
            className="mt-4 w-full text-xs text-muted-foreground hover:underline touch-manipulation"
          >
            Sign out
          </button>
        }
      />
    )
  }

  return children
}
