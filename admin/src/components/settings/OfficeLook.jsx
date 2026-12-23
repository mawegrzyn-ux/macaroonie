// Settings, Appearance: the office's look for the whole group (migration 402,
// api/src/routes/officeLook.js): its colour, and whether the menu down the
// left takes that colour or is dark. What is picked is tried on at once, here
// only; Save gives it to everyone, and leaving without saving puts it back.

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check as Tick } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Field, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import { DEFAULT_THEME_HEX, useSettings } from '@/contexts/SettingsContext'
import { isHex } from '@/lib/officeColours'

const COLOURS = [
  ['#630812', 'Claret'], ['#1d4ed8', 'Blue'], ['#15803d', 'Green'], ['#7c3aed', 'Violet'], ['#b45309', 'Amber'], ['#0f172a', 'Ink'],
]

export default function OfficeLook() {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('settings')
  const { setGroupLook } = useSettings()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const saved = { colour: me?.office_look?.colour || DEFAULT_THEME_HEX, rail: me?.office_look?.rail || 'colour' }
  const [look, setLook] = useState(saved)
  const [typed, setTyped] = useState(saved.colour)
  const key = saved.colour + saved.rail
  useEffect(() => { setLook(saved); setTyped(saved.colour) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  // Going without saving: the group's look comes back.
  const back = useRef(null)
  back.current = () => setGroupLook(saved)
  useEffect(() => () => back.current(), [])

  function tryOn(patch) {
    const next = { ...look, ...patch }
    setLook(next)
    if (patch.colour) setTyped(patch.colour)
    setGroupLook(next)
  }
  function type(value) {
    const v = value.trim().toLowerCase()
    setTyped(v)
    if (isHex(v)) tryOn({ colour: v })
  }
  const wrong = !isHex(typed)
  const save = useMutation({
    mutationFn: () => api.put('/office-look', { colour: look.colour === DEFAULT_THEME_HEX ? null : look.colour, rail: look.rail }),
    onSuccess: row => qc.setQueryData(['me'], old => (old ? { ...old, office_look: row } : old)),
  })

  return (
    <Section title="Your group's look" hint="The colour of buttons and of the menu down the left, for everyone in the office. Late, due and done keep their own colours." testid="office-look">
      {!canManage && <ReadOnlyNotice what="the look" />}
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <Field label="Colour" group error={wrong ? 'A colour is # and six characters, such as #630812.' : null}>
          <div className="flex flex-wrap items-center gap-2">
            {COLOURS.map(([hex, name]) => (
              // kit-ok: a swatch of the colour itself
              <button key={hex} type="button" onClick={() => tryOn({ colour: hex })} aria-label={name} aria-pressed={look.colour === hex} title={name}
                className="w-12 h-12 rounded-xl flex items-center justify-center text-white touch-manipulation" style={{ background: hex }}>
                {look.colour === hex && <Tick className="w-5 h-5" strokeWidth={3} />}
              </button>
            ))}
            {/* kit-ok: the device's own colour picker, under a swatch */}
            <label className="relative w-12 h-12 rounded-xl border-2 border-dashed cursor-pointer flex items-center justify-center overflow-hidden" title="Another colour"
              style={{ background: wrong ? undefined : look.colour }}>
              <input type="color" value={look.colour} onChange={e => tryOn({ colour: e.target.value })} aria-label="Another colour" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
            </label>
            {/* kit-ok: a colour's code */}
            <input value={typed} onChange={e => type(e.target.value)} maxLength={7} spellCheck={false} aria-label="Colour code"
              className={cn(inputCls, 'w-32 font-mono')} data-testid="office-look-code" />
          </div>
        </Field>
        <Field label="Menu down the left" group>
          <Segmented value={look.rail} onChange={rail => tryOn({ rail })} label="Menu down the left" testid="office-look-rail"
            options={[{ value: 'colour', label: 'Your colour' }, { value: 'dark', label: 'Dark' }]} />
        </Field>
        {canManage && <SaveRow dirty={look.colour !== saved.colour || look.rail !== saved.rail} mutation={save} onSave={() => save.mutate()} disabled={wrong} label="Save the look" testid="office-look-save" />}
      </ReadOnlyFieldset>
    </Section>
  )
}
