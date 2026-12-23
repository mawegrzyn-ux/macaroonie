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

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { ErrorNote, Field, Note, SaveRow, inputCls } from '@/components/kit'
import {
  businessNames, usingLine, fillHint, wordingProblems, DEFAULT_NEWSLETTER, NEWSLETTER_MAX,
} from '@shared/businessNames.js'

const FIELDS = ['legal_name', 'privacy_email', 'company_number', 'registered_office', 'newsletter_text']
const EMPTY = Object.fromEntries(FIELDS.map(f => [f, '']))
const formOf = details => Object.fromEntries(FIELDS.map(f => [f, details?.[f] ?? '']))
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
  // A newer copy (a save's reply, another tab's) fills a box only where it
  // still holds `was`: what is typed meanwhile stays.
  const base = useRef(EMPTY)
  const take = (details, was) => {
    const next = formOf(details)
    base.current = next
    setForm(f => Object.fromEntries(FIELDS.map(k => [k, f[k] === was[k] ? next[k] : f[k]])))
  }
  useEffect(() => { if (data) take(data.details, base.current) }, [data])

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
    mutationFn: sent => api.put('/business-details', sent),
    onSuccess: async (r, sent) => {
      // A read sent before the save (a person switch on a shared device
      // re-reads every query) must not land after it and put the old details
      // back (core.md, 29 Nov 2026).
      await qc.cancelQueries({ queryKey: ['business-details'] })
      qc.setQueryData(['business-details'], r)
      take(r.details, sent)
      setShown(null); setEmailError(null)
    },
    onError: e => {
      if (e?.body?.code === 'newsletter_text') setShown(e.body.problems?.length ? e.body.problems : [e.body.error])
      else if (e?.body?.code === 'privacy_email') setEmailError(e.body.error)
    },
  })

  if (!canView) return null
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const saved = formOf(data?.details)
  const dirty = !!data && FIELDS.some(f => form[f] !== saved[f])
  const onSave = () => { if (problems.length) setShown(problems); else save.mutate(form) }
  const legalUsing = usingLine(names.legal, 'legal')
  const underNews = shown ?? []
  const newsLength = form.newsletter_text.trim().length

  return (
    <div className="space-y-5" data-testid="business-details">
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      <ErrorNote error={error} />
      {data && (
        <ReadOnlyFieldset disabled={!canManage} className="space-y-5">
          <Field label="Legal business name"
            hint={'The company that looks after your guests\' details. For example: ' + (names.brand.name || 'One Thai') + ' Restaurants Ltd.'}>
            <input className={inputCls} value={form.legal_name} maxLength={200} placeholder={names.brand.name}
              onChange={e => set({ legal_name: e.target.value })} data-testid="business-legal-name" />
          </Field>
          {legalUsing && <p className="text-sm text-muted-foreground -mt-3" data-testid="business-legal-using">{legalUsing}</p>}

          <Field label="Email for questions about privacy" hint="Your Privacy, Terms and Cookies pages give it." error={emailError && <span data-testid="business-email-error">{emailError}</span>}>
            <input className={inputCls} type="email" inputMode="email" autoComplete="email" value={form.privacy_email} maxLength={254}
              placeholder="privacy@example.com" onChange={e => { set({ privacy_email: e.target.value }); setEmailError(null) }}
              data-testid="business-privacy-email" />
          </Field>
          {!form.privacy_email.trim() && <Note testid="business-email-missing">Your Privacy page has no address to write to. Add one.</Note>}

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Company number" hint="If you have one. For the foot of your website and its Privacy and Terms pages.">
              <input className={inputCls} value={form.company_number} maxLength={40}
                onChange={e => set({ company_number: e.target.value })} data-testid="business-company-number" />
            </Field>
            <Field label="Registered office" hint="The company's registered address.">
              <textarea className={cn(inputCls, 'h-auto min-h-[72px] py-2')} rows={2} value={form.registered_office} maxLength={400}
                onChange={e => set({ registered_office: e.target.value })} data-testid="business-registered-office" />
            </Field>
          </div>

          <Field label="The newsletter tick box" hint={'What it says beside the box. Empty: the sentence shown in grey. ' + fillHint(names.values)}>
            <textarea className={cn(inputCls, 'h-auto min-h-[96px] py-2')} rows={3} value={form.newsletter_text} placeholder={DEFAULT_NEWSLETTER}
              onChange={e => { set({ newsletter_text: e.target.value }); setShown(null) }} data-testid="business-newsletter" />
          </Field>
          <div className="-mt-3 space-y-1 text-sm">
            <p data-testid="business-newsletter-sees">Guests see: {names.newsletter.filled}</p>
            {newsLength > NEWSLETTER_MAX * 0.8 && <p className={newsLength > NEWSLETTER_MAX ? 'text-red-700' : 'text-muted-foreground'}>{newsLength} of {NEWSLETTER_MAX} characters</p>}
            {underNews.map(p => <p key={p} className="text-red-700" data-testid="business-newsletter-problem">{p}</p>)}
          </div>

          {canManage && <SaveRow dirty={dirty} mutation={save} onSave={onSave} testid="business-save" />}
        </ReadOnlyFieldset>
      )}
    </div>
  )
}
