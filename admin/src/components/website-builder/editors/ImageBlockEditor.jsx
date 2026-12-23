// Editor for the Picture block (image).
import { Choice, Line, PictureRow } from './parts'

export function ImageBlockEditor({ data, onChange, scope }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <div className="space-y-4">
      <PictureRow label="Picture" url={data.url} onChange={set('url')} scope={scope || 'website:content'} />
      <Line label="Words under it" value={data.caption} onChange={set('caption')} placeholder="None" />
      <Line label="What the picture shows" hint="Read out to guests who can't see it, and used by search engines. Empty: its description in Media."
        value={data.alt} onChange={set('alt')} />
      <Choice label="Width" value={data.max_width || 'normal'} onChange={set('max_width')}
        options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide'], ['full', 'Edge to edge']]} />
      <Choice label="Where it sits" value={data.align || 'center'} onChange={set('align')}
        options={[['left', 'Left'], ['center', 'Middle'], ['right', 'Right']]} />
    </div>
  )
}
