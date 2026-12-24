// src/components/purchasing/head.jsx
//
// What the open tab, or the open order, puts in the page's header: its name, the
// sentence under it and its tools on the right (pages/Purchasing.jsx, as Stock does).
// On the phone (/mobile/purchasing) there is no such header, so a name and its sentence
// are drawn where they stand; in a form sheet, which has a title of its own, only the tools.

import { createContext, useContext, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/** { title, says, tools }: the header's places. Null on the phone, 'sheet' in a form sheet. */
export const OrdersHeadPlaces = createContext(null)

// A page has been drawn here already: the one that takes its place takes the keyboard.
let seen = false

/** Every tab and every open order draws one. title: another name than Supplier orders ("Hill Farm Meats, order 1042"); says: one sentence; children: tools. */
export function OrdersHead({ title, says, children }) {
  const at = useContext(OrdersHeadPlaces)
  const own = useRef(null)
  // What was tapped went with the page it was on. The keyboard, and a screen reader, go on from the new
  // page's name, not from the top of the menu. Whatever else holds the keyboard keeps it.
  useEffect(() => {
    const name = at === 'sheet' ? null : at ? at.title?.closest('h1') : own.current
    if (seen && name && document.activeElement === document.body) {
      name.tabIndex = -1
      name.style.outline = 'none'
      name.focus({ preventScroll: true })
    }
    seen = true
  }, [title, at])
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
      {title && at !== 'sheet' && <h2 ref={own} className="text-xl font-bold">{title}</h2>}
      {says && at !== 'sheet' && <p className="text-sm text-muted-foreground">{says}</p>}
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}
