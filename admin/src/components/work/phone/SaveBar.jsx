// Over the phone's page while the stopwatch runs or has a time to keep, and
// while a photo is on its way or didn't arrive: always which step of what it
// is about, as the page may show another by now (useStepSaves.js).

import { useEffect, useState } from 'react'
import { Loader2, Square, Timer } from 'lucide-react'
import { Btn, ErrorNote, Note, errorText } from '@/components/kit'
import { stepTimeText, timeWords } from '@shared/work/steps.js'

/** The seconds gone by, drawn anew each second. The time itself is worked out from when it began: a phone that slept is still right. */
function Running({ from }) {
  const [, draw] = useState(0)
  useEffect(() => { const t = setInterval(() => draw(n => n + 1), 500); return () => clearInterval(t) }, [])
  return <span className="text-2xl font-bold tabular-nums" data-testid="watch-time">{stepTimeText(Math.max(0, Math.floor((Date.now() - from) / 1000))) || '0:00'}</span>
}

const stepOf = a => 'step ' + a.no + ' of ' + a.dish

export function SaveBar({ saves }) {
  const { watch, time, photo, keepTime } = saves
  const photoOf = photo.variables?.about
  if (!watch.on && !photo.isPending && !photo.error) return null
  return (
    <div className="sticky top-0 z-10 shrink-0 border-b bg-background shadow-sm divide-y" data-testid="watch">
      {watch.running && (
        <div className="flex items-center gap-3 px-4 py-3">
          <Timer className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0"><span className="block text-sm break-words">Timing {stepOf(watch.on.about)}</span><Running from={watch.on.from} /></span>
          <Btn kind="main" onClick={watch.stop} data-testid="watch-stop"><Square className="w-4 h-4" /> Stop</Btn>
        </div>
      )}
      {watch.on && !watch.running && (
        <div className="px-4 py-3 space-y-3">
          <p className="text-sm break-words" role="status"><span className="font-semibold">{timeWords(watch.on.secs)} for {stepOf(watch.on.about)}{watch.on.about.step.words ? ' (' + watch.on.about.step.words + ')' : ''}.</span>{!time.error?.gone && ' What was it?'}</p>
          {time.error?.step ? <Note testid="watch-changed">{time.error.message} Tap again to put yours in its place.</Note> : time.error && <ErrorNote error={time.error} />}
          {!time.error?.gone && (
            <div className="grid grid-cols-2 gap-2">
              <Btn onClick={() => keepTime('hands_secs')} busy={time.isPending} className="px-2" data-testid="watch-hands">Somebody&apos;s hands</Btn>
              <Btn onClick={() => keepTime('wait_secs')} busy={time.isPending} className="px-2" data-testid="watch-wait">Waiting</Btn>
            </div>
          )}
          <Btn kind="quiet" onClick={watch.clear} disabled={time.isPending} className="w-full" data-testid="watch-drop">Throw this time away</Btn>
        </div>
      )}
      {photo.isPending && <p className="px-4 py-3 text-sm flex items-center gap-2" role="status"><Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" /> Saving the photo of {stepOf(photoOf)}</p>}
      {photo.error && !photo.isPending && (
        <div className="px-4 py-3 flex items-center gap-3" role="alert" data-testid="photo-failed">
          <p className="flex-1 min-w-0 text-sm text-red-700 break-words">The photo of {stepOf(photoOf)} isn&apos;t on it. {errorText(photo.error)}{photo.error.gone ? '' : ' Take it again to put it there.'}</p>
          <Btn kind="quiet" onClick={photo.reset}>OK</Btn>
        </div>
      )}
    </div>
  )
}
