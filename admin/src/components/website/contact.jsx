// Website > Contact: a venue's phone, email and social pages.

import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { Field, Section, inputCls } from '@/components/kit'
import { OnPages, SavePart, usePart } from './parts'
import { SocialBoxes } from './visitors'
import { SOCIAL_PLATFORMS, socialProblem } from './partsWords'

export function ContactSection({ config }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = useMemo(() => ({
    phone: config.phone ?? '',
    email: config.email ?? '',
    socials: Object.fromEntries(SOCIAL_PLATFORMS.map(p => [p.key, config.social_links?.[p.key] ?? ''])),
  }), [config])
  const part = usePart({
    id: config.venue_id,
    saved,
    send: (v, venue_id) => api.patch('/website/config', {
      venue_id,
      phone: v.phone.trim() || null,
      email: v.email.trim() || null,
      social_links: Object.fromEntries(Object.entries(v.socials).filter(([, link]) => link.trim())),
    }),
    done: cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })
  const { value: v, set } = part
  const email = v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim()) ? "That email address isn't complete." : null
  return (
    <div className="space-y-4">
      <Section title="Contact">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Phone">
            <input type="tel" inputMode="tel" value={v.phone} onChange={e => set({ phone: e.target.value })} maxLength={50} className={inputCls} />
          </Field>
          <Field label="Email">
            <input type="email" autoCapitalize="none" value={v.email} onChange={e => set({ email: e.target.value })} className={inputCls} />
          </Field>
        </div>
      </Section>
      <Section title="This venue's social pages" hint="Only if it has pages of its own. For an empty one, your group's is used, from Visitor numbers.">
        <SocialBoxes links={v.socials} onChange={socials => set({ socials })} />
      </Section>
      <OnPages>Guests see these wherever a page has the Contact block. The Find us block shows the phone and email too.</OnPages>
      <SavePart part={part} refused={email || socialProblem(v.socials)} />
    </div>
  )
}
