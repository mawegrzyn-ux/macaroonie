// src/pages/GuestChats.jsx
//
// Guest chats (/guest-chats, docs/WHATSAPP.md, migration 434): what guests
// write to the group's WhatsApp number and what the assistant answers, read
// only for now, with the ones who need a person first; and the numbers
// themselves (Manage): connecting one, switching it on, its monthly limit.
// Use may stop the assistant on a number at once, from either tab.
// The API is routes/guestChats.js. Loaded on demand (routes/pepper.jsx).
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, isToday, parseISO } from 'date-fns'
import { ArrowLeft, Loader2, MessagesSquare, OctagonX, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { DEFAULT_MONTHLY_MESSAGES } from '@shared/whatsapp.js'
import {
  Ask, Btn, Chip, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, NumberBox, PageHeader, Pick, SaveRow, Section, Segmented, Switch, inputCls,
} from '@/components/kit'

const REFRESH = 10_000
const when = iso => { const d = parseISO(iso); return format(d, isToday(d) ? 'HH:mm' : 'EEE d MMM, HH:mm') }
const nameOf = c => c.profile_name || c.phone || 'A guest'
const KIND_WORDS = { voice: 'Voice note', file: 'Picture or file', other: 'Something the chat can\'t show', reaction: 'Reacted', system: 'WhatsApp notice' }
// WhatsApp's *bold* marks are left out.
const wordsOf = m => String(m.body || '').replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s.,:;!?)])/g, '$1$2') || KIND_WORDS[m.kind] || ''
const STATUS = { sending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Read' }

function useNumbers() {
  const api = useApi()
  return useQuery({ queryKey: ['guest-chats', 'numbers'], queryFn: () => api.get('/guest-chats/numbers'), refetchInterval: 60_000 })
}
/** A change to the numbers: every answer is the whole list again. */
function useNumberChange(fn) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: r => qc.setQueryData(['guest-chats', 'numbers'], r) })
}

function GuestChats() {
  const api = useApi()
  const { canUse, canManage } = usePermission('guest_chats')
  // Someone limited to certain venues: a number is the whole group's, so stopping it isn't theirs.
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const limited = !!me?.venues_limited
  const [tab, setTab] = useState('chats')
  const { data, isLoading, error } = useNumbers()
  const numbers = data?.numbers ?? []
  const on = numbers.filter(n => n.is_on)
  const says = !data ? null
    : !numbers.length ? 'No WhatsApp number is connected yet.'
    : !on.length ? 'The assistant is stopped. Guests who write are given your phone number.' + (canManage ? '' : ' An owner or admin can switch it on again.')
    : !data.assistant_ready ? 'The assistant can\'t answer yet. Guests who write are given your phone number.'
    : data.assistant_used_pct >= 100 ? 'The assistant\'s allowance for this month is used up. Guests are given your phone number until the 1st.'
    : on.every(n => n.sent_this_month >= n.monthly_messages) ? 'This month\'s messages are used up. Guests are given your phone number until the 1st.'
    : 'The assistant is answering on ' + on.filter(n => n.sent_this_month < n.monthly_messages).map(n => n.display_phone).join(' and ') + '.'
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader icon={MessagesSquare} title="Guest chats" says={says}>
        {canUse && !limited && on.map(n => <StopNumber key={n.id} number={n} many={on.length > 1} />)}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-6xl space-y-4">
          {canManage && (
            <Segmented label="Guest chats" value={tab} onChange={setTab}
              options={[{ value: 'chats', label: 'Chats', testid: 'gc-tab-chats' }, { value: 'numbers', label: 'Numbers', testid: 'gc-tab-numbers' }]} />
          )}
          <ErrorNote error={error} />
          {numbers.filter(n => n.last_error).map(n => (
            <Note key={n.id} tone="late" testid="gc-error">Something went wrong on {n.display_phone} ({when(n.last_error_at)}): {n.last_error}</Note>
          ))}
          {data && numbers.length > 0 && !data.assistant_ready && <Note>The assistant isn&apos;t set up on this server yet: ask Macaroonie support.</Note>}
          {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
            : tab === 'numbers' && canManage ? <Numbers data={data} />
            : <Chats canUse={canUse} canManage={canManage} limited={limited} everyVenue={numbers.some(n => !n.venue_id)} connected={numbers.length > 0} onSetUp={() => setTab('numbers')} />}
        </div>
      </div>
    </div>
  )
}

function StopNumber({ number, many }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const stop = useNumberChange(() => api.post(`/guest-chats/numbers/${number.id}/stop`, {}))
  return (
    asking ? (
      <Ask className="max-w-md" title={'Stop the assistant on ' + number.display_phone + '?'} yes="Yes, stop it" busy={stop.isPending} error={stop.error}
        text="Guests who write are given your phone number until someone with Manage switches it on again under Numbers."
        onYes={() => stop.mutate()} onNo={() => setAsking(false)} testid="gc-stop-ask" />
    ) : (
      <Btn onClick={() => setAsking(true)} data-testid="gc-stop">
        <OctagonX className="w-4 h-4" /> Stop the assistant{many ? ' on ' + number.display_phone : ''}
      </Btn>
    )
  )
}

// ── The chats ────────────────────────────────────────────────

function Chats({ canUse, canManage, limited, everyVenue, connected, onSetUp }) {
  const api = useApi()
  const [open, setOpen] = useState(null)
  const { data, isLoading, error } = useQuery({ queryKey: ['guest-chats', 'list'], queryFn: () => api.get('/guest-chats'), refetchInterval: REFRESH })
  const chats = data?.chats ?? []
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
  if (error) return <ErrorNote error={error} />
  if (!chats.length) {
    return (
      <EmptyPage icon={MessagesSquare} testid="gc-empty" title={connected ? (limited && everyVenue ? 'No chats to show you' : 'Nobody has written yet') : 'Guests can\'t write to you on WhatsApp yet'}
        text={connected && limited && everyVenue ? 'Chats on a number for every venue are shown only to people who have every venue.'
          : connected ? 'What guests write to your WhatsApp number shows here, with the assistant\'s answers.'
          : 'Connect a WhatsApp number and the assistant answers questions about the menu and opening times, and takes bookings.'}>
        {!connected && canManage && <Btn kind="main" onClick={onSetUp}>Connect a number</Btn>}
      </EmptyPage>
    )
  }
  const waiting = chats.filter(c => c.needs_person_at)
  const rest = chats.filter(c => !c.needs_person_at)
  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)] items-start">
      <div className={cn('space-y-4', open && 'hidden lg:block')} data-testid="gc-list">
        {waiting.length > 0 && <ChatList title="Needs a person" chats={waiting} open={open} onOpen={setOpen} />}
        {rest.length > 0 && <ChatList title={waiting.length ? 'The rest' : 'Chats'} chats={rest} open={open} onOpen={setOpen} />}
      </div>
      <div className={cn(!open && 'hidden lg:block')}>
        {open ? <OneChat key={open} id={open} canUse={canUse} onBack={() => setOpen(null)} />
          : <p className="rounded-xl bg-muted px-6 py-10 text-center text-sm text-muted-foreground">Pick a chat to read it.</p>}
      </div>
    </div>
  )
}

function ChatList({ title, chats, open, onOpen }) {
  return (
    <Section title={title}>
      <ul className="rounded-lg bg-background divide-y overflow-hidden">
        {chats.map(c => (
          <li key={c.id}>
            {/* kit-ok: the whole row opens the chat */}
            <button type="button" onClick={() => onOpen(c.id)} aria-pressed={open === c.id} data-testid="gc-row"
              className={cn('w-full min-h-[64px] px-4 py-3 text-left touch-manipulation space-y-0.5', open === c.id && 'bg-accent')}>
              <span className="flex items-baseline gap-2">
                <span className="flex-1 min-w-0 truncate text-sm font-semibold">{nameOf(c)}</span>
                <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">{when(c.last_message_at)}</span>
              </span>
              <span className="block truncate text-sm text-muted-foreground">
                {c.last_direction === 'out' ? 'Us: ' : ''}{wordsOf({ body: c.last_body, kind: c.last_kind })}
              </span>
              {(c.needs_person_at || c.bookings > 0 || c.venue_name) && (
                <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {c.needs_person_at && <Chip tone="due">Needs a person</Chip>}
                  {c.bookings > 0 && <Chip tone="info">Booking</Chip>}
                  {c.venue_name && <span className="text-xs text-muted-foreground">{c.venue_name}</span>}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function OneChat({ id, canUse, onBack }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['guest-chats', 'chat', id], queryFn: () => api.get('/guest-chats/' + id), refetchInterval: REFRESH })
  const dealt = useMutation({
    mutationFn: () => api.post(`/guest-chats/${id}/dealt`, {}),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['guest-chats', 'list'] }); qc.invalidateQueries({ queryKey: ['guest-chats', 'chat', id] }) },
  })
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
  if (error) return <ErrorNote error={error} />
  const { chat, messages, bookings } = data
  return (
    <section className="rounded-xl border bg-background overflow-hidden" data-testid="gc-chat">
      <div className="section-head px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <IconBtn icon={ArrowLeft} label="Back to the chats" className="lg:hidden" onClick={onBack} />
        <div className="flex-1 min-w-[10rem]">
          <h2 className="text-sm font-semibold">{nameOf(chat)}</h2>
          <p className="text-sm text-muted-foreground">{[chat.phone || 'No phone number shown', chat.venue_name].filter(Boolean).join(' · ')}</p>
        </div>
        {chat.phone && <a href={'tel:' + chat.phone} className="inline-flex items-center min-h-[48px] px-3 text-sm font-medium underline touch-manipulation">Call them</a>}
        {chat.needs_person_at && canUse && <Btn busy={dealt.isPending} onClick={() => dealt.mutate()} data-testid="gc-dealt">Dealt with</Btn>}
      </div>
      <div className="px-4 pb-4 space-y-3">
        <ErrorNote error={dealt.error} />
        {chat.needs_person_at && <Note>This guest needs a person. You can&apos;t answer from here yet{chat.phone ? ': call them.' : bookings.length ? '. WhatsApp gave no phone number for them: their booking may have one.' : ', and WhatsApp gave no phone number for them.'}</Note>}
        {bookings.map(b => (
          <p key={b.id} className="rounded-lg bg-background border px-3 py-2 text-sm">
            Booking in this chat: <strong>{b.reference}</strong>, {b.guest_name}, {b.covers} {b.covers === 1 ? 'guest' : 'guests'},{' '}
            {new Intl.DateTimeFormat('en-GB', { timeZone: b.timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(b.starts_at))} at {b.venue_name}
            {b.status === 'cancelled' ? ' (cancelled)' : ''}
          </p>
        ))}
        <ol className="space-y-2" aria-label="Messages">
          {messages.map(m => <Message key={m.id} m={m} />)}
        </ol>
      </div>
    </section>
  )
}

function Message({ m }) {
  const mine = m.direction === 'out'
  const lost = m.status === 'failed' || m.status === 'unsure'
  return (
    <li className={cn('flex', mine && 'justify-end')} data-testid="gc-message">
      <div className={cn('max-w-[85%] rounded-xl px-3 py-2', mine ? 'bg-accent' : 'bg-background border')}>
        <p className={cn('text-sm whitespace-pre-wrap break-words', !m.body && 'italic text-muted-foreground')}>{wordsOf(m)}</p>
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          {when(m.sent_at)}{mine ? ' · ' + (m.author === 'fixed' ? 'Automatic' : 'Assistant') : ''}{mine && !lost && STATUS[m.status] ? ' · ' + STATUS[m.status] : ''}
        </p>
        {lost && <p className="text-xs text-red-700">{m.status === 'failed' ? 'Not sent.' : 'It may not have arrived.'} {m.error}</p>}
      </div>
    </li>
  )
}

// ── The numbers ──────────────────────────────────────────────

function Numbers({ data }) {
  const [adding, setAdding] = useState(false)
  return (
    <div className="max-w-3xl space-y-4">
      {data.numbers.map(n => <NumberCard key={n.id} number={n} usedPct={data.assistant_used_pct} />)}
      {!data.numbers.length && (
        <EmptyPage icon={MessagesSquare} title="Connect your WhatsApp number" testid="gc-no-number"
          text="You need a number that isn't on WhatsApp yet, and a Meta business account with a WhatsApp app in it. Help, Guest chats, goes through it step by step.">
          <Btn kind="main" onClick={() => setAdding(true)} data-testid="gc-add">Connect a number</Btn>
        </EmptyPage>
      )}
      {data.numbers.length > 0 && <Btn onClick={() => setAdding(true)} data-testid="gc-add"><Plus className="w-4 h-4" /> Connect another number</Btn>}
      {adding && <NumberModal onClose={() => setAdding(false)} />}
    </div>
  )
}

const Row = ({ label, children }) => (
  <div className="px-4 py-3">
    <p className="text-sm font-semibold">{label}</p>
    <div className="text-sm text-muted-foreground break-all">{children}</div>
  </div>
)

function NumberCard({ number: n, usedPct }) {
  const api = useApi()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState(false)
  const [on, setOn] = useState(null)
  const shown = on ?? n.is_on
  const save = useNumberChange(v => api.patch('/guest-chats/numbers/' + n.id, { is_on: v }))
  const check = useNumberChange(() => api.post(`/guest-chats/numbers/${n.id}/check`, {}))
  const remove = useNumberChange(() => api.delete('/guest-chats/numbers/' + n.id))
  return (
    <Section title={n.display_phone} hint={n.venue_name ? 'For ' + n.venue_name : 'For every venue'} testid="gc-number"
      actions={<Btn onClick={() => setEditing(true)} data-testid="gc-edit">Change</Btn>}>
      {!n.privacy_url && <Note testid="gc-no-privacy" className="mb-3">Guests aren&apos;t told how you use their messages. Add your privacy page (Change) before real guests write.</Note>}
      <div className="rounded-lg bg-background divide-y">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="flex-1 min-w-[15rem]">
            <p className="text-sm font-semibold">The assistant answers</p>
            <p className="text-sm text-muted-foreground">Off: a guest who writes is given {n.contact_phone} once a day.</p>
          </div>
          <Switch checked={shown} label="The assistant answers" words testid="gc-on" onChange={v => { save.reset(); setOn(v) }} />
        </div>
        <Row label="Sent this month">{n.sent_this_month} of {n.monthly_messages} messages. {usedPct}% of the assistant&apos;s own allowance is used.</Row>
        <Row label="Last message from a guest">{n.last_in_at ? when(n.last_in_at) : 'None yet'}</Row>
        <Row label="The address for Meta (Callback URL)"><span data-testid="gc-hook">{n.webhook_url}</span></Row>
        <Row label="The word for Meta (Verify token)">{n.verify_word}</Row>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <Btn busy={check.isPending} onClick={() => check.mutate()} data-testid="gc-check">Check the key with Meta</Btn>
          {check.data && (check.data.ok
            ? <Chip tone="done" testid="gc-check-ok">Works: {[check.data.found?.display_phone, check.data.found?.name].filter(Boolean).join(', ')}</Chip>
            : <span className="text-sm text-red-700" role="alert">{check.data.error}</span>)}
          <ErrorNote error={check.error} />
        </div>
      </div>
      <SaveRow dirty={shown !== n.is_on} mutation={save} onSave={() => save.mutate(shown, { onSuccess: () => setOn(null) })} label="Save">
        <Btn kind="quiet" onClick={() => setAsking(true)}>Disconnect</Btn>
      </SaveRow>
      {asking && (
        <Ask title={'Disconnect ' + n.display_phone + '?'} text="The assistant stops at once and every chat on this number is deleted here. Bookings stay. This can't be undone."
          yes="Yes, disconnect and delete the chats" busy={remove.isPending} error={remove.error} onYes={() => remove.mutate()} onNo={() => setAsking(false)} testid="gc-remove" />
      )}
      {editing && <NumberModal number={n} onClose={() => setEditing(false)} />}
    </Section>
  )
}

function NumberModal({ number = null, onClose }) {
  const api = useApi()
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [f, setF] = useState(() => ({
    venue_id: number?.venue_id ?? '', display_phone: number?.display_phone ?? '', contact_phone: number?.contact_phone ?? '', privacy_url: number?.privacy_url ?? '',
    phone_number_id: number?.phone_number_id ?? '', monthly_messages: number?.monthly_messages ?? DEFAULT_MONTHLY_MESSAGES, access_token: '', app_secret: '',
  }))
  const set = k => v => setF(x => ({ ...x, [k]: v?.target ? v.target.value : v }))
  const save = useNumberChange(() => {
    const { access_token, app_secret, ...rest } = f
    const body = { ...rest, venue_id: f.venue_id || null, privacy_url: f.privacy_url.trim() || null,
      ...(access_token ? { access_token } : {}), ...(app_secret ? { app_secret } : {}) }
    return number ? api.patch('/guest-chats/numbers/' + number.id, body) : api.post('/guest-chats/numbers', body)
  })
  const ready = f.display_phone && f.contact_phone && f.phone_number_id && f.monthly_messages && (number || (f.access_token && f.app_secret))
  const kept = number ? 'Saved. Leave it empty to keep it.' : null
  return (
    <Modal title={number ? 'Change ' + number.display_phone : 'Connect a WhatsApp number'} onClose={onClose} saving={save.isPending}
      footer={<Btn kind="main" busy={save.isPending} disabled={!ready} onClick={() => save.mutate(undefined, { onSuccess: onClose })} data-testid="gc-save">{number ? 'Save' : 'Connect'}</Btn>}>
      <Field label="Which venue is it for?" hint="With more than one venue and one number, the assistant asks which is meant.">
        <Pick label="Which venue is it for?" value={f.venue_id} onChange={set('venue_id')} className="w-full" data-testid="gc-venue"
          options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
      </Field>
      <Field label="The WhatsApp number guests write to"><input type="tel" inputMode="tel" value={f.display_phone} onChange={set('display_phone')} className={inputCls} data-testid="gc-display" /></Field>
      <Field label="The phone number for a person" hint="Given to guests who want to speak to someone, and whenever the assistant can't answer.">
        <input type="tel" inputMode="tel" value={f.contact_phone} onChange={set('contact_phone')} className={inputCls} data-testid="gc-contact" /></Field>
      <Field label="Your privacy page" hint="Its web address goes in the first message to each guest. Leave it empty only while you try it yourself.">
        <input type="url" value={f.privacy_url} onChange={set('privacy_url')} placeholder="https://" className={inputCls} data-testid="gc-privacy" /></Field>
      <Field label="Most messages sent in a month" group hint="Meta charges for each after the first 1,000. At this many, guests are given the phone number.">
        <NumberBox ariaLabel="Most messages sent in a month" value={f.monthly_messages} min={1} max={100000} onChange={set('monthly_messages')} className="w-32" /></Field>
      <Field label="Phone number ID" hint="From Meta: your app, WhatsApp, API setup. Not the phone number itself.">
        <input inputMode="numeric" value={f.phone_number_id} onChange={set('phone_number_id')} className={inputCls} data-testid="gc-phone-id" /></Field>
      <Field label="Access key" hint={kept || 'From Meta: a permanent access token of a system user. Kept sealed and never shown again.'}>
        <input type="password" autoComplete="off" value={f.access_token} onChange={set('access_token')} className={inputCls} data-testid="gc-token" /></Field>
      <Field label="App secret" hint={kept || 'From Meta: your app, Settings, Basic. It proves a message really came from Meta.'}>
        <input type="password" autoComplete="off" value={f.app_secret} onChange={set('app_secret')} className={inputCls} data-testid="gc-secret" /></Field>
      <ErrorNote error={save.error} />
    </Modal>
  )
}

export default inRole('guest_chats', 'Guest chats', GuestChats)
