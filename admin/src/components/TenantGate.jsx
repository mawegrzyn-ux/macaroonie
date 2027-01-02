// src/components/TenantGate.jsx
// After Auth0 identity login, pick a restaurant. The pick is stored in
// localStorage and sent as X-Tenant-Id — no second Auth0 login.
// A sign-in that needs renewing (shared/signIn.js) shows Your sign-in needs
// renewing with Sign in again and Sign out over the page (13 Dec 2026; a box
// over the page since the fix round, so the page and what it holds stay):
// lib/api.js has usually sent the person to sign in already, and the box shows
// when its guard holds a second trip back or the page has changes not saved.
// Only when GET /me itself fails is there no page behind it.
// A shared device opened in another restaurant than its own (the group
// switched on it) is refused by the API on every call (409
// shared_device_other_group, 18 Dec 2026): This device is shared for ...,
// with Switch back and Sign out. The device stays shared, Switch back
// keeps it there whatever organisation the login picked, and Sign out leaves
// the device's restaurant as the pick for the next sign-in.

import { useEffect, useRef, useState } from 'react'
import { useAuth0 } from '@auth0/auth0-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { needsSignIn } from '@shared/signIn.js'
import { useApi, getSelectedTenant, setSelectedTenant, onSignInNeeded, onSignedInAgain, renewSignIn } from '@/lib/api'
import { inOfficeApp } from '@/lib/officeApp'
import { offHere } from '@/lib/push'
import { OTHER_GROUP } from '@/lib/sharedDevice'
import TenantSwitcherModal from '@/components/TenantSwitcherModal'

// The organisation picked on Auth0's login screen wins once per login:
// the stored pick (the last restaurant used in this browser) would
// otherwise send another restaurant on every request. The key is the login
// session and its organisation, so a refreshed token doesn't count as a new
// login and switching in the menu afterwards sticks.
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

// Your sign-in needs renewing, with Sign in again and Sign out (48 px).
// held: a browser page with changes not saved, which the automatic trip left
// alone; Sign in again leaves it, and the page's own leave warning asks first.
function Renewal({ held, onAgain, onSignOut }) {
  const words = inOfficeApp()
    ? 'Sign in again to carry on. You\u2019ll come back to this page as you left it: if you were saving, press Save again.'
    : held
      ? 'This page has changes that aren\u2019t saved, so Macaroonie hasn\u2019t left it. They can\u2019t be saved until you sign in again, and signing in leaves the page: your browser asks first.'
      : 'Sign in again to carry on. You\u2019ll come back to this page, usually without typing anything.'
  return (
    <div data-testid="signin-renewal">
      <h1 id="signin-renewal-title" className="text-lg font-semibold mb-1">Your sign-in needs renewing</h1>
      <p className="text-sm text-muted-foreground mb-4">{words}</p>
      <div className="flex gap-2">
        <button
          type="button"
          data-testid="signin-again"
          autoFocus
          onClick={onAgain}
          className="flex-1 min-h-[48px] text-sm font-medium rounded px-3 py-2 bg-primary text-primary-foreground touch-manipulation"
        >
          Sign in again
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="flex-1 min-h-[48px] text-sm rounded px-3 py-2 border touch-manipulation"
        >
          Sign out
        </button>
      </div>
    </div>
  )
}

// The device is shared in another restaurant than the one picked: the API
// refuses every call here, so the ways on are back to its own, or out.
// Stopping sharing is done there (Settings, This device on the phone).
function OtherGroup({ refusal, onBack, onSignOut }) {
  const { device, group } = refusal
  return (
    <div data-testid="shared-other-group">
      <h1 className="text-lg font-semibold mb-1">This device is shared for {group.name}</h1>
      <p className="text-sm text-muted-foreground mb-4">
        {device.name} is set up as a shared device for {device.venue_name} in {group.name}, so it only
        works there. Switch back to carry on. To use it anywhere else, stop sharing it in {group.name} first.
      </p>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          data-testid="shared-switch-back"
          autoFocus
          onClick={onBack}
          className="w-full min-h-[48px] text-sm font-medium rounded px-3 py-2 bg-primary text-primary-foreground touch-manipulation"
        >
          Switch back to {group.name}
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[48px] text-sm rounded px-3 py-2 border touch-manipulation"
        >
          Sign out
        </button>
      </div>
    </div>
  )
}

export default function TenantGate({ children }) {
  const { user, logout, getIdTokenClaims, loginWithRedirect } = useAuth0()
  const api = useApi()
  const [selected, setSelected] = useState(() => getSelectedTenant())
  const tried = useRef(new Set())

  // Any call, on any page, that found the sign-in needs renewing: { held }
  // while the box shows, null when it doesn't. The Office app's sign-in, made
  // in the app without leaving the page, closes it and reads again whatever
  // failed meanwhile; the page itself is kept, so a Save can be pressed again.
  const qc = useQueryClient()
  const [renewal, setRenewal] = useState(null)
  useEffect(() => onSignInNeeded(err => setRenewal({ held: !!err?.held })), [])
  useEffect(() => onSignedInAgain(() => {
    setRenewal(null)
    qc.refetchQueries({ type: 'active', predicate: q => q.state.status === 'error' })
  }), [qc])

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
    // Once, but not for a shared device in another restaurant: that answer stands.
    retry:    (failures, err) => failures < 1 && err?.body?.code !== OTHER_GROUP,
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
    // With the sign-in ended our own call to take its notices off would start another sign-in: this browser ends them by itself.
    offHere(user?.sub).finally(() => logout({ logoutParams: { returnTo: window.location.origin } }))
  }

  // This device is shared for another restaurant. Switch back counts this
  // login's organisation as applied, or the effect above would switch to it
  // again once /me answers in the device's own restaurant (refused again: a
  // first tap that seemed to do nothing). Sign out leaves the device's own
  // restaurant as the pick, so the next sign-in on it starts there.
  function backToDevice(id) {
    if (freshLogin) markLogin(freshLogin.key)
    pick(id)
  }
  function signOutToDevice(id) {
    setSelectedTenant(id)
    signOut()
  }

  const again = () => renewSignIn(loginWithRedirect, { force: true })

  // GET /me itself found the sign-in ended: there is no page to keep yet.
  if (!me && needsSignIn(error)) {
    return (
      <Screen>
        <Renewal held={false} onAgain={again} onSignOut={signOut} />
      </Screen>
    )
  }

  // Any other call: the box goes over whatever shows, which stays mounted.
  const over = renewal || needsSignIn(error)
    ? (
      <div
        className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 px-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-renewal-title"
      >
        <div className="w-full max-w-sm max-h-[85vh] overflow-y-auto rounded-lg border bg-background p-5 shadow-lg">
          <Renewal held={!!renewal?.held} onAgain={again} onSignOut={signOut} />
        </div>
      </div>
    )
    : null
  // Always the same shape, so the page under it keeps its place in the tree.
  const withBox = node => <>{node}{over}</>

  if (!error && (login === undefined || switchingToLogin
      || (!selectedIsValid && (isLoading || isFetching || !me || willAutoSelect)))) {
    return withBox(
      <Screen>
        <p className="text-sm text-muted-foreground animate-pulse text-center">Loading…</p>
      </Screen>
    )
  }

  if (error?.body?.code === OTHER_GROUP && error.body.group?.id) {
    return withBox(
      <Screen>
        <OtherGroup
          refusal={error.body}
          onBack={() => backToDevice(error.body.group.id)}
          onSignOut={() => signOutToDevice(error.body.group.id)}
        />
      </Screen>
    )
  }

  if (error && !needsSignIn(error)) {
    return withBox(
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
  if (me.is_platform_admin && tenants.length === 0) return withBox(children)

  if (tenants.length === 0) {
    return withBox(
      <Screen>
        <h1 className="text-lg font-semibold mb-1">No restaurant yet</h1>
        <p className="text-sm text-muted-foreground mb-4">
          You’re signed in as {me.email || user?.email || 'this account'}, but you haven’t
          been invited to a restaurant. Ask your manager to invite you from Logins.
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
    return withBox(
      <TenantSwitcherModal
        tenants={tenants}
        currentTenantId={selected}
        onPick={pick}
        title="Choose a restaurant"
        subtitle={`Signed in as ${me.email || user?.email}. Pick where you want to work — you can switch later: tap your own key at the foot of the menu.`}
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

  return withBox(children)
}
