// src/components/stock/PrepList.jsx
//
// "To do today" on the Stock page's Prep tab (docs/PROCESS_FLOWS.md step 8,
// migration 451): what to make, take out to thaw, open, cut or put out, a
// station at a time. A line's button opens the batch window (a prep recipe kept
// as stock) or the label window, filled in: logging it there is what does the
// line. Count says how many are really there when the labels are wrong. The
// figures are shared/prepList.js's, worked out by the API.
//
//   PrepList({ venueId, onLog })   onLog(line): open its window
//   useSuggested(venueId)         what sales say to have ready, for the list and for the settings
//   API GET /api/stock/venues/:id/prep-list, GET .../prep-levels/suggested, PUT .../prep-list/:levelId/count

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, ErrorNote, Field, NumberBox, Section, btnCls } from '@/components/kit'
import { HowItWorks } from '@/components/stock/shared'
import { prepCheck, prepDay, prepDo, prepDue, prepHere, prepListSays, prepStations, prepSuggest, prepThere } from '@/components/stock/stockWords'
import { STATES } from '@shared/foodKeeps.js'

// Under the containers' own query, so that whatever changes them asks for this again.
const keyOf = venueId => ['stock', venueId, 'ready', 'prep-list']

/** It reads weeks of sales: nothing waits for it, and nothing is said where it fails. */
export function useSuggested(venueId, enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: ['stock', venueId, 'prep-levels', 'suggested'], queryFn: () => api.get(`/stock/venues/${venueId}/prep-levels/suggested`), enabled: !!venueId && enabled, staleTime: 10 * 60_000, refetchInterval: 10 * 60_000 }).data?.levels || null
}

function CountBox({ venueId, line, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [n, setN] = useState(prepHere(line))
  const save = useMutation({
    mutationFn: left => api.put(`/stock/venues/${venueId}/prep-list/${line.level_id}/count`, { day: line.day, left }),
    onSuccess: list => { qc.setQueryData(keyOf(venueId), list); onClose() },
    onError: () => qc.invalidateQueries({ queryKey: keyOf(venueId) }),
  })
  return (
    <div className="rounded-xl bg-muted px-4 py-3 space-y-3" data-testid="prep-count-box">
      <Field label={line.ahead ? 'How many will there be for ' + prepDay(line) + '?' : 'How many are there?'} hint="Half a tub is 0.5. What is labelled after this is added to it.">
        <NumberBox value={n} decimals={1} max={999} onChange={setN} ariaLabel={'How many of ' + line.name} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Btn busy={save.isPending} disabled={n == null} onClick={() => save.mutate(n)} data-testid="prep-count-save">Save</Btn>
        {line.from === 'count' && <Btn disabled={save.isPending} onClick={() => save.mutate(null)} data-testid="prep-count-clear">Go by the labels again</Btn>}
        <Btn kind="quiet" disabled={save.isPending} onClick={onClose}>Cancel</Btn>
      </div>
      <ErrorNote error={save.error} />
    </div>
  )
}

const CHIP = { late: { tone: 'late', word: 'Late' }, check: { tone: 'due', word: 'Check' }, done: { tone: 'done', word: 'Done' } }

function Line({ venueId, l, clock, can, suggested, onLog }) {
  const [counting, setCounting] = useState(false)
  const left = l.key === 'todo' || l.key === 'late'
  const check = prepCheck(l, clock)
  const suggest = prepSuggest(l, suggested)
  return (
    <div className="px-4 py-3 text-sm space-y-2" data-testid="prep-line" data-name={l.name} data-state={l.key}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex-1 min-w-[12rem]">
          <p className="font-semibold">{l.name}{l.state === 'made' ? '' : ', ' + STATES[l.state].past}</p>
          {left && <p className="font-medium">{prepDue(l, clock)}</p>}
          <p className="text-[13px] text-muted-foreground">{prepThere(l, clock)}{suggest && ' ' + suggest}{l.each_qty ? ' Each holds ' + l.each_qty + ' ' + l.each_unit + '.' : ''}</p>
          {check && <p className="text-[13px] font-medium text-amber-800" data-testid="prep-line-check">{check}</p>}
        </div>
        {l.key !== 'todo' && <Chip tone={CHIP[l.key].tone} testid="prep-line-state">{CHIP[l.key].word}</Chip>}
        {can && !counting && <Btn kind="quiet" onClick={() => setCounting(true)} aria-label={'Count ' + l.name} data-testid="prep-line-count">Count</Btn>}
        {left && (can ? <Btn onClick={() => onLog(l)} aria-label={prepDo(l) + ' of ' + l.name} data-testid="prep-line-do">{prepDo(l)}<ArrowRight className="w-4 h-4" /></Btn> : <span className="font-semibold" data-testid="prep-line-do">{prepDo(l)}</span>)}
      </div>
      {counting && <CountBox venueId={venueId} line={l} onClose={() => setCounting(false)} />}
    </div>
  )
}

export function PrepList({ venueId, onLog }) {
  const api = useApi()
  const { data, error } = useQuery({ queryKey: keyOf(venueId), queryFn: () => api.get(`/stock/venues/${venueId}/prep-list`), enabled: !!venueId, refetchInterval: 60_000 })
  const suggested = useSuggested(venueId, !!data?.lines.length)
  if (error) return <ErrorNote error={error} />
  // Nothing is set up: whoever can set it up is told of it, and nobody else has a use for it.
  if (!data || (!data.levels && !data.can_manage)) return null
  const clock = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: data.zone })
  const stations = prepStations(data.lines.filter(l => l.key !== 'done'))
  const done = data.lines.filter(l => l.key === 'done')
  const row = l => <Line key={l.level_id + l.day} venueId={venueId} l={l} clock={clock} can={data.can_log} suggested={suggested} onLog={onLog} />
  const settings = <Link to="/stock?tab=settings&part=levels" className={btnCls('plain', 'h-12')} data-testid="prep-list-settings">{data.levels ? 'Change the amounts' : 'Say how much to have ready'}</Link>
  if (!data.levels) {
    return (
      <Section title="To do today" testid="prep-list">
        <p className="text-sm">Say how many tubs or trays you want ready each day. This then shows what to make, thaw, open and cut, and how many of it you already have.</p>
        {settings}
      </Section>
    )
  }
  return (
    <Section title="To do today" hint={prepListSays(data, clock)} bodyClass="p-0 space-y-0" testid="prep-list" actions={data.can_manage && settings}>
      <div className="divide-y">
        {stations.map(s => (
          <div key={s.id || 'none'} className="divide-y" data-testid="prep-station" data-name={s.name || ''}>
            {(s.name || stations.length > 1) && <h3 className="px-4 pt-4 pb-2 text-base font-bold">{s.name || 'No station'}</h3>}
            {s.lines.map(row)}
          </div>
        ))}
        {!stations.length && <p className="p-4 text-sm text-muted-foreground" data-testid="prep-list-none">{done.length ? 'Everything is done.' : 'Nothing is wanted for today.'}</p>}
        {done.length > 0 && <div className="px-4 py-2"><HowItWorks label={'Done (' + done.length + ')'} testid="prep-list-done"><div className="-mx-4 divide-y">{done.map(row)}</div></HowItWorks></div>}
      </div>
    </Section>
  )
}
