// src/components/localInfo/LookUp.jsx
//
// One thing Pepper looks up, opened: when it last looked and what went wrong,
// Look now, change it, switch it off; and folded under a line that says how
// each stands, what Pepper learned from the team's flags (migration 248) and
// deleting what it found from a day on. The requests are the drawer's
// (LookUps.jsx, `act`), so one under way is still there after going back.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarX, ChevronDown, ChevronRight, Loader2, Pencil, Search, Sparkles, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, Chip, DateButton, ErrorNote, Field, Note } from '@/components/kit'
import { localDateTime } from '@shared/localInfo.js'
import { useOneTap } from './shared'
import { clearWords, clockWords, comingLine, flagCount, howOften, learnedLine, learnedSomething, lookUpName, lookUpState, lookedWords, searchWords } from './localInfoWords'

export function LookUp({ s, tz, act, onAct, onChange, onCleared }) {
  const { tap } = useOneTap()
  const [deleting, setDeleting] = useState(false)
  const mine = m => m.variables?.id === s.id
  const busy = m => m.isPending && mine(m)
  const errorOf = m => (mine(m) ? m.error : null)
  const go = m => () => { onAct(); m.mutate(s) }
  const often = howOften(s)
  const words = searchWords(s)
  const failed = errorOf(act.run) || errorOf(act.toggle)
  // Switched off, what most people came for is switching it on.
  const toggle = (
    <Btn kind={s.enabled ? 'plain' : 'main'} data-testid="li-cap-toggle" busy={busy(act.toggle)} onClick={tap(go(act.toggle))}>{s.enabled ? 'Switch off' : 'Switch on'}</Btn>
  )
  return (
    <div className="space-y-5" data-testid="li-cap-open" data-kind={s.kind} data-enabled={s.enabled ? '1' : '0'}>
      <div className="space-y-2">
        <p className="text-sm">
          {s.enabled ? 'Looks ' + often + '.' : 'Switched off: it would look ' + often + '.'}{' '}
          <span data-testid="li-cap-last">{lookedWords(s, tz)}</span>
        </p>
        {words && <p className="text-sm text-muted-foreground break-words">{words}</p>}
        {s.merged > 0 && (
          <p className="text-sm text-muted-foreground" data-testid="li-cap-merged" data-count={s.merged}>
            {s.merged === 1 ? '1 thing it found is' : s.merged + ' things it found are'} the same as another entry, and shown under it.
          </p>
        )}
        {s.running && (
          <p className="text-sm flex flex-wrap items-center gap-2">
            <Chip tone="info" testid="li-cap-running">{lookUpState(s).label}</Chip> What it finds shows on the calendar in a minute or two.
          </p>
        )}
        {s.last_error && !s.running && <Note tone="late" testid="li-cap-last-error">It didn&apos;t work last time: {s.last_error}</Note>}
        {s.merge_error && <Note tone="due" testid="li-cap-merge-error">Pepper couldn&apos;t put the same events together last time: {s.merge_error}</Note>}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {!s.enabled && toggle}
          <Btn kind={s.enabled ? 'main' : 'plain'} data-testid="li-cap-run" busy={busy(act.run)} disabled={s.running} onClick={tap(go(act.run))}>
            <Search className="w-4 h-4" /> Look now
          </Btn>
          <Btn data-testid="li-cap-edit" onClick={onChange}><Pencil className="w-4 h-4" /> Change</Btn>
          {s.enabled && toggle}
        </div>
        {failed && <div data-testid="li-cap-error"><ErrorNote error={failed} /></div>}
      </div>
      <Learned s={s} tz={tz} learning={busy(act.learn)} onLearn={tap(go(act.learn))} forgetting={busy(act.forget)} onForget={go(act.forget)}
        error={errorOf(act.learn) || errorOf(act.forget)} />
      <ClearFuture s={s} today={localDateTime(new Date(), tz).date} onDone={onCleared} />
      {deleting ? (
        <Ask title={'Delete ' + lookUpName(s) + '?'} testid="li-cap-delete" yes="Yes, delete it" no="Keep it" busy={busy(act.remove)} error={errorOf(act.remove)}
          text={'Everything it found goes from the calendar too, past days as well.' + (s.enabled ? ' To stop it and keep what it found, switch it off instead.' : '')}
          onYes={tap(go(act.remove))} onNo={() => { act.remove.reset(); setDeleting(false) }} />
      ) : (
        <Btn data-testid="li-cap-delete-open" onClick={() => setDeleting(true)}><Trash2 className="w-4 h-4" /> Stop looking this up and delete it</Btn>
      )}
    </div>
  )
}

/** A part rarely needed: its name and how it stands, folded until tapped. */
function Fold({ title, says, open, onToggle, toggleTestid, children, ...rest }) {
  return (
    <section className="rounded-xl border bg-background overflow-hidden" {...rest}>
      {/* kit-ok: the whole heading opens and folds the part */}
      <button type="button" aria-expanded={open} onClick={onToggle} data-testid={toggleTestid}
        className="w-full flex items-center gap-3 px-4 py-3 min-h-[60px] text-left hover:bg-muted touch-manipulation">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-extrabold">{title}</span>
          <span className="block text-sm text-muted-foreground">{says}</span>
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
      </button>
      {open && <div className="px-4 pb-4 space-y-3 text-sm">{children}</div>}
    </section>
  )
}

/**
 * The flags on what it found and what Pepper learned from them for its
 * search: the counts, the phrases it looks for and leaves out, Learn now and
 * Forget. A forecast has no search: its flags are only shown.
 */
function Learned({ s, tz, learning, onLearn, forgetting, onForget, error }) {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const f = s.flags || { relevant: 0, not_relevant: 0 }
  const total = flagCount(s)
  const counts = (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums" data-testid="li-cap-flags" data-relevant={f.relevant || 0} data-not-relevant={f.not_relevant || 0}>
      <span className="inline-flex items-center gap-1.5"><ThumbsUp className="w-4 h-4" />{f.relevant || 0} relevant</span>
      <span className="inline-flex items-center gap-1.5"><ThumbsDown className="w-4 h-4" />{f.not_relevant || 0} not relevant</span>
    </span>
  )
  if (s.kind === 'weather') {
    if (!total) return null
    return (
      <div className="text-sm text-muted-foreground space-y-1" data-testid="li-cap-learned" data-state="weather">
        <p>Your team&apos;s flags: {counts}</p>
        <p>A forecast has no search to tune, so these are only shown.</p>
      </div>
    )
  }
  const l = s.learned
  const has = learnedSomething(l)
  const off = s.learn_auto === false
  return (
    <Fold title="What Pepper learned from your team" says={learnedLine(s)} open={open} onToggle={() => { setOpen(o => !o); setAsking(false) }}
      toggleTestid="li-cap-learned-open" data-testid="li-cap-learned" data-state={off ? 'off' : has ? 'learned' : 'none'}>
      {total > 0 && <p>{counts}</p>}
      {off ? (
        <p className="text-muted-foreground" data-testid="li-cap-learn-off">Pepper doesn&apos;t learn from the flags here. Change switches it on.</p>
      ) : has ? (
        <div className="space-y-1" data-testid="li-cap-learned-what">
          {(l.look_for || []).length > 0 && <p data-testid="li-cap-look-for"><span className="font-semibold">Looks for</span> {l.look_for.join('; ')}</p>}
          {(l.leave_out || []).length > 0 && <p data-testid="li-cap-leave-out"><span className="font-semibold">Leaves out</span> {l.leave_out.join('; ')}</p>}
          {l.summary && <p className="text-muted-foreground">{l.summary}</p>}
          {s.learned_at && <p className="text-muted-foreground">Learned {clockWords(s.learned_at, tz)}.</p>}
        </div>
      ) : l && s.learned_at ? (
        <p className="text-muted-foreground" data-testid="li-cap-learned-nothing">
          Pepper read the flags {clockWords(s.learned_at, tz)} and found no pattern yet: the search is as you set it.
        </p>
      ) : null}
      {!off && s.flags_changed && total > 0 && (
        <p className="text-muted-foreground" data-testid="li-cap-new-flags">
          {s.learned_at ? 'The flags changed since then: Pepper learns again before it looks next.' : 'Pepper learns from the flags before it looks next.'}
        </p>
      )}
      {s.learn_error && <Note tone="due" testid="li-cap-learn-error">Pepper couldn&apos;t learn from the flags last time: {s.learn_error}</Note>}
      <ErrorNote error={error} />
      {asking && has ? (
        <Ask title="Forget what Pepper learned?" text="It searches with your own words only, until new flags come in." testid="li-cap-forget"
          yes="Yes, forget it" no="Keep it" busy={forgetting} onYes={() => { setAsking(false); onForget() }} onNo={() => setAsking(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          {!off && (
            <Btn data-testid="li-cap-learn" busy={learning} disabled={!total || s.running} onClick={onLearn}><Sparkles className="w-4 h-4" /> Learn now</Btn>
          )}
          {has && <Btn data-testid="li-cap-forget" busy={forgetting} onClick={() => setAsking(true)}>Forget what Pepper learned</Btn>}
        </div>
      )}
    </Fold>
  )
}

/**
 * Delete what it found from a day on (never before today at the venue), until
 * a day or with no end. The count is the route's dry run, asked again whenever
 * the days change; deleting asks first.
 */
function ClearFuture({ s, today, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState(null)
  const [until, setUntil] = useState(null)
  const [asking, setAsking] = useState(false)
  // Midnight passes while it is open: the first day moves on with it.
  const from = picked && picked > today ? picked : today
  const body = { source_id: s.id, from, until }
  const countOf = b => ({
    queryKey: ['local-info-clear', s.id, b.from, b.until],
    queryFn: () => api.post('/local-info/items/delete', { ...b, dry_run: true }),
    staleTime: 0, gcTime: 0, retry: false,
  })
  const all = useQuery(countOf({ ...body, from: today, until: null }))
  const q = useQuery(countOf(body))
  const { tap } = useOneTap()
  const go = useMutation({
    mutationFn: () => api.post('/local-info/items/delete', { ...body, dry_run: false }),
    onSuccess: res => {
      setAsking(false); setOpen(false); setPicked(null); setUntil(null)
      qc.invalidateQueries({ queryKey: ['local-info-clear'] })
      onDone(res)
    },
  })
  const again = () => { setAsking(false); go.reset() }
  const pickFrom = v => { setPicked(v); setUntil(u => (u && u < v ? v : u)); again() }
  const pickUntil = v => { setUntil(v); again() }
  const r = q.data
  const n = r ? r.deleted + r.hidden : 0
  const entries = n + (n === 1 ? ' entry' : ' entries')
  return (
    <Fold title="Delete future entries" says={all.data ? comingLine(all.data) : ' '} open={open} onToggle={() => { setOpen(o => !o); again() }} toggleTestid="li-cap-clear">
      <div className="space-y-3" data-testid="li-cap-clear-panel">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From" group>
            <span data-testid="li-cap-clear-from" data-value={from}><DateButton value={from} min={today} onChange={pickFrom} label="From" /></span>
          </Field>
          <Field label="Until" group>
            <span className="inline-flex items-center gap-1" data-testid="li-cap-clear-until" data-value={until || ''}>
              <DateButton value={until} min={from} onChange={pickUntil} label="Until" placeholder="No end" />
              {until && <Btn kind="quiet" data-testid="li-cap-clear-no-end" onClick={() => pickUntil(null)}>No end</Btn>}
            </span>
          </Field>
        </div>
        <p data-testid="li-cap-clear-count" data-deleted={r?.deleted ?? ''} data-hidden={r?.hidden ?? ''} data-kept={r?.kept ?? ''} data-handed-over={r?.handed_over ?? ''}>
          {q.isLoading ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" aria-label="Counting" /> : r ? clearWords(r, from, until) : null}
        </p>
        <p className="text-muted-foreground">
          {s.kind === 'weather' ? 'The next look fills the forecast in again.'
            : s.enabled ? 'It can find some of them again when it looks next: switch it off first to stop that.' : 'Switched on again, it can find some of them again.'}
        </p>
        {q.error && <div data-testid="li-cap-clear-error"><ErrorNote error={q.error} /></div>}
        {asking && n > 0 ? (
          <div data-testid="li-cap-clear-sure">
            <Ask title={'Delete ' + (n === 1 ? 'it' : 'all ' + n) + ' for good?'} testid="li-cap-clear" yes={'Yes, delete ' + entries} no="Keep them"
              busy={go.isPending} error={go.error} onYes={tap(() => go.mutate())} onNo={again} />
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Btn data-testid="li-cap-clear-go" disabled={!n || q.isFetching} onClick={() => setAsking(true)} className={n ? 'text-destructive' : undefined}>
              <CalendarX className="w-4 h-4" /> {n ? 'Delete ' + entries : 'Delete'}
            </Btn>
            <Btn kind="quiet" data-testid="li-cap-clear-cancel" onClick={() => setOpen(false)}>Cancel</Btn>
          </div>
        )}
      </div>
    </Fold>
  )
}
