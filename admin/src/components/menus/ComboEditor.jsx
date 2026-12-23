// src/components/menus/ComboEditor.jsx
//
// Combos on the Menus page's dish panel (migration 171, shared/combos.js).
// A dish can be a combo: its Price is the combo's price (may be £0) and
// its steps are what the guest or staff choose (Main, Side, Drink):
//
//   ComboBox          the dish panel's card: Dish / Combo, Manual /
//                     Automatic, a summary of the steps, the "from" price,
//                     problems, and the Edit steps button
//   ComboStepsModal   the steps: name, how many (min 0 = optional), the same
//                     choice more than once, picks itself when it has one
//                     choice, optional steps behind a button, a condition
//                     on an earlier step, and the choices (this menu's
//                     dishes, whole sections, or new ones typed in), each
//                     with an extra charge. Steps and choices drag to
//                     reorder.
//   comboPayload()    the combo as the menu save sends it
//
// Kiosks (migration 172): each step can say how a kiosk shows its choices
// (grid / list / slider / spin wheel, empty = the kiosk design's choice), and
// a typed-in choice can have a picture and a line of words (a dish shows its
// own photo and description).
//
// Options in this deal (DealOptionsModal, shared/combos.js dealChoices()): a
// dish or section choice can change what its dishes ask inside the deal, one
// option group at a time: as on the dish, left out, only some options, or
// another group from the library (one click makes a copy of the group for
// the deal), and how many to choose. The dish stays the menu's dish.
//
// Edits change the menu draft; the menu's Save button saves them.

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers'
import { CSS } from '@dnd-kit/utilities'
import { ChevronDown, ChevronRight, Copy, GripVertical, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useApi } from '@/lib/api'
import {
  normaliseCombo, comboFromPrice, comboProblems, sectionItemsOf, stepRule, stepChoices, STEP_DISPLAYS,
  normaliseDealGroups, dealChoices,
} from '@shared/combos.js'
import { variantOptionId } from '@shared/orderPricing.js'
import { DISPLAY_LABELS } from '@shared/kiosk.js'
import { Fold } from './Fold'
import { noName } from './optionWords'
import { OptionPicture } from './VariantGroupsManager'
import { Field, Input, PriceInput, formatPrice, PickScale } from './shared'

const upTo = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: from + i, label: String(from + i) }))
import { Btn, Check, ConfirmDelete, ErrorNote, IconBtn, Modal, Note, Pick, Segmented, btnCls, inputCls } from '@/components/kit'

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = Math.random() * 16 | 0
  return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
}))

const emptyStep = (n) => ({ id: newId(), name: '', min: 1, max: 1, repeat: false, auto: true, ask: 'always', when: null, display: null, options: [] })

/** The combo as the menu save sends it (null for a dish). */
export function comboPayload(item) {
  if (item.kind !== 'combo') return null
  const c = item.combo || {}
  return {
    mode: c.mode === 'auto' ? 'auto' : 'manual',
    steps: (c.steps || []).map((s, i) => {
      const max = Math.max(1, Number(s.max ?? 1))
      const min = Math.max(0, Math.min(max, Number(s.min ?? 1)))
      return {
        id: s.id, name: (s.name || '').trim() || 'Choice ' + (i + 1),
        min, max, repeat: !!s.repeat, auto: s.auto !== false,
        ask: min === 0 && s.ask === 'button' ? 'button' : 'always',
        when: s.when && s.when.step_id ? { step_id: s.when.step_id, option_ids: s.when.option_ids || [] } : null,
        display: STEP_DISPLAYS.includes(s.display) ? s.display : null,
        // Sent only when on: a step saved without it isn't a change to publish.
        ...(s.pick_photo ? { pick_photo: s.pick_photo } : {}),
        ...(s.pick_photo === 'corner' && s.pick_scale ? { pick_scale: s.pick_scale } : {}),
        options: (s.options || []).filter(o => (o.type === 'custom' ? (o.label || '').trim() : o.item_id || o.section_id)).map(o => {
          const groups = o.type === 'custom' ? null : normaliseDealGroups(o.groups)
          return {
            id: o.id, type: o.type,
            item_id: o.type === 'item' ? o.item_id : null,
            section_id: o.type === 'section' ? o.section_id : null,
            label: o.type === 'custom' ? o.label.trim() : null,
            kitchen_name: o.type === 'custom' ? ((o.kitchen_name || '').trim() || null) : null,
            image_url: o.type === 'custom' ? (o.image_url || null) : null,
            // Sent only when set: a choice saved without it isn't a change to publish.
            ...(o.type !== 'section' && o.photo_url ? { photo_url: o.photo_url } : {}),
            ...(groups ? { groups } : {}),
            description: o.type === 'custom' ? ((o.description || '').trim() || null) : null,
            price_pence: Math.max(0, Number(o.price_pence) || 0),
          }
        }),
      }
    }),
  }
}

/** Dishes and sections of the menu being edited, for choices and the "from" price. */
function useMenuIndex(sections, selfId) {
  return useMemo(() => {
    const items = sections.flatMap(s => (s.items || []).map(it => ({ ...it, section_id: s.id, section_title: s.title })))
    const itemsById = Object.fromEntries(items.map(i => [i.id, i]))
    const sectionItems = sectionItemsOf([{ sections }])
    const dishes = items.filter(i => i.kind !== 'combo' && i.id !== selfId)
    return { itemsById, sectionItems, dishes, sectionsById: Object.fromEntries(sections.map(s => [s.id, s])) }
  }, [sections, selfId])
}

function optionLabel(o, index) {
  if (o.type === 'item') return index.itemsById[o.item_id]?.name || 'A dish no longer on this menu'
  if (o.type === 'section') return 'Any ' + (index.sectionsById[o.section_id]?.title || 'section (gone)')
  return o.label || 'New choice'
}

/** A dish or a combo: right under the name, so a new combo starts where a new dish does. */
export const DishKind = ({ item, onChange }) => (
  <Field label="What it is">
    <Segmented value={item.kind === 'combo' ? 'combo' : 'dish'} label="What it is"
      onChange={k => onChange(k === 'combo' ? { kind: 'combo', combo: item.combo || { mode: 'manual', steps: [] } } : { kind: 'dish' })}
      options={[{ value: 'dish', label: 'A dish' }, { value: 'combo', label: 'A combo' }]} />
  </Field>
)

/** A combo's steps and when it is used; nothing for a dish. */
export function ComboBox({ item, section, sections, variantGroups = [], readOnly, onChange }) {
  const [open, setOpen] = useState(false)
  const index = useMenuIndex(sections, item.id)
  const isCombo = item.kind === 'combo'
  const combo = item.combo || { mode: 'manual', steps: [] }
  const steps = combo.steps || []
  const ctx = { itemsById: index.itemsById, sectionItems: index.sectionItems }
  const from = isCombo ? comboFromPrice({ ...item, combo: comboPayload(item) }, item.price_pence ?? 0, ctx) : null
  const problems = isCombo ? comboProblems(comboPayload(item), {
    itemIds: new Set(index.dishes.map(d => d.id)), sectionIds: new Set(Object.keys(index.sectionsById)),
  }) : []
  const setCombo = patch => onChange({ combo: { mode: combo.mode || 'manual', steps, ...patch } })

  if (!isCombo) return null
  return (
    <div className="space-y-3" data-testid="combo-box">
      {isCombo && (
        <>
          <p className="text-sm text-muted-foreground">
            One price for a few things picked in steps: a main, a side, a drink. Its price is the Price above.
          </p>
          {steps.length > 0 && (
            <ol className="rounded-xl divide-y bg-background overflow-hidden" data-testid="combo-summary">
              {steps.map((s, i) => (
                <li key={s.id} className="px-3 py-2 text-sm">
                  <span className="font-semibold">{i + 1}. {s.name || 'Choice ' + (i + 1)}</span>
                  <span className="text-muted-foreground">, {stepRule({ min: s.min ?? 1, max: s.max ?? 1 }).toLowerCase()}{s.when ? ', only sometimes' : ''}</span>
                  <span className="block text-muted-foreground truncate">{(s.options || []).map(o => optionLabel(o, index)).join(', ') || 'Nothing to pick yet'}</span>
                </li>
              ))}
            </ol>
          )}
          {problems.length > 0 && <Note testid="combo-problems">{problems.map(p => <span key={p} className="block">{p}</span>)}</Note>}
          {/* The dish panel is a disabled fieldset when read only, which would
              disable a <button>: this is a div with the button role. */}
          <div role="button" tabIndex={0} onClick={() => setOpen(true)} data-testid="combo-steps-open"
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true) } }}
            className={btnCls(steps.length || readOnly ? 'plain' : 'next', 'w-full cursor-pointer select-none')}>
            {readOnly ? 'Look at the steps' : steps.length ? 'Change the steps' : 'Add the steps'}
          </div>
          {from && steps.length > 0 && <p className="text-sm" data-testid="combo-from">Menus show it as <b>{from.varies ? 'from ' : ''}{formatPrice(from.pence)}</b>.</p>}
          <Field label="When it is used" hint={combo.mode === 'auto'
            ? 'It has its button, and an order that holds its dishes one by one gets it too, on the till and online, whenever that costs the guest less.'
            : 'When someone picks it: its own button, or Make it a combo on a dish already on a till order.'}>
            <Segmented value={combo.mode === 'auto' ? 'auto' : 'manual'} label="When it is used" onChange={k => setCombo({ mode: k })}
              options={[{ value: 'manual', label: 'When it is picked' }, { value: 'auto', label: 'By itself too' }]} />
          </Field>
        </>
      )}
      {/* Outside the dish panel (a disabled fieldset when read only). */}
      {open && createPortal(
        <ComboStepsModal item={item} index={index} library={variantGroups} readOnly={readOnly}
          onChange={next => setCombo({ steps: next })} onClose={() => setOpen(false)} />,
        document.body,
      )}
    </div>
  )
}

function useDnd() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
}

function Grip({ handle, label }) {
  return (
    // kit-ok: the grip of a card that opens, which SortableRows can't hold
    <button type="button" ref={handle.setActivatorNodeRef} {...handle.attributes} {...handle.listeners} aria-label={label}
      className="w-11 min-h-[48px] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground">
      <GripVertical className="w-4 h-4" />
    </button>
  )
}

function Sortable({ id, disabled, children }) {
  const s = useSortable({ id, disabled })
  return (
    <div ref={s.setNodeRef} style={{ transform: CSS.Transform.toString(s.transform), transition: s.transition }}
      className={cn(s.isDragging && 'relative z-10 shadow-lg opacity-90')}>
      {children(s)}
    </div>
  )
}

export function ComboStepsModal({ item, index, library = [], readOnly, onChange, onClose }) {
  const steps = item.combo?.steps || []
  const [openId, setOpenId] = useState(steps[0]?.id || null)
  const sensors = useDnd()
  const setStep = (i, patch) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const add = () => { const s = emptyStep(); onChange([...steps, s]); setOpenId(s.id) }
  const remove = i => {
    const gone = steps[i].id
    // Conditions on the removed step go with it.
    onChange(steps.filter((_, j) => j !== i).map(s => (s.when?.step_id === gone ? { ...s, when: null } : s)))
  }
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    const next = arrayMove(steps, steps.findIndex(s => s.id === active.id), steps.findIndex(s => s.id === over.id))
    // A condition can only look back: one that now points forward is dropped.
    const seen = new Set()
    onChange(next.map(s => { const keep = !s.when || seen.has(s.when.step_id); seen.add(s.id); return keep ? s : { ...s, when: null } }))
  }

  return (
    <Modal wide title={'The steps of ' + (item.name || 'this combo')} onClose={onClose} dirty={false} testid="combo-steps"
      footer={<>
        <Btn kind="main" onClick={onClose}>Done</Btn>
        {!readOnly && <span className="flex-1 self-center text-sm text-muted-foreground">Save the menu afterwards to keep them.</span>}
      </>}>
      <fieldset disabled={readOnly} className="space-y-3 min-w-0">
        {!steps.length && <p className="text-sm text-muted-foreground">Each step is one thing the guest picks: the main, then the side, then the drink.</p>}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
          <SortableContext items={steps.map(s => s.id)} strategy={verticalListSortingStrategy}>
            <div className="space-y-3">
              {steps.map((s, i) => (
                <Sortable key={s.id} id={s.id} disabled={readOnly}>
                  {handle => (
                    <StepCard step={s} index={i} steps={steps} itemIndex={index} library={library} readOnly={readOnly} handle={handle}
                      open={readOnly || openId === s.id} onToggle={() => setOpenId(openId === s.id ? null : s.id)}
                      onRemove={() => remove(i)} onChange={patch => setStep(i, patch)} selfId={item.id} />
                  )}
                </Sortable>
              ))}
            </div>
          </SortableContext>
        </DndContext>
        {!readOnly && steps.length < 12 && <Btn kind={steps.length ? 'plain' : 'next'} onClick={add} data-testid="combo-step-add"><Plus className="w-4 h-4" /> {steps.length ? 'Another step' : 'Add the first step'}</Btn>}
      </fieldset>
    </Modal>
  )
}

function StepCard({ step, index, steps, itemIndex, library, readOnly, handle, open, onToggle, onRemove, onChange, selfId }) {
  const options = step.options || []
  const min = step.min ?? 1
  const max = step.max ?? 1
  const earlier = steps.slice(0, index)
  const cond = step.when ? earlier.find(s => s.id === step.when.step_id) : null
  const sensors = useDnd()
  const [picker, setPicker] = useState(false)
  const [dealFor, setDealFor] = useState(null)   // the choice whose options in the deal are open
  const dealOption = dealFor ? options.find(o => o.id === dealFor) : null
  const setOption = (j, patch) => onChange({ options: options.map((o, k) => (k === j ? { ...o, ...patch } : o)) })
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    onChange({ options: arrayMove(options, options.findIndex(o => o.id === active.id), options.findIndex(o => o.id === over.id)) })
  }
  const choices = stepChoices(normaliseCombo({ steps: [step] }).steps[0] || { options: [] }, { itemsById: itemIndex.itemsById, sectionItems: itemIndex.sectionItems, selfId })
  const sectionsLeft = Object.values(itemIndex.sectionsById).filter(sec => !options.some(o => o.type === 'section' && o.section_id === sec.id))

  return (
    <div className="rounded-xl bg-muted" data-testid="combo-step">
      <div className="flex items-center gap-1 px-1">
        {!readOnly && <Grip handle={handle} label={'Drag to move ' + (step.name || 'step')} />}
        {/* kit-ok: a heading that opens its part */}
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex-1 min-w-0 flex items-center gap-2 text-left min-h-[56px] px-1 touch-manipulation">
          <span className="flex-1 min-w-0">
            <span className="block text-base font-extrabold break-words">{index + 1}. {step.name || 'New step'}</span>
            <span className="block text-sm text-muted-foreground">{stepRule({ min, max })}{choices.length ? ' from ' + choices.length : ', nothing to pick yet'}</span>
          </span>
          {open ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
        </button>
        {!readOnly && <ConfirmDelete label={'Remove ' + (step.name || 'step')} confirmLabel="Yes, remove it" onConfirm={onRemove} />}
      </div>
      {open && (
        <div className="px-4 pb-4 space-y-4">
          <div className="flex flex-wrap gap-4">
            <Field label="Name" className="flex-1 min-w-[14rem]">
              <Input value={step.name} maxLength={60} onChange={e => onChange({ name: e.target.value })} placeholder="e.g. Choose your side" aria-label="Step name" />
            </Field>
            <Field label="How many are picked">
              <div className="flex items-center gap-2 text-sm">
                At least
                <Pick value={min} label="At least" options={upTo(0, 10)} onChange={x => { const v = Number(x); onChange({ min: v, max: Math.max(v, max), ...(v > 0 ? { ask: 'always' } : {}) }) }} />
                at most
                <Pick value={max} label="At most" options={upTo(1, 10)} onChange={x => { const v = Number(x); onChange({ max: v, min: Math.min(v, min) }) }} />
              </div>
            </Field>
          </div>
          <div>
            <p className="text-sm font-medium mb-1">What can be picked, and what it adds to the price</p>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
              <SortableContext items={options.map(o => o.id)} strategy={verticalListSortingStrategy}>
                <div className="rounded-xl border divide-y overflow-hidden bg-background empty:hidden">
                  {options.map((o, j) => (
                    <Sortable key={o.id} id={o.id} disabled={readOnly}>
                      {h => (
                        <div className="flex items-start gap-1 bg-background py-1.5 pr-1" data-testid="combo-choice">
                          {!readOnly && <Grip handle={h} label={'Drag to move ' + optionLabel(o, itemIndex)} />}
                          <div className="flex-1 min-w-0 py-1.5 space-y-1">
                            {o.type === 'custom' ? (
                              <div className="flex items-start gap-2">
                                <OptionPicture caption="On its tile" url={o.image_url} onChange={url => setOption(j, { image_url: url })} scope="menu:item"
                                  disabled={readOnly} label="picture on the choice's tile" testId="combo-choice-image" />
                                <OptionPicture caption="On the combo" url={o.photo_url} onChange={url => setOption(j, { photo_url: url })} scope="menu:item"
                                  disabled={readOnly} label="picture on the combo's photo" testId="combo-choice-photo" />
                                <div className="flex-1 min-w-0 space-y-1.5">
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <Input value={o.label || ''} maxLength={80} onChange={e => setOption(j, { label: e.target.value })} placeholder="Name, e.g. Surprise toy" aria-label="Choice name" />
                                    <Input value={o.kitchen_name || ''} maxLength={60} onChange={e => setOption(j, { kitchen_name: e.target.value })} placeholder="Kitchen name (optional)" aria-label="Kitchen name" />
                                  </div>
                                  <Input value={o.description || ''} maxLength={300} onChange={e => setOption(j, { description: e.target.value })}
                                    placeholder="Words on the kiosk (optional)" aria-label="Words for this choice on the kiosk" />
                                  {noName(o) && <p className="text-sm text-red-700" role="alert">Name it or take it off.</p>}
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                {o.type === 'item' && (
                                  <OptionPicture caption="On the combo" url={o.photo_url} onChange={url => setOption(j, { photo_url: url })} scope="menu:item"
                                    disabled={readOnly} label="picture on the combo's photo (none = the dish's photo)" testId="combo-choice-photo" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className={cn('text-base font-semibold min-h-[48px] flex flex-wrap items-center gap-x-2 min-w-0 break-words', o.type === 'item' && !itemIndex.itemsById[o.item_id] && 'text-amber-700')}>
                                    {optionLabel(o, itemIndex)}
                                    {o.type === 'section' && <span className="text-sm font-normal text-muted-foreground">{(itemIndex.sectionItems[o.section_id] || []).filter(id => itemIndex.itemsById[id]?.kind !== 'combo').length} dishes</span>}
                                  </p>
                                  <DealOptionsButton option={o} groups={groupsOfChoice(o, itemIndex, library)} library={library} onOpen={() => setDealFor(o.id)} />
                                </div>
                              </div>
                            )}
                          </div>
                          <PriceInput pence={o.price_pence || null} onChange={p => setOption(j, { price_pence: p || 0 })} placeholder="+ 0.00"
                            className="w-24 tabular-nums" aria-label={'Extra charge for ' + optionLabel(o, itemIndex)} />
                          {!readOnly && (
                            <IconBtn icon={X} label={'Remove ' + optionLabel(o, itemIndex)} onClick={() => onChange({ options: options.filter((_, k) => k !== j) })} className="mt-0.5" />
                          )}
                        </div>
                      )}
                    </Sortable>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
            {!readOnly && (
              <div className="flex flex-wrap gap-2 mt-2">
                <Btn onClick={() => setPicker(true)}>
                  <Plus className="w-4 h-4" /> Dishes from this menu
                </Btn>
                {sectionsLeft.length > 0 && (
                  <Pick value="" label="Add a whole section" onChange={v => { if (v) onChange({ options: [...options, { id: newId(), type: 'section', section_id: v, price_pence: 0 }] }) }}
                    options={[{ value: '', label: 'A whole section' }, ...sectionsLeft.map(sec => ({ value: sec.id, label: sec.title || 'No name' }))]} />
                )}
                <Btn onClick={() => onChange({ options: [...options, { id: newId(), type: 'custom', label: '', kitchen_name: '', price_pence: 0 }] })}>
                  <Plus className="w-4 h-4" /> Something not on the menu
                </Btn>
              </div>
            )}
            <p className="text-sm text-muted-foreground mt-1">A whole section offers every dish in it, now and later.</p>
          </div>
          {earlier.length > 0 && (
            <Field label="When it is asked">
              <Pick value={step.when?.step_id || ''} label="When it shows" className="max-w-full" onChange={v => onChange({ when: v ? { step_id: v, option_ids: [] } : null })}
                options={[{ value: '', label: 'Always' }, ...earlier.map((s, k) => ({ value: s.id, label: 'Only after step ' + (k + 1) + ', ' + (s.name || 'Choice ' + (k + 1)) }))]} />
              {cond && (
                <div className="mt-2" role="group" aria-label="Picked in that step">
                  <p className="text-sm text-muted-foreground">When one of these is picked there. None ticked: whatever is picked.</p>
                  <div className="grid sm:grid-cols-2 gap-x-6">
                    {(cond.options || []).map(o => {
                      const on = step.when.option_ids.includes(o.id)
                      return <Check key={o.id} checked={on} label={optionLabel(o, itemIndex)}
                        onChange={() => onChange({ when: { ...step.when, option_ids: on ? step.when.option_ids.filter(x => x !== o.id) : [...step.when.option_ids, o.id] } })} />
                    })}
                  </div>
                </div>
              )}
            </Field>
          )}
          <div>
            <Check checked={!!step.repeat} onChange={v => onChange({ repeat: v })} label="The same thing can be picked more than once" hint="Like 2 x Cola." />
            <Check checked={step.auto !== false} onChange={v => onChange({ auto: v })} label="With one thing to pick, pick it and move on" />
            {min === 0 && (
              <Check checked={step.ask === 'button'} onChange={v => onChange({ ask: v ? 'button' : 'always' })}
                label="Wait behind a button, don't open by itself" hint={'"+ ' + (step.name || 'step') + '" opens it.'} />
            )}
          </div>
          <Fold id="combo-kiosk" title="On kiosks" says={step.display || step.pick_photo ? 'Set for this step' : 'As the kiosk design says'} testid="combo-step-kiosk">
            <Field label="How the choices show">
              <Segmented className="flex-wrap" value={step.display || null} label="How a kiosk shows the choices" onChange={k => onChange({ display: k })}
                options={[[null, 'As the design says'], ...STEP_DISPLAYS.map(k => [k, DISPLAY_LABELS[k]])].map(([k, l]) => ({ value: k, label: l, testid: 'combo-step-display' }))} />
            </Field>
            <Field label="Picks on the combo's photo" hint={step.pick_photo === 'split' ? 'The picks take the photo\'s place: one fills it, several stand side by side.'
              : step.pick_photo === 'corner' ? 'Each pick\'s picture sits small on the photo.' : 'The combo\'s photo stays as it is.'}>
              <Segmented value={step.pick_photo || null} label="Picks on the combo's photo" onChange={k => onChange({ pick_photo: k })}
                options={[[null, 'No'], ['split', 'Split the photo'], ['corner', 'Small in the corner']].map(([k, l]) => ({ value: k, label: l, testid: 'combo-step-pick-photo' }))} />
            </Field>
            {step.pick_photo === 'corner' && (
              <PickScale value={step.pick_scale ?? null} onChange={v => onChange({ pick_scale: v })} testid="combo-step-pick-scale" />
            )}
          </Fold>
        </div>
      )}
      {picker && createPortal(
        <DishPicker dishes={itemIndex.dishes} chosen={new Set(options.filter(o => o.type === 'item').map(o => o.item_id))}
          onToggle={(id, on) => onChange({ options: on ? [...options, { id: newId(), type: 'item', item_id: id, price_pence: 0 }] : options.filter(o => !(o.type === 'item' && o.item_id === id)) })}
          onClose={() => setPicker(false)} />,
        document.body,
      )}
      {dealOption && createPortal(
        <DealOptionsModal option={dealOption} title={optionLabel(dealOption, itemIndex)} groups={groupsOfChoice(dealOption, itemIndex, library)}
          library={library} readOnly={readOnly} onClose={() => setDealFor(null)}
          onChange={groups => onChange({ options: options.map(o => (o.id === dealOption.id ? { ...o, groups } : o)) })} />,
        document.body,
      )}
    </div>
  )
}

// ── A picked dish's options in the deal ─────────────────────────

/** A library group as the guest is asked it (the online engine's rule: no more than its options unless repeats). */
function libraryChoice(g) {
  const options = (g.options || []).map(x => ({ id: x.id, label: x.label, price_pence: x.price_pence ?? null }))
  const max = Math.max(1, g.allow_repeat ? Number(g.max_select ?? 1) : Math.min(options.length, Number(g.max_select ?? 1)))
  return {
    key: g.id, name: g.name, mode: g.price_mode === 'extra' ? 'extra' : 'base',
    min: Math.max(0, Math.min(max, Number(g.min_select ?? 1))), max, repeat: !!g.allow_repeat, on_request: !!g.on_request, options,
  }
}

/**
 * The option groups a choice's dishes have (a section's: every dish's,
 * each group once), from the library; a dish's own options ('variants',
 * ids 'v:<label>') as one more group.
 */
function groupsOfChoice(o, itemIndex, library) {
  if (o.type === 'custom') return []
  const ids = o.type === 'item' ? [o.item_id] : (itemIndex.sectionItems[o.section_id] || [])
  const out = new Map()
  for (const id of ids) {
    const d = itemIndex.itemsById[id]
    if (!d || d.kind === 'combo') continue
    if ((d.variants || []).length) {
      const g = out.get('variants') || { key: 'variants', name: 'Its own options', mode: 'base', min: 1, max: 1, repeat: false, options: [] }
      for (const v of d.variants) {
        if (v.label && !g.options.some(x => x.id === variantOptionId(v.label))) g.options.push({ id: variantOptionId(v.label), label: v.label, price_pence: v.price_pence ?? null })
      }
      out.set('variants', g)
    }
    for (const a of d.variant_groups || []) {
      const g = library.find(x => x.id === a.group_id)
      if (g && !out.has(g.id)) out.set(g.id, libraryChoice(g))
    }
  }
  return [...out.values()]
}

/** "Lemon pepper, BBQ, Atomic +£0.50. Choose 1" (charges only for options that add to the price). */
const askedText = c => c.options.map(o => o.label + (c.mode === 'extra' && o.price_pence > 0 ? ' +' + formatPrice(o.price_pence) : '')).join(', ') + '. ' + stepRule(c)

/** The deal's own charges, for the summary: "Atomic +£0.50, Garlic free", or "3 charges". */
function pricesText(ch, asked) {
  const ids = Object.keys(ch.prices || {}).filter(id => asked.options.some(o => o.id === id))
  if (!ids.length) return ''
  if (ids.length > 2) return ids.length + ' charges'
  return ids.map(id => asked.options.find(o => o.id === id).label + (ch.prices[id] > 0 ? ' +' + formatPrice(ch.prices[id]) : ' free')).join(', ')
}

/** "Lemon pepper", "2 x Ranch": what the deal picks itself (dealChoices() fixed: one option left). */
function fixedText(c) {
  const n = new Map()
  for (const id of c.fixed || []) {
    const label = c.options.find(o => o.id === id)?.label || ''
    n.set(label, (n.get(label) || 0) + 1)
  }
  return [...n].map(([l, k]) => (k > 1 ? k + ' x ' : '') + l).join(', ')
}

/** A group as the deal asks it (null = not asked). */
function dealGroup(group, change, library) {
  return dealChoices([group], change ? { [group.key]: change } : null, id => {
    const g = library.find(x => x.id === id)
    return g ? libraryChoice(g) : null
  })[0] || null
}

/** "Flavour: 3 of 4. Dip: not asked. Sauce: Meal sauce instead", or '' when the deal changes nothing. */
function dealSummary(o, groups, library) {
  const out = []
  for (const g of groups) {
    const ch = (o.groups || {})[g.key]
    if (!ch) continue
    const asked = dealGroup(g, ch, library)
    const rule = ch.min != null || ch.max != null ? (asked ? ', ' + stepRule(asked).toLowerCase() : '') : ''
    const priced = asked ? pricesText(ch, asked) : ''
    const charges = priced ? ', ' + priced : ''
    if (ch.use === 'off' || !asked) out.push(g.name + ': not asked')
    else if (asked.fixed) out.push(g.name + ': always ' + fixedText(asked) + charges)
    else if (ch.use === 'only') out.push(g.name + ': ' + asked.options.length + ' of ' + g.options.length + rule + charges)
    else if (ch.use === 'swap') out.push(g.name + ': ' + asked.name + ' instead' + rule + charges)
    else if (ch.min == null && ch.max == null) out.push(g.name + ': ' + (priced || stepRule(asked).toLowerCase()))
    else out.push(g.name + ': ' + stepRule(asked).toLowerCase() + charges)
  }
  return out.join('. ')
}

// The dish panel is a disabled fieldset for View users, which would disable
// a <button>: they still see the options, so this is a div with the button role.
function DealOptionsButton({ option, groups, library, onOpen }) {
  if (!groups.length) return null
  const summary = dealSummary(option, groups, library)
  return (
    <div role="button" tabIndex={0} onClick={onOpen} data-testid="combo-choice-options" data-changed={summary ? '1' : undefined}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
      className="mb-1 inline-flex items-start gap-2 text-sm rounded-lg border px-3 py-2 min-h-[48px] bg-background hover:bg-muted cursor-pointer touch-manipulation max-w-full">
      <SlidersHorizontal className="w-4 h-4 mt-0.5 shrink-0" />
      <span className="min-w-0">
        <span className="font-medium">Its options in this combo</span>
        <span className={cn('block', summary ? 'text-foreground' : 'text-muted-foreground')}>{summary || 'As on the dish'}</span>
      </span>
    </div>
  )
}

const DEAL_MODES = [['all', 'As on the dish'], ['off', 'Don\'t ask'], ['only', 'Only some'], ['swap', 'Another group']].map(([value, label]) => ({ value, label }))

/**
 * Options in this deal: each option group the choice's dishes have, asked
 * as on the dish, left out, with only some options, or another group from
 * the library instead (Make a copy for this deal copies the group and uses
 * the copy), and how many to choose. Changes go into the menu draft.
 */
function DealOptionsModal({ option, title, groups, library, readOnly, onChange, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const changes = option.groups || {}
  const setGroup = (key, next) => {
    const all = { ...changes }
    if (next) all[key] = next
    else delete all[key]
    onChange(normaliseDealGroups(all))
  }
  const copy = useMutation({
    mutationFn: id => api.post('/menus/variant-groups/' + id + '/copy'),
    onSuccess: (g, id) => {
      qc.invalidateQueries({ queryKey: ['menu-variant-groups'] })
      setGroup(id, { ...(changes[id] || {}), use: 'swap', group_id: g.id })
    },
  })
  return (
    <Modal wide title={title + ' in this combo'} onClose={onClose} dirty={false} testid="deal-options"
      footer={<>
        <Btn kind="main" onClick={onClose}>Done</Btn>
        {!readOnly && <span className="flex-1 self-center text-sm text-muted-foreground">Save the menu afterwards to keep them.</span>}
      </>}>
      <p className="text-sm text-muted-foreground">
        What this dish asks inside the combo, and what its options cost extra. A copied group&apos;s own options are changed in{' '}
        <a href="/menus/variant-groups" target="_blank" rel="noreferrer" className="underline">Dish options</a>, which opens beside this.
      </p>
      <fieldset disabled={readOnly} className="space-y-3 min-w-0">
        {groups.map(g => (
          <DealGroupRow key={g.key} group={g} change={changes[g.key] || null} library={library}
            copying={copy.isPending && copy.variables === g.key} onCopy={() => copy.mutate(g.key)}
            onChange={next => setGroup(g.key, next)} />
        ))}
        <ErrorNote error={copy.error} />
      </fieldset>
    </Modal>
  )
}

function DealGroupRow({ group, change, library, copying, onCopy, onChange }) {
  const use = change?.use || 'all'
  // Another group is kept once one is picked; until then the row waits for it.
  const [waiting, setWaiting] = useState(false)
  const mode = waiting && use !== 'swap' ? 'swap' : use
  const limits = { ...(change?.min != null ? { min: change.min } : {}), ...(change?.max != null ? { max: change.max } : {}) }
  // The deal's prices stay with the dish's own options (a swap asks another group's).
  const keep = { ...limits, ...(change?.prices && use !== 'swap' ? { prices: change.prices } : {}) }
  const pick = m => {
    setWaiting(false)
    if (m === 'all') onChange({ use: 'all', ...keep })
    else if (m === 'off') onChange({ use: 'off' })
    else if (m === 'only') onChange({ use: 'only', option_ids: use === 'only' ? change.option_ids : group.options.map(o => o.id), ...keep })
    else if (use !== 'swap') setWaiting(true)
  }
  const swapTo = library.find(g => g.id === change?.group_id) || null
  const asked = mode === 'swap' && use !== 'swap' ? null : dealGroup(group, change, library)
  // The options the deal asks before its own prices: what each one costs without them.
  const plain = asked && change?.prices ? dealGroup(group, { ...change, prices: null }, library) : asked
  const others = library.filter(g => g.id !== group.key)
  const setLimit = (k, v) => onChange({ ...change, use, [k]: v === '' ? undefined : Number(v) })
  // How many the group asks before the deal's own how many.
  const base = use === 'swap' && swapTo ? libraryChoice(swapTo) : group
  const ids = change?.option_ids || []
  return (
    <div className="rounded-xl bg-muted p-4 space-y-3" data-testid="deal-group" data-key={group.key} data-use={mode}>
      <div>
        <p className="text-base font-extrabold">{group.name}</p>
        <p className="text-sm text-muted-foreground">On the dish: {askedText(group)}</p>
      </div>
      <Segmented value={mode} label={'How the combo asks ' + group.name} onChange={pick} options={DEAL_MODES} />
      {mode === 'only' && (
        <Field label="Which ones" hint="At least one stays.">
          <div className="grid sm:grid-cols-2 gap-x-6" role="group" aria-label={'Options of ' + group.name + ' in the combo'}>
            {group.options.map(o => {
              const on = ids.includes(o.id)
              return <Check key={o.id} checked={on} disabled={on && ids.length === 1} testid="deal-option" label={o.label}
                onChange={() => onChange({ ...change, option_ids: on ? ids.filter(x => x !== o.id) : group.options.map(x => x.id).filter(x => x === o.id || ids.includes(x)) })} />
            })}
          </div>
        </Field>
      )}
      {mode === 'swap' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Pick value={change?.group_id || ''} label={'Group the combo asks instead of ' + group.name} data-testid="deal-swap" className="max-w-full"
              onChange={v => { if (v) { setWaiting(false); onChange({ use: 'swap', group_id: v, ...limits, ...(v === change?.group_id && change?.prices ? { prices: change.prices } : {}) }) } }}
              options={[{ value: '', label: 'Choose a group' }, ...others.map(g => ({ value: g.id, label: g.name })), ...(change?.group_id && !swapTo ? [{ value: change.group_id, label: 'A group that is gone' }] : [])]} />
            {group.key !== 'variants' && (
              <Btn busy={copying} onClick={onCopy} data-testid="deal-copy">{!copying && <Copy className="w-4 h-4" />} Copy {group.name} for this combo</Btn>
            )}
          </div>
          {change?.group_id && !swapTo && <Note>That group was deleted: the combo leaves {group.name} out until you choose another.</Note>}
        </div>
      )}
      {mode !== 'off' && !(mode === 'swap' && use !== 'swap') && (
        <div className="flex items-center gap-2 text-sm flex-wrap">
          At least
          <Pick value={change?.min ?? ''} label={'At least, ' + group.name} data-testid="deal-min" onChange={v => setLimit('min', v)}
            options={[{ value: '', label: 'As the group, ' + base.min }, ...upTo(0, 10)]} />
          at most
          <Pick value={change?.max ?? ''} label={'At most, ' + group.name} data-testid="deal-max" onChange={v => setLimit('max', v)}
            options={[{ value: '', label: 'As the group, ' + base.max }, ...upTo(1, 10)]} />
        </div>
      )}
      {plain && (
        <DealPrices group={plain} prices={change?.prices || {}}
          onChange={prices => onChange({ ...(change || {}), use, prices })} />
      )}
      <p className="text-sm" data-testid="deal-asked" data-fixed={asked?.fixed ? '1' : undefined}>
        {mode === 'swap' && use !== 'swap' ? <span className="text-muted-foreground">Choose the group to ask instead.</span>
          : asked?.fixed ? <><span className="font-medium">In the combo:</span> {asked.name !== group.name ? asked.name + ': ' : ''}always {fixedText(asked)}. Guests aren't asked: it's picked for them.</>
          : asked ? <><span className="font-medium">In the combo:</span> {asked.name !== group.name ? asked.name + ': ' : ''}{askedText(asked)}</>
            : <span className="text-muted-foreground">Not asked in the combo.</span>}
      </p>
      {asked && !asked.fixed && asked.options.length === 1 && asked.min === 0 && (
        <p className="text-sm text-muted-foreground" data-testid="deal-one-optional">
          One option is left and nobody has to pick it, so guests are still asked. Set at least 1 to put it in without asking.
        </p>
      )}
    </div>
  )
}

/**
 * The deal's own extra charge for each option it asks (prices: option id ->
 * pence, shared/combos.js dealChoices()). Empty is as on the dish: an extra
 * option's own charge; an option that sets the dish's price is in the
 * deal's price. Folded away until a price is set; the toggle is a div so
 * View users (a disabled fieldset) can still open it.
 */
function DealPrices({ group, prices, onChange }) {
  const set = Object.keys(prices).filter(id => group.options.some(o => o.id === id))
  const [open, setOpen] = useState(set.length > 0)
  const put = (id, p) => {
    const next = { ...prices }
    if (p == null || p < 0) delete next[id]
    else next[id] = p
    onChange(next)
  }
  const extra = group.mode === 'extra'
  const toggle = () => setOpen(o => !o)
  return (
    <div data-testid="deal-prices" data-open={open ? '1' : undefined}>
      <div role="button" tabIndex={0} aria-expanded={open} onClick={toggle} data-testid="deal-prices-toggle"
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }}
        className="inline-flex items-center gap-1.5 text-sm font-medium min-h-[48px] cursor-pointer select-none touch-manipulation">
        {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        What they add to the price
        <span className="font-normal text-muted-foreground">{set.length ? set.length + ' set' : 'as on the dish'}</span>
      </div>
      {open && (
        <div className="mt-1 space-y-1.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {group.options.map(o => {
              const own = extra && o.price_pence > 0 ? '+' + formatPrice(o.price_pence) : '+£0.00'
              return (
                <label key={o.id} className="flex items-center gap-2 min-h-[44px] min-w-0" data-testid="deal-price" data-option={o.id}>
                  <span className="flex-1 min-w-0 break-words text-sm">{o.label}</span>
                  <PriceInput pence={prices[o.id] ?? null} onChange={p => put(o.id, p)} placeholder={own}
                    className="w-24 tabular-nums" aria-label={'Extra charge in the combo for ' + o.label} />
                </label>
              )
            })}
          </div>
          <p className="text-sm text-muted-foreground">
            Added to the combo&apos;s price when it is picked. 0.00 makes it free. Empty is as on the dish
            {extra ? ', the amount shown grey in the box.' : ', which adds nothing: the combo\'s price takes the place of the dish\'s.'}
          </p>
        </div>
      )}
    </div>
  )
}

function DishPicker({ dishes, chosen, onToggle, onClose }) {
  const [q, setQ] = useState('')
  const shown = dishes.filter(d => !q.trim() || (d.name || '').toLowerCase().includes(q.trim().toLowerCase()))
  const bySection = []
  for (const d of shown) {
    let g = bySection.find(x => x.id === d.section_id)
    if (!g) bySection.push(g = { id: d.section_id, title: d.section_title, items: [] })
    g.items.push(d)
  }
  return (
    <Modal title="Which dishes?" onClose={onClose} dirty={false} testid="combo-dishes"
      footer={<Btn kind="main" onClick={onClose}>{chosen.size ? 'Use ' + chosen.size + (chosen.size === 1 ? ' dish' : ' dishes') : 'Done'}</Btn>}>
      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a dish" aria-label="Find a dish" className={cn(inputCls, 'pl-9')} autoFocus={!navigator.maxTouchPoints} />
      </label>
      {bySection.map(g => (
        <div key={g.id}>
          <p className="text-sm font-extrabold">{g.title || 'No name'}</p>
          <div className="grid sm:grid-cols-2 gap-x-6">
            {g.items.map(d => <Check key={d.id} checked={chosen.has(d.id)} onChange={v => onToggle(d.id, v)} label={d.name || 'No name'} />)}
          </div>
        </div>
      ))}
      {!bySection.length && <p className="text-sm text-muted-foreground">{dishes.length ? 'No dish matches that.' : 'This menu has no dishes yet.'}</p>}
    </Modal>
  )
}
