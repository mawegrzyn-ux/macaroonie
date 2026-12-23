// src/pages/Team.jsx
//
// In-app team management — invite users, set roles, deactivate.
// RBAC: admin/owner can view; only owner can invite/edit/remove.
//
// Picking another role and Deactivate ask first, in the person's row
// (lib/accessAsks.js); what a role can do is worked out from its real
// permissions (lib/roleSummary.js), the ones Access shows, never written here.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  UserPlus, Loader2, X, Check, KeyRound, AlertTriangle,
  MailCheck, Copy, ExternalLink, Trash2,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { roleAsk, deactivateAsk } from '@/lib/accessAsks'
import { roleByValue, roleSummary } from '@/lib/roleSummary'

const ROLE_COLOURS = {
  owner:    'bg-purple-100 text-purple-700',
  admin:    'bg-blue-100 text-blue-700',
  operator: 'bg-emerald-100 text-emerald-700',
  viewer:   'bg-gray-100 text-gray-600',
}

export default function Team() {
  const api = useApi()
  const qc  = useQueryClient()
  const [inviting, setInviting] = useState(false)

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isOwner = me?.role === 'owner' || me?.is_platform_admin

  const { data: members = [], isLoading } = useQuery({
    queryKey: ['team'],
    queryFn:  () => api.get('/team'),
  })

  const { data: teamRoles = [] } = useQuery({
    queryKey: ['team-roles'],
    queryFn:  () => api.get('/team/roles'),
  })
  // Each role with its permissions, and the areas they are about: what Access shows.
  const { data: accessRoles } = useQuery({ queryKey: ['access-roles'], queryFn: () => api.get('/access/roles') })
  const { data: modules }     = useQuery({ queryKey: ['access-modules'], queryFn: () => api.get('/access/modules') })
  const roles = teamRoles.map(r => ({ ...roleByValue(accessRoles, r.value), ...r }))

  const { data: auth0Status } = useQuery({
    queryKey: ['team-auth0-status'],
    queryFn:  () => api.get('/team/auth0-status'),
    staleTime: 300_000,
  })

  const resetPassword = useMutation({
    mutationFn: (id) => api.post(`/team/${id}/reset-password`, {}),
  })

  const [inviteUrls, setInviteUrls] = useState({})  // userId → url

  const updateRole = useMutation({
    mutationFn: ({ id, role }) => api.patch(`/team/${id}`, { role }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })

  const toggleActive = useMutation({
    mutationFn: ({ id, is_active }) => api.patch(`/team/${id}`, { is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })

  const remove = useMutation({
    mutationFn: (id) => api.delete(`/team/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })

  const permanentDelete = useMutation({
    mutationFn: (id) => api.delete(`/team/${id}/permanent`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }),
  })

  const activeMembers   = members.filter(m => m.is_active)
  const inactiveMembers = members.filter(m => !m.is_active)

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-6 h-14 border-b shrink-0 bg-background">
        <div>
          <h1 className="font-semibold">Logins</h1>
          <p className="text-xs text-muted-foreground">{activeMembers.length} active member{activeMembers.length !== 1 ? 's' : ''}</p>
        </div>
        {isOwner && (
          <button onClick={() => setInviting(true)}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[44px] inline-flex items-center gap-2 touch-manipulation">
            <UserPlus className="w-4 h-4" /> Invite
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-6 space-y-6">
          {auth0Status && !auth0Status.invitations_ready && (
            <div className="border border-amber-300 bg-amber-50 rounded-xl px-5 py-3 text-sm text-amber-900 flex gap-3">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Auth0 invitations not configured</p>
                <p className="text-xs mt-1">Inviting a user will create a local row only — no email is sent. Set <code className="font-mono">AUTH0_MGMT_CLIENT_ID</code>, <code className="font-mono">AUTH0_MGMT_CLIENT_SECRET</code>, and <code className="font-mono">AUTH0_INVITE_CLIENT_ID</code> on the API to enable email invites and password resets.</p>
              </div>
            </div>
          )}

          {inviting && (
            <InviteCard roles={roles} modules={modules} onClose={() => setInviting(false)}
              onInvited={() => { setInviting(false); qc.invalidateQueries({ queryKey: ['team'] }) }} />
          )}

          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div className="border rounded-xl overflow-hidden bg-background">
                <div className="px-5 py-3 section-head">
                  <h2 className="text-sm font-semibold">Active members</h2>
                </div>
                <div className="divide-y">
                  {activeMembers.map(m => (
                    <MemberRow key={m.id} member={m} roles={roles} modules={modules} isOwner={isOwner}
                      currentSub={me?.auth0_sub}
                      groupName={me?.current_tenant?.name}
                      canResendInvite={!!auth0Status?.invitations_ready}
                      canResetPassword={!!auth0Status?.invitations_ready}
                      inviteUrl={inviteUrls[m.id]}
                      onResendInvite={() =>
                        api.post(`/team/${m.id}/resend-invite`, {})
                          .then(r => setInviteUrls(prev => ({ ...prev, [m.id]: r.invitation?.url })))
                          .catch(() => {})
                      }
                      onRoleChange={(role) => updateRole.mutateAsync({ id: m.id, role })}
                      onDeactivate={() => toggleActive.mutateAsync({ id: m.id, is_active: false })}
                      onPermanentDelete={() => permanentDelete.mutate(m.id)}
                      onResetPassword={() => resetPassword.mutate(m.id)}
                      resetPending={resetPassword.isPending && resetPassword.variables === m.id}
                      resetSuccess={resetPassword.isSuccess && resetPassword.variables === m.id}
                      onRemove={() => remove.mutate(m.id)} />
                  ))}
                  {activeMembers.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-6">No team members yet.</p>
                  )}
                </div>
              </div>

              {inactiveMembers.length > 0 && (
                <div className="border rounded-xl overflow-hidden bg-background">
                  <div className="px-5 py-3 section-head">
                    <h2 className="text-sm font-semibold text-muted-foreground">Deactivated</h2>
                  </div>
                  <div className="divide-y">
                    {inactiveMembers.map(m => (
                      <div key={m.id} className="flex items-center justify-between px-5 py-3 opacity-50">
                        <div>
                          <p className="text-sm font-medium">{m.full_name || m.email}</p>
                          <p className="text-xs text-muted-foreground">{m.email}</p>
                        </div>
                        {isOwner && (
                          <button onClick={() => toggleActive.mutate({ id: m.id, is_active: true })}
                            className="text-xs text-primary hover:underline">
                            Reactivate
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* RBAC reference */}
              <div className="border rounded-xl overflow-hidden bg-background">
                <div className="px-5 py-3 section-head">
                  <h2 className="text-sm font-semibold">Role permissions</h2>
                </div>
                <div className="p-5">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="pb-2 pr-3">Role</th>
                        <th className="pb-2 pr-3">What it can do</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roles.map(r => (
                        <tr key={r.value} className="border-t">
                          <td className="py-2 pr-3">
                            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', ROLE_COLOURS[r.value])}>
                              {r.label}
                            </span>
                          </td>
                          <td className="py-2 text-muted-foreground" data-testid="team-role-summary">{roleSummary(r, modules)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// A question in the person's row with its two answers. Yes waits for the
// change; one the server refuses says why here.
function RowAsk({ ask, testId, onYes, onNo }) {
  const [busy, setBusy]   = useState(false)
  const [error, setError] = useState(null)
  const yes = () => {
    setBusy(true)
    setError(null)
    onYes().then(onNo, e => { setError(e?.body?.error || e.message); setBusy(false) })
  }
  // On a row at the foot of the screen it would open under it.
  const box = useRef(null)
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }) }, [])
  return (
    <div ref={box} className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2" data-testid={testId + '-ask'}>
      <p className="text-sm w-full"><span className="font-medium">{ask.question}</span> {ask.detail}</p>
      <button type="button" onClick={yes} disabled={busy} data-testid={testId + '-yes'}
        className="px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium min-h-[48px] disabled:opacity-50 touch-manipulation">
        {ask.yes}
      </button>
      <button type="button" onClick={onNo} disabled={busy} data-testid={testId + '-no'}
        className="px-4 rounded-md border bg-background text-sm font-medium min-h-[48px] disabled:opacity-50 touch-manipulation">
        {ask.no}
      </button>
      {error && <p className="text-xs text-destructive w-full">{error}</p>}
    </div>
  )
}

function MemberRow({
  member, roles, modules, isOwner, currentSub, groupName, canResendInvite, canResetPassword,
  inviteUrl, onResendInvite, onRoleChange, onDeactivate, onPermanentDelete, onResetPassword, onRemove,
  resetPending, resetSuccess,
}) {
  const isSelf = member.auth0_user_id === currentSub
  const lastLogin = member.last_login_at
    ? new Date(member.last_login_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Never'
  const pending = !member.auth0_user_id
  const [copied, setCopied]             = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // What the row is asking: { role: the value picked } or { deactivate: true }.
  // The role list keeps showing the role the person has until it is changed.
  const [asking, setAsking] = useState(null)
  const name     = member.full_name || member.email
  const roleNow  = member.custom_role_id ?? member.role
  const roleOf   = value => roles.find(r => r.value === value)
  const changing = asking?.role && roleAsk({ name, from: roleOf(roleNow), to: roleOf(asking.role), modules })

  function copyUrl() {
    navigator.clipboard.writeText(inviteUrl).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <div className="flex flex-col px-5 py-3 gap-2" data-testid="team-member">
      <div className="flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium truncate">{member.full_name || member.email}</p>
            {isSelf && <span className="text-[10px] text-muted-foreground">(you)</span>}
            {pending && <span className="text-[10px] rounded-full bg-amber-100 text-amber-700 px-1.5 py-0.5">Invite pending</span>}
          </div>
          <p className="text-xs text-muted-foreground truncate">{member.email}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Last login: {lastLogin}</p>
        </div>

        {isOwner && !isSelf ? (
          <select value={roleNow} aria-label={`Role of ${name}`}
            onChange={e => setAsking({ role: e.target.value })}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-medium border-0 cursor-pointer min-h-[32px] touch-manipulation',
              ROLE_COLOURS[member.role],
            )}>
            {roles.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        ) : (
          <span className={cn('rounded-full px-3 py-1 text-xs font-medium', ROLE_COLOURS[member.role])}>
            {member.custom_role_name ?? member.role}
          </span>
        )}

        {isOwner && !isSelf && pending && canResendInvite && (
          <button onClick={onResendInvite}
            title="Resend invitation email"
            className="p-2 rounded text-amber-600 hover:text-amber-700 hover:bg-amber-50 touch-manipulation">
            <MailCheck className="w-4 h-4" />
          </button>
        )}

        {isOwner && !isSelf && !pending && canResetPassword && (
          <button onClick={onResetPassword} disabled={resetPending}
            title={resetSuccess ? 'Password reset email sent' : 'Send password reset email'}
            className={cn(
              'p-2 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 touch-manipulation disabled:opacity-50',
              resetSuccess && 'text-emerald-600',
            )}>
            {resetPending ? <Loader2 className="w-4 h-4 animate-spin" />
             : resetSuccess ? <Check className="w-4 h-4" />
             : <KeyRound className="w-4 h-4" />}
          </button>
        )}

        {isOwner && !isSelf && !pending && (
          <button onClick={() => setAsking({ deactivate: true })} title="Deactivate" aria-label={`Deactivate ${name}`}
            className="min-w-[48px] min-h-[48px] -m-2 inline-flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation">
            <X className="w-4 h-4" />
          </button>
        )}

        {isOwner && !isSelf && (
          <button onClick={() => setConfirmDelete(true)} title="Delete permanently"
            className="p-2 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation">
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {changing && (
        <RowAsk key={asking.role} ask={changing} testId="team-role"
          onYes={() => onRoleChange(asking.role)} onNo={() => setAsking(null)} />
      )}
      {asking?.deactivate && (
        <RowAsk key="deactivate" ask={deactivateAsk({ name, group: groupName })} testId="team-deactivate"
          onYes={onDeactivate} onNo={() => setAsking(null)} />
      )}

      {/* Permanent delete confirmation */}
      {confirmDelete && (
        <div className="flex items-center gap-3 bg-destructive/5 border border-destructive/20 rounded-lg px-3 py-2 text-xs">
          <span className="text-destructive font-medium flex-1">
            Permanently delete {member.full_name || member.email}? This cannot be undone.
          </span>
          <button onClick={() => setConfirmDelete(false)}
            className="px-2 py-1 rounded text-muted-foreground hover:bg-accent touch-manipulation">
            Cancel
          </button>
          <button onClick={() => { setConfirmDelete(false); onPermanentDelete() }}
            className="px-3 py-1 rounded bg-destructive text-destructive-foreground font-medium touch-manipulation">
            Delete
          </button>
        </div>
      )}

      {/* Invite URL — shown after clicking Resend */}
      {inviteUrl && (
        <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs">
          <ExternalLink className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span className="text-amber-800 flex-1 truncate font-mono">{inviteUrl}</span>
          <button onClick={copyUrl}
            className="shrink-0 text-amber-700 hover:text-amber-900 flex items-center gap-1 touch-manipulation">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>
      )}
    </div>
  )
}

function InviteCard({ roles, modules, onClose, onInvited }) {
  const api = useApi()
  const [email, setEmail]       = useState('')
  const [name,  setName]        = useState('')
  const [role,  setRole]        = useState('operator')
  const [error, setError]       = useState(null)

  const invite = useMutation({
    mutationFn: () => api.post('/team/invite', {
      email: email.trim().toLowerCase(),
      full_name: name.trim() || undefined,
      role,
    }),
    onSuccess: () => onInvited?.(),
    onError: (e) => setError(e?.body?.error || e.message),
  })

  return (
    <div className="border rounded-xl overflow-hidden bg-background">
      <div className="px-5 py-3 section-head flex items-center justify-between">
        <h2 className="text-sm font-semibold">Invite team member</h2>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-5 space-y-4">
        <div>
          <label className="text-sm font-medium block mb-1">Email</label>
          <input type="email" value={email} autoFocus
            onChange={e => setEmail(e.target.value)}
            placeholder="colleague@restaurant.com"
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary" />
        </div>
        <div>
          <label className="text-sm font-medium block mb-1">Full name (optional)</label>
          <input type="text" value={name}
            onChange={e => setName(e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary" />
        </div>
        <div>
          <label className="text-sm font-medium block mb-1">Role</label>
          <select value={role} onChange={e => setRole(e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] bg-background touch-manipulation">
            {roles.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <p className="text-xs text-muted-foreground mt-1" data-testid="team-invite-hint">
            {roleSummary(roles.find(r => r.value === role), modules)}
          </p>
          {/* In a tab of its own: what is typed here stays. */}
          <Link to="/access" target="_blank" rel="noopener noreferrer" data-testid="team-invite-access-link"
            className="inline-flex items-center min-h-[48px] text-xs text-primary underline touch-manipulation">
            The full list is on Roles and access, under Roles
          </Link>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex justify-end gap-2 pt-2 border-t">
          <button onClick={onClose}
            className="text-xs text-muted-foreground px-3 py-1.5">Cancel</button>
          <button onClick={() => invite.mutate()} disabled={!email || invite.isPending}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50">
            {invite.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Send invite
          </button>
        </div>
      </div>
    </div>
  )
}
