// Allergen matrix: every dish of a menu against every allergen and
// dietary tag. Two views over the same data (GET /menus/:id/allergens,
// each dish's tags as { tag id: level }):
//   AllergenMatrixEditor  the Menus > Allergen matrix page: tap an allergen
//                         cell to cycle No / Contains / May contain / Can
//                         be removed, a dietary cell to toggle it; explicit
//                         Save (PUT, only the dishes changed). Publish
//                         allergen changes to all menus (remembered per
//                         device) makes Save publish every menu's allergens
//                         and dietary tags too, nothing else (PUT publish).
//   AllergenLookup        read-only lookup for the H&S Dashboard widget, the
//                         Overview tile and /mobile/allergens: search a
//                         dish, or filter by "has" / "free from" a tag.
//                         The Allergy check page (pages/Allergens.jsx) asks
//                         the other way round, from what the guest can't have
// Both have a menu picker and a search box. Tags are tenant-wide (Menus >
// Allergens & dietary, migration 145); the API lists allergens first.

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Search, X, Loader2, Check, EyeOff, AlertTriangle, SlidersHorizontal, Send } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { LEVEL_LABELS } from '@shared/menuTags.js'
import { Btn, Check as Tick, EmptyPage, ErrorNote, IconBtn, Modal, Note, Pick, inputCls } from '@/components/kit'
import { TagChip } from './DietaryTagsManager'
import { matchesDish, nothingRecorded } from './allergyWords'

function readStore(key) {
  try { return localStorage.getItem(key) || '' } catch { return '' }
}
function writeStore(key, value) {
  try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key) } catch { /* private mode */ }
}

const norm = (s) => String(s || '').toLowerCase()
const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-6" aria-label="Loading" />

/**
 * The tenant's menus plus the chosen one, remembered under storeKey.
 * live: only menus with a live version (published, migration 165), for
 * the read-only lookup; the matrix editor works on every draft.
 */
export function useMenuChoice(storeKey, { live = false } = {}) {
  const api = useApi()
  const { data: all = [], isLoading, error } = useQuery({
    queryKey: live ? ['menus', 'status'] : ['menus'],
    queryFn:  () => api.get(live ? '/menus?status=1' : '/menus'),
  })
  const menus = live ? all.filter(m => m.publish?.live_at) : all
  const [picked, setPicked] = useState(() => readStore(storeKey))
  const menuId = menus.some(m => m.id === picked) ? picked : (menus[0]?.id || '')
  function setMenuId(id) {
    setPicked(id)
    writeStore(storeKey, id)
  }
  return { menus, menuId, setMenuId, isLoading, error }
}

/** A menu's dishes with tag levels: the draft, or with live the version guests see. */
export function useAllergenMatrix(menuId, { live = false } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: live ? ['allergen-matrix', menuId, 'live'] : ['allergen-matrix', menuId],
    queryFn:  () => api.get(`/menus/${menuId}/allergens${live ? '?version=live' : ''}`),
    enabled:  !!menuId,
  })
}

export function MenuSelect({ menus, value, onChange, disabled, className }) {
  return (
    <Pick label="Menu" value={value} onChange={onChange} disabled={disabled} className={cn('min-h-[48px]', className)}
      options={menus.map(m => ({ value: m.id, label: m.name + (m.venue_name ? ` (${m.venue_name})` : '') }))} />
  )
}

export function SearchBox({ value, onChange, placeholder = 'Search dishes', className }) {
  return (
    <div className={cn('relative', className)}>
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        type="text" enterKeyHint="search" aria-label="Search dishes" className={cn(inputCls, 'min-h-[48px] pl-9 pr-12')} />
      {value && <IconBtn icon={X} label="Clear search" onClick={() => onChange('')} className="absolute right-0 top-0" />}
    </div>
  )
}

function sameLevels(a, b) {
  const ka = Object.keys(a || {})
  if (ka.length !== Object.keys(b || {}).length) return false
  return ka.every(k => a[k] === b[k])
}

// Allergens cycle through the levels; a dietary tag is on or off.
const NEXT_LEVEL = { none: 'contains', contains: 'may_contain', may_contain: 'removable', removable: null }
function nextLevel(tag, level) {
  if (tag.kind !== 'allergen') return level ? null : 'contains'
  return NEXT_LEVEL[level || 'none']
}

/** A tag badge drawn for its level: Contains = filled, May contain =
 *  outlined on a pale tint, Can be removed = filled with an asterisk. Staff tools
 *  only; menus show May contain the same as Contains. */
export function LevelChip({ tag, level, className = 'w-8 h-8 text-xs' }) {
  if (level === 'may_contain') {
    return (
      <span className={cn('inline-flex items-center justify-center rounded font-bold border-2 px-1 shrink-0', className)}
        style={{ borderColor: tag.colour, color: tag.colour, background: `color-mix(in srgb, ${tag.colour} 14%, white)` }}>{tag.glyph}</span>
    )
  }
  return (
    <span className={cn('inline-flex items-center justify-center rounded font-bold text-white px-1 shrink-0', className)}
      style={{ background: tag.colour }}>
      {tag.glyph || <Check className="w-4 h-4" />}
      {level === 'removable' && <span className="self-start text-[0.85em] ml-px">*</span>}
    </span>
  )
}

function LevelKey() {
  const sample = { glyph: 'Ab', colour: '#57534e' }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {['contains', 'may_contain', 'removable'].map(l => (
        <span key={l} className="inline-flex items-center gap-1.5">
          <LevelChip tag={sample} level={l} className="min-w-[1.75rem] h-6 text-xs" />{LEVEL_LABELS[l]}
        </span>
      ))}
    </div>
  )
}

// ── Editor (page) ──────────────────────────────────────────────

export function AllergenMatrixEditor({ canEdit }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { menus, menuId, setMenuId, isLoading: menusLoading, error: menusError } = useMenuChoice('maca_allergen_matrix_menu')
  const { data, isLoading, error } = useAllergenMatrix(menuId)
  const [search, setSearch] = useState('')
  // item id -> { tag id: level }, only for dishes the operator has touched.
  const [draft, setDraft] = useState({})
  const [saveError, setSaveError] = useState('')
  // Save also publishes every menu's allergens and dietary tags (nothing else).
  const [publishOn, setPublishOn] = useState(() => readStore(PUBLISH_KEY) === '1')
  const [published, setPublished] = useState(null)

  useEffect(() => { setDraft({}); setSaveError('') }, [menuId])

  // Menus whose allergens or dietary tags aren't live yet.
  const { data: pending } = useQuery({
    queryKey: ['allergen-unpublished'],
    queryFn:  () => api.get('/menus/allergens/unpublished'),
    enabled:  canEdit,
    staleTime: 0,
  })

  const savedTags = useMemo(() => {
    const out = {}
    for (const s of data?.sections || []) for (const i of s.items) out[i.id] = i.levels || {}
    return out
  }, [data])

  const changedIds = Object.keys(draft).filter(id => savedTags[id] && !sameLevels(draft[id], savedTags[id]))
  const dirty = changedIds.length > 0

  function afterPublish(result) {
    setPublished(result)
    // Live versions changed: publish states, the lookups' live matrices, the menus list.
    qc.invalidateQueries({ queryKey: ['menu-publish'] })
    qc.invalidateQueries({ queryKey: ['allergen-matrix'] })
    qc.invalidateQueries({ queryKey: ['menus'] })
  }

  const save = useMutation({
    mutationFn: () => api.put(`/menus/${menuId}/allergens`, {
      items: changedIds.map(id => ({ item_id: id, levels: draft[id] })),
      ...(publishOn ? { publish: true } : {}),
    }),
    onSuccess: ({ published: result, ...fresh }) => {
      qc.setQueryData(['allergen-matrix', menuId], fresh)
      qc.invalidateQueries({ queryKey: ['menu', menuId] })
      qc.invalidateQueries({ queryKey: ['allergen-unpublished'] })
      if (result) afterPublish(result)
      setDraft({})
      setSaveError('')
    },
    onError: (e) => setSaveError(e?.message || 'Save failed'),
  })

  const publishNow = useMutation({
    mutationFn: () => api.post('/menus/allergens/publish', {}),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['allergen-unpublished'] })
      afterPublish(result)
      setSaveError('')
    },
    onError: (e) => setSaveError(e?.message || 'Publishing failed'),
  })

  function changePublishOn(on) {
    setPublishOn(on)
    writeStore(PUBLISH_KEY, on ? '1' : '')
  }

  function tagsOf(itemId) {
    return draft[itemId] || savedTags[itemId] || {}
  }
  function toggle(itemId, tag) {
    if (!canEdit) return
    const next = { ...tagsOf(itemId) }
    const level = nextLevel(tag, next[tag.id])
    if (level) next[tag.id] = level; else delete next[tag.id]
    setDraft(d => ({ ...d, [itemId]: next }))
    setPublished(null)
  }

  const q = norm(search.trim())
  const tags = data?.tags || []
  const allergenCount = tags.filter(t => t.kind === 'allergen').length
  const sections = (data?.sections || [])
    .map(s => ({ ...s, items: s.items.filter(i => matchesDish(i, q)) }))
    .filter(s => s.items.length > 0)
  const dishCount = sections.reduce((n, s) => n + s.items.length, 0)

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex flex-wrap items-center gap-2 pb-3">
        <MenuSelect menus={menus} value={menuId} onChange={setMenuId} disabled={dirty}
          className="min-w-[12rem] max-w-full" />
        <SearchBox value={search} onChange={setSearch} className="flex-1 min-w-[12rem]" />
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <Tick checked={publishOn} onChange={changePublishOn} label="Publish allergen changes to all menus" testid="allergen-publish-on" />
            {dirty && <Btn onClick={() => { setDraft({}); setSaveError('') }} disabled={save.isPending}>Undo changes</Btn>}
            <Btn kind="main" data-testid="allergen-save" onClick={() => save.mutate()} busy={save.isPending} disabled={!dirty || publishNow.isPending}>
              {!save.isPending && (publishOn && dirty ? <Send className="w-4 h-4" /> : <Check className="w-4 h-4" />)}
              {dirty
                ? `${publishOn ? 'Save and publish' : 'Save'} ${changedIds.length} ${changedIds.length === 1 ? 'dish' : 'dishes'}`
                : 'Saved'}
            </Btn>
          </div>
        )}
      </div>
      {dirty && <p className="text-sm text-muted-foreground -mt-1 pb-2">Save or undo your changes to look at another menu.</p>}
      {canEdit && publishOn && (
        <p className="text-sm text-muted-foreground -mt-1 pb-2" data-testid="allergen-publish-hint">
          Saving also puts every menu&apos;s allergens and dietary tags live. Other changes waiting on the menus (prices, names, new dishes) stay unpublished.
        </p>
      )}
      {canEdit && published && (
        <PublishedNote result={published} onClose={() => setPublished(null)} />
      )}
      {canEdit && !published && pending?.menus?.length > 0 && (
        <Note testid="allergen-unpublished" className="mb-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="flex-1 min-w-[12rem]">
              Allergen changes not live yet: {pending.menus.map(planText).join(', ')}.
              {dirty && publishOn && ' Saving publishes these too.'}
            </span>
            {!dirty && (
              <Btn data-testid="allergen-publish-now" className="text-foreground" onClick={() => publishNow.mutate()} busy={publishNow.isPending}>
                {!publishNow.isPending && <Send className="w-4 h-4" />} Publish allergen changes
              </Btn>
            )}
          </div>
        </Note>
      )}
      {allergenCount > 0 && (
        <div className="pb-2"><LevelKey /></div>
      )}
      {saveError && <div className="pb-2"><ErrorNote error={saveError} /></div>}

      {(menusLoading || isLoading) ? (
        <Spinner />
      ) : menusError || error ? (
        <ErrorNote error={menusError || error} />
      ) : !menus.length ? (
        <EmptyPage title="No menus yet" text="Build a menu on the Menus page first." />
      ) : !tags.length ? (
        <EmptyPage title="No allergens or dietary tags yet" text="Add them under Menus, Allergen and diet tags." />
      ) : (
        <div className="flex-1 min-h-0 overflow-auto border rounded-lg bg-background">
          <table className="border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th rowSpan={2} className="sticky top-0 left-0 z-30 bg-muted text-left font-medium px-3 py-2 border-b border-r min-w-[13rem] align-bottom">
                  Dish <span className="font-normal text-muted-foreground">({dishCount})</span>
                </th>
                {[['allergen', 'Allergens'], ['dietary', 'Dietary tags']].map(([k, label]) => {
                  const n = tags.filter(t => (t.kind === 'allergen') === (k === 'allergen')).length
                  return n > 0 && (
                    <th key={k} colSpan={n} scope="colgroup"
                      className={cn('sticky top-0 z-20 bg-muted h-7 px-2 border-b text-left text-xs font-semibold',
                        k === 'dietary' && allergenCount > 0 && 'border-l-2 border-l-foreground/20')}>
                      <span className="sticky left-[13.5rem] inline-block">{label}</span>
                    </th>
                  )
                })}
              </tr>
              <tr>
                {tags.map((t, ti) => (
                  <th key={t.id} scope="col" title={t.show_on_menu === false ? `${t.label} (not shown on menus)` : t.label}
                    className={cn('sticky top-7 z-20 bg-muted px-1 py-2 border-b font-normal align-bottom w-14 min-w-[3.5rem]',
                      ti === allergenCount && ti > 0 && 'border-l-2 border-l-foreground/20')}>
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="text-xs leading-tight whitespace-nowrap [writing-mode:vertical-rl] rotate-180 max-h-[9rem] overflow-hidden text-ellipsis">{t.label}</span>
                      {t.show_on_menu === false && (
                        <EyeOff className="w-3.5 h-3.5 text-muted-foreground" aria-label="Not shown on menus" />
                      )}
                      <TagChip tag={t} />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sections.map(s => (
                <SectionRows key={s.id} section={s} tags={tags} tagsOf={tagsOf} allergenCount={allergenCount}
                  savedTags={savedTags} draft={draft} onToggle={toggle} canEdit={canEdit} />
              ))}
              {sections.length === 0 && (
                <tr><td colSpan={tags.length + 1} className="px-3 py-8 text-center text-muted-foreground">
                  {q ? 'No dishes match your search.' : 'This menu has no dishes yet.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

const PUBLISH_KEY = 'maca_allergen_publish'

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// "Lunch (3 dishes, 1 scheduled publish)"
function planText(m) {
  const parts = []
  if (m.dishes.length) parts.push(plural(m.dishes.length, 'dish', 'dishes'))
  if (m.scheduled) parts.push(plural(m.scheduled, 'scheduled publish', 'scheduled publishes'))
  return `${m.name} (${parts.join(', ')})`
}

/** What an allergen-only publish did: menus published, menus not published yet. */
function PublishedNote({ result, onClose }) {
  const menus = result.menus || []
  const unpublished = result.unpublished || []
  return (
    <Note tone="done" testid="allergen-published" className="mb-2">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          {menus.length ? (
            <p>
              Allergens and dietary tags published on {menus.map(planText).join(', ')}.
              {' '}Other changes waiting on these menus stay unpublished; publish them from the Menus page when ready.
            </p>
          ) : (
            <p>Nothing to publish: every menu&apos;s allergens and dietary tags were already live.</p>
          )}
          {unpublished.length > 0 && (
            <p data-testid="allergen-not-live">
              {unpublished.map(m => m.name).join(', ')} {unpublished.length === 1 ? "isn't" : "aren't"} published yet, so nothing of {unpublished.length === 1 ? 'it' : 'them'} is live: the allergens go live when the menu is published.
            </p>
          )}
        </div>
        <IconBtn icon={X} label="Close" onClick={onClose} className="-my-1 -mr-2" />
      </div>
    </Note>
  )
}

function SectionRows({ section, tags, tagsOf, allergenCount, savedTags, draft, onToggle, canEdit }) {
  return (
    <>
      <tr>
        <th colSpan={tags.length + 1} scope="colgroup"
          className="text-left bg-muted/50 px-3 py-1.5 border-b text-sm font-semibold">
          <span className="sticky left-3 inline-flex items-center gap-2">
            {section.title}
            {section.visibility !== 'show' && (
              <span className="inline-flex items-center gap-1 font-normal text-muted-foreground">
                <EyeOff className="w-3 h-3" />
                {section.visibility === 'hidden' ? 'Hidden everywhere' : 'Hidden on website'}
              </span>
            )}
          </span>
        </th>
      </tr>
      {section.items.map(item => {
        const has = tagsOf(item.id)
        const changed = draft[item.id] && !sameLevels(draft[item.id], savedTags[item.id] || {})
        return (
          <tr key={item.id} className="group">
            <th scope="row"
              className={cn('sticky left-0 z-10 text-left font-normal px-3 py-1.5 border-b border-r bg-background group-hover:bg-accent/60 max-w-[16rem]',
                changed && 'bg-amber-50 dark:bg-amber-950/30')}>
              <div className="font-medium leading-snug">{item.name}</div>
              {item.native_name && <div className="text-xs text-muted-foreground leading-snug">{item.native_name}</div>}
            </th>
            {tags.map((t, ti) => {
              const level = has[t.id]
              const cellChanged = changed && (level || null) !== (savedTags[item.id]?.[t.id] || null)
              const state = level ? (t.kind === 'allergen' ? LEVEL_LABELS[level] : 'Yes') : 'No'
              return (
                <td key={t.id} className={cn('border-b p-0 text-center group-hover:bg-accent/30',
                  ti === allergenCount && ti > 0 && 'border-l-2 border-l-foreground/20')}>
                  {/* kit-ok: a box of the grid, tapped through its levels */}
                  <button type="button" onClick={() => onToggle(item.id, t)} disabled={!canEdit}
                    aria-label={`${t.label}, ${item.name}: ${state}`} title={`${t.label}: ${state}`}
                    className={cn('w-14 h-12 flex items-center justify-center touch-manipulation disabled:cursor-default',
                      cellChanged && 'ring-2 ring-inset ring-amber-400')}>
                    {level
                      ? <LevelChip tag={t} level={level} />
                      : <span className="inline-block w-8 h-8 rounded border-2 border-dashed border-muted-foreground/25" />}
                  </button>
                </td>
              )
            })}
          </tr>
        )
      })}
    </>
  )
}

// ── Lookup (dashboard widget / Overview tile / /mobile/allergens) ──

// Tag filter states: tap cycles off -> has -> free from -> off. "Has"
// matches any level; "free from" an allergen also keeps dishes that can be
// made without it, marked "Ask for it without ..." (May contain never counts
// as free from).
const NEXT_MODE = { undefined: 'has', has: 'not', not: undefined }

const LEVEL_ORDER = ['contains', 'may_contain', 'removable']

// The tag filter is one "Allergens & diet" button that opens a grid of every
// tag (TagFilterModal); only the filters in use show under the search, as
// chips that remove themselves when tapped. `phone` (the /mobile page): menu,
// search and that button stick to the top while the list scrolls.
export function AllergenLookup({ storeKey = 'maca_allergen_lookup_menu', phone = false }) {
  // What guests are served: the live versions (migration 165).
  const { menus, menuId, setMenuId, isLoading: menusLoading, error: menusError } = useMenuChoice(storeKey, { live: true })
  const { data, isLoading, error } = useAllergenMatrix(menuId, { live: true })
  const [search, setSearch] = useState('')
  const [modes, setModes] = useState({})   // tag id -> 'has' | 'not'
  const [openId, setOpenId] = useState(null)   // dish shown with full tag names
  const [picking, setPicking] = useState(false)   // tag filter pop-up open

  useEffect(() => { setModes({}); setOpenId(null) }, [menuId])

  const tags = data?.tags || []
  const tagById = useMemo(() => Object.fromEntries(tags.map(t => [t.id, t])), [tags])
  const q = norm(search.trim())
  const active = Object.entries(modes).filter(([, m]) => m)
  const filtering = !!q || active.length > 0
  // Looking for dishes free from an allergen: one with none recorded at all has nothing to go by.
  const freeFrom = active.some(([id, m]) => m === 'not' && tagById[id]?.kind === 'allergen')

  // "Hidden everywhere" sections are not on the menu any more, so they
  // are left out here (the matrix page still shows them).
  const sections = (data?.sections || [])
    .filter(s => s.visibility !== 'hidden')
    .map(s => ({
      ...s,
      items: s.items.filter(i => {
        if (!matchesDish(i, q)) return false
        for (const [tagId, mode] of active) {
          const level = (i.levels || {})[tagId]
          if (mode === 'has' && !level) return false
          if (mode === 'not' && level && level !== 'removable') return false
        }
        return true
      }),
    }))
    .filter(s => s.items.length > 0)
  const count = sections.reduce((n, s) => n + s.items.length, 0)

  function cycle(tagId) {
    setModes(m => ({ ...m, [tagId]: NEXT_MODE[m[tagId]] }))
  }

  if (menusLoading) return <div className="p-3"><Spinner /></div>
  // Said as what it is: a list that couldn't be read is not a menu with no allergens.
  if (menusError) return <div className="p-3"><ErrorNote error={menusError} /></div>
  if (!menus.length) {
    return <p className="text-sm text-muted-foreground p-4">No published menus yet. Publish a menu on the Menus page to look up its allergens here.</p>
  }

  const controls = (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <MenuSelect menus={menus} value={menuId} onChange={setMenuId} className="flex-1 min-w-[9rem]" />
        <SearchBox value={search} onChange={setSearch} className="flex-[2] min-w-[10rem]" />
        {tags.length > 0 && (
          <Btn onClick={() => setPicking(true)} aria-haspopup="dialog" className={cn('min-h-[48px]', phone && 'flex-1', active.length > 0 && 'border-foreground')}>
            <SlidersHorizontal className="w-4 h-4" /> Allergens &amp; diet
            {active.length > 0 && (
              <span className="ml-auto inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1 rounded-full bg-foreground text-background text-xs">{active.length}</span>
            )}
          </Btn>
        )}
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {active.map(([id, m]) => {
            const t = tagById[id]
            if (!t) return null
            return (
              <Btn key={id} onClick={() => setModes(x => ({ ...x, [id]: undefined }))} aria-label={`Remove filter ${m === 'has' ? 'has' : 'free from'} ${t.label}`}
                className={cn('min-h-[48px] rounded-full pl-2 pr-3', m === 'has' ? 'border-foreground' : 'border-emerald-600 bg-emerald-50 text-emerald-800')}>
                <TagChip tag={t} size="w-6 h-6" /> {m === 'has' ? 'Has' : 'Free from'} {t.label} <X className="w-4 h-4" />
              </Btn>
            )
          })}
          <Btn kind="quiet" className="min-h-[48px]" onClick={() => setModes({})}>Clear</Btn>
        </div>
      )}
    </div>
  )

  return (
    <div className={cn('space-y-2', phone ? 'px-3 pb-24' : 'p-3')}>
      {phone
        ? <div className="sticky top-0 z-10 bg-background -mx-3 px-3 pt-3 pb-2 border-b">{controls}</div>
        : controls}

      {picking && (
        <TagFilterModal tags={tags} modes={modes} onCycle={cycle} onClear={() => setModes({})}
          count={isLoading ? null : count} onClose={() => setPicking(false)} />
      )}

      {isLoading ? (
        <Spinner />
      ) : error ? <ErrorNote error={error} /> : (
        <>
          {filtering && <p className="text-sm text-muted-foreground">{count} {count === 1 ? 'dish' : 'dishes'}</p>}
          <div className="divide-y border rounded-lg bg-background overflow-hidden">
            {sections.map(s => (
              <div key={s.id}>
                <div className="px-2.5 py-1.5 bg-muted/50 text-sm font-semibold">{s.title}</div>
                {s.items.map(i => {
                  const levels = i.levels || {}
                  // Dish badges: allergens first (as the API lists tags), then dietary tags.
                  const itemTags = tags.filter(t => levels[t.id])
                  // Free-from filters this dish only passes because the allergen can be removed.
                  const removeFor = active
                    .filter(([id, m]) => m === 'not' && levels[id] === 'removable')
                    .map(([id]) => tagById[id]?.label).filter(Boolean)
                  const groups = [
                    ...LEVEL_ORDER.map(l => [LEVEL_LABELS[l], itemTags.filter(t => t.kind === 'allergen' && levels[t.id] === l)]),
                    ['Dietary', itemTags.filter(t => t.kind !== 'allergen')],
                  ].filter(([, list]) => list.length)
                  const open = openId === i.id
                  return (
                    <div key={i.id} className={cn('border-t first:border-t-0', open && 'bg-muted/30')}>
                      {/* kit-ok: a whole dish that opens its tags in full */}
                      <button type="button" onClick={() => setOpenId(open ? null : i.id)} aria-expanded={open}
                        className="w-full flex items-start gap-2 px-2.5 py-2 text-left min-h-[48px] touch-manipulation">
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium leading-snug">{i.name}</div>
                          {i.native_name && <div className="text-xs text-muted-foreground">{i.native_name}</div>}
                          {removeFor.length > 0 && (
                            <div className="text-sm font-medium text-amber-800">Ask for it without {removeFor.join(', ')}</div>
                          )}
                          {freeFrom && nothingRecorded(levels, tags) && (
                            <div className="text-sm font-medium text-amber-800" data-testid="lookup-nothing-recorded">No allergens recorded: check first</div>
                          )}
                        </div>
                        <div className="flex flex-wrap justify-end gap-1 max-w-[60%]">
                          {itemTags.map(t => (
                            <span key={t.id} title={`${t.label}${t.kind === 'allergen' ? ': ' + LEVEL_LABELS[levels[t.id]] : ''}`}>
                              <LevelChip tag={t} level={t.kind === 'allergen' ? levels[t.id] : 'contains'} className="min-w-[1.6rem] h-6 text-xs" />
                            </span>
                          ))}
                          {itemTags.length === 0 && <span className="text-sm text-muted-foreground">Nothing recorded</span>}
                        </div>
                      </button>
                      {open && (
                        <div className="px-2.5 pb-3 space-y-2 text-sm">
                          {i.description && <p className="text-muted-foreground">{i.description}</p>}
                          {groups.length ? (
                            <div className="space-y-2">
                              {groups.map(([title, list]) => (
                                <div key={title}>
                                  <p className="text-sm font-semibold text-muted-foreground">{title}</p>
                                  <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                                    {list.map(t => (
                                      <li key={t.id} className="flex items-center gap-2">
                                        <LevelChip tag={t} level={t.kind === 'allergen' ? levels[t.id] : 'contains'} className="min-w-[1.5rem] h-6 text-xs" />
                                        <span>{t.label}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-muted-foreground">No allergen or dietary tags recorded for this dish.</p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
            {sections.length === 0 && (
              <p className="px-3 py-6 text-sm text-center text-muted-foreground">
                {filtering ? 'No dishes match.' : 'This menu has no dishes yet.'}
              </p>
            )}
          </div>
          {tags.length > 0 && (
            <div className="space-y-1.5">
              <LevelKey />
              <p className="text-sm text-muted-foreground flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                Only shows the tags recorded on each dish. Check recipes and suppliers before confirming an allergy.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/**
 * The lookup's tag filter: every allergen and dietary tag as a grid of
 * tiles in a pop-up, so the widget itself only shows the filters in use.
 * Rendered inline (not in a portal) so it stays inside a dashboard that is
 * in full screen. Tap once = has it, twice = free from it, three times = off.
 */
function TagFilterModal({ tags, modes, onCycle, onClear, count, onClose }) {
  const groups = [
    ['Allergens', tags.filter(t => t.kind === 'allergen')],
    ['Dietary', tags.filter(t => t.kind !== 'allergen')],
  ].filter(([, list]) => list.length)
  const anyActive = Object.values(modes).some(Boolean)

  return (
    <Modal wide title="Filter by allergen or diet" onClose={onClose} dirty={false}
      footer={<>
        <Btn kind="main" className="min-h-[48px]" onClick={onClose}>{count == null ? 'Done' : `Show ${count} ${count === 1 ? 'dish' : 'dishes'}`}</Btn>
        {anyActive && <Btn className="min-h-[48px]" onClick={onClear}>Clear all</Btn>}
      </>}>
      <p className="text-sm text-muted-foreground">
        Tap once for dishes that have it, twice for dishes free from it (including dishes it can be removed from), again to clear.
      </p>
      {groups.map(([title, list]) => (
        <div key={title}>
          <p className="text-sm font-semibold mb-2">{title}</p>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
            {list.map(t => {
              const mode = modes[t.id]
              return (
                // kit-ok: a tag's tile, tapped through has it, free from it and off
                <button key={t.id} type="button" onClick={() => onCycle(t.id)}
                  aria-label={`${t.label}: ${mode === 'has' ? 'has it' : mode === 'not' ? 'free from it' : 'any'}`}
                  className={cn('relative flex flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 min-h-[88px] text-center touch-manipulation',
                    mode === 'has' && 'border-foreground border-2 bg-foreground/5',
                    mode === 'not' && 'border-emerald-600 border-2 bg-emerald-50 text-emerald-800')}>
                  <TagChip tag={t} size="w-8 h-8" />
                  <span className={cn('text-sm leading-tight line-clamp-2', mode && 'font-semibold')}>{t.label}</span>
                  {mode && <span className="text-xs font-semibold">{mode === 'has' ? 'Has it' : 'Free from it'}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </Modal>
  )
}
