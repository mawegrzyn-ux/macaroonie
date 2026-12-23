// A location's part of the website: its gallery, PDF menus and allergen table.

import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Image as ImageIcon, FileText, BookOpen, X, Trash2, GripVertical, Plus, Loader2, HelpCircle } from 'lucide-react'
import { DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, rectSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { MediaLibraryModal } from '@/components/media/MediaLibrary'
import { SectionCard, FormRow, TextInput, Toggle, SaveBar, FileUpload } from '@/components/website-builder/pages/formParts'
import { NOT_LOADED } from './brand'

// ── Gallery section (with drag-to-reorder) ──────────────────

function SortableGalleryCard({ image, onCaptionChange, onRemove, dirty }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: image.id })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }
  return (
    <div ref={setNodeRef} style={style}
      className="border rounded-lg overflow-hidden bg-background relative group">
      <button type="button" {...attributes} {...listeners}
        className="absolute top-2 left-2 z-10 bg-black/55 text-white p-1.5 rounded-md cursor-grab active:cursor-grabbing touch-manipulation"
        aria-label="Drag to reorder">
        <GripVertical className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={onRemove}
        className="absolute top-2 right-2 z-10 bg-black/55 text-white p-1.5 rounded-md hover:bg-destructive/90 touch-manipulation"
        aria-label="Remove">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
      <img src={image.image_url} alt={image.caption || ''} className="w-full h-40 object-cover" />
      <div className="p-2.5">
        <TextInput placeholder="Caption (optional)"
          value={image.caption || ''}
          onChange={e => onCaptionChange(e.target.value)}
          className="text-xs min-h-[36px]" />
      </div>
      {dirty && (
        <span className="absolute bottom-2 right-2 bg-amber-500 text-white text-[10px] font-medium px-1.5 py-0.5 rounded">
          unsaved
        </span>
      )}
    </div>
  )
}

export function GallerySection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: fetched = [], isLoading } = useQuery({
    queryKey: ['website-gallery'],
    queryFn:  () => api.get('/website/gallery'),
  })
  const [items, setItems]           = useState(fetched)
  const [captionEdits, setEdits]    = useState({})   // id → caption
  const [libraryOpen, setLibraryOpen] = useState(false)
  useEffect(() => { setItems(fetched); setEdits({}) }, [fetched])
  const dirtyOrder = items.map(i => i.id).join(',') !== fetched.map(i => i.id).join(',')
  const dirty = dirtyOrder || Object.keys(captionEdits).length > 0

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor,   { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const add = useMutation({
    mutationFn: (body) => api.post('/website/gallery', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-gallery'] }),
  })
  const del = useMutation({
    mutationFn: (id) => api.delete(`/website/gallery/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-gallery'] }),
  })
  const saveOrder = useMutation({
    mutationFn: () => api.patch('/website/gallery/reorder', { ids: items.map(i => i.id) }),
  })
  const saveCaption = useMutation({
    mutationFn: ({ id, caption }) => api.patch(`/website/gallery/${id}`, { caption }),
  })

  async function saveAll() {
    if (dirtyOrder) await saveOrder.mutateAsync()
    for (const [id, caption] of Object.entries(captionEdits)) {
      await saveCaption.mutateAsync({ id, caption: caption || null })
    }
    qc.invalidateQueries({ queryKey: ['website-gallery'] })
    setEdits({})
  }

  const saving = saveOrder.isPending || saveCaption.isPending

  function handleDragEnd(e) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const oldIdx = items.findIndex(i => i.id === active.id)
    const newIdx = items.findIndex(i => i.id === over.id)
    setItems(arr => arrayMove(arr, oldIdx, newIdx))
  }

  return (
    <div className="space-y-5">
      <SectionCard
        title="Show gallery"
        description="Enable or disable the gallery band on the public site.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show "Gallery"</p>
          </div>
          <Toggle
            value={!!config.show_gallery}
            onChange={v => api.patch('/website/config', { venue_id: config.venue_id, show_gallery: v })
              .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
            label="Show gallery"
          />
        </div>
      </SectionCard>

      <SectionCard title="Layout" description="How the gallery displays on the public site.">
        <FormRow label="Style">
          <div className="grid grid-cols-3 gap-2">
            {[
              { v: 'grid',       label: 'Grid',       desc: 'Even square thumbnails' },
              { v: 'pinterest',  label: 'Masonry',    desc: 'Pinterest-style, ragged' },
              { v: 'horizontal', label: 'Horizontal', desc: 'Scrollable strip' },
            ].map(opt => (
              <button key={opt.v} type="button"
                onClick={() => api.patch('/website/config', { venue_id: config.venue_id, gallery_style: opt.v })
                  .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
                className={cn(
                  'border rounded-lg p-3 text-left text-sm hover:border-primary',
                  (config.gallery_style || 'grid') === opt.v ? 'border-primary bg-primary/5' : ''
                )}>
                <p className="font-medium">{opt.label}</p>
                <p className="text-xs text-muted-foreground">{opt.desc}</p>
              </button>
            ))}
          </div>
        </FormRow>
        <FormRow label="Thumbnail size">
          <div className="grid grid-cols-3 gap-2">
            {[
              { v: 'small',  label: 'Small',  px: '160px' },
              { v: 'medium', label: 'Medium', px: '240px' },
              { v: 'large',  label: 'Large',  px: '320px' },
            ].map(opt => (
              <button key={opt.v} type="button"
                onClick={() => api.patch('/website/config', { venue_id: config.venue_id, gallery_size: opt.v })
                  .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
                className={cn(
                  'border rounded-lg px-3 py-2 text-sm',
                  (config.gallery_size || 'medium') === opt.v ? 'border-primary bg-primary/5' : 'hover:border-muted-foreground/50'
                )}>
                <p className="font-medium">{opt.label}</p>
                <p className="text-xs text-muted-foreground">≈{opt.px}</p>
              </button>
            ))}
          </div>
        </FormRow>
      </SectionCard>

      <SectionCard
        title="Images"
        description="Drag to reorder. Upload JPG / PNG / WebP up to 8 MB each, or pick from your media library."
        action={
          <div className="flex items-center gap-2">
            <button type="button"
              onClick={() => setLibraryOpen(true)}
              className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[36px]">
              <ImageIcon className="w-3.5 h-3.5" /> From library
            </button>
            <FileUpload kind="images" scope="website:gallery" accept="image/*"
              onUploaded={r => add.mutate({ image_url: r.url, sort_order: items.length })}
              label="Add image" />
          </div>
        }>
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No images yet. Click "Add image" above to upload.
          </p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map(i => i.id)} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {items.map(img => (
                  <SortableGalleryCard key={img.id} image={{
                      ...img,
                      caption: captionEdits[img.id] !== undefined ? captionEdits[img.id] : img.caption,
                    }}
                    onCaptionChange={(cap) => setEdits(s => ({ ...s, [img.id]: cap }))}
                    onRemove={() => del.mutate(img.id)}
                    dirty={captionEdits[img.id] !== undefined && captionEdits[img.id] !== img.caption}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </SectionCard>

      {dirty && (
        <div className="flex items-center justify-end gap-2 pt-2 border-t">
          <button type="button"
            onClick={() => { setItems(fetched); setEdits({}) }}
            className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5">
            Reset
          </button>
          <button type="button" onClick={saveAll} disabled={saving}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save order & captions
          </button>
        </div>
      )}

      <MediaLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        mode="picker"
        scope="website:gallery"
        onPick={(url) => {
          add.mutate({ image_url: url, sort_order: items.length })
          setLibraryOpen(false)
        }}
      />
    </div>
  )
}

// ── Menus section (PDF uploads) ─────────────────────────────
//
// Uploaded PDF menus for one location (website_menu_documents). They are
// for menus that aren't built in the app: a menu built on the Menus page
// shows on the site through the Menu (inline) block and has its own
// printable PDF. show_menu switches the PDFs on the site on or off: off,
// the PDF menus block shows nothing and isn't offered in the page
// builder, and /locations/:slug/menu is not found.

export function MenuSection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const venueId = config.venue_id
  const { data: menus = [], isLoading } = useQuery({
    queryKey: ['website-menus', venueId],
    queryFn:  () => api.get(`/website/menus?venue_id=${venueId}`),
    enabled:  !!venueId,
  })
  // Menus built in the app that this location can show: its own and the
  // tenant-wide ones.
  const { data: appMenus = [] } = useQuery({
    queryKey: ['menus'],
    queryFn:  () => api.get('/menus'),
  })
  const builtHere = appMenus.filter(m => m.is_published && (!m.venue_id || m.venue_id === venueId))
  const [label, setLabel] = useState('')
  const [confirmId, setConfirmId] = useState(null)
  const on = config.show_menu !== false

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['website-menus', venueId] })
    qc.invalidateQueries({ queryKey: ['menu-pdfs-preview', venueId] })
  }
  const toggle = useMutation({
    mutationFn: (v) => api.patch('/website/config', { venue_id: venueId, show_menu: v }),
    onSuccess:  (cfg) => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })
  const add = useMutation({
    mutationFn: (body) => api.post(`/website/menus?venue_id=${venueId}`, body),
    onSuccess: () => { refresh(); setLabel('') },
  })
  const del = useMutation({
    mutationFn: (id) => api.delete(`/website/menus/${id}`),
    onSuccess: () => { refresh(); setConfirmId(null) },
  })

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-sky-200 bg-sky-50 text-sky-900 px-4 py-3 text-sm space-y-1.5 dark:bg-sky-950/30 dark:text-sky-100 dark:border-sky-900">
        <p className="font-medium inline-flex items-center gap-1.5">
          <HelpCircle className="w-4 h-4" /> Only for menus you haven&apos;t built in the app
        </p>
        <p className="text-xs">
          Menus built on the <Link to="/menus" className="underline">Menus</Link> page show on your website with
          the <strong>Menu (inline)</strong> block, which also links their printable PDF, so they don&apos;t need
          uploading here. Use PDF menus for anything you only have as a file, for example a wine list or a
          designer&apos;s PDF.
        </p>
        {builtHere.length > 0 && (
          <p className="text-xs">
            Built in the app for this location: {builtHere.map(m => m.name).join(', ')}.
          </p>
        )}
      </div>

      <SectionCard title="PDF menus on the website"
        description="Off hides them everywhere: the PDF menus block shows nothing and isn't offered in the page builder, and the menu page is hidden.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show PDF menus</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {on
                ? 'Add the PDF menus block to a page to list them. The page templates include it.'
                : 'Switch on to list these PDFs on your website.'}
            </p>
          </div>
          <Toggle value={on} onChange={v => toggle.mutate(v)} label="Show PDF menus" />
        </div>
        {toggle.error && <p className="text-xs text-destructive">{toggle.error.body?.error || toggle.error.message}</p>}
      </SectionCard>

      <SectionCard title="Add menu" description="PDF only, up to 25 MB.">
        <FormRow label="Label" hint="e.g. Lunch, Dinner, Drinks">
          <TextInput value={label} onChange={e => setLabel(e.target.value)}
            placeholder="Lunch Menu" />
        </FormRow>
        {label.trim() ? (
          <FileUpload kind="menus" accept="application/pdf"
            onUploaded={(r) => add.mutate({ label: label.trim(), file_url: r.url, sort_order: menus.length })}
            label="Upload PDF" />
        ) : (
          <p className="text-xs text-muted-foreground">Type a label, then upload the PDF.</p>
        )}
        {add.error && <p className="text-xs text-destructive">{add.error.body?.error || add.error.message}</p>}
      </SectionCard>

      <SectionCard title="Menus on your site">
        {isLoading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : menus.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">
            No menus uploaded yet.
          </p>
        ) : (
          <div className="divide-y">
            {menus.map(m => (
              <div key={m.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0 gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <BookOpen className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{m.label}</p>
                    <a href={m.file_url} target="_blank" rel="noopener"
                       className="text-xs text-primary hover:underline truncate block">
                      View PDF
                    </a>
                  </div>
                </div>
                {confirmId === m.id ? (
                  <span className="inline-flex gap-2 shrink-0">
                    <button type="button" onClick={() => del.mutate(m.id)} disabled={del.isPending}
                      className="text-sm font-medium rounded-md px-3 min-h-[44px] bg-destructive text-destructive-foreground touch-manipulation">
                      {del.isPending ? 'Removing…' : 'Yes, remove'}
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)}
                      className="text-sm rounded-md px-3 min-h-[44px] border touch-manipulation">Cancel</button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmId(m.id)} aria-label={`Remove ${m.label}`}
                    className="text-destructive hover:bg-destructive/10 p-3 rounded touch-manipulation shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}

// ── Allergens section ───────────────────────────────────────

const COMMON_ALLERGENS = [
  'gluten', 'dairy', 'egg', 'soy', 'peanut', 'tree nut', 'fish',
  'shellfish', 'sesame', 'mustard', 'celery', 'sulphites', 'lupin', 'molluscs',
]

function AllergenRow({ row, onChange, onRemove }) {
  return (
    <div className="border rounded-lg p-3 bg-background space-y-2">
      <div className="flex items-start gap-2">
        <TextInput placeholder="Dish name" value={row.dish}
          onChange={e => onChange({ ...row, dish: e.target.value })}
          className="flex-1" />
        <button type="button" onClick={onRemove}
          className="text-destructive hover:bg-destructive/10 p-2 rounded shrink-0">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {COMMON_ALLERGENS.map(a => {
          const picked = (row.allergens || []).includes(a)
          return (
            <button key={a} type="button"
              onClick={() => {
                const next = picked
                  ? (row.allergens || []).filter(x => x !== a)
                  : [...(row.allergens || []), a]
                onChange({ ...row, allergens: next })
              }}
              className={cn(
                'text-xs px-2.5 py-1 rounded-full border transition-colors touch-manipulation',
                picked
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground hover:border-primary/50',
              )}>
              {a}
            </button>
          )
        })}
      </div>
      <TextInput placeholder="Notes (optional)" value={row.notes || ''}
        onChange={e => onChange({ ...row, notes: e.target.value })}
        className="text-xs" />
    </div>
  )
}

export function AllergensSection({ config }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { data = NOT_LOADED } = useQuery({
    queryKey: ['website-allergens'],
    queryFn:  () => api.get('/website/allergens'),
  })
  const initial = useMemo(() => ({
    info_type:       data.info_type || 'document',
    document_url:    data.document_url || null,
    structured_data: Array.isArray(data.structured_data) ? data.structured_data : [],
  }), [data])
  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => api.post('/website/allergens', state),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['website-allergens'] }),
  })

  return (
    <div className="space-y-5">
      <SectionCard title="Show allergens">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Show "Allergen information"</p>
          </div>
          <Toggle value={!!config.show_allergens}
            onChange={v => api.patch('/website/config', { venue_id: config.venue_id, show_allergens: v })
              .then(cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg))}
            label="Show allergens" />
        </div>
      </SectionCard>

      <SectionCard title="Format"
        description="Upload a single PDF, or list dish-by-dish allergens below.">
        <div className="flex gap-2 text-sm">
          {[
            { k: 'document',   label: 'Upload PDF' },
            { k: 'structured', label: 'Dish-by-dish table' },
          ].map(opt => (
            <button key={opt.k} type="button"
              onClick={() => setState(s => ({ ...s, info_type: opt.k }))}
              className={cn(
                'px-4 py-2 rounded-md border touch-manipulation',
                state.info_type === opt.k
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-foreground hover:border-primary/50',
              )}>
              {opt.label}
            </button>
          ))}
        </div>
      </SectionCard>

      {state.info_type === 'document' ? (
        <SectionCard title="Document">
          {state.document_url ? (
            <div className="flex items-center gap-3 border rounded p-3 bg-background">
              <FileText className="w-4 h-4 text-muted-foreground" />
              <a href={state.document_url} target="_blank" rel="noopener"
                 className="text-sm text-primary hover:underline flex-1 truncate">
                View current document
              </a>
              <button type="button"
                onClick={() => setState(s => ({ ...s, document_url: null }))}
                className="text-destructive text-xs hover:underline">
                Remove
              </button>
            </div>
          ) : (
            <FileUpload kind="docs" accept="application/pdf"
              onUploaded={r => setState(s => ({ ...s, document_url: r.url }))}
              label="Upload allergen PDF" />
          )}
        </SectionCard>
      ) : (
        <SectionCard title="Dishes"
          action={
            <button type="button"
              onClick={() => setState(s => ({
                ...s,
                structured_data: [...s.structured_data, { dish: '', allergens: [], notes: '' }],
              }))}
              className="text-xs inline-flex items-center gap-1 bg-primary/10 text-primary rounded-md px-2.5 py-1.5 font-medium">
              <Plus className="w-3 h-3" /> Add dish
            </button>
          }>
          {state.structured_data.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              No dishes yet. Click "Add dish" above.
            </p>
          ) : (
            <div className="space-y-2.5">
              {state.structured_data.map((row, i) => (
                <AllergenRow key={i} row={row}
                  onChange={(updated) => setState(s => ({
                    ...s,
                    structured_data: s.structured_data.map((r, j) => j === i ? updated : r),
                  }))}
                  onRemove={() => setState(s => ({
                    ...s,
                    structured_data: s.structured_data.filter((_, j) => j !== i),
                  }))} />
              ))}
            </div>
          )}
        </SectionCard>
      )}

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={() => setState(initial)} onSave={() => save.mutate()} />
    </div>
  )
}
