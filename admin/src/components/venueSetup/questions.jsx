// src/components/venueSetup/questions.jsx
//
// Pepper's questions about a new venue (when the venue setup asked Pepper to
// fill it in): answer each, leave any to Pepper, or skip them all.

import { useEffect, useMemo, useState } from 'react'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { areaLabel } from '@shared/storeOpening.js'
import { Btn, Check, DateButton, Section, Segmented, inputCls } from '@/components/kit'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { cn } from '@/lib/utils'
import { plural } from './setupWords'

function initialAnswers(questions) {
  return Object.fromEntries(questions.map(q => [q.id, q.suggested || '']))
}

function QuestionInput({ q, value, onChange, disabled }) {
  if (q.kind === 'choice' || q.kind === 'yesno') {
    const options = q.kind === 'yesno' ? [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] : q.options
    return (
      <Segmented label={q.text} value={value} disabled={disabled} onChange={v => onChange(v === value ? '' : v)}
        options={options.map(o => ({ value: o.value, label: o.label + (q.suggested === o.value ? ' (suggested)' : '') }))} />
    )
  }
  if (q.kind === 'multi') {
    const picked = value ? value.split(' | ') : []
    return (
      <div role="group" aria-label={q.text}>
        {q.options.map(o => (
          <Check key={o.value} label={o.label} checked={picked.includes(o.value)} disabled={disabled}
            onChange={on => onChange((on ? [...picked, o.value] : picked.filter(x => x !== o.value)).join(' | '))} />
        ))}
      </div>
    )
  }
  if (q.kind === 'date') return <DateButton label={q.text} value={value || ''} onChange={onChange} disabled={disabled} />
  const box = { value: value || '', onChange: e => onChange(e.target.value), disabled, 'aria-label': q.text }
  if (q.kind === 'time') return <input type="time" {...box} className={cn(inputCls, 'w-40')} />
  if (q.kind === 'number') return <input type="text" inputMode="decimal" {...box} placeholder={q.suggested || ''} className={cn(inputCls, 'w-40')} />
  return <textarea {...box} rows={2} placeholder={q.suggested || ''} className={cn(inputCls, 'h-auto py-2 resize-y')} />
}

/** `busy`: Pepper is reading the answers; they stay here, so a send that fails loses nothing. */
export function QuestionsCard({ opening, onAnswer, readOnly, busy }) {
  const [answers, setAnswers] = useState(() => initialAnswers(opening.questions))
  const [leave, setLeave] = useState({})
  useEffect(() => { setAnswers(initialAnswers(opening.questions)); setLeave({}) }, [opening.questions])
  const byArea = useMemo(() => {
    const m = new Map()
    for (const q of opening.questions) (m.get(q.area) || m.set(q.area, []).get(q.area)).push(q)
    return [...m.entries()]
  }, [opening.questions])
  useUnsavedWork(!readOnly && !busy && opening.questions.some(q => (answers[q.id] || '') !== (q.suggested || '')))
  const send = all => onAnswer(Object.fromEntries(opening.questions.map(q => [q.id, all || leave[q.id] ? '' : (answers[q.id] || '')])))
  return (
    <Section title={ASSISTANT_NAME + ' has ' + plural(opening.questions.length, 'question')} bodyClass="space-y-5"
      hint={'Answer what you know and leave the rest to ' + ASSISTANT_NAME + '. It asks at most ' + opening.max_rounds + ' times.'}>
      <div className="space-y-5" data-testid="nl-questions">
        {byArea.map(([area, qs]) => (
          <div key={area} className="space-y-3">
            <h3 className="text-base font-extrabold">{areaLabel(area)}</h3>
            {qs.map(q => (
              <div key={q.id} className="rounded-lg bg-background p-4 space-y-2" data-testid="nl-question" data-kind={q.kind}>
                <p className="font-semibold text-sm">{q.text}</p>
                {q.why && <p className="text-sm text-muted-foreground">{q.why}</p>}
                {!leave[q.id] && <QuestionInput q={q} value={answers[q.id]} onChange={v => setAnswers(a => ({ ...a, [q.id]: v }))} disabled={readOnly} />}
                <Check label={'Leave it to ' + ASSISTANT_NAME} checked={!!leave[q.id]} disabled={readOnly} onChange={on => setLeave(l => ({ ...l, [q.id]: on }))} />
              </div>
            ))}
          </div>
        ))}
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <Btn kind="next" onClick={() => send(false)} data-testid="nl-send-answers">Send answers</Btn>
            <Btn onClick={() => send(true)} data-testid="nl-skip-questions">Leave them all to {ASSISTANT_NAME}</Btn>
          </div>
        )}
      </div>
    </Section>
  )
}
