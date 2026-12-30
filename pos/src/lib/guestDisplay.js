// What a till's or kiosk's guest sees on its customer displays (docs/CUSTOMER_DISPLAY.md
// 4). The screen on show says what it is (show()); this sends the latest, at most every
// 150 ms, while the device has a display and a connection (on()). One that couldn't be
// sent goes with the next look, every 2 seconds. A view on show is said again every five
// minutes: a display lets go of one nobody has spoken of for a quarter of an hour. A
// paid order is never said again: it goes after THANKS_KEPT_MS, so the next guest is
// never shown it.

import { THANKS_KEPT_MS } from '../../../shared/customerDisplay.js'

const GAP_MS = 150
const LOOK_MS = 2000
const AGAIN_MS = 5 * 60_000

export function createGuestDisplay({ post, on, now = () => Date.now() }) {
  let view = { stage: 'idle' }
  let text = JSON.stringify(view)
  let sent = null      // the text the server has
  let sentAt = 0
  let since = 0        // when this view was first on show
  let n = 0
  let busy = false
  let timer = null

  async function send() {
    if (busy) return
    if (view.stage === 'thanks' && now() - since >= THANKS_KEPT_MS) { view = { stage: 'idle' }; text = JSON.stringify(view) }
    if (!on()) { sent = null; return }
    if (text === sent && (!['order', 'pay'].includes(view.stage) || now() - sentAt < AGAIN_MS)) return
    busy = true
    const going = text
    // Its own count, going up also after a reload: an older view never lands on a newer.
    n = Math.max(n + 1, now())
    try {
      const r = await post('/pos-api/display/show', { n, view })
      // Behind the server's count (this device's clock was put back): again, above it.
      if (r?.behind >= n) { n = r.behind; setTimeout(send, GAP_MS) } else sent = going
    } catch (err) {
      // Refused, not lost: the same again would be refused again.
      if (!(err?.offline || err?.status >= 500 || err?.status === 429)) sent = going
    }
    sentAt = now()
    busy = false
    if (text !== going) setTimeout(send, GAP_MS)
  }

  return {
    send,
    show(next) {
      const words = JSON.stringify(next)
      if (words !== text) since = now()
      view = next
      text = words
      if (!timer) timer = setInterval(send, LOOK_MS)
      const wait = sentAt + GAP_MS - now()
      if (wait > 0) setTimeout(send, wait)
      else send()
    },
    /** The app has just started: nobody is being served, whatever was on show before. */
    begin() { if (!timer) this.show({ stage: 'idle' }) },
    stop() { clearInterval(timer); timer = null },
  }
}
