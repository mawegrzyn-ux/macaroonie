// For a main button that does the next thing in the same place (Accept, then
// Ready), or a list whose next row slides up under the finger: the second tap
// of a double tap would do that too. `step` names what the button does, or what
// stands where; guard(fn) is an onClick that answers only once that has been on
// screen for `after` ms, as the kit's Ask does.

import { useRef } from 'react'
import { ANSWER_AFTER_MS } from '@/components/kit/rules'

export function useStepGuard(step, after = ANSWER_AFTER_MS) {
  const shown = useRef({ step, at: Date.now() })
  if (shown.current.step !== step) shown.current = { step, at: Date.now() }
  return fn => () => { if (Date.now() - shown.current.at >= after) fn() }
}
