// The store designer's list of things to add: each by its picture, by group or
// found by a word, and the colours of a thing's own parts. The things, their
// words and their parts are shared/scene/things.js; the pictures are made by
// things/make/pictures.mjs. The group's own things (ownThings.jsx) are a group of
// the list, each with the picture it was kept with.

import { useContext, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Box, Camera, Lightbulb } from 'lucide-react'
import { Btn, Field, Pick, Segmented, inputCls } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { colourPart } from '@shared/scene/edit.js'
import { MAX_OWN, ownThing } from '@shared/scene/own.js'
import { GROUPS, findThings, saysAll, sortOf, thingOf } from '@shared/scene/things.js'
import { partsOf } from '@shared/scene/seats.js'
import { isWay } from '@shared/scene/ways.js'
import sheet from '../things/pictures.webp'
import pictures from '../things/pictures.json'
import { Brand, Colour, Surfaces } from './finishes'
import { ThingFromModel } from './ownModel'
import { TidyOwn } from './ownThings'
import { NeonSign } from './neonSign'
import { ThingFrom } from './thingFrom'
import { STUFFS, stuffsFor } from '@shared/scene/stuffs.js'

const HERE = 'here'
const YOURS = 'yours'
const AT = new Map(pictures.keys.map((k, i) => [k, i]))
const ROWS = Math.ceil(pictures.keys.length / pictures.columns)
/** Where a thing's picture is on the sheet, as a background that fills its box. */
function pictureOf(key) {
  const i = AT.get(key)
  if (i == null) return undefined
  const [col, row] = [i % pictures.columns, Math.floor(i / pictures.columns)]
  return { backgroundImage: `url(${sheet})`, backgroundSize: `${pictures.columns * 100}% ${ROWS * 100}%`, backgroundPosition: `${col / (pictures.columns - 1) * 100}% ${row / Math.max(1, ROWS - 1) * 100}%` }
}

/** `alone`: the plan has one level, so stairs and lifts have nowhere to go. */
export function AddThings({ plan, onAdd, alone, first = GROUPS[0].name, onLevels }) {
  const [group, setGroup] = useState(first)
  const [typed, setTyped] = useState('')
  const [making, setMaking] = useState(null) // 'photo', 'model' or 'tidy'
  const api = useApi()
  const brand = useContext(Brand)
  const pepper = usePermission('ai_assistant').canView
  // The list is every venue's: someone limited to certain venues builds for the plan they are drawing.
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const limited = !!me?.venues_limited
  const { data, error } = useQuery({ queryKey: ['scene-things'], queryFn: () => api.get('/scene/things') })
  const yours = useMemo(() => (data?.things || []).map(ownThing), [data])
  const used = useMemo(() => [...new Set(plan.items.map(i => sortOf(i) || (['made', 'model'].includes(i.kind) ? null : thingOf(i))).filter(Boolean).map(t => t.key))].map(k => GROUPS.flatMap(g => g.things).find(t => t.key === k)), [plan.items])
  const looking = typed.trim() !== ''
  const at = group === HERE && !used.length ? GROUPS[0].name : group
  const list = looking ? [...yours.filter(t => saysAll(typed, t.name)), ...findThings(typed)] : at === HERE ? used : at === YOURS ? yours : GROUPS.find(g => g.name === at).things
  const groups = [...(used.length ? [{ value: HERE, label: 'Used here' }] : []), { value: YOURS, label: 'Your own' }, ...GROUPS.map(g => ({ value: g.name, label: g.name, short: g.short }))]
  return (
    <div className="flex flex-col min-h-0 gap-3" data-testid="designer-things">
      <input type="search" value={typed} onChange={e => setTyped(e.target.value)} placeholder="Find a thing" aria-label="Find a thing" className={cn(inputCls, 'shrink-0')} data-testid="things-find" />
      <div className="overflow-y-auto min-h-0 space-y-3">
        {!looking && <>
          <Pick label="What to add" value={at} onChange={setGroup} className="w-full xl:hidden" options={groups} />
          <Segmented label="What to add" value={at} onChange={setGroup} testid="things-groups" className="!hidden xl:!flex [&>button]:grow [&>button]:!px-2 [&>button]:!text-[13px]" options={groups.map(({ short, ...g }) => ({ ...g, label: short || g.label }))} />
        </>}
        {alone && list.some(isWay) && <div className="space-y-2"><p className="text-sm">Stairs, escalators and lifts need a second level.</p><Btn onClick={onLevels}>Show the levels</Btn></div>}
        {looking && !list.length && <p className="text-sm" data-testid="things-none">Nothing is called that. Try another word, such as chair or oven.</p>}
        {((!looking && at === YOURS) || (looking && !list.length)) && (
          <div className="space-y-2" data-testid="things-yours">
            {!looking && (error ? <p className="text-sm">Your own things didn&apos;t load. Reload the page to try again.</p> : <p className="text-sm">{yours.length ? 'Yours, for every venue.' : `Missing something you have? ${ASSISTANT_NAME} builds it from photos or its maker\'s PDF, or add its 3D model.`}</p>)}
            {!limited && yours.length >= MAX_OWN ? <p className="text-sm">Your list is full: {MAX_OWN} things. Take some off it to add another.</p> : <>
              <div className="flex flex-wrap gap-2">
                {pepper && <Btn onClick={() => setMaking('photo')} data-testid="things-photo"><Camera className="h-4 w-4" />From pictures or a PDF</Btn>}
                <Btn onClick={() => setMaking('model')} data-testid="things-model"><Box className="h-4 w-4" />A 3D model</Btn>
                <Btn onClick={() => setMaking('neon')} data-testid="things-neon"><Lightbulb className="h-4 w-4" />A neon sign</Btn>
              </div>
              {!pepper && <p className="text-sm">Your role can&apos;t use {ASSISTANT_NAME}, who builds things from pictures. Ask the person who sets up roles.</p>}
            </>}
            {!looking && !limited && yours.length > 0 && <Btn onClick={() => setMaking('tidy')} data-testid="things-tidy">Rename or remove</Btn>}
          </div>
        )}
        <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]" role="group" aria-label={looking ? 'What was found' : 'Things to add'}>
          {list.map(t => (
            // kit-ok: the picture of the thing is the button
            <button key={t.key} type="button" disabled={alone && isWay(t)} onClick={() => onAdd(t)} data-thing={t.key}
              className="flex flex-col rounded-lg border bg-background p-1 text-center touch-manipulation hover:border-foreground disabled:opacity-50">
              <span className="block w-full rounded-md bg-no-repeat" style={{ aspectRatio: `${pictures.wide} / ${pictures.high}`, ...(t.picture ? { backgroundImage: `url(${t.picture})`, backgroundSize: 'cover' } : pictureOf(t.key)) }} aria-hidden />
              <span className="px-0.5 py-1 text-[13px] leading-tight font-medium [overflow-wrap:anywhere]">{t.name}</span>
            </button>
          ))}
        </div>
      </div>
      {making === 'photo' && <ThingFrom brand={brand} limited={limited} onAdd={t => { setGroup(YOURS); onAdd(t) }} onClose={() => setMaking(null)} />}
      {making === 'model' && <ThingFromModel brand={brand} limited={limited} onAdd={t => { setGroup(YOURS); onAdd(t) }} onClose={() => setMaking(null)} />}
      {making === 'neon' && <NeonSign brand={brand} limited={limited} onAdd={t => { setGroup(YOURS); onAdd(t) }} onClose={() => setMaking(null)} />}
      {making === 'tidy' && <TidyOwn rows={data?.things || []} onDone={() => setMaking(null)} />}
    </div>
  )
}

/** What a part may be made of: nothing but its colour for what is drawn from a file, also the seats of a table. */
const stuffsOf = (item, key, wood) => stuffsFor(key, wood, thingOf(item)?.file || (key.startsWith('chair-') && key !== 'chair'))

/** One part: a surface where some suit it, and a colour where that takes one. */
function Part({ label, colourLabel, wood, stuffs, value, onChange }) {
  const of = value && typeof value === 'object' ? value.of : null
  return (
    <>
      {stuffs.length > 0 && <Field label={label} group><Surfaces label={label} none="A colour" options={stuffs} value={of} colour={value?.colour} onChange={v => onChange(v ? { of: v } : null)} testid="part-stuff" /></Field>}
      {(!of || STUFFS[of].dye) && <Colour few label={colourLabel} woods={!of && wood === 'wood' ? 'too' : false} value={of ? value.colour ?? null : value} onChange={c => onChange(of ? { of, ...(c == null ? {} : { colour: c }) } : c)} />}
    </>
  )
}

/** The colours of what is picked, as it comes or one's own: a part each, or with many one part at a time. */
export function PartColours({ plan, item, onPlan }) {
  const parts = Object.entries(partsOf(item))
  const [at, setAt] = useState(null)
  const many = parts.length > 2
  const now = parts.some(([key]) => key === at) ? at : parts[0]?.[0]
  return (
    <>
      {many && <Field label="Colour of"><Pick className="w-full" value={now} onChange={setAt} options={parts.map(([value, [label]]) => ({ value, label }))} data-testid="part-pick" /></Field>}
      {parts.filter(([key]) => !many || key === now).map(([key, [label, wood]]) => (
        <Part key={key} label={many ? 'What it is made of' : label} colourLabel={many || stuffsOf(item, key, wood).length ? 'Colour' : label} wood={wood} stuffs={stuffsOf(item, key, wood)} value={item.options?.look?.[key] ?? null} onChange={v => onPlan(colourPart(plan, item.id, key, v))} />
      ))}
    </>
  )
}
