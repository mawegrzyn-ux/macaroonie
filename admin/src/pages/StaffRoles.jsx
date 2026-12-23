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
import { BadgeCheck, Plus, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  useRotaSetup, PageHeader, SortableRows, Modal, Field, inputCls, ConfirmDelete, ErrorNote,
  RuleWeekField, useRuleSave, RuleSaveButtons, ruleNames,
} from '@/components/staff/shared'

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
    <Modal title={editing ? `Edit ${initial.name}` : 'Add role'} onClose={onClose}
      footer={<>
        <RuleSaveButtons rs={rs} week={week} dated={dated} disabled={!name.trim()} />
        {editing && <ConfirmDelete big onConfirm={() => remove.mutate()} disabled={remove.isPending} label="Delete role" />}
      </>}>
      <Field label="Job title / role" hint={editing ? 'The name applies to every week.' : undefined}>
        <input className={inputCls} value={name} onChange={e => { setName(e.target.value); rs.cancel() }} maxLength={100} placeholder="e.g. Manager" />
      </Field>
      <Field label="Tip points multiplier" hint="Shift points are multiplied by this. 1.0 = standard share, 1.1 = 10% more.">
        <input className={inputCls} inputMode="decimal" value={multiplier}
          onChange={e => { setMultiplier(e.target.value.replace(/[^0-9.]/g, '')); rs.cancel() }} />
      </Field>
      <RuleWeekField rs={rs} value={week} onChange={setWeek} show={dated} names={ruleNames({ roles })}
        label="The multiplier applies from" />
      {editing && (
        <label className="flex items-center gap-3 min-h-[48px] touch-manipulation">
          <input type="checkbox" className="w-5 h-5" checked={active} onChange={e => { setActive(e.target.checked); rs.cancel() }} />
          <span className="text-sm">Active (offered when editing staff)</span>
        </label>
      )}
      {editing && (
        <p className="text-[11px] text-muted-foreground">A role someone has, or had in an earlier week, can't be deleted: untick Active to hide it.</p>
      )}
      <ErrorNote error={rs.error || remove.error} />
    </Modal>
  )
}

export default function StaffRoles() {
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
      <PageHeader icon={BadgeCheck} title="Job roles">
        {canManage && (
          <button type="button" onClick={() => setEditing('new')}
            className="h-12 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Add role
          </button>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto p-4 space-y-3">
          {!canManage && <ReadOnlyNotice what="the job roles" />}
          <p className="text-xs text-muted-foreground">
            Roles are shared by every venue. The multiplier scales the tip points a person earns per shift;
            a change to it applies from the week you pick, and earlier weeks keep the one they had (Rota setup lists the changes).
          </p>
          {isLoading ? (
            <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : roles.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No roles yet. Add one, e.g. Manager, Chef, Waiter, Pot wash.</p>
          ) : (
            <SortableRows items={roles} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={r => (
              <button type="button" onClick={() => setEditing(r)} disabled={!canManage}
                className={`w-full min-h-[48px] flex items-center gap-3 text-left rounded-lg px-2 hover:bg-muted disabled:hover:bg-transparent disabled:cursor-default touch-manipulation ${r.is_active ? '' : 'opacity-60'}`}>
                <span className="flex-1 min-w-0 truncate text-sm font-medium">{r.name}</span>
                {!r.is_active && <span className="text-[11px] text-muted-foreground">Inactive</span>}
                <span className="text-xs px-2 py-0.5 rounded-full bg-muted tabular-nums">×{Number(r.points_multiplier).toFixed(2)}</span>
              </button>
            )} />
          )}
        </div>
      </div>
      {editing && <RoleEditor initial={editing === 'new' ? null : editing} roles={roles} thisWeek={setup?.this_week} onClose={() => setEditing(null)} />}
    </div>
  )
}
