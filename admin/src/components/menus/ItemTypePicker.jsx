// What a menu, section or dish is (migration 267, shared/catalogue.js):
// food and drink, retail goods or services. The menu always has one; a
// section or dish can follow the level above ("Same as ...") or set its own,
// the most specific winning, as tax does.
import { ITEM_TYPES, TYPE_LABELS } from '@shared/catalogue.js'
import { Chip, Field, Pick } from '@/components/kit'

export function ItemTypePicker({ value, onChange, inherit = null, inheritLabel = '', readOnly = false, title, hint }) {
  const own = ITEM_TYPES.includes(value) ? value : ''
  return (
    <Field label={title} hint={hint}>
      <Pick value={own} disabled={readOnly} label={title} data-testid="item-type" className="w-full" onChange={v => onChange(v || null)}
        options={[...(inherit ? [{ value: '', label: inheritLabel + ', ' + TYPE_LABELS[inherit] }] : []), ...ITEM_TYPES.map(t => ({ value: t, label: TYPE_LABELS[t] }))]} />
    </Field>
  )
}

/** A small label for a section or dish whose own type isn't food, or null. */
export function ItemTypeBadge({ type }) {
  if (!type || type === 'food') return null
  return <Chip tone="info" testid="item-type-badge">{type === 'goods' ? 'Retail' : 'Service'}</Chip>
}
