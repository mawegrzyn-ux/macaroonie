// Harness only: @auth0/auth0-react stood in. Signed in as
// localStorage.harness_sub (default a-owner); the API's test auth stub takes
// "test:<sub>".
import { createContext, createElement, useContext } from 'react'

const sub = () => { try { return localStorage.getItem('harness_sub') || 'a-owner' } catch { return 'a-owner' } }
const value = () => ({
  isAuthenticated: true,
  isLoading: false,
  error: null,
  user: { sub: sub(), email: sub() + '@test.local', name: sub() },
  getAccessTokenSilently: async () => 'test:' + sub(),
  getIdTokenClaims: async () => ({ sub: sub() }),
  loginWithRedirect: async () => {},
  logout: () => {},
})

export const Auth0Context = createContext(value())
export function Auth0Provider({ children }) {
  return createElement(Auth0Context.Provider, { value: value() }, children)
}
export const useAuth0 = () => useContext(Auth0Context)
export const withAuthenticationRequired = c => c
