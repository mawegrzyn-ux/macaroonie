// src/components/pos/RolesSection.jsx
//
// Store tech > Till roles (company-wide): what each role may do on the
// till. Anything a role doesn't allow can still be done when someone whose
// role has "Approve for others" types their PIN. The permission list is
// shared/pos/permissions.js, the same one the till and the server check;
// its groups on this page are ROLE_GROUPS (tillWords.js).

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, ShieldCheck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Check, EmptyPage, ErrorNote, Field, IconBtn, NumberBox, inputCls } from '@/components/kit'
import { EditWindow, GoTo } from './shared'
import { TechPage } from './TechPage'
import { roleGroups, roleSays, rolesSentence } from './tillWords'

function RoleModal({ role, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState({ name: role?.name || '', perms: role?.permissions || { discount_max_pct: 0 } })
  const [name, setName] = useState(start.name)
  const [perms, setPerms] = useState(start.perms)
  const set = patch => setPerms(p => ({ ...p, ...patch }))
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-setup'] })
  const save = useMutation({
    mutationFn: () => role
      ? api.patch(`/pos/roles/${role.id}`, { name: name.trim(), permissions: perms })
      : api.post('/pos/roles', { name: name.trim(), permissions: perms }),
    onSuccess: () => { refresh(); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/roles/${role.id}`), onSuccess: () => { refresh(); onClose() } })
  return (
    <EditWindow title={role ? role.name : 'New till role'} isNew={!role} saveLabel={role ? 'Save changes' : 'Add the role'} onClose={onClose}
      dirty={name !== start.name || JSON.stringify(perms) !== JSON.stringify(start.perms)} problem={name.trim() ? null : 'Give it a name.'}
      save={save} onSave={() => save.mutate()}
      remove={role && {
        label: 'Delete it', title: 'Delete ' + role.name + '?', yes: 'Yes, delete it', mutation: remove,
        text: 'A role someone has can\'t be deleted: give them another first, on Till staff and PINs.',
      }}>
      <Field label="Name"><input className={inputCls} value={name} maxLength={60} autoFocus={!role} onChange={e => setName(e.target.value)} placeholder="e.g. Supervisor" /></Field>
      <p className="text-sm">Everyone signed in can take orders and payments. This role can also:</p>
      {roleGroups().map(g => (
        <fieldset key={g.key}>
          <legend className="text-base font-extrabold">{g.title}</legend>
          {g.items.map(p => p.key === 'open_discount' ? (
            <div key={p.key}>
              <Check label={p.label} checked={!!perms[p.key]} onChange={v => set({ [p.key]: v })}
                hint="One that isn't on the Discounts list. Without it a manager types their PIN. The list says itself which of its discounts need a manager." />
              {perms[p.key] && (
                <div className="flex flex-wrap items-center gap-2 pl-8 pb-2 text-sm" role="group" aria-label="The biggest discount they can type">
                  Up to <NumberBox value={perms.discount_max_pct ?? 0} max={100} onChange={v => set({ discount_max_pct: v ?? 0 })} ariaLabel="Discounts up to percent" className="w-20" /> % off
                  {!perms.discount_max_pct && <span className="basis-full text-amber-800">At 0% they can type none. Say how much.</span>}
                </div>
              )}
            </div>
          ) : (
            <Check key={p.key} label={p.label} hint={p.hint} checked={!!perms[p.key]} onChange={v => set({ [p.key]: v })} />
          ))}
        </fieldset>
      ))}
      <p className="text-sm text-muted-foreground">Tills change straight away for everyone with this role.</p>
    </EditWindow>
  )
}

export default function RolesSection({ setup, canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(null)
  const defaults = useMutation({ mutationFn: () => api.post('/pos/roles/defaults', {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['pos-setup'] }) })
  const { roles } = setup
  return (
    <TechPage says={rolesSentence(roles)}
      tools={canManage && roles.length > 0 && <Btn kind="main" onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New role</Btn>}>
      <ErrorNote error={defaults.error} />
      {!roles.length && (
        <EmptyPage icon={ShieldCheck} title="No till roles yet" text="A role says what someone may do on a till without a manager: take off sent items, refund, close the day.">
          {canManage && <Btn kind="main" onClick={() => defaults.mutate()} busy={defaults.isPending}>Add Server, Supervisor and Manager</Btn>}
          {canManage && <Btn onClick={() => setEditing('new')}>Add one of your own</Btn>}
        </EmptyPage>
      )}
      {roles.length > 0 && (
        <div className="rounded-xl border divide-y">
          {roles.map(r => (
            <div key={r.id} className="flex items-center gap-3 px-4 py-2 min-h-[64px]" data-testid="role-row" data-name={r.name}>
              <div className="flex-1 min-w-0">
                <p className="text-base font-semibold break-words">{r.name}</p>
                <p className="text-sm text-muted-foreground">{roleSays(r.permissions)}</p>
              </div>
              {canManage && <IconBtn icon={Pencil} label={'Change ' + r.name} onClick={() => setEditing(r)} />}
            </div>
          ))}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        What a role doesn&apos;t allow can still be done when someone who can approve types their PIN.
        Give people their role on <GoTo to="/pos/staff">Till staff and PINs</GoTo>.
        What needs a manager whatever the role is on <GoTo to="/pos/receipts">Receipts and payments</GoTo>.
      </p>
      {editing && <RoleModal role={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </TechPage>
  )
}
