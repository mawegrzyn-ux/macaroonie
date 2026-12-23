// src/components/home/TeamSuggestions.jsx — the Team signal (Pepper-first
// step 7b, migration 283).
//
// Someone with Manage on Navigation suggests a page (at a venue and tab,
// where the page takes them) to a role, with an optional note. Everyone in
// that role sees it among Home's suggestions, "Suggested by <name or role>:
// <note>", until they pin it or dismiss it.
//
//   TeamSuggestionsCard  the list and Suggest a page, on the Navigation
//                        designer (pages/NavDesigner.jsx)
//   SuggestForm          the window that makes one, also opened from a pin's
//                        row in the pins editor (Pins.jsx: Suggest to a role)
//   useCanSuggest()      whether the person can (Manage on Navigation)
//
// All through /api/suggestions/team (api/src/routes/suggestions.js).

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { pageAccepts } from '@shared/nav/links.js'
import { Btn, ConfirmDelete, ErrorNote, Field, Modal, Pick, Section, Segmented, inputCls } from '@/components/kit'

export const NOTE_MAX = 140
const tabName = t => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '')

/** Whether the person can suggest pages to roles: Manage on Navigation (or a platform admin). */
export function useCanSuggest() {
  const api = useApi()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  return me?.permissions?.nav_designer === 'manage' || !!me?.is_platform_admin
}

/** The person's menu links, once each: { route, label }. */
function linksOf(tree) {
  const out = []
  const seen = new Set()
  const walk = nodes => {
    for (const n of nodes || []) {
      if (n.kind === 'link' && n.route && n.route !== '/' && !seen.has(n.route)) { seen.add(n.route); out.push({ route: n.route, label: n.label }) }
      walk(n.children)
    }
  }
  walk(tree)
  return out
}

/** The list of team suggestions and the way to add one. */
export function TeamSuggestionsCard() {
  const api = useApi()
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['team-suggestions'], queryFn: () => api.get('/suggestions/team') })
  const [adding, setAdding] = useState(false)
  const remove = useMutation({
    mutationFn: id => api.delete('/suggestions/team/' + id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['team-suggestions'] }) },
  })
  const rows = list.data?.suggestions || []
  const canManage = !!list.data?.can_manage
  return (
    <Section title="Suggested to roles" hint="A page you suggest shows on Home for everyone in the role, with your note, until they pin it or say no." testid="team-suggestions"
      bodyClass={rows.length ? 'p-0' : undefined}
      actions={canManage && <Btn onClick={() => setAdding(true)} data-testid="team-suggest-add"><Plus className="w-4 h-4" /> Suggest a page</Btn>}>
      {list.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      <ErrorNote error={list.error || remove.error} />
      {list.isSuccess && !rows.length && <p className="text-sm text-muted-foreground" data-testid="team-suggestions-empty">Nothing suggested yet.</p>}
      {rows.length > 0 && (
        <ul className="divide-y bg-background">
          {rows.map(r => (
            <li key={r.id} className="px-4 py-2 flex flex-wrap items-center gap-3" data-testid="team-suggestion" data-id={r.id}>
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm font-semibold break-words">{[r.label, r.venue_name, tabName(r.tab)].filter(Boolean).join(', ')}</p>
                <p className="text-sm text-muted-foreground break-words">To {r.role_label}, from {r.by_label}{r.note ? ': ' + r.note : ''}</p>
              </div>
              {canManage && <ConfirmDelete big label={'Take back ' + r.label + ' for ' + r.role_label} confirmLabel="Yes, take it back" disabled={remove.isPending} onConfirm={() => remove.mutate(r.id)} />}
            </li>
          ))}
        </ul>
      )}
      {adding && <SuggestForm onClose={() => setAdding(false)} />}
    </Section>
  )
}

/** The window that suggests a page to a role. `initial`: { path, venue_id, tab } (from a pin). */
export function SuggestForm({ initial = null, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const { data: roles = [] } = useQuery({ queryKey: ['access-roles'], queryFn: () => api.get('/access/roles') })
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const links = useMemo(() => linksOf(me?.nav_tree), [me?.nav_tree])
  const [path, setPath] = useState(initial?.path || '')
  const [venueId, setVenueId] = useState(initial?.venue_id || '')
  const [tab, setTab] = useState(initial?.tab || '')
  const [roleId, setRoleId] = useState('')
  const [note, setNote] = useState('')
  const [signAs, setSignAs] = useState('name')
  const { keys, tabs } = pageAccepts(path)
  const save = useMutation({
    mutationFn: () => api.post('/suggestions/team', {
      role_id: roleId, path, venue_id: keys.includes('venue') ? venueId || null : null,
      tab: keys.includes('tab') ? tab || null : null, note: note.trim() || null, sign_as: signAs,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['team-suggestions'] }); onClose() },
  })
  const ready = path && roleId && note.length <= NOTE_MAX
  return createPortal(
    <Modal title="Suggest a page to a role" onClose={onClose} dirty={!!(roleId || note.trim() || (path && path !== initial?.path))} testid="team-suggest-form"
      footer={<>
        {save.isError && <div className="basis-full" data-testid="team-suggest-error"><ErrorNote error={save.error} /></div>}
        <Btn kind="main" busy={save.isPending} disabled={!ready} onClick={() => save.mutate()} data-testid="team-suggest-save">Suggest it</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Page">
        <Pick value={path} onChange={v => { setPath(v); setTab('') }} className="w-full" data-testid="team-suggest-page"
          options={[{ value: '', label: 'Pick a page' }, ...links.map(l => ({ value: l.route, label: l.label }))]} />
      </Field>
      {keys.includes('venue') && venues.length > 0 && (
        <Field label="Opens at">
          <Pick value={venueId} onChange={setVenueId} className="w-full" data-testid="team-suggest-venue"
            options={[{ value: '', label: 'The venue they are on' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
        </Field>
      )}
      {keys.includes('tab') && tabs.length > 0 && (
        <Field label="Part of it">
          <Pick value={tab} onChange={setTab} className="w-full" data-testid="team-suggest-tab"
            options={[{ value: '', label: 'The first' }, ...tabs.map(t => ({ value: t, label: tabName(t) }))]} />
        </Field>
      )}
      <Field label="For everyone in the role">
        <Pick value={roleId} onChange={setRoleId} className="w-full" data-testid="team-suggest-role"
          options={[{ value: '', label: 'Pick a role' }, ...roles.filter(r => r.is_active !== false).map(r => ({ value: r.id, label: r.label }))]} />
      </Field>
      <Field label="Why it is worth a look" hint="They see this under it. You can leave it empty." error={note.length > NOTE_MAX ? note.length + ' of ' + NOTE_MAX + ' characters: make it shorter.' : null}>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} className={cn(inputCls, 'h-auto py-2')} data-testid="team-suggest-note" />
      </Field>
      <Field group label="Signed with">
        <Segmented value={signAs} label="Signed with" onChange={setSignAs}
          options={[['name', 'Your name'], ['role', 'Your role']].map(([value, label]) => ({ value, label, testid: 'team-suggest-sign-' + value }))} />
      </Field>
    </Modal>,
    document.body,
  )
}
