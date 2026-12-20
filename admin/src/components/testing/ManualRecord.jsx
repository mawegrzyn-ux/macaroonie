// src/components/testing/ManualRecord.jsx
//
// The Record a run panel of a manual check (docs/TESTING.md C3), inline in
// the check's Runs card; the same panel corrects a run. Four large result
// buttons; what was tested (a commit, filled in with the one the server runs
// now, or an app or hub version); where; notes; evidence (Take a photo, Add
// files: each with its name, its size and Remove; a camera's "image.jpg" is
// named for the check); an explicit Save. A correction sends the whole
// record with the run's version as loaded, the files it keeps and any new
// ones (rule 13); changing a run someone else recorded asks first, inline. A
// correction refused because the run changed meanwhile (409 changed) hands
// its words to the row, which opens the panel again on the run as it is now.
// What a file may be comes from the API's limits.
// API: POST /api/platform/testing/manual/:check/runs,
// PATCH /api/platform/testing/manual/runs/:id (routes/testing.js).

import { useId, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleCheck, CircleX, CircleAlert, CircleSlash, Camera, Paperclip, X, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { MANUAL_RESULT, RESULT_ORDER, TESTED_KIND, sizeWords, filesProblem, refusalWords, photoName } from './manualWords'

const PICKED = {
  passed: 'border-green-600 bg-green-50 text-green-900 ring-2 ring-green-600',
  failed: 'border-red-600 bg-red-50 text-red-900 ring-2 ring-red-600',
  partly: 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-500',
  could_not_run: 'border-slate-500 bg-slate-100 text-slate-900 ring-2 ring-slate-500',
}
const ICONS = { passed: CircleCheck, failed: CircleX, partly: CircleAlert, could_not_run: CircleSlash }
const field = 'w-full rounded-md border bg-background px-3 min-h-[48px] text-sm touch-manipulation'

/**
 * check: the manual check; run: the run to correct, or null to record one;
 * checkedOut: the commit the server runs now; limits: the API's. first: a
 * problem to show as it opens (why it opened again); onChanged(words): the
 * run changed meanwhile, so the row opens the panel again on it as it is now.
 */
export default function ManualRecord({ check, run = null, checkedOut, limits, first = null, onDone, onCancel, onChanged }) {
  const api = useApi()
  const qc = useQueryClient()
  const uid = useId()
  const photoRef = useRef(null)
  const filesRef = useRef(null)
  const [result, setResult] = useState(run?.result ?? null)
  const [testedKind, setTestedKind] = useState(run?.tested_kind ?? 'commit')
  const [tested, setTested] = useState(run?.tested ?? checkedOut ?? '')
  const [place, setPlace] = useState(run?.place ?? '')
  const [notes, setNotes] = useState(run?.notes ?? '')
  const [keep, setKeep] = useState(() => (run?.evidence || []).map(f => f.id))
  const [added, setAdded] = useState([])
  const [problem, setProblem] = useState(first)
  // A correction of someone else's run: the first Save asks, the second sends with confirm.
  const [asking, setAsking] = useState(null)

  const save = useMutation({
    mutationFn: async ({ confirm }) => {
      const record = { result, tested_kind: testedKind, tested: tested.trim(), place: place.trim() || null, notes: notes.trim() || null }
      const body = run ? { ...record, version: run.version, keep, confirm } : record
      const path = run ? '/platform/testing/manual/runs/' + run.id : '/platform/testing/manual/' + encodeURIComponent(check.id) + '/runs'
      if (!added.length) return run ? api.patch(path, body) : api.post(path, body)
      const fd = new FormData()
      fd.append('record', JSON.stringify(body))   // the record goes before its files
      for (const f of added) fd.append('evidence', f, f.name)
      return api.sendForm(run ? 'PATCH' : 'POST', path, fd)
    },
    onSuccess: data => {
      qc.invalidateQueries({ queryKey: ['testing-manual'] })
      onDone?.(data)
    },
    onError: err => {
      if (err?.body?.code === 'confirm_needed') return setAsking(err.body.error)
      // Whatever went wrong, the runs are read again: a save whose answer was
      // lost shows up below, and a run changed meanwhile comes back as it is now.
      qc.invalidateQueries({ queryKey: ['testing-manual'] })
      setProblem(refusalWords(err))
      if (err?.body?.code === 'changed') onChanged?.(err.body.error)
    },
  })

  function pick(list) {
    const files = [...(list || [])]
    if (!files.length) return
    setProblem(null)
    setAdded(a => {
      // A camera's "image.jpg" each time: named for the check and numbered past the photos already there.
      const taken = new RegExp('^' + check.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' photo (\\d+)\\.')
      let n = Math.max(0, ...[...(run?.evidence || []), ...a].map(f => Number(taken.exec(f.name)?.[1] || 0)))
      return [...a, ...files.map(f => {
        const name = photoName(f.name, check.id, n + 1)
        if (!name) return f
        n += 1
        return new File([f], name, { type: f.type, lastModified: f.lastModified })
      })]
    })
  }
  function chooseKind(k) {
    setTestedKind(k)
    if (k === 'commit' && !tested.trim()) setTested(checkedOut || '')
    if (k !== 'commit' && tested === checkedOut) setTested('')
  }

  function submit(e) {
    e.preventDefault()
    setProblem(null)
    if (!result) return setProblem('Pick a result: passed, failed, partly or could not run.')
    const t = tested.trim()
    if (!t) return setProblem('Say what was tested: a commit, an app version or a hub version.')
    if (testedKind === 'commit' && !/^[0-9a-f]{7,40}$/i.test(t)) return setProblem('A commit is 7 to 40 letters and digits, 0 to 9 and a to f.')
    const files = filesProblem(added, keep.length, limits)
    if (files) return setProblem(files)
    if (run && !run.mine) {
      setAsking(`${run.recorded_by || 'Another platform admin'} recorded this run. Your correction replaces their record, and you are named as having corrected it.`)
      return
    }
    save.mutate({ confirm: false })
  }

  const kept = (run?.evidence || []).filter(f => keep.includes(f.id))
  const dropped = (run?.evidence || []).filter(f => !keep.includes(f.id))
  const count = kept.length + added.length
  return (
    <form onSubmit={submit} className="border rounded-xl bg-background overflow-hidden" data-testid="manual-record" aria-label={run ? 'Correct a run' : 'Record a run'}>
      <div className="px-5 py-3 section-head">
        <h3 className="text-sm font-semibold">{run ? 'Correct this run' : 'Record a run of ' + check.name}</h3>
      </div>
      <div className="p-5 space-y-5">
        <fieldset>
          <legend className="text-sm font-medium mb-2">Result</legend>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2" role="group">
            {RESULT_ORDER.map(r => {
              const Icon = ICONS[r]
              return (
                <button key={r} type="button" aria-pressed={result === r} onClick={() => { setResult(r); setProblem(null) }} data-testid={'manual-result-' + r}
                  className={cn('min-h-[64px] rounded-lg border px-3 py-2 text-sm font-semibold inline-flex items-center justify-center gap-2 touch-manipulation',
                    result === r ? PICKED[r] : 'bg-background hover:bg-muted/40')}>
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" /> {MANUAL_RESULT[r].word}
                </button>
              )
            })}
          </div>
          {result && <p className="text-xs text-muted-foreground mt-2">{MANUAL_RESULT[result].means}</p>}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium mb-2">What was tested</legend>
          <div className="flex flex-wrap gap-2" role="group">
            {Object.entries(TESTED_KIND).map(([k, v]) => (
              <button key={k} type="button" aria-pressed={testedKind === k} onClick={() => chooseKind(k)} data-testid={'manual-tested-' + k}
                className={cn('min-h-[48px] px-4 rounded-md border text-sm font-medium touch-manipulation',
                  testedKind === k ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted/40')}>
                {v.label}
              </button>
            ))}
          </div>
          <input value={tested} onChange={e => setTested(e.target.value)} maxLength={100} spellCheck={false} aria-label="What was tested"
            className={cn(field, testedKind === 'commit' && 'font-mono')} data-testid="manual-tested" />
          <p className="text-xs text-muted-foreground">{run && testedKind === 'commit' ? 'The commit this run recorded. A commit is 7 to 40 letters and digits.' : TESTED_KIND[testedKind].hint}</p>
        </fieldset>

        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor={uid + '-place'}>Where</label>
          <input id={uid + '-place'} value={place} onChange={e => setPlace(e.target.value)} maxLength={200}
            placeholder="The venue, the device or the computer it was done on" className={field} data-testid="manual-place" />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor={uid + '-notes'}>Notes</label>
          <textarea id={uid + '-notes'} value={notes} onChange={e => setNotes(e.target.value)} maxLength={5000} rows={4}
            placeholder="What you saw, what went wrong, what to do next" className={cn(field, 'py-2')} data-testid="manual-notes" />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Evidence</legend>
          {check.evidence && <p className="text-xs text-muted-foreground">This check asks for: {check.evidence}</p>}
          <p className="text-xs text-muted-foreground">
            Each file is {limits?.kinds || 'a picture, a PDF, JSON or plain text'}: up to {limits?.files ?? 10} files a run,
            {' '}{sizeWords(limits?.bytes ?? 10 * 1024 * 1024)} each. Kept privately for {limits?.keep_months ?? 13} months; only platform admins can open them.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => photoRef.current?.click()} data-testid="manual-photo-button"
              className="min-h-[48px] px-4 rounded-md border text-sm font-medium inline-flex items-center gap-2 touch-manipulation hover:bg-muted/40">
              <Camera className="w-4 h-4" aria-hidden="true" /> Take a photo
            </button>
            <button type="button" onClick={() => filesRef.current?.click()} data-testid="manual-files-button"
              className="min-h-[48px] px-4 rounded-md border text-sm font-medium inline-flex items-center gap-2 touch-manipulation hover:bg-muted/40">
              <Paperclip className="w-4 h-4" aria-hidden="true" /> Add files
            </button>
            <input ref={photoRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true"
              data-testid="manual-photo-input" onChange={e => { pick(e.target.files); e.target.value = '' }} />
            <input ref={filesRef} type="file" accept={limits?.accept} multiple className="sr-only" tabIndex={-1} aria-hidden="true"
              data-testid="manual-files-input" onChange={e => { pick(e.target.files); e.target.value = '' }} />
          </div>
          {count + dropped.length > 0 && (
            <ul className="border rounded-md divide-y" data-testid="manual-file-list">
              {kept.map(f => (
                <li key={f.id} className="flex items-center gap-3 pl-3 text-sm" data-testid="manual-file">
                  <span className="flex-1 min-w-0 break-all">{f.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{sizeWords(f.size)}, saved</span>
                  <button type="button" onClick={() => setKeep(k => k.filter(x => x !== f.id))} aria-label={'Remove ' + f.name}
                    className="min-h-[48px] px-3 inline-flex items-center justify-center gap-1 text-sm font-medium text-destructive touch-manipulation">
                    <X className="w-4 h-4" aria-hidden="true" /> Remove
                  </button>
                </li>
              ))}
              {added.map((f, i) => (
                <li key={i + ':' + f.name} className="flex items-center gap-3 pl-3 text-sm" data-testid="manual-file">
                  <span className="flex-1 min-w-0 break-all">{f.name}</span>
                  <span className="text-xs text-muted-foreground shrink-0">{sizeWords(f.size)}, new</span>
                  <button type="button" onClick={() => setAdded(a => a.filter((_, j) => j !== i))} aria-label={'Remove ' + f.name}
                    className="min-h-[48px] px-3 inline-flex items-center justify-center gap-1 text-sm font-medium text-destructive touch-manipulation">
                    <X className="w-4 h-4" aria-hidden="true" /> Remove
                  </button>
                </li>
              ))}
              {dropped.map(f => (
                <li key={f.id} className="flex items-center gap-3 pl-3 text-sm text-muted-foreground" data-testid="manual-file-dropped">
                  <span className="flex-1 min-w-0 break-all line-through">{f.name}</span>
                  <span className="text-xs shrink-0">removed when you save</span>
                  <button type="button" onClick={() => setKeep(k => [...k, f.id])}
                    className="min-h-[48px] px-3 text-sm font-medium text-primary touch-manipulation">Keep</button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        {problem && (
          <div className="rounded-md border border-red-300 bg-red-50 text-red-800 px-3 py-2 text-sm flex items-start gap-2" role="alert" data-testid="manual-problem">
            <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> <span>{problem}</span>
          </div>
        )}

        {asking ? (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2" data-testid="manual-confirm-other">
            <span className="text-sm text-amber-900 flex-1 min-w-[12rem]">{asking} Save it?</span>
            <button type="button" disabled={save.isPending} onClick={() => { setAsking(null); save.mutate({ confirm: true }) }} data-testid="manual-confirm-yes"
              className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium touch-manipulation">Yes, save the correction</button>
            <button type="button" onClick={() => setAsking(null)} className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Not now</button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={save.isPending} data-testid="manual-save"
              className="min-h-[48px] px-6 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-40 touch-manipulation inline-flex items-center gap-2">
              {save.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {save.isPending ? (added.length ? 'Sending ' + added.length + (added.length === 1 ? ' file' : ' files') : 'Saving') : run ? 'Save the correction' : 'Save the run'}
            </button>
            <button type="button" onClick={onCancel} disabled={save.isPending} data-testid="manual-cancel"
              className="min-h-[48px] px-5 rounded-md border text-sm touch-manipulation">Cancel</button>
          </div>
        )}
      </div>
    </form>
  )
}
