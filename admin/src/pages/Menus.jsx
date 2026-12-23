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
  ArrowLeft, ArrowUpDown, Pencil, Plus, Trash2, Loader2, X, ChevronDown, ChevronRight, Printer, Image as ImageIcon, Layers, GripVertical,
  Copy, Settings as SettingsIcon, LayoutTemplate, Leaf, EyeOff, List,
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
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { cn } from '@/lib/utils'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { FileDropArea } from '@/components/FileDropArea'
import { uploadMedia } from '@/lib/fileDrop'
import { RichTextEditor } from '@/components/RichTextEditor'
import { Card, Field, Input, TextArea, formatPrice, PriceInput } from '@/components/menus/shared'
import { dishAsk, sectionAsk, noteAsk, groupAsk, WHEN } from '@/components/menus/removeAsk'
import { levelOf, LEVEL_LABELS } from '@shared/menuTags.js'
import { LevelChip } from '@/components/menus/AllergenMatrix'
import { SectionTillFields, ItemTillFields, useTillCourses } from '@/components/menus/TillFields'
import { ComboBox, comboPayload } from '@/components/menus/ComboEditor'
import { PublishButton, useOpenPreview } from '@/components/menus/MenuPublish'
import { TaxBox, useTaxLookups, taxSettingProblems } from '@/components/menus/TaxBox'
import { ItemTypePicker, ItemTypeBadge } from '@/components/menus/ItemTypePicker'
import { itemType, cleanItemType, needsAllergens, typeSwitches, codeProblems, cleanSku, cleanBarcode, barcodeProblem, menuWord } from '@shared/catalogue.js'
import { MenuList, MenuChips } from '@/components/menus/MenuList'
import { inRole } from '@/components/InRole'
import { Fold } from '@/components/menus/Fold'
import { Btn, Check, Chip, EmptyPage, IconBtn, Modal, Note, Pick, Segmented, SortableRows, ViewOnly, WorkBar, errorText, inputCls } from '@/components/kit'
import { normTax, cleanTax } from '@shared/tax.js'
import { moveDealGroup } from '@shared/combos.js'
import { variantOptionId } from '@shared/orderPricing.js'

// ════════════════════════════════════════════════════════════
//  Top-level page
// ════════════════════════════════════════════════════════════

// Menus = View: menus can be opened and every dish read, but nothing can be
// added, moved, changed or saved (the API refuses it too).
const MenuReadOnly = createContext(false)

function Menus() {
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

export default inRole('menus', 'Menus', Menus)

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


// The dish and section panels: beside the list from md up, a full-screen
// sheet below (no room beside the list on a phone).
const SIDE_PANEL = 'border rounded-lg bg-background flex flex-col w-[380px] shrink-0 max-h-[calc(100vh-140px)] sticky top-[76px] '
  + 'max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-auto max-md:max-h-none max-md:rounded-none max-md:border-0'

function MenuEditor({ id, onBack, openSection = null, openDish = null, onLinkDone }) {
  const api = useApi()
  const navigate = useNavigate()
  const qc  = useQueryClient()
  const perm = usePermission('menus')
  const { canManage } = perm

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
  // The menu, the search and All menus ask before they drop these (components/layout/leaveGuard.jsx).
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
    <div className="h-full flex flex-col overflow-hidden">
      <div data-testid="menu-top-bar" className="shrink-0">
        <WorkBar className="flex-wrap" title={<span className="inline-flex items-center gap-1">
          <IconBtn icon={ArrowLeft} label="All menus" onClick={() => leave(onBack)} data-testid="menu-all-menus" className="-ml-3" />
          <span className="truncate max-w-[14rem] lg:max-w-[20rem]">{draft.name}</span>
        </span>}>
          <span className="hidden md:inline-flex flex-wrap gap-1.5">{dirty && canManage ? <Chip tone="due">Not saved yet</Chip> : <EditorChips id={id} />}</span>
          <ViewOnly perm={perm} />
          <span className="flex-1" />
          {/* Printing shows what is saved, so it waits for Save. */}
          <Btn kind="quiet" disabled={!!dirty} onClick={() => openPreview(id)} title={dirty ? 'Save first: it prints what is saved' : 'Print this menu as saved'} aria-label="Print"><Printer className="w-4 h-4" /> <span className="hidden xl:inline">Print</span></Btn>
          <Btn kind="quiet" disabled={!!dirty} onClick={() => openPreview(id, { view: 'dietary' })} title={dirty ? 'Save first: it prints what is saved' : 'Print the dishes with their allergens and diets'} aria-label="Print allergens"><Leaf className="w-4 h-4" /> <span className="hidden xl:inline">Allergens</span></Btn>
          {canManage && <>
            <Btn kind="quiet" disabled={!!dirty} onClick={() => navigate(`/menus/print-designs/${id}`, { state: { from: 'menu' } })} title={dirty ? 'Save first: the designer shows what is saved' : 'Design the printed menu'} aria-label="Design the print"><LayoutTemplate className="w-4 h-4" /> <span className="hidden xl:inline">Design the print</span></Btn>
            <Btn kind="quiet" onClick={() => setDetailsOpen(true)} aria-label="Settings" title={menuWord(draft.item_type) + ' settings'}><SettingsIcon className="w-4 h-4" /> <span className="hidden xl:inline">Settings</span></Btn>
            <Btn kind={dirty ? 'main' : 'plain'} busy={save.isPending} disabled={!dirty || taxIssues.length > 0 || codeIssues.length > 0} onClick={() => save.mutate()} data-testid="menu-save">{dirty ? 'Save changes' : 'Saved'}</Btn>
          </>}
          {/* Save, then publish: the saved draft goes live from here (MenuPublish.jsx). */}
          <PublishButton menuId={id} dirty={!!dirty} canManage={canManage} onSave={() => save.mutateAsync()} canSave={!taxIssues.length && !codeIssues.length} />
        </WorkBar>
      </div>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10"><div className="max-w-6xl space-y-5">

      {canManage && codeIssues.length > 0 && <Note tone="late" testid="code-issues"><strong>Put the codes right before you save.</strong> {codeIssues[0]}</Note>}
      {canManage && taxIssues.length > 0 && <Note tone="late" testid="tax-issues"><strong>Put the tax right before you save.</strong> {taxIssues[0]}</Note>}
      {save.isError && <Note tone="late" testid="menu-save-error"><strong>Not saved.</strong> {errorText(save.error)}</Note>}

      {linkGone && (
        <Note testid="link-not-found"><span className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[12rem]">That {linkGone} isn't on this menu any more.</span>
          <Btn onClick={() => (linkGone === 'dish' ? setSelectedItemId(null) : setSelectedSectionId(null))}>OK</Btn>
        </span></Note>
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

      </div></div>

    {detailsOpen && (
      <MenuDetailsModal draft={draft} venues={venues} onChange={set} onClose={() => setDetailsOpen(false)} />
    )}
    </div>
  )
}

/** Whether the saved menu is live, from the list the Menus page reads. */
function EditorChips({ id }) {
  const api = useApi()
  const { data = [] } = useQuery({ queryKey: ['menus', 'status'], queryFn: () => api.get('/menus?status=1') })
  const menu = data.find(m => m.id === id)
  return menu ? <MenuChips menu={menu} /> : null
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
              Don't print option group headers (e.g. "Choose your protein")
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
  const [ordering, setOrdering] = useState(false)

  const readOnly = useContext(MenuReadOnly)
  return (
    <div className="space-y-5">
      {!sections.length && (
        <EmptyPage icon={List} title="No dishes yet" text="Start with a section, such as Starters, then add its dishes.">
          {!readOnly && <Btn kind="main" onClick={addSection}><Plus className="w-4 h-4" /> Add a section</Btn>}
        </EmptyPage>
      )}
      {sections.map((s, i) => (
        <SectionEditor key={s.id} section={s}
          selectedItemId={selectedItemId}
          onSelectItem={onSelectItem}
          selected={s.id === selectedSectionId}
          onSelect={() => onSelectSection(s.id)}
          onItemsChange={(items) => setItems(i, items)} />
      ))}
      {!readOnly && sections.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Btn onClick={addSection} data-testid="add-section"><Plus className="w-4 h-4" /> Add a section</Btn>
          {sections.length > 1 && <Btn kind="quiet" onClick={() => setOrdering(true)} data-testid="order-sections"><ArrowUpDown className="w-4 h-4" /> Change their order</Btn>}
        </div>
      )}
      {ordering && (
        <Modal title="The order of the sections" onClose={() => setOrdering(false)} dirty={false} footer={<Btn kind="main" onClick={() => setOrdering(false)}>Done</Btn>}>
          <p className="text-sm text-muted-foreground">Drag them into the order guests see. Save the menu afterwards.</p>
          <SortableRows items={sections} onReorder={ids => onChange(ids.map(id => sections.find(x => x.id === id)))}
            renderItem={x => <span className="block py-2 text-sm font-semibold">{x.title || 'No name yet'} <span className="font-normal text-muted-foreground">{dishes(x.items)}</span></span>} />
        </Modal>
      )}
    </div>
  )
}

const dishes = items => { const n = (items || []).length; return n + (n === 1 ? ' dish' : ' dishes') }

function SectionEditor({ section, selectedItemId, onSelectItem, selected, onSelect, onItemsChange }) {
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

  const notes = [
    section.visibility === 'hidden' && ['Hidden', 'due'], section.visibility === 'website_hidden' && ['Print only', 'due'],
    section.highlight && ['Stands out'], vat && ['Tax: ' + vat], breakLabel && [breakLabel + ' in print'],
  ].filter(Boolean)
  return (
    <section className={cn('rounded-2xl bg-muted p-2', selected && 'ring-2 ring-primary/60')}>
      <div className="flex items-center gap-1">
        <IconBtn icon={open ? ChevronDown : ChevronRight} label={(open ? 'Fold ' : 'Open ') + (section.title || 'section')} aria-expanded={open} onClick={() => setOpen(o => !o)} />
        {/* kit-ok: the section's whole heading opens it */}
        <button type="button" onClick={onSelect} data-testid="section-head" className="flex-1 min-w-0 min-h-[52px] flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5 rounded-xl text-left hover:bg-background/60 touch-manipulation">
          {section.image_url && <img src={section.image_url} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />}
          <span className="flex-1 min-w-[8rem]">
            <span className="block text-base font-extrabold" data-testid="section-title">{section.title || 'No name yet'}</span>
            {section.subtitle && <span className="block text-sm text-muted-foreground">{section.subtitle}</span>}
          </span>
          <ItemTypeBadge type={cleanItemType(section.item_type)} />
          {notes.map(([words, tone]) => <Chip key={words} tone={tone}>{words}</Chip>)}
          <span className="text-sm text-muted-foreground shrink-0">{dishes(items)}</span>
          {!readOnly && <Pencil className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
        </button>
      </div>
      {open && (
        <div className="space-y-2 mt-1">
          {items.length > 0 && (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
              <SortableContext items={items.map(it => it.id)} strategy={verticalListSortingStrategy}>
                <div className="rounded-xl border bg-background divide-y">
                  {items.map(it => <ItemRow key={it.id} item={it} selected={it.id === selectedItemId} onSelect={() => onSelectItem(it.id)} />)}
                </div>
              </SortableContext>
            </DndContext>
          )}
          {!readOnly && <Btn kind="quiet" onClick={addItem} data-testid="add-dish"><Plus className="w-4 h-4" /> Add a dish</Btn>}
        </div>
      )}
    </section>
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
  { key: 'website_hidden', label: 'Print only',   hint: 'Printed menus only. Left out of the website and online ordering.' },
  { key: 'hidden',         label: 'Hidden',   hint: 'Not printed, not on the website, not orderable. It stays here so you can show it again.' },
]

function SectionDrawer({ section, menuTax, menuType = 'food', courses, onChange, onCopy, onRemove, onClose }) {
  const readOnly = useContext(MenuReadOnly)
  const [asking, setAsking] = useState(false)
  return (
    <aside className={SIDE_PANEL} data-testid="section-panel">
      <div className="flex items-center gap-2 pl-4 pr-1 py-1 border-b shrink-0">
        <p className="text-base font-extrabold flex-1 truncate">{section.title || 'No name yet'}</p>
        <IconBtn icon={X} label="Close" onClick={onClose} data-testid="section-panel-close" />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
      <ReadOnlyFieldset disabled={readOnly} className="px-4 pt-4 pb-24 space-y-4">
        <Field label="Name"><Input value={section.title} onChange={e => onChange({ title: e.target.value })} placeholder="e.g. Starters" /></Field>
        <Field label="A line under it"><Input value={section.subtitle || ''} onChange={e => onChange({ subtitle: e.target.value })} placeholder="e.g. All served with rice" /></Field>
        <Field label="Picture" hint="Small, beside the name.">
          <SectionImagePicker url={section.image_url || null} onChange={image_url => onChange({ image_url })} disabled={readOnly} />
        </Field>
        <Field label="Where it shows" hint={SECTION_VISIBILITY.find(o => o.key === (section.visibility || 'show')).hint}>
          <Segmented value={section.visibility || 'show'} onChange={visibility => onChange({ visibility })} disabled={readOnly} label="Where it shows" options={SECTION_VISIBILITY.map(o => ({ value: o.key, label: o.label }))} />
        </Field>
        <Check checked={!!section.highlight} onChange={v => onChange({ highlight: v })} label="Make it stand out" hint="A tinted background on the printed menu and the website." />
        <Fold title="Printing" says={[{ column: 'Starts in a new column', page: 'Starts on a new page' }[section.print_break_before] || 'Follows the section before', section.print_keep_together && 'kept in one piece'].filter(Boolean).join(', ')}>
          <Field label="Where it starts">
            <Pick label="Where it starts" value={section.print_break_before || 'none'} onChange={v => onChange({ print_break_before: v })} className="w-full"
              options={[{ value: 'none', label: 'After the section before it' }, { value: 'column', label: 'In a new column' }, { value: 'page', label: 'On a new page' }]} />
          </Field>
          <Check checked={!!section.print_keep_together} onChange={v => onChange({ print_keep_together: v })} label="Keep it in one piece" hint="Not split across columns or pages." />
        </Fold>
        <Fold title="Till and tax" says="What it sells, tax and the till">
          <ItemTypePicker value={section.item_type} onChange={item_type => onChange({ item_type })} inherit={menuType} inheritLabel="Same as the menu" readOnly={readOnly} title="What it sells (a dish's own setting wins)" />
          <TaxBox value={section.tax} onChange={tax => onChange({ tax })} under={t => [null, t, menuTax]} inheritLabel="Same as the menu" readOnly={readOnly} title="Tax (a dish's own setting wins)" />
          <SectionTillFields section={section} courses={courses} onChange={onChange} />
        </Fold>
        {!readOnly && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Btn onClick={onCopy} data-testid="section-copy"><Copy className="w-4 h-4" /> Make a copy</Btn>
            <Btn onClick={() => setAsking(true)} data-testid="section-delete"><Trash2 className="w-4 h-4" /> Delete</Btn>
          </div>
        )}
        {asking && (
          <RemoveAsk ask={sectionAsk(section)} testId="section-ask" className="p-3 rounded-xl border border-destructive/40" onYes={onRemove} onNo={() => setAsking(false)} />
        )}
      </ReadOnlyFieldset>
      </div>
    </aside>
  )
}

// A dish's row: tap it to open the dish beside the list (its copy and delete
// are there), drag the grip to move it within the section.
function ItemRow({ item, selected, onSelect }) {
  const readOnly = useContext(MenuReadOnly)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: readOnly })
  const groups = (item.variant_groups || []).length, own = (item.variants || []).length, tags = (item.dietary || []).length
  const says = [
    groups + own > 0 && (groups ? groups + (groups === 1 ? ' option group' : ' option groups') : own + ' options'),
    tags > 0 && tags + (tags === 1 ? ' allergen or diet tag' : ' allergen and diet tags'),
    item.min_order_qty > 1 && 'at least ' + item.min_order_qty + ' online',
  ].filter(Boolean).join(', ')
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-testid="dish-row"
      className={cn('relative flex items-stretch bg-background first:rounded-t-xl last:rounded-b-xl', selected && 'bg-primary/10', isDragging && 'z-10 shadow-lg opacity-90')}>
      {!readOnly && (
        // kit-ok: the grip to drag a dish by
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Drag to move ${item.name || 'dish'}`}
          className="w-12 shrink-0 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none text-muted-foreground hover:text-foreground">
          <GripVertical className="w-4 h-4" />
        </button>
      )}
      {/* kit-ok: the whole row opens the dish */}
      <button type="button" onClick={onSelect} aria-pressed={selected} className={cn('flex-1 min-w-0 min-h-[56px] flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pr-4 text-left hover:bg-muted touch-manipulation', readOnly && 'pl-4')}>
        {item.image_url && <img src={item.image_url} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />}
        <span className="flex-1 min-w-[8rem]">
          <span className="block text-sm font-semibold" data-testid="dish-name">{item.name || 'No name yet'}</span>
          {says && <span className="block text-sm text-muted-foreground">{says}</span>}
        </span>
        <ItemTypeBadge type={cleanItemType(item.item_type)} />
        {item.is_orderable === false && <Chip>Not sold online</Chip>}
        {item.kind === 'combo' && <Chip tone="info">{item.combo?.mode === 'auto' ? 'Combo, found by itself' : 'Combo'}</Chip>}
        <span className="text-sm font-semibold tabular-nums shrink-0 w-16 text-right">{formatPrice(item.price_pence)}</span>
      </button>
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
            <p className="text-[11px] text-muted-foreground">This group has no options yet: add them on Menus &gt; Dish options.</p>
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
              : 'Makes a group with these options and prices (on Menus > Dish options, where you can rename it and use it on other dishes); guests still see "Choose".'}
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
        <p className="text-[11px] text-muted-foreground">No allergens yet — add the 14 standard ones on Menus &gt; Allergen and diet tags.</p>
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
      <div className="flex items-center gap-2 pl-4 pr-1 py-1 border-b shrink-0">
        <p className="text-base font-extrabold flex-1 truncate">{item.name || 'No name yet'}</p>
        <IconBtn icon={X} label="Close" onClick={onClose} data-testid="dish-panel-close" />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
      <ReadOnlyFieldset disabled={readOnly} className="px-4 pt-4 pb-24 space-y-4">
        <div className="flex items-start gap-3">
          <ItemImagePicker url={item.image_url || null} onChange={(image_url) => onChange({ image_url })} disabled={readOnly} />
          <div className="flex-1 min-w-0 space-y-3">
            <Field label="Name"><Input value={item.name} onChange={e => onChange({ name: e.target.value })} placeholder="e.g. Pad Thai" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Price"><PriceInput pence={item.price_pence} onChange={pence => onChange({ price_pence: pence })} placeholder="£0.00" /></Field>
              {isFood && <Field label="Calories">
                <Input inputMode="numeric" value={item.calories ?? ''} placeholder="kcal" onChange={e => { const n = e.target.value.replace(/[^0-9]/g, ''); onChange({ calories: n === '' ? null : Math.min(99999, Number(n)) }) }} />
              </Field>}
            </div>
          </div>
        </div>
        <Field label="Description"><TextArea value={item.description || ''} onChange={e => onChange({ description: e.target.value })} rows={3} /></Field>

        {isFood ? <>
          <AllergenPicker tags={allergenTags} item={item} onSet={setAllergen} />
          <div>
            <p className="text-sm font-semibold mb-1.5">Diet</p>
            {!plainTags.length && <p className="text-sm text-muted-foreground">No diet tags yet. Add Vegan, Halal and others on Allergen and diet tags.</p>}
            <div className="flex flex-wrap gap-2">
              {plainTags.map(t => {
                const on = (item.dietary || []).includes(t.code)
                return (
                  // kit-ok: a tag in its own colour, on or off
                  <button key={t.id} type="button" onClick={() => toggleDietary(t.code)} aria-pressed={on} title={t.show_on_menu === false ? t.label + ' (not shown on menus)' : t.label}
                    className={cn('min-h-[48px] px-3 rounded-lg border text-sm font-medium inline-flex items-center gap-2 touch-manipulation', on ? 'border-transparent text-white' : 'bg-background hover:bg-muted')} style={on ? { background: t.colour } : {}}>
                    {t.label}{t.show_on_menu === false && <EyeOff className="w-4 h-4" aria-label="not shown on menus" />}
                  </button>
                )
              })}
            </div>
          </div>
        </> : <p className="text-sm text-muted-foreground" data-testid="no-allergens-note">Allergens, diet tags and calories are for food and drink. Anything already set is kept if you switch back.</p>}

        <div className="border-t pt-4 space-y-3">
          <div>
            <p className="text-base font-extrabold">Options</p>
            <p className="text-sm text-muted-foreground">What guests choose, such as a size or an extra{attached.length > 1 ? ', asked in this order' : ''}.</p>
          </div>
          {(item.variants || []).length > 0 && (
            <OwnOptionsCard item={item} variantGroups={variantGroups} attachedIds={attachedIds}
              onToGroup={(group, overrides, optionIds) => {
                onOwnOptionsToGroup(group, overrides, optionIds)
                setOpenGroups(s => new Set(s).add(group.id))
              }}
              onRemove={() => onChange({ variants: [] })} />
          )}
          {attached.length === 0 && !(item.variants || []).length && (
            !variantGroups.length && <p className="text-sm text-muted-foreground">There are no options to add yet. Make some on Dish options.</p>
          )}
          {attached.length > 0 && (
            <>
              <AttachedGroups attached={attached} variantGroups={variantGroups}
                openIds={openGroups} onToggle={toggleGroup}
                onReorder={(next) => onChange({ variant_groups: next })}
                onDetach={detachGroup} onOverride={setOverride} />
            </>
          )}
          {!readOnly && availableGroups.length > 0 && (
            <Pick label="Add options" value="" onChange={attachGroup} className="w-full" data-testid="attach-group" options={[{ value: '', label: 'Add a group of options' }, ...availableGroups.map(g => ({ value: g.id, label: g.name }))]} />
          )}
          {!readOnly && optionSources.length > 0 && (
            // kit-ok: a list in groups, which Pick doesn't draw
            <select value="" data-testid="copy-options-from" aria-label="Copy options from another dish"
              onChange={e => { copyOptionsFrom(e.target.value); e.target.value = '' }}
              className={inputCls}>
              <option value="">Copy the options of another dish</option>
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
        </div>

        <ComboBox item={item} section={section} sections={sections} variantGroups={variantGroups} readOnly={readOnly} onChange={onChange} />
        {isFood && item.kind !== 'combo' && <DishRecipeLinks item={item} />}

        <Fold title="Ordering" says={[item.is_orderable === false ? 'Not sold online' : 'Sold online', item.min_order_qty > 1 && 'at least ' + item.min_order_qty, item.is_featured && 'house favourite'].filter(Boolean).join(', ')} testid="fold-ordering">
          <Check checked={item.is_orderable !== false} onChange={v => onChange({ is_orderable: v })} label="Guests can order it online" />
          <Field label="The fewest they can order" hint="All options together. For online orders.">
            <MinQtyInput value={item.min_order_qty ?? null} onChange={v => onChange({ min_order_qty: v })} />
          </Field>
          <Check checked={!!item.is_featured} onChange={v => onChange({ is_featured: v })} label="House favourite" hint="Marked as one on the menu." />
          <ItemTillFields item={item} section={section} courses={courses} onChange={onChange} />
        </Fold>
        <Fold title="More details" says="Its name in another script, a note, tax, codes" testid="fold-details">
          <Field label="Name in another script"><Input value={item.native_name || ''} onChange={e => onChange({ native_name: e.target.value })} /></Field>
          <Field label="A note after the price" hint="e.g. pp"><Input value={item.notes || ''} onChange={e => onChange({ notes: e.target.value })} /></Field>
          <TaxBox value={item.tax} onChange={tax => onChange({ tax })} under={t => [t, section?.tax, menuTax]} inheritLabel="Same as the section" readOnly={readOnly} title="Tax" />
          <ItemTypePicker value={item.item_type} onChange={item_type => onChange({ item_type })} inherit={itemType(null, section, { item_type: menuType })} inheritLabel="Same as the section" readOnly={readOnly} title="What this is" />
          <ItemCodes item={item} groups={(item.variant_groups || []).map(g => mergeAttachedGroup(g, variantGroups))}
            perOption={typeSwitches(itemType(item, section, { item_type: menuType })).codes === 'yes' || (item.option_codes || []).length > 0} readOnly={readOnly} onChange={onChange} />
        </Fold>
        {!readOnly && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Btn onClick={onCopy} data-testid="dish-copy"><Copy className="w-4 h-4" /> Make a copy</Btn>
            <Btn onClick={() => setAsking(true)} data-testid="dish-delete"><Trash2 className="w-4 h-4" /> Delete</Btn>
          </div>
        )}
        {asking && (
          <RemoveAsk ask={dishAsk(item)} testId="dish-panel-ask" className="p-3 rounded-xl border border-destructive/40" onYes={onRemove} onNo={() => setAsking(false)} />
        )}
      </ReadOnlyFieldset>
      </div>
    </aside>
  )
}

// ── Callouts ─────────────────────────────────────────────────

function CalloutsPanel({ callouts, onChange }) {
  const leave = useShellLeave()
  const readOnly = useContext(MenuReadOnly)
  const add = () => onChange([...callouts, { id: crypto.randomUUID(), kind: 'custom', title: '', body: '' }])
  const set = (i, patch) => {
    const next = callouts.slice(); next[i] = { ...next[i], ...patch }; onChange(next)
  }
  const [asking, setAsking] = useState(null) // the note's id
  const remove = (i) => { setAsking(null); onChange(callouts.filter((_, j) => j !== i)) }
  const KINDS = [
    { value: 'allergens',  label: 'Allergy notice' },
    { value: 'go_large',   label: 'Go Large' },
    { value: 'thai_hot',   label: 'Make It Thai Hot' },
    { value: 'order_book', label: 'Order & Book' },
    { value: 'custom',     label: 'Your own words' },
  ]
  return (
    <ReadOnlyFieldset disabled={readOnly}>
    <Card title="Notes at the foot" description="Printed under the menu: the allergy notice, how to order, an offer.">
      {callouts.map((c, i) => (
        <div key={c.id} className="rounded-xl border bg-background p-3 space-y-3" data-testid="foot-note">
          <div className="flex items-end gap-3">
            <Field label="Kind">
              <Pick label="Kind" value={c.kind || 'custom'} options={KINDS} disabled={readOnly}
                onChange={v => set(i, { kind: v, ...(v === 'allergens' && !(c.title || '').trim() ? { title: 'Allergies & Diet' } : {}) })} />
            </Field>
            {c.kind !== 'allergens' && <div className="flex-1"><Field label="Heading"><Input value={c.title} onChange={e => set(i, { title: e.target.value })} /></Field></div>}
            {c.kind === 'allergens' && <span className="flex-1" />}
            {!readOnly && <IconBtn icon={Trash2} label="Delete this note" onClick={() => setAsking(c.id)} />}
          </div>
          {asking === c.id && <RemoveAsk ask={noteAsk(c)} testId="note-ask" className="px-3 py-2 rounded-xl border border-destructive/40" onYes={() => remove(i)} onNo={() => setAsking(null)} />}
          {c.kind === 'allergens' ? (
            // Prints the tenant's allergen notice (migration 147), not its own words.
            <p className="text-sm text-muted-foreground">
              Prints your allergen notice and what each sign means. Change its words on{' '}
              <Link to="/menus/dietary-tags" onClick={leave.link('/menus/dietary-tags')} className="text-primary underline">Allergen and diet tags</Link>.
            </p>
          ) : <Field label="Words"><TextArea value={c.body || ''} onChange={e => set(i, { body: e.target.value })} rows={2} /></Field>}
        </div>
      ))}
      {!readOnly && <Btn onClick={add} data-testid="add-note"><Plus className="w-4 h-4" /> Add a note</Btn>}
      {readOnly && !callouts.length && <p className="text-sm text-muted-foreground">None.</p>}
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

