// The Logins page in words. Relative imports only: api/test reads this file.

const day = at => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(at))

/** Someone invited who has never signed in. */
export const isWaiting = m => !m.auth0_user_id

/** The sentence under the page's name. */
export function loginsSentence(members) {
  const on = members.filter(m => m.is_active)
  const waiting = on.filter(isWaiting).length, able = on.length - waiting
  return (able === 1 ? '1 person' : able + ' people') + ' can sign in.'
    + (waiting ? ' ' + (waiting === 1 ? '1 invitation is' : waiting + ' invitations are') + ' still waiting to be accepted.' : '')
}

/** When they were last here: "Last signed in 3 Dec 2026", "Invited, hasn't signed in yet". */
export function lastWords(m) {
  if (isWaiting(m)) return 'Invited, hasn\'t signed in yet'
  return m.last_login_at ? 'Last signed in ' + day(m.last_login_at) : 'Hasn\'t signed in yet'
}
