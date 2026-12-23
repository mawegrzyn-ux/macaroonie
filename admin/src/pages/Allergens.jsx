// src/pages/Allergens.jsx
//
// The Allergy check (/allergens): with a guest waiting, tap what they can't
// have (one tap each) and see at once which dishes have it recorded and
// which don't, over the live menus (what guests are served). For anyone with
// the Allergy check module (OUTSTANDING 44, item 1), so front-of-house can
// answer without Menus access. How a dish stands and every word about it is
// components/menus/allergyWords.js: it never says a dish is safe, only what
// is recorded. The small lookup on the dashboards and the phone is
// AllergenLookup (components/menus/AllergenMatrix.jsx). Setting a dish's
// allergens stays on Allergens by dish (Menus manage).

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronUp, Grid3x3, Loader2, UtensilsCrossed } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { MenuSelect, SearchBox, useAllergenMatrix, useMenuChoice } from '@/components/menus/AllergenMatrix'
import { TagChip } from '@/components/menus/DietaryTagsManager'
import { allergySentence, dishFit, fitGroups, matchesDish, nothingRecorded, recordedWords } from '@/components/menus/allergyWords'
import { Btn, Chip, EmptyPage, ErrorNote, Note, PageHeader, btnCls } from '@/components/kit'

// One tap: they can't have it. A diet is asked for with one tap, kept away from with two.
const NEXT = { allergen: { undefined: 'not' }, diet: { undefined: 'has', has: 'not' } }

/** A big tile for an allergen or a diet. */
function PickTile({ tag, mode, onTap }) {
  const allergen = tag.kind === 'allergen'
  return (
    // kit-ok: a tile with the tag's own badge, its name and what was asked
    <button type="button" onClick={onTap} aria-pressed={!!mode} data-testid="allergy-pick" data-tag={tag.code} data-mode={mode || ''}
      className={cn('flex items-center gap-2 rounded-lg border px-2 py-1.5 min-h-[56px] text-left touch-manipulation',
        mode ? 'bg-foreground text-background border-foreground' : 'bg-background hover:border-foreground/40')}>
      <TagChip tag={tag} size="w-7 h-7" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold leading-tight break-words">{tag.label}</span>
        {mode && <span className="block text-xs leading-tight">{allergen ? "Can't have it" : mode === 'has' ? 'Must be' : 'Must not be'}</span>}
      </span>
    </button>
  )
}

/** One dish: its name and what is recorded on it, in words. Tapping one with a description opens it. */
function DishRow({ item, tags, why, tone, section, open, onOpen }) {
  const words = recordedWords(item.levels, tags, item.combo)
  const none = nothingRecorded(item.levels, tags)
  const Tag = item.description ? 'button' : 'div'
  return (
    // kit-ok: a whole dish that opens its description
    <Tag {...(item.description ? { type: 'button', onClick: onOpen, 'aria-expanded': open } : {})} data-testid="allergy-dish"
      className={cn('w-full text-left flex items-start gap-3 px-4 py-3 min-h-[56px]', item.description && 'hover:bg-muted touch-manipulation')}>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold">{item.name}{item.native_name && <span className="font-normal text-muted-foreground"> {item.native_name}</span>}</span>
        {why && <span className={cn('block text-sm font-semibold', tone === 'late' ? 'text-red-700' : 'text-amber-800')}>{why}</span>}
        <span className={cn('block text-sm', (none || item.combo?.gaps) && !why ? 'text-amber-800 font-medium' : 'text-muted-foreground')}>{[!(why && none) && words.allergens, words.diets].filter(Boolean).join(' ')}</span>
        {open && item.description && <span className="block text-sm mt-1">{item.description}</span>}
      </span>
      {section && <span className="text-sm text-muted-foreground shrink-0">{section}</span>}
      {item.description && (open ? <ChevronUp className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" /> : <ChevronDown className="w-4 h-4 mt-0.5 text-muted-foreground shrink-0" />)}
    </Tag>
  )
}

const listCls = 'rounded-xl border bg-background divide-y overflow-hidden'

function Allergens() {
  const menusPerm = usePermission('menus')
  // What guests are served: the live versions (migration 165).
  const { menus, menuId, setMenuId, isLoading: menusLoading, error: menusError } = useMenuChoice('maca_allergen_lookup_page', { live: true })
  const { data, isLoading, error } = useAllergenMatrix(menuId, { live: true })
  const [search, setSearch] = useState('')
  const [picks, setPicks] = useState({})   // tag id -> 'not' | 'has'
  const [openId, setOpenId] = useState(null)
  // Another menu keeps what the guest can't have: the tags are the group's, not the menu's.
  useEffect(() => { setOpenId(null) }, [menuId])

  const tags = data?.tags || []
  const allergens = tags.filter(t => t.kind === 'allergen'), diets = tags.filter(t => t.kind !== 'allergen')
  const asking = tags.some(t => picks[t.id])
  const q = search.trim().toLowerCase()
  // Sections hidden everywhere aren't on the menu any more (Allergens by dish still shows them).
  const sections = useMemo(() => (data?.sections || []).filter(s => s.visibility !== 'hidden' && s.items.length), [data])
  const fits = useMemo(() => sections.flatMap(s => s.items.map(item => ({ item, section: s.title, fit: dishFit(item.levels, tags, picks, item.combo) }))), [sections, tags, picks]) // eslint-disable-line react-hooks/exhaustive-deps
  const counts = {}
  for (const f of fits) counts[f.fit.key] = (counts[f.fit.key] || 0) + 1
  const found = fits.filter(f => matchesDish(f.item, q))
  const tap = t => setPicks(p => ({ ...p, [t.id]: NEXT[t.kind === 'allergen' ? 'allergen' : 'diet'][p[t.id]] }))
  const row = (f, more = {}) => <DishRow key={f.item.id} item={f.item} tags={tags} open={openId === f.item.id} onOpen={() => setOpenId(openId === f.item.id ? null : f.item.id)} {...more} />
  const panel = (title, list) => list.length > 0 && (
    <div>
      <h2 className="text-base font-extrabold mb-2">{title}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 min-[1000px]:grid-cols-2 gap-2">{list.map(t => <PickTile key={t.id} tag={t} mode={picks[t.id]} onTap={() => tap(t)} />)}</div>
    </div>
  )

  const groups = asking ? fitGroups(tags, picks).map(g => ({ ...g, rows: found.filter(f => f.fit.key === g.key) })).filter(g => g.rows.length) : []
  const group = g => (
    <section key={g.key} className="space-y-2" data-testid={'allergy-group-' + g.key}>
      <div>
        <h2 className="text-base font-extrabold flex flex-wrap items-center gap-2">{g.title} <Chip tone={g.tone} className="tabular-nums">{g.rows.length} {g.rows.length === 1 ? 'dish' : 'dishes'}</Chip></h2>
        {g.hint && <p className="text-sm text-muted-foreground">{g.hint}</p>}
      </div>
      <div className={listCls}>{g.rows.map(f => row(f, { why: f.fit.why, tone: g.tone, section: f.section }))}</div>
    </section>
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Allergy check" says={data ? allergySentence(tags, picks, counts) : ' '}>
        {asking && <Btn onClick={() => { setPicks({}); setSearch('') }} data-testid="allergy-clear">Next guest</Btn>}
        {menusPerm.canManage && <Link to="/menus/allergens" data-testid="allergens-matrix-link" className={btnCls()}><Grid3x3 className="w-4 h-4" /> Allergens by dish</Link>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-6xl space-y-4">
          {menusLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          <ErrorNote error={menusError} />
          {!menusLoading && !menusError && !menus.length && (
            <EmptyPage icon={UtensilsCrossed} title="No published menus yet" text="This looks things up on the menus guests are served. Publish a menu on the Menus page, and its dishes are here." />
          )}
          {menus.length > 0 && (
            <div className="grid gap-5 min-[1000px]:grid-cols-[21rem_minmax(0,1fr)] items-start">
              <div className="space-y-5 rounded-xl bg-muted p-4">
                {panel("What can't they have?", allergens)}
                {panel('What do they need?', diets)}
                {data && !tags.length && <p className="text-sm text-muted-foreground">No allergens or dietary tags yet. Add them under Menus, Allergen and diet tags.</p>}
                {!data && !error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
              </div>

              <div className="space-y-4 min-w-0">
                <div className="flex flex-wrap gap-2">
                  {menus.length > 1 && <MenuSelect menus={menus} value={menuId} onChange={setMenuId} className="flex-1 min-w-[10rem]" />}
                  <SearchBox value={search} onChange={setSearch} className="flex-[2] min-w-[12rem]" />
                </div>
                <Note testid="allergy-warning"><strong>Only shows the tags recorded on each dish.</strong> Check recipes and suppliers before confirming an allergy.</Note>
                <ErrorNote error={error} />
                {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /> : !error && data && (
                  !found.length ? <p className="text-sm text-muted-foreground">{q ? 'No dish here is called that.' : 'This menu has no dishes yet.'}</p>
                    : asking ? (
                      // What has none recorded on one side, everything to ask about or avoid on the other.
                      <div className={cn('grid gap-4 items-start', groups.length > 1 && groups[0].key === 'clear' && 'min-[1200px]:grid-cols-2')}>
                        {[groups.filter(g => g.key === 'clear'), groups.filter(g => g.key !== 'clear')].map((side, i) => side.length > 0 && (
                          <div key={i} className="space-y-4 min-w-0">{side.map(group)}</div>
                        ))}
                      </div>
                    )
                    : sections.map(s => {
                      const rows = found.filter(f => s.items.includes(f.item))
                      return rows.length > 0 && (
                        <section key={s.id} className="space-y-2">
                          <h2 className="text-base font-extrabold">{s.title}</h2>
                          <div className={listCls}>{rows.map(f => row(f))}</div>
                        </section>
                      )
                    })
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default inRole('allergens', 'Allergy check', Allergens)
