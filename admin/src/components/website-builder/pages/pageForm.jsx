// components/website-builder/pages/pageForm.jsx
//
// What the page editor (PageEditor.jsx) and All pages / All modals
// (PageLists.jsx) share: one scope's pages (the group's or one location's),
// a page's address in the builder's words, the Inside choice, the search and
// sharing fields and the built-in pages' notes. The tree's rules are
// shared/pageTree.js's and every address is shared/sitePages.js's: nothing
// here works one out again.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { pagePath, locationPagePath } from '@shared/sitePages.js'
import { childPath, nestingProblem, pageTrail, parentChoices } from '@shared/pageTree.js'
import { fillHint, wordingProblems, WORDING_KEYS } from '@shared/businessNames.js'
import { FormRow, TextInput, TextArea, ImageField } from './formParts'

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
    <FormRow label="Inside"
      hint="The page it sits inside: its address starts with that page's.">
      <select value={value || ''} disabled={disabled} aria-label="Inside"
        onChange={e => onChange(e.target.value || null)}
        className="w-full border rounded-md px-3 py-2 text-sm bg-background min-h-[48px] touch-manipulation disabled:opacity-50">
        <option value="">Top level ({addressInside(page, null, page.slug, venueSlug)})</option>
        {current && (
          <option value={current.id}>{trailText(current, list)}</option>
        )}
        {choices.map(({ page: p }) => (
          <option key={p.id} value={p.id}>
            {trailText(p, list)} ({addressInside(page, p, page.slug, venueSlug)})
          </option>
        ))}
      </select>
      {why && <p className="text-xs text-muted-foreground mt-1">{why}</p>}
    </FormRow>
  )
}

// ── Search and sharing ─────────────────────────────────────
//
// A page's search and sharing fields (migration 335): empty ones use the
// site's own (SEO). The site draws them in head.eta.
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
    <div className="mt-1 space-y-1" data-testid="legal-names-hint">
      <p className="text-xs text-muted-foreground">{fillHint(values, WORDING_KEYS)}</p>
      {problems.map(p => (
        <p key={p} className="text-xs text-amber-700" role="alert">{p + '. Guests would see it as typed.'}</p>
      ))}
    </div>
  )
}

export function PageSeoFields({ form, setForm, siteTitle }) {
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }))
  // Empty: the page's title and the website name, as head.eta writes it.
  const usedTitle = (form.title || 'the page title') + (siteTitle ? ' \u2013 ' + siteTitle : '')
  return (
    <div className="rounded-lg border p-3 space-y-3" data-testid="page-seo">
      <div>
        <p className="text-sm font-medium">Search and sharing</p>
        <p className="text-xs text-muted-foreground">
          What search results and link previews show for this page. Leave a field empty to use your site's own (Website, SEO).
        </p>
      </div>
      <FormRow label="Title in search results"
        hint={form.meta_title.trim() ? 'Used as you type it.' : 'Using: ' + usedTitle}>
        <TextInput value={form.meta_title} onChange={set('meta_title')} maxLength={200} aria-label="Title in search results"
          placeholder={usedTitle} />
      </FormRow>
      <FormRow label="Description" hint="One or two sentences on what the page is about.">
        <TextArea value={form.meta_description} onChange={set('meta_description')} maxLength={500} aria-label="Description in search results" />
      </FormRow>
      <FormRow label="Picture for link previews" hint="Shown when the page is shared on social media or in a message.">
        <ImageField url={form.og_image_url} kind="images" scope="brand:og"
          onChange={url => setForm(f => ({ ...f, og_image_url: url || '' }))} />
      </FormRow>
      <label className="flex items-start gap-3 min-h-[48px] py-2 cursor-pointer touch-manipulation">
        <input type="checkbox" className="mt-1 w-5 h-5 shrink-0" checked={form.noindex}
          onChange={e => setForm(f => ({ ...f, noindex: e.target.checked }))} />
        <span className="text-sm">
          Hide from search engines
          <span className="block text-xs text-muted-foreground">
            The page still opens from your links, but search engines are asked not to list it, and it is left out of your sitemap.
          </span>
        </span>
      </label>
    </div>
  )
}

// The built-in pages (Order online, migration 126; Loyalty, migration 214;
// Gift vouchers, migration 331): always a published standalone page at their
// own address (shared/sitePages.js), can't be deleted or put inside a page.
// Only their title and blocks change.
export function BuiltInNote({ systemKey }) {
  if (systemKey === 'order') {
    return (
      <p className="text-sm text-muted-foreground">
        Your online ordering page. It always lives at <span className="font-mono">/order</span> (and
        <span className="font-mono"> /locations/&lt;location&gt;/order</span> for one location). Keep the
        Online ordering block on it; add anything you like around it. Switch ordering on or off in
        Online orders, Setup.
      </p>
    )
  }
  if (systemKey === 'loyalty') {
    return (
      <p className="text-sm text-muted-foreground" data-testid="loyalty-page-note">
        Your loyalty page, where guests join, sign in and see their card. It always lives at
        <span className="font-mono"> /loyalty</span>, the address on receipts, kiosks and wallet cards. Keep
        the Loyalty card block on it; add anything you like around it. It shows only while loyalty and its
        web app are switched on (Loyalty, Programme).
      </p>
    )
  }
  if (systemKey === 'vouchers') {
    return (
      <p className="text-sm text-muted-foreground" data-testid="vouchers-page-note">
        Your gift vouchers page, where guests buy gift vouchers and check what is left on one. It always
        lives at <span className="font-mono"> /vouchers</span>, and works even before your website is published.
        Keep the Gift voucher shop and Gift voucher balance blocks on it; add anything you like around them. It
        shows only while gift vouchers are switched on (Gift vouchers, Settings).
      </p>
    )
  }
  return null
}
