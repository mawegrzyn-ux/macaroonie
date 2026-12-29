// One tap that dresses a room, in the store designer: a style each by its floor,
// its walls and its strong colour. What a style holds and does is
// shared/scene/styles.js; it is a change like any other, so Undo takes it back.

import { useContext, useState } from 'react'
import { Check, Field, Note, Pick, Section } from '@/components/kit'
import { MAX_LOOKS, colourIn, looksOn } from '@shared/scene/finishes.js'
import { STYLES, dress, guestRooms, styleIn } from '@shared/scene/styles.js'
import { Brand, Piece } from './finishes'

const GUESTS = 'guests'
const hex = v => '#' + v.toString(16).padStart(6, '0')

/** `room`: only that one, inside its own panel; else the level's rooms, to pick from. */
export function Styles({ plan, level, room, onPlan }) {
  const brand = useContext(Brand)
  const [own, setOwn] = useState(false)
  const [where, setWhere] = useState(GUESTS)
  const [full, setFull] = useState(false)
  const here = plan.rooms.filter(r => r.level === level)
  if (!room && !here.length) return null
  const at = here.some(r => r.id === where) ? where : GUESTS
  const rooms = room ? [room.id] : at === GUESTS ? guestRooms(plan, level).map(r => r.id) : [at]
  function put(key) {
    const next = dress(plan, key, rooms, { brand: own })
    if (looksOn(next) > MAX_LOOKS) return setFull(true)
    setFull(false)
    onPlan(next)
  }
  const inside = (
    <>
      {!room && here.length > 1 && <Field label="Where"><Pick className="w-full" value={at} onChange={setWhere} data-testid="style-where" options={[{ value: GUESTS, label: 'Where guests are' }, ...here.map((r, i) => ({ value: r.id, label: r.name || 'Room ' + (i + 1) }))]} /></Field>}
      <Check label="In your brand's main colour" checked={own} onChange={setOwn} testid="style-brand" />
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Styles" data-testid="styles">
        {STYLES.map(s => {
          const now = styleIn(s, own)
          return (
            // kit-ok: the picture of the style is the button
            <button key={s.key} type="button" onClick={() => put(s.key)} data-style={s.key} className="rounded-lg border bg-background p-1 text-left touch-manipulation hover:border-foreground">
              <span className="grid grid-cols-[3fr_1fr] gap-1">
                <span className="space-y-1"><Piece look={now.wall} across={900} className="h-7 rounded-b-none" />{now.band && <Piece look={now.band.finish} across={900} className="h-5 rounded-none" />}<Piece look={now.floor} across={1600} className={now.band ? 'h-8 rounded-t-none' : 'h-14 rounded-t-none'} /></span>
                <span aria-hidden className="block rounded-lg border" style={{ background: hex(colourIn(own ? 'brand:primary' : s.accent, brand)) }} />
              </span>
              <span className="block text-[13px] font-medium p-1">{s.name}</span>
            </button>
          )
        })}
      </div>
      {full && <Note testid="style-full">The plan would have more finishes of your own than it can hold ({MAX_LOOKS}). Put one style on all its rooms, or take some finishes off first.</Note>}
    </>
  )
  const text = 'New floor, walls and ceiling, and colours for the seats, tables, counters and lamps. Nothing moves, and Undo takes it back.'
  return room ? <div className="border-t pt-4 space-y-4"><h4 className="font-semibold text-sm">A style for this room</h4><p className="text-sm">{text}</p>{inside}</div>
    : <Section title="A style in one tap" testid="designer-styles" hint={text}>{inside}</Section>
}
