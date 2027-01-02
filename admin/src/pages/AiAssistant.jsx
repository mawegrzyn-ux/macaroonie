// src/pages/AiAssistant.jsx
//
// Pepper (/ai, module ai_assistant, migration 148). Tabs, in the address
// (?tab=):
//   Chat      the staff assistant, with earlier chats (ChatView)
//   Connect   MCP addresses for AI apps, and the person's access tokens
//   Settings  this month's use, which AI features are on, each person's daily
//             share, how long chats are kept, who uses it (manage)
//   Activity  every change made through AI, guests' too (manage)
// The page's words are components/ai/pepperWords.js.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Sparkles, Plus, Copy, Check as Tick, Loader2, History, Mail, ListChecks, Zap, ChevronDown, ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import ChatView, { useAiStatus } from '@/components/ai/ChatView'
import { ConversationList, useRememberedConversation } from '@/components/ai/AssistantDrawer'
import { fromWords, noChat, pepperSentence, plural, startsAgain, usedPct } from '@/components/ai/pepperWords'
import { venueClock } from '@/components/bookings/venueTime'
import {
  Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, Note, PageHeader, PageLink, Pick, SaveRow, Section, Switch, Tabs,
  btnCls, inputCls,
} from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { ACTION_LABELS as TOOL_LABELS } from '@shared/pepperActions.js'
import { PICTURE_WINDOW_MINUTES, PICTURES_PER_PERSON_MAX, PICTURES_PER_DAY_MAX } from '@shared/imageMakers.js'

const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />

function AiAssistant() {
  const api = useApi()
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const { data: status } = useAiStatus()
  const { data: info, error } = useQuery({ queryKey: ['ai-settings'], queryFn: () => api.get('/ai/settings') })
  const canManage = !!info?.can_manage
  const tabs = [
    { key: 'chat', label: 'Chat' },
    { key: 'connect', label: 'Connect' },
    ...(canManage ? [{ key: 'settings', label: 'Settings' }, { key: 'activity', label: 'Activity' }] : []),
  ]
  const tab = tabs.some(t => t.key === params.get('tab')) ? params.get('tab') : 'chat'
  // Settings may hold changes not saved: the office's question asks first.
  const setTab = t => leave(() => setParams(t === 'chat' ? {} : { tab: t }, { replace: true }))

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title={ASSISTANT_NAME} says={pepperSentence(status, info, { chat: tab === 'chat' })}>
        <Tabs value={tab} tabs={tabs} onChange={setTab} />
      </PageHeader>
      {tab === 'chat' ? <ChatTab status={status} onSettings={canManage ? () => setTab('settings') : null} /> : (
        <div key={tab} className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
          <div className="max-w-4xl space-y-4">
            {!info ? (error ? <ErrorNote error={error} /> : <Spinner />) : (
              <>
                {tab === 'connect' && <ConnectTab info={info} />}
                {tab === 'settings' && <SettingsTab info={info} />}
                {tab === 'activity' && <ActivityTab />}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Chat ────────────────────────────────────────────────

function ChatTab({ status, onSettings }) {
  const [conversationId, setConversationId, chatKey] = useRememberedConversation()
  const [showList, setShowList] = useState(false)
  const none = noChat(status)
  if (none) {
    return (
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-3xl">
          <EmptyPage icon={Sparkles} title={none.title} text={none.text} testid="ai-no-chat">
            {none.settings && onSettings && <Btn kind="main" onClick={onSettings}>Open Settings</Btn>}
          </EmptyPage>
        </div>
      </div>
    )
  }
  const fresh = () => { setConversationId(null); setShowList(false) }
  return (
    <div className="flex-1 flex min-h-0 border-t">
      <div className={cn('w-72 shrink-0 border-r bg-background flex-col', showList ? 'flex' : 'hidden md:flex')}>
        <div className="p-2 border-b"><Btn className="w-full" onClick={fresh}><Plus className="w-4 h-4" /> New chat</Btn></div>
        <div className="flex-1 overflow-y-auto">
          <ConversationList activeId={conversationId} onPick={id => { setConversationId(id); setShowList(false) }} />
        </div>
      </div>
      <div className={cn('flex-1 min-w-0 flex-col bg-background', showList ? 'hidden md:flex' : 'flex')}>
        <div className="md:hidden flex items-center justify-between gap-2 px-2 py-1 border-b">
          <Btn kind="quiet" onClick={() => setShowList(true)}><History className="w-4 h-4" /> Earlier chats</Btn>
          <Btn kind="quiet" onClick={fresh}><Plus className="w-4 h-4" /> New chat</Btn>
        </div>
        <div className="flex-1 min-h-0 max-w-3xl w-full flex flex-col">
          <ChatView key={chatKey} conversationId={conversationId} onConversationId={setConversationId} className="flex-1" />
        </div>
      </div>
    </div>
  )
}

// ── Connect ─────────────────────────────────────────────

/** Something to copy into another app. */
function CopyField({ value, label }) {
  const [said, setSaid] = useState(null)      // 'copied' | 'no'
  const copy = () => {
    const done = how => { setSaid(how); setTimeout(() => setSaid(null), 2500) }
    if (!navigator.clipboard) return done('no')
    navigator.clipboard.writeText(value).then(() => done('copied'), () => done('no'))
  }
  return (
    <div>
      {label && <p className="text-sm font-medium mb-1">{label}</p>}
      <div className="flex flex-wrap items-stretch gap-2">
        <code className="flex-1 min-w-[14rem] rounded-lg border bg-background px-3 py-3 text-sm break-all">{value}</code>
        <Btn onClick={copy}>{said === 'copied' ? <><Tick className="w-4 h-4" /> Copied</> : <><Copy className="w-4 h-4" /> Copy</>}</Btn>
      </div>
      {said === 'no' && <p className="text-sm text-red-700 mt-1" role="alert">It couldn&apos;t be copied here. Select it and copy it by hand.</p>}
    </div>
  )
}

function ConnectTab({ info }) {
  const { canView: canSeeEmails } = usePermission('email_templates')
  const guests = info.settings.guest_mcp_enabled
  return (
    <>
      <Section title="Your own AI app" hint={'Use ' + ASSISTANT_NAME + ' from Claude, ChatGPT, Cursor and other AI apps. It can do there what your role can do here.'}>
        {!info.settings.staff_enabled && <Note>{ASSISTANT_NAME} is switched off, so AI apps can&apos;t connect to it either.</Note>}
        <CopyField label="The address to give the app (it may ask for an MCP server)" value={info.staff_mcp_url} />
        <ol className="list-decimal pl-5 text-sm space-y-2">
          <li>Copy the address. In your AI app, add a custom connector and paste it there. Leave any client ID and secret empty.</li>
          <li>Connect it. A Macaroonie page opens: choose if it may only look things up and how long it works, then tap Allow.</li>
          <li>Ask it anything. What it changes is done as you, straight away, and is listed under Done by {ASSISTANT_NAME}.</li>
        </ol>
      </Section>
      <TokensCard />
      <Section title="Guests&apos; AI apps" actions={<Chip tone={guests ? 'done' : 'plain'}>{guests ? 'On' : 'Off'}</Chip>}
        hint="Guests can book, change and cancel a table at your restaurants from their own AI app. To change or cancel, they need a code we email them.">
        <CopyField label="The address guests give their app" value={info.guest_mcp_url} />
        {canSeeEmails && (
          <p data-testid="ai-code-email-link">
            <Link to="/email-templates?kind=pepper.booking_code" className={btnCls('plain')}><Mail className="w-4 h-4" /> Change the email with the code</Link>
          </p>
        )}
      </Section>
    </>
  )
}

const DAYS = [30, 90, 180, 365].map(d => ({ value: d, label: d === 365 ? 'A year' : d + ' days' }))
const day = v => format(new Date(v), 'd MMM yyyy')

/** What can act as the person from outside: the AI apps they connected, and access tokens for apps that ask for one. */
function TokensCard() {
  const api = useApi()
  const qc  = useQueryClient()
  const [making, setMaking] = useState(false)
  const [created, setCreated] = useState(null)
  const [showOver, setShowOver] = useState(false)
  const { data: tokens = [], isLoading, error } = useQuery({ queryKey: ['ai-tokens'], queryFn: () => api.get('/ai/tokens') })
  const revoke = useMutation({
    mutationFn: id => api.delete('/ai/tokens/' + id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-tokens'] }),
  })
  const works = tokens.filter(t => !t.revoked_at && !t.expired), over = tokens.filter(t => t.revoked_at || t.expired)
  const row = t => (
    <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 min-h-[64px]">
      <div className="flex-1 min-w-[14rem]">
        <p className="text-sm font-semibold break-words">{t.name}</p>
        <p className="text-sm text-muted-foreground">
          {t.mine ? '' : t.user_email + '. '}Made {day(t.created_at)}, {t.last_used_at ? 'last used ' + format(new Date(t.last_used_at), 'd MMM, HH:mm') : 'not used yet'}.
          {!t.revoked_at && !t.expired && t.expires_at ? ' Works until ' + day(t.expires_at) + '.' : ''} Starts {t.token_prefix}
        </p>
      </div>
      {t.read_only && <Chip>Read only</Chip>}
      {t.revoked_at ? <Chip>Disconnected</Chip> : t.expired ? <Chip tone="due">Expired</Chip>
        : <ConfirmDelete label={'Disconnect ' + t.name} text="Disconnect" confirmLabel="Yes, disconnect" disabled={revoke.isPending} onConfirm={() => revoke.mutate(t.id)} />}
    </li>
  )
  return (
    <Section title="Connected apps and access tokens" bodyClass="space-y-3" hint="An app you connect as above shows here by itself. An app that asks for a token (Claude Code, Cursor) needs one made here."
      actions={<Btn onClick={() => { setCreated(null); setMaking(true) }}>Make a token</Btn>}>
      {created && (
        <Note tone="done">
          <div className="space-y-3">
            <p className="font-semibold">Copy the token for {created.name} now. It isn&apos;t shown again.</p>
            <CopyField value={created.token} />
            <p>Add the address above to the app, and send this with it as a header: <code>Authorization: Bearer</code> and the token.</p>
            <Btn className="text-foreground" onClick={() => setCreated(null)}>I have copied it</Btn>
          </div>
        </Note>
      )}
      <ErrorNote error={error || revoke.error} />
      {isLoading ? <Spinner /> : !works.length ? !error && <p className="text-sm">Nothing is connected.</p>
        : <ul className="rounded-lg bg-background divide-y">{works.map(row)}</ul>}
      {over.length > 0 && (
        <>
          <Btn kind="quiet" className="-ml-3" onClick={() => setShowOver(v => !v)} aria-expanded={showOver}>
            {showOver ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />} {over.length === 1 ? 'One that no longer works' : over.length + ' that no longer work'}
          </Btn>
          {showOver && <ul className="rounded-lg bg-background divide-y">{over.map(row)}</ul>}
        </>
      )}
      {making && <NewToken onClose={() => setMaking(false)} onMade={r => { setMaking(false); setCreated(r); qc.invalidateQueries({ queryKey: ['ai-tokens'] }) }} />}
    </Section>
  )
}

// Every token expires; a read-only one offers only the tools that read (migration 179).
function NewToken({ onClose, onMade }) {
  const api = useApi()
  const [name, setName] = useState('')
  const [days, setDays] = useState(90)
  const [readOnly, setReadOnly] = useState(false)
  const create = useMutation({
    mutationFn: () => api.post('/ai/tokens', { name: name.trim(), expires_in_days: days, read_only: readOnly }),
    onSuccess: onMade,
  })
  return (
    <Modal title="Make an access token" onClose={onClose}
      footer={<><Btn kind="main" busy={create.isPending} disabled={!name.trim()} onClick={() => create.mutate()}>Make token</Btn><Btn disabled={create.isPending} onClick={onClose}>Cancel</Btn></>}>
      <Field label="What is it for?" hint="So you know which one to disconnect later.">
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} autoFocus placeholder="e.g. Claude Code on my laptop" className={inputCls} />
      </Field>
      <Field label="How long does it work?"><Pick label="How long does it work?" value={days} onChange={v => setDays(Number(v))} options={DAYS} /></Field>
      <Check checked={readOnly} onChange={setReadOnly} label="Read only" hint="It can look things up and can't change anything." />
      <ErrorNote error={create.error} />
    </Modal>
  )
}

// ── Settings ────────────────────────────────────────────

// [key, label, hint, the switch it needs on (it does nothing without it)]
const SWITCHES = [
  ['staff_enabled', ASSISTANT_NAME + ' for your staff', 'The chat here and on the phone, and your own AI apps. Who sees it is set in Roles and access.'],
  ['web_search', 'Look things up on the web',
    'A supplier\'s site, official guidance, a food recall. It lists the pages it used. A search costs about a penny of the allowance, at most 5 for one message. ' +
    'It is told never to search for a guest\'s or a staff member\'s details.', 'staff_enabled'],
  ['voice_confirm', 'Confirm checks by voice',
    'When talking to it on the phone, a spoken "yes" saves a fridge, hold or cooking reading, or a checklist tick. Everything else always needs a tap.', 'staff_enabled'],
  ['guest_mcp_enabled', 'Guests book through their AI apps', 'Their app can find your restaurants and book a table.'],
  ['guest_chat_enabled', 'Chat on your website', 'It answers guests and takes bookings. Add the AI chat block in Page builder to show it.'],
]
const SWITCH_KEYS = SWITCHES.map(([k]) => k)

/**
 * One tile of the settings: its own draft, its own Save, only its own keys
 * sent. What is changed while a save is on its way stays, still not saved.
 */
function useSettingsDraft(settings, keys) {
  const api = useApi()
  const qc  = useQueryClient()
  const [draft, setDraft] = useState({})
  const current = { ...settings, ...draft }
  const dirty = keys.some(k => current[k] !== settings[k])
  const save = useMutation({
    mutationFn: sent => api.patch('/ai/settings', Object.fromEntries(keys.map(k => [k, sent[k]]))),
    onSuccess: (res, sent) => {
      // Show what was saved at once: the refetch below takes a moment, and
      // the switches would flick back to their old places until it lands.
      if (res?.settings) qc.setQueryData(['ai-settings'], old => (old ? { ...old, settings: res.settings } : old))
      setDraft(d => Object.fromEntries(Object.entries(d).filter(([k, v]) => v !== sent[k])))
      qc.invalidateQueries({ queryKey: ['ai-settings'] })
      qc.invalidateQueries({ queryKey: ['ai-status'] })
    },
  })
  return {
    current, set: (k, v) => setDraft(d => ({ ...d, [k]: v })),
    row: (
      // mine: a change made while the save was on its way was never not dirty, so SaveRow would say Saved.
      <SaveRow dirty={dirty} mutation={save} mine={!(save.isSuccess && dirty)} onSave={() => save.mutate(current)} label="Save changes">
        {dirty && <Btn disabled={save.isPending} onClick={() => setDraft({})}>Discard</Btn>}
      </SaveRow>
    ),
  }
}

/** A setting: what it is on the left, its control on the right. */
const Setting = ({ label, hint, children, off }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
    <div className={cn('flex-1 min-w-[15rem]', off && 'opacity-60')}>
      <p className="text-sm font-semibold">{label}</p>
      <p className="text-sm text-muted-foreground">{hint}</p>
    </div>
    {children}
  </div>
)

function SettingsTab({ info }) {
  const { canView: seesRules } = usePermission('settings')
  const { current, set, row } = useSettingsDraft(info.settings, SWITCH_KEYS)
  return (
    <>
      {!info.chat_configured && <Note>The chats aren&apos;t set up yet: ask Macaroonie support. AI apps can still connect.</Note>}
      <MonthCard info={info} />
      <Section title="What is switched on">
        <div className="rounded-lg bg-background divide-y">
          {SWITCHES.map(([k, label, hint, needs]) => {
            const off = !!needs && !current[needs]
            return (
              <Setting key={k} label={label} hint={hint} off={off}>
                <Switch checked={current[k] && !off} label={label} testid={'ai-switch-' + k} disabled={off} onChange={v => set(k, v)} words />
              </Setting>
            )
          })}
        </div>
        {row}
      </Section>
      <FairUseCard settings={info.settings} />
      <PeopleCard people={info.people || []} limit={info.settings.monthly_token_limit} share={info.daily_share} />
      {seesRules && <PageLink to="/settings?tab=rules" icon={Zap} title="Rules" label="Open Rules">Things the app does by itself when something happens, made from a sentence.</PageLink>}
    </>
  )
}

const Bar = ({ pct, thin }) => (
  <div className={cn('rounded-full bg-background overflow-hidden', thin ? 'h-2' : 'h-3')}>
    <div className={cn('h-full', pct >= 90 ? 'bg-destructive' : pct >= 70 ? 'bg-amber-500' : 'bg-foreground')} style={{ width: pct + '%' }} />
  </div>
)

function MonthCard({ info }) {
  const u = info.usage
  const limit = info.settings.monthly_token_limit
  const pct = usedPct(u.chat_units, limit)
  const n = channel => u.channels[channel]?.requests || 0
  const figures = [
    { label: 'answers to your staff', value: n('staff_chat') },
    { label: 'answers on your website', value: n('guest_chat') },
    // An allowance of its own (Guest chats), so not in the bar above.
    ...(n('guest_whatsapp') > 0 ? [{ label: 'answers on WhatsApp, counted apart', value: n('guest_whatsapp') }] : []),
    { label: 'requests from staff AI apps', value: n('staff_mcp') },
    { label: 'requests from guests\' AI apps', value: n('guest_mcp') },
    // Once the group has web search on, or has made any.
    ...(info.settings.web_search || (u.web_searches || 0) > 0 ? [{ label: 'web searches', value: u.web_searches || 0, testid: 'ai-web-searches' }] : []),
    // Pictures from image makers: once the group has made any this month.
    ...((u.pictures || 0) > 0 ? [{ label: 'pictures, about $' + (u.picture_cost || 0).toFixed(2), value: u.pictures, testid: 'ai-pictures' }] : []),
  ]
  return (
    <Section title={'This month, ' + format(new Date(u.month + 'T12:00:00'), 'MMMM yyyy')}>
      <div className="space-y-2">
        <p className="text-sm"><span className="text-2xl font-extrabold tabular-nums">{pct}%</span> of the chat allowance is used. It starts again on {startsAgain(u.month)}.</p>
        <Bar pct={pct} />
        <p className="text-sm text-muted-foreground">
          The staff chat and the website chat share it, and pause if it runs out. AI apps carry on. What it writes counts most, so long answers use more.
        </p>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {figures.map(f => (
          <div key={f.label} className="rounded-lg bg-background px-4 py-3 flex flex-col-reverse" data-testid={f.testid}>
            <dt className="text-sm text-muted-foreground">{f.label}</dt>
            <dd className="text-xl font-extrabold tabular-nums">{Number(f.value).toLocaleString('en-GB')}</dd>
          </div>
        ))}
      </dl>
      {(u.pictures || 0) > 0 && (
        <p className="text-sm text-muted-foreground">Pictures are charged to your group&apos;s own account with each image maker, not to the allowance. The cost here is an estimate: the maker&apos;s bill has the real figure.</p>
      )}
      <p className="text-sm text-muted-foreground tabular-nums">Counted in units: {u.chat_units.toLocaleString('en-GB')} of {limit.toLocaleString('en-GB')}. A web search is 2,500.</p>
    </Section>
  )
}

/** Who uses the assistant this month, and how much of today's share each has used. */
function PeopleCard({ people, limit, share }) {
  if (!people.length) return null
  const ofMonth = units => (limit ? Math.round((units / limit) * 1000) / 10 : 0)
  return (
    <Section title="Who uses it this month" bodyClass="p-0">
      <ul className="divide-y">
        {people.map(p => {
          const todayPct = share ? Math.min(100, Math.round((p.today / share) * 100)) : null
          return (
            <li key={p.user_sub} className="px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
              <div className="flex-1 min-w-[14rem]">
                <p className="text-sm font-semibold break-words">{p.name}</p>
                <p className="text-sm text-muted-foreground">{plural(p.requests, 'answer')}, {ofMonth(p.units)}% of the month&apos;s allowance</p>
              </div>
              {todayPct !== null && (
                <div className="w-56 shrink-0 space-y-1">
                  <p className="text-sm text-muted-foreground">{todayPct}% of today&apos;s share used</p>
                  <Bar pct={todayPct} thin />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

const SHARE_CHOICES = [[null, 'No daily limit'], [10, '10% a day'], [25, '25% a day'], [50, '50% a day']]
const KEEP_CHOICES = [[30, '30 days'], [90, '90 days'], [180, '180 days'], [365, '1 year']]
// Inside PICTURES_PER_PERSON_MAX and PICTURES_PER_DAY_MAX (shared/imageMakers.js), as the API takes.
const PERSON_PICTURE_CHOICES = [5, 10, 20, 50].filter(v => v <= PICTURES_PER_PERSON_MAX)
const DAY_PICTURE_CHOICES = [25, 50, 100, 250, 500, 1000].filter(v => v <= PICTURES_PER_DAY_MAX)
/** The choices, with the group's own number among them when it was set some other way. */
const withOwn = (list, v) => (v == null || list.includes(v) ? list : [...list, v].sort((a, b) => a - b))
const FAIR_USE = ['person_daily_pct', 'chat_retention_days', 'pictures_per_person', 'pictures_per_day']

/** Each person's daily share of the allowance, how many pictures one person
 *  and the group may ask the image makers for, and how long chats are kept. */
function FairUseCard({ settings }) {
  const { current, set, row } = useSettingsDraft(settings, FAIR_USE)
  // A share or a time set some other way than these choices still shows.
  const shares = SHARE_CHOICES.some(([v]) => v === current.person_daily_pct)
    ? SHARE_CHOICES : [...SHARE_CHOICES, [current.person_daily_pct, current.person_daily_pct + '% a day']]
  const keeps = KEEP_CHOICES.some(([v]) => v === current.chat_retention_days)
    ? KEEP_CHOICES : [...KEEP_CHOICES, [current.chat_retention_days, current.chat_retention_days + ' days']]
  const pick = (k, label, options, testid) => (
    <Pick label={label} value={current[k] ?? ''} data-testid={testid} className="w-full sm:w-52" onChange={v => set(k, v === '' ? null : Number(v))}
      options={options.map(([value, words]) => ({ value: value ?? '', label: words }))} />
  )
  return (
    <Section title="Fair use and privacy">
      <div className="rounded-lg bg-background divide-y">
        <Setting label="Each person's daily share" hint="How much of the month's allowance one person can use in a day, so one busy day can't stop it for everyone.">
          {pick('person_daily_pct', 'Each person\'s daily share', shares)}
        </Setting>
        <Setting label="Keep chats for" hint="A chat nobody has used for this long is deleted, with its files. Chats can hold guests' details, so keep them no longer than you need.">
          {pick('chat_retention_days', 'Keep chats for', keeps)}
        </Setting>
        <Setting label="Pictures each person can ask for" hint={'In any ' + PICTURE_WINDOW_MINUTES + ' minutes. Each one is charged to your group\'s own account with the image maker.'}>
          {pick('pictures_per_person', 'Pictures each person can ask for', withOwn(PERSON_PICTURE_CHOICES, current.pictures_per_person).map(v => [v, v + ' in ' + PICTURE_WINDOW_MINUTES + ' minutes']), 'ai-pictures-per-person')}
        </Setting>
        <Setting label="Pictures for the whole group" hint="In any 24 hours, everyone together.">
          {pick('pictures_per_day', 'Pictures for the whole group', withOwn(DAY_PICTURE_CHOICES, current.pictures_per_day).map(v => [v, v.toLocaleString('en-GB') + ' a day']), 'ai-pictures-per-day')}
        </Setting>
      </div>
      {row}
    </Section>
  )
}

// ── Activity ────────────────────────────────────────────
// What each change is called: shared/pepperActions.js (reports use the same words).

/** What an H&S, purchasing or menu change was about, from its stored result. */
function changeDetail(r) {
  const x = r.result || {}
  switch (r.tool) {
    case 'log_temperature':       return [x.fridge, x.temperature].filter(Boolean).join(' ')
    case 'log_hold_check':        return [x.station, x.temperature].filter(Boolean).join(' ')
    case 'log_cooking_check':     return [x.dish, x.core_temp].filter(Boolean).join(' ')
    case 'log_delivery':          return x.supplier
    case 'add_corrective_action': return x.what
    case 'tick_checklist':        return x.checklist ? x.checklist + (x.ticked ? ' (' + x.ticked + ' ticked)' : '') : null
    case 'read_recipes':          return Array.isArray(x.made) ? x.made.slice(0, 3).join(', ') + (x.made.length > 3 ? ' and ' + (x.made.length - 3) + ' more' : '') : null
    case 'make_recipe':           return x.made || null
    case 'link_recipes':          return Array.isArray(x.linked) ? x.linked.slice(0, 2).join('; ') + (x.linked.length > 2 ? ' and ' + (x.linked.length - 2) + ' more' : '') : null
    case 'write_process':         return x.written ? x.written + (x.steps ? ' (' + x.steps + (x.steps === 1 ? ' step' : ' steps') + ')' : '') : null
    case 'change_process':        return x.changed ? x.changed + (Array.isArray(x.what) && x.what.length ? ': ' + x.what[0] + (x.what.length > 1 ? ' and ' + (x.what.length - 1) + ' more' : '') : '') : null
    case 'change_stations':       return Array.isArray(x.what) ? x.what.slice(0, 2).join('; ') + (x.what.length > 2 ? ' and ' + (x.what.length - 2) + ' more' : '') : null
    case 'change_station_page':   return x.station ? x.station + (Array.isArray(x.what) && x.what.length ? ': ' + x.what[0] + (x.what.length > 1 ? ' and ' + (x.what.length - 1) + ' more' : '') : '') : null
    case 'delete_process':        return x.deleted || null
    case 'switch_kitchen_flow':   return x.in_use ? x.in_use + (x.was ? ', was ' + x.was : '') : null
    case 'make_kitchen_flow':     return x.made || null
    case 'change_kitchen_flow':   return x.changed ? x.changed + (Array.isArray(x.what) && x.what.length ? ': ' + x.what[0] + (x.what.length > 1 ? ' and ' + (x.what.length - 1) + ' more' : '') : '') : null
    case 'delete_kitchen_flow':   return x.deleted || null
    case 'save_scenario':         return x.saved ? x.saved + (x.menu ? ' (' + x.menu + ')' : '') : null
    case 'push_scenario_prices':  return x.scenario ? x.scenario + (x.prices != null ? ' (' + x.prices + (x.prices === 1 ? ' price' : ' prices') + ')' : '') : null
    case 'mark_cost_alerts_seen': return Array.isArray(x.dishes) ? x.dishes.slice(0, 3).join(', ') + (x.dishes.length > 3 ? ' and ' + (x.dishes.length - 3) + ' more' : '') : null
    case 'accept_allergen_check': return x.dish ? x.dish + (Array.isArray(x.accepted) ? ': ' + x.accepted.join(', ') : '') : null
    case 'approve_count':         return [x.venue, x.count].filter(Boolean).join(', ') || null
    case 'adjust_stock':          return x.item ? x.item + (x.change ? ' ' + x.change : '') + (x.venue ? ', ' + x.venue : '') : null
    case 'change_storage_areas':  return x.venue || null
    case 'close_stock_period':    return [x.venue, x.period].filter(Boolean).join(', ') || null
    case 'send_return':
    case 'record_credit_note':    return [x.return, x.supplier].filter(Boolean).join(', ') || null
    case 'fill_suggested_order':  return [x.venue, x.supplier].filter(Boolean).join(', ') || null
    case 'write_role_description': return x.role || null
    case 'change_brand':
    case 'change_look':           return x.brand ? x.brand + (Array.isArray(x.changed) ? ': ' + x.changed.join(', ') : '') : null
    case 'set_own_look':
    case 'use_practice_layout':   return x.venue || null
    case 'suggest_pages_to_role': return x.role ? x.role + (Array.isArray(x.suggested) ? ': ' + x.suggested.join(', ') : '') : null
    case 'add_hs_action':
    case 'complete_hs_action':    return x.task
    case 'add_inventory_item':
    case 'update_inventory_item':
    case 'add_supplier':
    case 'update_supplier':
    case 'create_order_list':
    case 'update_order_list':     return x.name
    case 'add_supplier_price':
    case 'update_supplier_price': return [x.item, x.supplier].filter(Boolean).join(', ')
    case 'set_preferred_supplier': return [x.item, x.supplier].filter(Boolean).join(' from ')
    case 'set_pars':              return [x.list, x.venue].filter(Boolean).join(', ')
    case 'import_price_list':     return x.rows != null ? x.rows + ' rows' : null
    case 'switch_items':          return x.items?.length ? x.items.join(', ') : null
    case 'update_prices_by_code': return x.supplier ? x.supplier + (x.updated != null ? ' (' + x.updated + ' prices)' : '') : null
    case 'update_order':          return [x.venue, x.list].filter(Boolean).join(', ')
    case 'import_supplier_basket': return x.supplier ? [x.venue, x.supplier].filter(Boolean).join(', ') : null
    case 'set_out_of_stock':      return x.item ? [x.item, x.supplier, x.out_of_stock_until ? 'until ' + x.out_of_stock_until : x.back_in_stock && 'back in stock'].filter(Boolean).join(', ') : null
    case 'place_order':           return (x.purchase_orders || []).map(p => p.po + ' ' + p.supplier).join(', ') || null
    case 'request_order':         return x.venue || null
    case 'split_order':           return x.new_po ? x.po + ' and ' + x.new_po : null
    case 'send_purchase_order':
    case 'change_purchase_order':
    case 'cancel_purchase_order':
    case 'receive_delivery':      return x.po
    case 'record_reviews':        return [x.site, x.venue, x.recorded_new != null ? x.recorded_new + ' new' : null].filter(Boolean).join(', ')
    case 'add_local_event':       return [x.added, x.at].filter(Boolean).join(', ')
    case 'run_local_capture':     return (x.started || []).join(', ') || null
    case 'delete_local_info':     return [x.deleted != null ? x.deleted + ' deleted' : null, x.hidden_instead ? x.hidden_instead + ' hidden' : null, x.days].filter(Boolean).join(', ') || null
    case 'resend_voucher':        return x.voucher || null
    case 'extend_voucher':        return x.voucher ? x.voucher + (x.expires_on ? ' to ' + x.expires_on : '') : null
    case 'cancel_voucher':        return x.voucher || null
    case 'build_report':          return x.saved || null
    case 'change_report':         return x.changed || null
    case 'copy_report':           return x.as || null
    case 'delete_report':         return x.deleted || null
    case 'share_report':          return [x.report, x.shared_with].filter(Boolean).join(', ') || null
    case 'export_report':         return [x.report, x.kept].filter(Boolean).join(', ') || null
    case 'schedule_report':       return [x.report, x.when].filter(Boolean).join(', ') || null
    case 'change_schedule':       return [x.report, x.changed].filter(Boolean).join(': ') || null
    case 'pause_schedule':        return [x.report, x.resumed ? 'resumed' : x.paused ? 'paused' : null].filter(Boolean).join(', ') || null
    case 'send_report':           return [x.report, x.sent != null ? x.sent + ' of ' + x.to + ' sent' : null].filter(Boolean).join(', ') || null
    case 'create_menu':
    case 'update_menu':
    case 'duplicate_menu':        return x.name
    case 'create_location':       return x.created || null
    case 'add_dishes':            return [x.menu, x.added != null ? x.added + ' added' : null].filter(Boolean).join(', ')
    case 'update_dish':           return [x.dish, x.menu].filter(Boolean).join(', ')
    case 'remove_dishes':         return [(x.removed || []).join(', '), x.menu].filter(Boolean).join(' from ')
    case 'update_section':        return [x.section, x.menu].filter(Boolean).join(', ')
    case 'remove_section':        return [x.removed_section, x.menu].filter(Boolean).join(' from ')
    case 'change_prices':         return [x.menu, x.prices_changed != null ? x.prices_changed + ' dishes' : null].filter(Boolean).join(', ')
    case 'publish_menu':          return [x.menu, x.goes_live === 'now' ? 'live now' : x.goes_live ? 'from ' + x.goes_live : null].filter(Boolean).join(', ')
    case 'cancel_menu_publish':   return [x.menu, x.cancelled].filter(Boolean).join(', ')
    case 'set_rota':              return [x.venue, x.week].filter(Boolean).join(', ')
    case 'copy_rota_week':        return [x.venue, x.week].filter(Boolean).join(', ')
    case 'add_pay_adjustment':    return [x.person, x.week].filter(Boolean).join(', ')
    case 'fill_wages_from_rota':  return [x.venue, x.week].filter(Boolean).join(', ')
    case 'add_staff_member':
    case 'update_staff_member':
    case 'set_staff_leaving':
    case 'add_time_off':
    case 'remove_time_off':       return x.name
    case 'record_cash_day':
    case 'submit_cash_day':       return [x.venue, x.date].filter(Boolean).join(', ')
    case 'submit_cash_week':      return [x.venue, x.week].filter(Boolean).join(', ')
    case 'add_expense':           return [x.date, x.amount].filter(Boolean).join(', ')
    case 'update_online_order':
    case 'refund_online_order':   return x.order
    case 'set_sold_out':          return (x.dishes || []).join(', ') || null
    case 'update_customer':
    case 'unsubscribe_customer':  return x.name
    case 'close_dates':           return [x.venue, x.closed].filter(Boolean).join(', ')
    case 'remove_closure':        return x.removed
    case 'switch_promotion':      return x.promotion
    case 'reload_screen':         return x.screen
    default:                      return null
  }
}

/** A booking's own time, on its venue's clock. */
function bookedFor(r) {
  const c = venueClock(r.starts_at, r.timezone)
  return format(new Date(c.date + 'T12:00:00'), 'EEE d MMM') + ' at ' + c.time + (r.venue_name ? ', ' + r.venue_name : '')
}

function ActivityTab() {
  const api = useApi()
  const { data: rows = [], isLoading, error } = useQuery({ queryKey: ['ai-activity'], queryFn: () => api.get('/ai/activity') })
  if (isLoading) return <Spinner />
  if (error) return <ErrorNote error={error} />
  return (
    <>
      <Section title="Every change made through AI" bodyClass="p-0"
        hint={'By staff and guests, in the chats and from AI apps, newest first' + (rows.length >= 100 ? ': the last 100.' : '.')}>
        {!rows.length ? <p className="px-4 pb-4 text-sm">Nothing yet.</p> : (
          <ul className="divide-y">
            {rows.map(r => {
              const what = [r.guest_name, r.ok && changeDetail(r), r.starts_at && bookedFor(r)].filter(Boolean).join(', ')
              return (
                <li key={r.id} className="px-4 py-3 flex flex-wrap items-start gap-x-3 gap-y-1">
                  <div className="flex-1 min-w-[15rem] text-sm">
                    <p><span className="font-semibold">{TOOL_LABELS[r.tool] || r.tool}</span>{what && ': ' + what}</p>
                    <p className="text-muted-foreground">
                      {format(new Date(r.created_at), 'd MMM yyyy, HH:mm')}. {r.actor === 'guest' ? 'A guest' : r.actor || 'Someone'}, from {fromWords(r.channel)}.
                    </p>
                    {!r.ok && r.result?.error && <p className="text-red-700">{r.result.error}</p>}
                  </div>
                  {r.result?.overridden_limits?.length > 0 && <Chip tone="due">Broke a booking rule</Chip>}
                  {!r.ok && <Chip tone="late">Didn&apos;t go through</Chip>}
                </li>
              )
            })}
          </ul>
        )}
      </Section>
      <PageLink to="/pepper/done" icon={ListChecks} title={'Done by ' + ASSISTANT_NAME} label="Open it">Your staff&apos;s changes with what they were before and after, and Undo while it is open.</PageLink>
    </>
  )
}

export default inRole('ai_assistant', ASSISTANT_NAME, AiAssistant)
