// A cross that takes a row off a list: the next row slides up under the
// finger, so the second tap of a double tap would take that one off too. It
// does nothing in the moments after one went.

import { answersNow } from '@/components/kit/rules'

let wentAt = 0
export const takeOff = fn => () => {
  const now = Date.now()
  if (!answersNow(wentAt, now)) return
  wentAt = now
  fn()
}
