// src/components/purchasing/orderEmail.jsx
//
// What an order's email is doing (waiting, sending, late, sent, failed, or cut off so
// nobody can say), in one line with what to do about it, wherever the order is shown.
// The words are emailSays() in deliveryWords.js.

import { Loader2 } from 'lucide-react'
import { Note } from '@/components/kit'
import { emailSays, when } from './deliveryWords'

// An order's email on its way (services/poEmailSvc.js): waiting for its turn, or being sent.
export const EMAIL_MOVING = ['waiting', 'sending']

export const emailMoving = po => EMAIL_MOVING.includes(po?.email?.status)

// Still waiting after a few minutes: it is tried again by itself, but nobody should count on it.
export const emailLate = po => po?.email?.status === 'late'

/** Reads an order again every two seconds while its email is on its way. */
export const whileEmailing = q => (emailMoving(q.state.data) ? 2000 : emailLate(q.state.data) ? 15000 : false)

export function EmailState({ po }) {
  const says = emailSays(po, when)
  if (!says) return null
  const at = { role: 'status', 'data-testid': 'po-email', 'data-state': says.state }
  if (says.tone === 'busy') return <p {...at} className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 shrink-0 animate-spin" />{says.text}</p>
  if (says.tone === 'done') return <p {...at} className="text-sm text-emerald-700">{says.text}</p>
  return <div {...at}><Note tone={says.tone}>{says.text}</Note></div>
}
