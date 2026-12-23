// src/pages/Access.jsx
//
// Access management: per-tenant module switches + custom roles
// with permission matrix.
//
// RBAC: owner only for mutations (the API enforces).
// Available to anyone for viewing the matrix.
//
// A role's description (migration 349): rich text, like a job description,
// kept as TipTap's JSON (RichTextJsonEditor) and saved with the details
// card's own Save (Save details). Two buttons hand over to Pepper (askPepper() from AppShell's ask
// context): help write it, and suggest pages from it to the people in the
// role (a saved description).

import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Shield, Plus, Loader2, X, Trash2, Lock, Sparkles,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { switchAsk } from '@/lib/accessAsks'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { RichTextJsonEditor } from '@/components/RichTextEditor'
import { useAsk } from '@/components/layout/AskBar'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { cleanRichText, richTextPlain } from '@shared/emailRichText.js'

// Every module offers none / view / manage; a few (checklists, food safety,
// the H&S action log) also offer use: the everyday work without the setup.
// GET /access/modules sends each module's own `levels`.
const LEVELS = ['none', 'view', 'manage']

// A value as JSON with every object's keys in order, to compare two documents.
const sortedJson = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x))

// A role description as the API stores it (cleanRoleDescription() in
// routes/access.js): the tree rebuilt by cleanRichText(), null when it holds
// no words. TipTap's getJSON() adds attrs the stored copy leaves out (an
// orderedList's { start, type }), so two descriptions are compared this way,
// never as the editor hands them over.
const storedDoc = d => {
  if (d == null) return null
  const clean = cleanRichText(d)
  return richTextPlain(clean).trim() ? clean : null
}
const sameDoc = (a, b) => sortedJson(storedDoc(a)) === sortedJson(storedDoc(b))

const LEVEL_COLOURS = {
  none:   'bg-gray-100 text-gray-500',
  view:   'bg-amber-100 text-amber-700',
  use:    'bg-sky-100 text-sky-700',
  manage: 'bg-emerald-100 text-emerald-700',
}

export default function Access() {
  const [tab, setTab] = useState('modules')

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-6 h-14 border-b shrink-0 bg-background">
        <div>
          <h1 className="font-semibold flex items-center gap-2">
            <Shield className="w-4 h-4" /> Roles and access
          </h1>
          <p className="text-xs text-muted-foreground">Modules + roles</p>
        </div>
        <div className="flex items-center gap-1 rounded-md border p-0.5">
          {[
            ['modules', 'Modules'],
            ['roles',   'Roles'],
          ].map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)}
              className={cn(
                'px-3 py-1.5 text-sm font-medium rounded touch-manipulation min-h-[36px]',
                tab === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              )}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto p-6">
          {tab === 'modules' && <ModulesPanel />}
          {tab === 'roles'   && <RolesPanel />}
        </div>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────
// Modules tab — master on/off switch per GROUP. Tightly-coupled
// modules (bookings, venues, tables, schedule, rules, customers,
// widget_test) all toggle together under one "Bookings" switch
// because they're operationally one product.
//
// Switching an area off asks first, in its row (switchAsk() in
// lib/accessAsks.js); switching one on is a single tap.
// ──────────────────────────────────────────────────────────

// For a question's ref: shown whole as it opens. One function, so it runs once.
const intoView = el => { el?.scrollIntoView({ block: 'nearest' }) }

function ModulesPanel() {
  const api = useApi()
  const qc  = useQueryClient()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const isOwner = me?.role === 'owner' || me?.is_platform_admin

  const { data: groups = [], isLoading } = useQuery({
    queryKey: ['access-module-groups'],
    queryFn:  () => api.get('/access/module-groups'),
  })

  const { data: modules = [] } = useQuery({
    queryKey: ['access-modules'],
    queryFn:  () => api.get('/access/modules'),
  })

  // The area whose switch-off question is open (a group key).
  const [asking, setAsking] = useState(null)
  const toggleGroup = useMutation({
    mutationFn: ({ key, is_enabled }) => api.patch(`/access/module-groups/${key}`, { is_enabled }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['access-module-groups'] })
      qc.invalidateQueries({ queryKey: ['access-modules'] })
      qc.invalidateQueries({ queryKey: ['me'] })  // refreshes nav gating
    },
    onSettled: () => setAsking(null),
  })
  const flip = (g, on) => {
    if (switchAsk(g, on)) return setAsking(g.key)
    setAsking(null)
    toggleGroup.mutate({ key: g.key, is_enabled: on })
  }

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>

  // Modules NOT in any group are core (always-on, no toggle).
  const groupModuleKeys = new Set(groups.flatMap(g => g.moduleKeys))
  const coreModules = modules.filter(m => !groupModuleKeys.has(m.key))

  return (
    <div className="space-y-4">
      {me && !isOwner && (
        <div data-testid="access-switches-view-only"><ReadOnlyNotice what="which areas are on" /></div>
      )}
      <p className="text-sm text-muted-foreground" data-testid="access-switches-intro">
        Each switch turns a whole area on or off for everyone, owners included. While an area is off,
        its pages leave the menu and nobody can change anything in it. Nothing is deleted: switch it
        back on and it is all there. Only an owner can use these switches. What each role can see and
        change is on the <strong>Roles</strong> tab.
      </p>

      <div className="border rounded-xl overflow-hidden bg-background divide-y">
        {groups.map(g => {
          const ask = asking === g.key ? switchAsk(g, false) : null
          return (
          <div key={g.key} className="px-5 py-4">
            <div className="flex items-start gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{g.label}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{g.description}</p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Includes:&nbsp;
                  {g.moduleKeys.map((k, i) => {
                    const m = modules.find(mm => mm.key === k)
                    return (
                      <span key={k} className="inline-block">
                        {i > 0 && ', '}
                        <span className="font-mono">{m?.label ?? k}</span>
                      </span>
                    )
                  })}
                </p>
              </div>
              {/* 48 px to tap around the 44 by 24 switch, which stays where it was. */}
              <label className={cn('inline-flex items-center justify-end w-12 h-12 -mt-2 -ml-1 shrink-0 touch-manipulation',
                isOwner ? 'cursor-pointer' : 'cursor-not-allowed')}>
                <input type="checkbox"
                  aria-label={g.label}
                  checked={g.is_enabled}
                  disabled={!isOwner || toggleGroup.isPending}
                  onChange={e => flip(g, e.target.checked)}
                  className="sr-only peer" />
                <div className={cn(`w-11 h-6 bg-gray-200 peer-checked:bg-primary rounded-full
                                relative after:content-[''] after:absolute after:top-0.5 after:left-0.5
                                after:bg-white after:rounded-full after:w-5 after:h-5 after:transition-all
                                peer-checked:after:translate-x-5`, !isOwner && 'opacity-40')} />
              </label>
            </div>
            {/* On a row at the foot of the screen the question is brought up from under it. */}
            {ask && (
              <div ref={intoView} className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2" data-testid="access-switch-ask">
                <p className="text-sm w-full"><span className="font-medium">{ask.question}</span> {ask.detail}</p>
                <button type="button" disabled={toggleGroup.isPending} data-testid="access-switch-yes"
                  onClick={() => toggleGroup.mutate({ key: g.key, is_enabled: false })}
                  className="px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium min-h-[48px] disabled:opacity-50 touch-manipulation">
                  {ask.yes}
                </button>
                <button type="button" onClick={() => setAsking(null)} data-testid="access-switch-no"
                  className="px-4 rounded-md border bg-background text-sm font-medium min-h-[48px] touch-manipulation">
                  {ask.no}
                </button>
              </div>
            )}
            {toggleGroup.isError && toggleGroup.variables?.key === g.key && (
              <p className="mt-2 text-xs text-destructive">{toggleGroup.error?.body?.error || toggleGroup.error?.message}</p>
            )}
          </div>
          )
        })}
      </div>

      {coreModules.length > 0 && (
        <div className="border rounded-xl overflow-hidden bg-muted/30">
          <div className="px-5 py-3 border-b">
            <p className="text-sm font-semibold">Always-on</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Core modules — no master switch. Per-role access is still configurable on the Roles tab.
            </p>
          </div>
          <div className="divide-y">
            {coreModules.map(m => (
              <div key={m.key} className="px-5 py-3">
                <p className="text-sm font-medium">{m.label}</p>
                <p className="text-xs text-muted-foreground">{m.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ──────────────────────────────────────────────────────────
// Roles tab — list + permission matrix editor
// ──────────────────────────────────────────────────────────

function RolesPanel() {
  const api = useApi()
  const qc  = useQueryClient()
  const [editing, setEditing] = useState(null)
  const [creating, setCreating] = useState(false)
  // Deleting a custom role asks first, in the row (no browser popup).
  const [confirmDelete, setConfirmDelete] = useState(null)

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const isOwner = me?.role === 'owner' || me?.is_platform_admin

  const { data: roles = [], isLoading } = useQuery({
    queryKey: ['access-roles'],
    queryFn:  () => api.get('/access/roles'),
  })

  const { data: modules = [] } = useQuery({
    queryKey: ['access-modules'],
    queryFn:  () => api.get('/access/modules'),
  })

  const remove = useMutation({
    mutationFn: (id) => api.delete(`/access/roles/${id}`),
    onSuccess: () => { setConfirmDelete(null); qc.invalidateQueries({ queryKey: ['access-roles'] }) },
  })

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>

  if (editing || creating) {
    const role = editing ?? null
    return <RoleEditor role={role} modules={modules} onClose={() => { setEditing(null); setCreating(false) }} />
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          4 built-in roles ship with the platform. Edit their permissions or add custom roles
          for finer-grained access (e.g. &ldquo;Manager&rdquo;, &ldquo;Host&rdquo;).
        </p>
        {isOwner && (
          <button onClick={() => setCreating(true)}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 touch-manipulation">
            <Plus className="w-4 h-4" /> New role
          </button>
        )}
      </div>

      <div className="border rounded-xl overflow-hidden bg-background divide-y">
        {roles.map(r => (
          <div key={r.id} className="flex items-center hover:bg-accent/50 transition-colors" data-testid="access-role-row" data-role-id={r.id}>
          <button type="button" onClick={() => setEditing(r)}
            className="flex-1 min-w-0 flex items-center gap-4 px-5 py-3 text-left touch-manipulation">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium truncate">{r.label}</p>
                {r.is_builtin && (
                  <span className="text-[10px] inline-flex items-center gap-0.5 rounded-full bg-blue-100 text-blue-700 px-1.5 py-0.5">
                    <Lock className="w-2.5 h-2.5" /> built-in
                  </span>
                )}
                {!r.is_active && (
                  <span className="text-[10px] rounded-full bg-gray-200 text-gray-600 px-1.5 py-0.5">inactive</span>
                )}
                {r.role_description && (
                  <span className="text-[10px] rounded-full bg-emerald-100 text-emerald-700 px-1.5 py-0.5" data-testid="access-role-described">role description</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {r.description || <span className="italic">(no description)</span>}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                key: <span className="font-mono">{r.key}</span>
              </p>
            </div>
          </button>
            {isOwner && !r.is_builtin && (confirmDelete === r.id ? (
              <div className="flex items-center gap-1.5 pr-3 shrink-0">
                <span className="text-xs text-muted-foreground hidden sm:inline">Delete {r.label}?</span>
                <button type="button" onClick={() => remove.mutate(r.id)} disabled={remove.isPending} data-testid="access-role-delete-yes"
                  className="px-4 rounded bg-destructive text-destructive-foreground text-xs font-medium min-h-[48px] disabled:opacity-50 touch-manipulation">
                  Delete
                </button>
                <button type="button" onClick={() => { setConfirmDelete(null); remove.reset() }}
                  className="px-4 rounded border text-xs min-h-[48px] touch-manipulation">
                  Keep
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => { remove.reset(); setConfirmDelete(r.id) }} aria-label={`Delete role ${r.label}`} data-testid="access-role-delete"
                className="mr-3 p-2 shrink-0 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 min-w-[48px] min-h-[48px] inline-flex items-center justify-center touch-manipulation">
                <Trash2 className="w-4 h-4" />
              </button>
            ))}
          </div>
        ))}
      </div>
      {remove.error && (
        <p className="text-xs text-destructive" data-testid="access-role-delete-error">{remove.error?.body?.error || remove.error.message}</p>
      )}
    </div>
  )
}

// ──────────────────────────────────────────────────────────
// Role editor: the role's details, then the permission matrix per module.
//
// Each card saves itself (design rule 5): Save details (Create role for a
// new one, which takes the permissions set so far) and Save permissions,
// which sends only the permissions, so neither card's unsaved edits are
// saved or lost by the other's Save. Back with anything unsaved asks first.
//
// `base` is the last saved copy of the role. It follows each save's reply
// and the roles list (['access-roles'], polled every few seconds for a while
// once Ask Pepper to help write it is pressed): Pepper's
// write_role_description saves on the server, and the list snapshot the
// editor opened with would otherwise go stale under it. A field the person
// hasn't changed here follows the newer copy; one they have keeps their
// words, and for the description a note offers the saved one.
// ──────────────────────────────────────────────────────────

const PEPPER_POLL_MS  = 4_000
const PEPPER_POLL_FOR = 20 * 60_000

// What decides whether the saved copy changed: the fields this editor shows.
const savedSig = r => sortedJson({
  label: r?.label ?? '', description: r?.description ?? '', is_active: r?.is_active ?? true,
  role_description: r?.role_description ?? null, permissions: r?.permissions ?? {},
})

function RoleEditor({ role, modules, onClose }) {
  const api = useApi()
  const qc  = useQueryClient()

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const isOwner = me?.role === 'owner' || me?.is_platform_admin
  const ask = useAsk()
  const canAsk = isOwner && !!ask?.canAskAi

  const [base, setBase]               = useState(role ?? null)
  const isNew = !base

  const [label, setLabel]             = useState(role?.label || '')
  const [key, setKey]                 = useState(role?.key   || '')
  const [description, setDescription] = useState(role?.description || '')
  const [roleDescription, setRoleDescription] = useState(role?.role_description ?? null)
  const [active, setActive]           = useState(role?.is_active ?? true)
  const [permissions, setPermissions] = useState(role?.permissions || {})
  const [detailsError, setDetailsError] = useState(null)
  const [permsError, setPermsError]     = useState(null)
  const [justSaved, setJustSaved]       = useState(null)   // 'details' | 'permissions'
  const [leaving, setLeaving]           = useState(null)   // 'top' | 'bottom': Back asked
  const [newerDescription, setNewerDescription] = useState(false)
  const [pepperAskedAt, setPepperAskedAt] = useState(null)

  // The values as they are now, for adopt(), which runs from a save's reply
  // and from an effect, after renders its closure may not have seen.
  const now = useRef(null)
  now.current = { base, label, description, active, roleDescription }

  // The roles list, the same query as the list behind this editor. It polls
  // only after the person asked Pepper to help write the description, and
  // stops after a while; otherwise it updates as any query does.
  const { data: roles } = useQuery({
    queryKey: ['access-roles'],
    queryFn:  () => api.get('/access/roles'),
    refetchInterval: () => (pepperAskedAt && Date.now() - pepperAskedAt < PEPPER_POLL_FOR ? PEPPER_POLL_MS : false),
  })
  const listed = base ? roles?.find(r => r.id === base.id) : null

  const setPerm = (modKey, level) => setPermissions(p => ({ ...p, [modKey]: level }))
  // Pepper reads the saved description, so suggesting waits for a Save.
  // Compared as stored (sameDoc): the editor's JSON carries attrs the saved
  // copy doesn't, and jsonb returns the keys in its own order.
  const descriptionSaved = sameDoc(roleDescription, base?.role_description)

  const detailsChanged = isNew
    ? !!(label.trim() || key.trim() || description.trim() || storedDoc(roleDescription))
    : label.trim() !== (base.label || '').trim()
      || description.trim() !== (base.description || '').trim()
      || active !== (base.is_active ?? true)
      || !descriptionSaved
  const permKeys = [...new Set([...Object.keys(permissions), ...Object.keys(base?.permissions || {})])]
  const permsChanged = permKeys.some(k => (permissions[k] ?? null) !== (base?.permissions?.[k] ?? null))
  const unsaved = detailsChanged || permsChanged
  // The menu and the search ask before they leave these; Back asks below, in its own words.
  useUnsavedWork(unsaved && !!isOwner)

  // A newer saved copy becomes the baseline. `sent` holds what a save from
  // here just sent: those fields take the reply's copy (the API cleans the
  // description) unless the person typed on while it saved. Any other field
  // follows the newer copy only when the person hasn't changed it here.
  function adopt(next, sent = {}) {
    const cur = now.current
    const was = cur.base ?? {}
    const has = f => Object.prototype.hasOwnProperty.call(sent, f)

    if (has('label') ? cur.label.trim() === sent.label : cur.label.trim() === (was.label || '').trim()) setLabel(next.label || '')
    if (has('description')
      ? (cur.description.trim() || null) === sent.description
      : cur.description.trim() === (was.description || '').trim()) setDescription(next.description || '')
    if (has('is_active') ? cur.active === sent.is_active : cur.active === (was.is_active ?? true)) setActive(next.is_active ?? true)

    // Descriptions are compared as stored (sameDoc). A save from here sent
    // its own: the box follows the reply if it still holds what was sent; if
    // the person typed on meanwhile their words stay, and the note shows only
    // when the reply isn't what they sent (it never is someone else's then).
    const nextDoc = next.role_description ?? null
    const follows = has('role_description')
      ? sameDoc(cur.roleDescription, sent.role_description)
      : sameDoc(cur.roleDescription, was.role_description)
    if (follows) {
      // Only a different document goes into the box: the editor replaces its
      // content (and the cursor) whenever its value changes from outside.
      if (!sameDoc(cur.roleDescription, nextDoc)) setRoleDescription(nextDoc)
      setNewerDescription(false)
    } else if (!sameDoc(nextDoc, has('role_description') ? sent.role_description : was.role_description)) {
      setNewerDescription(true)
    }

    // A save's reply holds the stored map, which leaves out modules a
    // built-in role was never set for; the list sends each module's level.
    const nextPerms = { ...(was.permissions || {}), ...(next.permissions || {}) }
    setPermissions(p => {
      const out = { ...p }
      for (const k of new Set([...Object.keys(p), ...Object.keys(nextPerms)])) {
        const mine = p[k] ?? null
        const keep = has('permissions') ? mine !== (sent.permissions[k] ?? null) : mine !== (was.permissions?.[k] ?? null)
        if (keep) continue
        if (nextPerms[k] === undefined) delete out[k]
        else out[k] = nextPerms[k]
      }
      return out
    })
    setBase({ ...next, permissions: nextPerms })
  }

  // The roles list moved on (Pepper saved the description, or another tab
  // saved the role): take it, unless it is older than the copy held.
  useEffect(() => {
    const cur = now.current.base
    if (!listed || !cur || listed.id !== cur.id) return
    if (Date.parse(listed.updated_at) < Date.parse(cur.updated_at)) return
    if (savedSig(listed) === savedSig(cur)) return
    adopt(listed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed])

  function saved(row, sent, card) {
    adopt(row, sent)
    setJustSaved(card)
    setLeaving(null)
    qc.invalidateQueries({ queryKey: ['access-roles'] })
    qc.invalidateQueries({ queryKey: ['me'] })
  }

  // The details card: label, key (new role), description, role description,
  // active. Only what changed is sent; the role description only when it was
  // changed here, so one Pepper saved meanwhile stays.
  const saveDetails = useMutation({
    mutationFn: ({ id, body }) => id ? api.patch(`/access/roles/${id}`, body) : api.post('/access/roles', body),
    onSuccess: (row, { body }) => saved(row, body, 'details'),
    onError: (e) => setDetailsError(e?.body?.error || e.message),
  })
  function onSaveDetails() {
    setDetailsError(null)
    if (isNew) {
      return saveDetails.mutate({ body: {
        key: key.trim(), label: label.trim(), description: description.trim() || null,
        role_description: roleDescription, is_active: active, sort_order: 99, permissions,
      } })
    }
    const body = {}
    if (label.trim() !== (base.label || '').trim()) body.label = label.trim()
    if (description.trim() !== (base.description || '').trim()) body.description = description.trim() || null
    if (active !== (base.is_active ?? true)) body.is_active = active
    if (!descriptionSaved) body.role_description = roleDescription
    saveDetails.mutate({ id: base.id, body })
  }

  // The permissions card sends the permissions alone: unsaved details stay
  // in their card, neither saved nor lost.
  const savePerms = useMutation({
    mutationFn: ({ id, body }) => api.patch(`/access/roles/${id}`, body),
    onSuccess: (row, { body }) => saved(row, body, 'permissions'),
    onError: (e) => setPermsError(e?.body?.error || e.message),
  })
  function onSavePerms() {
    setPermsError(null)
    savePerms.mutate({ id: base.id, body: { permissions } })
  }

  function askToWrite() {
    const name = label.trim() || 'new'
    const draft = roleDescription ? richTextPlain(roleDescription).trim() : ''
    setPepperAskedAt(Date.now())
    ask.askPepper('Help me write the role description for the ' + name + ' role, like a job description: what they do day to day.'
      + (description.trim() ? ' In short: ' + description.trim().replace(/[.\s]+$/, '') + '.' : '')
      + (draft ? ' Here is what I have so far:\n\n' + draft : ' Ask me what they do.'))
  }
  function askToSuggest() {
    ask.askPepper('Suggest pages from the ' + base.label + ' role description to the people in that role.')
  }
  function showSavedDescription() {
    setRoleDescription(base?.role_description ?? null)
    setNewerDescription(false)
  }

  function back(where) {
    if (unsaved && isOwner) setLeaving(where)
    else onClose()
  }

  const unsavedWords = detailsChanged && permsChanged ? 'The role details and the permissions are not saved.'
    : detailsChanged ? 'The role details are not saved.' : 'The permissions are not saved.'
  const leaveConfirm = (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2" data-testid="access-role-leave">
      <p className="text-sm w-full">
        <span className="font-medium">Leave without saving?</span> {unsavedWords}
      </p>
      <button type="button" onClick={onClose} data-testid="access-role-leave-yes"
        className="px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium min-h-[48px] touch-manipulation">
        Leave
      </button>
      <button type="button" onClick={() => setLeaving(null)} data-testid="access-role-leave-no"
        className="px-4 rounded-md border bg-background text-sm font-medium min-h-[48px] touch-manipulation">
        Keep editing
      </button>
    </div>
  )

  // Under each card's Save: what state the card is in, in words.
  const detailsStatus = saveDetails.isPending ? 'Saving...'
    : isNew ? (!label.trim() || !key.trim() ? 'Add a label and a key first.' : 'Not created yet.')
    : !label.trim() ? 'Add a label first.'
    : detailsChanged ? 'Unsaved changes.'
    : justSaved === 'details' ? 'Saved.' : 'No changes to save.'
  const detailsCanSave = isNew ? !!(label.trim() && key.trim()) : !!label.trim() && detailsChanged
  const permsStatus = savePerms.isPending ? 'Saving...'
    : permsChanged ? 'Unsaved changes.'
    : justSaved === 'permissions' ? 'Saved.' : 'No changes to save.'

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => back('top')} data-testid="access-role-back"
          className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1 px-2 -ml-2 min-h-[48px] touch-manipulation">
          <X className="w-4 h-4" /> Back
        </button>
        {base?.is_builtin && (
          <span className="text-xs inline-flex items-center gap-1 rounded-full bg-blue-100 text-blue-700 px-2 py-1">
            <Lock className="w-3 h-3" /> Built-in role — permissions can be edited, key cannot
          </span>
        )}
      </div>
      {leaving === 'top' && leaveConfirm}

      <div className="border rounded-xl overflow-hidden bg-background" data-testid="access-role-details">
        <div className="px-5 py-3 section-head">
          <h2 className="text-sm font-semibold">{isNew ? 'New role' : `Edit: ${base.label}`}</h2>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="text-sm font-medium block mb-1">Label</label>
            <input value={label} onChange={e => setLabel(e.target.value)} disabled={!isOwner}
              placeholder="Manager" data-testid="access-role-label"
              className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50" />
          </div>
          {isNew && (
            <div>
              <label className="text-sm font-medium block mb-1">Key</label>
              <p className="text-xs text-muted-foreground mb-1">
                Lowercase identifier (a-z, 0-9, _, -). Cannot be changed later.
              </p>
              <input value={key} onChange={e => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                placeholder="manager" data-testid="access-role-key"
                className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary font-mono" />
            </div>
          )}
          <div>
            <label className="text-sm font-medium block mb-1">Description</label>
            <textarea value={description} onChange={e => setDescription(e.target.value)} disabled={!isOwner}
              rows={2} data-testid="access-role-short"
              className="w-full border rounded-md px-3 py-2 text-sm touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50" />
          </div>
          <div data-testid="access-role-description">
            <p className="text-sm font-medium mb-0.5">Role description</p>
            <p className="text-xs text-muted-foreground mb-1">
              Like a job description: what this role does day to day. {ASSISTANT_NAME} reads it to suggest pages to the people in this role.
            </p>
            {!isOwner && !roleDescription ? (
              <p className="text-sm text-muted-foreground italic border rounded-md px-3 py-2 bg-muted/20">No role description yet.</p>
            ) : (
              <RichTextJsonEditor value={roleDescription} onChange={setRoleDescription} readOnly={!isOwner}
                label="Role description" testId="access-role-description-editor"
                placeholder="For example: runs the pass at lunch, checks the fridges, orders from the suppliers on Mondays." />
            )}
            {isOwner && newerDescription && !descriptionSaved && (
              <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2" data-testid="access-role-newer">
                <p className="text-sm">
                  A newer role description was saved while you were editing, for example by {ASSISTANT_NAME}. Your words in the box are not saved.
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <button type="button" onClick={showSavedDescription} data-testid="access-role-newer-show"
                    className="px-4 rounded-md border bg-background text-sm font-medium min-h-[48px] touch-manipulation">
                    Show the saved description
                  </button>
                  <span className="text-xs text-muted-foreground">This replaces your unsaved words in the box.</span>
                </div>
              </div>
            )}
            {canAsk && (
              <div className="flex flex-wrap gap-2 mt-2">
                <button type="button" onClick={askToWrite} data-testid="access-role-ask-write"
                  className="inline-flex items-center gap-2 rounded-md border px-4 min-h-[48px] text-sm font-medium touch-manipulation hover:bg-accent">
                  <Sparkles className="w-4 h-4" /> Ask {ASSISTANT_NAME} to help write it
                </button>
                {!isNew && base.role_description && (
                  <button type="button" onClick={askToSuggest} disabled={!descriptionSaved} data-testid="access-role-ask-suggest"
                    className="inline-flex items-center gap-2 rounded-md border px-4 min-h-[48px] text-sm font-medium touch-manipulation hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed">
                    <Sparkles className="w-4 h-4" /> Ask {ASSISTANT_NAME} to suggest pages
                  </button>
                )}
              </div>
            )}
            {canAsk && !isNew && base.role_description && !descriptionSaved && (
              <p className="text-xs text-muted-foreground mt-1">Save first: {ASSISTANT_NAME} suggests pages from the saved description.</p>
            )}
          </div>
          {!isNew && (
            <label className="inline-flex items-center gap-2 text-sm min-h-[48px] touch-manipulation">
              <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} disabled={!isOwner}
                data-testid="access-role-active" className="w-5 h-5" />
              Active
            </label>
          )}
        </div>
        {/* Each foot's Save and its words sit at the start: Pepper's drawer,
            open while the person writes the description, covers the right. */}
        {isOwner && (
          <div className="px-5 py-3 border-t flex flex-wrap items-center gap-3" data-testid="access-role-details-foot">
            <button type="button" onClick={onSaveDetails} data-testid="access-role-details-save"
              disabled={!detailsCanSave || saveDetails.isPending}
              className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-5 min-h-[48px] inline-flex items-center gap-2 touch-manipulation disabled:opacity-50 disabled:cursor-not-allowed">
              {saveDetails.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isNew ? 'Create role' : 'Save details'}
            </button>
            <p className={cn('text-xs', detailsChanged && !isNew ? 'text-amber-700 font-medium' : 'text-muted-foreground')}
              data-testid="access-role-details-status" aria-live="polite">
              {detailsStatus}
            </p>
            {detailsError && <p className="text-xs text-destructive w-full" data-testid="access-role-details-error">{detailsError}</p>}
          </div>
        )}
      </div>

      {/* Permission matrix */}
      <div className="border rounded-xl overflow-hidden bg-background" data-testid="access-role-permissions">
        <div className="px-5 py-3 section-head">
          <h2 className="text-sm font-semibold">Permissions</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Module-level access. <span className="font-mono">none</span> = hidden, <span className="font-mono">view</span> = read-only,
            <span className="font-mono"> manage</span> = full edit. Some modules also offer <span className="font-mono">use</span>:
            the everyday work without the setup. Each of those rows says what Use allows.
          </p>
        </div>
        <div className="divide-y">
          {modules.map(m => (
            <div key={m.key} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">{m.label}</p>
                  {!m.is_enabled && (
                    <span className="text-[10px] rounded-full bg-gray-200 text-gray-600 px-1.5 py-0.5">disabled at tenant</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{m.description}</p>
                {m.use && (
                  <p className="text-xs text-sky-800 mt-0.5" data-testid="access-use-hint">Use: {m.use}</p>
                )}
              </div>
              <div className="flex items-center gap-1 rounded-md border p-0.5 shrink-0 self-start sm:self-auto" data-testid="access-levels" data-module={m.key}>
                {(m.levels ?? LEVELS).map(lvl => (
                  <button key={lvl} data-level={lvl} aria-pressed={permissions[m.key] === lvl}
                    onClick={() => isOwner && setPerm(m.key, lvl)}
                    disabled={!isOwner}
                    className={cn(
                      'px-3 py-1.5 text-xs font-medium rounded capitalize touch-manipulation min-h-[32px] disabled:cursor-not-allowed',
                      permissions[m.key] === lvl
                        ? LEVEL_COLOURS[lvl]
                        : 'text-muted-foreground hover:bg-accent',
                    )}>
                    {lvl}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        {isOwner && (
          <div className="px-5 py-3 border-t flex flex-wrap items-center gap-3" data-testid="access-role-perms-foot">
            {isNew ? (
              <p className="text-xs text-muted-foreground">These are saved with the role when you press Create role, above.</p>
            ) : (
              <>
                <button type="button" onClick={onSavePerms} data-testid="access-role-perms-save"
                  disabled={!permsChanged || savePerms.isPending}
                  className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-5 min-h-[48px] inline-flex items-center gap-2 touch-manipulation disabled:opacity-50 disabled:cursor-not-allowed">
                  {savePerms.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save permissions
                </button>
                <p className={cn('text-xs', permsChanged ? 'text-amber-700 font-medium' : 'text-muted-foreground')}
                  data-testid="access-role-perms-status" aria-live="polite">
                  {permsStatus}
                </p>
                {permsError && <p className="text-xs text-destructive w-full" data-testid="access-role-perms-error">{permsError}</p>}
              </>
            )}
          </div>
        )}
      </div>

      {leaving === 'bottom' && leaveConfirm}
      <div className="flex gap-2 pb-6">
        <button type="button" onClick={() => back('bottom')} data-testid="access-role-back-bottom"
          className="text-sm font-medium rounded-md border bg-background px-4 min-h-[48px] touch-manipulation">
          Back to roles
        </button>
      </div>
    </div>
  )
}
