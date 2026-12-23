// The time now, brought up to date by itself, for a page that says what is on,
// late or due while it sits open. Twice a minute is enough for minutes.

import { useEffect, useState } from 'react'

export function useNow(every = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t) }, [every])
  return now
}
