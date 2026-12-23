// components/website-builder/pages/pageForm.jsx
//
// What the page editor (PageEditor.jsx) and All pages / All pop-ups
// (PageLists.jsx) share: one scope's pages (the group's or one venue's),
// how a page opens in the builder (PageHead), its address in the builder's
// words, the Inside choice, the search and sharing fields and the built-in
// pages' notes. The tree's rules are
// shared/pageTree.js's and every address is shared/sitePages.js's: nothing
// here works one out again.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { pagePath, locationPagePath } from '@shared/sitePages.js'
import { childPath, nestingProblem, pageTrail, parentChoices } from '@shared/pageTree.js'
import { fillHint, wordingProblems, WORDING_KEYS } from '@shared/businessNames.js'
import { cn } from '@/lib/utils'
import { Check, Field, Pick, inputCls } from '@/components/kit'
import { ImageField } from './formParts'

const NONE = []

/** A scope's name in the API's query and the query key: a location's id, or tenant. */
export const scopeOf = venueId => venueId || 'tenant'
export const pagesKey = venueId => ['website-pages', scopeOf(venueId)]

/** One scope's pages and modals (GET /website/pages: each row with parent_id and path). */
export function useScopePages(venueId, options = {}) {
  const api = useApi()
  const scope = scopeOf(venueId)
  return useQuery({
    queryKey: ['website-pages', scope],
    queryFn:  () => api.get(`/website/pages?venue_id=${scope}`),
    ...options,
  })
}

/** What a typed slug becomes: lower case letters, digits and dashes. */
export const slugInput = v => String(v || '').toLowerCase().replace(/[^a-z0-9-]/g, '-')

/** The address a title suggests: "About us" gives about-us. */
export const slugFrom = title => String(title || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')

/** How a page, All pages or the home page opens inside the builder: its name, a line under it, its tools. */
export function PageHead({ title, chips, says, saysTestid, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {/* A width of its own (basis-64), so an open Delete question wraps onto
          the next line instead of squeezing the address to nothing */}
      <div className="grow basis-64 min-w-0">
        <h2 className="text-xl font-extrabold break-words flex flex-wrap items-center gap-2">{title}{chips}</h2>
        {says && <p className="text-sm text-muted-foreground break-words" data-testid={saysTestid}>{says}</p>}
      </div>
      {children}
    </div>
  )
}

/**
 * Where a page is, for the builder to show: a page's address (pagePath(), a
 * location's through locationPagePath()), a modal's #modal/<slug>.
 */
export function addressOf(p, venueSlug) {
  if (!p) return ''
  if (p.system_key) return pagePath(p)
  if (p.kind === 'modal') return '#modal/' + p.slug
  return p.venue_id && venueSlug ? locationPagePath(venueSlug, p) : pagePath(p)
}

/** The address a page would have with this slug inside `parent` (null: the top level). */
export function addressInside(page, parent, slug, venueSlug) {
  const s = slug || 'your-slug'
  return addressOf({ ...page, kind: 'page', system_key: null, slug: s, path: childPath(parent, s) }, venueSlug)
}

/** The pages inside a page, all the way down. */
export function pagesInside(page, pages) {
  const out = []
  if (!page?.id) return out
  const list = pages || NONE
  const seen = new Set([page.id])
  const walk = id => {
    for (const p of list) {
      if (p.parent_id === id && !seen.has(p.id)) { seen.add(p.id); out.push(p); walk(p.id) }
    }
  }
  walk(page.id)
  return out
}

/** "Menus › Lunch": the titles from the top down to the page itself. */
export const trailText = (p, pages) => [...pageTrail(p, pages), p.title || p.slug].join(' \u203a ')

/**
 * Inside: the top level or a page this one may sit inside (parentChoices()),
 * each with the address it would give. `page` is the row as it would be
 * saved (a new one has no id). When no page fits, a line says why.
 */
export function InsideField({ page, pages, value, onChange, venueSlug, disabled }) {
  const list = pages || NONE
  const asPage = useMemo(() => ({ ...page, kind: 'page' }), [page])
  const choices = useMemo(() => parentChoices(asPage, list), [asPage, list])
  const byId = useMemo(() => new Map(list.map(p => [p.id, p])), [list])
  // A parent the rules no longer allow (only bad data) still shows as chosen.
  const current = value && !choices.some(c => c.page.id === value) ? byId.get(value) : null
  const why = useMemo(() => {
    if (choices.length) return null
    const others = list.filter(p => p.kind !== 'modal' && !p.system_key && p.id !== page.id)
    if (!others.length) return 'There is no other page to put it inside yet.'
    const inside = new Set(pagesInside(page, list).map(p => p.id))
    const first = others.find(p => !inside.has(p.id)) || others[0]
    const reason = nestingProblem(asPage, first.id, list)
    return 'It can only be at the top level.' + (reason ? ' ' + reason + '.' : '')
  }, [choices, list, page, asPage])
  return (
    <Field label="Inside another page" hint={why || 'Its address then starts with that page\'s.'}>
      <Pick value={value || ''} disabled={disabled} label="Inside" className="w-full" onChange={v => onChange(v || null)}>
        <option value="">Not inside another page ({addressInside(page, null, page.slug, venueSlug)})</option>
        {current && (
          <option value={current.id}>{trailText(current, list)}</option>
        )}
        {choices.map(({ page: p }) => (
          <option key={p.id} value={p.id}>
            {trailText(p, list)} ({addressInside(page, p, page.slug, venueSlug)})
          </option>
        ))}
      </Pick>
    </Field>
  )
}

/** The page's part of its address (its slug), and the whole of it as guests get it. */
export function AddressField({ page, parent, modal, slug, venueSlug, onChange }) {
  return (
    <Field label="Address" hint={modal
      ? 'Links open it with #modal/' + (slug || 'your-address') + '. It also has a page of its own at /p/' + (slug || 'your-address') + '.'
      : 'Guests find it at ' + addressInside(page, parent, slug, venueSlug)}>
      <input value={slug} aria-label="Address" autoCapitalize="none" spellCheck={false} className={inputCls} onChange={e => onChange(e.target.value)} />
    </Field>
  )
}

// ── Search and sharing ─────────────────────────────────────
//
// A page's search and sharing fields (migration 335): empty ones use the
// site's own (Website, On Google). The site draws them in head.eta.
export const PAGE_SEO_TEXT = ['meta_title', 'meta_description', 'og_image_url']
export const NO_PAGE_SEO = { meta_title: '', meta_description: '', og_image_url: '', noindex: false }
export const pageSeo = p => ({
  meta_title: p.meta_title || '', meta_description: p.meta_description || '',
  og_image_url: p.og_image_url || '', noindex: !!p.noindex,
})

// Under a legal page's HTML: what its name placeholders become (they are
// filled in each time the page is shown, decision 7 in
// docs/BUSINESS_NAMES.md), and any misspelt one, which guests would see as
// typed (the check before publishing warns about it too).
export function LegalNamesHint({ text, values }) {
  const problems = wordingProblems(text, { keys: WORDING_KEYS })
  return (
    <div className="space-y-1" data-testid="legal-names-hint">
      <p className="text-sm text-muted-foreground">{fillHint(values, WORDING_KEYS)}</p>
      {problems.map(p => (
        <p key={p} className="text-sm text-red-700" role="alert">{p + '. Guests would see it as typed.'}</p>
      ))}
    </div>
  )
}

export function PageSeoFields({ form, setForm, siteTitle }) {
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }))
  // Empty: the page's title and the website name, as head.eta writes it.
  const usedTitle = (form.title || 'the page title') + (siteTitle ? ' \u2013 ' + siteTitle : '')
  return (
    <div className="border-t pt-4 space-y-4" data-testid="page-seo">
      <div>
        <h3 className="text-base font-bold">On Google and in shared links</h3>
        <p className="text-sm text-muted-foreground">Leave one empty to use the website&apos;s own (Website, On Google).</p>
      </div>
      <Field label="Title on Google" hint={form.meta_title.trim() ? undefined : 'Now: ' + usedTitle}>
        <input value={form.meta_title} onChange={set('meta_title')} maxLength={200} placeholder={usedTitle} className={inputCls} />
      </Field>
      <Field label="Description" hint="One or two sentences on what the page is about.">
        <textarea value={form.meta_description} onChange={set('meta_description')} maxLength={500} className={cn(inputCls, 'h-auto py-2 min-h-[88px]')} />
      </Field>
      <Field group label="Picture when someone shares it" hint="Shown with a link to the page in a message or on social media.">
        <ImageField url={form.og_image_url} kind="images" scope="brand:og"
          onChange={url => setForm(f => ({ ...f, og_image_url: url || '' }))} />
      </Field>
      <Check checked={form.noindex} onChange={on => setForm(f => ({ ...f, noindex: on }))} label="Keep it off Google"
        hint="Your links still open it. Google is asked not to list it." />
    </div>
  )
}

// The built-in pages (Order online, migration 126; Loyalty, migration 214;
// Gift vouchers, migration 331): always a published standalone page at their
// own address (shared/sitePages.js), can't be deleted or put inside a page.
// Only their title and blocks change.
const BUILT_IN = {
  order: ['/order', 'Your online ordering page. Keep the Online ordering block on it and add anything you like around it. Ordering is switched on and off in Online ordering setup.'],
  loyalty: ['/loyalty', 'Where guests join your loyalty programme, sign in and see their card. Keep the Loyalty card block on it and add anything you like around it. It shows only while loyalty and its web app are switched on (Loyalty, Settings).'],
  vouchers: ['/vouchers', 'Where guests buy gift vouchers and check what is left on one. Keep the Gift voucher shop and Gift voucher balance blocks on it and add anything you like around them. It shows only while gift vouchers are switched on (Gift vouchers, Settings), even before the website is published.'],
}
export function BuiltInNote({ systemKey }) {
  const [address, text] = BUILT_IN[systemKey] || []
  if (!address) return null
  return (
    <p className="text-sm text-muted-foreground" data-testid={systemKey === 'order' ? undefined : systemKey + '-page-note'}>
      {text} Its address is always {address}, so it can&apos;t change or be deleted.
    </p>
  )
}
