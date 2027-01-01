// src/components/texts/Account.jsx: the group's texting account (docs/TEXT_MESSAGES.md
// 2 and 9): connecting it, what it used, its limit, a test, and the numbers that
// get no texts. The token is never sent back: only the end of the account's id.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, ConfirmDelete, ErrorNote, Field, Note, NumberBox, SaveRow, Section, Switch, inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'
import { senderProblem } from '@shared/texts.js'
import { PROBLEM, STATUS, aboutPounds, textsText, why } from './textWords'

export const ACCOUNT = ['texts-account']

function Connect({ save, sender: had = '', onCancel }) {
  const [f, setF] = useState({ account_id: '', auth_token: '', sender: had })
  const put = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const wrong = f.sender ? senderProblem(f.sender) : null
  const ready = f.account_id.trim() && f.auth_token.trim() && f.sender.trim() && !wrong
  return (
    <div className="space-y-4">
      <Field label="Account SID" hint="It starts with AC. It is on the first page of your Twilio account.">
        <input value={f.account_id} onChange={put('account_id')} autoComplete="off" spellCheck={false} maxLength={100} className={cn(inputCls, 'max-w-md block')} data-testid="texts-sid" />
      </Field>
      <Field label="Auth Token" hint="Just below it: tap Show, then copy.">
        <input value={f.auth_token} onChange={put('auth_token')} type="password" autoComplete="off" spellCheck={false} maxLength={200} className={cn(inputCls, 'max-w-md block')} data-testid="texts-token" />
      </Field>
      <Field label="Who the text is from" hint="Your name in 11 letters or digits, like OneThaiCafe. Guests can't reply to a name: they answer with the link." error={wrong}>
        <input value={f.sender} onChange={put('sender')} autoComplete="off" maxLength={13} className={cn(inputCls, 'max-w-md block')} data-testid="texts-sender" />
      </Field>
      <SaveRow dirty={!!(f.account_id || f.auth_token)} disabled={!ready} mutation={save} onSave={() => save.mutate(f)} label="Connect" testid="texts-connect">
        {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
      </SaveRow>
    </div>
  )
}

function Test({ venueId, venueName }) {
  const api = useApi()
  const qc = useQueryClient()
  const [to, setTo] = useState('')
  const send = useMutation({ mutationFn: () => api.post('/texts/test', { venue_id: venueId, to }), onSettled: () => { qc.invalidateQueries({ queryKey: ACCOUNT }); qc.invalidateQueries({ queryKey: ['texts-log'] }) } })
  const r = send.data
  const went = r?.status === 'sent' && r.provider !== 'practice'
  return (
    <Section title="Send a test" hint={'One text from ' + venueName + ' to a phone of yours. It costs the same as any other.'}>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Mobile number"><input value={to} onChange={e => setTo(e.target.value)} type="tel" inputMode="tel" autoComplete="off" maxLength={40} className={cn(inputCls, 'w-56')} data-testid="texts-test-to" /></Field>
        <Btn busy={send.isPending} disabled={!to.trim() || send.isPending} onClick={() => send.mutate()}>Send the test</Btn>
      </div>
      <ErrorNote error={send.error} />
      {r && <Note tone={went ? 'done' : 'due'} testid="texts-test-result">{went ? 'Sent. Under Sent it changes to Arrived once it is on the phone.' : r.provider === 'practice' ? why(r) : STATUS[r.status].label + '. ' + (why(r) || '')}</Note>}
    </Section>
  )
}

function Stops({ canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const key = ['texts-stops']
  const q = useQuery({ queryKey: key, queryFn: () => api.get('/texts/stops') })
  const [phone, setPhone] = useState('')
  const add = useMutation({ mutationFn: () => api.post('/texts/stops', { phone }), onSuccess: d => { qc.setQueryData(key, d); setPhone('') } })
  const off = useMutation({ mutationFn: id => api.delete('/texts/stops/' + id), onSuccess: d => qc.setQueryData(key, d) })
  return (
    <Section title="Numbers that get no texts" hint="Guests add themselves with Don't text me again. Only the last three digits are kept to show.">
      {canManage && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Mobile number"><input value={phone} onChange={e => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="off" maxLength={40} className={cn(inputCls, 'w-56')} data-testid="texts-stop-phone" /></Field>
          <Btn busy={add.isPending} disabled={!phone.trim() || add.isPending} onClick={() => add.mutate()}>Add</Btn>
        </div>
      )}
      <ErrorNote error={q.error || add.error || off.error} />
      {q.data && !q.data.length && <p className="text-sm text-muted-foreground">None yet.</p>}
      {q.data?.length > 0 && (
        <ul className="divide-y" data-testid="texts-stops">
          {q.data.map(s => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 min-h-[56px]">
              <span className="flex-1 text-base">Ending <strong className="tabular-nums">{s.ends}</strong><span className="text-sm text-muted-foreground">, {s.by_guest ? 'the guest\'s own choice' : 'added by your team'}</span></span>
              {canManage && <ConfirmDelete text="Allow texts" label={'Allow texts to the number ending ' + s.ends} confirmLabel="Yes, allow" message={s.by_guest ? 'Only if the guest asked you to.' : undefined} onConfirm={() => off.mutate(s.id)} />}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

export function Account({ account: a, canManage, venueId, venueName }) {
  const api = useApi()
  const qc = useQueryClient()
  const [changing, setChanging] = useState(false)
  const [mine, setMine] = useState({})
  const got = d => qc.setQueryData(ACCOUNT, d)
  // Two forms, each with its own Save: one never throws away what is typed in the other.
  const connect = useMutation({ mutationFn: b => api.put('/texts/account', b), onSuccess: d => { got(d); setChanging(false); setMine(({ sender: _, ...m }) => m) } })
  const change = useMutation({ mutationFn: b => api.patch('/texts/account', b), onSuccess: d => { got(d); setMine({}) } })
  const remove = useMutation({ mutationFn: () => api.delete('/texts/account'), onSuccess: d => { connect.reset(); got(d); setChanging(false); setMine({}) } })
  const v = { ...a, ...mine }
  const dirty = Object.keys(mine).some(k => mine[k] !== a[k])
  const wrong = senderProblem(v.sender || 'abc')

  if (!a.saved) {
    return (
      <div className="space-y-4">
        <Section title="Connect a texting account" testid="texts-account">
          <div className="space-y-2 text-base max-w-prose">
            <p>Texts go out from your own account with Twilio, and you pay them for each one: a few pence to a UK mobile.</p>
            <p>SendGrid belongs to Twilio too, but it only sends email. This is another account with its own keys.</p>
            <a href="https://www.twilio.com/en-us/sms/pricing/gb" target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 min-h-[48px] underline underline-offset-2 touch-manipulation">
              Twilio: prices for the UK and sign up <ExternalLink className="w-4 h-4 shrink-0" />
            </a>
          </div>
          {canManage && <Connect save={connect} />}
        </Section>
        <Stops canManage={canManage} />
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <Section title="Your texting account" testid="texts-account" actions={<Chip tone={!a.is_on ? 'plain' : a.problem ? 'late' : 'done'} testid="texts-state">{!a.is_on ? 'Off' : a.problem ? 'Not working' : 'On'}</Chip>}>
        {a.problem && <Note tone="late" testid="texts-problem">{PROBLEM[a.problem]}</Note>}
        {a.checked === false && <Note>Saved, but Twilio didn&apos;t answer, so it isn&apos;t checked yet. Send a test below.</Note>}
        {a.is_trial && <Note>This is a trial account: it only texts numbers you have checked with Twilio. Add a card there before you switch texts on for guests.</Note>}
        <div data-testid="texts-used">
          <p className="text-base font-semibold">{textsText(a.used.today)} today, {a.used.month} this month, {a.used.last_month} last month</p>
          <p className="text-sm text-muted-foreground">About {aboutPounds(a.used.month, a.pence_each)} this month, at every venue. Twilio&apos;s own bill is the true figure.</p>
        </div>
        <fieldset disabled={!canManage} className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch checked={v.is_on} onChange={x => setMine(m => ({ ...m, is_on: x }))} label="Send texts" testid="texts-on" disabled={!canManage} />
            <span className="text-base">Send texts</span>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-base">Send at most <NumberBox value={v.daily_limit} min={1} max={5000} ariaLabel="Texts in a day" onChange={x => setMine(m => ({ ...m, daily_limit: x ?? 1 }))} /> texts a day.</div>
            <p className="text-sm text-muted-foreground mt-1">After that nobody gets one until tomorrow, so nobody can run up your bill.</p>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-base">A text costs me <NumberBox value={v.pence_each} decimals={2} min={0} max={100} ariaLabel="Pence for a text" onChange={x => setMine(m => ({ ...m, pence_each: x ?? 0 }))} /> pence.</div>
            <p className="text-sm text-muted-foreground mt-1">Only for the figure above. Twilio&apos;s price list has yours.</p>
          </div>
          <Field label="Who the text is from" error={wrong}>
            <input value={v.sender} onChange={e => setMine(m => ({ ...m, sender: e.target.value }))} maxLength={13} className={cn(inputCls, 'max-w-md block')} />
          </Field>
        </fieldset>
        {canManage && <SaveRow dirty={dirty} disabled={!!wrong} mutation={change} onSave={() => change.mutate(mine)} testid="texts-account-save" />}
        {changing ? <Connect save={connect} sender={a.sender} onCancel={() => setChanging(false)} /> : (
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <p className="flex-1 min-w-[14rem] text-base">Twilio account ending {a.account_hint}</p>
            {canManage && <Btn onClick={() => { connect.reset(); setChanging(true) }}>Change account</Btn>}
            {canManage && <ConfirmDelete text="Disconnect" label="Disconnect the account" confirmLabel="Yes, disconnect" message="No more texts go out." onConfirm={() => remove.mutate()} />}
          </div>
        )}
        <ErrorNote error={remove.error} />
      </Section>
      {canManage && venueId && <Test venueId={venueId} venueName={venueName} />}
      <Stops canManage={canManage} />
    </div>
  )
}
