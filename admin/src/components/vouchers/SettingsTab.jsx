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
// what it uses (the API's sender.line). SaveRow tells the office about changes
// not saved, so the page's tabs and the menu ask before leaving. Card payments on your website is the
// ordering area's Your Stripe account card (StripeAccountCard, public), with
// its own buttons, so a group that sells only vouchers never opens Ordering
// setup (the Stripe routes take Gift vouchers Manage too, migration 332).

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Mail } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import StripeAccountCard from '@/components/orders/StripeAccountCard'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Btn, Check, Field, Note, Pick, SaveRow, Section, Switch, btnCls, inputCls } from '@/components/kit'
import { DEFAULT_VOUCHER_TERMS, VALIDITY_MIN, VALIDITY_MAX, voucherSettingsProblems } from '@shared/vouchers.js'
import { fillNames, fillHint, DEFAULT_VOUCHER_CONSENT, VOUCHER_CONSENT_MAX } from '@shared/businessNames.js'
import { IntInput } from './parts'

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: h, label: String(h).padStart(2, '0') + ':00' }))

/** The problems under one box, in words (voucherSettingsProblems()). */
function Problems({ list, testId }) {
  if (!list?.length) return null
  return list.map(p => <span key={p} className="block text-sm text-destructive mt-1" role="alert" data-testid={testId}>{p}</span>)
}

// The three gift voucher emails, designed on the Emails page for the whole
// group (shared/emails/vouchers.js).
const VOUCHER_EMAILS = [
  ['voucher.gift', 'Voucher sent as a gift'],
  ['voucher.own', 'Voucher to its holder'],
  ['voucher.receipt', 'Buyer\'s receipt for a gift'],
]

export default function SettingsTab({ data, canManage }) {
  const api = useApi()
  const { canView: canSeeEmails } = usePermission('email_templates')
  const qc = useQueryClient()
  const [enabled, setEnabled] = useState(data.enabled)
  const [s, setS] = useState(data.settings)
  useEffect(() => { setEnabled(data.enabled); setS(data.settings) }, [data])
  const set = patch => setS(v => ({ ...v, ...patch }))
  const setSite = patch => set({ site: { ...s.site, ...patch } })
  const setEmail = patch => set({ email: { ...s.email, ...patch } })

  const save = useMutation({
    mutationFn: () => api.put('/vouchers/settings', { enabled, settings: s }),
    onSuccess: res => qc.setQueryData(['vouchers', 'settings'], res),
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

  return (
    <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
      <Section title="On or off" testid="vch-settings-on">
        <div className="flex items-center gap-4">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold">Gift vouchers are on</p>
            <p className="text-sm text-muted-foreground">
              When they are off, nothing about vouchers reaches guests. Set up your designs first, then switch this on and save.
            </p>
          </div>
          <Switch checked={enabled} onChange={setEnabled} label="Gift vouchers are on" words
            testid="vch-enabled" disabled={!canManage || (noSite && !enabled)} />
        </div>
        {noSite ? (
          <Note testid="vch-no-site" className="flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[16rem]">
              Gift vouchers need your website address: guests open their voucher and their account there. The website itself
              doesn&apos;t have to be published. Set the address first, then come back to switch vouchers on.
            </span>
            <Link to="/website" className={btnCls('plain')}>Set the address</Link>
          </Note>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="vch-site">
            Your website address: <span className="font-medium text-foreground">{data.site.slug}</span>
          </p>
        )}
      </Section>

      <Section title="What a voucher says and how long it lasts" testid="vch-settings-vouchers">
        <Field label="A new design lasts" group hint={'From ' + VALIDITY_MIN + ' to ' + VALIDITY_MAX + ' months. Each design can change it. It runs from when the voucher is sold, or from the day a gift is sent if that is later.'}>
          <div className="flex items-center gap-2 text-sm">
            <IntInput value={s.validity_months} min={VALIDITY_MIN} max={VALIDITY_MAX} onChange={v => set({ validity_months: v })}
              className="w-24" aria-label="Months a new design lasts" data-testid="vch-validity" /> months
          </div>
        </Field>
        <Field label="Terms" hint="On every voucher whose design has no terms of its own.">
          <textarea value={s.terms_text} rows={4} onChange={e => set({ terms_text: e.target.value })}
            placeholder={DEFAULT_VOUCHER_TERMS} className={cn(inputCls, 'h-auto py-2')} aria-invalid={under('terms_text').length > 0} data-testid="vch-terms" />
          <Problems list={under('terms_text')} testId="vch-terms-problem" />
        </Field>
        <Field label="What the till calls vouchers" hint="On its Pay screen and on receipts.">
          <input value={s.tender_label} onChange={e => set({ tender_label: e.target.value })} className={inputCls + ' max-w-xs'}
            aria-invalid={under('tender_label').length > 0} data-testid="vch-tender" />
          <Problems list={under('tender_label')} testId="vch-tender-problem" />
        </Field>
      </Section>

      <Section title="Your website's gift voucher page" testid="vch-settings-site">
        <Field label="Page title">
          <input value={s.site.title} onChange={e => setSite({ title: e.target.value })} className={inputCls}
            aria-invalid={under('site_title').length > 0} data-testid="vch-site-title" />
          <Problems list={under('site_title')} testId="vch-site-title-problem" />
        </Field>
        <Field label="A line under it" hint="Optional, for example: Treat someone to a meal with us.">
          <textarea value={s.site.intro} rows={2} onChange={e => setSite({ intro: e.target.value })} className={cn(inputCls, 'h-auto py-2')}
            aria-invalid={under('site_intro').length > 0} data-testid="vch-site-intro" />
          <Problems list={under('site_intro')} testId="vch-site-intro-problem" />
        </Field>
        <Check checked={s.accounts} onChange={v => set({ accounts: v })} testid="vch-accounts" label="Offer guest accounts"
          hint="Guests can make one while they buy, to keep their vouchers and check what is left. It is the same account as your loyalty programme's, and works with loyalty switched off." />
        <p className="text-sm text-muted-foreground" data-testid="vch-accounts-state">
          {data.programme_on
            ? 'Loyalty is on, so guest accounts are open anyway.'
            : data.accounts_open ? 'Guest accounts are open now.' : 'Guest accounts are closed now.'}
        </p>
      </Section>

      {/* What buyers agree to (business names): the shop's first tick, with
          {brand} and {legal_name} filled in by the names rule; the newsletter
          tick is the group's sentence (Settings > Your business). */}
      <Section title="What buyers agree to" testid="vch-settings-consent">
        <div>
          <Field label="The sentence buyers tick before they pay">
            <textarea value={s.consent_text} rows={3} onChange={e => set({ consent_text: e.target.value })}
              placeholder={DEFAULT_VOUCHER_CONSENT} className={cn(inputCls, 'h-auto py-2')}
              aria-invalid={under('consent_text').length > 0} data-testid="vch-consent" />
          </Field>
          <Problems list={under('consent_text')} testId="vch-consent-problem" />
          <span className="block text-sm text-muted-foreground mt-1" data-testid="vch-consent-hint">
            Leave it empty to use the sentence shown in grey. {fillHint(values)}
          </span>
          <span className="block text-sm mt-1" data-testid="vch-consent-sees">Buyers see: {buyersSee}</span>
          <span className={'block text-xs mt-1 ' + (consentLength > VOUCHER_CONSENT_MAX ? 'text-destructive' : 'text-muted-foreground')} data-testid="vch-consent-count">
            {consentLength} of {VOUCHER_CONSENT_MAX} characters
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          A change applies to new purchases only: each sale keeps the words its buyer ticked. A buyer who has the shop open while you save is asked to read and tick again.
        </p>
        <div className="border-t pt-4 space-y-1" data-testid="vch-consent-newsletter">
          <h3 className="text-sm font-semibold">The newsletter tick, which buyers can leave empty</h3>
          <p className="text-sm">{data.names?.newsletter?.filled || ''}</p>
          <p className="text-sm text-muted-foreground">
            Your group&apos;s newsletter sentence, the one online orders show too. Change it in{' '}
            {dirty
              ? <span>Settings, Your business (save your changes here first)</span>
              : <Link to="/settings?tab=business" className="underline font-medium" data-testid="vch-consent-newsletter-link">Settings, Your business</Link>}.
          </p>
        </div>
        <p className="text-sm text-muted-foreground" data-testid="vch-consent-privacy">
          {data.privacy_url
            ? <>Under the ticks buyers see a link to your privacy page: <span className="break-all">{data.privacy_url}</span></>
            : <>Buyers see no privacy link yet: your live website has no privacy page. Make one in Website, Legal pages and cookies, then publish your website, and the shop links to it.</>}
        </p>
      </Section>

      {/* Card payments for vouchers sold on the website: the same Your Stripe
          account card as Ordering setup and Card machines (Stripe Connect, or
          the group's own Stripe account, migration 332), with its own buttons;
          the settings' Save below doesn't save it. */}
      <Section title="Card payments on your website" testid="vch-settings-stripe">
        <p className="text-sm text-muted-foreground">
          Vouchers bought on your website are paid by card to your Stripe account. Set it up here; it is the same account as online ordering and card machines use.
        </p>
        <StripeAccountCard module="vouchers" purpose="vouchers" />
      </Section>

      <Section title="Voucher emails" testid="vch-settings-email">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From name" hint="Empty: your venue's email From name, else your brand name.">
            <input value={s.email.from_name} onChange={e => setEmail({ from_name: e.target.value })} className={inputCls}
              placeholder={fromPlaceholder} aria-invalid={under('from_name').length > 0} data-testid="vch-from" />
            {fromUsing && <span className="block text-sm text-muted-foreground mt-1" data-testid="vch-from-using">{fromUsing}</span>}
            <Problems list={under('from_name')} testId="vch-from-problem" />
          </Field>
          <Field label="Replies go to" hint="Empty: the address in your venue's email settings.">
            <input type="email" inputMode="email" value={s.email.reply_to} onChange={e => setEmail({ reply_to: e.target.value })} className={inputCls}
              aria-invalid={under('reply_to').length > 0} data-testid="vch-reply" />
            <Problems list={under('reply_to')} testId="vch-reply-problem" />
          </Field>
        </div>
        <Field label="A gift sent later goes at" hint="On its send date, in the selling venue's time.">
          <Pick label="A gift sent later goes at" value={s.send_hour} onChange={v => set({ send_hour: Number(v) })} data-testid="vch-send-hour" options={HOURS} />
        </Field>
        {canSeeEmails && (
          <div className="border-t pt-4 space-y-2 text-sm" data-testid="vch-email-links">
            <p className="text-muted-foreground">
              Guests get three emails about a voucher, one design each for the whole group. Change their words and layout
              on the Emails page{dirty ? ' (save your changes here first)' : ''}:
            </p>
            {/* Leaving with changes not saved would lose them: the links wait for Save, as the Settings link above does. */}
            <div className="flex flex-wrap gap-2">
              {VOUCHER_EMAILS.map(([kind, label]) => (dirty
                ? <Btn key={kind} disabled data-testid="vch-email-link-waiting"><Mail className="w-4 h-4" /> {label}</Btn>
                : <Link key={kind} to={`/email-templates?kind=${kind}`} className={btnCls('plain')}><Mail className="w-4 h-4" /> {label}</Link>))}
            </div>
          </div>
        )}
      </Section>

      {canManage && (
        <div className="sticky -bottom-10 z-10 bg-page py-3 border-t">
          <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} disabled={problems.length > 0} testid="vch-settings-save-row"
            refused={problems.length > 0 && <span className="text-red-700" data-testid="vch-settings-problem">{problems[0].words}</span>}
            label={<span data-testid="vch-settings-save">Save settings</span>}>
            {dirty && <Btn disabled={save.isPending} onClick={() => { setEnabled(data.enabled); setS(data.settings); save.reset() }}>Undo changes</Btn>}
          </SaveRow>
        </div>
      )}
    </ReadOnlyFieldset>
  )
}
