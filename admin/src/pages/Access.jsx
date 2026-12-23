// src/pages/Access.jsx
//
// Roles and access (/access): the roles with what each can see and change, and
// the areas switched on or off for the whole group (?tab=areas). Everyone with
// View reads it; only an owner changes anything (the API holds to it). The
// words are components/team/accessWords.js, lib/roleSummary.js and
// lib/accessAsks.js.
//
// A role's description (migration 349): rich text, like a job description,
// kept as TipTap's JSON (RichTextJsonEditor) and saved with the details
// card's own Save (Save details). Two buttons hand over to Pepper (askPepper() from AppShell's ask
// context): help write it, and suggest pages from it to the people in the
// role (a saved description).

import { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Loader2, Plus, Search, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { switchAsk } from '@/lib/accessAsks'
import { roleSummary } from '@/lib/roleSummary'
import { RichTextJsonEditor } from '@/components/RichTextEditor'
import { useAsk } from '@/components/layout/AskBar'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { inRole } from '@/components/InRole'
import { accessSentence, byArea, keyFor, nameTaken, LEVEL_WORDS } from '@/components/team/accessWords'
import {
  Ask, Btn, Check, Chip, ConfirmDelete, ErrorNote, Field, Note, PageHeader, SaveRow, Section, Segmented, Switch, Tabs, ViewOnly, inputCls,
} from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { cleanRichText, richTextPlain } from '@shared/emailRichText.js'

// Every area offers none / view / manage; a few (checklists, food safety, the
// H&S action log) also offer use: the everyday work without the setup.
// GET /access/modules sends each one's own `levels`.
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

const useAccess = () => {
  const api = useApi()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const isOwner = me?.role === 'owner' || !!me?.is_platform_admin
  const groups = useQuery({ queryKey: ['access-module-groups'], queryFn: () => api.get('/access/module-groups') })
  const modules = useQuery({ queryKey: ['access-modules'], queryFn: () => api.get('/access/modules') })
  const roles = useQuery({ queryKey: ['access-roles'], queryFn: () => api.get('/access/roles') })
  return { me, isOwner, groups, modules, roles }
}

function Access() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'areas' ? 'areas' : 'roles'
  const [editing, setEditing] = useState(null)   // a role | 'new'
  const { me, isOwner, groups, modules, roles } = useAccess()
  const error = groups.error || modules.error || roles.error
  const ready = groups.data && modules.data && roles.data

  if (editing && ready) return <RoleEditor role={editing === 'new' ? null : editing} modules={modules.data} groups={groups.data} onClose={() => setEditing(null)} />
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Roles and access" says={ready ? accessSentence(roles.data, groups.data) : ' '}>
        {me && <ViewOnly perm={{ loaded: true, canManage: isOwner }} />}
        {isOwner && ready && tab === 'roles' && <Btn kind="main" onClick={() => setEditing('new')} data-testid="access-role-new"><Plus className="w-4 h-4" /> New role</Btn>}
      </PageHeader>
      <div className="px-4 sm:px-6 pb-3 shrink-0">
        <Tabs value={tab} onChange={k => setParams(k === 'areas' ? { tab: 'areas' } : {}, { replace: true })} tabs={[{ key: 'roles', label: 'Roles' }, { key: 'areas', label: 'Areas on or off' }]} />
      </div>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <ErrorNote error={error} />
          {!ready && !error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {ready && tab === 'areas' && <Areas groups={groups.data} modules={modules.data} isOwner={isOwner} />}
          {ready && tab === 'roles' && <Roles roles={roles.data} modules={modules.data} isOwner={isOwner} onOpen={setEditing} />}
        </div>
      </div>
    </div>
  )
}

export default inRole('team', 'Roles and access', Access, { owners: true })

// ── Areas on or off: one switch for each, for everyone ──────────
// Bookings, its venues, tables, hours and rules go together under one switch
// because they work as one. Switching an area off asks first, in its row
// (switchAsk()); switching one on is a single tap.
function Areas({ groups, modules, isOwner }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)   // the area whose question is open
  const flip = useMutation({
    mutationFn: ({ key, is_enabled }) => api.patch(`/access/module-groups/${key}`, { is_enabled }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['access-module-groups'] })
      qc.invalidateQueries({ queryKey: ['access-modules'] })
      qc.invalidateQueries({ queryKey: ['me'] })   // the menu follows
      setAsking(null)
    },
  })
  const tap = (g, on) => {
    flip.reset()
    if (switchAsk(g, on)) return setAsking(g.key)
    setAsking(null)
    flip.mutate({ key: g.key, is_enabled: on })
  }
  const always = byArea(modules, groups).find(g => g.key === 'always')?.modules ?? []
  return (
    <>
      <p className="text-sm text-muted-foreground" data-testid="access-switches-intro">
        For everyone, owners included. An area that is off leaves the menu, and nobody can change anything in it.
        Nothing is deleted: switch it back on and it is all there.{!isOwner && ' Only an owner can change these.'}
      </p>
      <div className="rounded-xl border divide-y overflow-hidden">
        {groups.map(g => {
          const ask = asking === g.key ? switchAsk(g, false) : null
          return (
            <div key={g.key} className="px-4 py-3 bg-background space-y-3" data-testid="access-area" data-area={g.key}>
              <div className="flex items-center gap-4">
                <div className="flex-1 min-w-0">
                  <h2 className="text-base font-semibold">{g.label}</h2>
                  <p className="text-sm text-muted-foreground">{g.description}</p>
                </div>
                <Switch words checked={g.is_enabled} label={g.label} disabled={!isOwner || flip.isPending} onChange={on => tap(g, on)} />
              </div>
              {ask && <Ask title={ask.question} text={ask.detail} yes={ask.yes} no={ask.no} busy={flip.isPending} error={flip.error} testid="access-switch"
                onYes={() => flip.mutate({ key: g.key, is_enabled: false })} onNo={() => { flip.reset(); setAsking(null) }} />}
              {!ask && flip.error && flip.variables?.key === g.key && <ErrorNote error={flip.error} />}
            </div>
          )
        })}
      </div>
      {always.length > 0 && <p className="text-sm text-muted-foreground">Always on: {always.map(m => m.label).join(', ')}. Who sees them is set in each role.</p>}
    </>
  )
}

// ── Roles ───────────────────────────────────────────────────────
function Roles({ roles, modules, isOwner, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: id => api.delete(`/access/roles/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['access-roles'] }),
  })
  return (
    <>
      <ErrorNote error={remove.error} />
      <div className="rounded-xl border divide-y overflow-hidden">
        {roles.map(r => (
          <div key={r.id} className="flex items-center gap-1 pr-2 bg-background" data-testid="access-role-row" data-role-id={r.id}>
            {/* kit-ok: a whole row that opens */}
            <button type="button" onClick={() => onOpen(r)} className="flex-1 min-w-0 flex items-center gap-3 px-4 py-3 min-h-[72px] text-left hover:bg-muted touch-manipulation">
              <span className="flex-1 min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-base font-semibold"><span className="break-words min-w-0">{r.label}</span>
                  {!r.is_builtin && <Chip>Your own</Chip>}{!r.is_active && <Chip tone="due">Not in use</Chip>}{r.role_description && <Chip tone="info" testid="access-role-described">Has a description</Chip>}</span>
                {r.description && <span className="block text-sm break-words">{r.description}</span>}
                <span className="block text-sm text-muted-foreground">{roleSummary(r, modules)}</span>
              </span>
              <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
            </button>
            {isOwner && !r.is_builtin && <ConfirmDelete big label={'Delete ' + r.label} confirmLabel="Yes, delete it" disabled={remove.isPending} onConfirm={() => remove.mutate(r.id)} />}
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Owner, Admin, Operator and Viewer are here from the start. {isOwner ? 'Change what they can do, or make a role of your own, such as Host.' : 'An owner changes them.'}</p>
    </>
  )
}

// ── One role: its details, then what it can see and change ──────
//
// Each part saves itself (design rule 5): the details (Add the role for a new
// one, which takes the access set so far) and the access, which sends only
// the permissions, so neither part's unsaved edits are saved or lost by the
// other's Save. Leaving with anything unsaved asks first.
//
// `base` is the last saved copy of the role. It follows each save's reply
// and the roles list (['access-roles'], polled every few seconds for a while
// once Ask Pepper to help write it is pressed): Pepper's
// write_role_description saves on the server, and the list snapshot the
// editor opened with would otherwise go stale under it. A field the person
// hasn't changed here follows the newer copy; one they have keeps their
// words, and for the description a note offers the saved one.

const PEPPER_POLL_MS  = 4_000
const PEPPER_POLL_FOR = 20 * 60_000

// What decides whether the saved copy changed: the fields this editor shows.
const savedSig = r => sortedJson({
  label: r?.label ?? '', description: r?.description ?? '', is_active: r?.is_active ?? true,
  role_description: r?.role_description ?? null, permissions: r?.permissions ?? {},
})

function RoleEditor({ role, modules, groups, onClose }) {
  const api = useApi()
  const qc  = useQueryClient()

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const isOwner = me?.role === 'owner' || me?.is_platform_admin
  const ask = useAsk()
  const canAsk = isOwner && !!ask?.canAskAi
  const leave = useLeaveQuestion()
  const [find, setFind] = useState('')

  const [base, setBase]               = useState(role ?? null)
  const isNew = !base

  const [label, setLabel]             = useState(role?.label || '')
  const [description, setDescription] = useState(role?.description || '')
  const [roleDescription, setRoleDescription] = useState(role?.role_description ?? null)
  const [active, setActive]           = useState(role?.is_active ?? true)
  const [permissions, setPermissions] = useState(role?.permissions || {})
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
  const clash = isNew && label.trim() && nameTaken(label, roles ?? []) ? 'There is a role with that name already.' : null

  // Owners always manage Logins (the API holds to it): the one right that puts every other back.
  const stays = key => key === 'team' && !!base?.is_builtin && base.key === 'owner'
  const setPerm = (modKey, level) => setPermissions(p => ({ ...p, [modKey]: level }))
  // Pepper reads the saved description, so suggesting waits for a Save.
  // Compared as stored (sameDoc): the editor's JSON carries attrs the saved
  // copy doesn't, and jsonb returns the keys in its own order.
  const descriptionSaved = sameDoc(roleDescription, base?.role_description)

  const detailsChanged = isNew
    ? !!(label.trim() || description.trim() || storedDoc(roleDescription) || Object.values(permissions).some(l => l && l !== 'none'))
    : label.trim() !== (base.label || '').trim()
      || description.trim() !== (base.description || '').trim()
      || active !== (base.is_active ?? true)
      || !descriptionSaved
  const permKeys = [...new Set([...Object.keys(permissions), ...Object.keys(base?.permissions || {})])]
  const permsChanged = permKeys.some(k => (permissions[k] ?? null) !== (base?.permissions?.[k] ?? null))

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

  function saved(row, sent) {
    adopt(row, sent)
    qc.invalidateQueries({ queryKey: ['access-roles'] })
    qc.invalidateQueries({ queryKey: ['me'] })
  }

  // The details: name (a new role's key comes from it), description, role description,
  // active. Only what changed is sent; the role description only when it was
  // changed here, so one Pepper saved meanwhile stays.
  const saveDetails = useMutation({
    mutationFn: ({ id, body }) => id ? api.patch(`/access/roles/${id}`, body) : api.post('/access/roles', body),
    onSuccess: (row, { body }) => saved(row, body),
  })
  function onSaveDetails() {
    if (isNew) {
      return saveDetails.mutate({ body: {
        key: keyFor(label, roles ?? []), label: label.trim(), description: description.trim() || null,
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

  // The access sends the permissions alone: unsaved details stay
  // in their card, neither saved nor lost.
  const savePerms = useMutation({
    mutationFn: ({ id, body }) => api.patch(`/access/roles/${id}`, body),
    onSuccess: (row, { body }) => saved(row, body),
  })
  function onSavePerms() {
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

  const q = find.trim().toLowerCase()
  const areas = byArea(modules, groups)
    .map(g => ({ ...g, modules: g.modules.filter(m => !q || (g.label + ' ' + m.label + ' ' + (m.description || '') + ' ' + (m.use || '')).toLowerCase().includes(q)) }))
    .filter(g => g.modules.length)

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title={isNew ? 'New role' : base.label} says={isNew ? 'Name it, then say what it can see and change.' : roleSummary({ ...base, permissions }, modules)}>
        {me && <ViewOnly perm={{ loaded: true, canManage: isOwner }} />}
        <Btn onClick={() => leave(onClose)} data-testid="access-role-back"><ChevronLeft className="w-4 h-4" /> All roles</Btn>
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-6">
          <Section testid="access-role-details">
            <Field label="Name"><input value={label} onChange={e => setLabel(e.target.value)} disabled={!isOwner} maxLength={60} placeholder="e.g. Host" autoFocus={isNew} data-testid="access-role-label" className={inputCls} /></Field>
            <Field label="In a line" hint="Shown in the list of roles.">
              <input value={description} onChange={e => setDescription(e.target.value)} disabled={!isOwner} maxLength={500} placeholder="e.g. Greets guests and runs the book" data-testid="access-role-short" className={inputCls} />
            </Field>
            <div data-testid="access-role-description" className="space-y-2">
              <div>
                <p className="text-sm font-medium">What they do day to day</p>
                <p className="text-sm text-muted-foreground">Like a job description. {ASSISTANT_NAME} reads it to suggest pages to the people in this role.</p>
              </div>
              {!isOwner && !roleDescription ? <p className="text-sm text-muted-foreground">Nothing written yet.</p> : (
                <RichTextJsonEditor value={roleDescription} onChange={setRoleDescription} readOnly={!isOwner}
                  label="Role description" testId="access-role-description-editor"
                  placeholder="For example: runs the pass at lunch, checks the fridges, orders from the suppliers on Mondays." />
              )}
              {isOwner && newerDescription && !descriptionSaved && (
                <Note testid="access-role-newer">
                  <span className="block">A newer one was saved while you were writing, for example by {ASSISTANT_NAME}. Your words here aren&apos;t saved.</span>
                  <Btn className="mt-2 text-foreground" onClick={showSavedDescription} data-testid="access-role-newer-show">Use the saved one in place of mine</Btn>
                </Note>
              )}
              {canAsk && (
                <div className="flex flex-wrap gap-2">
                  <Btn onClick={askToWrite} data-testid="access-role-ask-write"><Sparkles className="w-4 h-4" /> Ask {ASSISTANT_NAME} to help write it</Btn>
                  {!isNew && base.role_description && <Btn onClick={askToSuggest} disabled={!descriptionSaved} data-testid="access-role-ask-suggest"><Sparkles className="w-4 h-4" /> Ask {ASSISTANT_NAME} to suggest pages</Btn>}
                </div>
              )}
              {canAsk && !isNew && base.role_description && !descriptionSaved && <p className="text-sm text-muted-foreground">Save first: {ASSISTANT_NAME} suggests pages from the saved one.</p>}
            </div>
            {!isNew && <Check checked={active} onChange={setActive} disabled={!isOwner} label="In use" hint="Offered when you invite someone or change a role." testid="access-role-active" />}
            {isOwner && (
              <SaveRow dirty={detailsChanged} mutation={saveDetails} onSave={onSaveDetails} label={isNew ? 'Add the role' : 'Save the details'} disabled={!label.trim() || !!clash} testid="access-role-details-foot"
                refused={detailsChanged && (!label.trim() || clash) ? <span className="text-amber-800">{clash || 'Give the role a name.'}</span> : null} />
            )}
          </Section>

          <div className="space-y-4" data-testid="access-role-permissions">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 basis-72">
                <h2 className="text-lg font-extrabold">What it can see and change</h2>
                <p className="text-sm text-muted-foreground">View: look, change nothing. Use: the everyday work, where it is offered. Manage: all of it, the setup too.</p>
              </div>
              <label className="relative w-full sm:w-64">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input value={find} onChange={e => setFind(e.target.value)} placeholder="Find a page" aria-label="Find a page" className={cn(inputCls, 'pl-9')} />
              </label>
            </div>
            {areas.map(g => (
              <Section key={g.key} title={g.label} hint={g.off ? 'Switched off for everyone, so nobody sees these now.' : null} bodyClass="p-0">
                <div className="divide-y bg-background">
                  {g.modules.map(m => (
                    <div key={m.key} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="flex-1 basis-60 min-w-0">
                        <p className="text-sm font-semibold">{m.label}</p>
                        <p className="text-sm text-muted-foreground">{m.description}</p>
                        {m.use && <p className="text-sm text-muted-foreground" data-testid="access-use-hint">Use: {m.use}</p>}
                        {stays(m.key) && <p className="text-sm font-medium" data-testid="access-stays">Owners always manage this, so there is always someone who can change a role.</p>}
                      </div>
                      <div data-testid="access-levels" data-module={m.key}>
                        <Segmented value={permissions[m.key] ?? 'none'} disabled={!isOwner || (stays(m.key) && permissions[m.key] === 'manage')} label={m.label} onChange={lvl => setPerm(m.key, lvl)}
                          options={(m.levels ?? LEVELS).map(lvl => ({ value: lvl, label: LEVEL_WORDS[lvl] || lvl }))} />
                      </div>
                    </div>
                  ))}
                </div>
              </Section>
            ))}
            {!areas.length && <p className="text-sm text-muted-foreground">No page matches that.</p>}
            {isOwner && (isNew
              ? <p className="text-sm text-muted-foreground">These are saved with the role: tap Add the role, above.</p>
              : <div className="sticky -bottom-10 bg-background pt-3 pb-4 border-t"><SaveRow dirty={permsChanged} mutation={savePerms} onSave={onSavePerms} label="Save what it can do" testid="access-role-perms-foot" /></div>)}
          </div>
        </div>
      </div>
    </div>
  )
}
