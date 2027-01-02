// The group's stations (How we work, Stations tab): named places of work or
// storage, in the order the work goes through them. One Save for the list.
// Each opens its own page (StationPage.jsx).
// API: GET and PUT /work/stations (the whole list, with its version).

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Loader2, MapPin, Plus, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { othersSaved } from '@/components/layout/designer'
import { Btn, EmptyPage, ErrorNote, IconBtn, Note, Pick, SaveRow, Section, SortableRows, inputCls } from '@/components/kit'
import { LIMITS, STARTER_STATIONS, STATION_COLOURS, STATION_TYPES, stationHex } from '@shared/work/steps.js'
import { StationTag } from './parts'

let n = 0
const fresh = s => ({ id: 'new-' + ++n, type: 'work', colour: STATION_COLOURS[n % STATION_COLOURS.length].key, used_by: 0, ...s })
const same = (a, b) => JSON.stringify(a.map(s => [s.id, s.name.trim(), s.type, s.colour])) === JSON.stringify(b.map(s => [s.id, s.name, s.type, s.colour]))

/** onOpen(id): a station's own page. */
export default function Stations({ perm, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = perm
  const { data, isLoading, error } = useQuery({ queryKey: ['work', 'stations'], queryFn: () => api.get('/work/stations') })
  const [list, setList] = useState(null)   // null: nothing changed here
  const rows = list || data?.stations || []
  const dirty = !!list && !same(list, data?.stations || [])
  // The version the list on screen was made from goes with the save: theirs is never written over unseen.
  const from = useRef(null)
  const [others, setOthers] = useState(false)
  const change = fn => { if (!list) from.current = data.version; setList(l => fn(l || data.stations)) }
  const forget = () => { setList(null); setOthers(false) }
  const patch = (id, p) => change(l => l.map(s => (s.id === id ? { ...s, ...p } : s)))

  const save = useMutation({
    mutationFn: stations => api.put('/work/stations', {
      version: from.current, stations: stations.map(({ id, name, type, colour }) => ({ ...(id.startsWith('new-') ? {} : { id }), name: name.trim(), type, colour })),
    }),
    onSuccess: res => {
      qc.setQueryData(['work', 'stations'], old => ({ ...old, ...res }))
      forget()
      qc.invalidateQueries({ queryKey: ['work'] })
    },
    onError: e => { if (e.body?.code === 'stale') qc.invalidateQueries({ queryKey: ['work', 'stations'] }) },
  })
  const noName = rows.some(s => !s.name.trim())
  // The kitchen screens' names nobody has here yet.
  const have = new Set(rows.map(s => s.name.trim().toLowerCase()))
  const kitchen = (data?.kitchen_names || []).filter(k => !have.has(k.toLowerCase()))

  // The server's list came back changed under what is typed here: say so, and only then may a save take its place.
  useEffect(() => {
    if (!list || !data || data.version === from.current) return
    if (same(list, data.stations)) { forget(); return }
    from.current = data.version
    setOthers(true)
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
  if (error) return <ErrorNote error={error} />
  const goneWith = list ? data.stations.filter(s => s.has_page && !rows.some(r => r.id === s.id)) : []
  const addNames = names => change(l => [...l, ...names.map(name => fresh({ name }))])

  return (
    <div className="space-y-4 max-w-5xl" data-testid="work-stations">
      <p className="text-sm max-w-3xl">A station is a place in your restaurants where something is done or kept, such as Fry, Fridge or Pass. They are the same for every venue, and each step of a dish happens at one.</p>
      {!rows.length && canManage && (
        <EmptyPage icon={MapPin} title="No stations yet" text="Start with the usual ones and change their names, or add your own." testid="work-no-stations">
          <Btn kind="main" onClick={() => change(() => STARTER_STATIONS.map(fresh))} data-testid="work-starters">Start with the usual ones</Btn>
          {!!kitchen.length && <Btn onClick={() => addNames(kitchen)}>Use my kitchen screens' names</Btn>}
          <Btn onClick={() => addNames([''])}><Plus className="w-4 h-4" /> Add my own</Btn>
        </EmptyPage>
      )}
      {!rows.length && !canManage && <EmptyPage icon={MapPin} title="No stations yet" text="Nobody has named them." />}
      {!!rows.length && (
        <Section title="Your stations" hint={canManage ? 'In the order the work goes through them. Drag to change it.' : undefined}>
          <SortableRows items={rows} locked={!canManage} onReorder={ids => change(l => ids.map(id => l.find(s => s.id === id)))}
            renderItem={s => (canManage ? (
              <div className="flex flex-wrap items-center gap-2 py-1" data-testid="work-station">
                <span className="w-4 h-9 rounded-md shrink-0" style={{ backgroundColor: stationHex(s.colour) }} aria-hidden="true" />
                <input value={s.name} onChange={e => patch(s.id, { name: e.target.value })} maxLength={LIMITS.stationName} aria-label="Station name" placeholder="Its name"
                  autoFocus={s.id.startsWith('new-') && !s.name && list?.[list.length - 1]?.id === s.id} className={inputCls + ' flex-1 min-w-[9rem] w-auto'} />
                <Pick value={s.type} onChange={type => patch(s.id, { type })} label={'What ' + (s.name || 'it') + ' is for'} options={STATION_TYPES.map(t => ({ value: t.key, label: t.label }))} className="w-[11.5rem]" />
                <Pick value={s.colour} onChange={colour => patch(s.id, { colour })} label={'Colour of ' + (s.name || 'the station')} options={STATION_COLOURS.map(c => ({ value: c.key, label: c.label }))} className="w-[6.75rem]" />
                <span className="text-sm text-muted-foreground w-[5.5rem] text-right tabular-nums">{s.used_by ? 'used in ' + s.used_by : 'not used'}</span>
                <Btn onClick={() => onOpen(s.id)} disabled={s.id.startsWith('new-')} aria-label={'Its page: ' + (s.name || 'this station')} data-testid="work-station-open"><BookOpen className="w-4 h-4" /> Its page</Btn>
                <IconBtn icon={Trash2} danger label={s.used_by ? (s.name + ' is used in steps, so it stays') : 'Take ' + (s.name || 'it') + ' off the list'} disabled={!!s.used_by}
                  onClick={() => change(l => l.filter(x => x.id !== s.id))} />
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 min-h-[48px]" data-testid="work-station">
                <StationTag station={s} /><span className="flex-1 text-sm text-muted-foreground">{STATION_TYPES.find(t => t.key === s.type)?.label}</span>
                <Btn onClick={() => onOpen(s.id)} aria-label={'Its page: ' + (s.name || 'this station')} data-testid="work-station-open"><BookOpen className="w-4 h-4" /> Its page</Btn>
              </div>
            ))} />
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Btn onClick={() => addNames([''])} disabled={rows.length >= LIMITS.stations} data-testid="work-add-station"><Plus className="w-4 h-4" /> Add a station</Btn>
              {!!kitchen.length && <Btn kind="quiet" onClick={() => addNames(kitchen)}>Add from my kitchen screens: {kitchen.slice(0, 3).join(', ')}{kitchen.length > 3 ? ' and ' + (kitchen.length - 3) + ' more' : ''}</Btn>}
            </div>
          )}
          {!!goneWith.length && <Note testid="work-stations-pages">{goneWith.map(s => s.name).join(', ')}: what {goneWith.length === 1 ? 'its page says' : 'their pages say'} goes too when you save.</Note>}
          {canManage && dirty && others && <Note testid="work-stations-others">{othersSaved('the stations', 'Save stations')}</Note>}
          {canManage && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(list)} disabled={noName} label="Save stations"
            refused={noName && <span className="text-amber-800">Give every station a name first</span>} testid="work-stations-save">
            {dirty && <Btn kind="quiet" onClick={() => { forget(); save.reset() }}>Discard changes</Btn>}
          </SaveRow>}
        </Section>
      )}
    </div>
  )
}
