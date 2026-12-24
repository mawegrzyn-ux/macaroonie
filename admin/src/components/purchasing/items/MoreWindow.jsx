// src/components/purchasing/items/MoreWindow.jsx
//
// What Items and prices is rarely opened for, behind its one More button: each
// a row that says what it does. View on Supplier orders setup sees the check
// and the way to Stock; changing anything takes Manage.

import { Link } from 'react-router-dom'
import { Boxes, CheckSquare, ChevronRight, ClipboardCheck, RefreshCw, Tags, Upload } from 'lucide-react'
import { Modal } from '@/components/kit'

const ROW = 'w-full min-h-[64px] px-4 py-2 flex items-center gap-4 text-left hover:bg-muted touch-manipulation'

const ROWS = [
  { key: 'prices', icon: RefreshCw, title: 'Update a supplier\'s prices', text: 'All of one supplier\'s new prices at once, by their product codes or names.', testid: 'inv-price-update', edit: true },
  { key: 'import', icon: Upload, title: 'Import from a spreadsheet', text: 'New items, suppliers and prices from a file.', testid: 'inv-import', edit: true },
  { key: 'check', icon: ClipboardCheck, title: 'Check for mistakes', text: 'One code on two products, two items with one name, items nobody sells.', testid: 'inv-check' },
  { key: 'select', icon: CheckSquare, title: 'Switch several items off or on', text: 'Pick them in the table, then switch them together.', testid: 'inv-select', edit: true },
  { key: 'categories', icon: Tags, title: 'Categories', text: 'The headings on order lists and orders, and their order.', testid: 'inv-categories-open', edit: true },
]

function Words({ icon: Icon, title, text }) {
  return (
    <>
      <Icon className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-[13px] text-muted-foreground">{text}</span>
      </span>
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
    </>
  )
}

export function MoreWindow({ canEdit, onPick, onClose }) {
  return (
    <Modal title="More for items and prices" onClose={onClose} dirty={false} testid="inv-more-window">
      <div className="rounded-xl border divide-y overflow-hidden">
        {ROWS.filter(r => canEdit || !r.edit).map(r => (
          // kit-ok: a whole row that opens one of the tools
          <button key={r.key} type="button" onClick={() => onPick(r.key)} className={ROW} data-testid={r.testid}><Words icon={r.icon} title={r.title} text={r.text} /></button>
        ))}
        <Link to="/stock" className={ROW} data-testid="stock-moved-open"><Words icon={Boxes} title="Stock on hand" text="How much of each item is there, and counting it: the Stock page." /></Link>
      </div>
    </Modal>
  )
}
