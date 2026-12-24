// src/components/cashRecon/StatementRead.jsx
//
// "Read a card statement": a photo or a PDF of a bank or card statement goes
// to Pepper (POST /api/ai/statements/read) and comes back as a list to tick.
// A payment the cash-up holds already starts unticked and says which expense
// it is; one on a day that is sent in can't be ticked. Save puts the ticked
// ones on their own days, all or none, as paid by card. Used by the day's
// petty cash (Expenses.jsx) and the phone's Expenses page.
//
//   <StatementButton venueId categories date onSaved />
//     date            the day on the screen, which reads what is saved itself
//     onSaved(rows)   the expenses made, each with its date

import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { useApi } from '@/lib/api'
import { Btn, Check, DateButton, ErrorNote, Modal, Note } from '@/components/kit'
import { useAiStatus } from '@/components/ai/ChatView'
import { prepareFile } from '@/components/ai/attachments'
import { fileToBase64 } from '@/components/purchasing/shared'
import { CategoryPick, LOST_WORDS, lostAnswer } from './SplitReceipt'
import { fmt, todayStr } from './parts'

const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,application/pdf,.pdf'
const dayWords = d => format(parseISO(d), 'EEE d MMM yyyy')
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

export function StatementButton({ venueId, categories, date = null, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: ai } = useAiStatus()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [read, setRead] = useState(null)
  const [done, setDone] = useState(null) // the sentence once they are saved
  const input = useRef(null)
  if (!ai?.can_chat) return null

  async function pick(e) {
    const raw = e.target.files?.[0]
    e.target.value = ''
    if (!raw) return
    setError(null); setDone(null)
    if (!/^image\//.test(raw.type) && raw.type !== 'application/pdf' && !/\.pdf$/i.test(raw.name)) { setError(new Error('Use a photo or a PDF of the statement.')); return }
    setBusy(true)
    try {
      const file = await prepareFile(raw)
      setRead(await api.post('/ai/statements/read', { venue_id: venueId, file: { name: file.name, data: await fileToBase64(file) } }))
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  function saved(rows) {
    const days = new Set(rows.map(r => r.date)).size
    setRead(null)
    setDone(`${count(rows.length, 'expense')} saved, ${days === 1 ? 'on ' + dayWords(rows[0].date) : 'on ' + days + ' days'}. ${rows.length === 1 ? 'It counts' : 'They count'} as paid by card.`)
    qc.invalidateQueries({ queryKey: ['cash-recon-week'] })
    qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId] })
    qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId], predicate: q => q.queryKey[2] !== date })
    onSaved?.(rows)
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={pick} data-testid="statement-input" />
      <Btn busy={busy} className="h-12" onClick={() => input.current?.click()} data-testid="statement-read">
        {!busy && <FileText className="w-4 h-4" />}
        {busy ? `${ASSISTANT_NAME} is reading the statement…` : 'Read a card statement'}
      </Btn>
      <ErrorNote error={error} />
      {done && <Note tone="done" testid="statement-done">{done}</Note>}
      {read && <StatementWindow venueId={venueId} read={read} categories={categories} onClose={() => setRead(null)} onSaved={saved} />}
    </div>
  )
}

function StatementWindow({ venueId, read, categories, onClose, onSaved }) {
  const api = useApi()
  const [rows, setRows] = useState(() => read.rows.map(r => ({ ...r, id: crypto.randomUUID(), undated: !r.date, on: !r.already && !r.sent_in && !!r.date })))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const set = (id, patch) => setRows(list => list.map(r => (r.id === id ? { ...r, ...patch } : r)))
  const on = rows.filter(r => r.on)
  const already = rows.filter(r => r.already).length
  const lost = lostAnswer(error)

  async function save() {
    setSaving(true); setError(null)
    try {
      const { expenses } = await api.post(`/venues/${venueId}/cash-recon/expenses/several`, {
        expenses: on.map(r => ({ id: r.id, date: r.date, description: r.description, amount: r.amount, vat_amount: 0, category_id: r.category_id, paid_by_card: true, notes: null })),
      })
      onSaved(expenses)
    } catch (e) {
      setError(e); setSaving(false)
    }
  }

  const gone = [
    read.left_out > 0 && `${count(read.left_out, 'payment in or refund', 'payments in and refunds')} left out.`,
    read.unread > 0 && `${count(read.unread, 'line')} had no amount ${ASSISTANT_NAME} could read: add ${read.unread === 1 ? 'it' : 'them'} by hand.`,
    read.cut > 0 && `${count(read.cut, 'more payment')} didn't fit: read the statement a few pages at a time.`,
    read.notes,
  ].filter(Boolean)

  return (
    <Modal wide title="What was paid by card" onClose={onClose} dirty={on.length > 0} saving={saving} testid="statement-window"
      footer={(
        <>
          <Btn kind="main" className="h-12" busy={saving} disabled={!on.length} onClick={save} data-testid="statement-save">
            {on.length ? 'Save ' + count(on.length, 'expense') : 'Nothing ticked'}
          </Btn>
          <span className="self-center text-sm font-semibold tabular-nums" data-testid="statement-total">{fmt(on.reduce((s, r) => s + r.amount, 0))}</span>
        </>
      )}>
      <p className="text-sm">
        {rows.length ? 'Tick what to save as an expense. Each goes on its own day as paid by card, so nothing comes off the till\'s cash.' : 'Nothing was paid out on this statement.'}
        {already > 0 && ' ' + (already === 1 ? 'One looks' : already + ' look') + ' to be in the cash-up already, so ' + (already === 1 ? 'it isn\'t' : 'they aren\'t') + ' ticked.'}
      </p>
      {gone.length > 0 && <Note testid="statement-notes">{gone.join(' ')}</Note>}
      {lost ? <Note testid="statement-lost">{LOST_WORDS}</Note> : <ErrorNote error={error} />}
      <fieldset disabled={saving || lost} className="space-y-2 min-w-0">
        {rows.map(r => (
          <div key={r.id} className="rounded-lg border bg-background px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="statement-row">
            <Check className="flex-1 min-w-[11rem]" checked={r.on} disabled={r.sent_in || !r.date} onChange={v => set(r.id, { on: v })} label={r.description}
              hint={r.date ? dayWords(r.date) : 'Pick its day first: it couldn\'t be read.'} />
            <span className="text-base font-semibold tabular-nums">{fmt(r.amount)}</span>
            {r.undated && (
              <DateButton value={r.date} max={todayStr()} label={'The day of ' + r.description} onChange={d => set(r.id, { date: d, on: true })} className="h-12" />
            )}
            {categories.length > 0 && !r.sent_in && (
              <CategoryPick label={'Category of ' + r.description} value={r.category_id} onChange={v => set(r.id, { category_id: v })} categories={categories} className="h-12 w-full sm:w-44" />
            )}
            {r.already && <p className="basis-full text-sm text-amber-800">Already there: {r.already.description}, {dayWords(r.already.date)}.</p>}
            {r.sent_in && <p className="basis-full text-sm text-muted-foreground">That day is sent in, so it takes no more expenses.</p>}
          </div>
        ))}
      </fieldset>
    </Modal>
  )
}
