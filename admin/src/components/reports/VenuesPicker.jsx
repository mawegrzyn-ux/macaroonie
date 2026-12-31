// src/components/reports/VenuesPicker.jsx
//
// Which venues a report is run for: all of the group's, or the ones ticked.
//
//   venues    the group's venues ([{ id, name, is_training }]). A training venue
//             is in a report only when it is ticked: the API leaves it out of Every venue
//   value     'all' | [venue id]
//   onChange  called with 'all' or the ids ticked (never an empty list)

import { useState } from 'react'
import { Building2 } from 'lucide-react'
import { Btn, Check, Modal } from '@/components/kit'
import { ChoiceButton } from '@/components/reports/shared'

export function venuesText(venues, value) {
  if (value === 'all' || !Array.isArray(value)) return 'Every venue'
  const names = value.map(id => venues.find(v => v.id === id)?.name).filter(Boolean)
  if (!names.length) return 'Every venue'
  if (names.length <= 2) return names.join(' and ')
  return names.length + ' venues'
}

export default function VenuesPicker({ venues, value, onChange, label = 'Venues' }) {
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(true)
  const [ticked, setTicked] = useState([])
  // Opening the window starts from the venues showing: set with the tap that
  // opens it, so it never shows the last visit's ticks first.
  const showing = Array.isArray(value) ? value.filter(id => venues.some(v => v.id === id)) : []
  const show = () => {
    setAll(!showing.length)
    setTicked(showing)
    setOpen(true)
  }
  // Ticks changed and not shown yet: closing asks.
  const changed = all ? showing.length > 0 : ticked.length !== showing.length || ticked.some(id => !showing.includes(id))

  const toggle = id => {
    setAll(false)
    setTicked(t => (t.includes(id) ? t.filter(x => x !== id) : [...t, id]))
  }
  const ok = all || ticked.length > 0
  const training = venues.some(v => !v.is_training) ? venues.filter(v => v.is_training).map(v => v.name).join(' or ') : ''
  const apply = () => {
    if (!ok) return
    // In the venues' own order, so the same choice is always the same list.
    onChange(all ? 'all' : venues.filter(v => ticked.includes(v.id)).map(v => v.id))
    setOpen(false)
  }

  return (
    <>
      <ChoiceButton icon={Building2} label={label} words={venuesText(venues, value)} onClick={show} data-testid="venues-button" />

      {open && (
        <Modal title={label} onClose={() => setOpen(false)} dirty={changed}
          footer={(
            <>
              <Btn kind="main" onClick={apply} disabled={!ok} data-testid="venues-apply">Show</Btn>
              <Btn onClick={() => setOpen(false)}>Cancel</Btn>
              {!ok && <span className="self-center text-sm text-amber-800" role="status">Tick at least one venue.</span>}
            </>
          )}>
          <div className="rounded-xl border divide-y overflow-hidden" role="group" aria-label={label}>
            <Check className="px-4" label="Every venue" hint={training ? 'Not ' + training + ': tick it to see it.' : undefined} checked={all} onChange={on => { setAll(on); if (on) setTicked([]) }} testid="venues-all" />
            {venues.map(v => (
              <Check key={v.id} className="px-4" label={v.is_training ? v.name + ' (training)' : v.name} checked={!all && ticked.includes(v.id)} onChange={() => toggle(v.id)} testid="venues-one" />
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
