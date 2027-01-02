// What is picked in the list: a step with its boxes (StepPanel), or to read
// for someone who can't change it (StepFacts), or a part (PartPanel). Everything goes into the page's draft; the page's Save keeps it.

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react'
import { Btn, Check, Field, Pick, inputCls } from '@/components/kit'
import { PicturePick } from '@/components/media/PicturePick'
import { LIMITS, STEP_KINDS, allSteps, parseStepTime, startingWait, stepTimeText } from '@shared/work/steps.js'
import { stepFacts } from './workWords'

/** A time typed as people say it. What isn't a time stays in the box with a word, and holds Save back (onBad). */
function TimeBox({ label, hint, value, onChange, onBad, testid }) {
  const [text, setText] = useState(stepTimeText(value))
  const [typing, setTyping] = useState(false)
  const bad = Number.isNaN(parseStepTime(text))
  useEffect(() => { if (!typing && !bad) setText(stepTimeText(value)) }, [value, typing]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onBad(bad) }, [bad]) // eslint-disable-line react-hooks/exhaustive-deps
  // What was there before the typing. Half of "10 days" reads as ten minutes: text that isn't a time puts this back.
  const before = useRef(value)
  const told = useRef(onBad)
  told.current = onBad
  useEffect(() => () => told.current(false), [])
  return (
    <Field label={label} hint={hint} error={bad && !typing ? 'Type minutes, or 0:10 for ten seconds' : undefined}>
      <input value={text} inputMode="text" autoComplete="off" placeholder="not known" className={inputCls + ' tabular-nums'} data-testid={testid}
        onFocus={() => { before.current = value; setTyping(true) }} onBlur={() => setTyping(false)}
        onChange={e => { setText(e.target.value); const secs = parseStepTime(e.target.value); onChange(Number.isNaN(secs) ? before.current : secs) }} />
    </Field>
  )
}

const Moves = ({ up, down, onUp, onDown }) => (
  <>
    <Btn onClick={onUp} disabled={!up}><ArrowUp className="w-4 h-4" /> Up</Btn>
    <Btn onClick={onDown} disabled={!down}><ArrowDown className="w-4 h-4" /> Down</Btn>
  </>
)

/** The same step for someone who can read and not change it. */
export function StepFacts({ step, stations, names }) {
  return (
    <dl className="space-y-3 text-sm" data-testid="work-step-facts">
      {stepFacts(step, { station: stations.find(s => s.id === step.station_id)?.name, names }).map(([label, words]) => (
        <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium break-words">{words}</dd></div>
      ))}
      {step.picture && <div><dt className="sr-only">Picture</dt><dd><img src={step.picture} alt="" className="max-h-72 max-w-full rounded-lg border" /></dd></div>}
    </dl>
  )
}

/** write: the step was just added, so its words are typed next. */
export function StepPanel({ doc, step, stations, lines, names, write, onChange, onNudge, onCopy, onDelete, onBad }) {
  const words = useRef(null)
  useEffect(() => { if (write) words.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // A wait nobody typed goes with the kind of work: frying takes some, cutting none.
  const setKind = kind => onChange({ kind, ...(step.wait_secs === startingWait(step.kind) ? { wait_secs: startingWait(kind) } : {}) })
  const order = allSteps(doc), at = order.findIndex(s => s.id === step.id)
  const elsewhere = new Map(order.filter(s => s.id !== step.id).flatMap(s => s.takes.map(k => [k, s])))
  const toggle = key => onChange({ takes: step.takes.includes(key) ? step.takes.filter(k => k !== key) : [...step.takes, key] })
  const unique = (lines || []).filter((l, i, all) => all.findIndex(x => x.key === l.key) === i)
  const gone = step.takes.filter(k => !unique.some(l => l.key === k))
  return (
    <div className="space-y-4" data-testid="work-step-panel">
      <Field label="What happens">
        <textarea ref={words} value={step.words} onChange={e => onChange({ words: e.target.value })} rows={2} maxLength={LIMITS.words} placeholder="Fry the fillet until golden"
          className={inputCls + ' h-auto min-h-[76px] py-2'} data-testid="work-words" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Station">
          <Pick value={step.station_id || ''} onChange={v => onChange({ station_id: v || null })} className="w-full" data-testid="work-station-pick"
            options={[{ value: '', label: 'Pick a station' }, ...stations.map(s => ({ value: s.id, label: s.name }))]} />
        </Field>
        <Field label="Kind of work">
          <Pick value={step.kind} onChange={setKind} className="w-full" options={STEP_KINDS.map(k => ({ value: k.key, label: k.label }))} />
        </Field>
        <TimeBox label="Somebody's hands" value={step.hands_secs} onChange={hands_secs => onChange({ hands_secs })} onBad={bad => onBad('hands', bad)} testid="work-hands"
          hint="Minutes, or 0:10 for ten seconds. Empty if nobody knows." />
        <TimeBox label="Waiting, nobody needed" value={step.wait_secs} onChange={wait_secs => onChange({ wait_secs })} onBad={bad => onBad('wait', bad)} testid="work-wait"
          hint="Frying, resting, setting. 24 h and 2 days work too." />
      </div>
      <Field group label="Picture">
        <div className="flex items-center gap-3">
          <PicturePick url={step.picture} onChange={picture => onChange({ picture: picture || null })} scope="recipes" label="picture of this step" testId="work-picture" />
          <p className="text-sm text-muted-foreground">{step.picture ? 'Staff see it beside the step, on the phone and on paper.' : 'How it should look, or how to do it. Pick one from your Media, or drop one here.'}</p>
        </div>
      </Field>
      {(!!unique.length || !!gone.length) && (
        <Field group label="What goes in at this step">
          <div className="grid sm:grid-cols-2 gap-x-4">
            {unique.map(l => (
              <Check key={l.key} checked={step.takes.includes(l.key)} onChange={() => toggle(l.key)} label={l.name}
                hint={elsewhere.has(l.key) && !step.takes.includes(l.key) ? 'in another step' : undefined} />
            ))}
            {gone.map(k => <Check key={k} checked onChange={() => toggle(k)} label={names[k] || 'Something deleted since'} hint={lines ? 'not in the recipe any more' : undefined} />)}
          </div>
        </Field>
      )}
      <div className="flex flex-wrap gap-2">
        <Moves up={at > 0 || doc.parts[0].steps[0]?.id !== step.id} down={at < order.length - 1 || doc.parts[doc.parts.length - 1].steps.at(-1)?.id !== step.id} onUp={() => onNudge(-1)} onDown={() => onNudge(1)} />
        <Btn onClick={onCopy} disabled={order.length >= LIMITS.steps}><Copy className="w-4 h-4" /> Copy</Btn>
        <Btn onClick={onDelete} className="text-destructive" data-testid="work-delete-step"><Trash2 className="w-4 h-4" /> Delete step</Btn>
      </div>
    </div>
  )
}

export function PartPanel({ doc, part, onChange, onMove, onDelete }) {
  const at = doc.parts.findIndex(p => p.id === part.id)
  return (
    <div className="space-y-4" data-testid="work-part-panel">
      <Field label="Name of this part" hint="Such as The fish, The bun, Together.">
        <input value={part.name} onChange={e => onChange({ name: e.target.value })} maxLength={LIMITS.partName} placeholder={'Part ' + (at + 1)} className={inputCls} data-testid="work-part-name" />
      </Field>
      {at > 0 && (
        <Check checked={part.together} onChange={together => onChange({ together })} label={'At the same time as ' + (doc.parts[at - 1].name || 'part ' + at)}
          hint="Made side by side, to be ready together. Otherwise it starts when the part above is done." testid="work-together" />
      )}
      <div className="flex flex-wrap gap-2">
        <Moves up={at > 0} down={at < doc.parts.length - 1} onUp={() => onMove(at - 1)} onDown={() => onMove(at + 1)} />
        <Btn onClick={onDelete} disabled={doc.parts.length < 2} className="text-destructive"><Trash2 className="w-4 h-4" /> Delete part{part.steps.length ? ' and its ' + part.steps.length + (part.steps.length === 1 ? ' step' : ' steps') : ''}</Btn>
      </div>
    </div>
  )
}
