// The page builder's names for the office's leave guard
// (components/layout/leaveGuard.jsx), which has the one question and the one
// signal (a beforeunload listener while something isn't saved). Since 23 Dec
// 2026 there is nothing of its own here, so what the menu, the venue in the
// bar, a reload and the website's own list ask about is the same thing. The
// kitchen screen designer and Emails import these too.
//
// The browser's Back leaves without asking: the app has no router blocker.

import { useCallback } from 'react'
import { leaveGuarded } from '@shared/signIn.js'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'

/** For a part with something to save: say whether it has changes not saved. */
export const useReportUnsaved = useUnsavedWork

/** For anything on the page that closes a part: guard(fn) runs fn now, or after the question. */
export const useGuard = useLeaveQuestion

const isUnsaved = () => leaveGuarded(window)
/** () => whether anything on the page isn't saved now: Publish says so, a roll back refuses. */
export const useUnsavedCheck = () => isUnsaved

// For the two designers that held a guard of their own: the shell holds the
// question, so there is nothing to provide or to draw.
export function useLeaveGuardRoot() {
  const ask = useLeaveQuestion()
  return { value: null, guard: useCallback(fn => ask(fn), [ask]), question: null }
}
export const LeaveGuardProvider = ({ children }) => children
