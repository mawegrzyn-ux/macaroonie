// src/pages/Brand.jsx
//
// Brand & theme (/brand): the group's brand, used by more than the website.
// Four parts, in the address (?part=):
//   name     the brand name, tagline, logo and browser icon
//   look     the colours and fonts, with ideas and the theme maker
//   fonts    the group's own font files
//   designs  putting the brand on kiosks, menu screens and printed menus
//            (components/brand/ApplyBrand.jsx)
// The first two show the brand beside the form as it is typed. The first three
// stay in place while another part is open, so nothing typed is lost between
// them.
//
// Stored on tenant_site (/website/brand-defaults), so the website shows the
// logo, colours and fonts after it is published; the Brand name is read live
// by the one names rule (shared/businessNames.js), so it shows everywhere at
// once. Every designer's colour swatches (/api/me site_theme) and Use the
// brand button read it straight away. A venue's own look stays in Website,
// Look and layout. Changes need Website manage.

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Globe } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { PageHeader, PageLink, Tabs, ViewOnly } from '@/components/kit'
import { BrandIdentitySection, BrandThemeSection } from '@/components/website/brand'
import { brandSentence, waiting } from '@/components/website/brandWords'
import { BrandFontsCard } from '@/components/website-builder/BrandFonts'
import { useWebsiteNames } from '@/components/website-builder/siteNames'
import { ApplyBrandCard, useCanApplyBrand } from '@/components/brand/ApplyBrand'

function Brand() {
  const api = useApi()
  const perm = usePermission('website')
  const canApply = useCanApplyBrand()
  const [params, setParams] = useSearchParams()
  const { data: brand } = useQuery({ queryKey: ['brand-defaults'], queryFn: () => api.get('/website/brand-defaults') })
  const { data: names } = useWebsiteNames()
  const { data: status } = useQuery({ queryKey: ['publish-status'], queryFn: () => api.get('/website/tenant-site/publish-status') })
  // What each part holds, for the picture beside the other one.
  const [identity, setIdentity] = useState({})
  const [theme, setTheme] = useState(null)
  const [unsaved, setUnsaved] = useState({ name: false, look: false })
  const mark = key => dirty => setUnsaved(u => ({ ...u, [key]: dirty }))

  const tabs = [
    { key: 'name', label: 'Name and logo', count: unsaved.name ? 'not saved' : null },
    { key: 'look', label: 'Colours and fonts', count: unsaved.look ? 'not saved' : null },
    { key: 'fonts', label: 'Your own fonts' },
    ...(canApply ? [{ key: 'designs', label: 'Other designs' }] : []),
  ]
  const part = tabs.some(t => t.key === params.get('part')) ? params.get('part') : 'name'
  const show = key => setParams(p => { const n = new URLSearchParams(p); if (key === 'name') n.delete('part'); else n.set('part', key); return n }, { replace: true })

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="brand-page">
      <PageHeader title="Brand & theme" says={brandSentence({ name: names?.brand?.name, brand, status })}>
        <ViewOnly perm={perm} />
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-6xl space-y-4">
          <Tabs value={part} tabs={tabs} onChange={show} label="Parts of the brand" testid="brand-tabs" />
          {perm.canManage && waiting(status) && (
            <PageLink to="/website" icon={Globe} title="The website still shows what you last published" label="Go to Publish" testId="brand-publish-note">
              A new name is on it at once. A new logo, colours or fonts show when you publish.
            </PageLink>
          )}
          <ReadOnlyFieldset disabled={!perm.canManage} className={part === 'name' || part === 'look' ? undefined : 'hidden'}>
            <div hidden={part !== 'name'}><BrandIdentitySection part="brand" beside={{ theme }} onDraft={setIdentity} onDirty={mark('name')} /></div>
            <div hidden={part !== 'look'}><BrandThemeSection fonts={false} beside={identity} onDraft={setTheme} onDirty={mark('look')} /></div>
          </ReadOnlyFieldset>
          <div hidden={part !== 'fonts'} className="max-w-4xl"><BrandFontsCard /></div>
          {part === 'designs' && <div className="max-w-4xl"><ApplyBrandCard unsaved={unsaved.look} /></div>}
        </div>
      </div>
    </div>
  )
}

export default inRole('website', 'Brand & theme', Brand)
