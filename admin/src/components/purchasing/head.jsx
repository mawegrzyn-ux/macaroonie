// src/components/purchasing/head.jsx
//
// What the open tab, or the open order, puts in the page's header: its name, the
// sentence under it and its tools on the right (pages/Purchasing.jsx, as Stock does).
// On the phone (/mobile/purchasing) there is no such header, so a name and its sentence
// are drawn where they stand; in a form sheet, which has a title of its own, only the tools.

import { createContext, useContext } from 'react'
import { createPortal } from 'react-dom'

/** { title, says, tools }: the header's places. Null on the phone, 'sheet' in a form sheet. */
export const OrdersHeadPlaces = createContext(null)

/** Every tab and every open order draws one. title: another name than Supplier orders ("Hill Farm Meats, order 1042"); says: one sentence; children: tools. */
export function OrdersHead({ title, says, children }) {
  const at = useContext(OrdersHeadPlaces)
  if (at && at !== 'sheet') {
    return (
      <>
        {at.title && createPortal(title || 'Supplier orders', at.title)}
        {at.says && createPortal(says || ' ', at.says)}
        {at.tools && createPortal(children, at.tools)}
      </>
    )
  }
  if (!title && !says && !children) return null
  return (
    <div className="space-y-2">
      {title && at !== 'sheet' && <h2 className="text-xl font-bold">{title}</h2>}
      {says && at !== 'sheet' && <p className="text-sm text-muted-foreground">{says}</p>}
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
