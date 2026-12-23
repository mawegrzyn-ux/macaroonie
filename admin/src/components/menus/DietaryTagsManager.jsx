// Tenant-wide menu tags, shown next to dishes across every menu. Lives at
// /menus/dietary-tags. Two lists (migration 145):
//   Allergens     the 14 standard allergens plus any of the tenant's own;
//                 a dish has each at a level (contains / may contain /
//                 can be removed), set in the dish panel or the Allergen
//                 matrix
//   Dietary tags  vegan, gluten-free, spicy...: a dish has it or not
// Each list drags to reorder (that's the order badges show in). Add and
// edit happen in one modal (TagModal), which also changes a tag's type,
// merges it into another tag, or deletes it (inline confirms).
// Below them, the Allergen notice card (migration 147) builds the notice
// shown under menus: its words and which tags its key lists
// (menu_dietary_tags.in_key).

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check as Tick, ChevronRight, EyeOff, Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { STANDARD_ALLERGENS, noticeOf } from '@shared/menuTags.js'
import { Swatch, useThemeColours } from '@/components/ColourPicker'
import {
  Ask, Btn, Chip, ConfirmDelete, ErrorNote, Field, Modal, Note, PageHeader, SaveRow, Section, Segmented, SortableRows, ViewOnly, inputCls,
} from '@/components/kit'
import { Fold } from './Fold'
import { tagsSentence } from './menuWords'

const EMPTY = { code: '', label: '', glyph: '', colour: '#7a1a26', show_on_menu: true }
const SWATCHES = ['#7a1a26', '#b91c1c', '#c2410c', '#a16207', '#4d7c0f', '#15803d', '#0f766e', '#1d4ed8', '#6d28d9', '#374151']
const slug = (v) => v.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16)

export const KIND_LABELS = { allergen: 'Allergen', dietary: 'Diet tag' }

/** Every tag of the tenant, dietary tags first (the order dishes show them in). */
export function useMenuTags() {
  const api = useApi()
  return useQuery({
    queryKey: ['dietary-tags'],
    queryFn:  () => api.get('/menus/dietary/all'),
  })
}

function refreshTags(qc) {
  qc.invalidateQueries({ queryKey: ['dietary-tags'] })
  qc.invalidateQueries({ queryKey: ['menu'] })
  qc.invalidateQueries({ queryKey: ['allergen-matrix'] })
  qc.invalidateQueries({ queryKey: ['allergen-notice'] })
}

export function DietaryTagsManager({ perm }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { canManage } = perm
  const { data: tags = [], isLoading, isSuccess, error } = useMenuTags()
  const [editing, setEditing] = useState(null)   // null | { kind } (new) | tag row

  const allergens = tags.filter(t => t.kind === 'allergen')
  const dietary   = tags.filter(t => t.kind !== 'allergen')
  const haveKeys  = new Set(tags.map(t => t.standard_key).filter(Boolean))
  const missing   = STANDARD_ALLERGENS.filter(a => !haveKeys.has(a.key))
  const none      = missing.length === STANDARD_ALLERGENS.length

  const reorder = useMutation({
    mutationFn: (ids) => api.patch('/menus/dietary/reorder', { ids }),
    onSettled:  () => refreshTags(qc),
  })
  const addStandard = useMutation({
    mutationFn: () => api.post('/menus/dietary/standard-allergens', {}),
    onSuccess:  () => refreshTags(qc),
  })

  const row = (t) => {
    const words = (
      <>
        <TagChip tag={t} size="h-9 min-w-9 text-sm" />
        <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold">
          <span className="break-words min-w-0">{t.label}</span>
          {t.show_on_menu === false && <Chip><EyeOff className="w-3.5 h-3.5" /> Left off menus</Chip>}
          {t.kind === 'allergen' && !t.standard_key && <Chip>Your own</Chip>}
        </span>
      </>
    )
    if (!canManage) return <div className="flex items-center gap-3 min-h-[48px] px-2" data-testid="tag-row" data-tag={t.label}>{words}</div>
    return (
      // kit-ok: a whole row that opens
      <button type="button" onClick={() => setEditing(t)} data-testid="tag-row" data-tag={t.label}
        className="w-full flex items-center gap-3 px-2 min-h-[48px] text-left rounded-lg hover:bg-muted touch-manipulation">
        {words}
        <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
      </button>
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Allergen and diet tags" says={isSuccess ? tagsSentence(allergens.length, dietary.length, missing.length) : ' '}><ViewOnly perm={perm} /></PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-6">
          <ErrorNote error={error || reorder.error || addStandard.error} />
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {isSuccess && <>
            {missing.length > 0 && (
              <Note testid="tags-missing">
                <span className="flex flex-wrap items-center gap-3">
                  <span className="flex-1 basis-64">{none ? 'The 14 allergens you must be able to tell guests about aren\'t here yet.' : 'Missing, of the 14 you must be able to tell guests about: ' + missing.map(a => a.label).join(', ') + '.'}</span>
                  {canManage && <Btn kind={none ? 'main' : 'plain'} className="text-foreground" busy={addStandard.isPending} onClick={() => addStandard.mutate()}>{none ? 'Add all 14' : 'Add ' + (missing.length === 1 ? 'it' : 'them')}</Btn>}
                </span>
              </Note>
            )}
            <div className="grid lg:grid-cols-2 gap-6 items-start">
              <Section title="Allergens" hint="A dish contains it, may contain it, or can be made without it."
                actions={canManage && <Btn onClick={() => setEditing({ kind: 'allergen' })}><Plus className="w-4 h-4" /> Add an allergen</Btn>}>
                {allergens.length > 0
                  ? <SortableRows items={allergens} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={row} />
                  : <p className="text-sm text-muted-foreground">No allergens yet.</p>}
              </Section>
              <Section title="Diet tags" hint="Vegan, gluten-free, spicy: a dish has it or it doesn't."
                actions={canManage && <Btn onClick={() => setEditing({ kind: 'dietary' })}><Plus className="w-4 h-4" /> Add a diet tag</Btn>}>
                {dietary.length > 0
                  ? <SortableRows items={dietary} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={row} />
                  : <p className="text-sm text-muted-foreground">No diet tags yet.</p>}
                <p className="text-sm text-muted-foreground">Menus show the badges in this order, diet tags first.{canManage && ' Drag to change it.'}</p>
              </Section>
            </div>
            <AllergenNoticeCard tags={tags} canManage={canManage} />
          </>}
        </div>
      </div>
      {editing && (
        <TagModal tag={editing.id ? editing : null} kind={editing.kind || 'dietary'} tags={tags}
          onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

// ── Allergen notice ─────────────────────────────────────────
// The notice under menus: title, text, the key (ticked tags, only the
// ones a menu uses or all of them), the note explaining the asterisk and
// a line for online ordering only. One draft, one Save.
// The key ticks are kept as changes on top of each tag's in_key, so a tag
// added while the draft is open keeps its own setting.
const NOTICE_FIELDS = ['title', 'body', 'removable_note', 'ordering_text', 'used_only']

function AllergenNoticeCard({ tags, canManage }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: notice, isLoading } = useQuery({
    queryKey: ['allergen-notice'],
    queryFn:  () => api.get('/menus/allergen-notice'),
  })
  const [draft, setDraft] = useState(null)       // null = no changes; else { ...fields, keyChanges: { id: bool } }
  const base = noticeOf(notice)
  const form = { ...base, keyChanges: {}, ...(draft || {}) }
  const inKey = (t) => form.keyChanges[t.id] ?? (t.in_key !== false)
  const set = (k, v) => setDraft(d => ({ ...base, keyChanges: {}, ...(d || {}), [k]: v }))
  const setKey = (changes) => setDraft(d => {
    const cur = { ...base, keyChanges: {}, ...(d || {}) }
    return { ...cur, keyChanges: { ...cur.keyChanges, ...changes } }
  })

  const shown = tags.filter(t => t.show_on_menu !== false)
  const keyChanged = Object.entries(form.keyChanges).some(([id, v]) => {
    const t = tags.find(x => x.id === id)
    return t && v !== (t.in_key !== false)
  })
  const dirty = !!draft && (keyChanged || NOTICE_FIELDS.some(k => form[k] !== base[k]))
  const valid = form.removable_note.trim().length > 0

  const save = useMutation({
    mutationFn: () => api.put('/menus/allergen-notice', {
      ...Object.fromEntries(NOTICE_FIELDS.map(k => [k, form[k]])),
      key_tag_ids: tags.filter(inKey).map(t => t.id),
    }),
    // The saved notice is read again before the draft goes, so the words don't flick back.
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['allergen-notice'] }); refreshTags(qc) },
  })
  const saved = save.isSuccess && !dirty
  useEffect(() => { if (saved) setDraft(null) }, [saved])

  const keyTags = shown.filter(inKey)
  const groups = [
    ['Diet tags', tags.filter(t => t.kind !== 'allergen')],
    ['Allergens', tags.filter(t => t.kind === 'allergen')],
  ].filter(([, list]) => list.length)

  return (
    <Section title="The allergy notice under your menus" testid="allergy-notice"
      hint="On the website, online ordering, the dietary list, and printed menus with an Allergies & Diet note at the foot.">
      {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /> : (
        <div className="grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-6 items-start">
          <fieldset disabled={!canManage} className="min-w-0 space-y-4">
            <Field label="Title" hint="Empty for no title.">
              <input value={form.title} maxLength={100} onChange={e => set('title', e.target.value)} placeholder="Allergies & Diet" className={inputCls} />
            </Field>
            <Field label="What it says">
              <textarea value={form.body} rows={3} maxLength={1000} onChange={e => set('body', e.target.value)} className={cn(inputCls, 'h-auto py-2')}
                placeholder="Please tell us about any allergies or dietary needs before you order." />
            </Field>
            <Field group label="Badges it explains" hint="Tap one to put it in or leave it out.">
              <div className="space-y-3">
                {groups.map(([label, list]) => {
                  const can = list.filter(t => t.show_on_menu !== false)
                  return (
                    <div key={label} className="space-y-1.5">
                      <div className="flex items-center gap-1">
                        <span className="text-sm text-muted-foreground flex-1">{label}</span>
                        <Btn kind="quiet" onClick={() => setKey(Object.fromEntries(can.map(t => [t.id, true])))} aria-label={'All ' + label}>All</Btn>
                        <Btn kind="quiet" onClick={() => setKey(Object.fromEntries(can.map(t => [t.id, false])))} aria-label={'No ' + label}>None</Btn>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {can.map(t => {
                          const on = inKey(t)
                          return (
                            // kit-ok: a badge that is on or off, drawn as guests see it
                            <button key={t.id} type="button" aria-pressed={on} onClick={() => setKey({ [t.id]: !on })}
                              className={cn('inline-flex items-center gap-2 rounded-lg border pl-2 pr-3 min-h-[48px] text-sm touch-manipulation bg-background',
                                on ? 'border-foreground font-semibold' : 'text-muted-foreground opacity-70')}>
                              <TagChip tag={t} size="h-7 min-w-7" />{t.label}{on && <Tick className="w-4 h-4" />}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                {groups.length === 0 && <p className="text-sm text-muted-foreground">No tags yet.</p>}
              </div>
            </Field>
            <Field group label="Each menu explains">
              <Segmented value={form.used_only} label="Each menu explains" onChange={v => set('used_only', v)}
                options={[{ value: true, label: 'Only the ones its dishes use' }, { value: false, label: 'All of them' }]} />
            </Field>
            <Field label="What the * means" hint="On a dish that can be made without an allergen.">
              <input value={form.removable_note} maxLength={100} onChange={e => set('removable_note', e.target.value)} className={inputCls} />
            </Field>
            <Field label="One more line, on online ordering only" hint="The venue's phone number follows it. Empty for none.">
              <input value={form.ordering_text} maxLength={300} onChange={e => set('ordering_text', e.target.value)} className={inputCls} />
            </Field>
            {canManage && (
              <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} disabled={!valid} testid="notice-save"
                refused={dirty && !valid ? <span className="text-amber-800">Say what the * means.</span> : null}>
                {dirty && <Btn onClick={() => setDraft(null)} disabled={save.isPending}>Undo the changes</Btn>}
              </SaveRow>
            )}
          </fieldset>
          <div className="lg:sticky lg:top-2 space-y-1">
            <p className="text-sm font-medium">What guests see</p>
            <div className="rounded-xl bg-background p-4 text-sm space-y-2">
              {form.title && <p className="text-base font-semibold">{form.title}</p>}
              {form.body && <p className="whitespace-pre-line">{form.body}</p>}
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                {keyTags.map(t => (
                  <span key={t.id} className="inline-flex items-center gap-1.5"><TagChip tag={t} size="h-5 min-w-5 text-[10px]" /> {t.label}</span>
                ))}
                <span>* {form.removable_note || '...'}</span>
              </div>
            </div>
            {form.used_only && keyTags.length > 0 && <p className="text-sm text-muted-foreground">Each menu shows only the badges its dishes use.</p>}
          </div>
        </div>
      )}
    </Section>
  )
}

export function TagChip({ tag, size = 'w-7 h-7', star = false }) {
  return (
    <span className={`inline-flex items-center justify-center text-xs font-bold rounded shrink-0 px-1 ${size}`}
      style={{ background: tag.colour, color: '#fff', minWidth: '1.75rem' }}>
      {tag.glyph || '?'}{star && <span className="self-start text-[0.85em] ml-px">*</span>}
    </span>
  )
}

function TagModal({ tag, kind: newKind, tags, onClose }) {
  const api = useApi()
  const qc  = useQueryClient()
  const theme = useThemeColours()
  const isNew = !tag
  const start = isNew
    ? { ...EMPTY, kind: newKind }
    : { code: tag.code, label: tag.label, glyph: tag.glyph, colour: tag.colour, kind: tag.kind || 'dietary', show_on_menu: tag.show_on_menu !== false }
  const [form, setForm] = useState(start)
  // New tags get a code from the name until the code is typed by hand.
  const [codeTouched, setCodeTouched] = useState(!isNew)
  const [mergeInto, setMergeInto] = useState('')
  const [asking, setAsking] = useState(false)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const sameKind = tags.filter(t => t.kind === form.kind).length
  const done = { onSuccess: () => { refreshTags(qc); onClose() } }
  const save = useMutation({
    mutationFn: () => isNew ? api.post('/menus/dietary', { ...form, sort_order: sameKind }) : api.patch(`/menus/dietary/${tag.id}`, form), ...done,
  })
  const del = useMutation({ mutationFn: () => api.delete(`/menus/dietary/${tag.id}`), ...done })
  const merge = useMutation({ mutationFn: () => api.post(`/menus/dietary/${tag.id}/merge`, { into_id: mergeInto }), ...done })

  const dirty = ['code', 'label', 'glyph', 'colour', 'kind', 'show_on_menu'].some(k => form[k] !== start[k])
  const valid = form.code && form.label.trim() && form.glyph.trim()
  const target = tags.find(t => t.id === mergeInto)
  const others = isNew ? [] : tags.filter(t => t.id !== tag.id)
  const allergen = form.kind === 'allergen'

  return (
    <Modal title={isNew ? (allergen ? 'New allergen' : 'New diet tag') : tag.label} onClose={onClose} dirty={dirty}
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!valid || !dirty} onClick={() => save.mutate()}>{isNew ? 'Add it' : 'Save'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {!isNew && <span className="ml-auto"><ConfirmDelete big text="Delete" confirmLabel="Yes, delete it" disabled={del.isPending} onConfirm={() => del.mutate()} message="It comes off every dish." /></span>}
      </>}>
      <div className="flex items-end gap-3">
        <span className="h-12 flex items-center"><TagChip tag={form} size="h-12 min-w-12 text-base" /></span>
        <Field label="Name, as guests see it" className="flex-1">
          <input value={form.label} autoFocus={isNew} placeholder={allergen ? 'e.g. Sesame' : 'e.g. Gluten-free'} className={inputCls}
            onChange={e => { set('label', e.target.value); if (!codeTouched) set('code', slug(e.target.value)) }} />
        </Field>
        <Field label="On the badge">
          <input value={form.glyph} maxLength={8} placeholder={allergen ? 'Se' : 'GF'} onChange={e => set('glyph', e.target.value)} className={cn(inputCls, 'w-24')} />
        </Field>
      </div>
      <Field group label="Colour">
        {theme.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 mb-2" role="group" aria-label="Website colours">
            {theme.map(s => (
              <Swatch key={s.key} hex={s.hex} label={'Website ' + s.label.toLowerCase()} size="lg"
                active={form.colour?.toLowerCase() === s.hex} onClick={() => set('colour', s.hex)} />
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1">
          {SWATCHES.map(c => <Swatch key={c} hex={c} label={c} size="lg" active={form.colour?.toLowerCase() === c} onClick={() => set('colour', c)} />)}
          {/* kit-ok: the device's own colour picker */}
          <input type="color" value={form.colour} onChange={e => set('colour', e.target.value)}
            className="w-12 h-12 border rounded-lg cursor-pointer" title="Another colour" aria-label="Another colour" />
        </div>
      </Field>
      <Field group label="On your menus" hint={form.show_on_menu ? 'Guests see the badge beside the dish.'
        : 'Guests don\'t see it on the website, printed menus or online ordering. The Allergy check and Allergens by dish still have it.'}>
        <Segmented value={form.show_on_menu} label="On your menus" onChange={v => set('show_on_menu', v)}
          options={[{ value: true, label: 'Shown' }, { value: false, label: 'Left off' }]} />
      </Field>
      <Field group label="What it is" hint={tag?.standard_key ? 'One of the 14 the law names, so it stays an allergen.'
        : allergen ? 'A dish contains it, may contain it, or can be made without it.'
          : 'A dish has it or not.' + (!isNew && start.kind === 'allergen' ? ' It stays on every dish that has it at any level.' : '')}>
        <Segmented value={form.kind} label="What it is" onChange={k => set('kind', k)}
          options={['allergen', 'dietary'].map(k => ({ value: k, label: KIND_LABELS[k], disabled: !!tag?.standard_key && k === 'dietary' }))} />
      </Field>
      <Fold id="tag-more" title={isNew ? 'Its short code' : 'Its short code, or join it to another tag'} says={form.code || 'Made from the name'}>
        <Field label="Short code" hint="For files and links, e.g. gf. Letters, numbers, - and _.">
          <input value={form.code} maxLength={16} className={cn(inputCls, 'w-48')}
            onChange={e => { setCodeTouched(true); set('code', e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '')) }} />
        </Field>
        {others.length > 0 && !asking && (
          <Field label="Two tags for the same thing?" hint={'Every dish with ' + tag.label + ' gets the one you pick, and ' + tag.label + ' is deleted.'}>
            <span className="flex flex-wrap gap-2">
              <select value={mergeInto} onChange={e => setMergeInto(e.target.value)} className={cn(inputCls, 'flex-1 min-w-[10rem]')} aria-label="Join it to">
                <option value="">Pick the one to keep</option>
                {['allergen', 'dietary'].map(k => (
                  <optgroup key={k} label={k === 'allergen' ? 'Allergens' : 'Diet tags'}>
                    {others.filter(t => t.kind === k).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </optgroup>
                ))}
              </select>
              <Btn disabled={!target} onClick={() => setAsking(true)}>Join them</Btn>
            </span>
          </Field>
        )}
        {asking && target && (
          <Ask title={'Move every dish from ' + tag.label + ' to ' + target.label + '?'} text={tag.label + ' is deleted. This can\'t be undone.'} yes={'Yes, use ' + target.label}
            busy={merge.isPending} onYes={() => merge.mutate()} onNo={() => setAsking(false)} />
        )}
      </Fold>
      <ErrorNote error={save.error || del.error || merge.error} />
    </Modal>
  )
}
