// Tenant-wide reusable variant option sets (Protein, Size…), attachable
// to any dish across any menu. Standalone manager — lives at
// /menus/variant-groups, not nested inside a specific menu's editor.
// Till fields (migration 156): pos_prefixes (the till offers No / Light /
// Extra / On the side for each option) and an option's child_group_id
// (pick it, then the till asks that group too, e.g. Steak -> Cooking).
// Migration 171: allow_repeat (the same option more than once, 2 x Extra
// cheese) and on_request (an optional group waits behind a button on the
// till and the ordering page instead of opening by itself).
// Migration 172 (self-order kiosks): kiosk_display (grid / list / slider /
// spin wheel, empty = the kiosk design's choice), scale_low / scale_high (the
// words at the ends of a level scale) and, per option, a picture, a line of
// words and a level (0-5 on that scale). Options drag into order.
// Migration 201: kiosk_pick_photo (null | split | corner: where the picks'
// pictures go on the dish's photo on kiosks; split = side by side with a
// torn edge between them).

// The page is the list, or one group (OptionGroupEditor). The words are
// optionWords.js.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ChevronDown, ChevronLeft, ChevronRight, Copy, GripVertical, Layers, Loader2, Plus, X } from 'lucide-react'
import { KIOSK_DISPLAYS, DISPLAY_LABELS, TILE_STYLES, TILE_LABELS, CHOICE_ENTRANCES } from '@shared/kiosk.js'
import { VARIATION_TYPES } from '@shared/procurement.js'
import { useApi } from '@/lib/api'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { PicturePick } from '@/components/media/PicturePick'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  Btn, Check, ConfirmDelete, EmptyPage, ErrorNote, Field, IconBtn, NumberBox, PageHeader, Pick, SaveRow, Section, Segmented, ViewOnly, inputCls,
} from '@/components/kit'
import { cn } from '@/lib/utils'
import { Fold } from './Fold'
import { PriceInput, PickScale, formatPrice } from './shared'
import { groupProblem, groupSays, kioskSays, optionExtras, optionsSentence } from './optionWords'

let keySeq = 0
const newKey = () => 'o' + (++keySeq) + '-' + Date.now().toString(36)
const newOption = () => ({ _key: newKey(), label: '', price_pence: 0, child_group_id: null, image_url: null, photo_url: null, description: '', level: null })

function emptyGroup() {
  return {
    name: '', display_name: '', price_mode: 'base', min_select: 1, max_select: 1, pos_prefixes: false, allow_repeat: false, on_request: false,
    kiosk_display: null, scale_low: '', scale_high: '', kiosk_pick_photo: null, kiosk_pick_scale: null,
    kiosk_tiles: null, kiosk_pictures: null, kiosk_entrance: null, variation_type: null, options: [newOption()],
  }
}

const draftOf = g => ({
  id: g.id,
  name: g.name,
  display_name: g.display_name || '',
  price_mode: g.price_mode || 'base',
  min_select: g.min_select ?? 1,
  max_select: g.max_select ?? 1,
  pos_prefixes: !!g.pos_prefixes,
  allow_repeat: !!g.allow_repeat,
  on_request: !!g.on_request,
  kiosk_display: g.kiosk_display || null,
  scale_low: g.scale_low || '',
  scale_high: g.scale_high || '',
  kiosk_pick_photo: g.kiosk_pick_photo || null,
  kiosk_pick_scale: g.kiosk_pick_scale ?? null,
  kiosk_tiles: g.kiosk_tiles || null,
  kiosk_pictures: g.kiosk_pictures ?? null,
  kiosk_entrance: g.kiosk_entrance || null,
  variation_type: g.variation_type || null,
  options: (g.options || []).map(o => ({ ...o, _key: o.id || newKey(), description: o.description || '' })),
})

// What the server is sent. The list's order is kept.
const payloadOf = (draft, sort_order) => ({
  name: draft.name.trim(),
  display_name: (draft.display_name || '').trim() || null,
  // Web ordering: how the price works and how many a guest picks.
  price_mode: draft.price_mode || 'base',
  min_select: Math.max(0, Number(draft.min_select ?? 1)),
  max_select: Math.max(1, Number(draft.max_select ?? 1)),
  pos_prefixes: !!draft.pos_prefixes,
  allow_repeat: !!draft.allow_repeat,
  on_request: !!draft.on_request && Number(draft.min_select ?? 1) === 0,
  kiosk_display: draft.kiosk_display || null,
  scale_low: (draft.scale_low || '').trim() || null,
  scale_high: (draft.scale_high || '').trim() || null,
  kiosk_pick_photo: draft.kiosk_pick_photo || null,
  kiosk_pick_scale: draft.kiosk_pick_photo === 'corner' ? (draft.kiosk_pick_scale ?? null) : null,
  kiosk_tiles: draft.kiosk_tiles || null,
  kiosk_pictures: draft.kiosk_pictures ?? null,
  kiosk_entrance: draft.kiosk_entrance || null,
  variation_type: draft.variation_type || null,
  sort_order,
  options: (draft.options || [])
    .filter(o => o.label.trim())
    .map((o, i) => ({
      id: o.id,
      label: o.label.trim(),
      price_pence: o.price_pence ?? 0,
      child_group_id: o.child_group_id || null,
      image_url: o.image_url || null,
      photo_url: o.photo_url || null,
      description: (o.description || '').trim() || null,
      level: o.level ?? null,
      sort_order: i,
    })),
})

const LEVELS = [0, 1, 2, 3, 4, 5]

// One of an option's two kiosk pictures with a word under it: Tile (the
// choice's own tile) and On dish (on or in place of the dish's photo, with
// the group's Split photo on; none = the tile picture).
export function OptionPicture({ caption, url, onChange, label, testId, disabled = false, scope = 'menu:option' }) {
  return (
    <span className="flex flex-col items-center shrink-0 mr-3">
      <PicturePick url={url || null} onChange={onChange} scope={scope} size="sm" label={label} testId={testId} disabled={disabled} />
      <span className="text-xs leading-tight text-muted-foreground mt-0.5">{caption}</span>
    </span>
  )
}

function OptionRow({ o, groups, draftId, readOnly, onPatch, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: o._key, disabled: readOnly })
  const [more, setMore] = useState(false)
  const others = groups.filter(g => g.id !== draftId)
  const says = optionExtras(o, groups)
  const flip = () => setMore(m => !m)
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className="bg-background px-2 py-1.5" data-testid="vg-option">
      <div className="flex items-center gap-2">
        {/* kit-ok: the grip of a list whose rows open, which SortableRows can't hold */}
        <button type="button" {...attributes} {...listeners} aria-label="Drag to reorder"
          className="w-11 h-12 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab active:cursor-grabbing touch-manipulation">
          <GripVertical className="w-4 h-4" />
        </button>
        <input value={o.label} onChange={e => onPatch({ label: e.target.value })} placeholder="e.g. Chicken" aria-label="Option" className={cn(inputCls, 'flex-1 min-w-0')} />
        <PriceInput pence={o.price_pence} onChange={pence => onPatch({ price_pence: pence ?? 0 })} placeholder="0.00" aria-label={'Price of ' + (o.label || 'this option')} className="w-24 tabular-nums" />
        <IconBtn icon={X} label={'Remove ' + (o.label || 'this option')} danger onClick={onRemove} />
      </div>
      <div className="pl-[3.25rem]">
        {/* Not a <button>: people with View open it too, and theirs is a disabled fieldset. */}
        <span role="button" tabIndex={0} aria-expanded={more} onClick={flip} data-testid="vg-option-more"
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip() } }}
          className="inline-flex items-center gap-1 min-h-[44px] text-sm text-muted-foreground cursor-pointer select-none touch-manipulation">
          {more ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          {says && !more ? 'Has ' + says : 'Picture, level and what it asks next'}
        </span>
        {more && (
          <div className="pb-2 space-y-3">
            <div className="flex flex-wrap items-start gap-2">
              <OptionPicture caption="On its tile" url={o.image_url} onChange={url => onPatch({ image_url: url })} label="picture on the choice's tile" testId="vg-option-image" />
              <OptionPicture caption="On the dish" url={o.photo_url} onChange={url => onPatch({ photo_url: url })} label="picture on the dish's photo" testId="vg-option-photo" />
              <Field label="A line of words on the kiosk" className="flex-1 min-w-[12rem]">
                <input value={o.description || ''} maxLength={300} onChange={e => onPatch({ description: e.target.value })} className={inputCls} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-3">
              <Field label="Level, like how hot it is">
                <Pick value={o.level ?? ''} label={'Level of ' + (o.label || 'this option')} onChange={v => onPatch({ level: v === '' ? null : Number(v) })}
                  options={[{ value: '', label: 'No level' }, ...LEVELS.map(n => ({ value: n, label: 'Level ' + n }))]} />
              </Field>
              {others.length > 0 && (
                <Field label="When it is picked, ask next">
                  <Pick value={o.child_group_id || ''} label={'Then ask, for ' + (o.label || 'this option')} onChange={v => onPatch({ child_group_id: v || null })}
                    options={[{ value: '', label: 'Nothing' }, ...others.map(g => ({ value: g.id, label: g.name }))]} />
                </Field>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// One kiosk look setting: null, the first, is as the kiosk design says.
const LookRow = ({ label, value, choices, onChange, testid, hint }) => (
  <Field group label={label} hint={hint}>
    <Segmented className="flex-wrap" value={value} label={label} onChange={onChange}
      options={choices.map(([k, l]) => ({ value: k, label: l, testid }))} />
  </Field>
)

const DESIGN_SAYS = 'As the design says'
const typeOf = key => VARIATION_TYPES.find(t => t.key === key) || null

function OptionGroupEditor({ start, groups, canManage, perm, onClose, onDeleted }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const [draft, setDraft] = useState(start)
  const [base, setBase] = useState(start)
  const set = patch => setDraft(d => ({ ...d, ...patch }))
  const patchOption = (key, patch) => setDraft(d => ({ ...d, options: d.options.map(o => (o._key === key ? { ...o, ...patch } : o)) }))
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    setDraft(d => {
      const from = d.options.findIndex(o => o._key === active.id)
      const to = d.options.findIndex(o => o._key === over.id)
      return from < 0 || to < 0 ? d : { ...d, options: arrayMove(d.options, from, to) }
    })
  }
  const order = draft.id ? (groups.find(g => g.id === draft.id)?.sort_order ?? 0) : groups.length
  const dirty = JSON.stringify(payloadOf(draft, order)) !== JSON.stringify(payloadOf(base, order))
  const problem = groupProblem(draft)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['menu-variant-groups'] })
    qc.invalidateQueries({ queryKey: ['menu'] })
  }
  const save = useMutation({
    mutationFn: d => (d.id ? api.patch(`/menus/variant-groups/${d.id}`, payloadOf(d, order)) : api.post('/menus/variant-groups', payloadOf(d, order))),
    // The group as it was saved is on the page: its options now have ids. What was typed meanwhile stays.
    onSuccess: (g, sent) => {
      refresh()
      const saved = draftOf(g)
      setBase(saved)
      setDraft(d => (d === sent ? saved : { ...d, id: saved.id, options: withIds(d.options, sent.options, saved.options) }))
    },
  })
  const del = useMutation({
    mutationFn: () => api.delete(`/menus/variant-groups/${draft.id}`),
    onSuccess: () => { refresh(); onDeleted() },
  })
  const hasLevels = draft.options.some(o => o.level != null)
  const optional = Number(draft.min_select ?? 1) === 0
  const what = draft.name.trim() || 'the group'

  return (
    <>
      <PageHeader title={draft.id ? base.name : 'New option group'} says={draft.id ? groupSays(base) : 'Name it, then say what a guest can pick.'}>
        <ViewOnly perm={perm} />
        <Btn onClick={() => leave(onClose)}><ChevronLeft className="w-4 h-4" /> All dish options</Btn>
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10" data-testid="vg-editor">
        <div className="max-w-3xl space-y-4">
          <ReadOnlyFieldset disabled={!canManage}>
            <div className="space-y-4">
              <Section>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Name, for your team">
                    <input value={draft.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. Protein" autoFocus={!draft.id} className={inputCls} />
                  </Field>
                  <Field label="What guests see" hint="Empty: the name for your team. A menu shows a new one once it is published.">
                    <input value={draft.display_name} maxLength={80} onChange={e => set({ display_name: e.target.value })}
                      placeholder={draft.name || 'e.g. Choose your protein'} data-testid="vg-display-name" className={inputCls} />
                  </Field>
                </div>
              </Section>

              <Section title="What can be picked" hint="Each one's name, and its price." bodyClass="space-y-3">
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <SortableContext items={draft.options.map(o => o._key)} strategy={verticalListSortingStrategy}>
                    <div className="rounded-xl divide-y overflow-hidden empty:hidden">
                      {draft.options.map(o => (
                        <OptionRow key={o._key} o={o} groups={groups} draftId={draft.id} readOnly={!canManage}
                          onPatch={patch => patchOption(o._key, patch)}
                          onRemove={() => setDraft(d => ({ ...d, options: d.options.filter(x => x._key !== o._key) }))} />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
                <Btn onClick={() => setDraft(d => ({ ...d, options: [...d.options, newOption()] }))} data-testid="vg-option-add"><Plus className="w-4 h-4" /> Add an option</Btn>
              </Section>

              <Section title="How it is picked">
                <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="How many are picked">
                  Pick at least
                  <NumberBox value={draft.min_select} min={0} max={20} onChange={v => set({ min_select: v ?? 0 })} ariaLabel="Pick at least" className="w-16" />
                  and at most
                  <NumberBox value={draft.max_select} min={1} max={20} onChange={v => set({ max_select: v ?? 1 })} ariaLabel="Pick at most" className="w-16" />
                </div>
                <Field group label="An option's price" hint={draft.price_mode === 'extra' ? 'For extras and toppings.' : 'For a protein or a size. An option at £0 keeps the dish\'s own price.'}>
                  <Segmented value={draft.price_mode} label="An option's price" onChange={v => set({ price_mode: v })}
                    options={[{ value: 'base', label: 'Is the dish\'s price' }, { value: 'extra', label: 'Is added to the dish' }]} />
                </Field>
                <div>
                  <Check checked={draft.allow_repeat} onChange={v => set({ allow_repeat: v })} label="The same option can be picked more than once"
                    hint='Like 2 x Extra cheese. Each one counts towards "at most" and is charged.' />
                  <Check checked={draft.on_request && optional} disabled={!optional} onChange={v => set({ on_request: v })} label="Wait behind a button, don't open by itself"
                    hint={optional ? 'On the till, the ordering page and kiosks, ' + what + ' waits behind a "+ ' + (draft.name.trim() || 'group') + '" button.' : 'Only for a group nobody has to pick from: at least 0.'} />
                </div>
              </Section>

              <Fold id="vg-till" title="On the till" says={draft.pos_prefixes ? 'Offers No, Light, Extra and On the side' : 'Each option as it is'} testid="vg-till">
                <Check checked={draft.pos_prefixes} onChange={v => set({ pos_prefixes: v })} label="Offer No, Light, Extra and On the side"
                  hint="For toppings and sauces. No and Light are free; Extra and On the side charge the option's price." />
              </Fold>

              <Fold id="vg-kiosk" title="On kiosks" says={kioskSays(draft)} testid="vg-kiosk">
                <p className="text-sm text-muted-foreground">
                  How this group looks on every kiosk. A kiosk design can still show it its own way (Kiosks, a design, Choices).
                </p>
                <LookRow label="How the options show" value={draft.kiosk_display || null} testid="vg-display"
                  hint="Grid and List suit most groups. The slider suits choices with a level, like heat; the spin wheel suits flavours."
                  choices={[[null, DESIGN_SAYS], ...KIOSK_DISPLAYS.map(k => [k, DISPLAY_LABELS[k]])]}
                  onChange={v => set({ kiosk_display: v })} />
                <LookRow label="Picture style" value={draft.kiosk_tiles || null} testid="vg-tiles"
                  choices={[[null, DESIGN_SAYS], ...TILE_STYLES.map(k => [k, TILE_LABELS[k]])]}
                  onChange={v => set({ kiosk_tiles: v })} />
                <LookRow label="Pictures or words" value={draft.kiosk_pictures ?? null} testid="vg-pictures"
                  choices={[[null, DESIGN_SAYS], [true, 'With pictures'], [false, 'Words only']]}
                  onChange={v => set({ kiosk_pictures: v })} />
                <LookRow label="How the options appear" value={draft.kiosk_entrance || null} testid="vg-entrance"
                  choices={[[null, DESIGN_SAYS], ...CHOICE_ENTRANCES.map(x => [x.key, x.label])]}
                  onChange={v => set({ kiosk_entrance: v })} />
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Words at the low end of the levels">
                    <input value={draft.scale_low} maxLength={40} onChange={e => set({ scale_low: e.target.value })} placeholder="e.g. No spice" className={inputCls} />
                  </Field>
                  <Field label="Words at the high end">
                    <input value={draft.scale_high} maxLength={40} onChange={e => set({ scale_high: e.target.value })} placeholder="e.g. Very spicy" className={inputCls} />
                  </Field>
                </div>
                <p className="text-sm text-muted-foreground">
                  {hasLevels && !draft.scale_low.trim() && !draft.scale_high.trim()
                    ? 'Your options have levels: add the words for the two ends to show the scale.'
                    : 'An option with a level (0 to 5) is marked with flames, or the design\'s own marks.'}
                </p>
                <LookRow label="Picks on the dish's photo" value={draft.kiosk_pick_photo || null} testid="vg-pick-photo"
                  hint={PICK_PHOTO[draft.kiosk_pick_photo] || 'The dish\'s photo stays as it is.'}
                  choices={[[null, 'No'], ['split', 'Split the photo'], ['corner', 'Small in the corner']]}
                  onChange={v => set({ kiosk_pick_photo: v })} />
                {draft.kiosk_pick_photo === 'corner' && (
                  <PickScale value={draft.kiosk_pick_scale ?? null} onChange={v => set({ kiosk_pick_scale: v })} testid="vg-pick-scale" />
                )}
              </Fold>

              <Fold id="vg-stock" title="Recipe and stock" says={typeOf(draft.variation_type)?.label || 'Not set'} testid="vg-stock">
                <LookRow label="What a pick does to the dish" value={draft.variation_type || null} testid="vg-variation-type"
                  hint={typeOf(draft.variation_type)?.hint || 'Whether a pick changes the dish\'s recipe, adds a side with a recipe of its own, or adds to the recipe.'}
                  choices={[[null, 'Not set'], ...VARIATION_TYPES.map(t => [t.key, t.label])]}
                  onChange={v => set({ variation_type: v })} />
              </Fold>
            </div>
          </ReadOnlyFieldset>
          {canManage && (
            <div className="flex flex-wrap items-center gap-3">
              <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(draft)} label={draft.id ? 'Save' : 'Add the group'} disabled={!!problem}
                refused={dirty && problem ? <span className="text-amber-800">{problem}</span> : null} testid="vg-save" />
              {draft.id && (
                <span className="ml-auto">
                  <ConfirmDelete big text="Delete this group" confirmLabel="Yes, delete it" disabled={del.isPending} onConfirm={() => del.mutate()} message="Every dish that has it loses it." />
                </span>
              )}
            </div>
          )}
          {canManage && <p className="text-sm text-muted-foreground" data-testid="vg-next">{TO_A_DISH} New names and prices here reach guests once the menus that use them are published.</p>}
          <ErrorNote error={del.error} />
        </div>
      </div>
    </>
  )
}

// Where a group goes next: nothing on this page puts it on a dish.
const TO_A_DISH = 'To give a group to a dish, open the dish on the Menus page and add it under Options.'

const PICK_PHOTO = {
  split: 'The picks take the photo\'s place: one fills it, two or three stand side by side. Give every option a picture of the same shape under "On the dish".',
  corner: 'Each pick\'s picture sits small on the dish\'s photo, and on the order line. It uses the picture under "On the dish", or the one on its tile.',
}

// The ids the server gave the options just added, put on what is still being typed.
function withIds(now, sent, saved) {
  const named = sent.filter(o => o.label.trim())
  const idOf = new Map(named.map((o, i) => [o._key, saved[i]?.id]))
  return now.map(o => (o.id || !idOf.get(o._key) ? o : { ...o, id: idOf.get(o._key) }))
}

export function VariantGroupsManager({ perm }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = perm
  const q = useQuery({ queryKey: ['menu-variant-groups'], queryFn: () => api.get('/menus/variant-groups') })
  const groups = q.data ?? []
  const [open, setOpen] = useState(null)   // the group being looked at, as a draft
  // A copy is made on the server with every setting and option, then opened
  // here so it can be renamed and changed.
  const copy = useMutation({
    mutationFn: id => api.post(`/menus/variant-groups/${id}/copy`),
    onSuccess: g => {
      qc.invalidateQueries({ queryKey: ['menu-variant-groups'] })
      setOpen(draftOf(g))
    },
  })

  if (open) {
    return <OptionGroupEditor key={open.id || 'new'} start={open} groups={groups} canManage={canManage} perm={perm} onClose={() => setOpen(null)} onDeleted={() => setOpen(null)} />
  }
  const add = canManage && <Btn kind="main" onClick={() => setOpen(emptyGroup())} data-testid="vg-new"><Plus className="w-4 h-4" /> New option group</Btn>
  return (
    <>
      <PageHeader title="Dish options" says={q.data ? optionsSentence(groups) : ' '}>
        <ViewOnly perm={perm} />
        {groups.length > 0 && add}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-3xl space-y-4">
          <ErrorNote error={q.error || copy.error} />
          {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {q.data && !groups.length && (
            <EmptyPage icon={Layers} title="No option groups yet" text="What a guest picks with a dish: a protein, a size, a sauce. Make a group once and give it to any dish on any menu.">{add}</EmptyPage>
          )}
          {groups.length > 0 && (
            <div className="rounded-xl border divide-y overflow-hidden" data-testid="vg-list">
              {groups.map(g => (
                <div key={g.id} className="flex items-center gap-1 pr-2 bg-background" data-testid="vg-group" data-group={g.name}>
                  {/* kit-ok: a whole row that opens */}
                  <button type="button" onClick={() => setOpen(draftOf(g))} className="flex-1 min-w-0 text-left px-4 py-3 min-h-[72px] touch-manipulation hover:bg-muted">
                    <span className="block text-base font-semibold break-words">{g.name}</span>
                    <span className="block text-sm text-muted-foreground break-words">
                      {(g.options || []).map(o => o.label + (o.price_pence ? ' ' + formatPrice(o.price_pence) : '')).join(', ') || 'Nothing to pick from yet'}
                    </span>
                    <span className="block text-sm text-muted-foreground">{groupSays(g)}</span>
                    {g.display_name && <span className="block text-sm text-muted-foreground break-words" data-testid="vg-shown-as">Guests see: {g.display_name}</span>}
                  </button>
                  {canManage && <IconBtn icon={Copy} label={'Copy ' + g.name} onClick={() => copy.mutate(g.id)} disabled={copy.isPending} />}
                  <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
                </div>
              ))}
            </div>
          )}
          {canManage && groups.length > 0 && <p className="text-sm text-muted-foreground">{TO_A_DISH}</p>}
        </div>
      </div>
    </>
  )
}
