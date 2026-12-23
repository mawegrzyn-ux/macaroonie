// Editor for blocks that show what is kept elsewhere (opening hours,
// contact, PDF menus, allergens): a heading of their own, and the way to the
// page that holds the rest.
import { ArrowRight } from 'lucide-react'
import { Btn } from '@/components/kit'
import { Hint, Line } from './parts'

const FROM = {
  opening_hours: 'Shows your booking hours, or the times typed in on the Website page, under Opening hours.',
  contact:       'Shows the phone, email and social links set on the Website page, under Contact.',
  menu_pdfs:     'Lists the PDFs added on the Website page, under PDF menus. It shows nothing while they are switched off there.',
  allergens:     'Shows the allergen list or PDF set on the Website page, under Allergens.',
}

// The section of the Website page that holds it (PageBuilder's onJumpTo).
const JUMP = {
  opening_hours: { key: 'hours', label: 'Change the opening hours' },
}

export function DataBlockEditor({ blockType, data, onChange, onJumpTo }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const jump = JUMP[blockType]
  return (
    <div className="space-y-4">
      <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="None" />
      <Hint>{FROM[blockType] || 'The rest fills itself in from what you have set up.'}</Hint>
      {jump && onJumpTo && <Btn onClick={() => onJumpTo(jump.key)}>{jump.label} <ArrowRight className="w-4 h-4" /></Btn>}
    </div>
  )
}
