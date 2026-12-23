// src/pages/NavDesigner.jsx (shell)
//
// Side menu (/nav-designer): the group's one menu, which the rail and its
// panels are drawn from (components/layout/Rail.jsx, docs/OFFICE_UI.md 5.1).
// On the left its sections, in the order of the keys, the ones that don't fit
// this screen under More; on the right the section picked, as its panel shows
// it. A section or a page is dragged into order, and a page onto another
// section to go in it, or onto a page's row to take its place. A move is kept
// at once, and the rail beside the page changes with it.
//
// Names, words, pictures and who doesn't see an entry are set in its window
// (components/side-menu/EntryWindow.jsx). An entry with no description of its
// own shows its page's standard one (navDescription() in shared/navSearch.js).
// Where a dropped row lands, and the page's words, are sideMenuWords.js.
//
// Gated on the nav_designer module (owner-only by default, migration 091).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  DndContext, DragOverlay, closestCenter, pointerWithin, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { FileText, GripVertical, Loader2, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { navDescription } from '@shared/navSearch.js'
import { SECTIONS } from '@shared/nav/index.js'
import { resolveIcon } from '@/components/layout/icons'
import { keysThatFit, railSections, sectionIcon } from '@/components/layout/railRule.js'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, IconBtn, PageHeader, Section, ViewOnly, inputCls } from '@/components/kit'
import { TeamSuggestionsCard } from '@/components/home/TeamSuggestions'
import { EntryWindow } from '@/components/side-menu/EntryWindow'
import { hiddenWords, menuSentence, moveTo, moved, pagesIn, removeWords, rowsIn, shownIds, treeOf } from '@/components/side-menu/sideMenuWords'

const ITEMS = ['nav-items']
const iconOf = node => resolveIcon(node.route ? node.icon : sectionIcon(railSections([node])[0] || { node, label: node.label, links: [] }, SECTIONS))

/** The arrow keys, with a row picked up: the next row of the same list. */
function step(event, { context: { active, over, droppableContainers, droppableRects } }) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.code]
  if (!by || !active) return undefined
  event.preventDefault()
  const part = active.data.current?.part
  const rows = droppableContainers.getEnabled().filter(c => c.data.current?.part === part)
    .map(c => ({ id: c.id, rect: droppableRects.get(c.id) })).filter(c => c.rect).sort((a, b) => a.rect.top - b.rect.top)
  const to = rows[rows.findIndex(c => c.id === (over?.id ?? active.id)) + by]
  return to && { x: to.rect.left, y: to.rect.top }
}

/** The height of the screen, which is how many keys the rail has room for. */
function useScreenHeight() {
  const [height, setHeight] = useState(() => window.innerHeight)
  useEffect(() => {
    const read = () => setHeight(window.innerHeight)
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  return height
}

function Grip({ sortable, label, className }) {
  return (
    // kit-ok: a row's grip
    <button type="button" {...sortable.attributes} {...sortable.listeners} aria-label={'Drag to move ' + label}
      className={cn('w-12 h-12 shrink-0 flex items-center justify-center cursor-grab touch-none text-muted-foreground', className)}>
      <GripVertical className="w-4 h-4" />
    </button>
  )
}

/** A first-level entry: a key, as the rail has them. */
function SectionRow({ node, on, onOpen, canManage, hidden, empty, dragging }) {
  const sortable = useSortable({ id: 's:' + node.id, data: { part: 'section', id: node.id }, disabled: !canManage })
  const Icon = iconOf(node)
  // A page held over it goes in.
  const into = sortable.isOver && dragging?.part === 'page' && node.kind === 'section'
  const pages = pagesIn(node)
  return (
    <div ref={sortable.setNodeRef} style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition, opacity: sortable.isDragging ? 0.4 : 1 }}
      className={cn('flex items-center rounded-xl', on ? 'bg-foreground text-background' : 'hover:bg-accent', into && 'outline outline-[3px] outline-foreground')}
      data-testid="nav-row" data-section={node.label} data-route={node.route || undefined}>
      {canManage && <Grip sortable={sortable} label={node.label} className={on ? 'text-background' : undefined} />}
      {/* kit-ok: the whole row opens the section */}
      <button type="button" onClick={onOpen} aria-pressed={on} data-testid="nav-section-open" className={cn('flex-1 min-w-0 flex items-center gap-3 min-h-[56px] py-2 pr-3 text-left touch-manipulation', !canManage && 'pl-3')}>
        <Icon className="w-6 h-6 shrink-0" />
        <span className="min-w-0">
          <span className="block text-base font-bold leading-tight break-words">{node.label}</span>
          <span className={cn('block text-xs', !on && 'text-muted-foreground')}>
            {[empty ? 'No pages, so not shown' : node.kind === 'section' ? pages + (pages === 1 ? ' page' : ' pages') : 'A page on its own', hidden].filter(Boolean).join('. ')}
          </span>
        </span>
      </button>
    </div>
  )
}

/** A page of the section open, as the menu's panel has it. */
function PageRow({ node, depth, canManage, hidden, onEdit, onRemove, asking }) {
  const sortable = useSortable({ id: 'p:' + node.id, data: { part: 'page', id: node.id }, disabled: !canManage })
  const Icon = iconOf(node)
  const about = navDescription(node)
  return (
    <div ref={sortable.setNodeRef} style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition, opacity: sortable.isDragging ? 0.4 : 1, marginLeft: depth * 28 }}
      data-testid="nav-row" data-route={node.route || undefined} className="rounded-xl bg-background">
      <div className="flex items-start gap-1 py-1">
        {canManage ? <Grip sortable={sortable} label={node.label} /> : <span className="w-3" />}
        <Icon className="w-5 h-5 mt-3.5 shrink-0" />
        <div className="flex-1 min-w-0 px-2 py-2.5">
          <p className="text-base font-bold leading-tight flex flex-wrap items-center gap-2">
            {node.label}
            {node.kind === 'section' && <Chip>A section: only its pages show</Chip>}
            {hidden && <Chip tone="due">{hidden}</Chip>}
          </p>
          {about && <p className="text-sm text-muted-foreground leading-snug mt-0.5 line-clamp-2" data-testid="nav-row-description" data-own={node.description ? '1' : undefined}>{about}</p>}
        </div>
        {canManage && (
          <span className="flex shrink-0">
            <IconBtn icon={Pencil} label={'Change ' + node.label} onClick={onEdit} data-testid="nav-row-edit" />
            <IconBtn icon={Trash2} label={'Take ' + node.label + ' off the menu'} danger onClick={onRemove} data-testid="nav-row-remove" />
          </span>
        )}
      </div>
      {asking}
    </div>
  )
}

/** Puts the standard menu back in place of the group's: typed out first, it can't be undone. */
function StandardMenu({ onReset, busy, error }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const close = () => { setOpen(false); setText('') }
  const box = useRef(null)
  useEffect(() => { if (open) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [open])
  if (!open) return <Btn onClick={() => setOpen(true)} data-testid="nav-reset"><RotateCcw className="w-4 h-4" /> Put the standard menu back</Btn>
  return (
    <div ref={box}><Section title="Put the standard menu back?" testid="nav-reset-ask">
      <p className="text-sm">Every section and page is set as Macaroonie ships it. The names, the order and what you hid are lost, for everyone in the group. This can&apos;t be undone.</p>
      <Field label="Type RESET to go on">
        <input value={text} onChange={e => setText(e.target.value)} autoComplete="off" autoCapitalize="characters" className={cn(inputCls, 'max-w-[12rem]')} data-testid="nav-reset-text" />
      </Field>
      <ErrorNote error={error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="danger" busy={busy} disabled={text.trim().toUpperCase() !== 'RESET'} onClick={() => onReset(close)} data-testid="nav-reset-yes">Put it back</Btn>
        <Btn disabled={busy} onClick={close}>Keep my menu</Btn>
      </div>
    </Section></div>
  )
}

function NavDesigner() {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('nav_designer')
  const { canManage } = perm
  const height = useScreenHeight()

  const { data: items = [], isLoading, error } = useQuery({ queryKey: ITEMS, queryFn: () => api.get('/nav/items') })
  const { data: routeCatalog = [], error: catalogError } = useQuery({ queryKey: ['nav-route-catalog'], queryFn: () => api.get('/nav/route-catalog') })
  const { data: roles = [], error: rolesError } = useQuery({ queryKey: ['access-roles'], queryFn: () => api.get('/access/roles') })
  const { data: modules = [], error: modulesError } = useQuery({ queryKey: ['access-modules'], queryFn: () => api.get('/access/modules') })

  const tree = useMemo(() => treeOf(items), [items])
  const shown = useMemo(() => shownIds(tree), [tree])
  const keys = keysThatFit(height, shown.size)

  const [openId, setOpenId] = useState(null)     // the section on the right: the first until one is picked
  const [editing, setEditing] = useState(null)   // { node } to change one, { kind, parentId } to add one
  const [asking, setAsking] = useState(null)     // the entry about to come off the menu
  const [dragging, setDragging] = useState(null) // { id, part }
  const open = tree.find(t => t.id === openId) || tree[0] || null
  const rows = open ? (open.kind === 'section' ? rowsIn(open) : [{ node: open, depth: 0 }, ...rowsIn(open, 1)]) : []

  // A section opened from far down the list has its top out of sight: back up to it.
  const panel = useRef(null)
  useEffect(() => {
    const box = panel.current, view = box?.closest('.overflow-y-auto')
    if (openId && view && box.getBoundingClientRect().top < view.getBoundingClientRect().top - 4) box.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [openId])

  // One change at a time, in the order they were made; the server's copy is
  // read again when the last of them is in, so it never undoes a later one.
  const lane = { mutationKey: ['nav-menu'], scope: { id: 'nav-menu' } }
  const settled = () => {
    if (qc.isMutating({ mutationKey: ['nav-menu'] }) > 1) return
    qc.invalidateQueries({ queryKey: ITEMS })
    qc.invalidateQueries({ queryKey: ['me'] })
  }
  const move = useMutation({
    ...lane,
    mutationFn: m => (m.ids ? api.patch('/nav/items/reorder', m) : api.patch(`/nav/items/${m.id}/reparent`, { parent_id: m.parent_id, index: m.index })),
    onMutate: async m => {
      await qc.cancelQueries({ queryKey: ITEMS })
      qc.setQueryData(ITEMS, now => moved(now || [], m))
    },
    onSettled: settled,
  })
  const remove = useMutation({ ...lane, mutationFn: id => api.delete(`/nav/items/${id}`), onSuccess: () => setAsking(null), onSettled: settled })
  const reset = useMutation({ ...lane, mutationFn: () => api.post('/nav/reset'), onSettled: settled })
  const save = useMutation({
    ...lane,
    mutationFn: async ({ node, body, parent_id }) => {
      if (!node) return api.post('/nav/items', { ...body, parent_id })
      await api.patch(`/nav/items/${node.id}`, body)
      if ((node.parent_id ?? null) !== parent_id) {
        await api.patch(`/nav/items/${node.id}/reparent`, { parent_id, index: items.filter(i => (i.parent_id ?? null) === parent_id).length })
      }
      return { ...node, parent_id }
    },
    onSuccess: (saved, { from }) => {
      // The section it is in now is the one shown.
      let at = saved
      while (at?.parent_id) { const up = at.parent_id; at = items.find(i => i.id === up) }
      if (at) setOpenId(at.id)
      setEditing(now => (now === from ? null : now))   // not a window opened since
    },
    onSettled: settled,
  })
  const startEdit = what => { save.reset(); setEditing(what) }
  const startRemove = node => { remove.reset(); setAsking(node.id) }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: step }),
  )
  // A section moves among the sections. A page goes in the section it is held over, else among the pages shown.
  function collide(args) {
    const only = part => ({ ...args, droppableContainers: args.droppableContainers.filter(c => c.data.current?.part === part) })
    if (args.active.data.current?.part === 'section') return closestCenter(only('section'))
    const over = args.pointerCoordinates ? pointerWithin(only('section')) : []
    return over.length ? over : closestCenter(only('page'))
  }
  function onDragEnd({ active, over }) {
    setDragging(null)
    const from = active.data.current, to = over?.data.current
    if (!from || !to) return
    const into = from.part === 'page' && to.part === 'section'
    if (into && items.find(i => i.id === to.id)?.kind !== 'section') return
    const m = moveTo(items, from.id, to.id, { into, rows: rows.map(r => r.node.id) })
    if (m) move.mutate(m)
  }

  const askRemove = node => asking === node.id && (
    <div className="p-2">
      <Ask {...removeWords(node)} busy={remove.isPending} error={remove.error} onYes={() => remove.mutate(node.id)} onNo={() => setAsking(null)} testid="nav-remove" />
    </div>
  )
  const failed = !!error && !items.length   // not the same as an empty menu
  const held = dragging && items.find(i => i.id === dragging.id)
  // Counted along the first level: the entries with a key, then More.
  let count = 0
  const firstLevel = tree.map(node => ({ node, more: shown.has(node.id) && ++count > keys }))
  const firstMore = firstLevel.find(r => r.more)?.node.id

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Side menu" says={isLoading || failed ? ' ' : menuSentence(tree, keys)}>
        <ViewOnly perm={perm} />
        {canManage && !isLoading && !failed && (
          <>
            <Btn onClick={() => startEdit({ kind: 'section', parentId: null })} data-testid="nav-add-section"><Plus className="w-4 h-4" /> Add a section</Btn>
            <Btn kind="main" onClick={() => startEdit({ kind: 'link', parentId: open?.kind === 'section' ? open.id : null })} data-testid="nav-add-page"><Plus className="w-4 h-4" /> Add a page</Btn>
          </>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-6">
          <ErrorNote error={error || catalogError || rolesError || modulesError} />
          {move.error && <ErrorNote error={'That move wasn\'t kept: ' + (move.error?.body?.error || move.error?.message) + '. Try it again.'} />}
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {!isLoading && !error && !tree.length && (
            <EmptyPage icon={FileText} title="The menu is empty" text="Add a section, then the pages in it. Or put the standard menu back, at the foot of this page." />
          )}

          {open && (
            <>
              <p className="text-sm max-w-3xl">
                {canManage ? 'Drag a section or a page to where it belongs. The menu on the left changes as you go, for everyone in the group.' : 'This is the menu on the left, for everyone in the group.'}
                {' '}Each person only sees the pages their role can open, and keeps shortcuts of their own on Home.
              </p>
              <DndContext sensors={sensors} collisionDetection={collide}
                onDragStart={({ active }) => { setAsking(null); setDragging(active.data.current) }} onDragCancel={() => setDragging(null)} onDragEnd={onDragEnd}>
                <div className="flex items-start gap-4 max-[820px]:flex-wrap">
                  <Section title="Sections" className="w-[290px] shrink-0 max-[820px]:w-full" bodyClass="p-2 space-y-1" testid="nav-sections">
                    <SortableContext items={tree.map(t => 's:' + t.id)} strategy={verticalListSortingStrategy}>
                      {firstLevel.map(({ node }) => (
                        <div key={node.id}>
                          {node.id === firstMore && <p className="px-3 pt-3 pb-1 text-sm font-semibold text-muted-foreground" data-testid="nav-under-more">Under More</p>}
                          <SectionRow node={node} on={node.id === open.id} onOpen={() => { setAsking(null); setOpenId(node.id) }} canManage={canManage}
                            hidden={hiddenWords(node, roles)} empty={!shown.has(node.id)} dragging={dragging} />
                        </div>
                      ))}
                    </SortableContext>
                  </Section>

                  <div ref={panel} className="flex-1 min-w-0 min-[820px]:sticky top-0">
                  <Section title={open.label} bodyClass="p-2 space-y-1" testid="nav-open"
                    hint={open.kind === 'section' ? <span data-testid="nav-row-description" data-own={open.description ? '1' : undefined}>{navDescription(open) || 'Nothing says what this section is for yet.'}</span> : 'A page on its own: its key goes straight there. Drag it onto a section to put it in.'}
                    actions={open.kind === 'section' && canManage && (
                      <span className="flex">
                        <IconBtn icon={Pencil} label={'Change ' + open.label} onClick={() => startEdit({ node: open })} data-testid="nav-row-edit" />
                        <IconBtn icon={Trash2} label={'Take ' + open.label + ' off the menu'} danger onClick={() => startRemove(open)} data-testid="nav-row-remove" />
                      </span>
                    )}>
                    {open.kind === 'section' && askRemove(open)}
                    <SortableContext items={rows.map(r => 'p:' + r.node.id)} strategy={verticalListSortingStrategy}>
                      {rows.map(({ node, depth }) => (
                        <PageRow key={node.id} node={node} depth={depth} canManage={canManage} hidden={hiddenWords(node, roles)}
                          onEdit={() => startEdit({ node })} onRemove={() => startRemove(node)} asking={askRemove(node)} />
                      ))}
                    </SortableContext>
                    {!rows.length && (
                      <EmptyPage icon={FileText} title="No pages in it yet" text={'Until it has one, ' + open.label + ' isn\'t on the menu.' + (canManage ? ' Add a page, or drag one here from another section.' : '')}>
                        {canManage && <Btn onClick={() => startEdit({ kind: 'link', parentId: open.id })}><Plus className="w-4 h-4" /> Add a page here</Btn>}
                      </EmptyPage>
                    )}
                  </Section>
                  </div>
                </div>
                <DragOverlay dropAnimation={null}>
                  {held && <div className="inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-4 h-12 text-base font-bold shadow-xl"><GripVertical className="w-4 h-4" />{held.label}</div>}
                </DragOverlay>
              </DndContext>
            </>
          )}

          {/* The Team signal (Pepper-first step 7b): pages suggested to a role, shown on their Home. */}
          <TeamSuggestionsCard />

          {canManage && !isLoading && !failed && <StandardMenu busy={reset.isPending} error={reset.error} onReset={done => reset.mutate(undefined, { onSuccess: () => { setOpenId(null); done() } })} />}
        </div>
      </div>

      {editing && (
        <EntryWindow node={editing.node || null} kind={editing.node?.kind || editing.kind} parentId={editing.parentId ?? null} tree={tree}
          roles={roles} modules={modules} routeCatalog={routeCatalog} onClose={() => setEditing(null)}
          onSave={({ body, parent_id }) => save.mutate({ node: editing.node, body, parent_id, from: editing })} saving={save.isPending} error={save.error} />
      )}
    </div>
  )
}

export default inRole('nav_designer', 'Side menu', NavDesigner)
