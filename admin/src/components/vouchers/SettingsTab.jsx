// src/components/vouchers/SettingsTab.jsx
//
// The Gift vouchers page's Settings tab (gift vouchers step V1): Vouchers on
// or off (on needs the website address, D29), guest accounts, a new
// design's validity, the terms, the till's word for the tender, the
// website's words, What buyers agree to and the email sender. One Save sends
// the whole settings (PUT /api/vouchers/settings). A reply address that isn't
// one, a box over its limit or a misspelt name placeholder is shown as a
// problem under its box and stops Save (voucherSettingsProblems(), the rule
// the API refuses it by; never cut short). What buyers agree to (business
// names) shows what {brand} and {legal_name} become and the sentence as
// buyers see it (shared/businessNames.js fillNames() with the names the API
// sends), the group's newsletter sentence read only (Settings > Your
// business) and the privacy page the shop links. An empty From name shows
// what it uses (the API's sender.line). onDirty tells the page about changes not saved, so
// its tab buttons ask before leaving. Card payments on your website is the
// ordering area's Your Stripe account card (StripeAccountCard, public), with
// its own buttons, so a group that sells only vouchers never opens Ordering
// setup (the Stripe routes take Gift vouchers Manage too, migration 332).

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Settings2, Users, Globe, Mail, Loader2, CircleCheck, Ticket, CreditCard, ShieldCheck } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import StripeAccountCard from '@/components/orders/StripeAccountCard'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Field, ErrorNote, inputCls } from '@/components/staff/shared'
import { DEFAULT_VOUCHER_TERMS, VALIDITY_MIN, VALIDITY_MAX, voucherSettingsProblems } from '@shared/vouchers.js'
import { fillNames, fillHint, DEFAULT_VOUCHER_CONSENT, VOUCHER_CONSENT_MAX } from '@shared/businessNames.js'
import { Card, Switch, Check, IntInput, Note, primaryBtn, textareaCls } from './parts'

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const hourText = h => String(h).padStart(2, '0') + ':00'

/** The problems under one box, in words (voucherSettingsProblems()). */
function Problems({ list, testId }) {
  if (!list?.length) return null
  return list.map(p => <span key={p} className="block text-xs text-destructive mt-1" data-testid={testId}>{p}</span>)
}

// The three gift voucher emails, designed on the Emails page for the whole
// group (shared/emails/vouchers.js).
const VOUCHER_EMAILS = [
  ['voucher.gift', 'Voucher sent as a gift'],
  ['voucher.own', 'Voucher to its holder'],
  ['voucher.receipt', 'Buyer\'s receipt for a gift'],
]

export default function SettingsTab({ data, canManage, onDirty }) {
  const api = useApi()
  const { canView: canSeeEmails } = usePermission('email_templates')
  const qc = useQueryClient()
  const [enabled, setEnabled] = useState(data.enabled)
  const [s, setS] = useState(data.settings)
  const [saved, setSaved] = useState(false)
  useEffect(() => { setEnabled(data.enabled); setS(data.settings) }, [data])
  const set = patch => { setS(v => ({ ...v, ...patch })); setSaved(false) }
  const setSite = patch => set({ site: { ...s.site, ...patch } })
  const setEmail = patch => set({ email: { ...s.email, ...patch } })

  const save = useMutation({
    mutationFn: () => api.put('/vouchers/settings', { enabled, settings: s }),
    onSuccess: res => {
      qc.setQueryData(['vouchers', 'settings'], res)
      setSaved(true)
    },
  })
  const noSite = !data.site
  const dirty = enabled !== data.enabled || JSON.stringify(s) !== JSON.stringify(data.settings)
  const problems = voucherSettingsProblems(s)
  const under = field => problems.filter(p => p.field === field).map(p => p.words)
  const values = data.names?.values || {}
  const consentLength = String(s.consent_text || '').trim().length
  const buyersSee = fillNames(String(s.consent_text || '').trim() || DEFAULT_VOUCHER_CONSENT, values).text
  const fromUsing = !String(s.email.from_name || '').trim() ? data.sender?.line : null
  // Grey text in the empty box: the name the emails use (only when the line under it names it too).
  const fromPlaceholder = data.sender?.line ? data.sender.name : ''
  useEffect(() => { onDirty?.(dirty) }, [dirty, onDirty])
  useEffect(() => () => onDirty?.(false), [onDirty])

  return (
    <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
      <Card title="Gift vouchers" icon={Ticket} testId="vch-settings-on">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium">Gift vouchers are on</p>
            <p className="text-xs text-muted-foreground">
              Off: nothing about vouchers reaches guests. Set up your designs first, then switch this on and press Save.
            </p>
          </div>
          <Switch checked={enabled} onChange={v => { setEnabled(v); setSaved(false) }} label="Gift vouchers are on"
            testId="vch-enabled" disabled={!canManage || (noSite && !enabled)} />
        </div>
        {noSite ? (
          <Note testId="vch-no-site">
            Gift vouchers need your website address: the voucher page, the gift vouchers page and the guest&apos;s account
            are served from it. A published website isn&apos;t needed. Set the address in{' '}
            <Link to="/website" className="underline font-medium">Website</Link>, then come back to switch vouchers on.
          </Note>
        ) : (
          <p className="text-xs text-muted-foreground" data-testid="vch-site">
            Your website address: <span className="font-mono">{data.site.slug}</span>
          </p>
        )}
      </Card>

      <Card title="Guest accounts" icon={Users} testId="vch-settings-accounts">
        <Check checked={s.accounts} onChange={v => set({ accounts: v })} testId="vch-accounts"
          hint="Guests can make an account while they buy, to keep their vouchers and check balances. It is the same account as your loyalty programme's, and works with loyalty switched off.">
          Offer guest accounts
        </Check>
        <p className="text-xs text-muted-foreground" data-testid="vch-accounts-state">
          {data.programme_on
            ? 'Your loyalty programme is on, so guest accounts are open anyway.'
            : data.accounts_open ? 'Guest accounts are open now.' : 'Guest accounts are closed now.'}
        </p>
      </Card>

      <Card title="Vouchers" icon={Settings2} testId="vch-settings-vouchers">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="A new design lasts (months)" hint={'From ' + VALIDITY_MIN + ' to ' + VALIDITY_MAX + '. Each design can change it. It runs from when the voucher is sold, or from the day a gift is sent, if later.'}>
            <IntInput value={s.validity_months} min={VALIDITY_MIN} max={VALIDITY_MAX} onChange={v => set({ validity_months: v })}
              className="w-28" aria-label="Validity in months" data-testid="vch-validity" />
          </Field>
          <Field label="The till's name for vouchers" hint="On the till's Pay screen and receipts.">
            <input value={s.tender_label} onChange={e => set({ tender_label: e.target.value })} className={inputCls}
              aria-invalid={under('tender_label').length > 0} data-testid="vch-tender" />
            <Problems list={under('tender_label')} testId="vch-tender-problem" />
          </Field>
        </div>
        <Field label="Terms" hint="Shown on every voucher whose design has no terms of its own, and in its emails where their design has the {terms} field.">
          <textarea value={s.terms_text} rows={4} onChange={e => set({ terms_text: e.target.value })}
            placeholder={DEFAULT_VOUCHER_TERMS} className={textareaCls} aria-invalid={under('terms_text').length > 0} data-testid="vch-terms" />
          <Problems list={under('terms_text')} testId="vch-terms-problem" />
        </Field>
      </Card>

      <Card title="Website" icon={Globe} testId="vch-settings-site">
        <Field label="Page title">
          <input value={s.site.title} onChange={e => setSite({ title: e.target.value })} className={inputCls}
            aria-invalid={under('site_title').length > 0} data-testid="vch-site-title" />
          <Problems list={under('site_title')} testId="vch-site-title-problem" />
        </Field>
        <Field label="A line under it" hint="Optional, for example: Treat someone to a meal with us.">
          <textarea value={s.site.intro} rows={2} onChange={e => setSite({ intro: e.target.value })} className={textareaCls}
            aria-invalid={under('site_intro').length > 0} data-testid="vch-site-intro" />
          <Problems list={under('site_intro')} testId="vch-site-intro-problem" />
        </Field>
      </Card>

      {/* What buyers agree to (business names): the shop's first tick, with
          {brand} and {legal_name} filled in by the names rule; the newsletter
          tick is the group's sentence (Settings > Your business). */}
      <Card title="What buyers agree to" icon={ShieldCheck} testId="vch-settings-consent">
        <div>
          <label className="block">
            <span className="block text-xs font-medium text-muted-foreground mb-1">The sentence buyers tick before they pay</span>
            <textarea value={s.consent_text} rows={3} onChange={e => set({ consent_text: e.target.value })}
              placeholder={DEFAULT_VOUCHER_CONSENT} className={textareaCls}
              aria-invalid={under('consent_text').length > 0} data-testid="vch-consent" />
          </label>
          <span className="block text-[11px] text-muted-foreground mt-1" data-testid="vch-consent-hint">
            Leave it empty to use the sentence shown in grey. {fillHint(values)}
          </span>
          <span className="block text-xs text-muted-foreground mt-1" data-testid="vch-consent-sees">Buyers see: {buyersSee}</span>
          <span className={'block text-xs mt-1 ' + (consentLength > VOUCHER_CONSENT_MAX ? 'text-destructive' : 'text-muted-foreground')} data-testid="vch-consent-count">
            {consentLength} of {VOUCHER_CONSENT_MAX} characters
          </span>
          <Problems list={under('consent_text')} testId="vch-consent-problem" />
        </div>
        <p className="text-xs text-muted-foreground">
          A change applies to new purchases only: each sale keeps the words its buyer ticked. A buyer who has the shop open while you save is asked to read and tick again.
        </p>
        <div className="rounded-lg border bg-muted/30 px-3 py-2 space-y-1" data-testid="vch-consent-newsletter">
          <p className="text-xs font-medium">The newsletter tick (optional for buyers)</p>
          <p className="text-sm">{data.names?.newsletter?.filled || ''}</p>
          <p className="text-xs text-muted-foreground">
            Your group&apos;s newsletter sentence, the one online orders show too. Change it in{' '}
            {dirty
              ? <span>Settings, Your business (save your changes here first)</span>
              : <Link to="/settings" className="underline font-medium" data-testid="vch-consent-newsletter-link">Settings, Your business</Link>}.
          </p>
        </div>
        <p className="text-xs text-muted-foreground" data-testid="vch-consent-privacy">
          {data.privacy_url
            ? <>Under the ticks buyers see a link to your privacy page: <span className="font-mono">{data.privacy_url}</span></>
            : <>Buyers see no privacy link yet: your live website has no privacy page. Make one in Website, Legal &amp; cookies, then publish your website, and the shop links to it.</>}
        </p>
      </Card>

      {/* Card payments for vouchers sold on the website: the same Your Stripe
          account card as Ordering setup and Card machines (Stripe Connect, or
          the group's own Stripe account, migration 332), with its own buttons;
          the settings' Save below doesn't save it. */}
      <Card title="Card payments on your website" icon={CreditCard} testId="vch-settings-stripe">
        <p className="text-xs text-muted-foreground">
          Vouchers bought on your website are paid by card to your Stripe account. Set it up here; it is the same account as online ordering and card machines use.
        </p>
        <StripeAccountCard module="vouchers" purpose="vouchers" />
      </Card>

      <Card title="Emails" icon={Mail} testId="vch-settings-email">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From name" hint="Optional. Empty: your venue's email From name, else your brand name.">
            <input value={s.email.from_name} onChange={e => setEmail({ from_name: e.target.value })} className={inputCls}
              placeholder={fromPlaceholder} aria-invalid={under('from_name').length > 0} data-testid="vch-from" />
            {fromUsing && <span className="block text-xs text-muted-foreground mt-1" data-testid="vch-from-using">{fromUsing}</span>}
            <Problems list={under('from_name')} testId="vch-from-problem" />
          </Field>
          <Field label="Replies go to" hint="Optional. Empty: your venue's email settings.">
            <input type="email" inputMode="email" value={s.email.reply_to} onChange={e => setEmail({ reply_to: e.target.value })} className={inputCls}
              aria-invalid={under('reply_to').length > 0} data-testid="vch-reply" />
            <Problems list={under('reply_to')} testId="vch-reply-problem" />
          </Field>
        </div>
        <Field label="A gift sent later goes at" hint="On its send date, in the selling venue's time.">
          <select value={s.send_hour} onChange={e => set({ send_hour: Number(e.target.value) })}
            className="h-12 rounded-lg border bg-background px-3 text-sm touch-manipulation" data-testid="vch-send-hour">
            {HOURS.map(h => <option key={h} value={h}>{hourText(h)}</option>)}
          </select>
        </Field>
        {canSeeEmails && (
          <div className="text-sm" data-testid="vch-email-links">
            <p className="text-muted-foreground">
              Guests get three emails about a voucher, one design for the whole group. Change their words and layout on the Emails page{dirty ? ' (save your changes here first)' : ''}:
            </p>
            {/* Leaving with changes not saved would lose them: the links wait for Save, as the Settings link above does. */}
            <div className="flex flex-wrap gap-x-4">
              {VOUCHER_EMAILS.map(([kind, label]) => (dirty
                ? (
                  <span key={kind} className="inline-flex items-center gap-1 min-h-[48px] text-muted-foreground" data-testid="vch-email-link-waiting">
                    <Mail className="w-4 h-4" /> {label}
                  </span>
                )
                : (
                  <Link key={kind} to={`/email-templates?kind=${kind}`}
                    className="inline-flex items-center gap-1 min-h-[48px] text-primary underline underline-offset-2 touch-manipulation">
                    <Mail className="w-4 h-4" /> {label}
                  </Link>
                )))}
            </div>
          </div>
        )}
      </Card>

      {canManage && (
        <div className="sticky bottom-0 bg-page/95 py-3 flex flex-wrap items-center gap-3 border-t">
          <button type="button" className={primaryBtn} onClick={() => save.mutate()} disabled={save.isPending || !dirty || problems.length > 0} data-testid="vch-settings-save">
            {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save settings
          </button>
          {saved && !dirty && <span className="text-sm text-emerald-700 inline-flex items-center gap-1" data-testid="vch-settings-saved"><CircleCheck className="w-4 h-4" /> Saved</span>}
          {dirty && <span className="text-xs text-muted-foreground">Changes not saved yet</span>}
          {problems.length > 0 && <span className="text-xs text-amber-800" data-testid="vch-settings-problem">{problems[0].words}</span>}
          <div className="w-full"><ErrorNote error={save.error} /></div>
        </div>
      )}
    </ReadOnlyFieldset>
  )
}
