// src/pages/AiAssistant.jsx
//
// AI assistant (/ai, module ai_assistant, migration 148). Tabs:
//   Chat      the staff assistant, with earlier chats (ChatView)
//   Connect   MCP addresses for AI apps, and the person's access tokens
//   Settings  which AI features are on, this month's usage and each person's,
//             each person's daily share, how long chats are kept (manage)
//   Activity  every booking change made through AI (manage)
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import {
  Sparkles, Plus, Copy, Check, Loader2, KeyRound, Trash2, CircleAlert, History, Mail,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import ChatView, { useAiStatus } from '@/components/ai/ChatView'
import { ConversationList, useRememberedConversation } from '@/components/ai/AssistantDrawer'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { CHANNEL_LABELS, ACTION_LABELS as TOOL_LABELS } from '@shared/pepperActions.js'
import { PICTURE_WINDOW_MINUTES, PICTURES_PER_PERSON_MAX, PICTURES_PER_DAY_MAX } from '@shared/imageMakers.js'

export default function AiAssistant() {
  const api = useApi()
  const [tab, setTab] = useState('chat')
  const { data: status } = useAiStatus()
  const { data: info } = useQuery({ queryKey: ['ai-settings'], queryFn: () => api.get('/ai/settings') })
  const canManage = !!info?.can_manage
  const tabs = [
    ['chat', 'Chat'],
    ['connect', 'Connect'],
    ...(canManage ? [['settings', 'Settings'], ['activity', 'Activity']] : []),
  ]

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 h-14 border-b shrink-0 bg-background max-lg:notouch:pl-14">
        <div className="min-w-0">
          <h1 className="font-semibold flex items-center gap-2"><Sparkles className="w-4 h-4" /> {ASSISTANT_NAME}</h1>
          <p className="text-xs text-muted-foreground truncate">Your assistant for every part of the app, here, on your phone and in AI apps</p>
        </div>
        <div className="flex items-center gap-1 rounded-md border p-0.5 overflow-x-auto">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={cn('px-3 py-1.5 text-sm font-medium rounded touch-manipulation min-h-[40px] whitespace-nowrap',
                tab === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'chat' && <ChatTab status={status} />}
      {tab !== 'chat' && (
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-4">
            {tab === 'connect'  && <ConnectTab info={info} />}
            {tab === 'settings' && canManage && <SettingsTab info={info} />}
            {tab === 'activity' && canManage && <ActivityTab />}
          </div>
        </div>
      )}
    </div>
  )
}

function Card({ title, children, className }) {
  return (
    <section className={cn('rounded-lg border bg-background overflow-hidden', className)}>
      <div className="px-4 py-3 section-head font-semibold text-sm">{title}</div>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  )
}

// ── Chat ────────────────────────────────────────────────

function ChatTab({ status }) {
  const [conversationId, setConversationId, chatKey] = useRememberedConversation()
  const [showList, setShowList] = useState(false)

  if (status && !status.can_chat) {
    return (
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-xl mx-auto rounded-lg border bg-background p-6 text-center space-y-2">
          <Sparkles className="w-8 h-8 mx-auto text-muted-foreground" />
          <p className="font-medium">The assistant isn't available</p>
          <p className="text-sm text-muted-foreground">
            {!status.configured
              ? 'The AI chat isn\'t set up on this server yet.'
              : !status.enabled
                ? 'An owner has switched the staff assistant off in Settings.'
                : 'You don\'t have access to ' + ASSISTANT_NAME + '. Ask an owner.'}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 flex min-h-0">
      <div className={cn('w-72 shrink-0 border-r bg-background flex-col', showList ? 'flex' : 'hidden md:flex')}>
        <div className="p-2 border-b">
          <button type="button" onClick={() => { setConversationId(null); setShowList(false) }}
            className="w-full min-h-[44px] rounded-md border flex items-center justify-center gap-2 text-sm font-medium hover:bg-accent touch-manipulation">
            <Plus className="w-4 h-4" /> New chat
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <ConversationList activeId={conversationId} onPick={id => { setConversationId(id); setShowList(false) }} />
        </div>
      </div>
      <div className={cn('flex-1 min-w-0 flex-col bg-background', showList ? 'hidden md:flex' : 'flex')}>
        <div className="md:hidden flex items-center gap-2 px-2 py-1 border-b">
          <button type="button" onClick={() => setShowList(true)}
            className="min-h-[44px] px-3 rounded-md flex items-center gap-2 text-sm hover:bg-accent touch-manipulation">
            <History className="w-4 h-4" /> Earlier chats
          </button>
          <button type="button" onClick={() => setConversationId(null)}
            className="min-h-[44px] px-3 rounded-md flex items-center gap-2 text-sm hover:bg-accent touch-manipulation ml-auto">
            <Plus className="w-4 h-4" /> New
          </button>
        </div>
        <div className="flex-1 min-h-0 max-w-3xl w-full mx-auto flex flex-col">
          <ChatView key={chatKey} conversationId={conversationId} onConversationId={setConversationId} className="flex-1" />
        </div>
      </div>
    </div>
  )
}

// ── Connect ─────────────────────────────────────────────

function CopyField({ value, label }) {
  const [copied, setCopied] = useState(false)
  return (
    <div>
      {label && <div className="text-xs text-muted-foreground mb-1">{label}</div>}
      <div className="flex items-stretch gap-2">
        <code className="flex-1 min-w-0 rounded-md border bg-muted/40 px-3 py-2.5 text-xs sm:text-sm break-all">{value}</code>
        <button type="button"
          onClick={() => { navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }) }}
          className="w-12 shrink-0 rounded-md border flex items-center justify-center hover:bg-accent touch-manipulation"
          aria-label="Copy">
          {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
    </div>
  )
}

function ConnectTab({ info }) {
  const { canView: canSeeEmails } = usePermission('email_templates')
  if (!info) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto" />
  return (
    <>
      <Card title="Your own AI app">
        <p className="text-sm text-muted-foreground">
          Connect the AI app you already use (Claude, Cursor and other apps that take an MCP server) to this restaurant
          group: bookings, customers, the rota and staff, cash up, orders and the till, H&amp;S, menus, purchasing and the website. It can do what {ASSISTANT_NAME} does, with your own permissions.
        </p>
        <CopyField label="MCP server address" value={info.staff_mcp_url} />
        <p className="text-sm font-medium">Claude (claude.ai and the Claude apps), ChatGPT and other apps that sign in</p>
        <ol className="list-decimal pl-5 text-sm space-y-1">
          <li>In your AI app, add a custom connector with the address above. Leave any OAuth client ID and secret empty.</li>
          <li>Connect it: a Macaroonie page opens. Sign in if asked, choose Read only and how long it works, and tap Allow.</li>
          <li>The app shows here under Access tokens as a connected app; revoke it there to disconnect it.</li>
        </ol>
        <p className="text-sm font-medium">Claude Code, Cursor and other apps that send a header</p>
        <ol className="list-decimal pl-5 text-sm space-y-1">
          <li>Make an access token below. Copy it: it is shown once.</li>
          <li>Add the address above as an MCP server and send the token as a header:
            <code className="text-xs bg-muted/60 rounded px-1 ml-1">Authorization: Bearer mcp_...</code></li>
        </ol>
        <p className="text-sm text-muted-foreground">
          Then ask it about anything you can do in this app, from tonight's bookings to the rota and cash up. Changes are made as you, and listed in Activity.
        </p>
        {!info.settings.staff_enabled && (
          <p className="text-sm text-amber-700 flex items-center gap-2"><CircleAlert className="w-4 h-4" /> {ASSISTANT_NAME} is switched off, so this connector is off too.</p>
        )}
      </Card>
      <TokensCard />
      <Card title="Guests' AI apps">
        <p className="text-sm text-muted-foreground">
          Guests can book, change and cancel tables at your restaurants from their own AI app through Macaroonie's public
          connector. Changing or cancelling needs a code we email to the guest.
          {info.settings.guest_mcp_enabled ? ' This is on for your restaurants.' : ' This is off for your restaurants.'}
        </p>
        <CopyField label="Public booking connector" value={info.guest_mcp_url} />
        {canSeeEmails && (
          <p className="text-sm text-muted-foreground" data-testid="ai-code-email-link">
            The code email is designed on the Emails page, for each location or the whole group:{' '}
            <Link to="/email-templates?kind=pepper.booking_code"
              className="inline-flex items-center gap-1 min-h-[48px] text-primary underline underline-offset-2 touch-manipulation">
              <Mail className="w-4 h-4" /> Booking change code
            </Link>
          </p>
        )}
      </Card>
    </>
  )
}

function TokensCard() {
  const api = useApi()
  const qc  = useQueryClient()
  const [name, setName] = useState('')
  // Every token expires; a read-only one offers only the tools that read (migration 179).
  const [days, setDays] = useState(90)
  const [readOnly, setReadOnly] = useState(false)
  const [created, setCreated] = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const { data: tokens = [] } = useQuery({ queryKey: ['ai-tokens'], queryFn: () => api.get('/ai/tokens') })
  const create = useMutation({
    mutationFn: () => api.post('/ai/tokens', { name: name.trim(), expires_in_days: days, read_only: readOnly }),
    // The next token starts from the defaults again.
    onSuccess: row => { setCreated(row); setName(''); setDays(90); setReadOnly(false); qc.invalidateQueries({ queryKey: ['ai-tokens'] }) },
  })
  const revoke = useMutation({
    mutationFn: id => api.delete('/ai/tokens/' + id),
    onSuccess: () => { setConfirmId(null); qc.invalidateQueries({ queryKey: ['ai-tokens'] }) },
  })

  return (
    <Card title="Access tokens">
      <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (name.trim()) create.mutate() }}>
        <div className="flex gap-2">
          <input value={name} onChange={e => setName(e.target.value)} maxLength={80} aria-label="Token name"
            placeholder="Name, e.g. Claude on my laptop"
            className="flex-1 min-w-0 rounded-md border bg-background px-3 min-h-[44px] text-sm" />
          <button type="submit" disabled={!name.trim() || create.isPending}
            className="min-h-[44px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium flex items-center gap-2 disabled:opacity-40 touch-manipulation">
            {create.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} Make token
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Works for</span>
            <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Works for"
              className="rounded-md border bg-background px-2 min-h-[44px] text-sm touch-manipulation">
              {[30, 90, 180, 365].map(d => <option key={d} value={d}>{d === 365 ? 'a year' : d + ' days'}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm min-h-[44px] cursor-pointer touch-manipulation">
            <input type="checkbox" checked={readOnly} onChange={e => setReadOnly(e.target.checked)} className="w-5 h-5" />
            <span>Read only <span className="text-muted-foreground">(can look things up, can't change anything)</span></span>
          </label>
        </div>
      </form>
      {create.error && <p className="text-sm text-destructive">{create.error.message}</p>}
      {created && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3 space-y-2">
          <p className="text-sm font-medium">Copy your token now. You won't see it again.</p>
          <CopyField value={created.token} />
          <button type="button" onClick={() => setCreated(null)} className="text-sm underline min-h-[40px]">Done</button>
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="divide-y border rounded-md">
          {tokens.map(t => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2 min-h-[52px]">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={cn('text-sm font-medium truncate', (t.revoked_at || t.expired) && 'line-through text-muted-foreground')}>{t.name}</span>
                  {t.read_only && <span className="text-[11px] px-1.5 py-0.5 rounded border shrink-0">Read only</span>}
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {t.token_prefix}... {!t.mine && <>· {t.user_email} </>}· made {format(new Date(t.created_at), 'd MMM yyyy')}
                  {t.last_used_at ? ' · last used ' + format(new Date(t.last_used_at), 'd MMM, HH:mm') : ' · not used yet'}
                  {!t.revoked_at && !t.expired && t.expires_at && ' · works until ' + format(new Date(t.expires_at), 'd MMM yyyy')}
                </div>
              </div>
              {t.revoked_at ? (
                <span className="text-xs text-muted-foreground">Revoked</span>
              ) : t.expired ? (
                <span className="text-xs text-muted-foreground">Expired</span>
              ) : confirmId === t.id ? (
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => revoke.mutate(t.id)}
                    className="min-h-[40px] px-3 rounded-md bg-destructive text-destructive-foreground text-xs touch-manipulation">Revoke</button>
                  <button type="button" onClick={() => setConfirmId(null)}
                    className="min-h-[40px] px-3 rounded-md border text-xs touch-manipulation">Keep</button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmId(t.id)}
                  className="w-11 h-11 flex items-center justify-center text-muted-foreground hover:text-destructive touch-manipulation"
                  aria-label="Revoke token">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// ── Settings ────────────────────────────────────────────

function Switch({ checked, onChange, label, disabled = false, testId }) {
  return (
    <button type="button" role="switch" aria-checked={!!checked} aria-label={label} disabled={disabled} data-testid={testId}
      onClick={() => onChange(!checked)}
      className="w-14 h-12 shrink-0 flex items-center justify-center touch-manipulation disabled:opacity-40">
      <span className={cn('relative w-11 h-6 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-muted-foreground/30')}>
        <span className={cn('absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  )
}

// [key, label, hint, the switch it needs on (it does nothing without it)]
const SWITCHES = [
  ['staff_enabled', ASSISTANT_NAME + ' (staff assistant)', 'Ask ' + ASSISTANT_NAME + ' in this app and on the phone, and the staff connector for AI apps.'],
  ['web_search', 'Web search in ' + ASSISTANT_NAME + '\'s chat',
    ASSISTANT_NAME + ' can look things up on the web for staff (a supplier\'s site, official guidance, a food recall, a local event) ' +
    'and lists the pages it used under its answer. Each search uses 2,500 units of the allowance (about a penny), at most 5 for one ' +
    'message, and the pages it reads count like the rest of the chat. What it searches for leaves the app, so it is told never to ' +
    'search for a guest\'s or a staff member\'s details. Off, it answers from this app and what it knows.',
    'staff_enabled'],
  ['voice_confirm', 'Confirm checks by voice',
    'In talk mode on the phone, ' + ASSISTANT_NAME + ' reads a check back (a fridge, hold or cooking reading, a checklist tick) and a spoken "yes" ' +
    'saves it, so busy hands needn\'t tap. Only checks: money, orders, bookings, the rota and anything deleted always need a tap. ' +
    'Off, every card needs a tap.',
    'staff_enabled'],
  ['guest_mcp_enabled', 'Guests book through their AI apps', 'Your restaurants can be found and booked through Macaroonie\'s public connector.'],
  ['guest_chat_enabled', 'Chat on your website', 'The AI chat block on your website answers guests and takes bookings. Add the block in the website builder.'],
]

function SettingsTab({ info }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [draft, setDraft] = useState(null)
  const current = draft ?? info?.settings
  const dirty = draft && SWITCHES.some(([k]) => draft[k] !== info.settings[k])
  const save = useMutation({
    mutationFn: () => api.patch('/ai/settings', Object.fromEntries(SWITCHES.map(([k]) => [k, draft[k]]))),
    onSuccess: res => {
      // Show what was saved at once: the refetch below takes a moment, and
      // the switches would flick back to their old places until it lands.
      if (res?.settings) qc.setQueryData(['ai-settings'], old => (old ? { ...old, settings: res.settings } : old))
      setDraft(null)
      qc.invalidateQueries({ queryKey: ['ai-settings'] })
      qc.invalidateQueries({ queryKey: ['ai-status'] })
    },
  })
  if (!info) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto" />
  const u = info.usage
  const limit = info.settings.monthly_token_limit
  const pct = limit ? Math.min(100, Math.round((u.chat_units / limit) * 100)) : 100
  const mcpCalls = (u.channels.staff_mcp?.requests || 0) + (u.channels.guest_mcp?.requests || 0)
  // Web searches: shown once the group has web search on, or has made any.
  const showSearches = !!info.settings.web_search || (u.web_searches || 0) > 0
  // Pictures from image makers: shown once the group has made any this month.
  const showPictures = (u.pictures || 0) > 0

  return (
    <>
      {!info.chat_configured && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 flex items-center gap-2">
          <CircleAlert className="w-4 h-4 shrink-0" /> The AI chats aren't set up on this server yet. The connectors for AI apps still work.
        </div>
      )}
      <Card title="What's switched on">
        <div className="divide-y -my-1">
          {SWITCHES.map(([k, label, hint, needs]) => (
            <div key={k} className="flex items-center gap-3 py-1">
              <div className={cn('flex-1', needs && !current[needs] && 'opacity-60')}>
                <div className="text-sm font-medium">{label}</div>
                <div className="text-xs text-muted-foreground">{hint}</div>
              </div>
              <Switch checked={current[k] && (!needs || current[needs])} label={label} testId={'ai-switch-' + k}
                disabled={!!needs && !current[needs]} onChange={v => setDraft({ ...current, [k]: v })} />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-end gap-2 pt-2">
          {save.error && <span className="text-sm text-destructive mr-auto">{save.error.message}</span>}
          {dirty && <button type="button" onClick={() => setDraft(null)} className="min-h-[44px] px-4 rounded-md border text-sm touch-manipulation">Discard</button>}
          <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()}
            className="min-h-[44px] px-5 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-40 flex items-center gap-2 touch-manipulation">
            {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save
          </button>
        </div>
      </Card>
      <Card title={'This month (' + format(new Date(u.month + 'T12:00:00'), 'MMMM yyyy') + ')'}>
        <div>
          <div className="flex justify-between text-sm mb-1">
            <span>Chat allowance used</span>
            <span className="font-medium">{pct}% ({u.chat_units.toLocaleString()} of {limit.toLocaleString()})</span>
          </div>
          <div className="h-2.5 rounded-full bg-muted overflow-hidden">
            <div className={cn('h-full', pct >= 90 ? 'bg-destructive' : pct >= 70 ? 'bg-amber-500' : 'bg-primary')} style={{ width: pct + '%' }} />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            The staff assistant and the website chat share this allowance. When it runs out they pause until next month;
            the connectors keep working. It counts what each reply costs: what the assistant writes counts five times,
            the earlier part of a chat it reads again a tenth or less, and a web search 2,500 units.
          </p>
        </div>
        <div className={cn('grid grid-cols-2 gap-2 text-sm', ['sm:grid-cols-4', 'sm:grid-cols-5', 'sm:grid-cols-3 lg:grid-cols-6'][Number(showSearches) + Number(showPictures)])}>
          <Stat label="Staff chat replies" value={u.channels.staff_chat?.requests || 0} />
          <Stat label="Website chat replies" value={u.channels.guest_chat?.requests || 0} />
          <Stat label="Staff app calls" value={u.channels.staff_mcp?.requests || 0} />
          <Stat label="Guest app calls" value={u.channels.guest_mcp?.requests || 0} />
          {showSearches && <Stat label="Web searches" value={u.web_searches || 0} testId="ai-web-searches" />}
          {showPictures && (
            <Stat label="Pictures" value={u.pictures} testId="ai-pictures"
              note={'About $' + (u.picture_cost || 0).toFixed(2) + ' this month'} />
          )}
        </div>
        {showPictures && (
          <p className="text-xs text-muted-foreground">
            Pictures are paid for by your group&apos;s own account with each image maker, so they don&apos;t use the chat allowance.
            Their cost is an estimate at the makers&apos; list prices; the maker&apos;s own bill has the real figure.
          </p>
        )}
        {mcpCalls === 0 && <p className="text-xs text-muted-foreground">No calls from AI apps yet this month.</p>}
      </Card>
      <PeopleCard people={info.people || []} limit={limit} share={info.daily_share} />
      <FairUseCard settings={info.settings} canManage={info.can_manage} />
    </>
  )
}

/** Who uses the assistant this month, and how much of today's share each has used. */
function PeopleCard({ people, limit, share }) {
  if (!people.length) return null
  const ofMonth = units => (limit ? Math.round((units / limit) * 1000) / 10 : 0)
  return (
    <Card title="Who uses it this month">
      <ul className="divide-y -my-1">
        {people.map(p => {
          const todayPct = share ? Math.min(100, Math.round((p.today / share) * 100)) : null
          return (
            <li key={p.user_sub} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              <div className="flex-1 min-w-[160px]">
                <div className="text-sm font-medium truncate">{p.name}</div>
                <div className="text-xs text-muted-foreground">
                  {p.requests.toLocaleString()} {p.requests === 1 ? 'reply' : 'replies'} · {ofMonth(p.units)}% of the month's allowance
                </div>
              </div>
              {todayPct !== null && (
                <div className="w-40 shrink-0">
                  <div className="flex justify-between text-xs text-muted-foreground mb-0.5">
                    <span>Today</span><span>{todayPct}% of their share</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div className={cn('h-full', todayPct >= 100 ? 'bg-destructive' : todayPct >= 70 ? 'bg-amber-500' : 'bg-primary')} style={{ width: todayPct + '%' }} />
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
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
function FairUseCard({ settings, canManage }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [draft, setDraft] = useState(null)
  const current = draft ?? settings
  const dirty = !!draft && FAIR_USE.some(k => draft[k] !== settings[k])
  const save = useMutation({
    mutationFn: () => api.patch('/ai/settings', Object.fromEntries(FAIR_USE.map(k => [k, draft[k]]))),
    onSuccess: res => {
      if (res?.settings) qc.setQueryData(['ai-settings'], old => (old ? { ...old, settings: res.settings } : old))
      setDraft(null)
      qc.invalidateQueries({ queryKey: ['ai-settings'] })
      qc.invalidateQueries({ queryKey: ['ai-status'] })
    },
  })
  // A share set some other way than these choices still shows.
  const shares = SHARE_CHOICES.some(([v]) => v === current.person_daily_pct)
    ? SHARE_CHOICES : [...SHARE_CHOICES, [current.person_daily_pct, current.person_daily_pct + '% a day']]
  const select = 'w-full sm:w-48 rounded-md border bg-background px-3 min-h-[48px] text-sm touch-manipulation disabled:opacity-60'
  return (
    <Card title="Fair use and privacy">
      <label className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
        <span className="flex-1">
          <span className="block text-sm font-medium">Each person&apos;s daily share</span>
          <span className="block text-xs text-muted-foreground">
            How much of the month&apos;s allowance one person can use in a day, so one busy day can&apos;t stop the assistant for everyone else.
          </span>
        </span>
        <select className={select} disabled={!canManage} value={current.person_daily_pct ?? ''}
          onChange={e => setDraft({ ...current, person_daily_pct: e.target.value === '' ? null : Number(e.target.value) })}>
          {shares.map(([v, label]) => <option key={String(v)} value={v ?? ''}>{label}</option>)}
        </select>
      </label>
      <label className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
        <span className="flex-1">
          <span className="block text-sm font-medium">Keep chats for</span>
          <span className="block text-xs text-muted-foreground">
            Chats nobody has used for this long are deleted, with their files. Chats can hold guests&apos; details, so keep them no longer than you need.
          </span>
        </span>
        <select className={select} disabled={!canManage} value={current.chat_retention_days}
          onChange={e => setDraft({ ...current, chat_retention_days: Number(e.target.value) })}>
          {KEEP_CHOICES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </label>
      <label className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
        <span className="flex-1">
          <span className="block text-sm font-medium">Pictures each person can ask for</span>
          <span className="block text-xs text-muted-foreground">
            In any {PICTURE_WINDOW_MINUTES} minutes, from your image makers. Each picture is charged to your group&apos;s own account with the maker.
          </span>
        </span>
        <select className={select} disabled={!canManage} value={current.pictures_per_person} data-testid="ai-pictures-per-person"
          onChange={e => setDraft({ ...current, pictures_per_person: Number(e.target.value) })}>
          {withOwn(PERSON_PICTURE_CHOICES, current.pictures_per_person).map(v => <option key={v} value={v}>{v} in {PICTURE_WINDOW_MINUTES} minutes</option>)}
        </select>
      </label>
      <label className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
        <span className="flex-1">
          <span className="block text-sm font-medium">Pictures for the whole group</span>
          <span className="block text-xs text-muted-foreground">
            In any 24 hours, everyone together. Once it is reached, nobody can ask for a picture until earlier ones are a day old.
          </span>
        </span>
        <select className={select} disabled={!canManage} value={current.pictures_per_day} data-testid="ai-pictures-per-day"
          onChange={e => setDraft({ ...current, pictures_per_day: Number(e.target.value) })}>
          {withOwn(DAY_PICTURE_CHOICES, current.pictures_per_day).map(v => <option key={v} value={v}>{v.toLocaleString()} a day</option>)}
        </select>
      </label>
      {canManage && (
        <div className="flex items-center justify-end gap-2 pt-1">
          {save.error && <span className="text-sm text-destructive mr-auto">{save.error.message}</span>}
          {dirty && <button type="button" onClick={() => setDraft(null)} className="min-h-[44px] px-4 rounded-md border text-sm touch-manipulation">Discard</button>}
          <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()}
            className="min-h-[44px] px-5 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-40 flex items-center gap-2 touch-manipulation">
            {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save
          </button>
        </div>
      )}
    </Card>
  )
}

function Stat({ label, value, testId, note = null }) {
  return (
    <div className="rounded-md border px-3 py-2" data-testid={testId}>
      <div className="text-lg font-semibold">{Number(value).toLocaleString()}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </div>
  )
}

// ── Activity ────────────────────────────────────────────
// What each change and channel is called: shared/pepperActions.js (reports use the same words).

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
    case 'save_scenario':         return x.saved ? x.saved + (x.menu ? ' (' + x.menu + ')' : '') : null
    case 'write_role_description': return x.role || null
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

function ActivityTab() {
  const api = useApi()
  const { data: rows = [], isLoading } = useQuery({ queryKey: ['ai-activity'], queryFn: () => api.get('/ai/activity') })
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground mx-auto" />
  return (
    <Card title="Changes made through AI">
      {!rows.length && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
      {rows.length > 0 && (
        <ul className="divide-y -my-2">
          {rows.map(r => (
            <li key={r.id} className="py-2 flex items-start gap-3">
              <span className={cn('mt-1.5 w-2 h-2 rounded-full shrink-0', r.ok ? 'bg-emerald-500' : 'bg-destructive')} />
              <div className="flex-1 min-w-0 text-sm">
                <div>
                  <span className="font-medium">{TOOL_LABELS[r.tool] || r.tool}</span>
                  {!r.ok && <span className="text-destructive"> (didn't go through)</span>}
                  {r.guest_name && <span> · {r.guest_name}</span>}
                  {r.ok && changeDetail(r) && <span> · {changeDetail(r)}</span>}
                  {r.result?.overridden_limits?.length > 0 && <span className="text-amber-700"> · past the usual limits</span>}
                  {r.starts_at && <span className="text-muted-foreground"> · {format(new Date(r.starts_at), 'EEE d MMM, HH:mm')}{r.venue_name ? ', ' + r.venue_name : ''}</span>}
                </div>
                <div className="text-xs text-muted-foreground">
                  {format(new Date(r.created_at), 'd MMM yyyy, HH:mm')} · {CHANNEL_LABELS[r.channel] || r.channel}
                  {r.actor && r.actor !== 'guest' ? ' · ' + r.actor : ''}
                  {!r.ok && r.result?.error ? ' · ' + r.result.error : ''}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
