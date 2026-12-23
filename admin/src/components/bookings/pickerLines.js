// src/components/bookings/pickerLines.js
//
// The picker lines (BK2 R5): what a staff choice of tables goes past, shown
// in the amber "Past the usual limits" box with the server's lines (GET
// /bookings/limits) before saving. Read from the venue's tables (GET
// /venues/:id/tables) and combinations (GET /venues/:id/combinations, with
// their members) the picker already loads. Used by the phone's Table editor
// and Choose a table, the drawer's table edit and Manual allocation.
//
// - Several tables that are not exactly one of the venue's combinations:
//   "T4 + T6 isn't one of the venue's combinations: it is added to them"
//   (the server's comboForTables() adds it on save).
// - The party outside the place's seats: for one table, outside its
//   min_covers to max_covers ("6 people at T4, which seats 2 to 4"); for
//   several tables, over their seats only (the matched combination's
//   max_covers, or a new join's seats added up: "9 people at T4 + T6, which
//   seats 8"). A combination's min_covers is not named: it keeps the guest
//   allocator off joined tables for small parties, and the joins the server
//   makes (comboForTables()) store one below their seats, so it would name an
//   ordinary party at tables staff joined on purpose (outstanding 183).
// The Unallocated row, or a table the lists don't have, gives no line.

/** Floor order: the Tables page's sort order, then the label. */
function byFloor(a, b) {
  return (Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)) || String(a.label ?? '').localeCompare(String(b.label ?? ''))
}

function seatsText(min, max) {
  const lo = Number(min ?? 0)
  const hi = Number(max ?? 0)
  return lo && lo !== hi ? `${lo} to ${hi}` : String(hi)
}

/**
 * The picker's lines for tables `picked` (ids) and a party of `covers`, by
 * the venue's `tables` and `combinations`. Returns an array of strings.
 */
export function pickerLines(picked, covers, tables = [], combinations = []) {
  const ids = [...new Set((picked ?? []).filter(Boolean))]
  if (!ids.length) return []
  const byId = new Map((tables ?? []).map(t => [t.id, t]))
  const chosen = ids.map(id => byId.get(id))
  if (chosen.some(t => !t || t.is_unallocated)) return []
  chosen.sort(byFloor)
  const n = Number(covers)
  const lines = []
  let place = null
  if (chosen.length === 1) {
    const t = chosen[0]
    place = { name: t.label, min: t.min_covers, max: t.max_covers }
  } else {
    const key = ids.slice().sort().join(',')
    const matches = (combinations ?? []).filter(c =>
      (c.members ?? []).map(m => m.table_id).sort().join(',') === key)
    const combo = matches.find(c => c.is_active) ?? matches[0]
    const names = chosen.map(t => t.label).join(' + ')
    if (combo) place = { name: names, min: null, max: combo.max_covers }
    else {
      lines.push(`${names} isn't one of the venue's combinations: it is added to them`)
      const seats = chosen.reduce((sum, t) => sum + Number(t.max_covers ?? 0), 0)
      place = { name: names, min: null, max: seats }
    }
  }
  if (place && n > 0 && (n < Number(place.min ?? 1) || n > Number(place.max ?? n))) {
    lines.push(`${n} ${n === 1 ? 'person' : 'people'} at ${place.name}, which seats ${seatsText(place.min, place.max)}`)
  }
  return lines
}
