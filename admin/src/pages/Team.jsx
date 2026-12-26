// src/pages/Team.jsx
//
// Logins (/team): who can sign in, and what as. Owners and admins see it;
// only an owner invites, changes a role, stops a login or deletes one, each
// in the person's own window. Another role, Deactivate and Delete ask first
// (lib/accessAsks.js); what a role can do is worked out from its real
// permissions (lib/roleSummary.js), the ones Roles and access shows, never
// written here. The page's own words are components/team/loginWords.js.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check as Tick, ChevronRight, Copy, KeyRound, Loader2, MailCheck, UserMinus, UserPlus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { roleAsk, deactivateAsk, deleteLoginAsk } from '@/lib/accessAsks'
import { roleByValue, roleSummary } from '@/lib/roleSummary'
import { inRole } from '@/components/InRole'
import { isWaiting, lastWords, loginsSentence, venueWords } from '@/components/team/loginWords'
import {
  Ask, Btn, Check, Chip, ErrorNote, Field, Modal, Note, PageHeader, Pick, SaveRow, Section, Segmented, ViewOnly, inputCls,
} from '@/components/kit'

const nameOf = m => m.full_name || m.email

// Owners and admins always have every venue (docs/VENUE_ACCESS.md).
const canLimit = role => role !== 'owner' && role !== 'admin'
const sameList = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every(id => b.includes(id)))

const STOCK_LEVELS = [
  { value: '', label: 'Stock: as their role' }, { value: 'view', label: 'Stock: look only' },
  { value: 'use', label: 'Stock: count and log' }, { value: 'manage', label: 'Stock: everything' },
]
const sameStock = (a, b, ids) => (ids || []).every(id => (a[id] || '') === (b[id] || ''))

/** Which venues: every one (null), or the ones ticked, each with the most they have on Stock there (when `stock` is given). */
function VenuesPick({ venues, value, onChange, stock, onStock }) {
  return (
    <div data-testid="team-venues">
      <Segmented value={value === null ? 'every' : value === undefined ? '' : 'some'} label="Which venues"
        onChange={v => onChange(v === 'every' ? null : value || [])}
        options={[{ value: 'every', label: 'Every venue', testid: 'team-venues-every' }, { value: 'some', label: 'Only some', testid: 'team-venues-some' }]} />
      {Array.isArray(value) && (
        <div className="mt-2 space-y-1.5">
          {venues.map(v => (
            <div key={v.id} className="flex flex-wrap items-center gap-x-3">
              <Check className="flex-1 basis-40" label={v.name} checked={value.includes(v.id)} testid="team-venue"
                onChange={on => onChange(on ? [...value, v.id] : value.filter(id => id !== v.id))} />
              {stock && value.includes(v.id) && (
                <Pick value={stock[v.id] || ''} label={'Stock at ' + v.name} data-testid="team-venue-stock" options={STOCK_LEVELS}
                  onChange={level => onStock({ ...stock, [v.id]: level || null })} />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Team() {
  const api = useApi()
  const qc = useQueryClient()
  const [inviting, setInviting] = useState(false)
  const [openId, setOpenId] = useState(null)
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isOwner = me?.role === 'owner' || !!me?.is_platform_admin
  // Held to the Owner and Admin roles by the API itself, whatever a role of the group's own says.
  const canSee = isOwner || me?.role === 'admin'
  const team = useQuery({ queryKey: ['team'], queryFn: () => api.get('/team'), enabled: canSee })
  const { data: teamRoles = [] } = useQuery({ queryKey: ['team-roles'], queryFn: () => api.get('/team/roles') })
  // Each role with its permissions, and the areas they are about: what Roles and access shows.
  const { data: accessRoles } = useQuery({ queryKey: ['access-roles'], queryFn: () => api.get('/access/roles') })
  const { data: modules } = useQuery({ queryKey: ['access-modules'], queryFn: () => api.get('/access/modules') })
  const roles = teamRoles.map(r => ({ ...roleByValue(accessRoles, r.value), ...r }))
  const { data: mail } = useQuery({ queryKey: ['team-auth0-status'], queryFn: () => api.get('/team/auth0-status'), staleTime: 300_000 })
  const back = useMutation({
    mutationFn: id => api.patch(`/team/${id}`, { is_active: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })

  const venueList = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues'), enabled: isOwner })
  const venues = venueList.data ?? []

  const mailed = mail?.invitations_ready !== false, noSignIn = mail?.group_ready === false
  const members = team.data ?? []
  const active = members.filter(m => m.is_active), off = members.filter(m => !m.is_active)
  const open = active.find(m => m.id === openId)
  const roleLabel = m => m.custom_role_name ?? roles.find(r => r.value === m.role)?.label ?? m.role

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Logins" says={team.data ? loginsSentence(members, mailed) : ' '}>
        {me && <ViewOnly perm={{ loaded: true, canView: true, canManage: isOwner }} />}
        {isOwner && <Btn kind="main" disabled={noSignIn || !venueList.data} onClick={() => setInviting(true)} data-testid="team-invite"><UserPlus className="w-4 h-4" /> Invite someone</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-6">
          <ErrorNote error={team.error || back.error || venueList.error} />
          {me && !canSee && <Note tone="info" testid="team-not-yours">Only owners and admins can see the logins.</Note>}
          {isOwner && noSignIn && (
            <Note testid="team-no-sign-in">Nobody can be added yet: your group&apos;s sign-in isn&apos;t set up. Ask Macaroonie support.</Note>
          )}
          {isOwner && !noSignIn && !mailed && (
            <Note testid="team-no-mail">
              Invitations can&apos;t be emailed yet: that isn&apos;t set up for your account. Someone you invite is added here, but gets no email.
              {me?.is_platform_admin && ' On the server it needs AUTH0_MGMT_CLIENT_ID, AUTH0_MGMT_CLIENT_SECRET and AUTH0_INVITE_CLIENT_ID.'}
            </Note>
          )}
          {team.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {active.length > 0 && (
            <div className="rounded-xl border divide-y overflow-hidden">
              {active.map(m => {
                const self = m.auth0_user_id && m.auth0_user_id === me?.auth0_sub
                const words = (
                  <>
                    <span className="flex-1 min-w-0">
                      <span className="block text-base font-semibold break-words">{nameOf(m)}{self && <span className="font-normal text-muted-foreground"> (you)</span>}</span>
                      <span className="block text-sm text-muted-foreground break-words">{m.full_name ? m.email + '. ' : ''}{lastWords(m, mailed)}.</span>
                      {m.venues_limited && canLimit(m.role) && <span className="block text-sm break-words" data-testid="team-member-venues">{venueWords(m, venues)}</span>}
                    </span>
                    <Chip tone={isWaiting(m) ? 'due' : 'plain'} testid="team-role">{roleLabel(m)}</Chip>
                  </>
                )
                const cls = 'w-full flex items-center gap-3 px-4 py-3 min-h-[68px] text-left bg-background'
                if (!isOwner || self) return <div key={m.id} className={cls} data-testid="team-member" data-email={m.email}>{words}</div>
                return (
                  // kit-ok: a whole row that opens
                  <button key={m.id} type="button" onClick={() => setOpenId(m.id)} className={cls + ' hover:bg-muted touch-manipulation'} data-testid="team-member" data-email={m.email}>
                    {words}<ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          )}
          {off.length > 0 && (
            <Section title="Can't sign in" hint="Their login was stopped. What they did is kept." bodyClass="p-0">
              <div className="divide-y bg-background">
                {off.map(m => (
                  <div key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-2" data-testid="team-off" data-email={m.email}>
                    <span className="flex-1 basis-48 min-w-0"><span className="block text-sm font-semibold break-words">{nameOf(m)}</span><span className="block text-sm text-muted-foreground break-words">{m.full_name ? m.email : roleLabel(m)}</span></span>
                    {isOwner && <Btn busy={back.isPending && back.variables === m.id} onClick={() => back.mutate(m.id)}>Let them back in</Btn>}
                  </div>
                ))}
              </div>
            </Section>
          )}
          {roles.length > 0 && modules && (
            <Section title="What each role can do" hint="Worked out from Roles and access, where an owner changes it.">
              <dl className="space-y-3">
                {roles.map(r => (
                  <div key={r.value} className="sm:flex gap-4">
                    <dt className="sm:w-40 shrink-0 text-sm font-semibold">{r.label}</dt>
                    <dd className="text-sm text-muted-foreground" data-testid="team-role-summary">{roleSummary(r, modules)}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}
        </div>
      </div>
      {inviting && <InviteWindow venues={venues} roles={roles} modules={modules} canMail={!!mail?.invitations_ready} onClose={() => setInviting(false)} />}
      {open && <PersonWindow key={open.id} venues={venues} member={open} roles={roles} modules={modules} groupName={me?.current_tenant?.name} canMail={!!mail?.invitations_ready} onClose={() => setOpenId(null)} />}
    </div>
  )
}

/** One person's login: their role, their venues, a new password or invitation, stopping it, deleting it. */
function PersonWindow({ member: m, venues, roles, modules, groupName, canMail, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const name = nameOf(m), waiting = isWaiting(m)
  const roleNow = m.custom_role_id ?? m.role
  const roleOf = v => roles.find(r => r.value === v)
  // What is being asked: { role } | 'stop' | 'delete'. The list keeps showing
  // the role they have until it is changed.
  const [asking, setAsking] = useState(null)
  const [copied, setCopied] = useState(false)
  const act = useMutation({
    mutationFn: ({ go }) => go(),
    onSuccess: () => setAsking(null),
    onSettled: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })
  // Their venues, saved on their own: null for every venue.
  const kept = m.venues_limited ? m.venue_ids : null
  const [list, setList] = useState(kept)
  const [stock, setStock] = useState(m.stock || {})
  const saveVenues = useMutation({
    mutationFn: venue_ids => api.put(`/team/${m.id}/venues`, { venue_ids, stock: venue_ids ? Object.fromEntries(venue_ids.map(id => [id, stock[id] || null])) : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })
  // Compared with what was saved last, so it reads as saved before the list is read again.
  const base = saveVenues.isSuccess ? saveVenues.data.venues_limited ? saveVenues.data.venue_ids : null : kept
  const listChanged = !sameList(list, base) || !sameStock(stock, saveVenues.isSuccess ? saveVenues.data.stock : m.stock || {}, list)
  // Given to mutate(): only while this window is still open, never the next person's.
  const closes = { onSuccess: () => onClose() }
  const done = act.isSuccess && !asking ? act.variables.done : null
  const link = done === 'invited' ? act.data?.invitation?.url : null
  const ask = v => { act.reset(); setAsking(v) }
  const change = asking?.role ? roleAsk({ name, from: roleOf(roleNow), to: roleOf(asking.role), modules }) : null
  const stop = deactivateAsk({ name, group: groupName }), gone = deleteLoginAsk({ name })
  return (
    <Modal title={name} onClose={onClose} dirty={listChanged} testid="team-person" footer={<Btn onClick={onClose}>Close</Btn>}>
      <p className="text-sm text-muted-foreground">{m.full_name ? m.email + '. ' : ''}{lastWords(m, canMail)}.</p>
      <Field label="Role" hint={roleSummary(roleOf(roleNow), modules)}>
        <Pick value={roleNow} label={'Role of ' + name} className="w-full" onChange={role => ask({ role })} options={roles.filter(r => r.is_active || r.value === roleNow).map(r => ({ value: r.value, label: r.label }))} />
      </Field>
      {change && <Ask key={asking.role} title={change.question} text={change.detail} yes={change.yes} no={change.no} busy={act.isPending} error={act.error} testid="team-role-ask"
        onYes={() => act.mutate({ go: () => api.patch(`/team/${m.id}`, { role: asking.role }), done: 'role' })} onNo={() => ask(null)} />}
      {canLimit(m.role) ? (
        <Field group label="Venues" hint={list === null
          ? 'They see and work at every venue, new ones too.'
          : 'They see and work at the venues ticked, and no others. What every venue shares (menus, suppliers, recipes) they can look at but not change. Stock is never more than their role gives.'}>
          <VenuesPick venues={venues} value={list} onChange={setList} stock={stock} onStock={setStock} />
          <SaveRow dirty={listChanged} mine={!(saveVenues.isSuccess && listChanged)} mutation={saveVenues} testid="team-venues-save" label="Save venues"
            disabled={!!list && !list.length} refused={list && !list.length ? 'Tick at least one venue' : undefined} onSave={() => saveVenues.mutate(list)} />
        </Field>
      ) : <p className="text-sm text-muted-foreground" data-testid="team-venues-all">An owner or admin always has every venue.</p>}
      <div className="flex flex-wrap gap-2">
        {waiting && canMail && <Btn busy={act.isPending && act.variables?.done === 'invited'} onClick={() => { setAsking(null); act.mutate({ go: () => api.post(`/team/${m.id}/resend-invite`, {}), done: 'invited' }) }}><MailCheck className="w-4 h-4" /> Send the invitation again</Btn>}
        {!waiting && canMail && <Btn busy={act.isPending && act.variables?.done === 'password'} onClick={() => { setAsking(null); act.mutate({ go: () => api.post(`/team/${m.id}/reset-password`, {}), done: 'password' }) }}><KeyRound className="w-4 h-4" /> Email them a new password link</Btn>}
        {!waiting && asking !== 'stop' && <Btn onClick={() => ask('stop')} data-testid="team-stop"><UserMinus className="w-4 h-4" /> Stop them signing in</Btn>}
        {asking !== 'delete' && <Btn kind="quiet" onClick={() => ask('delete')} data-testid="team-delete">Delete this login</Btn>}
      </div>
      {asking === 'stop' && <Ask title={stop.question} text={stop.detail} yes={stop.yes} no={stop.no} busy={act.isPending} error={act.error} testid="team-deactivate-ask"
        onYes={() => act.mutate({ go: () => api.patch(`/team/${m.id}`, { is_active: false }) }, closes)} onNo={() => ask(null)} />}
      {asking === 'delete' && <Ask title={gone.question} text={gone.detail} yes={gone.yes} no={gone.no} busy={act.isPending} error={act.error} testid="team-delete-ask"
        onYes={() => act.mutate({ go: () => api.delete(`/team/${m.id}/permanent`) }, closes)} onNo={() => ask(null)} />}
      {!asking && <ErrorNote error={act.error} />}
      {done === 'role' && <Note tone="done">Their role is changed.</Note>}
      {done === 'password' && <Note tone="done">Sent to {m.email}.</Note>}
      {done === 'invited' && (
        <Note tone="done">
          <span className="block">The invitation is sent to {m.email}.</span>
          {link && (
            <span className="flex flex-wrap items-center gap-2 mt-2">
              <span className="flex-1 basis-60 min-w-0 truncate">{link}</span>
              <Btn className="text-foreground" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => {})}>{copied ? <Tick className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? 'Copied' : 'Copy the link'}</Btn>
            </span>
          )}
        </Note>
      )}
    </Modal>
  )
}

function InviteWindow({ venues, roles, modules, canMail, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState('operator')
  // Asked, never assumed: nothing is picked until they pick. One venue needs no question.
  const asks = canLimit(role) && venues.length > 1
  const [list, setList] = useState(undefined)
  const chosen = !asks || list === null || !!list?.length
  const invite = useMutation({
    mutationFn: () => api.post('/team/invite', { email: email.trim().toLowerCase(), full_name: name.trim() || undefined, role, venue_ids: asks ? list : null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })
  return (
    <Modal title="Invite someone" onClose={onClose} dirty={!!(email.trim() || name.trim())} testid="team-invite-window"
      footer={<>
        <Btn kind="main" busy={invite.isPending} disabled={!chosen || !/^\S+@\S+\.\S+$/.test(email.trim())} onClick={() => invite.mutate(undefined, { onSuccess: () => onClose() })}>{canMail ? 'Send the invitation' : 'Add them'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Their email">
        <input type="email" inputMode="email" value={email} autoFocus onChange={e => setEmail(e.target.value)} placeholder="name@restaurant.com" className={inputCls} />
      </Field>
      <Field label="Their name"><input value={name} onChange={e => setName(e.target.value)} className={inputCls} /></Field>
      <Field label="Role" hint={<span data-testid="team-invite-hint">{roleSummary(roles.find(r => r.value === role), modules)}</span>}>
        <Pick value={role} label="Role" className="w-full" onChange={setRole} options={roles.filter(r => r.is_active).map(r => ({ value: r.value, label: r.label }))} />
      </Field>
      {asks && (
        <Field group label="Venues" hint={list === undefined ? 'Pick which venues they see and work at.' : list === null ? 'They see and work at every venue, new ones too.' : 'They see and work at the venues ticked, and no others.'}>
          <VenuesPick venues={venues} value={list} onChange={setList} />
        </Field>
      )}
      {/* In a tab of its own: what is typed here stays. */}
      <Link to="/access" target="_blank" rel="noopener noreferrer" data-testid="team-invite-access-link" className="inline-flex items-center min-h-[48px] text-sm underline touch-manipulation">
        See everything each role can do, in Roles and access
      </Link>
      <ErrorNote error={invite.error} />
    </Modal>
  )
}

export default inRole('team', 'Logins', Team, { owners: true })
