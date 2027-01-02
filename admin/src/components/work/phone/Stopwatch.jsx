// The stopwatch of the phone's page: it times one step while somebody does
// it, and saves what it says as that step's hands or wait. It goes on while
// the next steps are read (the fish fries, the bun is cut), so it belongs to
// the process, not to the step on screen.
//
//   const watch = useStopwatch()
//   watch.on        null, or { stepId, from, secs }: secs null while it runs
//   <StopwatchBar watch={watch} ...>   over the page while it runs or is to save

import { useEffect, useState } from 'react'
import { Square, Timer } from 'lucide-react'
import { Btn, ErrorNote } from '@/components/kit'
import { stepTimeText, timeWords } from '@shared/work/steps.js'
import { timed } from '../workWords'

export function useStopwatch() {
  const [on, setOn] = useState(null)
  return {
    on, running: !!on && on.secs == null,
    start: stepId => setOn({ stepId, from: Date.now(), secs: null }),
    stop: () => setOn(w => w && { ...w, secs: timed(w.from, Date.now()) }),
    clear: () => setOn(null),
  }
}

/** The seconds gone by, drawn anew each second. The time itself is worked out from when it began: a phone that slept is still right. */
function Running({ from }) {
  const [, draw] = useState(0)
  useEffect(() => { const t = setInterval(() => draw(n => n + 1), 500); return () => clearInterval(t) }, [])
  return <span className="text-2xl font-bold tabular-nums" data-testid="watch-time">{stepTimeText(Math.max(0, Math.floor((Date.now() - from) / 1000))) || '0:00'}</span>
}

/** name: "Step 3"; onSave(field): 'hands_secs' or 'wait_secs'. */
export function StopwatchBar({ watch, name, save, onSave }) {
  if (!watch.on) return null
  return (
    <div className="sticky top-0 z-10 border-b bg-background px-4 py-3 space-y-3 shadow-sm" data-testid="watch">
      {watch.running ? (
        <div className="flex items-center gap-3">
          <Timer className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0"><span className="block text-sm">Timing {name}</span><Running from={watch.on.from} /></span>
          <Btn kind="main" onClick={watch.stop} data-testid="watch-stop"><Square className="w-4 h-4" /> Stop</Btn>
        </div>
      ) : (
        <>
          <p className="text-sm" role="status"><span className="font-semibold">{name} took {timeWords(watch.on.secs)}.</span> What was it?</p>
          <div className="grid grid-cols-2 gap-2">
            <Btn onClick={() => onSave('hands_secs')} busy={save.isPending} className="px-2" data-testid="watch-hands">Somebody&apos;s hands</Btn>
            <Btn onClick={() => onSave('wait_secs')} busy={save.isPending} className="px-2" data-testid="watch-wait">Waiting</Btn>
          </div>
          <Btn kind="quiet" onClick={() => { watch.clear(); save.reset() }} disabled={save.isPending} className="w-full" data-testid="watch-drop">Throw this time away</Btn>
          {save.error && <ErrorNote error={save.error} />}
        </>
      )}
    </div>
  )
}
