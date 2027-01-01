// src/components/pos/DeviceUpdatesSection.jsx
//
// Store tech > Device updates (/pos/updates, migration 216): how often this
// venue's tills, kiosks, kitchen screens and signage screens ask the server for
// changes. Pushes bring most changes at once; these asks are the safety net,
// so asking less often eases the load on the server and a weak connection.
// One explicit Save; Use these at every venue copies what is saved to the rest.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { PULL_TIMES, PULL_PRESETS, pullTimes, presetOf, asksPerHour } from '@shared/pos/pullTimes.js'
import { Ask, Btn, Field, Note, Pick, SaveRow, Section, Segmented } from '@/components/kit'
import { useDraft } from './shared'
import { TechPage } from './TechPage'
import { changedOnly } from './tillWords'
import { everyWords, list, updatesSentence } from '@shared/deviceWords.js'

// The choices each time offers (seconds), always including its default.
const CHOICES = {
  content: [60, 120, 180, 300, 600, 900, 1800, 3600],
  live: [0, 10, 15, 30, 60, 120, 300, 600],
  screen: [30, 60, 120, 300, 600, 900, 1800, 3600],
  board: [5, 10, 15, 30, 60, 120, 300],
}
const PRESET_HINTS = {
  standard: 'A change shows within a minute or two, even on a device that missed being told.',
  lighter: 'A change a device missed can take a few minutes to show.',
  lightest: 'For a weak connection. Prices and sold out dishes reach a device only when it is told.',
}
const words = secs => (!secs ? 'Only when told of a change' : 'E' + everyWords(secs).slice(1))

function Updates({ venueId, setup, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = useMemo(() => pullTimes(setup.settings?.pull), [setup.settings?.pull])
  const { form, set, dirty, reset } = useDraft(saved)
  const [asking, setAsking] = useState(false)

  const save = useMutation({
    mutationFn: pull => api.patch(`/pos/venues/${venueId}/settings`, { pull: changedOnly(saved, pull) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }),
  })
  const everywhere = useMutation({
    mutationFn: pull => api.post('/pos/pull-times/everywhere', { pull }),
    onSuccess: () => { setAsking(false); qc.invalidateQueries({ queryKey: ['pos-setup'] }) },
  })
  const change = patch => { set(patch); everywhere.reset() }

  // Signage screens of this venue, for the estimate (needs Digital signage view;
  // without it the estimate leaves them out).
  const screens = useQuery({
    queryKey: ['screens-list'],
    queryFn: () => api.get('/screens/screens'),
    retry: false,
    staleTime: 60_000,
  })
  const venueScreens = (screens.data?.screens || []).filter(s => s.venue_id === venueId && s.paired).length
  const devices = (setup.devices || []).filter(d => d.paired && !d.revoked_at)
  const count = kind => devices.filter(d => (d.kind || 'terminal') === kind).length
  const rows = [
    { one: 'till', many: 'tills', n: count('terminal'), kind: 'terminal' },
    { one: 'kiosk', many: 'kiosks', n: count('kiosk'), kind: 'kiosk' },
    { one: 'kitchen screen', many: 'kitchen screens', n: count('kds'), kind: 'kds' },
    ...(screens.data ? [{ one: 'signage screen', many: 'signage screens', n: venueScreens, kind: 'screen' }] : []),
  ].filter(r => r.n > 0)
  const perHour = pull => Math.round(rows.reduce((sum, r) => sum + r.n * asksPerHour(pull, r.kind), 0)).toLocaleString('en-GB')
  const preset = presetOf(form)

  return (
    <TechPage says={updatesSentence(saved)}>
      <Section title="How often devices check" hint="A menu published, a dish sold out, a setting saved: devices are told as it happens. They also check now and then, in case they missed it.">
        <Field group label="Check" hint={PRESET_HINTS[preset] || 'Your own times, picked below.'}>
          <Segmented value={preset} onChange={k => change({ ...PULL_PRESETS.find(p => p.key === k).values })} label="How often devices check"
            options={PULL_PRESETS.map(p => ({ value: p.key, label: p.label, testid: 'pull-preset-' + p.key }))} />
        </Field>
        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-4">
          {PULL_TIMES.map(def => {
            const opts = [...new Set([...CHOICES[def.key], def.default, form[def.key]])].sort((a, b) => a - b)
            return (
              <div key={def.key} data-testid={'pull-' + def.key}>
                <Field label={def.label} hint={def.devices}>
                  <Pick className="w-full" label={def.label} value={form[def.key]} onChange={v => change({ [def.key]: Number(v) })}
                    options={opts.map(v => ({ value: v, label: words(v) + (v === def.default ? ' (standard)' : '') }))} />
                </Field>
              </div>
            )
          })}
        </div>
        {rows.length > 0 && (
          <p className="text-sm" data-testid="pull-estimate">
            The {list(rows.map(r => r.n + ' ' + (r.n === 1 ? r.one : r.many)))} here check about <b>{perHour(form)}</b> times an hour in all
            {perHour(form) !== perHour(saved) && <>, and {perHour(saved)} now</>}. Orders, payments and kitchen taps go at once and aren't counted.
          </p>
        )}
        {canManage && (
          <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(form)} testid="pull-save">
            {dirty && <Btn onClick={reset} disabled={save.isPending}>Undo changes</Btn>}
            {!dirty && !asking && <Btn onClick={() => { everywhere.reset(); setAsking(true) }} data-testid="pull-everywhere">Use these at every venue</Btn>}
          </SaveRow>
        )}
        {asking && !dirty && (
          <Ask title="Use these times at every venue?" text="The tills, kiosks, kitchen screens and signage screens at every venue change to them. Any times of their own are replaced."
            yes="Yes, every venue" danger={false} busy={everywhere.isPending} error={everywhere.error} onYes={() => everywhere.mutate(saved)} onNo={() => setAsking(false)} testid="pull-everywhere" />
        )}
        {everywhere.isSuccess && !dirty && (
          <Note tone="done" testid="pull-everywhere-done">{everywhere.data.venues === 1 ? 'Saved at the one venue you have.' : 'Saved at all ' + everywhere.data.venues + ' venues.'}</Note>
        )}
      </Section>
    </TechPage>
  )
}

export function DeviceUpdatesSection(props) {
  return <Updates key={props.venueId} {...props} />
}
