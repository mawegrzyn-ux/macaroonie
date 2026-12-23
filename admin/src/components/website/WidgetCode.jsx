// Booking widget > Put it on another website: a link that opens the widget
// by itself, and the code for a website that isn't made here.

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Btn, Field, Modal, Note, Pick, btnCls } from '@/components/kit'
import { CopyChip, useCopy } from './copy'
import { embedCode } from './widgetAddress'

/** addressOf(venueId): the widget's address with what is saved; unsaved: something on the page isn't. */
export function WidgetCode({ venues, venueId, addressOf, unsaved, onClose }) {
  const [venue, setVenue] = useState(venueId || venues[0]?.id || '')
  const [copy, state] = useCopy()
  const src = addressOf(venue)
  const name = venues.find(v => v.id === venue)?.name || ''
  const message = 'Hello, please put this on our website where guests should book a table' + (venues.length > 1 ? ' at ' + name : '') +
    '. It is a piece of HTML, for a page or an HTML box:\n\n' + embedCode(src) + '\n\nIt needs about 640 pixels of height.'
  return (
    <Modal title="Put it on another website" onClose={onClose} dirty={false} wide testid="rw-code"
      footer={<Btn onClick={onClose}>Close</Btn>}>
      {unsaved && <Note>These use what is saved. Save your changes first to have them in here.</Note>}
      {venues.length > 1 && (
        <Field label="Guests book at">
          <Pick value={venue} onChange={setVenue} label="Guests book at" options={venues.map(v => ({ value: v.id, label: v.name }))} />
        </Field>
      )}
      <div className="space-y-2">
        <p className="text-sm font-semibold">For your other website</p>
        <p className="text-sm text-muted-foreground">Send this to whoever looks after that website. They paste it where the widget should be.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="main" onClick={() => copy(message)}>{state === 'copied' ? 'Copied' : 'Copy a message for them'}</Btn>
          {state === 'refused' && <span className="text-sm text-red-700" role="alert">This browser didn&apos;t copy it. Copy the code below instead.</span>}
        </div>
        <CopyChip value={embedCode(src)} what="the code" className="rounded-lg bg-muted p-3 max-h-40 overflow-y-auto" testid="rw-embed" />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-semibold">A link that opens it by itself</p>
        <p className="text-sm text-muted-foreground">For an email, a text message, a QR code or your Instagram page.</p>
        <CopyChip value={src} what="the link" className="rounded-lg bg-muted p-3 max-h-40 overflow-y-auto" testid="rw-link" />
        <a href={src} target="_blank" rel="noopener noreferrer" className={btnCls('plain')}>Open it <ExternalLink className="w-4 h-4" /></a>
      </div>
      <p className="text-sm text-muted-foreground">A copy already on a website keeps the look it was given. After a change here, send the code again.</p>
    </Modal>
  )
}
