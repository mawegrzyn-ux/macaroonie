// src/components/dashboards/LayoutCard.jsx
//
// One card of a layout somebody can change: a dashboard's (HSDashboard.jsx)
// or the Overview's (Dashboard.jsx). `editing` puts its order, name, width,
// height and settings over what it shows. Those tools are extra height: the
// card keeps the height somebody set under them, so its grid's rows may grow
// while the layout is changed (growingRows), and nothing is cut off.

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Minus, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MIN_ROWS, MAX_ROWS, ROW_UNIT, heightForRows } from '@/lib/dashboardGrid'
import { Ask, IconBtn } from '@/components/kit'
import { TitleRename } from './TitleRename'

/** The grid's style, over gridStyle()'s, while the layout is changed: a row grows with the tools in its cards. */
export const growingRows = { gridAutoRows: `minmax(${ROW_UNIT}px, auto)` }

// A card's name row, outside the changing: what it shows has the rest of its height.
const HEAD = 52

/** "Width, 2 of 4", with a step either way. */
export function Steps({ label, value, less, more, onLess, onMore, atLeast, atMost }) {
  return (
    // The two buttons stay together and go under the name in a card too narrow for both (one column of six).
    <div className="flex flex-wrap items-center gap-x-2 text-sm min-w-0" role="group" aria-label={label}>
      <span><span className="font-medium">{label}</span> <span className="tabular-nums">{value}</span></span>
      <span className="inline-flex">
        <IconBtn icon={Minus} label={less} onClick={onLess} disabled={atLeast} />
        <IconBtn icon={Plus} label={more} onClick={onMore} disabled={atMost} />
      </span>
    </div>
  )
}

/**
 * from: what taking it off is said of ("this dashboard"). actions: beside its
 * name. settings: under its size, while it is changed. isNew: just added, so
 * the page goes to it. isRemoving, removeError: how taking it off is going;
 * onKeep: it stays after all.
 */
export function LayoutCard({
  type, title, says, defaultTitle, isCustom, maxLength = 200, style, className, flush, editing, from, actions, settings, isNew, children,
  isFirst, isLast, colSpan, columns, rows, isRenaming, onRename, onRemove, isRemoving = false, removeError, onKeep, onMoveUp, onMoveDown, onResizeWidth, onResizeRows,
}) {
  const [asking, setAsking] = useState(false)
  const box = useRef(null), bin = useRef(null)
  useEffect(() => {
    const top = isNew && box.current?.getBoundingClientRect().top
    if (typeof top === 'number' && (top < 0 || top > window.innerHeight / 2)) box.current.scrollIntoView({ block: 'start' })
  }, [isNew])
  // Kept: the keyboard goes back to the bin that asked.
  const keep = () => { setAsking(false); onKeep?.(); bin.current?.focus() }
  return (
    <section ref={box} style={style} data-testid="dash-card" data-type={type}
      className={cn('border rounded-xl bg-background overflow-hidden flex flex-col', editing && 'border-dashed border-foreground/40', className)}>
      <div className="flex items-center gap-2 px-4 py-2 min-h-[52px] section-head">
        {/* While it is being changed its name is the box below. */}
        <div className={editing ? 'sr-only' : 'flex-1 min-w-0'}>
          <h2 className="text-sm font-semibold break-words line-clamp-2">{title}</h2>
          {says && <p className="text-xs text-muted-foreground">{says}</p>}
        </div>
        {!editing && actions}
        {editing && (
          <div className="flex-1 flex flex-wrap items-center">
            <IconBtn icon={ArrowLeft} label={'Move ' + title + ' earlier'} onClick={onMoveUp} disabled={isFirst} />
            <IconBtn icon={ArrowRight} label={'Move ' + title + ' later'} onClick={onMoveDown} disabled={isLast} />
            <IconBtn ref={bin} icon={Trash2} danger className="ml-auto" label={'Take off ' + title} onClick={() => setAsking(true)} />
          </div>
        )}
      </div>

      {editing && asking && (
        <Ask title={'Take ' + title + ' off ' + from + '?'} text="Only the card goes. What it shows is kept." yes="Yes, take it off" className="m-3"
          busy={isRemoving} error={removeError} onYes={onRemove} onNo={keep} testid="dash-card-remove" />
      )}
      {editing && (
        <div className="px-4 py-3 space-y-3 border-b bg-background">
          <TitleRename title={title} defaultTitle={defaultTitle} isCustom={isCustom} maxLength={maxLength} isSaving={isRenaming} onSave={onRename} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Steps label="Width" value={colSpan + ' of ' + columns} less="Narrower" more="Wider" atLeast={colSpan <= 1} atMost={colSpan >= columns}
              onLess={() => onResizeWidth(-1)} onMore={() => onResizeWidth(1)} />
            <Steps label="Height" value={rows} less="Shorter" more="Taller" atLeast={rows <= MIN_ROWS} atMost={rows >= MAX_ROWS}
              onLess={() => onResizeRows(rows - 1)} onMore={() => onResizeRows(rows + 1)} />
          </div>
          {settings}
        </div>
      )}

      {/* Fills whatever height the card's row span gives it; scrolls inside. */}
      <div className={cn('flex-1 min-h-0 overflow-auto', !flush && 'p-4')}
        style={editing ? { flex: `1 0 ${heightForRows(rows) - HEAD}px` } : undefined}>{children}</div>
    </section>
  )
}
