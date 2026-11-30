// shared/pos/streams.js
//
// What a till revenue stream offers (Store tech > Revenue streams): the menus
// a check in it shows and the order types it can take. The one rule, read by
// the till (pos/src/lib/tillMenus.js streamMenus(), pos/src/lib/checkOps.js
// streamTypes()) and by the API where it must agree with the till (an item
// voucher's VAT, api/src/services/voucherSvc.js itemVat()). No I/O.
//
//   streamMenus(menus, menuIds)   the stream's named menus among these, else all of them
//   streamTypes(orderTypes, stream)  [{ type, ask_name, ask_tent }] the stream switches on

/**
 * The menus a check in a stream shows: the stream's named menus among
 * `menus` (the till's config: the live versions at the venue), else every
 * one of them, when the stream names none or none of those it names is
 * there (not published yet, or limited to another venue), so the till is
 * never empty.
 */
export function streamMenus(menus, menuIds = null) {
  const all = menus || []
  const only = menuIds?.length ? all.filter(m => menuIds.includes(m.id)) : all
  return only.length ? only : all
}

/**
 * The order types a stream offers, in the tenant's order, each with what to
 * ask for: [{ type, ask_name, ask_tent }] (off | ask | required). With no
 * stream (a venue without any) every active type, asking for nothing.
 */
export function streamTypes(orderTypes, stream = null) {
  const active = (orderTypes || []).filter(t => t.is_active !== false)
  if (!stream) return active.map(type => ({ type, ask_name: 'off', ask_tent: 'off' }))
  const set = Object.fromEntries((stream.order_types || []).filter(x => x.enabled).map(x => [x.order_type_id, x]))
  return active.filter(t => set[t.id]).map(type => ({ type, ask_name: set[type.id].ask_name || 'off', ask_tent: set[type.id].ask_tent || 'off' }))
}
