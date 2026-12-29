// src/components/orders/AddressLookup.jsx
//
// Guests pick their address from a list (Online ordering setup > Delivery,
// migration 436): the group's own Ideal Postcodes key, the most lookups in a
// day and how many were used. One key for every venue, so it saves by itself,
// beside the page's Save. The key is never sent back: only its last four.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, ConfirmDelete, ErrorNote, Field, Note, NumberBox, SaveRow, Section, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'

const QUERY = ['address-lookup']
const PATH = '/orders/address-lookup'
const PROBLEM = {
  key: 'Ideal Postcodes refused the key, so guests type their address. Copy the key again from your account there, and leave its list of allowed websites empty.',
  credit: 'Your Ideal Postcodes account has no lookups left, so guests type their address. Buy more there: the list comes back by itself within 15 minutes.',
  limit: 'A limit set in your Ideal Postcodes account was reached, so guests type their address until it starts again.',
}

function KeyBox({ save, onCancel }) {
  const [key, setKey] = useState('')
  return (
    <div className="py-3 space-y-3">
      <Field label="API key" hint="It starts with ak_. It is in your Ideal Postcodes account, under API Keys.">
        <input value={key} onChange={e => setKey(e.target.value)} type="password" autoComplete="off" spellCheck={false} maxLength={200} className={cn(inputCls, 'max-w-md block')} data-testid="address-lookup-key" />
      </Field>
      <SaveRow dirty={!!key.trim()} mutation={save} onSave={() => save.mutate({ api_key: key.trim() })} label="Save key" testid="address-lookup-save-key">
        {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
      </SaveRow>
    </div>
  )
}

export default function AddressLookup({ canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: QUERY, queryFn: () => api.get(PATH) })
  const [changing, setChanging] = useState(false)
  const [typed, setTyped] = useState(null)   // the limit while it is being changed
  const done = d => { qc.setQueryData(QUERY, d); setChanging(false); setTyped(null) }
  const saveKey = useMutation({ mutationFn: b => api.put(PATH, b), onSuccess: done })
  const saveLimit = useMutation({ mutationFn: b => api.put(PATH, b), onSuccess: done })
  const remove = useMutation({ mutationFn: () => api.delete(PATH), onSuccess: d => { saveKey.reset(); done(d) } })
  const s = q.data
  const used = s?.used
  const limit = typed ?? s?.daily_limit

  return (
    <Section title="Guests pick their address from a list" testid="address-lookup" bodyClass="px-4 py-1 space-y-0 divide-y"
      hint="They type their postcode, tap Find my address and pick theirs. It helps your driver find the door. Typing it still works."
      actions={s?.saved && <Chip tone={s.problem ? 'due' : 'done'} testid="address-lookup-state">{s.problem ? 'Not working' : 'On'}</Chip>}>
      <ErrorNote error={q.error} />
      {s && !s.saved && (
        <>
          <div className="py-3 space-y-2 text-base">
            <p>Off: guests type their address. To switch it on you need your own account with Ideal Postcodes, who have Royal Mail&apos;s list of addresses. You pay them for each lookup, a few pence, which is about one for each delivery order.</p>
            <a href="https://ideal-postcodes.co.uk/pricing" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 min-h-[48px] underline underline-offset-2 touch-manipulation">
              Ideal Postcodes: prices and sign up <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          </div>
          {canManage && <KeyBox save={saveKey} />}
        </>
      )}
      {s?.saved && (
        <>
          {s.problem && <div className="py-3"><Note tone="due" testid="address-lookup-problem">{PROBLEM[s.problem]}</Note></div>}
          {s.checked === false && <div className="py-3"><Note testid="address-lookup-unchecked">Saved, but Ideal Postcodes didn&apos;t answer, so the key isn&apos;t checked yet. Try Find my address on your ordering page.</Note></div>}
          <div className="py-3" data-testid="address-lookup-used">
            <p className="text-base font-semibold">Lookups used: {used.today} today, {used.month} this month, {used.last_month} last month</p>
            <p className="text-sm text-muted-foreground">At every venue in your group. What is left is shown in your Ideal Postcodes account.</p>
          </div>
          <div className="py-3 space-y-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-base">
                Look up at most <NumberBox value={limit} min={1} max={2000} ariaLabel="Lookups in a day" onChange={v => setTyped(v ?? 1)} /> addresses a day.
              </div>
              <p className="text-sm text-muted-foreground mt-1">After that guests type their address until the next day, so nobody can use up what you paid for.</p>
            </div>
            {canManage && typed != null && typed !== s.daily_limit && <SaveRow dirty mutation={saveLimit} onSave={() => saveLimit.mutate({ daily_limit: typed })} label="Save limit" testid="address-lookup-save-limit" />}
          </div>
          {changing ? <KeyBox save={saveKey} onCancel={() => setChanging(false)} /> : (
            <div className="py-3 flex flex-wrap items-center gap-3">
              <p className="flex-1 min-w-[14rem] text-base">Key ending {s.key_hint}</p>
              {canManage && <Btn onClick={() => { saveKey.reset(); setChanging(true) }}>Change key</Btn>}
              {canManage && <ConfirmDelete text="Remove" label="Remove the key" confirmLabel="Yes, remove" message="Guests will type their address." onConfirm={() => remove.mutate()} />}
            </div>
          )}
          <ErrorNote error={remove.error} />
        </>
      )}
    </Section>
  )
}
