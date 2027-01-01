// Loyalty > Overview: how the programme is doing, what needs sorting out,
// where guests find their card and what is switched on.

import { Link } from 'react-router-dom'
import { Check, Mail, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { Btn, Note, Section, btnCls } from '@/components/kit'
import { FEATURES, LOYALTY_CHANNELS, CHANNEL_LABELS } from '@shared/loyalty.js'
import { loyaltyFigures, toSortOut } from '@shared/loyaltyWords.js'
import { CopyLink } from './parts'

export function Overview({ data, onTab }) {
  const { programme, figures } = data
  const { canView: canSeeEmails } = usePermission('email_templates')
  const s = programme.settings
  const problems = toSortOut(data)
  const places = LOYALTY_CHANNELS.map(c => ({ key: c, label: CHANNEL_LABELS[c], does: [s.channels[c].earn && 'earn', s.channels[c].redeem && 'spend'].filter(Boolean).join(' and ') }))
  return (
    <div className="space-y-4">
      {!programme.enabled && (
        <Note className="flex flex-wrap items-center gap-3">
          <span className="flex-1 min-w-[14rem]">Loyalty is off: nobody can join, earn or spend. Set it up, then switch it on in Settings.</span>
          <Btn onClick={() => onTab('programme')}>Open Settings</Btn>
        </Note>
      )}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3" data-testid="loy-figures">
        {loyaltyFigures(figures, s.points.label).map(t => (
          <div key={t.key} className="rounded-xl bg-muted p-4" data-testid={'loy-figure-' + t.key}>
            <p className="text-lg font-extrabold tabular-nums leading-tight">{t.value}</p>
            <p className="text-sm text-muted-foreground mt-1">{t.label}</p>
          </div>
        ))}
      </div>
      {figures.accounts_only > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="loy-accounts-only">
          <span className="flex-1 min-w-[16rem] text-muted-foreground">
            {figures.accounts_only} {figures.accounts_only === 1 ? 'guest has' : 'guests have'} an account only, made for gift vouchers. They aren&apos;t in the programme and aren&apos;t counted as members.
          </span>
          <Btn onClick={() => onTab('members', { programme: 'account' })} data-testid="loy-accounts-only-open">See them in Members</Btn>
        </div>
      )}
      {problems.length > 0 && (
        <Section title="To sort out" testid="loy-problems">
          <ul className="divide-y">
            {problems.map((p, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 text-sm py-2 first:pt-0 last:pb-0">
                <span className="flex-1 min-w-[14rem]"><span className="font-semibold">{p.what}.</span> {p.text}</span>
                <Btn onClick={() => onTab(p.tab)}>Put it right</Btn>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Where guests find their card">
        {s.features.web_app ? (
          <>
            <p className="text-sm text-muted-foreground">Guests join, sign in with a code sent to their email and see their card here. Both addresses open the same card, which can be added to a phone&apos;s home screen.</p>
            {data.web_app_url ? <CopyLink url={data.web_app_url} testId="loy-web-url" /> : <p className="text-sm">Set up your website address first, in Website, Domain.</p>}
            <CopyLink url={data.hub_url} testId="loy-hub-url" />
          </>
        ) : <p className="text-sm text-muted-foreground">The loyalty web app is switched off in Settings. Guests can still join at the till or the kiosk.</p>}
        {canSeeEmails && (
          <div className="flex flex-wrap items-center gap-3 text-sm" data-testid="loy-email-link">
            <span className="flex-1 min-w-[16rem] text-muted-foreground">The email with their sign-in code is one design for the whole group.</span>
            <Link to="/email-templates?kind=loyalty.code" className={btnCls('plain')}><Mail className="w-4 h-4" /> Change the sign-in email</Link>
          </div>
        )}
      </Section>
      <Section title="What is switched on" actions={<Btn onClick={() => onTab('programme')}>Open Settings</Btn>}>
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          {FEATURES.filter(f => f.key !== 'network').map(f => <OnOff key={f.key} on={s.features[f.key]}>{f.label}{s.features[f.key] ? '' : ', off'}</OnOff>)}
          {places.map(p => <OnOff key={p.key} on={!!p.does}>{p.label}: {p.does || 'off'}</OnOff>)}
        </ul>
      </Section>
    </div>
  )
}

function OnOff({ on, children }) {
  const Icon = on ? Check : Minus
  return (
    <li className={cn('flex items-center gap-2', !on && 'text-muted-foreground')}>
      <Icon className={cn('w-4 h-4 shrink-0', on && 'text-emerald-700')} aria-hidden="true" /> {children}
    </li>
  )
}
