// Loyalty > Members: find someone, and see at once what they have and
// whether their card works. A tap opens them (MemberPage.jsx). Filters,
// the order and the download are behind one button, which says how many are set.

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Download, Plus, Search, SlidersHorizontal, Users, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Chip, EmptyPage, ErrorNote, Field, IconBtn, Modal, Pick, inputCls } from '@/components/kit'
import { balanceLine, memberState, membersCount, visitLine, whoLine } from '@shared/loyaltyWords.js'
import { ReadToThem, Spinner } from './parts'

const SORTS = [
  { value: 'recent', label: 'Last seen first' }, { value: 'joined', label: 'Newest first' }, { value: 'points', label: 'Most points first' },
  { value: 'visits', label: 'Most visits first' }, { value: 'name', label: 'Name, A to Z' },
]
const STATUSES = [{ value: 'active', label: 'Active' }, { value: 'closed', label: 'Closed' }, { value: 'erased', label: 'Erased' }, { value: 'all', label: 'Everyone' }]
const IN = [{ value: '', label: 'Members and accounts' }, { value: 'in', label: 'In the programme' }, { value: 'account', label: 'Account only' }]
const NEWS = [{ value: '', label: 'Newsletter or not' }, { value: '1', label: 'Gets the newsletter' }, { value: '0', label: 'No newsletter' }]
const PAGE = 50

/** Someone with an account only (gift vouchers): not in the programme, earns nothing. */
export function StateChip({ m, testid }) {
  const s = memberState(m)
  return <Chip tone={s.tone} testid={testid ?? (s.label === 'Account only' ? 'loy-account-only' : undefined)}>{s.label}</Chip>
}

export function MembersTab({ perm, onOpen, label, programme, onProgramme, onAdd }) {
  const api = useApi()
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('active')
  const [marketing, setMarketing] = useState('')
  const [tag, setTag] = useState('')
  const [sort, setSort] = useState('recent')
  const [offset, setOffset] = useState(0)
  const [more, setMore] = useState(!!programme)
  useEffect(() => { const t = setTimeout(() => { setSearch(q.trim()); setOffset(0) }, 300); return () => clearTimeout(t) }, [q])
  const query = new URLSearchParams({ status, sort, limit: String(PAGE), offset: String(offset), ...(search ? { q: search } : {}), ...(programme ? { programme } : {}), ...(marketing ? { marketing } : {}), ...(tag ? { tag } : {}) }).toString()
  const { data, isLoading, error } = useQuery({ queryKey: ['loyalty', 'members', query], queryFn: () => api.get('/loyalty/members?' + query), placeholderData: p => p })
  const filter = setter => v => { setter(v); setOffset(0) }
  const download = useMutation({ mutationFn: () => api.download('/loyalty/members.csv?' + query, 'loyalty-members.csv') })
  const set = [status !== 'active', !!programme, !!marketing, !!tag].filter(Boolean).length
  const filtered = set > 0
  const everyone = () => { setStatus('active'); setMarketing(''); setTag(''); setOffset(0); if (programme) onProgramme('') }
  const members = data?.members ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[18rem]">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Name, email, phone or member number" aria-label="Find a member" autoComplete="off" spellCheck={false}
            className={cn(inputCls, 'h-14 pl-12 pr-14 text-base')} data-testid="loy-member-search" />
          {q && <IconBtn icon={X} label="Clear" onClick={() => setQ('')} className="absolute right-1 top-1" />}
        </div>
        <Btn className="h-14" onClick={() => setMore(v => !v)} aria-expanded={more} data-testid="loy-member-more"><SlidersHorizontal className="w-4 h-4" /> Filter and sort{filtered ? ' (' + set + ')' : ''}</Btn>
      </div>
      {more && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3">
          <Pick value={status} onChange={filter(setStatus)} options={STATUSES} label="Membership" data-testid="loy-member-status" />
          <Pick value={programme} onChange={filter(onProgramme)} options={IN} label="In the programme" data-testid="loy-member-programme" />
          <Pick value={marketing} onChange={filter(setMarketing)} options={NEWS} label="Newsletter" />
          {(data?.tags?.length || 0) > 0 && <Pick value={tag} onChange={filter(setTag)} label="Tag" options={[{ value: '', label: 'Any tag' }, ...data.tags.map(t => ({ value: t, label: t }))]} />}
          <Pick value={sort} onChange={filter(setSort)} options={SORTS} label="Order" />
          {filtered && <Btn onClick={everyone}>Clear the filters</Btn>}
          {perm.canManage && <Btn busy={download.isPending} onClick={() => download.mutate()} data-testid="loy-members-csv" className="ml-auto"><Download className="w-4 h-4" /> Download this list</Btn>}
        </div>
      )}
      <ErrorNote error={error || download.error} />
      {isLoading ? <Spinner /> : !data ? null : !members.length ? (
        search || filtered
          ? <p className="text-base" data-testid="loy-member-empty">{search ? <>Nobody matches &quot;{search}&quot;{filtered ? ' with these filters' : ''}. Try part of the name, or the whole email.</> : programme === 'account' && !marketing && !tag && status === 'active' ? 'Nobody has an account only.' : 'Nobody matches these filters.'}</p>
          : (
            <EmptyPage icon={Users} title="No members yet" text="Guests join on your website, at the till, on the kiosk or when they order online. You can add someone who asks in person too." testid="loy-member-empty">
              {perm.canManage && <Btn kind="main" onClick={onAdd}><Plus className="w-4 h-4" /> Add a member</Btn>}
            </EmptyPage>
          )
      ) : (
        <>
          <p className="text-sm text-muted-foreground" data-testid="loy-member-count" role="status">{membersCount(data.total || 0, data.accounts_only || 0, programme)}{search ? (data.total === 1 ? ' matches "' : ' match "') + search + '"' : ''}</p>
          <div className="rounded-xl border bg-background divide-y overflow-hidden" data-testid="loy-member-list">
            {members.map(m => (
              // kit-ok: the whole row opens the member
              <button key={m.id} type="button" onClick={() => onOpen(m.id)} data-testid={'loy-member-' + m.id}
                className="w-full text-left px-4 py-3 flex items-center gap-4 hover:bg-muted touch-manipulation min-h-[72px]">
                <span className="flex-1 min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold break-words">{m.name || 'Erased member'}</span>
                    <StateChip m={m} />
                    {m.marketing_opt_in && <Chip tone="info">Newsletter</Chip>}
                    {m.tags.map(t => <Chip key={t}>{t}</Chip>)}
                  </span>
                  <span className="block text-sm text-muted-foreground break-words">{whoLine(m)}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={cn('block text-base font-semibold tabular-nums', !m.in_programme && 'text-sm font-normal text-muted-foreground')}>{balanceLine(m, label)}</span>
                  <span className="block text-sm text-muted-foreground">{visitLine(m)}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
          {data.total > PAGE && (
            <div className="flex items-center gap-3">
              <Btn disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Btn>
              <span className="text-sm text-muted-foreground tabular-nums">{offset + 1} to {Math.min(offset + PAGE, data.total)} of {data.total.toLocaleString('en-GB')}</span>
              <Btn disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Next</Btn>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** words: the joining words with the group's names in (shared/loyalty.js signupWords()). */
export function AddMember({ venues, words, onClose, onAdded }) {
  const api = useApi()
  const qc = useQueryClient()
  const [f, setF] = useState({ name: '', email: '', phone: '', marketing: false, agreed: false, venue_id: venues.length === 1 ? venues[0].id : '' })
  const set = patch => setF(x => ({ ...x, ...patch }))
  const add = useMutation({
    mutationFn: () => api.post('/loyalty/members', { ...f, phone: f.phone || null, venue_id: f.venue_id || null }),
    onSuccess: m => { qc.invalidateQueries({ queryKey: ['loyalty'] }); onAdded(m) },
  })
  return (
    <Modal title="Add a member" onClose={onClose} footer={(
      <>
        {/* A refusal shows by the button: the form can be scrolled away from it. */}
        {add.error && <div className="w-full"><ErrorNote error={add.error} /></div>}
        <Btn kind="main" busy={add.isPending} disabled={!f.name.trim() || !f.email.trim() || !f.agreed} onClick={() => add.mutate()} data-testid="loy-member-add-save">Add the member</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>
    )}>
      <p className="text-sm text-muted-foreground">For a guest who asks to join in person. They see their card on your loyalty page by signing in with that email.</p>
      <Field label="Name"><input value={f.name} onChange={e => set({ name: e.target.value })} className={inputCls} data-testid="loy-member-add-name" /></Field>
      <Field label="Email"><input type="email" value={f.email} onChange={e => set({ email: e.target.value })} className={inputCls} data-testid="loy-member-add-email" /></Field>
      <Field label="Phone (optional)"><input type="tel" inputMode="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} className={inputCls} /></Field>
      {venues.length > 1 && (
        <Field label="Joined at">
          <Pick label="Joined at" value={f.venue_id} onChange={v => set({ venue_id: v })} className="w-full" options={[{ value: '', label: 'No venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
        </Field>
      )}
      <ReadToThem words={words} />
      <Check checked={f.agreed} onChange={v => set({ agreed: v })} testid="loy-member-add-agreed" label="The guest agreed to join" />
      <Check checked={f.marketing} onChange={v => set({ marketing: v })} label="They want the newsletter" hint="Only if they asked for it themselves." />
    </Modal>
  )
}
