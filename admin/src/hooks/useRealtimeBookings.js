// src/hooks/useRealtimeBookings.js
// Connects to the venue's bookings room (/ws?venue=&topic=bookings) and
// refetches the booking queries on booking.created | booking.updated |
// booking.deleted.
//
// It reconnects 3 s after a close (the server closes at the token's expiry
// or after an hour, and the checks run again with a fresh token), except:
// - once the effect is cleaned up (the page left, the venue changed): the
//   close that cleanup causes must not schedule a socket for the old venue;
// - after 4003 (the person's role has no Bookings, or not in this group):
//   retrying would only be refused again, each time after database checks.

import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth0 } from '@auth0/auth0-react'

export function useRealtimeBookings(venueId) {
  const queryClient = useQueryClient()
  const { getAccessTokenSilently } = useAuth0()
  const wsRef = useRef(null)

  useEffect(() => {
    if (!venueId) return

    let ws
    let reconnectTimer
    let stopped = false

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
          } catch {}
        }

        ws.onclose = (e) => {
          if (!stopped && e.code !== 4003) reconnectTimer = setTimeout(connect, 3000)
        }

        ws.onerror = () => ws.close()

      } catch (err) {
        if (!stopped) reconnectTimer = setTimeout(connect, 5000)
      }
    }

    connect()

    return () => {
      stopped = true
      clearTimeout(reconnectTimer)
      ws?.close()
    }
  }, [venueId, getAccessTokenSilently, queryClient])
}
