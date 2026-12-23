// src/hooks/useRealtimeBookings.js
// Connects to the venue's bookings room (/ws?venue=&topic=bookings) and
// refetches the booking queries on booking.created | booking.updated |
// booking.deleted, and the day's hours on schedule.changed (a day closed or
// given other times on the Booking hours page).
//
// It reconnects 3 s after a close (the server closes at the token's expiry
// or after an hour, and the checks run again with a fresh token), except:
// - once the effect is cleaned up (the page left, the venue changed): the
//   close that cleanup causes must not schedule a socket for the old venue;
// - after 4003 (the person's role has no Bookings, or not in this group):
//   retrying would only be refused again, each time after database checks;
// - when there is no token because the sign-in needs renewing
//   (shared/signIn.js): the page's own calls take the person to sign in
//   (lib/api.js), and retrying would ask Auth0 every 5 s for nothing. It
//   connects again once the Office app has signed the person in without
//   leaving the page (lib/api.js onSignedInAgain); a browser comes back by
//   loading the page again.

import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth0 } from '@auth0/auth0-react'
import { needsSignIn } from '@shared/signIn.js'
import { onSignedInAgain } from '@/lib/api'

export function useRealtimeBookings(venueId) {
  const queryClient = useQueryClient()
  const { getAccessTokenSilently } = useAuth0()
  const wsRef = useRef(null)

  useEffect(() => {
    if (!venueId) return

    let ws
    let reconnectTimer
    let stopped = false
    let waiting = () => {}

    async function connect() {
      try {
        const token = await getAccessTokenSilently()
        if (stopped) return
        const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
        const url   = `${proto}://${window.location.host}/ws?venue=${venueId}&topic=bookings&token=${token}`

        ws = new WebSocket(url)
        wsRef.current = ws

        ws.onmessage = (e) => {
          try {
            const msg = JSON.parse(e.data)
            if (['booking.created', 'booking.updated', 'booking.deleted'].includes(msg.type)) {
              // Invalidate all booking queries for this venue — TanStack Query refetches
              queryClient.invalidateQueries({ queryKey: ['bookings', venueId] })
              queryClient.invalidateQueries({ queryKey: ['bookings'] })
            }
            if (msg.type === 'schedule.changed') {
              for (const key of ['sittings-for-date', 'slots-overlay', 'schedule', 'exceptions']) {
                queryClient.invalidateQueries({ queryKey: [key, venueId] })
              }
            }
          } catch {}
        }

        ws.onclose = (e) => {
          if (!stopped && e.code !== 4003) reconnectTimer = setTimeout(connect, 3000)
        }

        ws.onerror = () => ws.close()

      } catch (err) {
        if (stopped) return
        if (!needsSignIn(err)) { reconnectTimer = setTimeout(connect, 5000); return }
        waiting()
        waiting = onSignedInAgain(() => { waiting(); waiting = () => {}; if (!stopped) connect() })
      }
    }

    connect()

    return () => {
      stopped = true
      clearTimeout(reconnectTimer)
      waiting()
      ws?.close()
    }
  }, [venueId, getAccessTokenSilently, queryClient])
}
