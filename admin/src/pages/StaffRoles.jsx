// src/pages/StaffRoles.jsx
//
// Job titles / roles (/staff/roles, `staff` module). Tenant-wide: every
// venue of the company shares one list. Each role has a tip points
// multiplier (e.g. Manager x1.1, Pot wash x1.0) used by the rota's tip
// share calculation (services/rotaCalc.js in the API). A change of the
// multiplier applies from a week (migration 342); earlier weeks keep the
// one they had. A role someone has, or had in an earlier week, can't be
// deleted: unticking Active hides it from the pickers.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import {
  useRotaSetup, PageHeader, SortableRows, Modal, Field, inputCls, ConfirmDelete, ErrorNote,
  RuleWeekField, useRuleSave, RuleSaveButtons, ruleNames,
} from '@/components/staff/shared'
import { Btn, Chip, EmptyPage, Check } from '@/components/kit'
import { pointsWords } from '@/components/staff/rotaWords'
import { inRole } from '@/components/InRole'
import { rateKeys } from '@shared/amounts.js'

// The name and Active (offered in the pickers) apply to every week; the
// multiplier from a week, sent only when it changed. Any edit closes an
// open confirm, so what is confirmed is what the form shows.
function RoleEditor({ initial, roles, thisWeek, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const editing = !!initial?.id
  const [name, setName] = useState(initial?.name ?? '')
  const [multiplier, setMultiplier] = useState(String(initial?.points_multiplier ?? '1'))
  const [active, setActive] = useState(initial?.is_active ?? true)
  const [week, setWeek] = useState(null) // null = this week
  const done = () => { qc.invalidateQueries({ queryKey: ['rota-setup'] }); qc.invalidateQueries({ queryKey: ['rota-pay'] }); onClose() }

  const mult = Number(multiplier) || 0
  const dated = editing && mult !== Number(initial.points_multiplier)
  const rs = useRuleSave(d => (editing
    ? api.patch(`/rota/roles/${initial.id}`, { name: name.trim(), is_active: active, ...(dated ? { points_multiplier: mult } : {}), ...d })
    : api.post('/rota/roles', { name: name.trim(), points_multiplier: mult })
  ), { onSaved: done, thisWeek })
  const remove = useMutation({ mutationFn: () => api.delete(`/rota/roles/${initial.id}`), onSuccess: done })

  return (
    <Modal title={editing ? initial.name : 'Add a job role'} onClose={onClose}
      dirty={name !== (initial?.name ?? '') || mult !== Number(initial?.points_multiplier ?? 1) || active !== (initial?.is_active ?? true)}
      footer={<>
        <RuleSaveButtons rs={rs} week={week} dated={dated} disabled={!name.trim()} />
        {editing && <ConfirmDelete onConfirm={() => remove.mutate()} disabled={remove.isPending} label="Delete role" />}
      </>}>
      <Field label="Job role" hint={editing ? 'The name applies to every week.' : undefined}>
        <input className={inputCls} value={name} onChange={e => { setName(e.target.value); rs.cancel() }} maxLength={100} placeholder="e.g. Manager" />
      </Field>
      <Field label="How many times the usual tip points" hint="1 is the usual share, 1.5 half as much again, 0 none.">
        <input className={inputCls} inputMode="decimal" value={multiplier}
          onChange={e => { setMultiplier(rateKeys(e.target.value)); rs.cancel() }} />
      </Field>
      <RuleWeekField rs={rs} value={week} onChange={setWeek} show={dated} names={ruleNames({ roles })}
        label="These tip points count from" />
      {editing && (
        <Check checked={active} onChange={v => { setActive(v); rs.cancel() }} label="In use: offered when you give someone a job role" />
      )}
      {editing && (
        <p className="text-[11px] text-muted-foreground">A job role someone has, or had in an earlier week, can&apos;t be deleted. Take the tick off instead, and it isn&apos;t offered any more.</p>
      )}
      <ErrorNote error={rs.error || remove.error} />
    </Modal>
  )
}

function StaffRoles() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: setup, isLoading } = useRotaSetup()
  const roles = setup?.roles ?? []
  const [editing, setEditing] = useState(null)
  const { canManage } = usePermission('staff')

  const reorder = useMutation({
    mutationFn: ids => api.put('/rota/roles/reorder', { ids }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['rota-setup'] }),
  })

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Job roles" says={isLoading ? ' ' : (roles.length === 1 ? '1 job role' : roles.length + ' job roles') + ', the same at every venue. Each says how much of the tips it earns.'}>
        {canManage && (
          <Btn kind="main" onClick={() => setEditing('new')}>
            <Plus className="w-4 h-4" /> Add a job role
          </Btn>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl px-4 sm:px-6 pt-1 pb-10 space-y-3">
          {!canManage && <ReadOnlyNotice what="the job roles" />}
          {isLoading ? (
            <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : roles.length === 0 ? (
            <EmptyPage title="No job roles yet" text="Add the jobs people do: Manager, Chef, Waiter, Pot wash. The rota shows them, and each can earn more or fewer tip points.">
              {canManage && <Btn kind="next" onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> Add a job role</Btn>}
            </EmptyPage>
          ) : (
            <>
              <SortableRows items={roles} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={r => (
                // kit-ok: the whole row is one tap target
                <button type="button" onClick={() => setEditing(r)} disabled={!canManage}
                  className="w-full min-h-[56px] flex flex-wrap items-center gap-x-4 gap-y-1 text-left rounded-lg px-2 py-2 hover:bg-muted disabled:hover:bg-transparent disabled:cursor-default touch-manipulation">
                  <span className="flex-1 basis-32 min-w-0 flex items-center gap-2 text-base font-semibold">{r.name}{!r.is_active && <Chip>Not in use</Chip>}</span>
                  <span className="text-sm text-muted-foreground">{pointsWords(r.points_multiplier)}</span>
                </button>
              )} />
              {canManage && <p className="text-sm text-muted-foreground">A change to a role&apos;s tip points counts from the week you pick. Earlier weeks keep what they had, and Rota setup lists the changes.</p>}
            </>
          )}
        </div>
      </div>
      {editing && <RoleEditor initial={editing === 'new' ? null : editing} roles={roles} thisWeek={setup?.this_week} onClose={() => setEditing(null)} />}
    </div>
  )
}

export default inRole('staff', 'Job roles', StaffRoles)
