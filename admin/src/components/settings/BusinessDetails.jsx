// src/components/settings/BusinessDetails.jsx
//
// Settings > Your business (migration 337, docs/BUSINESS_NAMES.md): the
// group's Legal business name, privacy contact email, company number,
// registered office and newsletter sentence, saved with their own Save
// (PUT /api/business-details, the whole card). The names are worked out as
// the person types by the one rule, shared/businessNames.js: an empty Legal
// business name shows the name it uses ("Using your brand name: ..."), and
// the newsletter box shows its default as grey text, what {brand} and
// {legal_name} become, what guests see, and its problems under it before
// Save. Settings module: View reads, Manage saves.

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import {
  businessNames, usingLine, fillHint, wordingProblems, DEFAULT_NEWSLETTER, NEWSLETTER_MAX,
} from '@shared/businessNames.js'

const FIELDS = ['legal_name', 'privacy_email', 'company_number', 'registered_office', 'newsletter_text']
const EMPTY = Object.fromEntries(FIELDS.map(f => [f, '']))
const formOf = details => Object.fromEntries(FIELDS.map(f => [f, details?.[f] ?? '']))
const box = 'mt-1 w-full min-h-[48px] rounded-lg border bg-background px-3 py-2 text-sm touch-manipulation placeholder:text-muted-foreground/70'

function Field({ label, hint, children, below }) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      {hint && <span className="block text-xs text-muted-foreground mt-0.5">{hint}</span>}
      {children}
      {below}
    </label>
  )
}

export default function BusinessDetails() {
  const api = useApi()
  const qc = useQueryClient()
  const { canView, canManage } = usePermission('settings')
  const { data, isLoading, error } = useQuery({
    queryKey: ['business-details'],
    queryFn: () => api.get('/business-details'),
    enabled: canView,
  })
  const [form, setForm] = useState(EMPTY)
  const [shown, setShown] = useState(null)          // problems under the newsletter box, after a Save
  const [emailError, setEmailError] = useState(null)
  const [message, setMessage] = useState(null)
  useEffect(() => { if (data) setForm(formOf(data.details)) }, [data])

  // The names as the card stands, from what is typed (the same rule the server uses).
  const names = useMemo(() => businessNames({
    account_name: data?.inputs?.account_name,
    brand_name: data?.inputs?.brand_name,
    legal_name: form.legal_name,
    newsletter_text: form.newsletter_text,
  }), [data, form.legal_name, form.newsletter_text])
  const problems = useMemo(() => wordingProblems(form.newsletter_text, { max: NEWSLETTER_MAX, what: 'The newsletter sentence' }),
    [form.newsletter_text])

  const save = useMutation({
    mutationFn: () => api.put('/business-details', form),
    onSuccess: async r => {
      // A read sent before the save (a person switch on a shared device
      // re-reads every query) must not land after it and put the old details
      // back (core.md, 29 Nov 2026).
      await qc.cancelQueries({ queryKey: ['business-details'] })
      qc.setQueryData(['business-details'], r)
      setForm(formOf(r.details))
      setShown(null); setEmailError(null)
      setMessage('Saved.')
    },
    onError: e => {
      setMessage(null)
      if (e?.body?.code === 'newsletter_text') setShown(e.body.problems?.length ? e.body.problems : [e.body.error])
      else if (e?.body?.code === 'privacy_email') setEmailError(e.body.error)
      else setMessage(e?.body?.error || e?.message || 'It could not be saved. Try again.')
    },
  })

  if (!canView) return null
  const set = patch => { setForm(f => ({ ...f, ...patch })); setMessage(null) }
  const onSave = () => {
    if (problems.length) { setShown(problems); setMessage(null); return }
    save.mutate()
  }
  const legalUsing = usingLine(names.legal, 'legal')
  const underNews = shown ?? []
  const newsLength = form.newsletter_text.trim().length

  return (
    <div className="bg-background border rounded-xl overflow-hidden" data-testid="business-details">
      <div className="px-5 py-3 section-head">
        <h2 className="text-sm font-semibold">Your business</h2>
      </div>
      <div className="p-5 space-y-5">
        <p className="text-xs text-muted-foreground">
          The company behind your brand, for the wording guests agree to and your Privacy page.
          Your brand name is set on Brand &amp; theme.
        </p>
        {!canManage && <ReadOnlyNotice what="your business details" />}
        {isLoading && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading</p>}
        {error && <p className="text-sm text-destructive">{error?.body?.error || 'Your business details could not be loaded.'}</p>}
        {data && (
          <ReadOnlyFieldset disabled={!canManage} className="space-y-5">
            <Field label="Legal business name"
              hint={'The company that looks after your guests\' details, used in consent and privacy wording. For example: '
                + (names.brand.name || 'One Thai') + ' Restaurants Ltd.'}
              below={legalUsing && <span className="block text-xs text-muted-foreground mt-1" data-testid="business-legal-using">{legalUsing}</span>}>
              <input className={box} value={form.legal_name} maxLength={200} placeholder={names.brand.name}
                onChange={e => set({ legal_name: e.target.value })} data-testid="business-legal-name" />
            </Field>

            <Field label="Privacy contact email"
              hint="The address your Privacy, Terms and Cookies pages give for questions and data requests."
              below={<>
                {emailError && <span className="block text-xs text-destructive mt-1" data-testid="business-email-error">{emailError}</span>}
                {!form.privacy_email.trim() && (
                  <span className="flex items-center gap-1.5 text-xs text-amber-700 mt-1" data-testid="business-email-missing">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />Your Privacy page has no address to write to. Add one.
                  </span>
                )}
              </>}>
              <input className={box} type="email" inputMode="email" autoComplete="email" value={form.privacy_email} maxLength={254}
                placeholder="privacy@example.com" onChange={e => { set({ privacy_email: e.target.value }); setEmailError(null) }}
                data-testid="business-privacy-email" />
            </Field>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Company number" hint="Optional. For your Privacy and Terms pages and the footer.">
                <input className={box} value={form.company_number} maxLength={40}
                  onChange={e => set({ company_number: e.target.value })} data-testid="business-company-number" />
              </Field>
              <Field label="Registered office" hint="Optional. The company's registered address.">
                <textarea className={cn(box, 'min-h-[72px]')} rows={2} value={form.registered_office} maxLength={400}
                  onChange={e => set({ registered_office: e.target.value })} data-testid="business-registered-office" />
              </Field>
            </div>

            <Field label="Newsletter sentence"
              hint={'The tick box guests see to get your newsletter. Leave it empty to use the sentence shown in grey. '
                + fillHint(names.values)}
              below={<>
                <span className="block text-xs text-muted-foreground mt-1" data-testid="business-newsletter-sees">
                  Guests see: {names.newsletter.filled}
                </span>
                <span className={cn('block text-xs mt-1', newsLength > NEWSLETTER_MAX ? 'text-destructive' : 'text-muted-foreground')}>
                  {newsLength} of {NEWSLETTER_MAX} characters
                </span>
                {underNews.map(p => (
                  <span key={p} className="block text-xs text-destructive mt-1" data-testid="business-newsletter-problem">{p}</span>
                ))}
              </>}>
              <textarea className={cn(box, 'min-h-[96px]')} rows={3} value={form.newsletter_text} placeholder={DEFAULT_NEWSLETTER}
                onChange={e => { set({ newsletter_text: e.target.value }); setShown(null) }} data-testid="business-newsletter" />
            </Field>

            {canManage && (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={onSave} disabled={save.isPending} data-testid="business-save"
                  className="min-h-[48px] px-5 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50 inline-flex items-center gap-2">
                  {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}Save
                </button>
                {message && <span className="text-sm text-muted-foreground" data-testid="business-message">{message}</span>}
              </div>
            )}
          </ReadOnlyFieldset>
        )}
      </div>
    </div>
  )
}
