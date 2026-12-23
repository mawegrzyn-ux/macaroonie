// src/components/pos/StaffSection.jsx
//
// Store tech > Till staff and PINs: who can sign in on the till and what their
// till role lets them do. People come from the Staff page; a PIN is 4 to
// 6 digits, unique per venue (the PIN alone finds the person), and is
// checked on the till itself so sign-in works offline. A PIN is never shown,
// only whether there is one.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Pencil } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Chip, EmptyPage, Field, IconBtn, Pick, btnCls, inputCls } from '@/components/kit'
import { EditWindow, GoTo } from './shared'
import { TechPage } from './TechPage'
import { pinProblem, roleSays, staffSentence } from './tillWords'

function StaffModal({ venueId, setup, person, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [role, setRole] = useState(person.pos_role_id || '')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [removePin, setRemovePin] = useState(false)
  const body = () => {
    const out = { pos_role_id: role || null }
    if (removePin) out.pin = null
    else if (pin) out.pin = pin
    return out
  }
  const save = useMutation({
    mutationFn: () => api.put(`/pos/venues/${venueId}/staff/${person.id}/pos`, body()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }); onClose() },
  })
  const digits = v => v.replace(/[^0-9]/g, '').slice(0, 6)
  const has = setup.roles.find(r => r.id === role)
  return (
    <EditWindow title={person.name} onClose={onClose} save={save} onSave={() => save.mutate()}
      dirty={role !== (person.pos_role_id || '') || !!pin || !!pin2 || removePin} problem={removePin ? null : pinProblem(pin, pin2)}>
      <Field label="Till role" hint={has ? roleSays(has.permissions) : 'With no role they can take orders and payments, nothing more.'}>
        <Pick value={role} onChange={setRole} className="w-full"
          options={[{ value: '', label: 'No role: orders and payments only' }, ...setup.roles.map(r => ({ value: r.id, label: r.name }))]} />
      </Field>
      {!removePin && (
        <div>
          <div className="flex flex-wrap gap-4">
            <Field label={person.has_pin ? 'A new PIN' : 'PIN'}>
              <input className={cn(inputCls, 'w-36 tracking-widest')} type="password" inputMode="numeric" autoComplete="new-password"
                value={pin} onChange={e => setPin(digits(e.target.value))} aria-label="PIN" />
            </Field>
            <Field label="The same again">
              <input className={cn(inputCls, 'w-36 tracking-widest')} type="password" inputMode="numeric" autoComplete="new-password"
                value={pin2} onChange={e => setPin2(digits(e.target.value))} aria-label="PIN again" />
            </Field>
          </div>
          <p className="text-sm text-muted-foreground mt-2">
            4 to 6 digits, not an easy one like 1111 or 1234. {person.has_pin ? 'Leave both empty to keep the one they have. Nobody can look it up here, so give them a new one if they forgot it.' : 'Nobody can look it up later, so let them type it.'}
          </p>
        </div>
      )}
      {person.has_pin && <Check label="Take their PIN away" hint="They can't sign in on a till until they get a new one." checked={removePin} onChange={setRemovePin} />}
    </EditWindow>
  )
}

export default function StaffSection({ venueId, setup, canManage = true }) {
  const [editing, setEditing] = useState(null)
  const roleName = id => setup.roles.find(r => r.id === id)?.name
  const people = <Link to="/staff" className={btnCls('plain')}>Add or remove people</Link>
  return (
    <TechPage says={staffSentence(setup.staff, setup.venue?.name || 'this venue')} tools={setup.staff.length > 0 && people}>
      {!setup.staff.length && (
        <EmptyPage icon={KeyRound} title="Nobody works here yet" text="Add people on the Staff page. Then give each one a PIN and a till role here.">
          <Link to="/staff" className={btnCls('main')}>Open Staff</Link>
        </EmptyPage>
      )}
      {setup.staff.length > 0 && (
        <div className="rounded-xl border divide-y">
          {setup.staff.map(p => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-2 min-h-[60px]" data-testid="till-staff-row" data-name={p.name}>
              <div className="flex-1 min-w-0">
                <p className="text-base font-semibold break-words">{p.name}</p>
                <p className="text-sm text-muted-foreground">{roleName(p.pos_role_id) || 'No till role: orders and payments only'}</p>
              </div>
              <Chip tone={p.has_pin ? 'done' : 'due'}>{p.has_pin ? 'PIN set' : 'No PIN'}</Chip>
              {canManage && (p.has_pin
                ? <IconBtn icon={Pencil} label={'Change ' + p.name} onClick={() => setEditing(p)} />
                : <Btn onClick={() => setEditing(p)} aria-label={'Give ' + p.name + ' a PIN'}>Give a PIN</Btn>)}
            </div>
          ))}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Each person signs in on the till with their own PIN, with or without the internet.
        What each role may do is on <GoTo to="/pos/roles">Till roles</GoTo>.
      </p>
      {editing && <StaffModal venueId={venueId} setup={setup} person={editing} onClose={() => setEditing(null)} />}
    </TechPage>
  )
}
