// Harness only: @auth0/auth0-react stood in. Signed in as
// localStorage.harness_sub (default a-owner); the API's test auth stub takes
// "test:<sub>". localStorage.harness_org, when set, is the organisation picked
// on Auth0's login screen: the ID token's org_id, with a session id
// (harness_sid, default "harness") that TenantGate keys the login by.
import { createContext, createElement, useContext } from 'react'

const sub = () => { try { return localStorage.getItem('harness_sub') || 'a-owner' } catch { return 'a-owner' } }
const read = key => { try { return localStorage.getItem(key) } catch { return null } }
const claims = () => {
  const org = read('harness_org')
  return org ? { sub: sub(), org_id: org, sid: read('harness_sid') || 'harness' } : { sub: sub() }
}
const value = () => ({
  isAuthenticated: true,
  isLoading: false,
  error: null,
  user: { sub: sub(), email: sub() + '@test.local', name: sub(), ...(read('harness_org') ? { org_id: read('harness_org') } : {}) },
  getAccessTokenSilently: async () => 'test:' + sub(),
  getIdTokenClaims: async () => claims(),
  loginWithRedirect: async () => {},
  logout: () => {},
})

export const Auth0Context = createContext(value())
export function Auth0Provider({ children }) {
  return createElement(Auth0Context.Provider, { value: value() }, children)
}
export const useAuth0 = () => useContext(Auth0Context)
export const withAuthenticationRequired = c => c
