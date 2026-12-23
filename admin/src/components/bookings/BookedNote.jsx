// src/components/bookings/BookedNote.jsx
//
// What was just booked, said on the page the New booking window was opened
// from (outstanding 741): who, when, how many, where, and the way to it. It
// stays until it is closed, followed or another is booked.

import { X } from 'lucide-react'
import { Btn, IconBtn, Note } from '@/components/kit'
import { guestsText, placeText } from '@/components/bookings/bookingText'
import { safeZone, venueTime } from '@/components/bookings/venueTime'

export default function BookedNote({ booking: b, tables, tz, onShow, onClose, className }) {
  const day = new Date(b.starts_at).toLocaleDateString('en-GB', { timeZone: safeZone(tz), weekday: 'long', day: 'numeric', month: 'long' })
  const place = b.combination_id ? null : placeText({ ...b, table_label: tables?.find(t => t.id === b.table_id)?.label, table_is_unallocated: tables?.find(t => t.id === b.table_id)?.is_unallocated }, tables)
  const words = [b.guest_name, day + ' at ' + venueTime(b.starts_at, tz), guestsText(b.covers), place?.replace(/^./, c => c.toLowerCase())].filter(Boolean).join(', ')
  return (
    <Note tone="done" testid="booked-note" className={className}>
      <div className="flex flex-wrap items-center gap-2" role="status">
        <p className="flex-1 min-w-[14rem] text-base"><span className="font-semibold">{b.source === 'walk_in' ? 'Seated: ' : 'Booked: '}</span>{words}.{b.guest_email && ' The confirmation is on its way to ' + b.guest_email + '.'}</p>
        <Btn className="text-foreground" onClick={onShow}>Show it</Btn>
        <IconBtn icon={X} label="Close" onClick={onClose} />
      </div>
    </Note>
  )
}
