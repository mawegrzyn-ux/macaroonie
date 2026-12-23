// src/components/purchasing/orderEmail.jsx
//
// What an order's email is doing (waiting, sending, late, sent, failed), wherever the
// order is shown.

import { Loader2 } from 'lucide-react'
import { when } from './deliveries'

// An order's email on its way (services/poEmailSvc.js): waiting for its turn, or being sent.
export const EMAIL_MOVING = ['waiting', 'sending']

export const emailMoving = po => EMAIL_MOVING.includes(po?.email?.status)

// Still waiting after a few minutes: it is tried again by itself, but nobody should count on it.
export const emailLate = po => po?.email?.status === 'late'

/** Reads an order again every two seconds while its email is on its way. */
export const whileEmailing = q => (emailMoving(q.state.data) ? 2000 : emailLate(q.state.data) ? 15000 : false)

export function EmailState({ po }) {
  const s = po.email?.status
  if (EMAIL_MOVING.includes(s)) {
    return <p role="status" className="text-sm text-muted-foreground flex items-center gap-2" data-testid="po-email" data-state={s}><Loader2 className="w-4 h-4 animate-spin" />Emailing it to {po.supplier_email || po.supplier_name}. You can leave this page.</p>
  }
  if (s === 'late') {
    return (
      <p role="status" className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="po-email" data-state={s}>
        The email to {po.supplier_name} hasn&apos;t gone yet. We are still trying{po.status === 'to_send' ? '. If it can\'t wait, order another way and tap Mark as sent: the email then won\'t go.' : '.'}
      </p>
    )
  }
  // Marked sent another way, booked in or cancelled since: there is nothing left to put right.
  if ((s === 'failed' || s === 'unsure') && po.send_error) {
    return (
      <p role="status" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" data-testid="po-email" data-state={s}>
        {po.status === 'sent' && s === 'failed' ? `The new copy didn't go; ${po.supplier_name} still has the one sent ${when(po.sent_at)}. ` : s === 'failed' ? 'Not emailed. ' : ''}{po.send_error}
        {po.status === 'to_send' && s === 'failed' ? ' Email it again, or send it another way and mark it sent.' : ''}
        {po.status === 'to_send' && s === 'unsure' ? ' If they have it, tap Mark as sent.' : ''}
      </p>
    )
  }
  if (s === 'sent') return <p role="status" className="text-sm text-green-800" data-testid="po-email" data-state={s}>Emailed to {po.sent_to || po.supplier_name} {when(po.sent_at)}.</p>
  return null
}
