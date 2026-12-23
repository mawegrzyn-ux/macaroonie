// src/pages/Customers.jsx: the people who have booked, ordered or been added
// (/customers), the whole group's.
//
// Find one by name, phone (however it is typed, shared/phone.js) or email. A
// tap opens them beside the list on a wide screen, over it on a tablet
// (components/bookings/CustomerPanel.jsx).
// ?customer=<id> opens that customer (a report's row, the Bookings page's
// search: lib/linked.js).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Newspaper, Plus, Search, Upload, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useLinked } from '@/lib/linked'
import { retryUnlessRefused } from '@/components/reports/shared'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, PageHeader, Pick, Segmented, ViewOnly, inputCls } from '@/components/kit'
import { useWide } from '@/components/bookings/DayNav'
import CustomerPanel from '@/components/bookings/CustomerPanel'
import { parseCustomers } from '@/components/bookings/customerCsv'

const PAGE = 50
const SORTS = [
  { value: 'updated_at desc', label: 'Lately seen first' },
  { value: 'name asc', label: 'Name, A to Z' },
  { value: 'visits desc', label: 'Most visits first' },
  { value: 'created_at desc', label: 'Newest first' },
]
const people = n => n.toLocaleString('en-GB') + (n === 1 ? ' person' : ' people')

export default function Customers() {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const wide = useWide()
  const perm = usePermission('customers')
  const { canManage } = perm
  const [typed, setTyped] = useState('')
  const [find, setFind] = useState('')
  const [who, setWho] = useState('all')            // 'all' | 'news'
  const [sort, setSort] = useState(SORTS[0].value)
  const [open, setOpen] = useState(null)           // 'add' | 'import'
  const [gone, setGone] = useState(null)           // what was just done to someone who left the list, said on the page
  // A customer a link asks for opens straight away; closing it ends the link.
  const linked = useLinked('customer')
  const [selectedId, setSelectedId] = useState(linked.customer)
  useEffect(() => { if (linked.customer && selectedId !== linked.customer) linked.clear() }, [selectedId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => setFind(typed.trim()), 300); return () => clearTimeout(t) }, [typed])

  const [col, dir] = sort.split(' ')
  const list = useInfiniteQuery({
    queryKey: ['customers', find, sort, who],
    queryFn: ({ pageParam }) => api.get(`/customers?q=${encodeURIComponent(find)}&limit=${PAGE}&offset=${pageParam}&sort=${col}&dir=${dir}${who === 'news' ? '&newsletter=1' : ''}`),
    initialPageParam: 0,
    getNextPageParam: (last, all) => { const n = all.reduce((t, p) => t + p.rows.length, 0); return n < last.total ? n : undefined },
    staleTime: 30_000,
  })
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list
  const rows = useMemo(() => list.data?.pages.flatMap(p => p.rows) ?? [], [list.data])
  const total = list.data?.pages[0]?.total ?? null

  // More as the end of the list comes near.
  const end = useRef(null)
  useEffect(() => {
    if (!end.current) return undefined
    const io = new IntersectionObserver(e => { if (e[0].isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage() }, { rootMargin: '200px' })
    io.observe(end.current)
    return () => io.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, rows.length])

  const one = useQuery({ queryKey: ['customers', selectedId], queryFn: () => api.get('/customers/' + selectedId), enabled: !!selectedId, retry: retryUnlessRefused })
  const fresh = () => qc.invalidateQueries({ queryKey: ['customers'] })
  const pick = id => leave(() => { setGone(null); setSelectedId(id) })
  const says = total == null ? ' ' : find ? people(total) + (total === 1 ? ' matches' : ' match') + ' "' + find + '".'
    : who === 'news' ? people(total) + (total === 1 ? ' gets' : ' get') + ' the newsletter.' : people(total) + ' have booked, ordered or been added.'
  const panel = selectedId && one.data?.id === selectedId && (
    <CustomerPanel key={selectedId} customer={one.data} inlineMode={wide} onClose={() => setSelectedId(null)} onGone={said => { setSelectedId(null); setGone(said); fresh() }} />
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Customers" says={says}>
        <ViewOnly perm={perm} />
        {canManage && <Btn onClick={() => setOpen('import')}><Upload className="w-4 h-4" /> Bring in a list</Btn>}
        {canManage && <Btn kind="main" onClick={() => setOpen('add')} data-testid="add-customer"><Plus className="w-4 h-4" /> Add a customer</Btn>}
      </PageHeader>
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-6 pb-8 pt-1 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[16rem] max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
              <input value={typed} onChange={e => setTyped(e.target.value)} aria-label="Find a customer" placeholder="Name, phone or email" className={cn(inputCls, 'pl-10 pr-12')} data-testid="find-customer" />
              {typed && <IconBtn icon={X} label="Clear" onClick={() => setTyped('')} className="absolute right-0 top-0" />}
            </div>
            <Segmented value={who} onChange={setWho} label="Which customers" options={[{ value: 'all', label: 'Everyone' }, { value: 'news', label: 'Newsletter' }]} />
            <Pick value={sort} onChange={setSort} options={SORTS} label="Order" className="ml-auto" />
          </div>
          {gone && <Note tone="done" testid="customer-gone" className="flex flex-wrap items-center gap-3"><span role="status" className="flex-1 min-w-[12rem]">{gone}</span><Btn onClick={() => setGone(null)}>OK</Btn></Note>}
          {selectedId && one.error && (
            <Note testid="link-not-found" className="flex flex-wrap items-center gap-3">
              <span className="flex-1 min-w-[12rem]">That customer couldn&apos;t be opened: {one.error.message}</span>
              <Btn onClick={() => setSelectedId(null)}>OK</Btn>
            </Note>
          )}
          <ErrorNote error={list.error} />
          {list.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {list.data && !rows.length && (find
            ? <p className="text-base">Nobody matches &quot;{find}&quot;. Try part of the name, or the last digits of the phone number.</p>
            : who === 'news'
              ? <EmptyPage title="Nobody gets the newsletter yet" text="Guests ask for it with the tick when they order online." />
              : (
                <EmptyPage title="No customers yet" text="People are added by themselves when they book or order online. You can add someone too, or bring in a list from your last system.">
                  {canManage && <Btn kind="next" onClick={() => setOpen('add')}><Plus className="w-4 h-4" /> Add a customer</Btn>}
                </EmptyPage>
              ))}
          {rows.length > 0 && (
            <ul className="rounded-xl border divide-y overflow-hidden" data-testid="customers">
              {rows.map(c => (
                <li key={c.id}>
                  {/* kit-ok: the whole row is one tap target */}
                  <button type="button" onClick={() => pick(c.id)} aria-current={selectedId === c.id || undefined} data-testid="customer-row"
                    className={cn('w-full flex items-center gap-4 px-4 py-2.5 min-h-[64px] text-left touch-manipulation', selectedId === c.id ? 'bg-accent' : 'hover:bg-muted')}>
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2 text-base font-semibold"><span className="truncate">{c.name}</span>
                        {c.marketing_opt_in && <Newspaper className="w-4 h-4 shrink-0 text-muted-foreground" aria-label="Gets the newsletter" />}</span>
                      <span className="block text-sm text-muted-foreground truncate">{[c.phone, c.email].filter(Boolean).join(', ') || 'No phone or email'}</span>
                    </span>
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{c.visits ? c.visits + (c.visits === 1 ? ' visit' : ' visits') : 'No visits yet'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p ref={end} className="text-sm text-muted-foreground text-center" role="status">{isFetchingNextPage ? 'Loading more…' : ''}</p>
        </div>
        {wide && panel && <div className="w-[26rem] shrink-0 border-l">{panel}</div>}
      </div>
      {!wide && panel}
      {open === 'add' && <Add onClose={() => setOpen(null)} onAdded={id => { setOpen(null); fresh(); setSelectedId(id) }} />}
      {open === 'import' && <BringIn onClose={() => setOpen(null)} onDone={() => { setOpen(null); fresh() }} />}
    </div>
  )
}

function Add({ onClose, onAdded }) {
  const api = useApi()
  const [f, setF] = useState({ name: '', phone: '', email: '', notes: '' })
  const put = k => e => { const v = e.target.value; setF(x => ({ ...x, [k]: v })) }
  const add = useMutation({
    mutationFn: () => api.post('/customers', { name: f.name.trim(), email: f.email.trim() || null, phone: f.phone.trim() || null, notes: f.notes.trim() || null }),
    onSuccess: c => onAdded(c.id),
  })
  return (
    <Modal title="Add a customer" onClose={onClose} dirty={Object.values(f).some(Boolean)}
      footer={<><Btn kind="main" type="submit" form="add-customer" busy={add.isPending} disabled={!f.name.trim()}>Add them</Btn><Btn onClick={onClose}>Cancel</Btn></>}>
      <form id="add-customer" className="space-y-4" onSubmit={e => { e.preventDefault(); if (f.name.trim()) add.mutate() }}>
        <Field label="Name"><input value={f.name} onChange={put('name')} maxLength={200} autoFocus className={inputCls} /></Field>
        <Field label="Phone"><input type="tel" inputMode="tel" value={f.phone} onChange={put('phone')} maxLength={30} className={inputCls} /></Field>
        <Field label="Email"><input type="email" inputMode="email" value={f.email} onChange={put('email')} className={inputCls} /></Field>
        <Field label="Note for staff" hint="Such as a favourite table, or an allergy."><textarea value={f.notes} onChange={put('notes')} rows={2} maxLength={2000} className={cn(inputCls, 'h-auto py-2')} /></Field>
        <ErrorNote error={add.error} />
      </form>
    </Modal>
  )
}

/** A list from another system: a file, or pasted. Someone with the same email is brought up to date, not added twice. */
function BringIn({ onClose, onDone }) {
  const api = useApi()
  const [text, setText] = useState('')
  const rows = useMemo(() => parseCustomers(text), [text])
  const bring = useMutation({ mutationFn: () => api.post('/customers/import', { customers: rows }) })
  const r = bring.data
  const n = rows.length.toLocaleString('en-GB')
  return (
    <Modal title="Bring in a list" onClose={r ? onDone : onClose} dirty={!!text && !r}
      footer={r ? <Btn kind="main" onClick={onDone}>Done</Btn>
        : <><Btn kind="main" busy={bring.isPending} disabled={!rows.length} onClick={() => bring.mutate()}>{rows.length ? 'Bring in ' + n + (rows.length === 1 ? ' person' : ' people') : 'Bring them in'}</Btn><Btn onClick={onClose}>Cancel</Btn></>}>
      {!r ? (
        <>
          <p className="text-sm">Save the list from your last system as a CSV file, one person a line: <strong>name, email, phone, notes, visits</strong>. Phone and email can be either way round.</p>
          <Field label="Choose the file"><input type="file" accept=".csv,text/csv,text/plain" className={cn(inputCls, 'py-2')} onChange={async e => { const file = e.target.files?.[0]; if (file) setText(await file.text()) }} data-testid="customer-file" /></Field>
          <Field label="Or paste it here" hint="More columns named as your own fields fill those in, when the first line has the headings.">
            <textarea value={text} onChange={e => setText(e.target.value)} rows={6} placeholder={'name,email,phone,notes,visits\nJane Doe,jane@example.com,+447700900123,,3'} className={cn(inputCls, 'h-auto py-2 font-mono')} data-testid="customer-paste" />
          </Field>
          {rows.length > 0 && <p className="text-sm" data-testid="customer-preview">{n} found. The first: <strong>{rows[0].name}</strong>{[rows[0].email, rows[0].phone].filter(Boolean).map(v => ', ' + v).join('')}.</p>}
          {text.trim() && !rows.length && <Note>No names found in that. Is it a CSV file, with a name first on each line?</Note>}
          <ErrorNote error={bring.error} />
        </>
      ) : (
        <div className="space-y-3 text-base" data-testid="customer-imported">
          <Note tone="done">{r.created} new, {r.updated} brought up to date{r.skipped ? ', ' + r.skipped + ' skipped' : ''}.</Note>
          {r.custom_set > 0 && <p data-testid="customer-import-own">Your own fields filled in on {r.custom_set}.</p>}
          {(r.required_missing ?? []).map(m => <p key={m.label} className="text-sm text-amber-800" data-testid="customer-import-missing">{m.rows} without {m.label}: it is asked for when they are next changed.</p>)}
          {(r.notes ?? []).slice(0, 50).map((x, i) => <p key={i} className="text-sm text-amber-800">{x.name}: {x.note}</p>)}
          {(r.errors ?? []).length > 0 && <Note tone="late">{r.errors.length} not brought in: {r.errors.slice(0, 20).map(e => e.name + ' (' + e.error + ')').join(', ')}.</Note>}
        </div>
      )}
    </Modal>
  )
}
