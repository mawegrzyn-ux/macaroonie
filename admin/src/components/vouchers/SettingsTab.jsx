// src/components/vouchers/SettingsTab.jsx
//
// The Gift vouchers page's Settings tab (gift vouchers step V1): Vouchers on
// or off (on needs the website address, D29), guest accounts, a new
// design's validity, the terms, the till's word for the tender, the
// website's words and the email sender. One Save sends the whole settings
// (PUT /api/vouchers/settings). A reply address that isn't one is shown as a
// problem under its box and stops Save (voucherSettingsProblems(), the rule
// the API refuses it by). onDirty tells the page about changes not saved, so
// its tab buttons ask before leaving. Card payments on your website is the
// ordering area's Your Stripe account card (StripeAccountCard, public), with
// its own buttons, so a group that sells only vouchers never opens Ordering
// setup (the Stripe routes take Gift vouchers Manage too, migration 332).

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Settings2, Users, Globe, Mail, Loader2, CircleCheck, Ticket, CreditCard } from 'lucide-react'
import { useApi } from '@/lib/api'
import StripeAccountCard from '@/components/orders/StripeAccountCard'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Field, ErrorNote, inputCls } from '@/components/staff/shared'
import { DEFAULT_VOUCHER_TERMS, VALIDITY_MIN, VALIDITY_MAX, voucherSettingsProblems } from '@shared/vouchers.js'
import { Card, Switch, Check, IntInput, Note, primaryBtn, textareaCls } from './parts'

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const hourText = h => String(h).padStart(2, '0') + ':00'

export default function SettingsTab({ data, canManage, onDirty }) {
  const api = useApi()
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
            <input value={s.tender_label} maxLength={30} onChange={e => set({ tender_label: e.target.value })} className={inputCls} data-testid="vch-tender" />
          </Field>
        </div>
        <Field label="Terms" hint="Shown on every voucher whose design has no terms of its own.">
          <textarea value={s.terms_text} maxLength={2000} rows={4} onChange={e => set({ terms_text: e.target.value })}
            placeholder={DEFAULT_VOUCHER_TERMS} className={textareaCls} data-testid="vch-terms" />
        </Field>
      </Card>

      <Card title="Website" icon={Globe} testId="vch-settings-site">
        <Field label="Page title">
          <input value={s.site.title} maxLength={80} onChange={e => setSite({ title: e.target.value })} className={inputCls} data-testid="vch-site-title" />
        </Field>
        <Field label="A line under it" hint="Optional, for example: Treat someone to a meal with us.">
          <textarea value={s.site.intro} maxLength={500} rows={2} onChange={e => setSite({ intro: e.target.value })} className={textareaCls} data-testid="vch-site-intro" />
        </Field>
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
          <Field label="From name" hint="Empty: your brand name.">
            <input value={s.email.from_name} maxLength={80} onChange={e => setEmail({ from_name: e.target.value })} className={inputCls} data-testid="vch-from" />
          </Field>
          <Field label="Replies go to" hint="Optional. Empty: your venue's email settings.">
            <input type="email" inputMode="email" value={s.email.reply_to} maxLength={200} onChange={e => setEmail({ reply_to: e.target.value })} className={inputCls}
              aria-invalid={problems.length > 0} data-testid="vch-reply" />
            {problems.length > 0 && <span className="block text-xs text-amber-800 mt-1" data-testid="vch-reply-problem">{problems[0]}</span>}
          </Field>
        </div>
        <Field label="A gift sent later goes at" hint="On its send date, in the selling venue's time.">
          <select value={s.send_hour} onChange={e => set({ send_hour: Number(e.target.value) })}
            className="h-12 rounded-lg border bg-background px-3 text-sm touch-manipulation" data-testid="vch-send-hour">
            {HOURS.map(h => <option key={h} value={h}>{hourText(h)}</option>)}
          </select>
        </Field>
      </Card>

      {canManage && (
        <div className="sticky bottom-0 bg-page/95 py-3 flex flex-wrap items-center gap-3 border-t">
          <button type="button" className={primaryBtn} onClick={() => save.mutate()} disabled={save.isPending || !dirty || problems.length > 0} data-testid="vch-settings-save">
            {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save settings
          </button>
          {saved && !dirty && <span className="text-sm text-emerald-700 inline-flex items-center gap-1" data-testid="vch-settings-saved"><CircleCheck className="w-4 h-4" /> Saved</span>}
          {dirty && <span className="text-xs text-muted-foreground">Changes not saved yet</span>}
          {problems.length > 0 && <span className="text-xs text-amber-800" data-testid="vch-settings-problem">{problems[0]}</span>}
          <div className="w-full"><ErrorNote error={save.error} /></div>
        </div>
      )}
    </ReadOnlyFieldset>
  )
}
