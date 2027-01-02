// One dish or job on the phone: all its steps to read, and following them one
// at a time (Follow.jsx). Opened from a station's page, that station's steps
// carry its colour. Someone who may change the steps can time them and
// photograph them here (useStepSaves.js); the rest is written in the office.
//
// API: GET /work/recipes/:id or /work/own/:id.

import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Loader2, Play } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, EmptyPage, ErrorNote, Note, Section } from '@/components/kit'
import { allSteps, partName, stationHex, stepNo, timesOf } from '@shared/work/steps.js'
import { makesWords, stepsWords } from '@shared/work/book.js'
import { StationTag } from '../parts'
import { KIND_WORDS, partHint, stepTime, totalSays } from '../workWords'
import { Follow } from './Follow'

/** which: { recipeId } or { workId }; at: the step being followed; station: the one it was opened from. */
export function PhoneProcess({ which, at, station, perm, saves, back, onStep, onAll }) {
  const api = useApi()
  const id = which.recipeId || which.workId
  const path = (which.recipeId ? '/work/recipes/' : '/work/own/') + id
  const key = ['work', 'one', id]
  const { data: one, error } = useQuery({ queryKey: key, queryFn: () => api.get(path) })

  if (error && !one) return <div className="p-4 space-y-3">{back}<ErrorNote error={error} /></div>
  if (!one) return <div className="p-4"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
  const doc = one.work?.doc || one.head_doc
  if (!doc || !allSteps(doc).length) return <div className="p-4 space-y-3">{back}<EmptyPage title="No steps yet" text={'Nobody has written how ' + one.name + ' is made. That is done in the office, on How we work.'} /></div>

  const canChange = perm.canManage && !!one.work
  const step = at && allSteps(doc).find(s => s.id === at)
  if (step) {
    return (
      <div className="min-h-full flex flex-col">
        <div className="px-4 pt-1 flex items-center gap-2"><Btn kind="quiet" className="-ml-3" onClick={onAll} data-testid="follow-all">All steps</Btn><span className="flex-1 min-w-0 text-sm font-semibold text-right truncate">{one.name}</span></div>
        <Follow one={one} doc={doc} step={step} onGo={onStep} onDone={onAll} canChange={canChange} saves={saves}
          about={{ path, id, own: !!which.workId, dish: one.name, no: stepNo(doc, step.id), step }} />
      </div>
    )
  }

  const byId = new Map(one.stations.map(s => [s.id, s])), times = timesOf(doc), total = totalSays(times), makes = makesWords(one.recipe)
  const here = station && byId.get(station), mine = here ? allSteps(doc).filter(s => s.station_id === station) : []
  let no = 0
  return (
    <div className="p-4 space-y-4" data-testid="phone-process">
      {back}
      <div className="space-y-1">
        <div className="flex items-start gap-3">
          <h2 className="flex-1 min-w-0 text-xl font-bold break-words">{one.name}</h2>
          {one.draft && <Chip tone="due" className="mt-1" testid="phone-draft">Draft</Chip>}
        </div>
        <p className="text-sm text-muted-foreground">{[KIND_WORDS[one.kind], total.clock && total.clock + ' from start to ready', makes && 'the amounts make ' + makes].filter(Boolean).join(' · ')}</p>
      </div>
      {!one.work && <Note tone="info">It is made as {one.recipe.head.name} is.</Note>}
      {one.draft && <Note>Nobody has checked these steps yet.</Note>}
      {one.recipe?.photo_url && <img src={one.recipe.photo_url} alt={one.name} className="w-full max-h-64 object-contain rounded-xl border bg-background" />}
      <Btn kind={saves.watch.running ? 'plain' : 'main'} className="w-full h-14 text-base" onClick={() => onStep((mine[0] || allSteps(doc)[0]).id)} data-testid="follow-start"><Play className="w-5 h-5" /> Follow the steps{mine.length && mine[0] !== allSteps(doc)[0] ? ' from step ' + stepNo(doc, mine[0].id) : ''}</Btn>
      {!!mine.length && <p className="text-sm">At {here.name}: {stepsWords(mine.map(s => stepNo(doc, s.id)))}.</p>}
      {doc.parts.map((p, i) => (
        <Section key={p.id} title={doc.parts.length > 1 || p.name ? partName(doc, p.id) : 'Steps'} hint={partHint({ together: p.together, above: i ? partName(doc, doc.parts[i - 1].id) : '', time: times.parts[i] }) || undefined} bodyClass="p-0 space-y-0 divide-y">
          {p.steps.map(s => {
            no += 1
            return (
              // kit-ok: the whole row is one tap target
              <button key={s.id} type="button" onClick={() => onStep(s.id)} data-testid="phone-step" style={{ boxShadow: here && s.station_id === station ? 'inset 6px 0 0 ' + stationHex(here.colour) : undefined }}
                className="w-full min-h-[64px] px-3 py-3 flex items-center gap-3 text-left touch-manipulation hover:bg-muted">
                <span className="w-6 shrink-0 text-right text-base font-bold tabular-nums">{no}</span>
                <span className="flex-1 min-w-0 space-y-1.5">
                  <span className="block text-base font-medium leading-snug break-words">{s.words || 'Nobody has written this step yet'}</span>
                  <span className="flex flex-wrap items-center gap-2"><StationTag station={byId.get(s.station_id)} /><span className="text-sm text-muted-foreground tabular-nums">{stepTime(s)}</span></span>
                </span>
                {s.picture ? <img src={s.picture} alt="" loading="lazy" className="w-16 h-16 shrink-0 rounded-lg border object-cover" /> : <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              </button>
            )
          })}
        </Section>
      ))}
    </div>
  )
}
