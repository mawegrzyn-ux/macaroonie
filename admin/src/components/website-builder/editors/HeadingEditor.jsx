// Editor for the Heading block (api/src/views/site/blocks/heading.eta).
// Styles come from shared/headingBlock.js, shared with the canvas preview.
import { Choice, ColourRow, Fold, FontRow, Line, List, Tick, WeightRow, Words } from './parts'

export function HeadingEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  return (
    <div className="space-y-4">
      <Line label="Heading" value={data.heading} onChange={set('heading')} />
      <Line label="Small line above" hint="Such as OUR MENU. It shows in capitals." value={data.eyebrow} onChange={set('eyebrow')} placeholder="None" />
      <Words label="Line below" rows={2} value={data.subheading} onChange={set('subheading')} placeholder="None" />
      <List label="Size" hint="Big sizes shrink to fit on phones." value={data.size || 'auto'} onChange={set('size')}
        options={[['auto', 'As its place on the page'], ['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large'], ['xl', 'Extra large'], ['xxl', 'Huge']]} />
      <Choice label="Line the words up" value={data.align || 'center'} onChange={set('align')}
        options={[['left', 'Left'], ['center', 'Middle'], ['right', 'Right']]} />
      <Choice label="Decoration" value={data.decoration || 'none'} onChange={set('decoration')}
        options={[['none', 'None'], ['bar', 'Short bar'], ['rules', 'Lines beside it']]} />

      <div>
        <Fold id="heading-letters" title="Letters" says="The font, how bold, italic and capitals.">
          <FontRow label="Font" part="heading" value={data.font_family} onChange={set('font_family')} />
          <WeightRow value={data.font_weight} onChange={set('font_weight')} />
          <div>
            <Tick label="Italic" checked={data.italic} onChange={set('italic')} />
            <Tick label="Capitals" checked={data.uppercase} onChange={set('uppercase')} />
          </div>
        </Fold>
        <Fold id="heading-colours" title="Colours" says="Of the heading, the lines and the decoration.">
          <ColourRow label="Heading" none="Main colour" value={data.colour || ''} onChange={set('colour')} />
          <ColourRow label="Line below" none="Quiet" value={data.sub_colour || ''} onChange={set('sub_colour')} />
          <ColourRow label="Small line and decoration" none="Accent" value={data.decoration_colour || ''} onChange={set('decoration_colour')} />
        </Fold>
        <Fold id="heading-place" title="Its place on the page" says="For search engines, and the space around it.">
          <Choice label="Which heading it is" hint="For search engines and screen readers. One main title on a page; the parts under it are section titles."
            value={data.level || 'h2'} onChange={set('level')}
            options={[['h1', 'Main title'], ['h2', 'Section'], ['h3', 'Smaller'], ['h4', 'Smallest']]} />
          <Choice label="Space above and below" hint="The space set under Look, when there is some, is used in its place."
            value={data.spacing || 'md'} onChange={set('spacing')}
            options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
        </Fold>
      </div>
    </div>
  )
}
