// src/pages/Menus.jsx
//
// Structured menu manager — list, create, edit, print.
//
//   list  — table of all menus for the tenant + create + seed buttons
//   edit  — sections + dish list in the middle, a right-hand drawer for
//           editing one dish's or one section's full details. Menu-level details (name,
//           slug, tagline, scope, print/variant display options…) are
//           edited in a modal via the Settings button in the header,
//           not inline on the page.
//
// Dietary tags and variant groups are tenant-wide and managed on their
// own pages (see AppShell's Menus > Variant groups / Dietary tags)
// rather than inline here — this page only ATTACHES them to dishes.
//
// Single Save button PATCHes the whole tree (server delete-and-reinserts).
// That saves the DRAFT: guests, tills and Deliveroo see the live version,
// which changes when the menu is published (PublishButton next to Save,
// migration 165).

import { useState, useEffect, useMemo, createContext, useContext } from 'react'
import { useSearchParams, useNavigate, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  BookOpen, Plus, Trash2, Loader2, X, ChevronDown, ChevronRight,
  Sparkles, Printer, Image as ImageIcon, Layers, GripVertical, Copy,
  Settings as SettingsIcon, LayoutTemplate, Leaf, EyeOff, List,
} from 'lucide-react'
import {
  DndContext, closestCenter, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers'
import { CSS } from '@dnd-kit/utilities'
import { useApi } from '@/lib/api'
import { useLinked } from '@/lib/linked'
import { useUnsavedWork, useLeaveQuestion, useShellLeave } from '@/components/layout/leaveGuard'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { cn } from '@/lib/utils'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { FileDropArea } from '@/components/FileDropArea'
import { uploadMedia } from '@/lib/fileDrop'
import { RichTextEditor } from '@/components/RichTextEditor'
import { Card, Field, Input, TextArea, Btn, formatPrice, PriceInput } from '@/components/menus/shared'
import { dishAsk, sectionAsk, noteAsk, groupAsk, WHEN } from '@/components/menus/removeAsk'
import { levelOf, LEVEL_LABELS } from '@shared/menuTags.js'
import { LevelChip } from '@/components/menus/AllergenMatrix'
import { SectionTillFields, ItemTillFields, useTillCourses } from '@/components/menus/TillFields'
import { ComboBox, comboPayload } from '@/components/menus/ComboEditor'
import { PublishButton, PublishBadges, useOpenPreview } from '@/components/menus/MenuPublish'
import { TaxBox, useTaxLookups, taxSettingProblems } from '@/components/menus/TaxBox'
import { ItemTypePicker, ItemTypeBadge } from '@/components/menus/ItemTypePicker'
import { itemType, cleanItemType, needsAllergens, typeSwitches, codeProblems, cleanSku, cleanBarcode, barcodeProblem, menuWord, groupWord } from '@shared/catalogue.js'
import { MenuImportModal } from '@/components/menus/MenuImport'
import { normTax, cleanTax } from '@shared/tax.js'
import { moveDealGroup } from '@shared/combos.js'
import { variantOptionId } from '@shared/orderPricing.js'

const SEEDS = [
  { slug: 'onethai-dinner', label: 'One Thai Dinner sample' },
  { slug: 'onethai-lunch',  label: 'One Thai Lunch sample'  },
]

// ════════════════════════════════════════════════════════════
//  Top-level page
// ════════════════════════════════════════════════════════════

// Menus = View: menus can be opened and every dish read, but nothing can be
// added, moved, changed or saved (the API refuses it too).
const MenuReadOnly = createContext(false)

export default function Menus() {
  // ?edit=<id> opens a menu (the menu designer links back here with it);
  // &section=<id> or &dish=<id> opens that section's or dish's panel too (a
  // report's row links here: lib/linked.js).
  const [params, setParams] = useSearchParams()
  const editingId = params.get('edit')
  const linked = useLinked('section', 'dish')
  const setEditingId = (id) => setParams(id ? { edit: id } : {})
  if (editingId) {
    return <MenuEditor key={editingId} id={editingId} onBack={() => setEditingId(null)}
      openSection={linked.section} openDish={linked.dish} onLinkDone={linked.clear} />
  }
  return <MenuList onEdit={setEditingId} />
}

// ── List view ───────────────────────────────────────────────

function MenuList({ onEdit }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { canManage } = usePermission('menus')
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)

  // ?status=1: live / changes waiting / scheduled per menu (migration 165).
  const { data: menus = [], isLoading } = useQuery({
    queryKey: ['menus', 'status'],
    queryFn:  () => api.get('/menus?status=1'),
  })
  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })
  // What the group calls its menus (migration 269): its setting, else from the menus' types.
  const { data: words } = useQuery({
    queryKey: ['menus', 'word'],
    queryFn:  () => api.get('/menus/word'),
  })
  const word = words?.word || groupWord(menus.map(m => m.item_type))
  const saveWord = useMutation({
    mutationFn: (setting) => api.put('/menus/word', { setting }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['menus', 'word'] }); qc.invalidateQueries({ queryKey: ['me'] }) },
  })
  const openPreview = useOpenPreview()
  const [deleting, setDeleting] = useState(null)

  const seed = useMutation({
    mutationFn: ({ slug, venue_id }) => api.post(`/menus/seed/${slug}`, { venue_id: venue_id || null }),
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: ['menus'] })
      onEdit(m.id)
    },
  })
  const del = useMutation({
    mutationFn: (id) => api.delete(`/menus/${id}`),
    onSuccess: () => { setDeleting(null); qc.invalidateQueries({ queryKey: ['menus'] }) },
  })
  const duplicate = useMutation({
    mutationFn: (id) => api.post(`/menus/${id}/duplicate`),
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: ['menus'] })
      onEdit(m.id)
    },
  })

  return (
    <div className="h-full overflow-y-auto">
    <div className="p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold" data-testid="menus-word">{word}</h1>
          <p className="text-sm text-muted-foreground">
            Structured menus — sections, dishes, variants, allergens. Render on the website inline or print as PDF.
          </p>
        </div>
        {canManage && <div className="flex flex-wrap gap-2 justify-end">
          <Btn variant="secondary" onClick={() => setImporting(true)} data-testid="menus-import">
            <Sparkles className="w-4 h-4" /> From a photo or PDF
          </Btn>
          <Btn variant="secondary" onClick={() => setCreating(true)}>
            <Plus className="w-4 h-4" /> New menu
          </Btn>
        </div>}
      </div>

      {!canManage && <ReadOnlyNotice what="the menus" />}
      {canManage && <Card title="Sample menus"
        description="Seed a starter menu in your tenant — edit afterwards. Both samples include sections, dishes, variants, and dietary tags pre-populated.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {SEEDS.map(s => (
            <Btn key={s.slug} variant="secondary" disabled={seed.isPending}
              onClick={() => seed.mutate({ slug: s.slug })}>
              {seed.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {s.label}
            </Btn>
          ))}
        </div>
      </Card>}

      <Card title={'Your ' + word.toLowerCase()}
        description={`${menus.length} on this tenant.`}
        action={canManage ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Call them
            <select value={words?.setting || ''} disabled={saveWord.isPending} data-testid="menus-word-setting"
              onChange={e => saveWord.mutate(e.target.value || null)}
              className="min-h-[44px] rounded-md border bg-background px-2 text-sm text-foreground touch-manipulation">
              <option value="">{'By what they sell (' + groupWord(menus.map(m => m.item_type)) + ')'}</option>
              <option value="menus">Menus</option>
              <option value="catalogues">Catalogues</option>
              <option value="menus_and_catalogues">Menus &amp; catalogues</option>
            </select>
          </label>
        ) : null}>
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : menus.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No menus yet. Click <strong>New menu</strong> or import a sample above.
          </p>
        ) : (
          <div className="divide-y">
            {menus.map(m => {
              const venue = m.venue_name || (m.venue_id ? '— unknown —' : 'All venues (tenant)')
              const liveUrl = `/api/menus/${m.id}/print`
              // Print shows the live version; a menu never published prints its draft.
              const isLive = !!m.publish?.live_at
              const printLink = (view, children, title) => isLive
                ? <a href={view ? `${liveUrl}?view=${view}` : liveUrl} target="_blank" rel="noopener" title={title}
                    className="text-xs inline-flex items-center gap-1 text-muted-foreground hover:text-foreground px-2 min-h-[44px] touch-manipulation">{children}</a>
                : <button type="button" onClick={() => openPreview(m.id, { view })} title={(title ? title + ' ' : '') + '(draft: not published yet)'}
                    className="text-xs inline-flex items-center gap-1 text-muted-foreground hover:text-foreground px-2 min-h-[44px] touch-manipulation">{children}</button>
              return (
                <div key={m.id} className="py-3 first:pt-0 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <BookOpen className="w-4 h-4 text-primary shrink-0" />
                      <p className="text-sm font-medium truncate">{m.name}
                        {!needsAllergens(m.item_type) && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 align-middle">{menuWord(m.item_type)}</span>}
                      </p>
                      <PublishBadges menu={m} />
                      {m.print_design_id && <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-medium">DESIGNED PRINT</span>}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      <code>/menus/{m.slug}</code> · {venue}
                      {m.tagline && <> · {m.tagline}</>}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {printLink(null, <><Printer className="w-3.5 h-3.5" /> Print</>)}
                    {printLink('dietary', <><Leaf className="w-3.5 h-3.5" /> Dietary list</>, 'Print a list of dishes with their dietary icons')}
                    <button onClick={() => onEdit(m.id)}
                      className="text-xs text-primary hover:underline px-2 py-1.5">{canManage ? 'Edit' : 'Open'}</button>
                    {canManage && <>
                    <button onClick={() => duplicate.mutate(m.id)} disabled={duplicate.isPending}
                      title="Duplicate menu"
                      className="text-muted-foreground hover:text-foreground hover:bg-accent p-1.5 rounded disabled:opacity-50">
                      {duplicate.isPending && duplicate.variables === m.id
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    <button onClick={() => setDeleting(m.id)} title="Delete menu"
                      className="text-destructive hover:bg-destructive/10 p-1.5 rounded min-h-[44px] min-w-[44px] inline-flex items-center justify-center touch-manipulation">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    </>}
                  </div>
                </div>
                {deleting === m.id && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 flex flex-wrap items-center gap-2">
                    <p className="text-sm flex-1 min-w-[12rem]">
                      Delete {m.name}? It comes off the website, online ordering and the till straight away, with its publish history.
                    </p>
                    <button type="button" onClick={() => del.mutate(m.id)} disabled={del.isPending}
                      className="rounded-md px-4 min-h-[44px] text-sm font-medium bg-destructive text-white touch-manipulation disabled:opacity-50">
                      {del.isPending ? 'Deleting...' : 'Yes, delete'}
                    </button>
                    <button type="button" onClick={() => setDeleting(null)}
                      className="rounded-md px-4 min-h-[44px] text-sm border bg-background touch-manipulation">Cancel</button>
                  </div>
                )}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {creating && (
        <NewMenuModal venues={venues} onClose={() => setCreating(false)}
          onCreated={(m) => { setCreating(false); onEdit(m.id) }} />
      )}
      {importing && (
        <MenuImportModal venues={venues} onClose={() => setImporting(false)}
          onCreated={r => { setImporting(false); onEdit(r.menu_id) }} />
      )}
    </div>
    </div>
  )
}

function NewMenuModal({ venues, onClose, onCreated }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [form, setForm] = useState({
    name: '', slug: '', tagline: '', venue_id: '',
    is_published: true, sort_order: 0, print_columns: 4,
  })
  const set = (k, v) => setForm(s => ({ ...s, [k]: v }))
  const create = useMutation({
    mutationFn: () => api.post('/menus', { ...form, venue_id: form.venue_id || null }),
    onSuccess: (m) => {
      qc.invalidateQueries({ queryKey: ['menus'] })
      onCreated(m)
    },
  })
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-lg" onClick={e => e.stopPropagation()}>
        <div className="px-5 h-14 border-b flex items-center justify-between">
          <h2 className="font-semibold text-sm">New menu</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">
          <Field label="Name">
            <Input value={form.name} onChange={e => set('name', e.target.value)}
              placeholder="Dinner Menu" autoFocus />
          </Field>
          <Field label="URL slug" hint="Lowercase letters, digits, hyphens. Will appear at /menus/{slug}.">
            <Input value={form.slug} onChange={e => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              placeholder="dinner" />
          </Field>
          <Field label="Tagline (optional)">
            <Input value={form.tagline} onChange={e => set('tagline', e.target.value)}
              placeholder="classics, curries & everything in between" />
          </Field>
          <Field label="Scope">
            <select value={form.venue_id} onChange={e => set('venue_id', e.target.value)}
              className="w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[36px]">
              <option value="">All venues (tenant-wide)</option>
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
          {create.isError && (
            <p className="text-xs text-destructive">{create.error?.body?.error || 'Create failed'}</p>
          )}
        </div>
        <div className="px-5 py-3 border-t flex items-center justify-end gap-2">
          <Btn variant="secondary" onClick={onClose}>Cancel</Btn>
          <Btn disabled={!form.name || !form.slug || create.isPending}
            onClick={() => create.mutate()}>
            {create.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create menu
          </Btn>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════
//  Edit view
// ════════════════════════════════════════════════════════════

function ensureIds(menu) {
  // Existing sections/items/notes carry a server id already; new ones get a
  // fresh uuid here. Both are sent on save and the server keeps them, so
  // a section or dish keeps its id for good — the print designer
  // (menu_print_designs.layout) points at them by id.
  return {
    ...menu,
    sections: (menu.sections || []).map(s => ({
      ...s,
      id: s.id || crypto.randomUUID(),
      items: (s.items || []).map(it => ({ ...it, id: it.id || crypto.randomUUID() })),
    })),
    // Footer notes keep their ids too: a designer footer-notes block can
    // pick which ones it shows (opts.callout_ids).
    callouts: (menu.callouts || []).map(c => ({ ...c, id: c.id || crypto.randomUUID() })),
  }
}

// A copy of a dish for the draft, to go just after it: a new id, "(copy)"
// on the name, everything else as it is (price, options with this dish's own
// prices, tags, till and tax settings, photo). A combo's steps and choices
// get fresh ids with their conditions following them, as remapCombo() does
// on the server when a whole menu is copied; `map` (old id -> new id) moves
// choices to copied dishes and sections (a section copied whole). Saved with
// Save changes.
function copyOfDish(item, { id = crypto.randomUUID(), rename = true, map = {} } = {}) {
  const copy = structuredClone(item)
  copy.id = id
  if (rename) copy.name = (item.name || 'Dish').slice(0, 193) + ' (copy)'
  if (copy.combo && Array.isArray(copy.combo.steps)) {
    const ids = {}
    const fresh = id => (id ? (ids[id] ||= crypto.randomUUID()) : id)
    copy.combo = {
      ...copy.combo,
      steps: copy.combo.steps.map(st => ({
        ...st,
        id: fresh(st.id),
        when: st.when && st.when.step_id
          ? { ...st.when, step_id: fresh(st.when.step_id), option_ids: (st.when.option_ids || []).map(fresh) }
          : st.when,
        options: (st.options || []).map(o => ({
          ...o, id: fresh(o.id),
          ...(o.item_id && map[o.item_id] ? { item_id: map[o.item_id] } : {}),
          ...(o.section_id && map[o.section_id] ? { section_id: map[o.section_id] } : {}),
        })),
      })),
    }
  }
  return copy
}

// A copy of a section with all its dishes, to go just after it: "(copy)" on
// the title, its settings and picture, every dish copied under its own name.
// A combo in it offering a dish of this section, or the section itself,
// offers the copy's.
function copyOfSection(section) {
  const id = crypto.randomUUID()
  const map = { [section.id]: id }
  for (const it of section.items || []) map[it.id] = crypto.randomUUID()
  return {
    ...structuredClone({ ...section, items: [] }),
    id,
    title: (section.title || 'Section').slice(0, 193) + ' (copy)',
    items: (section.items || []).map(it => copyOfDish(it, { id: map[it.id], rename: false, map })),
  }
}

// A dish's own options turned into the option group groupId, in the draft:
// the group goes first among the dish's groups (its own options were asked
// first), with this dish's prices as overrides, and the own options go. Meal
// deals on this menu that changed them inside the deal (a choice's
// groups.variants) change the group instead (moveDealGroup(), optionIds:
// 'v:<label>' -> the group's option id); a whole-section choice keeps its
// entry for the section's other dishes too.
function withOwnOptionsAsGroup(sections, sectionId, itemId, groupId, overrides, optionIds) {
  const remap = o => {
    const mine = (o.type === 'item' && o.item_id === itemId) || (o.type === 'section' && o.section_id === sectionId)
    if (!mine || !o.groups) return o
    const groups = moveDealGroup(o.groups, 'variants', groupId, optionIds, { keepOld: o.type === 'section' })
    if (groups) return { ...o, groups }
    const { groups: _gone, ...rest } = o
    return rest
  }
  return sections.map(sec => ({
    ...sec,
    items: (sec.items || []).map(it => {
      let next = it
      if (it.id === itemId) {
        next = {
          ...it,
          variants: [],
          variant_groups: [{ group_id: groupId, overrides }, ...(it.variant_groups || []).filter(g => g.group_id !== groupId)],
        }
      }
      if (next.kind === 'combo' && Array.isArray(next.combo?.steps)) {
        next = { ...next, combo: { ...next.combo, steps: next.combo.steps.map(st => ({ ...st, options: (st.options || []).map(remap) })) } }
      }
      return next
    }),
  }))
}

// A top bar button: icon and words from sm up, the icon alone (44 px) below.
const TOP_BTN = 'inline-flex items-center justify-center gap-1.5 text-sm px-2.5 sm:px-3 min-h-[44px] min-w-[44px] touch-manipulation'

// The dish and section panels: beside the list from md up, a full-screen
// sheet below (no room beside the list on a phone).
const SIDE_PANEL = 'border rounded-lg bg-background flex flex-col w-[380px] shrink-0 max-h-[calc(100vh-140px)] sticky top-[76px] '
  + 'max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-auto max-md:max-h-none max-md:rounded-none max-md:border-0'

function MenuEditor({ id, onBack, openSection = null, openDish = null, onLinkDone }) {
  const api = useApi()
  const navigate = useNavigate()
  const qc  = useQueryClient()
  const { canManage } = usePermission('menus')

  const { data: menu, isLoading } = useQuery({
    queryKey: ['menu', id],
    queryFn:  () => api.get(`/menus/${id}`),
  })
  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })
  const { data: variantGroups = [] } = useQuery({
    queryKey: ['menu-variant-groups'],
    queryFn:  () => api.get('/menus/variant-groups'),
  })

  const [draft, setDraft] = useState(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  // One side panel at a time: a dish or a section.
  const [selectedItemId, setSelectedItemIdRaw] = useState(openDish || null)
  const [selectedSectionId, setSelectedSectionIdRaw] = useState(openDish ? null : (openSection || null))
  const setSelectedItemId    = (id) => { setSelectedItemIdRaw(id); if (id) setSelectedSectionIdRaw(null) }
  const setSelectedSectionId = (id) => { setSelectedSectionIdRaw(id); if (id) setSelectedItemIdRaw(null) }
  // The dish or section a link opened, closed or swapped for another: the link is done.
  useEffect(() => {
    if (openDish ? selectedItemId !== openDish : openSection && selectedSectionId !== openSection) onLinkDone?.()
  }, [selectedItemId, selectedSectionId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (menu) setDraft(ensureIds(structuredClone(menu)))
  }, [menu])

  const dirty = useMemo(() => menu && draft &&
    JSON.stringify(ensureIds(structuredClone(menu))) !== JSON.stringify(draft),
    [menu, draft])
  // The sidebar, the search and All menus ask before they drop these (components/layout/leaveGuard.jsx).
  useUnsavedWork(canManage && !!dirty)
  const leave = useLeaveQuestion()

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        name: draft.name, slug: draft.slug,
        venue_id: draft.venue_id || null,
        tagline: draft.tagline || null,
        service_times: draft.service_times || null,
        intro_line: draft.intro_line || null,
        is_published: !!draft.is_published,
        sort_order: draft.sort_order ?? 0,
        print_columns: draft.print_columns ?? 4,
        print_orientation: draft.print_orientation || 'landscape',
        print_paper_size: draft.print_paper_size || 'A4',
        print_hide_variant_group_headers: !!draft.print_hide_variant_group_headers,
        print_settings: draft.print_settings || {},
        hide_zero_priced_variants: !!draft.hide_zero_priced_variants,
        hide_unpriced_variants: !!draft.hide_unpriced_variants,
        tax: cleanTax(draft.tax),
        item_type: cleanItemType(draft.item_type) || 'food',
        sections: (draft.sections || []).map((s, si) => ({
          id: s.id,
          title: s.title, subtitle: s.subtitle || null, highlight: !!s.highlight,
          image_url: s.image_url || null,
          print_break_before: s.print_break_before || 'none',
          print_keep_together: !!s.print_keep_together,
          tax: cleanTax(s.tax),
          item_type: cleanItemType(s.item_type),
          visibility: s.visibility || 'show',
          pos_course_id: s.pos_course_id || null,
          pos_colour: s.pos_colour || null,
          sort_order: si,
          items: (s.items || []).map((it, ii) => ({
            id: it.id,
            name: it.name,
            native_name: it.native_name || null,
            description: it.description || null,
            price_pence: it.price_pence ?? null,
            calories: it.calories ?? null,
            notes: it.notes || null,
            is_featured: !!it.is_featured,
            image_url: it.image_url || null,
            sort_order: ii,
            is_orderable: it.is_orderable !== false,
            tax: cleanTax(it.tax),
            item_type: cleanItemType(it.item_type),
            sku: cleanSku(it.sku), barcode: cleanBarcode(it.barcode),
            option_codes: (it.option_codes || [])
              .map(oc => ({ option_id: oc.option_id, sku: cleanSku(oc.sku), barcode: cleanBarcode(oc.barcode) }))
              .filter(oc => oc.sku || oc.barcode),
            min_order_qty: it.min_order_qty > 1 ? it.min_order_qty : null,
            kind: it.kind === 'combo' ? 'combo' : 'dish',
            kitchen_name: it.kitchen_name || null,
            pos_course_id: it.pos_course_id || null,
            pos_colour: it.pos_colour || null,
            combo: comboPayload(it),
            // A dish's own options (menu_item_variants: sample menus, older
            // menus, imports) go back as they are. They can't be edited
            // here (new options come from option groups), only turned into
            // a group or removed in the dish panel; sending none deleted them.
            variants: (it.variants || []).map((v, vi) => ({ label: v.label, price_pence: v.price_pence ?? 0, sort_order: vi })),
            variant_groups: (it.variant_groups || []).map((g, gi) => ({
              group_id: g.group_id,
              sort_order: gi,
              overrides: overridesOf(g),
            })),
            dietary: it.dietary || [],
            allergen_levels: it.allergen_levels || {},
          })),
        })),
        callouts: (draft.callouts || []).map((c, ci) => ({ ...c, sort_order: ci })),
      }
      return api.patch(`/menus/${id}`, payload)
    },
    onSuccess: (m) => {
      qc.setQueryData(['menu', id], m)
      qc.invalidateQueries({ queryKey: ['menus'] })
      qc.invalidateQueries({ queryKey: ['allergen-matrix', id] })
      qc.invalidateQueries({ queryKey: ['menu-publish', id] })
    },
  })

  const tillCourses = useTillCourses()
  const openPreview = useOpenPreview()
  const taxLk = useTaxLookups()
  // Every tax setting on the menu checked before saving (the API refuses the same).
  const taxIssues = useMemo(() => {
    if (!draft || !taxLk.loaded) return []
    const out = taxSettingProblems(draft.tax, taxLk).map(p => 'Menu: ' + p)
    for (const sec of draft.sections || []) {
      out.push(...taxSettingProblems(sec.tax, taxLk).map(p => sec.title + ': ' + p))
      for (const it of sec.items || []) out.push(...taxSettingProblems(it.tax, taxLk).map(p => it.name + ': ' + p))
    }
    return out
  }, [draft, taxLk])
  // Product codes and barcodes (migration 268): good barcodes, each code once (the API refuses the same).
  const codeIssues = useMemo(() => (draft ? codeProblems(draft) : []), [draft])

  if (isLoading || !draft) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    )
  }

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }))

  // ── Selected item lookup + mutators (by stable id, across sections) ──
  let selectedItem = null
  if (selectedItemId) {
    outer: for (let si = 0; si < (draft.sections || []).length; si++) {
      const items = draft.sections[si].items || []
      for (let ii = 0; ii < items.length; ii++) {
        if (items[ii].id === selectedItemId) { selectedItem = { si, ii, item: items[ii] }; break outer }
      }
    }
  }
  const selectedSectionIndex = selectedSectionId
    ? (draft.sections || []).findIndex(sec => sec.id === selectedSectionId) : -1
  const selectedSection = selectedSectionIndex >= 0 ? draft.sections[selectedSectionIndex] : null
  // A link to a dish or section this menu no longer has (removed since).
  const linkGone = openDish ? (selectedItemId === openDish && !selectedItem ? 'dish' : null)
    : openSection && selectedSectionId === openSection && !selectedSection ? 'section' : null
  function patchSection(sectionIndex, patch) {
    const sections = draft.sections.slice()
    sections[sectionIndex] = { ...sections[sectionIndex], ...patch }
    set('sections', sections)
  }
  function removeSectionAt(sectionIndex) {
    set('sections', draft.sections.filter((_, j) => j !== sectionIndex))
  }
  function copySectionAt(sectionIndex) {
    const copy = copyOfSection(draft.sections[sectionIndex])
    const sections = draft.sections.slice()
    sections.splice(sectionIndex + 1, 0, copy)
    set('sections', sections)
    setSelectedSectionId(copy.id)
  }

  function patchItem(sectionIndex, itemIndex, patch) {
    const sections = draft.sections.slice()
    const items = sections[sectionIndex].items.slice()
    items[itemIndex] = { ...items[itemIndex], ...patch }
    sections[sectionIndex] = { ...sections[sectionIndex], items }
    set('sections', sections)
  }
  function removeItemAt(sectionIndex, itemIndex) {
    const sections = draft.sections.slice()
    sections[sectionIndex] = { ...sections[sectionIndex], items: sections[sectionIndex].items.filter((_, j) => j !== itemIndex) }
    set('sections', sections)
  }
  function copyItemAt(sectionIndex, itemIndex) {
    const sections = draft.sections.slice()
    const items = sections[sectionIndex].items.slice()
    const copy = copyOfDish(items[itemIndex])
    items.splice(itemIndex + 1, 0, copy)
    sections[sectionIndex] = { ...sections[sectionIndex], items }
    set('sections', sections)
    setSelectedItemId(copy.id)
  }
  // A dish's own options became the option group `group` (OwnOptionsCard
  // made or found it): see withOwnOptionsAsGroup().
  function ownOptionsToGroup(sectionIndex, itemIndex, group, overrides, optionIds) {
    const sec = draft.sections[sectionIndex]
    set('sections', withOwnOptionsAsGroup(draft.sections, sec.id, sec.items[itemIndex].id, group.id, overrides, optionIds))
  }

  return (
    <div className="h-full overflow-y-auto">
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5 pb-24">
      {/* Top bar — sticks to the scroll container, not the viewport. On a
          phone the buttons wrap under the name and show only their icons. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sticky top-0 z-10 bg-background/95 backdrop-blur py-2 sm:py-3 -mx-4 sm:-mx-6 px-4 sm:px-6 max-lg:notouch:pl-14 border-b" data-testid="menu-top-bar">
        <div className="flex items-center gap-3 min-w-0 flex-1 basis-[13rem]">
          <button onClick={() => leave(onBack)} data-testid="menu-all-menus" className="text-sm text-muted-foreground hover:text-foreground shrink-0 min-h-[44px] touch-manipulation">
            ← All menus
          </button>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{draft.name}</p>
            <p className="text-xs text-muted-foreground truncate">/menus/{draft.slug}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-1 sm:gap-x-2 gap-y-1 ml-auto">
          {canManage && <button onClick={() => setDetailsOpen(true)} aria-label="Settings" title={menuWord(draft.item_type) + " settings"}
            className={TOP_BTN + ' text-muted-foreground hover:text-foreground'}>
            <SettingsIcon className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Settings</span>
          </button>}
          {!canManage ? null : dirty ? (
            <span title="Save your changes first — the designer shows the saved menu." aria-label="Design print (save first)"
              className={TOP_BTN + ' text-muted-foreground/50 cursor-not-allowed select-none'}>
              <LayoutTemplate className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Design print</span>
            </span>
          ) : (
            <button onClick={() => navigate(`/menus/print-designs/${id}`, { state: { from: 'menu' } })} aria-label="Design print" title="Design the printed menu"
              className={TOP_BTN + ' text-muted-foreground hover:text-foreground'}>
              <LayoutTemplate className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Design print</span>
              {draft.design_count > 0 && <span className="text-[10px] px-1 rounded bg-blue-100 text-blue-700">{draft.design_count}</span>}
            </button>
          )}
          {dirty ? (
            <>
              <span title="Save your changes first — the print page shows what's saved, not this draft." aria-label="Print (save first)"
                className={TOP_BTN + ' text-muted-foreground/50 cursor-not-allowed select-none'}>
                <Printer className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Print</span>
              </span>
              <span title="Save your changes first — the dietary list shows what's saved, not this draft." aria-label="Dietary list (save first)"
                className={TOP_BTN + ' text-muted-foreground/50 cursor-not-allowed select-none'}>
                <Leaf className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Dietary list</span>
              </span>
            </>
          ) : (
            <>
              {/* The saved menu (draft), so changes can be checked before publishing. */}
              <button type="button" onClick={() => openPreview(id)} title="Print this menu as saved (may differ from the live menu)" aria-label="Print"
                className={TOP_BTN + ' text-muted-foreground hover:text-foreground'}>
                <Printer className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Print</span>
              </button>
              <button type="button" onClick={() => openPreview(id, { view: 'dietary' })} aria-label="Dietary list"
                title="Print a list of dishes with their dietary icons, as saved"
                className={TOP_BTN + ' text-muted-foreground hover:text-foreground'}>
                <Leaf className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Dietary list</span>
              </button>
            </>
          )}
          {/* On a phone the Save bar at the bottom is the Save button (it shows while there are changes). */}
          {canManage && <span className="hidden sm:contents"><Btn disabled={!dirty || save.isPending || taxIssues.length > 0 || codeIssues.length > 0} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            {dirty ? 'Save changes' : 'Saved'}
          </Btn></span>}
          {/* Save, then publish: the saved draft goes live from here (MenuPublish.jsx). */}
          <PublishButton menuId={id} dirty={!!dirty} canManage={canManage} />
        </div>
      </div>

      {canManage && codeIssues.length > 0 && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-4 py-3" data-testid="code-issues">
          <strong>Fix the codes before saving:</strong> {codeIssues[0]}
        </div>
      )}
      {canManage && taxIssues.length > 0 && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-4 py-3" data-testid="tax-issues">
          <strong>Fix the tax settings before saving:</strong> {taxIssues[0]}
        </div>
      )}
      {save.isError && (
        <div className="bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-md px-4 py-3">
          <strong>Save failed:</strong> {save.error?.body?.error || save.error?.message || 'Unknown error'}
        </div>
      )}

      {!canManage && <ReadOnlyNotice what="this menu" />}
      {linkGone && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 text-amber-900 px-4 py-2 text-sm" data-testid="link-not-found">
          <span className="flex-1 min-w-[12rem]">That {linkGone} isn't on this menu any more.</span>
          <button onClick={() => (linkGone === 'dish' ? setSelectedItemId(null) : setSelectedSectionId(null))}
            className="min-h-[48px] min-w-[48px] px-3 rounded-md border bg-background text-sm touch-manipulation">OK</button>
        </div>
      )}
      <MenuReadOnly.Provider value={!canManage}>
      {/* Sections + dish list, with a right-hand drawer for the selected dish or section */}
      <div className="flex gap-4 items-start">
        <div className="flex-1 min-w-0">
          <SectionsPanel
            sections={draft.sections || []}
            selectedItemId={selectedItemId}
            onSelectItem={setSelectedItemId}
            selectedSectionId={selectedSectionId}
            onSelectSection={setSelectedSectionId}
            onChange={(sections) => set('sections', sections)} />
        </div>

        {selectedSection && (
          <SectionDrawer key={selectedSection.id}
            section={selectedSection}
            menuTax={draft.tax}
            menuType={cleanItemType(draft.item_type) || 'food'}
            courses={tillCourses}
            onChange={(patch) => patchSection(selectedSectionIndex, patch)}
            onCopy={() => copySectionAt(selectedSectionIndex)}
            onRemove={() => { removeSectionAt(selectedSectionIndex); setSelectedSectionId(null) }}
            onClose={() => setSelectedSectionId(null)} />
        )}

        {selectedItem && (
          <ItemDrawer key={selectedItem.item.id}
            item={selectedItem.item}
            section={draft.sections[selectedItem.si]}
            menuTax={draft.tax}
            menuType={cleanItemType(draft.item_type) || 'food'}
            dietaryTags={draft.dietary_tags || []}
            variantGroups={variantGroups}
            sections={draft.sections || []}
            courses={tillCourses}
            onChange={(patch) => patchItem(selectedItem.si, selectedItem.ii, patch)}
            onOwnOptionsToGroup={(group, overrides, optionIds) => ownOptionsToGroup(selectedItem.si, selectedItem.ii, group, overrides, optionIds)}
            onCopy={() => copyItemAt(selectedItem.si, selectedItem.ii)}
            onRemove={() => { removeItemAt(selectedItem.si, selectedItem.ii); setSelectedItemId(null) }}
            onClose={() => setSelectedItemId(null)} />
        )}
      </div>

      {/* Callouts */}
      <CalloutsPanel
        callouts={draft.callouts || []}
        onChange={(callouts) => set('callouts', callouts)} />
      </MenuReadOnly.Provider>

      {/* Sticky bottom save bar (mirror of top, easier to reach when long) */}
      {canManage && dirty && (
        <div className="fixed bottom-0 left-0 right-0 bg-background border-t shadow-lg z-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-end gap-2">
            <span className="text-xs text-muted-foreground">Unsaved changes.</span>
            <Btn disabled={save.isPending || taxIssues.length > 0 || codeIssues.length > 0} onClick={() => save.mutate()}>
              {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save changes
            </Btn>
          </div>
        </div>
      )}
    </div>

    {detailsOpen && (
      <MenuDetailsModal draft={draft} venues={venues} onChange={set} onClose={() => setDetailsOpen(false)} />
    )}
    </div>
  )
}

// ── Menu details modal (name, slug, scope, print settings…) ─

function MenuDetailsModal({ draft, venues, onChange, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="px-5 h-14 border-b flex items-center justify-between sticky top-0 bg-background">
          <h2 className="font-semibold text-sm">Menu details</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Name"><Input value={draft.name} onChange={e => onChange('name', e.target.value)} /></Field>
          <Field label="URL slug">
            <Input value={draft.slug} onChange={e => onChange('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} />
          </Field>
          <Field label="Tagline"><Input value={draft.tagline || ''} onChange={e => onChange('tagline', e.target.value)} /></Field>
          <Field label="Service times" hint="e.g. 'Tue–Sat · Dinner 6 PM – 10 PM'">
            <Input value={draft.service_times || ''} onChange={e => onChange('service_times', e.target.value)} />
          </Field>
          <Field label="Scope">
            <select value={draft.venue_id || ''} onChange={e => onChange('venue_id', e.target.value || null)}
              className="w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[36px]">
              <option value="">All venues (tenant-wide)</option>
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
          <Field label="Paper size">
            <select value={draft.print_paper_size || 'A4'} onChange={e => onChange('print_paper_size', e.target.value)}
              className="w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[36px]">
              <option value="A4">A4</option>
              <option value="A3">A3</option>
            </select>
          </Field>
          <Field label="Orientation">
            <select value={draft.print_orientation || 'landscape'} onChange={e => onChange('print_orientation', e.target.value)}
              className="w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[36px]">
              <option value="landscape">Landscape</option>
              <option value="portrait">Portrait</option>
            </select>
          </Field>
          <Field label="Print columns" hint="A3 or portrait leaves more/less room per column — adjust this to match.">
            <select value={draft.print_columns ?? 4} onChange={e => onChange('print_columns', Number(e.target.value))}
              className="w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[36px]">
              {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <PrintLayoutFields draft={draft} onChange={onChange} />
          <div className="sm:col-span-2">
            <Field label="Intro line" hint="Short note shown at the top of the menu. Formatting and font choices apply on the website — the printable PDF always uses the menu's print styling.">
              <RichTextEditor
                value={draft.intro_line || ''}
                onChange={html => onChange('intro_line', html)}
                compact
                showFontFamily
                minHeight={90}
                placeholder="Looking for starters? Our dinner menu is available all day…"
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <ItemTypePicker value={cleanItemType(draft.item_type) || 'food'} onChange={t => onChange('item_type', t || 'food')}
              title="What this menu sells (a section's or a dish's own setting wins)"
              hint="Retail goods and services have no allergens, diet tags or calories. Food is food and drink." />
          </div>
          <div className="sm:col-span-2">
            <TaxBox value={draft.tax} onChange={tax => onChange('tax', tax)} under={t => [null, null, t]}
              inheritLabel="The default rate (Menus, Tax rates)"
              title="Tax for this menu (a section's or a dish's own setting wins)" />
          </div>
          <div className="sm:col-span-2 space-y-2 pt-1 border-t">
            <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
              <input type="checkbox" checked={!!draft.is_published}
                onChange={e => onChange('is_published', e.target.checked)} />
              Shown to guests: on the website, online ordering and the till once the menu is published
            </label>
            <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
              <input type="checkbox" checked={!!draft.print_hide_variant_group_headers}
                onChange={e => onChange('print_hide_variant_group_headers', e.target.checked)} />
              Don't print variant group headers (e.g. "Choose your protein")
            </label>
            <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
              <input type="checkbox" checked={!!draft.hide_zero_priced_variants}
                onChange={e => onChange('hide_zero_priced_variants', e.target.checked)} />
              Don't show a price on zero-priced variants (print, website, online ordering)
            </label>
            <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
              <input type="checkbox" checked={!!draft.hide_unpriced_variants}
                onChange={e => onChange('hide_unpriced_variants', e.target.checked)} />
              Don't show the variant option at all if it isn't priced (print, website, online ordering)
            </label>
          </div>
        </div>
        <div className="px-5 py-3 border-t flex items-center justify-end">
          <Btn onClick={onClose}>Done</Btn>
        </div>
      </div>
    </div>
  )
}

// Print layout (menus.print_settings, migration 120). Missing keys mean the
// original layout, so an untouched menu prints as before.
const FONT_SCALES = [80, 85, 90, 95, 100, 105, 110, 115, 120, 130]
const MARGINS = [
  { value: '', label: 'Standard (8mm top and bottom, 12mm sides)' },
  { value: '5', label: 'Narrow (5mm)' },
  { value: '10', label: '10mm' },
  { value: '15', label: 'Wide (15mm)' },
  { value: '20', label: 'Extra wide (20mm)' },
]
const selectCls = 'w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[44px] touch-manipulation'

function PrintLayoutFields({ draft, onChange }) {
  const ps = draft.print_settings || {}
  const setPs = (k, v) => onChange('print_settings', { ...ps, [k]: v })
  return (
    <div className="sm:col-span-2 border-t pt-3 space-y-3">
      <div>
        <p className="text-sm font-semibold">Print layout</p>
        <p className="text-xs text-muted-foreground">
          Each section can also start on a new page or column, or be kept in one piece (under its title in the menu).
          The print page marks any page that is too long for one sheet.
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Font size">
          <select value={ps.font_scale ?? 100} onChange={e => setPs('font_scale', Number(e.target.value))} className={selectCls}>
            {FONT_SCALES.map(n => <option key={n} value={n}>{n}%{n === 100 ? ' (standard)' : ''}</option>)}
          </select>
        </Field>
        <Field label="Page margins">
          <select value={ps.margin_mm == null ? '' : String(ps.margin_mm)}
            onChange={e => setPs('margin_mm', e.target.value === '' ? null : Number(e.target.value))} className={selectCls}>
            {MARGINS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Header on later pages">
          <select value={ps.repeat_header || 'first'} onChange={e => setPs('repeat_header', e.target.value)} className={selectCls}>
            <option value="first">None (first page only)</option>
            <option value="compact">One line: menu name</option>
            <option value="full">Full header on every page</option>
          </select>
        </Field>
        <Field label="Variant options per row" hint="Side by side saves space on dishes with several options (Chicken, Prawns, Beef...).">
          <select value={ps.variant_columns ?? 1} onChange={e => setPs('variant_columns', Number(e.target.value))} className={selectCls}>
            <option value={1}>1 (one per line)</option>
            <option value={2}>2 side by side</option>
            <option value={3}>3 side by side</option>
          </select>
        </Field>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
          <input type="checkbox" checked={!!ps.repeat_footer} onChange={e => setPs('repeat_footer', e.target.checked)} />
          Repeat the footer (allergen key, notes and footer line) on every page
        </label>
        <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
          <input type="checkbox" checked={!!ps.page_numbers} onChange={e => setPs('page_numbers', e.target.checked)} />
          Page numbers ("Page 1 of 3")
        </label>
        <label className="flex items-center gap-2 text-sm min-h-[44px] touch-manipulation">
          <input type="checkbox" checked={!!ps.keep_sections} onChange={e => setPs('keep_sections', e.target.checked)} />
          Keep every section in one piece
        </label>
      </div>
    </div>
  )
}

// ── Sections + dish list (compact rows, click to open the drawer) ──

function SectionsPanel({ sections, selectedItemId, onSelectItem, selectedSectionId, onSelectSection, onChange }) {
  const set = (i, patch) => {
    const next = sections.slice(); next[i] = { ...next[i], ...patch }; onChange(next)
  }
  const setItems = (i, items) => set(i, { items })
  const addSection = () => {
    const section = {
      id: crypto.randomUUID(), title: 'New section', subtitle: '', highlight: false, image_url: null,
      print_break_before: 'none', print_keep_together: false,
      tax: { rate: null, rules: [] }, visibility: 'show', items: [],
    }
    onChange([...sections, section])
    onSelectSection(section.id)
  }
  const moveSection = (i, dir) => {
    const j = i + dir; if (j < 0 || j >= sections.length) return
    const next = sections.slice();[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  const copySection = (i) => {
    const copy = copyOfSection(sections[i])
    onChange([...sections.slice(0, i + 1), copy, ...sections.slice(i + 1)])
    onSelectSection(copy.id)
  }

  const readOnly = useContext(MenuReadOnly)
  return (
    <Card title="Sections" description="Group dishes into sections (Starters, Soups, Curries…)."
      action={readOnly ? null : <Btn variant="secondary" onClick={addSection}><Plus className="w-3.5 h-3.5" /> Add section</Btn>}>
      {sections.length === 0
        ? <p className="text-sm text-muted-foreground text-center py-4">No sections yet.</p>
        : (
          <div className="space-y-3">
            {sections.map((s, i) => (
              <SectionEditor key={s.id} section={s}
                index={i} total={sections.length}
                selectedItemId={selectedItemId}
                onSelectItem={onSelectItem}
                selected={s.id === selectedSectionId}
                onSelect={() => onSelectSection(s.id)}
                onMoveUp={() => moveSection(i, -1)}
                onMoveDown={() => moveSection(i, 1)}
                onCopy={() => copySection(i)}
                onItemsChange={(items) => setItems(i, items)} />
            ))}
          </div>
        )}
    </Card>
  )
}

function SectionEditor({ section, index, total, selectedItemId, onSelectItem, selected, onSelect, onMoveUp, onMoveDown, onCopy, onItemsChange }) {
  const readOnly = useContext(MenuReadOnly)
  const [open, setOpen] = useState(true)
  const items = section.items || []
  const lk = useTaxLookups()
  const vat = sectionTaxLabel(section, lk)
  const breakLabel = section.print_break_before === 'page' ? 'New page'
    : section.print_break_before === 'column' ? 'New column' : null

  const addItem = () => {
    const item = {
      id: crypto.randomUUID(), name: 'New dish', native_name: '', description: '',
      price_pence: null, calories: null, notes: '', is_featured: false, image_url: null,
      is_orderable: true, tax: { rate: null, rules: [] }, min_order_qty: null,
      variants: [], variant_groups: [], dietary: [], allergen_levels: {},
    }
    onItemsChange([...items, item])
    onSelectItem(item.id)
  }
  const removeItem = (i) => {
    const removed = items[i]
    onItemsChange(items.filter((_, j) => j !== i))
    if (removed && removed.id === selectedItemId) onSelectItem(null)
  }
  const copyItem = (i) => {
    const copy = copyOfDish(items[i])
    onItemsChange([...items.slice(0, i + 1), copy, ...items.slice(i + 1)])
    onSelectItem(copy.id)
  }
  const moveItem = (i, dir) => {
    const j = i + dir; if (j < 0 || j >= items.length) return
    const next = items.slice();[next[i], next[j]] = [next[j], next[i]]
    onItemsChange(next)
  }
  // Drag to reorder. Each section has its own DndContext, so a dish can
  // only be dropped among the dishes of its own section.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    const from = items.findIndex(it => it.id === active.id)
    const to = items.findIndex(it => it.id === over.id)
    if (from < 0 || to < 0) return
    onItemsChange(arrayMove(items, from, to))
  }

  return (
    <div className={cn('border rounded-lg overflow-hidden bg-sky-50',
      selected ? 'border-primary ring-1 ring-primary/30' : 'border-sky-200')}>
      {/* Section header: tap anywhere on it to edit the section in the side panel.
          The title keeps at least 8rem: on a narrow screen the badges and
          buttons wrap onto a second line instead. */}
      <div onClick={onSelect} data-testid="section-head"
        className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 cursor-pointer touch-manipulation min-h-[52px]',
          selected ? 'bg-primary/10' : 'bg-sky-100 hover:bg-sky-200/60')}>
        <button type="button" onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
          className="p-1 min-w-[32px] min-h-[32px] flex items-center justify-center touch-manipulation"
          title={open ? 'Collapse' : 'Expand'}>
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <div className="w-9 h-9 rounded-md border overflow-hidden bg-white flex items-center justify-center shrink-0">
          {section.image_url
            ? <img src={section.image_url} alt="" className="w-full h-full object-cover" />
            : <ImageIcon className="w-4 h-4 text-muted-foreground" />}
        </div>
        <div className="flex-1 min-w-[8rem]">
          <p className="text-sm font-semibold truncate" data-testid="section-title">{section.title || 'Untitled section'}</p>
          {section.subtitle && <p className="text-xs text-muted-foreground truncate">{section.subtitle}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <div className="hidden sm:flex items-center gap-1 shrink-0">
            {section.highlight && <Badge>Highlight</Badge>}
            <ItemTypeBadge type={cleanItemType(section.item_type)} />
            {vat && <Badge title="Section tax (used by dishes without their own)">Tax {vat}</Badge>}
            {breakLabel && <Badge title="Print">{breakLabel}</Badge>}
            {section.print_keep_together && <Badge title="Print">Keep together</Badge>}
          </div>
          {section.visibility === 'hidden' && <Badge title="Not printed, not on the website, not orderable">Hidden</Badge>}
          {section.visibility === 'website_hidden' && <Badge title="Printed menus only: not on the website or online ordering">Print only</Badge>}
          <span className="text-[11px] text-muted-foreground shrink-0">{items.length} dish{items.length === 1 ? '' : 'es'}</span>
          {!readOnly && <div className="flex items-center gap-0.5 shrink-0" onClick={e => e.stopPropagation()}>
            <button onClick={onMoveUp}   disabled={index === 0}        className="text-xs px-2 min-h-[32px] disabled:opacity-30">↑</button>
            <button onClick={onMoveDown} disabled={index === total - 1} className="text-xs px-2 min-h-[32px] disabled:opacity-30">↓</button>
            <button onClick={onCopy} aria-label={'Copy section ' + (section.title || '')} title="Copy this section with all its dishes"
              className="text-muted-foreground hover:text-foreground hover:bg-white/70 px-2 min-h-[32px] rounded">
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>}
        </div>
      </div>
      {open && (
        <div className="p-2 space-y-1">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}
            modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
            <SortableContext items={items.map(it => it.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-1">
                {items.map((it, i) => (
                  <ItemRow key={it.id} item={it}
                    index={i} total={items.length}
                    selected={it.id === selectedItemId}
                    onSelect={() => onSelectItem(it.id)}
                    onRemove={() => removeItem(i)}
                    onCopy={() => copyItem(i)}
                    onMoveUp={() => moveItem(i, -1)}
                    onMoveDown={() => moveItem(i, 1)} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
          {!readOnly && <button onClick={addItem}
            className="w-full text-xs border-2 border-dashed border-amber-300 rounded-md py-2 text-amber-800/70 hover:bg-amber-100 hover:text-amber-900 bg-amber-50/40">
            + Add dish
          </button>}
        </div>
      )}
    </div>
  )
}

function Badge({ children, title }) {
  return (
    <span title={title} className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/80 border border-sky-200 text-sky-900 whitespace-nowrap">
      {children}
    </span>
  )
}

// A removal's question, asked in the page before anything goes. Its words, and
// which removals ask, are components/menus/removeAsk.js's. It opens under its
// bin, so it scrolls itself into view, clear of the save bar (scroll-mb-20).
const intoView = el => el?.scrollIntoView({ block: 'nearest' })
function RemoveAsk({ ask, onYes, onNo, testId, className }) {
  return (
    <div ref={intoView} data-testid={testId} onClick={e => e.stopPropagation()}
      className={cn('flex flex-wrap items-center gap-2 bg-destructive/5 cursor-default scroll-mb-20', className)}>
      <p className="text-sm flex-1 min-w-[12rem]"><strong>{ask.question}</strong> {ask.detail}</p>
      <div className="flex gap-2">
        <button type="button" onClick={onYes} data-testid="remove-yes"
          className="text-sm font-medium rounded-md px-3 min-h-[48px] bg-destructive text-destructive-foreground touch-manipulation">
          {ask.yes}
        </button>
        <button type="button" onClick={onNo} data-testid="remove-no"
          className="text-sm rounded-md px-3 min-h-[48px] border bg-background touch-manipulation">{ask.no}</button>
      </div>
    </div>
  )
}

// "Zero + 1 exception" style summary of a section's own tax, or null when it
// uses the menu's.
function sectionTaxLabel(section, lk) {
  const t = normTax(section.tax)
  if (!t.rate && !t.rules.length) return null
  const rate = t.rate ? lk.rates.find(r => r.id === t.rate)?.name || 'rate' : null
  const n = t.rules.length
  return [rate, n ? n + (n === 1 ? ' exception' : ' exceptions') : null].filter(Boolean).join(' + ')
}

// Minimum order quantity stepper for online ordering (migration 133):
// null = no minimum, otherwise 2-99 (a minimum of 1 means none).
function MinQtyInput({ value, onChange }) {
  const n = value > 1 ? value : null
  const step = d => {
    const next = (n || 1) + d
    onChange(next <= 1 ? null : Math.min(99, next))
  }
  const btn = 'w-11 h-11 inline-flex items-center justify-center border rounded-md text-lg touch-manipulation disabled:opacity-40'
  return (
    <div className="inline-flex items-center gap-2">
      <button type="button" className={btn} onClick={() => step(-1)} disabled={!n} aria-label="One less">&minus;</button>
      <span className="min-w-[64px] text-center text-sm font-medium" aria-live="polite">{n ? n : 'None'}</span>
      <button type="button" className={btn} onClick={() => step(1)} disabled={n >= 99} aria-label="One more">+</button>
    </div>
  )
}

const SECTION_VISIBILITY = [
  { key: 'show',           label: 'Everywhere',        hint: 'Printed menus, the website and online ordering.' },
  { key: 'website_hidden', label: 'Hide on website',   hint: 'Printed menus only. Left out of the website and online ordering.' },
  { key: 'hidden',         label: 'Hide everywhere',   hint: 'Not printed, not on the website, not orderable. It stays here so you can show it again.' },
]

function SectionDrawer({ section, menuTax, menuType = 'food', courses, onChange, onCopy, onRemove, onClose }) {
  const readOnly = useContext(MenuReadOnly)
  const [asking, setAsking] = useState(false)
  return (
    <aside className={SIDE_PANEL} data-testid="section-panel">
      <div className="flex items-center gap-2 px-4 py-3 border-b shrink-0">
        <p className="text-sm font-semibold flex-1 truncate">{readOnly ? 'Section' : 'Edit section'}</p>
        {!readOnly && <button onClick={onCopy} data-testid="section-copy"
          className="inline-flex items-center gap-1 text-xs px-2 min-h-[32px] rounded border text-muted-foreground hover:text-foreground hover:bg-accent touch-manipulation"
          title="Copy this section with all its dishes: the copy goes just after it">
          <Copy className="w-3.5 h-3.5" /> Copy
        </button>}
        {!readOnly && <button onClick={() => setAsking(true)} className="text-destructive hover:bg-destructive/10 p-1.5 rounded" title="Delete section">
          <Trash2 className="w-3.5 h-3.5" />
        </button>}
        <button onClick={onClose} aria-label="Close" data-testid="section-panel-close" className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-accent">
          <X className="w-4 h-4" />
        </button>
      </div>
      {asking && (
        <RemoveAsk ask={sectionAsk(section)} testId="section-ask" className="px-4 py-3 border-b shrink-0"
          onYes={onRemove} onNo={() => setAsking(false)} />
      )}
      <div className="flex-1 min-h-0 overflow-y-auto">
      <ReadOnlyFieldset disabled={readOnly} className="px-4 pt-4 pb-24 space-y-4">
        <div className="flex items-start gap-3">
          <SectionImagePicker url={section.image_url || null} onChange={(image_url) => onChange({ image_url })} disabled={readOnly} />
          <div className="flex-1 space-y-2">
            <Input value={section.title} onChange={e => onChange({ title: e.target.value })}
              placeholder="Section title (e.g. Starters)" className="font-medium" />
            <Input value={section.subtitle || ''} onChange={e => onChange({ subtitle: e.target.value })}
              placeholder="Subtitle (optional)" />
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground -mt-2">
          The small image shows next to the section heading, never bigger than the heading text.
        </p>

        <label className="inline-flex items-center gap-2 text-sm min-h-[36px]">
          <input type="checkbox" checked={!!section.highlight}
            onChange={e => onChange({ highlight: e.target.checked })} />
          Highlight this section
        </label>

        <div className="rounded-md border p-3 space-y-2">
          <p className="text-xs font-medium">Where it shows</p>
          <div className="grid grid-cols-3 gap-1.5">
            {SECTION_VISIBILITY.map(o => (
              <button key={o.key} type="button" onClick={() => onChange({ visibility: o.key })}
                aria-pressed={(section.visibility || 'show') === o.key}
                className={cn('text-xs rounded-md border px-2 min-h-[44px] touch-manipulation leading-tight',
                  (section.visibility || 'show') === o.key
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background hover:bg-accent')}>
                {o.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {SECTION_VISIBILITY.find(o => o.key === (section.visibility || 'show')).hint}
          </p>
        </div>

        <div className="rounded-md border p-3 space-y-2">
          <p className="text-xs font-medium">Print</p>
          <select value={section.print_break_before || 'none'}
            onChange={e => onChange({ print_break_before: e.target.value })}
            className="w-full text-sm border rounded-md px-2 bg-background min-h-[44px] touch-manipulation">
            <option value="none">Continue after the previous section</option>
            <option value="column">Start in a new column</option>
            <option value="page">Start on a new page</option>
          </select>
          <label className="flex items-center gap-2 text-sm min-h-[40px] touch-manipulation">
            <input type="checkbox" checked={!!section.print_keep_together}
              onChange={e => onChange({ print_keep_together: e.target.checked })} />
            Keep in one piece (don&apos;t split across columns or pages)
          </label>
        </div>

        <ItemTypePicker value={section.item_type} onChange={item_type => onChange({ item_type })}
          inherit={menuType} inheritLabel="Same as the menu" readOnly={readOnly}
          title="What this section sells (a dish's own setting wins)" />

        <TaxBox value={section.tax} onChange={tax => onChange({ tax })} under={t => [null, t, menuTax]}
          inheritLabel="Same as the menu" readOnly={readOnly}
          title="Tax for the dishes in this section (a dish's own setting wins)" />

        <SectionTillFields section={section} courses={courses} onChange={onChange} />
      </ReadOnlyFieldset>
      </div>
    </aside>
  )
}

// Compact row — name, price, attached-group + dietary badges. Click
// anywhere on the row to open it in the drawer; drag the grip to reorder
// within the section. The name never gets less than min-w-[7rem]: where the
// row is narrower (a phone, a tablet with the side panel open) the badges,
// price and buttons wrap onto a second line instead of squeezing it away.
function ItemRow({ item, index, total, selected, onSelect, onRemove, onCopy, onMoveUp, onMoveDown }) {
  const groupCount = (item.variant_groups || []).length
  const ownCount = (item.variants || []).length
  const readOnly = useContext(MenuReadOnly)
  const [asking, setAsking] = useState(false)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: readOnly })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={onSelect}
      data-testid="dish-row"
      className={cn(
        'relative flex flex-wrap items-center gap-x-2 pr-2.5 py-1 rounded-md border cursor-pointer bg-white hover:border-primary/50',
        selected ? 'border-primary ring-1 ring-primary/30 bg-primary/5' : 'border-amber-200',
        isDragging && 'z-10 shadow-lg opacity-90',
      )}>
      {readOnly ? <span className="w-2 shrink-0" /> : (
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
          onClick={e => e.stopPropagation()}
          aria-label={`Drag to reorder ${item.name || 'dish'}`}
          className="w-10 min-h-[44px] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground">
          <GripVertical className="w-4 h-4" />
        </button>
      )}
      {item.image_url
        ? <img src={item.image_url} alt="" className="w-7 h-7 rounded object-cover shrink-0" />
        : <ImageIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
      <span className="text-sm font-medium truncate flex-1 min-w-[7rem]" data-testid="dish-name">{item.name || 'Untitled dish'}</span>
      <div className="flex flex-wrap items-center justify-end gap-x-2 ml-auto">
      {groupCount > 0 && (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-800 inline-flex items-center gap-1 shrink-0"
          title={`${groupCount} option group${groupCount === 1 ? '' : 's'}`}>
          <Layers className="w-2.5 h-2.5" /> {groupCount}
        </span>
      )}
      {ownCount > 0 && (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 inline-flex items-center gap-1 shrink-0"
          title={`${ownCount} option${ownCount === 1 ? '' : 's'} on this dish only`} data-testid="dish-own-options">
          <List className="w-2.5 h-2.5" /> {ownCount}
        </span>
      )}
      <ItemTypeBadge type={cleanItemType(item.item_type)} />
      {item.min_order_qty > 1 && (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 shrink-0" title="Minimum order quantity (online ordering)">Min {item.min_order_qty}</span>
      )}
      {item.kind === 'combo' && (
        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-800 shrink-0" title={item.combo?.mode === 'auto' ? 'Combo, also applied by itself to separate dishes' : 'Combo'}>
          Combo{item.combo?.mode === 'auto' ? ' · auto' : ''}
        </span>
      )}
      {(item.dietary || []).length > 0 && (
        <span className="text-[10px] text-muted-foreground shrink-0">{item.dietary.length} tag{item.dietary.length === 1 ? '' : 's'}</span>
      )}
      <span className="text-xs font-mono text-muted-foreground shrink-0 w-16 text-right">{formatPrice(item.price_pence)}</span>
      {!readOnly && <div className="flex items-center gap-0.5 shrink-0" onClick={e => e.stopPropagation()}>
        <button onClick={onMoveUp}   disabled={index === 0}        className="text-xs px-1.5 min-h-[32px] disabled:opacity-30">↑</button>
        <button onClick={onMoveDown} disabled={index === total - 1} className="text-xs px-1.5 min-h-[32px] disabled:opacity-30">↓</button>
        <button onClick={onCopy} aria-label={'Copy ' + (item.name || 'dish')} title="Copy dish"
          className="text-muted-foreground hover:text-foreground hover:bg-accent p-1 min-h-[32px] rounded">
          <Copy className="w-3 h-3" />
        </button>
        {/* 48 px to tap, 8 px clear of Copy; the negative margins keep the row's height and edge. */}
        <button onClick={() => setAsking(true)} aria-label={'Delete ' + (item.name || 'dish')} title="Delete dish"
          className="w-12 h-12 -my-0.5 ml-1.5 -mr-2.5 inline-flex items-center justify-center text-destructive hover:bg-destructive/10 rounded touch-manipulation">
          <Trash2 className="w-3 h-3" />
        </button>
      </div>}
      </div>
      {asking && (
        <RemoveAsk ask={dishAsk(item)} testId="dish-ask"
          className="basis-full min-w-0 ml-2.5 my-1 px-3 py-2 rounded-md border border-destructive/40"
          onYes={onRemove} onNo={() => setAsking(false)} />
      )}
    </div>
  )
}

// Compact icon-style picker for a section's category image — deliberately
// small (fits inline in the section header bar) since the image is meant
// to render no bigger than the heading font next to it on the live site,
// not as a hero-sized photo like a dish's ItemImagePicker.
// A picture dropped from the computer onto a dish or section picture:
// uploaded to the Media library (same scope as the picker) and used.
function useDroppedPicture(scope, onChange) {
  const api = useApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function onFiles(files) {
    setBusy(true); setError(null)
    try {
      const item = await uploadMedia(api, files[0], scope)
      onChange(item.url)
    } catch (e) {
      setError(e?.body?.error || e.message || 'Upload failed')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, onFiles, onRefused: setError }
}

function SectionImagePicker({ url, onChange, disabled }) {
  const [open, setOpen] = useState(false)
  const drop = useDroppedPicture('menu:section', onChange)
  return (
    <>
      <FileDropArea onFiles={drop.onFiles} onRefused={drop.onRefused} disabled={disabled || drop.busy} label={null} className="shrink-0">
        <button type="button" onClick={() => setOpen(true)} title="Category icon/image (optional): pick one, or drop a picture here"
          className="w-9 h-9 rounded-md border overflow-hidden bg-white flex items-center justify-center hover:border-primary">
          {drop.busy
            ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
            : url
              ? <img src={url} alt="" draggable={false} className="w-full h-full object-cover" />
              : <ImageIcon className="w-4 h-4 text-muted-foreground" />}
        </button>
        {url && (
          <button type="button" onClick={() => onChange(null)}
            className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-background border text-destructive flex items-center justify-center shadow-sm"
            title="Remove image">
            <X className="w-2.5 h-2.5" />
          </button>
        )}
        {drop.error && <p className="absolute left-0 top-full mt-1 w-48 z-10 text-[11px] leading-tight text-destructive bg-background">{drop.error}</p>}
      </FileDropArea>
      <MediaLibraryModal
        open={open}
        onClose={() => setOpen(false)}
        mode="picker"
        scope="menu:section"
        onPick={(pickedUrl) => { onChange(pickedUrl); setOpen(false) }}
      />
    </>
  )
}

function ItemImagePicker({ url, onChange, disabled }) {
  const [open, setOpen] = useState(false)
  const drop = useDroppedPicture('menu:item', onChange)
  return (
    <>
      <FileDropArea onFiles={drop.onFiles} onRefused={drop.onRefused} disabled={disabled || drop.busy} label="Drop" className="shrink-0">
        <button type="button" onClick={() => setOpen(true)} title="Pick a photo, or drop one here"
          className="w-16 h-16 rounded-md border overflow-hidden bg-muted/30 flex items-center justify-center hover:border-primary">
          {drop.busy
            ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            : url
              ? <img src={url} alt="" draggable={false} className="w-full h-full object-cover" />
              : <ImageIcon className="w-5 h-5 text-muted-foreground" />}
        </button>
        {url && (
          <button type="button" onClick={() => onChange(null)}
            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-background border text-destructive flex items-center justify-center shadow-sm"
            title="Remove image">
            <X className="w-3 h-3" />
          </button>
        )}
        {drop.error && <p className="text-[11px] text-destructive w-16 mt-1 leading-tight">{drop.error}</p>}
      </FileDropArea>
      <MediaLibraryModal
        open={open}
        onClose={() => setOpen(false)}
        mode="picker"
        scope="menu:item"
        onPick={(pickedUrl) => { onChange(pickedUrl); setOpen(false) }}
      />
    </>
  )
}

// A dish's price overrides for one attached group. A group loaded from the
// server carries them as options[].overridden (loadMenuFull's shape); one
// edited here carries overrides[]. Always read through this, or editing
// one option drops the others' overrides.
function overridesOf(attached) {
  if (Array.isArray(attached.overrides)) return attached.overrides
  return (attached.options || [])
    .filter(o => o.overridden)
    .map(o => ({ option_id: o.option_id, price_pence: o.price_pence }))
}

function mergeAttachedGroup(attached, library) {
  const lib = (library || []).find(g => g.id === attached.group_id)
  const ovMap = {}
  for (const o of attached.overrides || []) ovMap[o.option_id] = o.price_pence
  for (const o of attached.options || []) {
    if (o.overridden) ovMap[o.option_id] = o.price_pence
  }
  if (!lib) {
    return {
      group_id: attached.group_id,
      name: attached.name || 'Removed group',
      missing: true,
      options: attached.options || [],
    }
  }
  return {
    group_id: lib.id,
    name: lib.name,
    missing: false,
    options: (lib.options || []).map(o => {
      const hasOv = Object.prototype.hasOwnProperty.call(ovMap, o.id)
      return {
        option_id: o.id,
        label: o.label,
        default_pence: o.price_pence,
        price_pence: hasOv ? ovMap[o.id] : o.price_pence,
        overridden: hasOv && Number(ovMap[o.id]) !== Number(o.price_pence),
      }
    }),
  }
}

// ── A dish's option groups in the dish panel ──
// In the order guests are asked (till, kiosk, online ordering, website):
// drag a group by its grip to move it. Each card starts closed with a
// one-line summary; tap its name to open it and set this dish's prices.

function AttachedGroups({ attached, variantGroups, openIds, onToggle, onReorder, onDetach, onOverride }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    const from = attached.findIndex(g => g.group_id === active.id)
    const to = attached.findIndex(g => g.group_id === over.id)
    if (from < 0 || to < 0) return
    onReorder(arrayMove(attached, from, to))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
      <SortableContext items={attached.map(g => g.group_id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-1.5" data-testid="dish-groups">
          {attached.map(raw => (
            <AttachedGroupCard key={raw.group_id}
              group={mergeAttachedGroup(raw, variantGroups)}
              open={openIds.has(raw.group_id)}
              onToggle={() => onToggle(raw.group_id)}
              onDetach={() => onDetach(raw.group_id)}
              onOverride={onOverride} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )
}

function AttachedGroupCard({ group: g, open, onToggle, onDetach, onOverride }) {
  const readOnly = useContext(MenuReadOnly)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: g.group_id, disabled: readOnly })
  const [asking, setAsking] = useState(false)
  const ask = groupAsk(g)
  if (asking && !ask) setAsking(false) // the changed prices were reset meanwhile
  const changed = g.options.filter(o => o.overridden).length
  const summary = [
    `${g.options.length} option${g.options.length === 1 ? '' : 's'}`,
    changed ? `${changed} price${changed === 1 ? '' : 's'} changed` : null,
  ].filter(Boolean).join(' · ')
  const bodyId = 'dish-group-' + g.group_id
  // The name opens and closes the card. Not a <button>: the panel is a
  // disabled fieldset for View users, who must still be able to open it.
  const toggleKey = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() }
  }
  return (
    <div ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      data-testid="dish-group" data-group={g.group_id} data-open={open ? '1' : '0'}
      className={cn('relative rounded-md border border-violet-200 bg-violet-50/70',
        isDragging && 'z-10 shadow-lg opacity-90')}>
      <div className="flex items-center gap-1 pr-1">
        {readOnly ? <span className="w-2 shrink-0" /> : (
          <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
            aria-label={`Drag to move ${g.name}`}
            className="w-9 min-h-[44px] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing touch-none text-violet-700/70 hover:text-violet-900">
            <GripVertical className="w-4 h-4" />
          </button>
        )}
        <div role="button" tabIndex={0} aria-expanded={open} aria-controls={bodyId}
          data-testid="dish-group-toggle" onClick={onToggle} onKeyDown={toggleKey}
          className="flex-1 min-w-0 flex items-center gap-1.5 min-h-[44px] py-1 cursor-pointer select-none touch-manipulation rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
          {open
            ? <ChevronDown className="w-4 h-4 text-violet-700 shrink-0" />
            : <ChevronRight className="w-4 h-4 text-violet-700 shrink-0" />}
          <Layers className="w-3 h-3 text-violet-900 shrink-0" />
          <span className="min-w-0 leading-tight">
            <span className="block text-xs font-semibold text-violet-900 truncate">
              {g.name}
              {g.missing && <span className="font-normal text-destructive"> (deleted)</span>}
            </span>
            {!open && <span className="block text-[10px] text-violet-800/80 truncate" data-testid="dish-group-summary">{summary}</span>}
          </span>
        </div>
        {!readOnly && (
          <button type="button" onClick={ask ? () => setAsking(true) : onDetach}
            className="text-[11px] text-destructive hover:underline px-2 min-h-[44px] shrink-0 touch-manipulation">
            Detach
          </button>
        )}
      </div>
      {asking && ask && (
        <RemoveAsk ask={ask} testId="dish-group-ask" className="px-3 py-2 border-t border-destructive/40"
          onYes={onDetach} onNo={() => setAsking(false)} />
      )}
      {open && (
        <div id={bodyId} className="px-2 pb-2 space-y-1">
          {g.options.map(o => (
            <div key={o.option_id} className="flex items-center gap-2">
              <span className="text-xs flex-1">{o.label}</span>
              <span className="text-[10px] text-muted-foreground font-mono">
                default {formatPrice(o.default_pence)}
              </span>
              <PriceInput
                pence={o.price_pence ?? 0}
                onChange={(pence) => onOverride(g.group_id, o.option_id, pence ?? 0, o.default_pence)}
                className={cn('w-24 font-mono text-xs', o.overridden && 'border-violet-400')}
              />
              {o.overridden && (
                <button type="button"
                  onClick={() => onOverride(g.group_id, o.option_id, o.default_pence, o.default_pence)}
                  className="text-[10px] text-violet-700 hover:underline">Reset</button>
              )}
            </div>
          ))}
          {g.options.length === 0 && (
            <p className="text-[11px] text-muted-foreground">This group has no options yet: add them on Menus &gt; Variant groups.</p>
          )}
        </div>
      )}
    </div>
  )
}

// ── A dish's own options (menu_item_variants) in the dish panel ──
// Options added to one dish directly, not from an option group (sample
// menus, older menus, imports): guests pick one, at its price, before any
// group. Kept as they are when the menu is saved. They can't be edited here:
// they can become an option group (one with the same options is used when
// there is one, else a new one is made) or be removed.

const normLabel = s => String(s || '').trim().toLowerCase()

// A library group that asks exactly these options the way own options are
// asked: pick one, its price is the dish's price, no nested questions.
function sameAsOwnOptions(group, own) {
  if (group.price_mode !== 'base' || Number(group.min_select) !== 1 || Number(group.max_select) !== 1) return false
  if (group.allow_repeat || group.on_request) return false
  const opts = group.options || []
  if (opts.length !== own.length || opts.some(o => o.child_group_id)) return false
  const labels = new Set(opts.map(o => normLabel(o.label)))
  return labels.size === opts.length && own.every(v => labels.has(normLabel(v.label)))
}

// This dish's prices as overrides on the group, and each own option's deal id
// ('v:<label>') -> the group's option id.
function ownOptionPrices(group, own) {
  const overrides = [], optionIds = {}
  for (const o of group.options || []) {
    const v = own.find(x => normLabel(x.label) === normLabel(o.label))
    if (!v) continue
    optionIds[variantOptionId(v.label)] = o.id
    if (Number(v.price_pence ?? 0) !== Number(o.price_pence ?? 0)) overrides.push({ option_id: o.id, price_pence: Number(v.price_pence ?? 0) })
  }
  return { overrides, optionIds }
}

function OwnOptionsCard({ item, variantGroups, attachedIds, onToGroup, onRemove }) {
  const readOnly = useContext(MenuReadOnly)
  const api = useApi()
  const qc = useQueryClient()
  const own = item.variants || []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  // A group with the same options, not already on this dish: the one whose
  // prices are closest (fewest overrides).
  const match = useMemo(() => variantGroups
    .filter(g => !attachedIds.has(g.id) && sameAsOwnOptions(g, own))
    .map(g => ({ g, n: ownOptionPrices(g, own).overrides.length }))
    .sort((a, b) => a.n - b.n)[0]?.g || null, [variantGroups, attachedIds, own])

  async function toGroup() {
    setBusy(true); setError(null)
    try {
      let group = match
      if (!group) {
        const names = own.map(v => v.label).join(' / ')
        group = await api.post('/menus/variant-groups', {
          // What staff see on Variant groups; guests keep seeing "Choose",
          // the heading own options have on the tills, kiosks and online.
          name: names.length > 80 ? names.slice(0, 79) + '…' : names,
          display_name: 'Choose',
          price_mode: 'base', min_select: 1, max_select: 1,
          options: own.map((v, i) => ({ label: v.label, price_pence: v.price_pence ?? 0, sort_order: i })),
        })
        // In the library straight away, so the dish's group card shows it.
        qc.setQueryData(['menu-variant-groups'], old => [...(old || []), group])
        qc.invalidateQueries({ queryKey: ['menu-variant-groups'] })
      }
      const { overrides, optionIds } = ownOptionPrices(group, own)
      onToGroup(group, overrides, optionIds)
    } catch (e) {
      setError(e?.body?.error || e.message || 'Could not make the option group')
    } finally {
      setBusy(false)
    }
  }

  const noOwnPrice = item.price_pence == null
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50/70 p-2.5 space-y-2" data-testid="own-options">
      <div className="flex items-start gap-1.5">
        <List className="w-3.5 h-3.5 text-amber-800 mt-0.5 shrink-0" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-amber-900">Options on this dish only</p>
          <p className="text-[11px] text-amber-900/80 leading-snug">
            Added to this dish directly, not from an option group. Guests pick one, at its price, before any group.
            They are kept when you save; to change them, turn them into an option group.
          </p>
        </div>
      </div>
      <div className="rounded border border-amber-200 bg-white/70 divide-y divide-amber-100">
        {own.map((v, i) => (
          <div key={i} className="flex items-center gap-2 px-2 min-h-[32px] text-xs" data-testid="own-option">
            <span className="flex-1 min-w-0 truncate">{v.label}</span>
            <span className="font-mono text-muted-foreground shrink-0">{formatPrice(v.price_pence)}</span>
          </div>
        ))}
      </div>
      {!readOnly && !confirmRemove && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={toGroup} disabled={busy} data-testid="own-options-to-group"
              className="inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-3 min-h-[40px] bg-amber-700 text-white hover:bg-amber-800 disabled:opacity-60 touch-manipulation">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
              {match ? 'Use the option group' : 'Turn into an option group'}
            </button>
            <button type="button" onClick={() => setConfirmRemove(true)} data-testid="own-options-remove"
              className="text-xs rounded-md px-3 min-h-[40px] border border-amber-300 text-amber-900 hover:bg-amber-100 touch-manipulation">
              Remove
            </button>
          </div>
          <p className="text-[11px] text-amber-900/80" data-testid="own-options-hint">
            {match
              ? <>The group <strong>{match.name}</strong> has the same options: the dish uses it, with these prices.</>
              : 'Makes a group with these options and prices (on Menus > Variant groups, where you can rename it and use it on other dishes); guests still see "Choose".'}
          </p>
        </div>
      )}
      {!readOnly && confirmRemove && (
        <div className="rounded border border-destructive/30 bg-destructive/5 p-2 space-y-2" data-testid="own-options-confirm">
          <p className="text-xs">
            Remove {own.length === 1 ? 'this option' : `these ${own.length} options`} from the dish?
            {noOwnPrice
              ? ' It has no price of its own yet, so give it one or it can\'t be ordered.'
              : ` Guests then order it at its own price (${formatPrice(item.price_pence)}).`}
            {' '}{WHEN}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setConfirmRemove(false); onRemove() }}
              className="text-xs font-medium rounded-md px-3 min-h-[40px] bg-destructive text-destructive-foreground touch-manipulation">
              Yes, remove
            </button>
            <button type="button" onClick={() => setConfirmRemove(false)}
              className="text-xs rounded-md px-3 min-h-[40px] border touch-manipulation">Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  )
}

// ── Allergens in the dish panel: one tile per allergen, tap to cycle ──

const NEXT_LEVEL = { none: 'contains', contains: 'may_contain', may_contain: 'removable', removable: null }

function AllergenPicker({ tags, item, onSet }) {
  if (!tags.length) {
    return (
      <div>
        <p className="text-xs font-medium mb-1.5">Allergens</p>
        <p className="text-[11px] text-muted-foreground">No allergens yet — add the 14 standard ones on Menus &gt; Allergens &amp; dietary.</p>
      </div>
    )
  }
  const set = tags.filter(t => levelOf(item, t.code))
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <p className="text-xs font-medium">Allergens</p>
        <p className="text-[11px] text-muted-foreground">{set.length ? `${set.length} set` : 'None set'}</p>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {tags.map(t => {
          const level = levelOf(item, t.code)
          return (
            <button key={t.id} type="button" onClick={() => onSet(t.code, NEXT_LEVEL[level || 'none'])}
              aria-label={`${t.label}: ${level ? LEVEL_LABELS[level] : 'not in this dish'}`}
              className={cn('flex items-center gap-2 rounded-md border px-1.5 min-h-[44px] text-left touch-manipulation',
                !level && 'text-muted-foreground hover:bg-accent',
                level === 'contains' && 'border-foreground/60 bg-foreground/5',
                level === 'may_contain' && 'border-dashed border-foreground/60',
                level === 'removable' && 'border-foreground/60 bg-foreground/5')}>
              {level
                ? <LevelChip tag={t} level={level} className="min-w-[1.75rem] h-7 text-[11px]" />
                : <span className="inline-flex items-center justify-center rounded text-[11px] font-bold min-w-[1.75rem] h-7 px-1 shrink-0 border border-muted-foreground/30">{t.glyph}</span>}
              <span className="min-w-0 leading-tight">
                <span className={cn('block text-xs truncate', level && 'font-medium text-foreground')}>{t.label}</span>
                <span className="flex items-center gap-1 text-[10px]">
                  {level ? LEVEL_LABELS[level] : 'No'}
                  {t.show_on_menu === false && <EyeOff className="w-3 h-3 shrink-0" aria-label="Not shown on menus" />}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <p className="text-[11px] text-muted-foreground mt-1">
        Tap to change: No, Contains, May contain, Can be removed. Menus show the badge for all three; Can be removed adds an asterisk.
      </p>
    </div>
  )
}

// ── Item drawer — full dish editor, opened from a row in the middle list ──

// The recipes area's inventory.recipe-from-menu-editor: a dish's recipe from its editor. Make a recipe opens the
// Recipes page's new recipe for this dish (linked to it for every venue on save); Its recipe opens the dish's
// matrix (which recipe at each venue, stream and order type). A dish added since the last save isn't on a menu
// yet, so the Recipes page can't find it until the menu is saved.
function DishRecipeLinks({ item }) {
  const recipes = usePermission('recipes')
  if (!recipes.canView || !item?.id) return null
  return (
    <div className="rounded-lg border p-3 space-y-2" data-testid="menu-dish-recipe">
      <p className="text-sm font-medium">Recipe and cost</p>
      <div className="flex flex-wrap gap-2">
        <Link to={'/recipes?tab=dishes&dish=' + item.id} className="inline-flex items-center h-12 px-4 rounded-lg border text-sm hover:bg-muted touch-manipulation" data-testid="menu-dish-recipe-open">Its recipe</Link>
        {recipes.canManage && (
          <Link to={'/recipes?recipe=new&for_dish=' + item.id} className="inline-flex items-center h-12 px-4 rounded-lg border text-sm hover:bg-muted touch-manipulation" data-testid="menu-dish-recipe-make">Make a recipe for this dish</Link>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Save the menu first if you have just added this dish.</p>
    </div>
  )
}

function ItemDrawer({ item, section, menuTax, menuType = 'food', sections = [], courses, dietaryTags, variantGroups = [], onChange, onOwnOptionsToGroup, onCopy, onRemove, onClose }) {
  const readOnly = useContext(MenuReadOnly)
  const [asking, setAsking] = useState(false)
  const toggleDietary = (code) => {
    const set = new Set(item.dietary || [])
    if (set.has(code)) set.delete(code); else set.add(code)
    onChange({ dietary: Array.from(set) })
  }
  // An allergen's level (shared/menuTags.js): null = the dish doesn't have
  // it. Tapping a tile cycles No -> Contains -> May contain -> Can be removed.
  const setAllergen = (code, level) => {
    const set = new Set(item.dietary || [])
    const levels = { ...(item.allergen_levels || {}) }
    delete levels[code]
    if (level) { set.add(code); if (level !== 'contains') levels[code] = level } else set.delete(code)
    onChange({ dietary: Array.from(set), allergen_levels: levels })
  }
  const allergenTags = dietaryTags.filter(t => t.kind === 'allergen')
  const plainTags = dietaryTags.filter(t => t.kind !== 'allergen')
  // Allergens, diet tags and calories are for food and drink only (shared/catalogue.js).
  // Hidden for other types; their values are kept, so switching back loses nothing.
  const isFood = needsAllergens(itemType(item, section, { item_type: menuType }))

  const attached = item.variant_groups || []
  const attachedIds = new Set(attached.map(g => g.group_id))
  const availableGroups = variantGroups.filter(g => !attachedIds.has(g.id))
  // Which group cards are open. All start closed (the panel is keyed by
  // the dish, so this starts empty for every dish); one just attached opens.
  const [openGroups, setOpenGroups] = useState(() => new Set())
  const toggleGroup = (groupId) => setOpenGroups(s => {
    const next = new Set(s)
    if (next.has(groupId)) next.delete(groupId); else next.add(groupId)
    return next
  })

  function attachGroup(groupId) {
    if (!groupId || attachedIds.has(groupId)) return
    onChange({ variant_groups: [...attached, { group_id: groupId, overrides: [] }] })
    setOpenGroups(s => new Set(s).add(groupId))
  }
  function detachGroup(groupId) {
    onChange({ variant_groups: attached.filter(g => g.group_id !== groupId) })
  }
  // Other dishes on this menu with option groups, to copy theirs from: each
  // of their groups comes over with that dish's prices (a group this dish
  // already has takes those prices too); this dish's other groups stay.
  const optionSources = sections
    .map(sec => ({
      id: sec.id,
      title: sec.title || 'Untitled section',
      items: (sec.items || []).filter(it => it.id !== item.id && (it.variant_groups || []).length),
    }))
    .filter(sec => sec.items.length)
  function copyOptionsFrom(itemId) {
    const from = sections.flatMap(sec => sec.items || []).find(it => it.id === itemId)
    if (!from) return
    const incoming = (from.variant_groups || []).map(g => ({
      group_id: g.group_id, overrides: overridesOf(g).map(o => ({ ...o })),
    }))
    // Groups this dish had keep their place; the new ones follow in the
    // other dish's order.
    const merged = attached.map(g => incoming.find(x => x.group_id === g.group_id) || g)
    const added = incoming.filter(g => !attachedIds.has(g.group_id))
    onChange({ variant_groups: [...merged, ...added] })
  }
  function setOverride(groupId, optionId, pence, defaultPence) {
    onChange({
      variant_groups: attached.map(g => {
        if (g.group_id !== groupId) return g
        const overrides = overridesOf(g).filter(o => o.option_id !== optionId)
        if (pence != null && Number(pence) !== Number(defaultPence)) {
          overrides.push({ option_id: optionId, price_pence: Number(pence) })
        }
        return { group_id: g.group_id, overrides }
      }),
    })
  }

  return (
    <aside className={SIDE_PANEL} data-testid="dish-panel">
      <div className="flex items-center gap-2 px-4 py-3 border-b shrink-0">
        <p className="text-sm font-semibold flex-1 truncate">{readOnly ? 'Dish' : 'Edit dish'}</p>
        {!readOnly && <button onClick={onCopy} data-testid="dish-copy"
          className="inline-flex items-center gap-1 text-xs px-2 min-h-[32px] rounded border text-muted-foreground hover:text-foreground hover:bg-accent touch-manipulation"
          title="Copy this dish: the copy goes just after it">
          <Copy className="w-3.5 h-3.5" /> Copy
        </button>}
        <button onClick={() => setAsking(true)} hidden={readOnly} className="text-destructive hover:bg-destructive/10 p-1.5 rounded" title="Delete dish">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
        <button onClick={onClose} aria-label="Close" data-testid="dish-panel-close" className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-accent">
          <X className="w-4 h-4" />
        </button>
      </div>
      {asking && (
        <RemoveAsk ask={dishAsk(item)} testId="dish-panel-ask" className="px-4 py-3 border-b shrink-0"
          onYes={onRemove} onNo={() => setAsking(false)} />
      )}
      <div className="flex-1 min-h-0 overflow-y-auto">
      <ReadOnlyFieldset disabled={readOnly} className="px-4 pt-4 pb-24 space-y-4">
        <div className="flex items-start gap-3">
          <ItemImagePicker url={item.image_url || null} onChange={(image_url) => onChange({ image_url })} disabled={readOnly} />
          <div className="flex-1 space-y-2">
            <Input value={item.name} onChange={e => onChange({ name: e.target.value })} placeholder="Dish name" className="font-medium" />
            <Input value={item.native_name || ''} onChange={e => onChange({ native_name: e.target.value })} placeholder="Native script (optional)" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Field label="Price">
            <PriceInput
              pence={item.price_pence}
              onChange={(pence) => onChange({ price_pence: pence })}
              placeholder="£0.00" className="font-mono" />
          </Field>
          {isFood && <Field label="Calories" hint="kcal, optional">
            <Input type="number" min="0" step="1" inputMode="numeric"
              value={item.calories ?? ''}
              onChange={e => onChange({ calories: e.target.value === '' ? null : Math.max(0, parseInt(e.target.value, 10) || 0) })}
              placeholder="e.g. 420" className="font-mono" />
          </Field>}
        </div>

        <Field label="Description">
          <TextArea value={item.description || ''} onChange={e => onChange({ description: e.target.value })} rows={3} />
        </Field>

        <ComboBox item={item} section={section} sections={sections} variantGroups={variantGroups} readOnly={readOnly} onChange={onChange} />

        {isFood && item.kind !== 'combo' && <DishRecipeLinks item={item} />}

        <Field label="Notes" hint="e.g. 'pp'. For an online ordering minimum, use Minimum order quantity below.">
          <Input value={item.notes || ''} onChange={e => onChange({ notes: e.target.value })} />
        </Field>

        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!item.is_featured}
            onChange={e => onChange({ is_featured: e.target.checked })} />
          House favourite
        </label>

        <div className="rounded-md border p-3 space-y-2">
          <p className="text-xs font-medium">Online ordering</p>
          <label className="flex items-center gap-2 text-sm min-h-[36px]">
            <input type="checkbox" checked={item.is_orderable !== false}
              onChange={e => onChange({ is_orderable: e.target.checked })} />
            Can be ordered online
          </label>
          <Field label="Minimum order quantity" hint="Guests must order at least this many (all options together). Leave empty for no minimum. Shown on the ordering page.">
            <MinQtyInput value={item.min_order_qty ?? null} onChange={v => onChange({ min_order_qty: v })} />
          </Field>
        </div>

        <TaxBox value={item.tax} onChange={tax => onChange({ tax })} under={t => [t, section?.tax, menuTax]}
          inheritLabel="Same as the section" readOnly={readOnly}
          title="Tax (till, online ordering, Deliveroo)" />

        <ItemTypePicker value={item.item_type} onChange={item_type => onChange({ item_type })}
          inherit={itemType(null, section, { item_type: menuType })} inheritLabel="Same as the section" readOnly={readOnly}
          title="What this is" />

        <ItemCodes item={item} groups={(item.variant_groups || []).map(g => mergeAttachedGroup(g, variantGroups))}
          perOption={typeSwitches(itemType(item, section, { item_type: menuType })).codes === 'yes' || (item.option_codes || []).length > 0}
          readOnly={readOnly} onChange={onChange} />

        {isFood ? <>
        <div>
          <p className="text-xs font-medium mb-1.5">Dietary tags</p>
          <div className="flex flex-wrap gap-1.5">
            {plainTags.length === 0 && (
              <p className="text-[11px] text-muted-foreground">No dietary tags yet — add some on Menus &gt; Allergens &amp; dietary.</p>
            )}
            {plainTags.map(t => {
              const active = (item.dietary || []).includes(t.code)
              return (
                <button key={t.id} type="button" onClick={() => toggleDietary(t.code)}
                  title={t.show_on_menu === false ? `${t.label} (not shown on menus)` : t.label}
                  className={cn(
                    'text-[11px] px-2 py-1 rounded-full font-bold border inline-flex items-center gap-1',
                    active ? 'border-transparent text-white' : 'border-muted text-muted-foreground hover:border-primary bg-white',
                  )}
                  style={active ? { background: t.colour } : {}}>
                  {t.glyph}
                  {t.show_on_menu === false && <EyeOff className="w-3 h-3" />}
                </button>
              )
            })}
          </div>
        </div>

        <AllergenPicker tags={allergenTags} item={item} onSet={setAllergen} />
        </> : (
          <p className="text-[11px] text-muted-foreground rounded-md border border-dashed p-2" data-testid="no-allergens-note">
            Allergens, diet tags and calories are for food and drink. Anything already set is kept if you switch back.
          </p>
        )}

        <ItemTillFields item={item} section={section} courses={courses} onChange={onChange} />

        {/* Attached variant groups — the only source of variants. Every
            option is predefined in the group (managed on Menus > Variant
            groups); only its price can be overridden here, per item. */}
        <div className="border-t pt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide">
              Variant groups
            </span>
            {availableGroups.length > 0 && (
              <select
                value=""
                onChange={e => { attachGroup(e.target.value); e.target.value = '' }}
                className="text-xs border rounded-md px-2 py-1 bg-background min-h-[28px]">
                <option value="">Attach group…</option>
                {availableGroups.map(g => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            )}
          </div>
          {optionSources.length > 0 && (
            <select value="" data-testid="copy-options-from" aria-label="Copy options from another dish"
              onChange={e => { copyOptionsFrom(e.target.value); e.target.value = '' }}
              className="w-full text-xs border rounded-md px-2 py-1 bg-background min-h-[36px]">
              <option value="">Copy options from another dish…</option>
              {optionSources.map(sec => (
                <optgroup key={sec.id} label={sec.title}>
                  {sec.items.map(it => (
                    <option key={it.id} value={it.id}>
                      {(it.name || 'Untitled dish') + ' (' + it.variant_groups
                        .map(g => variantGroups.find(v => v.id === g.group_id)?.name || g.name || 'group').join(', ') + ')'}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
          {(item.variants || []).length > 0 && (
            <OwnOptionsCard item={item} variantGroups={variantGroups} attachedIds={attachedIds}
              onToGroup={(group, overrides, optionIds) => {
                onOwnOptionsToGroup(group, overrides, optionIds)
                setOpenGroups(s => new Set(s).add(group.id))
              }}
              onRemove={() => onChange({ variants: [] })} />
          )}
          {attached.length === 0 && !(item.variants || []).length && (
            <p className="text-[11px] text-muted-foreground">
              {variantGroups.length
                ? 'No groups on this dish yet — attach Protein / Size from the dropdown above.'
                : 'No variant groups exist yet — create one under Menus > Variant groups, then attach it here.'}
            </p>
          )}
          {attached.length > 0 && (
            <>
              <AttachedGroups attached={attached} variantGroups={variantGroups}
                openIds={openGroups} onToggle={toggleGroup}
                onReorder={(next) => onChange({ variant_groups: next })}
                onDetach={detachGroup} onOverride={setOverride} />
              {attached.length > 1 && !readOnly && (
                <p className="text-[11px] text-muted-foreground">
                  Asked in this order on the till, kiosks and online: drag a group by its grip to move it.
                </p>
              )}
            </>
          )}
        </div>
      </ReadOnlyFieldset>
      </div>
    </aside>
  )
}

// ── Callouts ─────────────────────────────────────────────────

function CalloutsPanel({ callouts, onChange }) {
  const leave = useShellLeave()
  const readOnly = useContext(MenuReadOnly)
  const add = () => onChange([...callouts, { id: crypto.randomUUID(), kind: 'custom', title: 'New callout', body: '' }])
  const set = (i, patch) => {
    const next = callouts.slice(); next[i] = { ...next[i], ...patch }; onChange(next)
  }
  const [asking, setAsking] = useState(null) // the note's id
  const remove = (i) => { setAsking(null); onChange(callouts.filter((_, j) => j !== i)) }
  const KINDS = [
    { value: 'allergens',  label: 'Allergies & Diet' },
    { value: 'go_large',   label: 'Go Large' },
    { value: 'thai_hot',   label: 'Make It Thai Hot' },
    { value: 'order_book', label: 'Order & Book' },
    { value: 'custom',     label: 'Custom' },
  ]
  return (
    <ReadOnlyFieldset disabled={readOnly}>
    <Card title="Footer callouts"
      description="Notes shown at the bottom of the printable menu (allergy notice, Go Large upgrade, ordering info)."
      action={readOnly ? null : <Btn variant="secondary" onClick={add}><Plus className="w-3.5 h-3.5" /> Add callout</Btn>}>
      {callouts.length === 0
        ? <p className="text-sm text-muted-foreground text-center py-4">No callouts yet.</p>
        : (
          <div className="space-y-2">
            {callouts.map((c, i) => (
              <div key={i} className="border rounded-md p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <select value={c.kind || 'custom'}
                    onChange={e => set(i, { kind: e.target.value, ...(e.target.value === 'allergens' && !(c.title || '').trim() ? { title: 'Allergies & Diet' } : {}) })}
                    className="text-sm border rounded-md px-2 py-1.5 bg-background min-h-[36px] w-44">
                    {KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </select>
                  {c.kind === 'allergens'
                    ? <span className="flex-1 text-sm font-medium">Allergen notice</span>
                    : <Input value={c.title} onChange={e => set(i, { title: e.target.value })}
                        placeholder="Title" className="flex-1 font-medium" />}
                  <button onClick={() => setAsking(c.id)} aria-label="Delete note"
                    className="text-destructive hover:bg-destructive/10 p-1.5 rounded">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                {asking === c.id && (
                  <RemoveAsk ask={noteAsk(c)} testId="note-ask" className="px-3 py-2 rounded-md border border-destructive/40"
                    onYes={() => remove(i)} onNo={() => setAsking(null)} />
                )}
                {c.kind === 'allergens' ? (
                  // Prints the tenant's allergen notice (migration 147), not its own words.
                  <p className="text-xs text-muted-foreground">
                    Prints the allergen notice and its key. Its words and which allergens and dietary tags it lists are set in{' '}
                    <Link to="/menus/dietary-tags" onClick={leave.link('/menus/dietary-tags')} className="text-primary underline">Allergens &amp; dietary</Link>.
                  </p>
                ) : (
                  <TextArea value={c.body || ''} onChange={e => set(i, { body: e.target.value })}
                    rows={2} placeholder="Body" />
                )}
              </div>
            ))}
          </div>
        )}
    </Card>
    </ReadOnlyFieldset>
  )
}

// ── Product code and barcode (migration 268) ─────────────────────
// The dish's own, and for retail goods each option's (a T-shirt's sizes), so
// a till's barcode scan adds the right one. Checked as typed; the page's Save
// waits for codeProblems() (shared/catalogue.js), as the API does.
function ItemCodes({ item, groups, perOption, readOnly, onChange }) {
  const codes = item.option_codes || []
  const codeOf = id => codes.find(c => c.option_id === id) || {}
  const setOption = (optionId, patch) => {
    const rest = codes.filter(c => c.option_id !== optionId)
    const next = { ...codeOf(optionId), option_id: optionId, ...patch }
    onChange({ option_codes: next.sku || next.barcode ? [...rest, next] : rest })
  }
  const bad = barcodeProblem(item.barcode)
  const options = groups.flatMap(g => (g.options || []).map(o => ({ id: o.option_id ?? o.id, label: o.label, group: g.name })))
  return (
    <div className="rounded-md border p-3 space-y-2" data-testid="item-codes">
      <p className="text-xs font-medium">Codes</p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Product code" hint="Your own code (SKU), optional">
          <Input value={item.sku || ''} disabled={readOnly} maxLength={40}
            onChange={e => onChange({ sku: e.target.value || null })} placeholder="e.g. MUG-01" className="font-mono" />
        </Field>
        <Field label="Barcode" hint={bad || 'The number under the bars, optional'}>
          <Input value={item.barcode || ''} disabled={readOnly} inputMode="numeric" maxLength={14}
            onChange={e => onChange({ barcode: e.target.value.replace(/[^0-9]/g, '') || null })}
            placeholder="e.g. 5012345678900" className={cn('font-mono', bad && 'border-destructive')} />
        </Field>
      </div>
      {perOption && options.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] text-muted-foreground">Each option&apos;s own codes (a size or colour with its own barcode). A scan adds the dish with that option.</p>
          {options.map(o => {
            const c = codeOf(o.id)
            const ob = barcodeProblem(c.barcode)
            return (
              <div key={o.id} className="grid grid-cols-[1fr_1fr_1fr] gap-1.5 items-center" data-testid="option-code">
                <span className="text-xs truncate" title={o.group + ': ' + o.label}>{o.label}</span>
                <Input value={c.sku || ''} disabled={readOnly} maxLength={40} placeholder="Product code"
                  onChange={e => setOption(o.id, { sku: e.target.value || null })} className="font-mono text-xs" />
                <Input value={c.barcode || ''} disabled={readOnly} inputMode="numeric" maxLength={14} placeholder="Barcode"
                  title={ob || ''} onChange={e => setOption(o.id, { barcode: e.target.value.replace(/[^0-9]/g, '') || null })}
                  className={cn('font-mono text-xs', ob && 'border-destructive')} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

