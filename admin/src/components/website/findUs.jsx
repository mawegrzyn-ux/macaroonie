// Website > Find us: the venue's address and its map.

import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Field, Note, Section, inputCls } from '@/components/kit'
import { mapsEmbedSrc } from '@shared/placeBlocks.js'
import { OnPages, SavePart, usePart } from './parts'
import { mapProblem, spotProblem } from './partsWords'

const TEXT = ['address_line1', 'address_line2', 'city', 'postcode', 'country', 'google_maps_embed_url']
const number = v => (String(v ?? '').trim() === '' ? null : Number(v))
// Kept to seven places and read back as text: 51.8113000 is 51.8113.
const plain = v => (v === null || v === undefined ? '' : String(Number(v)))

export function FindUsSection({ config }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = useMemo(() => ({
    ...Object.fromEntries(TEXT.map(k => [k, config[k] ?? ''])),
    latitude: plain(config.latitude),
    longitude: plain(config.longitude),
  }), [config])
  const [spotOpen, setSpotOpen] = useState(false)
  const part = usePart({
    id: config.venue_id,
    saved,
    send: (v, id) => api.patch('/website/config?venue_id=' + id, {
      ...Object.fromEntries(TEXT.map(k => [k, v[k] || null])),
      google_maps_embed_url: mapsEmbedSrc(v.google_maps_embed_url) || v.google_maps_embed_url || null,
      latitude: number(v.latitude),
      longitude: number(v.longitude),
    }),
    done: cfg => qc.setQueryData(['website-config', cfg.venue_id], cfg),
  })
  const { value: v, set } = part
  const box = (key, label, rest = {}) => (
    <input value={v[key]} onChange={e => set({ [key]: e.target.value })} aria-label={label} className={inputCls} {...rest} />
  )
  const map = mapProblem(v.google_maps_embed_url)
  const country = v.country && !/^[a-z]{2}$/i.test(v.country) ? 'The country is two letters, such as GB.' : null
  return (
    <div className="space-y-4">
      <Section title="Find us" hint="For the address and directions on your website, and for search engines.">
        <Field label="Address">{box('address_line1', 'Address, first line')}</Field>
        <Field label="Second line" hint="Leave it empty if there isn't one.">{box('address_line2', 'Address, second line')}</Field>
        <div className="flex flex-wrap gap-4">
          <Field label="Town or city" className="flex-1 min-w-[12rem]">{box('city', 'Town or city')}</Field>
          <Field label="Postcode" className="w-36">{box('postcode', 'Postcode')}</Field>
          <Field label="Country" className="w-32" hint="Two letters">
            {box('country', 'Country', { maxLength: 2, placeholder: 'GB', onChange: e => set({ country: e.target.value.toUpperCase() }) })}
          </Field>
        </div>
      </Section>
      <Section title="The map" hint="In Google Maps, open your restaurant, tap Share, then Embed a map, then Copy HTML, and paste all of it here.">
        <Field label="From Google Maps">
          <textarea value={v.google_maps_embed_url} rows={2} onChange={e => set({ google_maps_embed_url: e.target.value })}
            onBlur={e => { const src = mapsEmbedSrc(e.target.value); if (src && src !== e.target.value) set({ google_maps_embed_url: src }) }}
            className={cn(inputCls, 'h-auto py-2 break-all')} />
        </Field>
        {map && <Note testid="map-problem">{map}</Note>}
        {spotOpen || v.latitude || v.longitude ? (
          <Field group label="The exact spot" hint="Used for directions only while there is no address above. In Google Maps, press and hold on the spot and copy the two numbers.">
            <div className="flex flex-wrap gap-3">
              {box('latitude', 'Latitude', { placeholder: '51.8113', className: cn(inputCls, 'w-40 tabular-nums') })}
              {box('longitude', 'Longitude', { placeholder: '-0.0290', className: cn(inputCls, 'w-40 tabular-nums') })}
            </div>
          </Field>
        ) : <Btn kind="quiet" onClick={() => setSpotOpen(true)}>Set the exact spot</Btn>}
      </Section>
      <OnPages>Guests see the address and the map wherever a page has the Find us block.</OnPages>
      <SavePart part={part} refused={country || spotProblem(v.latitude, v.longitude) || (map && 'What you pasted for the map isn\'t one. Paste it again, or empty the box.')} />
    </div>
  )
}
