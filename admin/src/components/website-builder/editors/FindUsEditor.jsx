// Editor for the Find us block.
//
// The address, phone, email and map themselves are the venue's (the Website
// page, Find us and Contact): this block only chooses which of them it shows,
// a Get directions button, and words of its own on parking and the way in.
import { ArrowRight } from 'lucide-react'
import { Btn, Field } from '@/components/kit'
import { RichTextEditor } from '@/components/RichTextEditor'
import { Group, Line, Tick } from './parts'

export function FindUsEditor({ data, onChange, onJumpTo }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <div className="space-y-4">
      <Line label="Heading" value={data.heading} onChange={set('heading')} placeholder="None" />
      {onJumpTo && <Btn onClick={() => onJumpTo('find')}>Change the address and map <ArrowRight className="w-4 h-4" /></Btn>}

      <Group title="What it shows">
        <div>
          <Tick label="The address" checked={data.hide_address !== true} onChange={v => set('hide_address')(!v)} />
          <Tick label="The phone number" checked={data.hide_phone !== true} onChange={v => set('hide_phone')(!v)} />
          <Tick label="The email address" checked={data.hide_email !== true} onChange={v => set('hide_email')(!v)} />
          <Tick label="A Get directions button" checked={!!data.show_directions_button} onChange={set('show_directions_button')} />
        </div>
        {data.show_directions_button && (
          <Line label="Words on the button" value={data.directions_button_text} onChange={set('directions_button_text')} placeholder="Get directions" />
        )}
        <Field group label="Parking and how to get there" hint="Shown under the address: buses, parking, which door to use.">
          <RichTextEditor value={data.directions_html || ''} onChange={set('directions_html')}
            scope="website:find-us" placeholder="Such as: free parking behind the building after 6pm" />
        </Field>
      </Group>
    </div>
  )
}
