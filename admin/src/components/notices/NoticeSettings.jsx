// src/components/notices/NoticeSettings.jsx
//
// A person's own push notices for the Today tasks (migration 262,
// /api/notices): turn them on for this device (browser push, or the
// Macaroonie Office app's push), what to send (due soon, late, which venues
// and areas, quiet hours: explicit Save), and the devices they go to.
// Shown on the phone app's Notices page and in the office's Settings.
// Notices only ever come for tasks the person can do, and for the reminders
// they set themselves (migration 453), which no choice here but the first holds back.

import { useEffect, useState } from 'react'
import { useAuth0 } from '@auth0/auth0-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Bell, BellOff, Loader2, Monitor, Send, Smartphone } from 'lucide-react'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, ConfirmDelete, ErrorNote, Field, Note, SaveRow, Section, Switch, errorText, inputCls } from '@/components/kit'
import { pushSupport, turnOnHere, turnOffHere, pushDevice as readDevice, keepPushDevice as keepDevice } from '@/lib/push'

const errText = errorText

function Row({ checked, onChange, label, hint, testId }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1"><p className="text-sm font-medium">{label}</p><p className="text-sm text-muted-foreground">{hint}</p></div>
      <Switch words checked={checked} onChange={onChange} label={label} testid={testId} />
    </div>
  )
}

export default function NoticeSettings() {
  const api = useApi()
  const qc = useQueryClient()
  const { user } = useAuth0()
  const { data, isLoading, error } = useQuery({ queryKey: ['notice-settings'], queryFn: () => api.get('/notices/settings') })
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [draft, setDraft] = useState(null)
  const [hereId, setHereId] = useState(() => readDevice())
  const [message, setMessage] = useState(null)
  const support = pushSupport()

  useEffect(() => { if (data && !draft) setDraft(data.settings) }, [data, draft])
  // The device kept here was removed (from another device, or as gone).
  const here = data?.devices?.find(d => d.id === hereId) || null

  const refresh = () => qc.invalidateQueries({ queryKey: ['notice-settings'] })
  const on = useMutation({
    mutationFn: () => turnOnHere(api, data.vapid_public_key),
    onSuccess: d => { keepDevice(d.id, user?.sub); setHereId(d.id); setMessage({ ok: true, text: 'Notices are on for this device.' }); refresh() },
    onError: e => setMessage({ ok: false, text: errText(e) }),
  })
  const off = useMutation({
    mutationFn: () => turnOffHere(api, here?.id),
    onSuccess: () => { keepDevice(null); setHereId(null); setMessage({ ok: true, text: 'Notices are off for this device.' }); refresh() },
    onError: e => setMessage({ ok: false, text: errText(e) }),
  })
  const test = useMutation({
    mutationFn: () => api.post('/notices/test', {}),
    onSuccess: r => setMessage({ ok: r.sent > 0, text: r.sent ? 'Sent a test to ' + r.sent + ' device' + (r.sent === 1 ? '' : 's') + '.' : 'The test didn\'t reach any device. Turn notices off and on again here.' }),
    onError: e => setMessage({ ok: false, text: errText(e) }),
  })
  const save = useMutation({
    mutationFn: body => api.put('/notices/settings', body),
    // What was changed while it saved stays.
    onSuccess: (r, sent) => { setDraft(d => (JSON.stringify(d) === JSON.stringify(sent) ? r.settings : d)); refresh() },
  })
  const remove = useMutation({
    mutationFn: id => api.delete('/notices/devices/' + id),
    onSuccess: (_, id) => { if (id === hereId) { keepDevice(null); setHereId(null) } refresh() },
  })

  if (isLoading || !draft) return error ? <ErrorNote error={error} /> : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.settings)
  const set = patch => setDraft(d => ({ ...d, ...patch }))
  const toggleIn = (key, value) => set({ [key]: draft[key].includes(value) ? draft[key].filter(x => x !== value) : [...draft[key], value] })

  return (
    <div className="space-y-4" data-testid="notice-settings">
      <Section title="This device" hint="A notice when one of today's tasks is due soon and when it goes late, once each, for tasks you can do. Your own reminders come here too, unless the device is shared.">
        {!support ? (
          <Note testid="notice-unsupported">This browser can&apos;t show notices. On a phone, add the app to the home screen first, or use the Macaroonie Office app.</Note>
        ) : here ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 min-h-[48px] mr-2" data-testid="notice-here-on"><Bell className="w-4 h-4" /> On for this device</span>
            <Btn onClick={() => test.mutate()} busy={test.isPending} data-testid="notice-test"><Send className="w-4 h-4" /> Send a test</Btn>
            <Btn onClick={() => off.mutate()} busy={off.isPending} data-testid="notice-off"><BellOff className="w-4 h-4" /> Turn off here</Btn>
          </div>
        ) : (
          <Btn kind="main" onClick={() => on.mutate()} busy={on.isPending} data-testid="notice-on"><Bell className="w-4 h-4" /> Turn on notices here</Btn>
        )}
        {message && <Note tone={message.ok ? 'done' : 'late'} testid="notice-message">{message.text}</Note>}
      </Section>

      <Section title="What to send">
        <Row checked={draft.enabled} onChange={v => set({ enabled: v })} label="Notices" testId="notice-enabled" hint="Off: nothing is sent to any of your devices." />
        <Row checked={draft.due_soon} onChange={v => set({ due_soon: v })} label="Due soon" testId="notice-due-soon" hint="Half an hour before a task with a time, such as a fridge check." />
        <Row checked={draft.late} onChange={v => set({ late: v })} label="Late" testId="notice-late" hint="A check missed, or yesterday's cash-up not done." />
        <Field group label="Venues" hint={draft.venue_ids.length ? null : 'None ticked: every venue.'}>
          <div className="grid sm:grid-cols-2 gap-x-6">{venues.map(v => <Check key={v.id} checked={draft.venue_ids.includes(v.id)} onChange={() => toggleIn('venue_ids', v.id)} label={v.name} />)}</div>
        </Field>
        <Field group label="About" hint={draft.areas.length ? null : 'None ticked: everything.'}>
          <div className="grid sm:grid-cols-2 gap-x-6">{data.areas.map(a => <Check key={a.key} checked={draft.areas.includes(a.key)} onChange={() => toggleIn('areas', a.key)} label={a.label} testid={'notice-area-' + a.key} />)}</div>
        </Field>
        <Field group label="Quiet hours" hint="In the venue's time. Nothing is sent between them, except a reminder you set yourself.">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input type="time" value={draft.quiet_from || ''} onChange={e => set({ quiet_from: e.target.value || null, quiet_to: draft.quiet_to || (e.target.value ? '07:00' : null) })}
              aria-label="Quiet from" data-testid="notice-quiet-from" className={cn(inputCls, 'w-auto')} />
            to
            <input type="time" value={draft.quiet_to || ''} onChange={e => set({ quiet_to: e.target.value || null, quiet_from: draft.quiet_from || (e.target.value ? '22:00' : null) })}
              aria-label="Quiet to" data-testid="notice-quiet-to" className={cn(inputCls, 'w-auto')} />
            {(draft.quiet_from || draft.quiet_to) && <Btn kind="quiet" onClick={() => set({ quiet_from: null, quiet_to: null })}>No quiet hours</Btn>}
          </div>
        </Field>
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(draft)} testid="notice-save">
          {dirty && <Btn onClick={() => setDraft(data.settings)}>Undo the changes</Btn>}
        </SaveRow>
      </Section>

      <Section title="Your devices" bodyClass={data.devices.length ? 'p-0' : undefined}>
        {!data.devices.length && <p className="text-sm text-muted-foreground">None yet. Turn notices on above, on each device you want them on.</p>}
        <ul className="divide-y bg-background empty:hidden" data-testid="notice-devices">
          {data.devices.map(d => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-2">
              {d.kind === 'app' ? <Smartphone className="w-5 h-5 shrink-0 text-muted-foreground" /> : <Monitor className="w-5 h-5 shrink-0 text-muted-foreground" />}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold break-words">{d.label || (d.kind === 'app' ? 'Macaroonie Office app' : 'Browser')}{d.id === hereId ? ', this device' : ''}</p>
                <p className={cn('text-sm', d.last_error ? 'text-amber-800' : 'text-muted-foreground')}>
                  {d.last_error ? 'The last notice didn\'t arrive: ' + d.last_error : 'Added ' + format(new Date(d.created_at), 'd MMM yyyy')}
                </p>
              </div>
              <ConfirmDelete label="Remove this device" confirmLabel="Yes, remove it" onConfirm={() => remove.mutate(d.id)} />
            </li>
          ))}
        </ul>
        <ErrorNote error={remove.error} />
      </Section>
    </div>
  )
}
