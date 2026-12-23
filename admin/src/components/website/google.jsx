// Website > On Google: how the site looks in search results and when its
// address is shared, and the language it is written in.

import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useWebsiteNames } from '@/components/website-builder/siteNames'
import { ImageField } from '@/components/website-builder/pages/formParts'
import { Field, Pick, Section, inputCls } from '@/components/kit'
import { SITE_LANGUAGES, DEFAULT_SITE_LANGUAGE } from '@shared/siteConfig.js'
import { SavePart, usePart } from './parts'
import { useSite } from './siteBar'
import { siteHost } from './websiteWords'

const LANGUAGES = SITE_LANGUAGES.map(l => ({ value: l.code, label: l.name }))

export function TenantSeoSection({ tenantSite }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: names } = useWebsiteNames()
  const { dns } = useSite()
  const saved = useMemo(() => ({
    title: tenantSite.meta_title || '',
    desc: tenantSite.meta_description || '',
    picture: tenantSite.og_image_url || '',
    language: tenantSite.language || DEFAULT_SITE_LANGUAGE,
  }), [tenantSite])
  const part = usePart({
    saved,
    send: v => api.patch('/website/tenant-site', {
      meta_title: v.title || null,
      meta_description: v.desc || null,
      og_image_url: v.picture || null,
      language: v.language,
    }),
    done: () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })
  const { value: v, set } = part
  const name = names?.website?.name || ''
  return (
    <div className="space-y-4">
      <Section title="On Google" hint="Your home page. Every page can have words of its own: in the Page builder, under the page's details.">
        <Field label="Title" hint="Also the name on the browser's tab.">
          <input value={v.title} onChange={e => set({ title: e.target.value })} maxLength={200} placeholder={name} className={inputCls} />
          {!v.title && name && <span className="block text-sm text-muted-foreground mt-1" data-testid="seo-title-using">{'Using: ' + name}</span>}
        </Field>
        <Field label="Description" hint="One or two sentences: what you cook and where you are.">
          <textarea value={v.desc} onChange={e => set({ desc: e.target.value })} maxLength={500} rows={3} className={cn(inputCls, 'h-auto py-2')} />
        </Field>
        <div>
          <p className="text-sm font-medium mb-1">About how it looks</p>
          <div className="rounded-xl bg-background border px-4 py-3 max-w-xl" data-testid="google-preview">
            <p className="text-sm text-muted-foreground break-all">{siteHost(tenantSite, dns)}</p>
            <p className="text-lg text-[#1a0dab] break-words">{v.title || name}</p>
            <p className="text-sm text-muted-foreground break-words">{v.desc || 'With no description, Google picks words from the page.'}</p>
          </div>
        </div>
      </Section>
      <Section title="When someone shares your website" hint="The picture that comes with the link on WhatsApp, Facebook and in messages. Wide works best: 1200 by 630.">
        <ImageField url={v.picture} kind="images" scope="brand:og" onChange={url => set({ picture: url || '' })} />
      </Section>
      <Section title="Language">
        <Field label="Your pages are written in" hint="Screen readers, browsers and search engines read it.">
          <Pick value={v.language} onChange={x => set({ language: x })} label="Language of the site" data-testid="site-language" options={LANGUAGES} />
        </Field>
      </Section>
      <SavePart part={part} />
    </div>
  )
}
