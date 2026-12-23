// src/components/platform/InterestPanel.jsx
//
// Register-interest forms from the platform page (macaroonie.com, apex;
// api/src/routes/platformSite.js, table platform_interest, migration 138).
// Platform admins only: GET/PATCH/DELETE /api/platform/interest[/:id].
// Status (new / contacted / closed) saves on tap, with any note typed and not
// saved yet (Closed takes the row off the Open list); notes have their own
// Save; delete asks first.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Mail, Phone, Users } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, ConfirmDelete, EmptyPage, ErrorNote, Field, Segmented, btnCls, inputCls } from '@/components/kit'
import { Spinner } from './parts'
import { INTEREST_STATUS, interestLine } from './platformWords'

function InterestRow({ row }) {
  const api = useApi()
  const qc = useQueryClient()
  // null until someone types here: the box shows the saved notes, another admin's newer ones too, and nothing is sent.
  const [notes, setNotes] = useState(null)
  const typed = notes?.trim() || null
  const dirty = notes !== null && typed !== (row.notes || null)
  useUnsavedWork(dirty)
  const refresh = () => qc.invalidateQueries({ queryKey: ['platform-interest'] })
  const patch = useMutation({
    mutationFn: body => api.patch(`/platform/interest/${row.id}`, body),
    onSuccess: (r, body) => {
      if ('notes' in body) setNotes(n => ((n?.trim() || null) === body.notes ? null : n))   // typed on meanwhile: kept
      qc.setQueryData(['platform-interest'], list => list?.map(x => (x.id === r.id ? { ...x, ...r } : x)))
      refresh()
    },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/platform/interest/${row.id}`), onSuccess: refresh })

  return (
    <div className="p-4 space-y-3" data-testid="interest-row">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[12rem]">
          <h3 className="text-base font-bold break-words">{row.name}{row.company ? <span className="font-normal">, {row.company}</span> : null}</h3>
          <p className="text-sm text-muted-foreground">{interestLine(row)}</p>
        </div>
        <a href={`mailto:${row.email}`} className={btnCls('plain', 'max-w-full')}><Mail className="w-4 h-4" /> <span className="truncate">{row.email}</span></a>
        {row.phone && <a href={`tel:${row.phone}`} className={btnCls()}><Phone className="w-4 h-4" /> {row.phone}</a>}
      </div>
      {row.message && <p className="text-base whitespace-pre-wrap break-words">{row.message}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Notes" className="flex-1 min-w-[16rem]">
          <input value={notes ?? row.notes ?? ''} onChange={e => setNotes(e.target.value === (row.notes ?? '') ? null : e.target.value)} placeholder="Who called, and what happens next" aria-label={`Notes for ${row.name}`} className={inputCls} />
        </Field>
        {dirty && <Btn kind="main" busy={patch.isPending} onClick={() => patch.mutate({ notes: typed })}>Save the notes</Btn>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented value={row.status} options={INTEREST_STATUS} disabled={patch.isPending} label={'Where ' + row.name + ' stands'}
          onChange={status => row.status !== status && patch.mutate({ status, ...(dirty ? { notes: typed } : {}) })} />
        <ConfirmDelete label={`Delete ${row.name}`} confirmLabel="Yes, delete" disabled={remove.isPending} onConfirm={() => remove.mutate()} />
      </div>
      <ErrorNote error={patch.error || remove.error} />
    </div>
  )
}

export default function InterestPanel({ rows, isLoading, error }) {
  const [show, setShow] = useState('open')
  if (isLoading) return <Spinner />
  if (error) return <ErrorNote error={error} />
  const list = show === 'open' ? rows.filter(r => r.status !== 'closed') : rows
  if (!rows.length) return <EmptyPage icon={Users} title="Nobody has registered interest yet" text="When someone fills in the form on macaroonie.com, they show here." />
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">From the form on macaroonie.com.</p>
        <Segmented value={show} onChange={setShow} label="Which to show" options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} />
      </div>
      {list.length ? <div className="rounded-xl border bg-background divide-y">{list.map(r => <InterestRow key={r.id} row={r} />)}</div>
        : <p className="text-sm text-muted-foreground">Nothing open. All of them are closed.</p>}
    </div>
  )
}
