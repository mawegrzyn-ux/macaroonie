// Website > Legal pages and cookies: the terms, privacy and cookies pages,
// made from our wording and then the group's own, and the cookie notice.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useWebsiteNames } from '@/components/website-builder/siteNames'
import { Ask, Btn, Chip, ErrorNote, Field, Note, Section, inputCls } from '@/components/kit'
import { pagePath, isLegalPage, LEGAL_SLUGS } from '@shared/sitePages.js'
import { usingLine } from '@shared/businessNames.js'
import { OfficeLink, OnOff, SavePart, usePart } from './parts'
import { makePagesWords } from './partsWords'

const COOKIE_WORDS = 'We use cookies to make this site work and to understand how visitors use it. Read our cookies policy to learn more.'

function LegalPages() {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('website')
  const { data: pages = [], isLoading, error } = useQuery({
    queryKey: ['website-pages', 'tenant'],
    queryFn: () => api.get('/website/pages?venue_id=tenant'),
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['website-pages', 'tenant'] })
  const make = useMutation({ mutationFn: () => api.post('/website/legal-pages', {}), onSuccess: refresh })
  // "Make fresh copies": the three pages from our wording again, their
  // blocks cleared (decision 7 in docs/BUSINESS_NAMES.md). Asked first.
  const [asking, setAsking] = useState(false)
  const fresh = useMutation({
    mutationFn: () => api.post('/website/legal-pages', { fresh: true }),
    onSuccess: () => { setAsking(false); refresh() },
  })
  // The names the legal pages fill in when they are shown (the one rule).
  const { data: names = null } = useWebsiteNames(null)
  const using = names ? usingLine(names.legal, 'legal') : null
  const legal = pages.filter(isLegalPage)
  const missing = LEGAL_SLUGS.filter(s => !pages.some(p => p.slug === s))
  const made = pages.some(p => !p.venue_id && LEGAL_SLUGS.includes(p.slug))
  const makeWords = isLoading || error ? null : makePagesWords(missing, LEGAL_SLUGS.length)
  return (
    <Section title="Terms, privacy and cookies" hint="The pages the law expects on a website. Make them here from our wording, then change them to yours. Have the wording checked: it is a start, not legal advice."
      actions={canManage && makeWords && <Btn busy={make.isPending} onClick={() => make.mutate()} data-testid="legal-make">{makeWords}</Btn>}>
      <ErrorNote error={error || make.error} />
      {!isLoading && !error && legal.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
      {legal.length > 0 && (
        <div className="rounded-xl bg-background divide-y">
          {legal.map(p => (
            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 min-h-[64px]">
              <div className="flex-1 basis-48 min-w-0">
                <p className="text-sm font-semibold break-words">{p.title}</p>
                <p className="text-sm text-muted-foreground break-all">{pagePath(p)}</p>
              </div>
              {!p.is_published && <Chip>Hidden</Chip>}
              <OfficeLink to={'/website/builder?section=tenant-p:' + p.id}>Open</OfficeLink>
            </div>
          ))}
        </div>
      )}
      {names && (
        <div className="space-y-1 text-sm" data-testid="legal-names">
          <p><span className="text-muted-foreground">Legal name on these pages: </span><strong>{names.legal.name}</strong></p>
          {using && <p className="text-muted-foreground">{using}. If your company has a name of its own, add it in Settings, under Your business.</p>}
          <p className="text-muted-foreground">A new name shows on them by itself.</p>
          {!names.details?.privacy_email && (
            <Note className="flex flex-wrap items-center gap-3" testid="legal-no-email">
              <span className="flex-1 basis-64">Your Privacy page has no address to write to. Add a privacy contact email in Settings, under Your business, then make fresh copies.</span>
              <OfficeLink to="/settings?tab=business">Settings, Your business</OfficeLink>
            </Note>
          )}
        </div>
      )}
      {canManage && made && (
        <div className="space-y-3 pt-1" data-testid="legal-fresh">
          {asking ? (
            <Ask title="Make Terms, Privacy and Cookies again?" text="What you changed on these three pages is lost, and any blocks they were built with. The new ones go live when you next publish."
              yes="Yes, make fresh copies" no="Keep my pages" busy={fresh.isPending} error={fresh.error}
              onYes={() => fresh.mutate()} onNo={() => setAsking(false)} testid="legal-fresh-ask" />
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Btn onClick={() => { fresh.reset(); setAsking(true) }} data-testid="legal-fresh-start">Make fresh copies</Btn>
              <span className="flex-1 basis-64 text-sm text-muted-foreground">
                {fresh.isSuccess ? 'Fresh copies made. Publish to put them live.' : 'After a new contact email, company number or registered office, or to start again from our latest wording.'}
              </span>
            </div>
          )}
        </div>
      )}
    </Section>
  )
}

export function TenantLegalSection({ tenantSite }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = useMemo(() => ({
    on: !!tenantSite.cookies_banner_enabled,
    text: tenantSite.cookies_banner_text || COOKIE_WORDS,
    accept: tenantSite.cookies_banner_accept_text || 'Accept',
    // Kept empty with the notice on: only the yes button, as guests see it.
    decline: tenantSite.cookies_banner_decline_text ?? (tenantSite.cookies_banner_enabled ? '' : 'Decline'),
  }), [tenantSite])
  const part = usePart({
    saved,
    send: v => api.patch('/website/tenant-site', {
      cookies_banner_enabled: v.on,
      cookies_banner_text: v.text || null,
      cookies_banner_accept_text: v.accept || 'Accept',
      cookies_banner_decline_text: v.decline || null,
    }),
    done: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })
  const { value: v, set } = part
  return (
    <div className="space-y-4">
      <LegalPages />
      <Section title="Cookie notice">
        <OnOff title="Ask visitors about cookies" hint="At the foot of the page until they answer, then not again. Switch it on if you count visits or use Meta adverts. It links to your Cookies page."
          checked={v.on} onChange={on => set({ on })} />
        {v.on && (
          <>
            <Field label="What it says">
              <textarea value={v.text} onChange={e => set({ text: e.target.value })} maxLength={500} rows={3} className={cn(inputCls, 'h-auto py-2')} />
            </Field>
            <div className="flex flex-wrap gap-4">
              <Field label="The button for yes" className="flex-1 min-w-[12rem]">
                <input value={v.accept} onChange={e => set({ accept: e.target.value })} maxLength={40} placeholder="Accept" className={inputCls} />
              </Field>
              <Field label="The button for no" hint="Empty: only the yes button shows." className="flex-1 min-w-[12rem]">
                <input value={v.decline} onChange={e => set({ decline: e.target.value })} maxLength={40} className={inputCls} />
              </Field>
            </div>
          </>
        )}
      </Section>
      <SavePart part={part} />
    </div>
  )
}
