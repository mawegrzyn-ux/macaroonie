// src/components/ai/RuleSettings.jsx
//
// Rules made from a sentence (Pepper-first step 8B2, migration 286), on the
// Settings page: the group's rules in words, each with its last run, switched
// off or on after a question, changed in a window or deleted; and a box that
// reads a sentence into a rule (POST /api/ai/rules/parse, one model call),
// shown as it was read and saved only on Make rule (POST /api/ai/rules).
// Pepper's make_rule does the same in the chat. What a rule is:
// shared/rules.js. View on Pepper reads the list; Manage changes it. Step 9a:
// each rule can be changed (its name, venue, conditions for its trigger, the
// action's text and how often), saved with its own Save through PATCH
// /api/ai/rules/:id { rule }, checked as a save is.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { useAiStatus } from '@/components/ai/ChatView'
import { cantAsk } from '@/components/ai/pepperWords'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { TRIGGERS, triggerWords, conditionLabel, RULE_ACTIONS, MAX_PER_DAY, editableRule, ruleProblem } from '@shared/rules.js'
import { Ask, Btn, Chip, ErrorNote, Field, Modal, Note, NumberBox, Pick, Section, Switch, ViewOnly, inputCls } from '@/components/kit'

const STATUS = { done: 'Ran', failed: 'Didn\'t work', capped: 'Skipped (its most for the day)', running: 'Running' }
/** "Ran on 23 Dec 2026, 07:56: Added the action. 3 times in the last day. Runs as Ann." */
function lastRun({ last_run: ran, runs_24h: n, created_by_name: who }) {
  return [
    ran ? (STATUS[ran.status] || ran.status) + ' on ' + new Date(ran.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) + (ran.message ? ': ' + ran.message.replace(/\.$/, '') : '') : 'Hasn\'t run yet',
    n > 0 && (n === 1 ? 'Once' : n + ' times') + ' in the last day',
    who && 'Runs as ' + who,
  ].filter(Boolean).join('. ') + '.'
}
const lower = s => s.replace(/^./, c => c.toLowerCase())

/** One condition's control, by its type in TRIGGERS: a number, yes / no, a few words or a choice. */
function ConditionInput({ def, value, onChange }) {
  if (def.type === 'yesno' || def.type === 'choice') {
    const opts = def.type === 'yesno' ? { yes: 'Yes', no: 'No' } : def.choices
    const v = def.type === 'yesno' ? (value === true ? 'yes' : value === false ? 'no' : '') : (value ?? '')
    return (
      <Pick label={def.label} className="w-full" value={v} options={[{ value: '', label: def.any || 'Any' }, ...Object.entries(opts).map(([k, label]) => ({ value: k, label }))]}
        onChange={x => onChange(x === '' ? undefined : def.type === 'yesno' ? x === 'yes' : x)} />
    )
  }
  return (
    <input className={inputCls} value={value ?? ''} maxLength={80} placeholder="Any" aria-label={def.label}
      type={def.type === 'number' ? 'number' : 'text'} step="any" inputMode={def.type === 'number' ? 'decimal' : undefined}
      onChange={e => onChange(e.target.value === '' ? undefined : e.target.value)} />
  )
}

/**
 * The rule's window: everything but what happens, what it does and who it runs as.
 * Its own Save sends the whole rule (PATCH { rule }); the server checks it as a save.
 */
function RuleEditor({ rule, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [start] = useState(() => {
    const r = editableRule(rule)
    return { ...r, conditions: Object.fromEntries(Object.entries(r.conditions).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v])) }
  })
  const [draft, setDraft] = useState(start)
  const t = TRIGGERS[draft.trigger]
  const a = RULE_ACTIONS[draft.action_tool]
  const set = patch => setDraft(d => ({ ...d, ...patch }))
  // Numbers as typed are read here; the server checks the whole rule again.
  const out = {
    ...draft,
    per_day: Number(draft.per_day),
    conditions: Object.fromEntries(Object.entries(draft.conditions)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => [k, t.conditions[k]?.type === 'number' ? Number(v) : v])),
    action_input: Object.fromEntries(Object.entries(draft.action_input).filter(([, v]) => String(v ?? '').trim() !== '')),
  }
  const problem = ruleProblem(out)
  const save = useMutation({
    mutationFn: () => api.patch('/ai/rules/' + rule.id, { rule: out }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['ai-rules'] }); onDone() },
  })
  const venueOptions = [{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]
  return (
    <Modal title={'Change the rule "' + rule.name + '"'} onClose={onDone} dirty={JSON.stringify(draft) !== JSON.stringify(start)} testid="rule-editor"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!!problem} onClick={() => save.mutate()} data-testid="rule-edit-save">Save</Btn>
        <Btn disabled={save.isPending} onClick={onDone}>Cancel</Btn>
        {problem && <p className="basis-full text-sm text-red-700" role="alert" data-testid="rule-edit-problem">{problem}</p>}
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name"><input className={inputCls} value={draft.name} maxLength={80} onChange={e => set({ name: e.target.value })} data-testid="rule-edit-name" /></Field>
        <Field label="Venue"><Pick label="Venue" className="w-full" value={draft.venue_id || ''} onChange={v => set({ venue_id: v || null })} options={venueOptions} data-testid="rule-edit-venue" /></Field>
      </div>
      <h3 className="text-base font-extrabold">When {triggerWords(draft)}, and</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(t.conditions).map(([k, d]) => (
          <Field key={k} label={conditionLabel(draft, k)}><ConditionInput def={d} value={draft.conditions[k]} onChange={v => set({ conditions: { ...draft.conditions, [k]: v } })} /></Field>
        ))}
      </div>
      <h3 className="text-base font-extrabold">Then {lower(a.label)}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(a.fields).map(([k, f]) => (
          <Field key={k} label={f.label + (f.required ? '' : ', if you like')}>
            {f.choices
              ? <Pick label={f.label} className="w-full" value={draft.action_input[k] ?? ''} onChange={v => set({ action_input: { ...draft.action_input, [k]: v } })}
                  options={[{ value: '', label: 'None' }, ...f.choices.map(c => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))]} />
              : <input className={inputCls} value={draft.action_input[k] ?? ''} maxLength={f.max || 100} data-testid={'rule-edit-' + k}
                  onChange={e => set({ action_input: { ...draft.action_input, [k]: e.target.value } })} />}
          </Field>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">These words are filled in each time it runs: {t.fields.map(x => '{' + x + '}').join(', ')}</p>
      <div className="flex flex-wrap items-center gap-2 text-base" data-testid="rule-edit-per-day">
        It runs at most <NumberBox value={draft.per_day} max={MAX_PER_DAY} onChange={v => set({ per_day: v ?? '' })} ariaLabel="At most, times a day" className="w-20 text-center" /> times a day.
      </div>
      <p className="text-sm text-muted-foreground">It still runs as {rule.created_by_name || 'the person who made it'}. To start from something else, or do something else, make a new rule.</p>
    </Modal>
  )
}

function RuleRow({ rule, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asks, setAsks] = useState(null)       // 'switch' | 'delete'
  const [editing, setEditing] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['ai-rules'] })
  const flip = useMutation({ mutationFn: enabled => api.patch('/ai/rules/' + rule.id, { enabled }), onSuccess: () => { setAsks(null); return refresh() } })
  const del = useMutation({ mutationFn: () => api.delete('/ai/rules/' + rule.id), onSuccess: refresh })
  const ran = rule.last_run
  return (
    <li className="px-4 py-3 space-y-3" data-testid="rule-row" data-name={rule.name}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[15rem] text-sm space-y-1">
          <p className="font-semibold">{rule.name}</p>
          {rule.sentence && <p className="text-muted-foreground">&quot;{rule.sentence}&quot;</p>}
          <ul data-testid="rule-lines">{rule.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <p className={ran?.status === 'failed' ? 'text-red-700' : 'text-muted-foreground'} data-testid="rule-last-run">{lastRun(rule)}</p>
        </div>
        {canManage ? (
          <Switch checked={rule.enabled} words disabled={flip.isPending} onChange={() => setAsks('switch')} label={(rule.enabled ? 'Switch off ' : 'Switch on ') + rule.name} />
        ) : <Chip tone={rule.enabled ? 'done' : 'plain'}>{rule.enabled ? 'On' : 'Off'}</Chip>}
      </div>
      {asks === 'switch' && (
        <Ask title={rule.enabled ? 'Switch it off?' : 'Switch it on?'} danger={false} busy={flip.isPending} error={flip.error}
          text={rule.enabled ? 'It does nothing until someone switches it on again.' : 'It runs by itself from now on, each time this happens.'}
          yes={rule.enabled ? 'Yes, switch it off' : 'Yes, switch it on'} onYes={() => flip.mutate(!rule.enabled)} onNo={() => setAsks(null)} />
      )}
      {asks === 'delete' && (
        <Ask testid="rule-delete" title="Delete this rule?" text="What it already did stays." yes="Yes, delete it" no="Keep it" busy={del.isPending} error={del.error}
          onYes={() => del.mutate()} onNo={() => setAsks(null)} />
      )}
      {canManage && !asks && (
        <div className="flex flex-wrap gap-2">
          <Btn onClick={() => setEditing(true)} data-testid="rule-edit"><Pencil className="w-4 h-4" /> Change</Btn>
          <Btn kind="quiet" onClick={() => setAsks('delete')} data-testid="rule-delete">Delete</Btn>
        </div>
      )}
      {editing && <RuleEditor rule={rule} onDone={() => setEditing(false)} />}
    </li>
  )
}

/** The sentence box: read by Pepper, shown as it was read, saved only on Make rule. */
function NewRule() {
  const api = useApi()
  const qc = useQueryClient()
  const [sentence, setSentence] = useState('')
  const [draft, setDraft] = useState(null)
  useUnsavedWork(!!sentence.trim())
  const read = useMutation({ mutationFn: () => api.post('/ai/rules/parse', { sentence }), onSuccess: setDraft })
  const save = useMutation({
    mutationFn: () => api.post('/ai/rules', { rule: draft.rule, sentence }),
    onSuccess: () => { setDraft(null); setSentence(''); qc.invalidateQueries({ queryKey: ['ai-rules'] }) },
  })
  return (
    <div className="space-y-3" data-testid="rule-new">
      <Field label="Make a rule: say it in a sentence">
        <textarea rows={2} value={sentence} maxLength={500} disabled={read.isPending || !!draft} data-testid="rule-sentence"
          onChange={e => { setSentence(e.target.value); if (read.error) read.reset() }}
          placeholder="e.g. When a fridge reads above 8, add an H&S action for the manager" className={cn(inputCls, 'h-auto py-2 resize-y')} />
      </Field>
      {!draft && <Btn busy={read.isPending} disabled={sentence.trim().length < 8} onClick={() => read.mutate()} data-testid="rule-read">Read it with {ASSISTANT_NAME}</Btn>}
      {read.error && <div data-testid="rule-read-error"><ErrorNote error={read.error} /></div>}
      {draft && (
        <Note tone="info" testid="rule-card">
          <div className="space-y-2">
            <p className="font-semibold">Make the rule &quot;{draft.rule.name}&quot;?</p>
            <ul>{draft.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
            <p>It runs by itself as you, with your access, each time this happens. Nothing is kept until you say so.</p>
            <ErrorNote error={save.error} />
            <div className="flex flex-wrap gap-2 pt-1">
              <Btn kind="main" busy={save.isPending} onClick={() => save.mutate()} data-testid="rule-confirm">Make rule</Btn>
              <Btn className="text-foreground" disabled={save.isPending} onClick={() => { setDraft(null); save.reset() }} data-testid="rule-cancel">Change the sentence</Btn>
            </div>
          </div>
        </Note>
      )}
    </div>
  )
}

export function RuleSettings() {
  const api = useApi()
  const perm = usePermission('ai_assistant')
  const { canView, canManage } = perm
  const { data: status } = useAiStatus()
  const cant = cantAsk(status)
  const { data, isLoading, error } = useQuery({ queryKey: ['ai-rules'], queryFn: () => api.get('/ai/rules'), enabled: canView })
  if (!canView) return null
  return (
    <Section title="Rules" testid="rule-settings" actions={<ViewOnly perm={perm} />}
      hint="Things the app does by itself when something happens. A rule can add an H&S action or send a notice to people's phones, and nothing else.">
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      <ErrorNote error={error} />
      {data && !data.rules.length && <p className="text-sm">No rules yet.</p>}
      {data?.rules.length > 0 && <ul className="rounded-lg bg-background divide-y">{data.rules.map(r => <RuleRow key={r.id} rule={r} canManage={canManage} />)}</ul>}
      {/* Said before the box: a sentence typed first was refused after. */}
      {canManage && (cant ? <Note testid="rule-no-pepper">{ASSISTANT_NAME} reads each new rule from a sentence. {cant}</Note> : <NewRule />)}
    </Section>
  )
}

export default RuleSettings
