// Following the steps on the phone, one at a time: the picture, what to do in
// big letters, where, what goes in, how long. Back and Next are always under
// the thumb. Someone who may change the steps can time one here and take its
// photo.

import { useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, Camera, Check, Timer } from 'lucide-react'
import { Btn } from '@/components/kit'
import { photoCapture } from '@/lib/officeApp'
import { allSteps, partName } from '@shared/work/steps.js'
import { goesIn } from '@shared/work/book.js'
import { StationTag } from '../parts'
import { stepTimeWords, timeMissing } from '../workWords'

/** The screen stays on while the steps are followed: nobody's hands are free to wake it. Where the phone can't, it just sleeps. */
function useAwake() {
  useEffect(() => {
    let lock = null, left = false
    const ask = () => {
      if (document.visibilityState !== 'visible' || !navigator.wakeLock) return
      navigator.wakeLock.request('screen').then(l => { if (left) l.release(); else lock = l }, () => {})
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => { left = true; document.removeEventListener('visibilitychange', ask); lock?.release().catch(() => {}) }
  }, [])
}

/** canChange: the steps are this process's own and the person may change them. saves: useStepSaves(); about: this step, as it takes it. */
export function Follow({ one, doc, step, onGo, onDone, canChange, saves, about }) {
  const { watch, photo } = saves
  useAwake()
  const file = useRef(null)
  const steps = allSteps(doc), at = steps.findIndex(s => s.id === step.id), next = steps[at + 1]
  const part = doc.parts.find(p => p.steps.some(s => s.id === step.id)), partAt = doc.parts.indexOf(part)
  const inIt = goesIn(doc, step, one.lines, one.names), times = stepTimeWords(step), missing = timeMissing(step)
  const where = (doc.parts.length > 1 || part.name) && partName(doc, part.id) + (part.together && partAt ? ', at the same time as ' + partName(doc, doc.parts[partAt - 1].id) : '')
  return (
    <div className="flex-1 flex flex-col" data-testid="follow" data-step={step.id}>
      <div className="h-1.5 bg-muted shrink-0" aria-hidden="true"><div className="h-full bg-foreground" style={{ width: ((at + 1) / steps.length) * 100 + '%' }} /></div>
      <div className="flex-1 p-4 space-y-4">
        <div className="flex items-center gap-3">
          <p className="flex-1 min-w-0 text-sm text-muted-foreground break-words">Step {at + 1} of {steps.length}{where && <span className="block">{where}</span>}</p>
          <StationTag station={one.stations.find(s => s.id === step.station_id)} className="text-sm px-3 min-h-9" />
        </div>
        {step.picture && <img src={step.picture} alt="" className="w-full max-h-[45vh] object-contain rounded-xl border bg-background" data-testid="follow-picture" />}
        {/* Next keeps the focus, so a screen reader hears here what the step says. */}
        <p className="sr-only" aria-live="polite">{'Step ' + (at + 1) + '. ' + (step.words || 'Nobody has written this step yet.')}</p>
        <p className="text-2xl leading-snug font-bold break-words" data-testid="follow-words">{step.words || 'Nobody has written this step yet.'}</p>
        {!!inIt.length && (
          <div className="rounded-xl border bg-background divide-y" data-testid="follow-in">
            {inIt.map(x => (
              <p key={x.key} className="flex items-baseline gap-3 px-4 py-3 text-base"><span className="flex-1 min-w-0 break-words">{x.name}</span><span className="text-right font-semibold tabular-nums">{x.amount || (x.shared && <span className="text-sm font-normal text-muted-foreground">also in another step</span>)}</span></p>
            ))}
          </div>
        )}
        {times && <p className="text-base" data-testid="follow-time">{times}</p>}
        {canChange && (
          <div className="space-y-2">
            {missing && <p className="text-sm text-muted-foreground" data-testid="follow-missing">{missing}</p>}
            <div className="flex flex-wrap gap-2">
              {!watch.on && <Btn onClick={() => watch.start(about)} data-testid="follow-time-it"><Timer className="w-4 h-4" /> {missing ? 'Time it' : 'Time it again'}</Btn>}
              <Btn onClick={() => file.current?.click()} disabled={photo.isPending} data-testid="follow-photo"><Camera className="w-4 h-4" /> {step.picture ? 'Take another photo' : 'Take a photo'}</Btn>
            </div>
            <input ref={file} type="file" accept="image/*" capture={photoCapture()} className="hidden" data-testid="follow-photo-input"
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) saves.takePhoto(about, f) }} />
          </div>
        )}
      </div>
      <div className="sticky bottom-0 grid grid-cols-2 gap-2 border-t bg-background p-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        <Btn onClick={() => onGo(steps[at - 1].id)} disabled={!at} className="h-14 text-base" data-testid="follow-back"><ArrowLeft className="w-5 h-5" /> Back</Btn>
        {next
          ? <Btn kind={watch.running ? 'plain' : 'main'} onClick={() => onGo(next.id)} className="h-14 text-base" data-testid="follow-next">Next <ArrowRight className="w-5 h-5" /></Btn>
          : <Btn kind={watch.running ? 'plain' : 'main'} onClick={onDone} className="h-14 text-base" data-testid="follow-done"><Check className="w-5 h-5" /> Done</Btn>}
      </div>
    </div>
  )
}
