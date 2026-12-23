// Website > Social pages: the group's own Instagram, Facebook and the rest,
// for the footer and the Contact block. A venue with a page of its own has it
// under Contact (contact.jsx), in the same boxes.

import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Field, Section, inputCls } from '@/components/kit'
import { SavePart, usePart } from './parts'
import { SOCIAL_PLATFORMS, socialProblem } from './partsWords'

/** The boxes for the social pages, a venue's or the group's. */
export function SocialBoxes({ links, onChange }) {
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      {SOCIAL_PLATFORMS.map(p => (
        <Field key={p.key} label={p.label}>
          <input inputMode="url" autoCapitalize="none" value={links?.[p.key] || ''} placeholder={p.placeholder}
            onChange={e => onChange({ ...links, [p.key]: e.target.value })} className={inputCls} />
        </Field>
      ))}
    </div>
  )
}

export function TenantSocialSection({ tenantSite }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = useMemo(() => ({ social_links: tenantSite.social_links ?? {} }), [tenantSite])
  const part = usePart({
    saved,
    send: v => api.patch('/website/brand-defaults', v),
    done: () => { for (const key of ['tenant-site', 'brand-defaults']) qc.invalidateQueries({ queryKey: [key] }) },
  })
  const { value: v, set } = part
  return (
    <div className="space-y-4">
      <Section title="Social pages" hint="For every venue, in the footer and wherever a page has the Contact block. A venue with a page of its own has it under Contact, and that one is used there.">
        <SocialBoxes links={v.social_links} onChange={social_links => set({ social_links })} />
      </Section>
      <SavePart part={part} refused={socialProblem(v.social_links)} />
    </div>
  )
}
