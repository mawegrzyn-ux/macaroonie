// Editor for the Columns block: how many columns, how wide each is, the gap,
// alignment, when they stack into one and their order on phones. The
// columns' contents are edited on the canvas (each column is its own drop
// target). The layout itself is shared/columnsBlock.js (site and canvas).

import { cn } from '@/lib/utils'
import { Btn, Field, SortableRows } from '@/components/kit'
import { COLUMN_RATIOS, stackOrder } from '@shared/columnsBlock.js'
import { BLOCK_BY_KEY } from '../blockRegistry'
import { Choice, List } from './parts'

export function ColumnsEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const cols = Array.isArray(data.columns) ? data.columns : []
  const ratios = COLUMN_RATIOS[cols.length] || []
  const ratio = ratios.some(r => r.value === data.ratio) ? data.ratio : 'equal'
  const stacks = (data.stackOn || 'mobile') !== 'never'

  function setCount(n) {
    if (n === cols.length) return
    const next = cols.slice()
    while (next.length < n) next.push({ id: crypto.randomUUID(), blocks: [] })
    if (next.length > n) {
      // Merge dropped columns' blocks into the last surviving column so
      // nothing is silently lost when the operator shrinks the layout.
      const dropped = next.splice(n)
      const trailing = dropped.flatMap(c => c.blocks || [])
      if (trailing.length) {
        const last = next[next.length - 1]
        next[next.length - 1] = { ...last, blocks: [...(last.blocks || []), ...trailing] }
      }
    }
    // Another number of columns: equal widths, and the phone order of the
    // columns still there.
    const ids = new Set(next.map(c => String(c.id)))
    const order = (Array.isArray(data.mobile_order) ? data.mobile_order : []).filter(id => ids.has(String(id)))
    onChange({ ...data, columns: next, ratio: 'equal', mobile_order: order })
  }

  return (
    <div className="space-y-4">
      <Choice label="How many columns" hint="Fewer columns: what was in the others moves into the last one." value={cols.length} onChange={setCount}
        options={[1, 2, 3, 4].map(n => [n, String(n)])} />

      {ratios.length > 0 && (
        <Field group label="How they share the row">
          <div className="grid grid-cols-2 gap-1.5">
            {ratios.map(r => {
              const on = ratio === r.value
              return (
                /* kit-ok: the widths drawn, to choose by */
                <button key={r.value} type="button" onClick={() => set('ratio')(r.value)} aria-pressed={on}
                  className={cn('rounded-lg px-3 py-2.5 min-h-[56px] text-sm touch-manipulation flex flex-col gap-1.5 items-stretch',
                    on ? 'bg-foreground text-background font-medium' : 'bg-accent hover:bg-muted')}>
                  <span className="flex gap-1 h-3" aria-hidden="true">
                    {r.parts.map((p, i) => (
                      <span key={i} className={cn('rounded-sm', on ? 'bg-background/70' : 'bg-muted-foreground/40')} style={{ flex: p }} />
                    ))}
                  </span>
                  {r.label}
                </button>
              )
            })}
          </div>
        </Field>
      )}

      <Choice label="Space between them" value={data.gap || 'normal'} onChange={set('gap')}
        options={[['tight', 'Small'], ['normal', 'Medium'], ['wide', 'Large']]} />

      <List label="Line them up" value={data.align || 'top'} onChange={set('align')}
        options={[['top', 'At the top'], ['center', 'In the middle'], ['bottom', 'At the bottom'], ['stretch', 'All as tall as the tallest']]} />

      <List label="One under the other" hint="Where there is little room, columns read better one under the other. The phone view shows it. In a pop-up, phones and tablets means always."
        value={data.stackOn || 'mobile'} onChange={set('stackOn')}
        options={[['mobile', 'On phones'], ['tablet', 'On phones and tablets'], ['never', 'Never, always side by side']]} />

      {stacks && cols.length > 1 && cols.every(c => c.id != null) && (
        <MobileOrder columns={cols} order={data.mobile_order}
          onChange={ids => set('mobile_order')(ids)} />
      )}
    </div>
  )
}

// What a column holds, for its row in the phone order.
function columnSummary(col) {
  const blocks = col.blocks || []
  if (!blocks.length) return 'Empty'
  const names = blocks.slice(0, 2).map(b => BLOCK_BY_KEY[b.type]?.label || b.type)
  return names.join(', ') + (blocks.length > 2 ? ` and ${blocks.length - 2} more` : '')
}

// The order the columns stack in: drag a column up or down.
function MobileOrder({ columns, order, onChange }) {
  const places = stackOrder(columns, order)
  // The columns as they stack: each column's place, first to last.
  const stacked = columns.map((col, i) => ({ id: String(col.id), col, i })).sort((a, b) => places[a.i] - places[b.i])
  const asRow = places.every((p, i) => p === i)
  return (
    <Field group label="Which comes first, one under the other" hint="Drag a column by its handle.">
      <div data-testid="columns-mobile-order">
        <SortableRows items={stacked} onReorder={onChange} renderItem={({ col, i }) => (
          <p className="text-sm py-1">
            <span className="font-medium">Column {i + 1}</span>
            <span className="text-muted-foreground"> ({columnPlace(i, columns.length)})</span>
            <span className="block text-muted-foreground truncate">{columnSummary(col)}</span>
          </p>
        )} />
      </div>
      {!asRow && <Btn kind="quiet" className="mt-1.5" onClick={() => onChange([])}>Same as side by side</Btn>}
    </Field>
  )
}

function columnPlace(i, n) {
  if (i === 0) return 'left'
  if (i === n - 1) return 'right'
  return n === 3 ? 'middle' : (i === 1 ? 'second' : 'third')
}
