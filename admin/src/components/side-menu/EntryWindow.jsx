// components/side-menu/EntryWindow.jsx (shell)
//
// Side menu: the window that adds a page or a section, or changes one. Its
// name, where it is, what it is for (the line under it on the menu, searched
// too; left empty, the page's standard words from navDescription()), its
// picture, and who doesn't see it.

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { navDescription, DESCRIPTION_MAX } from '@shared/navSearch.js'
import { Btn, Check, ErrorNote, Field, Modal, Pick, inputCls } from '@/components/kit'
import { IconPick } from './IconPick'
import { placesFor } from './sideMenuWords'

const ALONE = ''   // on the first level, with a key of its own

/**
 * node: the entry being changed, or null for a new one of `kind`. parentId:
 * where a new one goes. onSave({ body, parent_id }): body is what POST and
 * PATCH /api/nav/items take.
 */
export function EntryWindow({ node, kind, parentId, tree, roles, modules, routeCatalog, onClose, onSave, saving, error }) {
  const isPage = kind === 'link'
  const [start] = useState(() => ({
    route: node?.route || '', label: node?.label || '', icon: node?.icon || '', module: node?.module || '',
    description: node?.description || '', hidden: node?.hidden_role_ids || [], place: (node ? node.parent_id : parentId) || ALONE,
  }))
  const [f, setF] = useState(start)
  const [more, setMore] = useState(false)
  const set = patch => setF(s => ({ ...s, ...patch }))
  const dirty = JSON.stringify(f) !== JSON.stringify(start)

  const standard = navDescription({ kind, route: isPage ? f.route : null, label: f.label })
  const long = f.description.trim().length
  const tooLong = long > DESCRIPTION_MAX

  // A page brings its own name, picture and rule for who sees it, over those of the page picked before it; never over the person's own.
  function pickRoute(route) {
    const was = routeCatalog.find(c => c.route === f.route) || {}
    const cat = routeCatalog.find(c => c.route === route) || {}
    const next = (now, k) => (!now || now === (was[k] || '') ? cat[k] || '' : now)
    set({ route, label: next(f.label, 'label'), icon: next(f.icon, 'icon'), module: next(f.module, 'module') })
  }

  const onMenu = new Set()
  const walk = list => list.forEach(t => { if (t.route) onMenu.add(t.route); walk(t.children) })
  walk(tree)
  const options = (title, pages) => pages.length > 0 && (
    <optgroup label={title}>{pages.map(c => <option key={c.route} value={c.route}>{c.label}</option>)}</optgroup>
  )
  const places = placesFor(tree, node?.id)
  const save = () => onSave({
    parent_id: f.place || null,
    body: {
      kind,
      label: f.label.trim(),
      icon: f.icon || null,
      route: isPage ? f.route : null,
      module: f.module || null,
      description: f.description.trim() || null,
      hidden_role_ids: f.hidden,
    },
  })

  return (
    <Modal title={node ? node.label : isPage ? 'Add a page to the menu' : 'Add a section'} onClose={onClose} dirty={dirty} saving={saving}
      footer={<>
        <Btn kind="main" busy={saving} disabled={!dirty || !f.label.trim() || (isPage && !f.route) || tooLong} onClick={save} data-testid="nav-item-save">
          {node ? 'Save changes' : isPage ? 'Add the page' : 'Add the section'}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      {isPage && (
        <Field label="Page">
          <Pick value={f.route} label="Page" onChange={pickRoute} className="w-full" data-testid="nav-item-page">
            <option value="">Choose a page</option>
            {f.route && !routeCatalog.some(c => c.route === f.route) && <option value={f.route}>{f.route}</option>}
            {options('Not on the menu', routeCatalog.filter(c => !onMenu.has(c.route)))}
            {options('On the menu now', routeCatalog.filter(c => onMenu.has(c.route)))}
          </Pick>
        </Field>
      )}
      <Field label="Name on the menu">
        <input value={f.label} onChange={e => set({ label: e.target.value })} maxLength={100} placeholder={isPage ? undefined : 'For example Weekly jobs'} data-testid="nav-item-label" className={inputCls} />
      </Field>
      {/* A section goes on the first level; one already inside another can stay or come out. */}
      {(isPage || start.place) && (
        <Field label="Where it goes" hint={f.place ? 'Somewhere new, it goes at the end. Drag it into order after.' : 'It gets a key of its own on the left.'}>
          <Pick value={f.place} label="Where it goes" onChange={v => set({ place: v })} className="w-full" data-testid="nav-item-place">
            <option value={ALONE}>On its own, with a key</option>
            {[...new Set(places.map(p => p.group))].map(g => (
              <optgroup key={g} label={g}>{places.filter(p => p.group === g).map(p => <option key={p.value} value={p.value}>{p.label}</option>)}</optgroup>
            ))}
          </Pick>
        </Field>
      )}
      <Field label="What it is for" error={tooLong ? 'Keep it to ' + DESCRIPTION_MAX + ' characters.' : undefined}>
        <textarea value={f.description} onChange={e => set({ description: e.target.value })} rows={3} placeholder={standard || 'What this is for, in a sentence.'}
          data-testid="nav-description" className={cn(inputCls, 'h-auto py-2')} />
        <span className="flex gap-3 text-xs text-muted-foreground mt-1">
          <span className="flex-1" data-testid="nav-description-hint">
            {!f.description.trim() && standard ? 'Empty: the standard words above are used.' : 'Shown under its name, and found by the search.'}
          </span>
          <span className="tabular-nums" data-testid="nav-description-count">{long}/{DESCRIPTION_MAX}</span>
        </span>
      </Field>
      {long > 0 && !!standard && <Btn onClick={() => set({ description: '' })} data-testid="nav-description-standard">Use the standard words</Btn>}
      <Field group label="Hide it from" hint={isPage ? 'Taking it off their menu. What they may open is set in Roles and access.' : 'The whole section, with the pages in it.'}>
        <div className="grid sm:grid-cols-2 gap-x-4">
          {roles.map(r => (
            <Check key={r.id} label={r.label} checked={f.hidden.includes(r.id)} testid={'nav-hide-' + r.key}
              onChange={on => set({ hidden: on ? [...f.hidden, r.id] : f.hidden.filter(x => x !== r.id) })} />
          ))}
        </div>
      </Field>
      <Btn onClick={() => setMore(m => !m)} aria-expanded={more} data-testid="nav-item-more">{more ? 'Hide the picture and who can see it' : 'Picture, and who can see it'}</Btn>
      {more && (
        <>
          <Field group label="Picture"><IconPick value={f.icon} onChange={icon => set({ icon })} usual={[...new Set(routeCatalog.map(c => c.icon))]} /></Field>
          <Field label="Shown to people who can use" hint="Someone whose role can't open it doesn't see it on the menu.">
            <Pick value={f.module} label="Shown to people who can use" onChange={v => set({ module: v })} className="w-full" data-testid="nav-item-module">
              <option value="">Everyone who signs in</option>
              {f.module && !modules.some(m => m.key === f.module) && <option value={f.module}>{f.module}</option>}
              {modules.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
            </Pick>
          </Field>
        </>
      )}
      <ErrorNote error={error} />
    </Modal>
  )
}
