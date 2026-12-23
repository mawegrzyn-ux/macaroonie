// The boxes of How wide your pages are (BrandLayoutSection.jsx): the width of
// a page's blocks and the space at their sides. The space is one of five
// sizes, which a block can also pick for itself in the page builder; what the
// five are is rarely changed, so it is behind a button.

import { useState } from 'react'
import { Btn, Check, Field, NumberBox, Pick, Segmented } from '@/components/kit'
import { SPACE_WORDS } from './builderWords'
import { DEFAULT_BOXED_STEP, DEFAULT_BOXED_STEPS, DEFAULT_CONTAINER_MAX_PX } from './boxedLayout'

const UNITS = [{ value: 'px', label: 'px' }, { value: '%', label: '% of the width' }]
const UNIT_WORDS = { px: ' px', '%': '%' }
const size = s => s.value + UNIT_WORDS[s.unit]
// A size on a phone held upright: its own when it has one (head.eta's --boxed-step-N).
const onPhone = s => (s.mobile_value != null ? s.mobile_value + UNIT_WORDS[s.mobile_unit || s.unit] : size(s))

function SizeRow({ name, step, onChange }) {
  const own = step.mobile_value != null
  function phone(on) {
    if (on) return onChange({ ...step, mobile_value: step.value, mobile_unit: step.unit })
    const { mobile_value, mobile_unit, ...rest } = step   // eslint-disable-line no-unused-vars
    onChange(rest)
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 min-h-[64px]">
      <span className="w-20 text-sm font-semibold">{name}</span>
      <span className="flex items-center gap-2">
        <NumberBox value={step.value} decimals={1} max={200} ariaLabel={name} className="w-20" onChange={v => v !== null && onChange({ ...step, value: v })} />
        <Pick value={step.unit} options={UNITS} onChange={unit => onChange({ ...step, unit })} label={name + ' is in'} />
      </span>
      <Check checked={own} onChange={phone} label="Different on a phone" />
      {own && (
        <span className="flex items-center gap-2">
          <NumberBox value={step.mobile_value} decimals={1} max={200} ariaLabel={name + ' on a phone'} className="w-20" onChange={v => v !== null && onChange({ ...step, mobile_value: v })} />
          <Pick value={step.mobile_unit || step.unit} options={UNITS} onChange={mobile_unit => onChange({ ...step, mobile_unit })} label={name + ' on a phone is in'} />
        </span>
      )}
    </div>
  )
}

export function BrandLayoutFields({ theme, setPath }) {
  const [open, setOpen] = useState(false)
  const spacing = theme?.spacing || {}
  const kept = spacing.boxed_steps
  const steps = Array.isArray(kept) && kept.length === DEFAULT_BOXED_STEPS.length ? kept : DEFAULT_BOXED_STEPS
  const phone = spacing.boxed_step_mobile ?? null
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Everything on a page is at most</span>
        <NumberBox value={spacing.container_max_px ?? DEFAULT_CONTAINER_MAX_PX} min={640} max={1600} ariaLabel="Widest, in px" className="w-24"
          onChange={v => v !== null && setPath('spacing', 'container_max_px', v)} />
        <span>px wide, in the middle of the screen. A block set to Edge to edge ignores it.</span>
      </div>
      <Field group label="Space at the sides" hint="A block can pick another size in the Page builder.">
        <Segmented value={Number(spacing.boxed_step ?? DEFAULT_BOXED_STEP)} label="Space at the sides" onChange={v => setPath('spacing', 'boxed_step', v)}
          options={steps.map((s, i) => ({ value: i + 1, label: SPACE_WORDS[i + 1] + ': ' + size(s) }))} />
      </Field>
      <Field group label="On a phone held upright">
        <Segmented value={phone} label="Space at the sides on a phone" onChange={v => setPath('spacing', 'boxed_step_mobile', v)}
          options={[{ value: null, label: 'The same size' }, ...steps.map((s, i) => ({ value: i + 1, label: SPACE_WORDS[i + 1] + ': ' + onPhone(s) }))]} />
      </Field>
      {open ? (
        <Field group label="What the five sizes are" hint="Changing one changes every block that uses it.">
          <div className="rounded-xl bg-background divide-y">
            {steps.map((step, i) => (
              <SizeRow key={i} name={SPACE_WORDS[i + 1]} step={step} onChange={next => setPath('spacing', 'boxed_steps', steps.map((s, j) => (j === i ? next : s)))} />
            ))}
          </div>
        </Field>
      ) : <Btn onClick={() => setOpen(true)}>Change what the five sizes are</Btn>}
    </div>
  )
}
