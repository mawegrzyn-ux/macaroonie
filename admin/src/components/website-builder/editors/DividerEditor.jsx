// Editor for the Line or space block (divider).
import { Choice, List } from './parts'

export function DividerEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <div className="space-y-4">
      <List label="What to put here" value={data.style || 'line'} onChange={set('style')}
        options={[['line', 'A thin line'], ['thick', 'A thick line'], ['space', 'Space, with no line']]} />
      <Choice label="How much space" value={data.size || 'medium'} onChange={set('size')}
        options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} />
      {data.style !== 'space' && (
        <List label="Colour of the line" value={data.color || 'auto'} onChange={set('color')}
          options={[['auto', 'As the website\'s other lines'], ['muted', 'Quiet'], ['accent', 'Accent colour']]} />
      )}
    </div>
  )
}
