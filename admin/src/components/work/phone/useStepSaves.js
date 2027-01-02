// What the phone saves in a process: one field of one step, a time from the
// stopwatch or a photo. It belongs to the page, not to the dish on screen, so
// that neither is lost when somebody goes on to another step or dish.
//
//   const { watch, time, photo, keepTime, takePhoto } = useStepSaves()
//   watch.on     null, or { about, from, secs }: secs null while it runs
//   about        which step: { path, id, own, dish, no, step }, the step as it was on screen
//
// The running stopwatch is kept for this tab (sessionStorage): a reload or a
// look at another page of the phone app doesn't lose it.

import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { allSteps, statusNow } from '@shared/work/steps.js'
import { photoToMedia } from '../photo'
import { othersOf, timed } from '../workWords'

const KEPT = 'how-we-work:stopwatch'
const readKept = () => { try { return JSON.parse(sessionStorage.getItem(KEPT)) } catch { return null } }

function useStopwatch() {
  const [on, setOn] = useState(readKept)
  useEffect(() => { try { if (on) sessionStorage.setItem(KEPT, JSON.stringify(on)); else sessionStorage.removeItem(KEPT) } catch { /* private window: it lasts as long as the page */ } }, [on])
  return {
    on, running: !!on && on.secs == null,
    start: about => setOn({ about, from: Date.now(), secs: null }),
    /** The step as somebody else left it: the next tap saves over that. */
    seen: step => setOn(w => w && { ...w, about: { ...w.about, step } }),
    stop: () => setOn(w => w && { ...w, secs: timed(w.from, Date.now()) }),
    clear: () => setOn(null),
  }
}

/** Why one couldn't be saved. gone: and never will be; step: what somebody else made of it. */
const refused = (words, more) => Object.assign(new Error(words), more)

export function useStepSaves() {
  const api = useApi()
  const qc = useQueryClient()
  const watch = useStopwatch()

  /**
   * One field of one step, on the process as it is saved now: nobody's other
   * change refuses it or is undone by it. Only when that very field was
   * changed since it was on screen does the person look first.
   */
  async function saveField({ path, id, own, step: was }, field, value) {
    for (let go = 1; ; go++) {
      const now = await api.get(path).catch(e => { throw e.status === 404 ? refused('This dish or job has been deleted.', { gone: true }) : e })
      const step = now.work && allSteps(now.work.doc).find(s => s.id === was.id)
      if (!step) { qc.setQueryData(['work', 'one', id], now); throw refused('That step isn\'t there any more.', { gone: true }) }
      if (step[field] !== was[field] && step[field] !== value) { qc.setQueryData(['work', 'one', id], now); throw refused(field === 'picture' ? 'Somebody else put one there a moment ago.' : 'Somebody else changed this time a moment ago.', { step }) }
      try {
        return await api.put(path, {
          doc: { parts: now.work.doc.parts.map(p => ({ ...p, steps: p.steps.map(s => (s.id === was.id ? { ...s, [field]: value } : s)) })) },
          status: statusNow(now.work.status, now.problems), version: now.work.version, ...(own ? { name: now.name } : {}),
        })
      } catch (e) { if (e.body?.code !== 'stale' || go === 3) throw e }   // saved between the two: once more on the newest
    }
  }
  const saved = id => res => { qc.setQueryData(['work', 'one', id], res); qc.invalidateQueries({ predicate: othersOf(id) }) }
  const time = useMutation({ mutationFn: ({ about, field, secs }) => saveField(about, field, secs), onSuccess: (res, { about }) => { saved(about.id)(res); watch.clear() }, onError: e => { if (e.step) watch.seen(e.step) } })
  const photo = useMutation({
    mutationFn: async ({ about, file }) => saveField(about, 'picture', await photoToMedia(api, file, about.dish + ', step ' + about.no)),
    onSuccess: (res, { about }) => saved(about.id)(res),
  })
  return {
    watch: { ...watch, clear: () => { watch.clear(); time.reset() } }, time, photo,
    keepTime: field => time.mutate({ about: watch.on.about, field, secs: watch.on.secs }),
    takePhoto: (about, file) => photo.mutate({ about, file }),
  }
}
