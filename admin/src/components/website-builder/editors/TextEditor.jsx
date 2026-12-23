// Editor for the Text block.
import { RichTextEditor } from '@/components/RichTextEditor'
import { Choice, Hint } from './parts'

export function TextEditor({ data, onChange, scope }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <div className="space-y-4">
      <Hint>Write here or straight on the page.</Hint>
      <RichTextEditor value={data.html || ''} onChange={set('html')} scope={scope || 'website:text'} />
      <Choice label="Width of the words" value={data.max_width || 'normal'} onChange={set('max_width')}
        options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']]} />
      <Choice label="Line the words up" value={data.align || 'left'} onChange={set('align')}
        options={[['left', 'Left'], ['center', 'Middle']]} />
    </div>
  )
}
