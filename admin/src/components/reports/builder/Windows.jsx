// src/components/reports/builder/Windows.jsx
//
// The report builder's three small windows (docs/REPORTS.md 9): a grouping
// or list column, a value, and a filter. Each keeps what is typed to itself
// and hands back a whole new definition when its main button is pressed,
// through the edits in shared/reports/build.js. Nothing changes until then. A
// value can be a figure of another subject of the report, and a filter one of
// that subject's own (docs/REPORTS.md 7.1).

import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import {
  pathUses, linkTrail, rowName, valueName, valueKindText, valueReaders,
  updateRow, removeRow, removeColumn, addRow, addColumn, setTotals,
  addValue, updateValue, removeValue,
  filterOps, filterShape, filterValueKind, filterValueOk, blankValue as blank, setFilter, removeFilter,
  roomLeft, updateAlso, BUCKET_LABELS,
} from '@shared/reports/build.js'
import { rowId, valueSubject, OP_LABELS, LIMITS } from '@shared/reports/spec.js'
import { resolvePath, pathLabel } from '@shared/reports/paths.js'
import { parseExpr, exprProblem, exprRefs, ExprError, MAX_EXPR_LENGTH } from '@shared/reports/expr.js'
import { useApi } from '@/lib/api'
import { Btn, Check, Field, Modal, Note, Pick, Segmented, inputCls } from '@/components/kit'
import { isWhenOrWhere, lowerFirst } from '@/components/reports/builderWords'
import ValueInput from '@/components/reports/ValueInput'
import { cn } from '@/lib/utils'

const quiet = 'text-sm text-muted-foreground'

// What every one of these windows ends with: the main button, Cancel, then what else it does.
function Foot({ main, onMain, disabled, testid, onClose, children, onRemove, removeTestid }) {
  return (
    <>
      <Btn kind="main" onClick={onMain} disabled={disabled} data-testid={testid}>{main}</Btn>
      <Btn onClick={onClose}>Cancel</Btn>
      {children}
      {onRemove && <Btn kind="quiet" onClick={onRemove} data-testid={removeTestid} className="text-red-700"><Trash2 className="w-4 h-4" /> Take it off</Btn>}
    </>
  )
}

function Linked({ catalogue, subject, path }) {
  const trail = linkTrail(catalogue, subject, path)
  if (!trail.length) return null
  return <p className={quiet} data-testid="how-linked">Comes from {trail.join(', then ')}.</p>
}

// ── A grouping, or a list's column ───────────────────────────

/** where: 'rows' | 'columns'; id: the entry's row id. */
export function RowWindow({ catalogue, spec, where, id, onApply, onClose }) {
  const entry = spec[where].find(x => rowId(x) === id)
  const [label, setLabel] = useState(entry?.label || '')
  const [bucket, setBucket] = useState(entry?.bucket || 'day')
  const [subtotal, setSubtotal] = useState(spec.totals.subtotals.includes(id))
  if (!entry) return null

  const list = spec.kind === 'list'
  const buckets = list ? [] : pathUses(catalogue, spec.subject, entry.field).buckets || []
  const nextRef = { field: entry.field, ...(buckets.length && bucket !== 'day' ? { bucket } : {}) }
  const nextId = rowId(nextRef)
  const own = pathLabel(catalogue, spec.subject, entry.field, nextRef.bucket)
  const clash = nextId !== id && [...spec.rows, ...spec.columns].some(x => rowId(x) === nextId)
  const at = spec.rows.findIndex(x => rowId(x) === id)
  // A subtotal sits after each group of an outer grouping: never the last one, and not with a top N.
  const canSubtotal = where === 'rows' && spec.kind === 'summary' && !spec.limit && at !== -1 && at < spec.rows.length - 1
  const room = roomLeft(spec)

  const apply = () => {
    let next = updateRow(spec, where, id, { label: label.trim(), ...(buckets.length ? { bucket } : {}) })
    if (canSubtotal) {
      const others = next.totals.subtotals.filter(x => x !== nextId)
      next = setTotals(next, { subtotals: subtotal ? [...others, nextId] : others })
    }
    onApply(next)
  }
  const title = list ? 'Column' : where === 'columns' ? 'A column for each' : 'A row for each'

  return (
    <Modal title={title + ': ' + rowName(catalogue, spec.subject, entry)} onClose={onClose}
      footer={(
        <Foot main="Done" onMain={apply} disabled={clash} testid="row-apply" onClose={onClose}
          onRemove={() => onApply(where === 'rows' ? removeRow(spec, id) : removeColumn(spec, id))} removeTestid="row-remove">
          {!list && where === 'rows' && room.columns > 0 && (
            <Btn onClick={() => onApply(addColumn(spec, entry))} data-testid="row-to-columns">Put it across the top</Btn>
          )}
          {!list && where === 'columns' && (
            <Btn onClick={() => onApply(addRow(spec, entry))} data-testid="row-to-rows">Make it a row for each</Btn>
          )}
        </Foot>
      )}>
      {buckets.length > 0 && (
        <Field label="Put its days together by" group>
          <Segmented value={bucket} onChange={setBucket} label="Put its days together by"
            options={buckets.map(b => ({ value: b, label: BUCKET_LABELS[b], testid: 'row-bucket' }))} />
        </Field>
      )}
      <Field label="Heading" hint="Leave it empty to use its own name.">
        <input type="text" value={label} onChange={e => setLabel(e.target.value)} maxLength={LIMITS.label} placeholder={own} data-testid="row-label" className={inputCls} />
      </Field>
      {clash && <p className="text-sm text-red-700" role="alert">The report has a row or a column for each of those already.</p>}
      {canSubtotal && (
        <Check checked={subtotal} onChange={setSubtotal} testid="row-subtotal" label={'A total after each ' + own.toLowerCase()} />
      )}
      {where === 'rows' && spec.kind === 'summary' && !!spec.limit && spec.rows.length > 1 && (
        <p className={quiet}>With only the top or bottom few there is no total after each: the rows shown wouldn&apos;t add up to it.</p>
      )}
      <Linked catalogue={catalogue} subject={spec.subject} path={entry.field} />
    </Modal>
  )
}

// ── A value ──────────────────────────────────────────────────

const FORMAT_NAMES = { number: 'A number', money: 'Money', percent: 'A percentage', duration: 'A length of time' }

// Why a calculation can't be worked out, as a sentence, or null (the rules
// reportProblems() in shared/reports/spec.js applies to every calculation).
function calcProblem(text, spec, ownKey) {
  if (!text.trim()) return 'Type the calculation'
  try {
    const ast = parseExpr(text)
    const keys = new Set(spec.values.map(v => v.key))
    const why = exprProblem(ast, { context: 'summary', known: n => keys.has(n) && n !== ownKey })
    if (why) return why
    const calcKeys = new Set(spec.values.filter(v => v.calc && v.key !== ownKey).map(v => v.key))
    const chained = exprRefs(ast).find(n => calcKeys.has(n))
    return chained ? 'A calculation can\'t use another calculation ("' + chained + '")' : null
  } catch (e) {
    return e instanceof ExprError ? e.message : 'The calculation can\'t be read'
  }
}

/** valueKey: one of the report's values, or null for a new calculation. */
export function ValueWindow({ catalogue, spec, valueKey, onApply, onClose }) {
  const value = valueKey ? spec.values.find(v => v.key === valueKey) : null
  const isCalc = !valueKey || !!value?.calc
  const [label, setLabel] = useState(value?.label || '')
  const [format, setFormat] = useState(value?.format || '')
  const [decimals, setDecimals] = useState(value?.decimals ?? '')
  const [hidden, setHidden] = useState(!!value?.hidden)
  const [calc, setCalc] = useState(value?.calc || '')
  const [touched, setTouched] = useState(false)
  const box = useRef(null)
  if (valueKey && !value) return null

  const others = spec.values.filter(v => v.key !== valueKey && !v.calc)
  const problem = isCalc ? calcProblem(calc, spec, valueKey) : null
  const readers = valueKey ? valueReaders(spec, valueKey) : []
  const own = value ? valueName(catalogue, spec, { ...value, label: '' }) : 'Worked-out figure'
  // A figure of another subject of the report: its paths are that subject's.
  const subjectKey = value ? valueSubject(spec, value) : spec.subject
  const other = value?.from ? (spec.also || []).find(a => a.key === value.from) : null
  const full = !valueKey && roomLeft(spec).values <= 0

  // A value's short name goes in where the cursor is.
  const insert = key => {
    const el = box.current
    const at = el ? el.selectionStart ?? calc.length : calc.length
    const end = el ? el.selectionEnd ?? at : at
    const next = (calc.slice(0, at) + key + calc.slice(end)).slice(0, MAX_EXPR_LENGTH)
    setCalc(next); setTouched(true)
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(at + key.length, at + key.length) } })
  }

  const apply = () => {
    const patch = {
      label: label.trim(), format: format || null, decimals: decimals === '' ? null : Number(decimals), hidden,
      ...(isCalc ? { calc: calc.trim() } : {}),
    }
    if (valueKey) return onApply(updateValue(spec, valueKey, patch))
    const entry = { calc: patch.calc, ...(patch.label ? { label: patch.label } : {}), ...(patch.format ? { format: patch.format } : {}),
      ...(patch.decimals != null ? { decimals: patch.decimals } : {}), ...(hidden ? { hidden: true } : {}) }
    onApply(addValue(spec, entry))
  }

  return (
    <Modal title={valueKey ? 'Figure: ' + valueName(catalogue, spec, value) : 'Work a figure out'} onClose={onClose}
      footer={(
        <Foot main={valueKey ? 'Done' : 'Add it'} onMain={apply} disabled={!!problem || full} testid="value-apply" onClose={onClose}
          onRemove={valueKey ? () => onApply(removeValue(spec, valueKey)) : null} removeTestid="value-remove" />
      )}>
      {value && !isCalc && (
        <p className={quiet} data-testid="value-what">
          {valueKindText(value)}{value.measure || value.field ? ': ' + pathLabel(catalogue, subjectKey, value.measure || value.field) : ''}
          {other && <span className="block mt-0.5" data-testid="value-also">From {lowerFirst(other.label || catalogue.subjects[other.subject]?.label || other.subject)}, on the row it belongs to</span>}
        </p>
      )}

      {isCalc && (
        <>
          <Field label="How it is worked out" hint="Use the figures' short names with + - * / and brackets. total(x) is x for the whole report, so net_sales / total(net_sales) is each row's share.">
            <textarea ref={box} value={calc} onChange={e => { setCalc(e.target.value); setTouched(true) }} rows={3} maxLength={MAX_EXPR_LENGTH}
              spellCheck={false} autoCapitalize="off" autoCorrect="off" data-testid="value-calc" className={cn(inputCls, 'h-auto py-2 font-mono')} />
          </Field>
          {others.length > 0 ? (
            <div role="group" aria-label="The report's figures">
              <p className={cn(quiet, 'mb-1.5')}>Tap a figure to put it in</p>
              <div className="flex flex-wrap gap-2">
                {others.map(v => (
                  <Btn key={v.key} onClick={() => insert(v.key)} data-testid="value-calc-chip" data-key={v.key} className="h-auto min-h-[48px] py-1 px-3 flex-col items-start gap-0 text-left">
                    <span className="block leading-tight">{valueName(catalogue, spec, v)}</span>
                    <span className="block text-xs font-mono font-normal text-muted-foreground leading-tight">{v.key}</span>
                  </Btn>
                ))}
              </div>
            </div>
          ) : <p className="text-sm text-amber-800">Add a figure to the report first: this one is made from the others.</p>}
          <p className={quiet}>
            Also: round(x, 2), abs(x), min(a, b), max(a, b), if(test, a, b), running(x) for a running total, rank(x) for a row&apos;s place
            {spec.compare ? ', and change(x) or previous(x) for the period compared with.' : '.'}
          </p>
          {touched && problem && <p className="text-sm text-red-700" role="alert" data-testid="value-calc-problem">{problem}</p>}
          {full && <p className="text-sm text-red-700" role="alert">A report takes {LIMITS.values} figures at most.</p>}
        </>
      )}

      <Field label="Heading" hint={isCalc ? 'What the column is called.' : 'Leave it empty to use its own name.'}>
        <input type="text" value={label} onChange={e => setLabel(e.target.value)} maxLength={LIMITS.label} placeholder={own} data-testid="value-label" className={inputCls} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Show it as">
          <Pick value={format} onChange={setFormat} data-testid="value-format" className="w-full"
            options={[{ value: '', label: isCalc ? 'A number' : 'As it comes' },
              ...Object.entries(FORMAT_NAMES).filter(([k]) => !(isCalc && k === 'number')).map(([value, name]) => ({ value, label: name }))]} />
        </Field>
        <Field label="Decimal places">
          <Pick value={decimals} onChange={setDecimals} data-testid="value-decimals" className="w-full"
            options={[{ value: '', label: 'As usual' }, ...[0, 1, 2, 3, 4].map(n => ({ value: n, label: String(n) }))]} />
        </Field>
      </div>
      {!isCalc && (
        <Check checked={hidden} onChange={setHidden} testid="value-hidden" label="Only to work others out" hint="It is counted but not shown as a column." />
      )}
      {valueKey && !isCalc && (
        <p className={quiet}>Its short name when working others out: <span className="font-mono">{valueKey}</span></p>
      )}
      {readers.length > 0 && (
        <p className="text-sm text-amber-800" data-testid="value-readers">
          Used by {readers.map(v => valueName(catalogue, spec, v)).join(', ')}. Taking it off stops {readers.length === 1 ? 'that figure' : 'those figures'} working.
        </p>
      )}
      {value && !isCalc && <Linked catalogue={catalogue} subject={subjectKey} path={value.measure || value.field} />}
    </Modal>
  )
}

// ── A filter ─────────────────────────────────────────────────

// How a day or a moment can be filtered: itself, or a part of it.
const PARTS = [{ value: '', label: 'The date' }, { value: 'weekday', label: 'Day of the week' }, { value: 'hour', label: 'Hour of the day' }]

/**
 * index: one of the report's top-level filters, or null for a new one on
 * `path`. Only plain conditions open here ("any of" and "has" filters are
 * shown in words on the shelf). With `also` (the key of another subject of
 * the report) it is one of that subject's own filters: a value set here,
 * never asked for when the report is opened, and only its rows are picked.
 */
export function FilterWindow({ catalogue, spec, index = null, path: newPath = null, also = null, today, onApply, onClose }) {
  const api = useApi()
  const other = also ? (spec.also || []).find(a => a.key === also) || null : null
  const subjectKey = other ? other.subject : spec.subject
  const list = other ? other.filters : spec.filters
  const old = index != null ? list[index] : null
  const path = old ? old.field : newPath
  const oldParam = old?.param ? spec.params.find(p => p.key === old.param) : null
  const found = useMemo(() => resolvePath(catalogue, subjectKey, path), [catalogue, subjectKey, path])
  const def = found.ok && found.kind === 'field' ? found.def : null
  const type = def?.type || 'text'
  const timed = type === 'date' || type === 'moment'
  const hasPeriod = spec.params.some(p => p.type === 'period')

  const [bucket, setBucket] = useState(old?.bucket && old.bucket !== 'day' ? old.bucket : '')
  const [op, setOp] = useState(old?.op || filterOps(type, null)[0])
  const [value, setValue] = useState(() => {
    if (old) return oldParam ? oldParam.default : old.value
    return timed ? { relative: 'last_week' } : null
  })
  // A new filter on the report's own day asks each time when nothing else does: it is the report's period.
  const [ask, setAsk] = useState(other ? false : old ? !!old.param : (path === 'date' && timed && !hasPeriod))
  const [askLabel, setAskLabel] = useState(oldParam?.label || '')

  const ops = filterOps(type, bucket || null)
  const shape = filterShape(op)
  const kind = filterValueKind(type, bucket || null, op)
  const label = pathLabel(catalogue, subjectKey, path, bucket || null)

  const pickBucket = b => {
    const first = filterOps(type, b || null)[0]
    setBucket(b); setOp(first)
    setValue(filterShape(first) === 'period' ? { relative: 'last_week' } : null)
  }
  const pickOp = next => {
    const was = [filterShape(op), filterValueKind(type, bucket || null, op)]
    const now = [filterShape(next), filterValueKind(type, bucket || null, next)]
    setOp(next)
    if (was[0] !== now[0] || was[1] !== now[1]) setValue(now[0] === 'period' ? { relative: 'last_week' } : null)
  }

  // Values found in the data, for a text field (not for personal details).
  const wantsOffers = !!def && type === 'text' && !def.pii && kind === 'text' && shape !== 'none'
  const periodFilter = spec.filters.find(f => f.field === 'date' && !f.bucket && f.op === 'in_period')
  const period = periodFilter?.param ? spec.params.find(p => p.key === periodFilter.param)?.default : periodFilter?.value
  // The report's period applies to another subject too, when it has days.
  const dated = !!catalogue.subjects[subjectKey]?.fields?.date
  const offersQ = useQuery({
    queryKey: ['report-values', subjectKey, path, (dated && period) || null],
    queryFn: () => api.post('/reports/preview', {
      rows: 60,
      spec: {
        subject: subjectKey, kind: 'summary', rows: [{ field: path }], values: [{ key: 'n', agg: 'count' }],
        filters: dated && period ? [{ field: 'date', op: 'in_period', value: period }] : [],
        sort: [{ by: 'n', dir: 'desc' }], limit: { top: 60 }, totals: { grand: false },
      },
    }),
    enabled: wantsOffers, retry: false, staleTime: 5 * 60_000,
  })
  const offers = wantsOffers ? (offersQ.data?.rows || []).map(r => r.cells?.[0]).filter(v => typeof v === 'string' && v.trim() !== '') : []

  if (!found.ok || !def) return null

  const asking = ask && shape !== 'none'
  const ok = shape === 'none' || filterValueOk(type, bucket || null, op, value) || (asking && shape !== 'period' && blank(value))
  const room = roomLeft(spec)
  const full = index == null && (other ? list.length >= LIMITS.filters : room.filters <= 0)
  const noAsk = asking && !oldParam && room.params <= 0

  const apply = () => {
    const cond = { field: path, ...(bucket ? { bucket } : {}), op, ...(shape !== 'none' ? { value: blank(value) ? null : value } : {}) }
    if (other) {
      onApply(updateAlso(spec, other.key, { filters: index != null ? list.map((f, n) => (n === index ? cond : f)) : [...list, cond] }))
      return
    }
    onApply(setFilter(spec, index ?? spec.filters.length, cond, { ask: asking, label: askLabel.trim() }))
  }
  const remove = () => onApply(other
    ? updateAlso(spec, other.key, { filters: list.filter((_, n) => n !== index) })
    : removeFilter(spec, index))
  const otherName = other ? other.label || catalogue.subjects[other.subject]?.label || other.subject : ''
  // The report's own days, rather than which of its rows count.
  const days = !other && isWhenOrWhere(spec, old || { field: path, op }, catalogue)

  return (
    <Modal title={(days ? 'Which days: ' : 'Count only some: ') + label} onClose={onClose}
      footer={(
        <Foot main={index == null ? 'Add it' : 'Done'} onMain={apply} disabled={!ok || full || noAsk} testid="filter-apply" onClose={onClose}
          onRemove={index != null ? remove : null} removeTestid="filter-remove" />
      )}>
      {other && (
        <p className={quiet} data-testid="filter-also">
          This picks which of {lowerFirst(otherName)}&apos;s rows count. The report&apos;s own rows aren&apos;t changed.
        </p>
      )}
      {timed && (
        <Field label="Go by" group>
          <Segmented value={bucket} onChange={pickBucket} label="Go by" options={PARTS.filter(p => p.value !== 'hour' || type === 'moment')} />
        </Field>
      )}
      <Field label={label}>
        <Pick value={op} onChange={pickOp} data-testid="filter-op" className="w-full" options={ops.map(o => ({ value: o, label: OP_LABELS[o] }))} />
      </Field>
      {shape !== 'none' && (
        <div data-testid="filter-value">
          <ValueInput kind={kind} shape={shape} type={type} labels={def.labels} value={value} onChange={setValue} label={label} suggestions={offers} today={today} />
          {type === 'percent' && <p className={cn(quiet, 'mt-1.5')}>Typed as a percentage: 20 is 20%.</p>}
          {type === 'duration' && <p className={cn(quiet, 'mt-1.5')}>Typed in minutes.</p>}
        </div>
      )}
      {shape !== 'none' && !other && (
        <div className="space-y-2">
          <Check checked={ask} onChange={setAsk} testid="filter-ask" label="Ask each time the report is opened"
            hint={shape === 'period' ? 'Whoever opens it can pick other days. What is set here is what it opens with.' : 'Whoever opens it can pick something else. What is set here is what it opens with. Leave it empty to open with everything.'} />
          {ask && (
            <Field label="What to call the choice" hint="Leave it empty to use its own name.">
              <input type="text" value={askLabel} onChange={e => setAskLabel(e.target.value)} maxLength={LIMITS.label} placeholder={label} data-testid="filter-ask-label" className={inputCls} />
            </Field>
          )}
        </div>
      )}
      {full && <p className="text-sm text-red-700" role="alert">A report can be narrowed down {LIMITS.filters} ways at most.</p>}
      {noAsk && <Note tone="late">A report asks for {LIMITS.params} things at most. Take one off, or untick Ask each time.</Note>}
      {def.about && <p className={quiet}>{def.about}</p>}
      <Linked catalogue={catalogue} subject={subjectKey} path={path} />
    </Modal>
  )
}
