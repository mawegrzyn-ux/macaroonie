// src/components/home/Pins.jsx — each person's own pins (migration 272,
// Pepper-first step 2a, docs/PEPPER_FIRST.md 4.3).
//
// A strip of chips, one per pin, each opening its page (at the pin's venue
// and tab when it has them: pageLink(), shared/nav/links.js). The pins are
// kept on the server (GET / PUT /api/pins, routes/pins.js), so they follow the
// person to any device; they replaced the Overview's Quick access picker,
// which kept its list in each browser. Edit pins opens a window where the
// person adds pages from their own menu (me.nav_tree: only pages they can
// open), drags them into order by the grip (pointer and touch), sets a venue
// and a tab where the page's address takes them, names one, or takes one off.
// Nothing is saved until Save (one PUT of the whole list).
//
// Shown on Home (pages/Home.jsx) and in the Overview's Quick access tile
// (pages/Dashboard.jsx); both read the same ['pins'] query. Someone with
// Manage on Navigation can suggest a pin's page to a role from its row
// (TeamSuggestions.jsx, step 7b).

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import * as LucideIcons from 'lucide-react'
import { Pin, Pencil, X, Loader2, Search, Megaphone } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { pageAccepts, pageLink } from '@shared/nav/links.js'
import { searchNavTree } from '@shared/navSearch.js'
import { SuggestForm, useCanSuggest } from '@/components/home/TeamSuggestions'
import { Btn, ErrorNote, Field, IconBtn, Modal, Note, Pick, SortableRows, inputCls } from '@/components/kit'

export const MAX_PINS = 12
const LABEL_MAX = 40

const iconOf = name => LucideIcons[name] || LucideIcons.Circle
const tabName = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : ''

/** The person's menu links, once each, in menu order: { route, label, icon }. */
export function menuLinks(tree) {
  const out = []
  const seen = new Set()
  const walk = nodes => {
    for (const n of nodes || []) {
      if (n.kind === 'link' && n.route && !seen.has(n.route)) { seen.add(n.route); out.push({ route: n.route, label: n.label, icon: n.icon }) }
      walk(n.children)
    }
  }
  walk(tree)
  return out
}

/** The person's pins and the save: one query for every place that shows them. */
export function usePins() {
  const api = useApi()
  const qc = useQueryClient()
  const pins = useQuery({ queryKey: ['pins'], queryFn: () => api.get('/pins'), staleTime: 60_000 })
  const save = useMutation({
    mutationFn: list => api.put('/pins', { pins: list.map(p => ({ path: p.path, venue_id: p.venue_id || null, tab: p.tab || null, label: p.label || null })) }),
    onSuccess: res => qc.setQueryData(['pins'], res),
  })
  return { pins, save }
}

/** The strip of pins with its Edit pins button. `title` heads it (Home); the Overview's tile has its own head. */
export default function PinStrip({ title = null, className }) {
  const api = useApi()
  const { pins, save } = usePins()
  const [editing, setEditing] = useState(false)
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const links = useMemo(() => menuLinks(me?.nav_tree), [me?.nav_tree])
  const byRoute = useMemo(() => new Map(links.map(l => [l.route, l])), [links])
  const venueName = id => venues.find(v => v.id === id)?.name
  const list = (pins.data?.pins || []).filter(p => byRoute.has(p.path))

  return (
    <div className={cn('space-y-2', className)} data-testid="pins">
      {title && <h2 className="text-base font-extrabold">{title}</h2>}
      <div className="flex flex-wrap gap-2 items-center">
        {pins.isLoading && <span className="text-sm text-muted-foreground inline-flex items-center gap-2 min-h-[48px]"><Loader2 className="w-4 h-4 animate-spin" /> Loading your pins</span>}
        {list.map(p => {
          const page = byRoute.get(p.path)
          const Icon = iconOf(page.icon)
          const where = [p.venue_id && venueName(p.venue_id), p.tab && tabName(p.tab)].filter(Boolean).join(', ')
          return (
            <Link key={p.path + (p.venue_id || "") + (p.tab || "")} to={pageLink(p.path, { venue: p.venue_id, tab: p.tab })} data-testid="pin" data-path={p.path}
              className="inline-flex items-center gap-2 min-h-[48px] max-w-full rounded-full border bg-background pl-3 pr-4 py-1 text-sm hover:bg-accent hover:border-primary/40 touch-manipulation">
              <Icon className="w-4 h-4 shrink-0 text-primary" />
              <span className="min-w-0 text-left leading-tight">
                <span className="block font-medium truncate">{p.label || page.label}</span>
                {where && <span className="block text-xs text-muted-foreground truncate" data-testid="pin-where">{where}</span>}
              </span>
            </Link>
          )
        })}
        {pins.isSuccess && (
          <Btn kind="quiet" onClick={() => { save.reset(); setEditing(true) }} data-testid="pins-edit">
            {list.length ? <Pencil className="w-4 h-4" /> : <Pin className="w-4 h-4" />}{list.length ? 'Change your pins' : 'Pin a page'}
          </Btn>
        )}
        <ErrorNote error={pins.error} />
      </div>
      {editing && (
        <PinEditor pins={list} links={links} venues={venues} save={save} onClose={() => setEditing(false)} />
      )}
    </div>
  )
}

let keySeq = 0
const withKey = p => ({ ...p, id: 'p' + (++keySeq) })

/** The window where pins are added, ordered, set and taken off. */
function PinEditor({ pins, links, venues, save, onClose }) {
  const [draft, setDraft] = useState(() => pins.map(withKey))
  const [query, setQuery] = useState('')
  // Someone with Manage on Navigation can suggest a pinned page to a role (step 7b).
  const canSuggest = useCanSuggest()
  const [suggesting, setSuggesting] = useState(null)
  const byRoute = useMemo(() => new Map(links.map(l => [l.route, l])), [links])
  // Pages to add: the menu search's own matcher over the person's links while typing.
  const choices = useMemo(() => {
    const found = searchNavTree(links.map(l => ({ kind: 'link', ...l })), query)
    return found ? found.map(r => byRoute.get(r.route)).filter(Boolean) : links
  }, [links, query, byRoute])
  const full = draft.length >= MAX_PINS
  const change = (id, patch) => setDraft(d => d.map(p => (p.id === id ? { ...p, ...patch } : p)))
  const plain = list => JSON.stringify(list.map(p => [p.path, p.venue_id || null, p.tab || null, p.label || null]))
  const dirty = plain(draft) !== plain(pins)
  const name = p => byRoute.get(p.path)?.label || p.path

  // On document.body, so it covers the whole screen (the menu too), wherever the strip is.
  return createPortal(
    <>
      <Modal title="Your pins" onClose={onClose} wide dirty={dirty} testid="pins-editor"
        footer={<>
          {save.error && <div className="basis-full" data-testid="pins-error"><ErrorNote error={save.error} /></div>}
          <Btn kind="main" busy={save.isPending} disabled={!dirty} onClick={() => save.mutate(draft, { onSuccess: onClose })} data-testid="pins-save">Save your pins</Btn>
          <Btn onClick={onClose}>Cancel</Btn>
        </>}>
        <p className="text-sm">Pages you open often, on your Home. Only you see them, on any device you sign in on. Drag one to move it.</p>
        {draft.length > 0 && (
          <div data-testid="pins-draft">
            <SortableRows items={draft} onReorder={ids => setDraft(d => ids.map(id => d.find(p => p.id === id)))}
              renderItem={p => (
                <PinRow pin={p} name={name(p)} icon={byRoute.get(p.path)?.icon} venues={venues} onChange={patch => change(p.id, patch)}
                  onRemove={() => setDraft(d => d.filter(x => x.id !== p.id))} onSuggest={canSuggest ? () => setSuggesting(p) : null} />
              )} />
          </div>
        )}
        <Field label={draft.length ? 'Add a page' : 'Pick a page to pin'}>
          <span className="relative block">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a page" data-testid="pins-find" className={cn(inputCls, 'pl-9')} />
          </span>
        </Field>
        {full && <Note testid="pins-full">That is {MAX_PINS}, as many as there can be. Take one off to add another.</Note>}
        <div className="grid sm:grid-cols-2 gap-1 max-h-64 overflow-y-auto">
          {choices.map(l => {
            const Icon = iconOf(l.icon)
            return (
              <Btn key={l.route} kind="quiet" className="justify-start text-foreground" disabled={full} data-testid="pins-add" data-route={l.route}
                onClick={() => setDraft(d => [...d, withKey({ path: l.route, venue_id: null, tab: null, label: null })])}>
                <Icon className="w-4 h-4 shrink-0" /> <span className="truncate">{l.label}</span>
              </Btn>
            )
          })}
          {!choices.length && <p className="text-sm text-muted-foreground px-1 py-2">No page in your menu is called that.</p>}
        </div>
      </Modal>
      {suggesting && <SuggestForm initial={suggesting} onClose={() => setSuggesting(null)} />}
    </>,
    document.body,
  )
}

function PinRow({ pin, name, icon, venues, onChange, onRemove, onSuggest }) {
  const { keys, tabs } = pageAccepts(pin.path)
  const Icon = iconOf(icon)
  return (
    <div className="flex items-start gap-1" data-testid="pins-row" data-path={pin.path}>
      <div className="flex-1 min-w-0 space-y-2 py-1">
        <p className="flex items-center gap-2 min-h-[36px] text-sm font-semibold"><Icon className="w-4 h-4 shrink-0" /> <span className="break-words min-w-0">{name}</span></p>
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label="Your own name for it">
            <input value={pin.label || ''} maxLength={LABEL_MAX} onChange={e => onChange({ label: e.target.value })} placeholder={name} data-testid="pins-label" className={inputCls} />
          </Field>
          {keys.includes('venue') && venues.length > 0 && (
            <Field label="Opens at"><Pick value={pin.venue_id || ''} onChange={v => onChange({ venue_id: v || null })} className="w-full" data-testid="pins-venue"
              options={[{ value: '', label: 'The venue you are on' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} /></Field>
          )}
          {keys.includes('tab') && tabs.length > 0 && (
            <Field label="Part of it"><Pick value={pin.tab || ''} onChange={v => onChange({ tab: v || null })} className="w-full" data-testid="pins-tab"
              options={[{ value: '', label: 'The first' }, ...tabs.map(t => ({ value: t, label: tabName(t) }))]} /></Field>
          )}
        </div>
      </div>
      {onSuggest && <IconBtn icon={Megaphone} label={'Suggest ' + name + ' to a role'} onClick={onSuggest} data-testid="pins-suggest" />}
      <IconBtn icon={X} danger label={'Take ' + name + ' off'} onClick={onRemove} data-testid="pins-remove" />
    </div>
  )
}
