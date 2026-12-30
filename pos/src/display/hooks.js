// Small hooks of the customer display: the time, the screen's size, keeping it on.
import { useEffect, useState } from 'react'

export function useNow(every) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t) }, [every])
  return now
}

export function useScreen() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight })
  const [size, setSize] = useState(read)
  useEffect(() => {
    const on = () => setSize(read())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return size
}

/** Keep the screen on while the display is open, where the browser allows it. */
export function useWakeLock() {
  useEffect(() => {
    let lock = null
    const take = async () => { try { lock = await navigator.wakeLock?.request('screen') } catch { /* not allowed */ } }
    take()
    const onVis = () => { if (!document.hidden) take() }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); try { lock?.release() } catch { /* gone */ } }
  }, [])
}
