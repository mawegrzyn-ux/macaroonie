// src/forms/purchasing.js: the Purchasing area's plain forms (src/forms/plain.js
// says what a definition holds), drawn from the route's own schema. Its words and its
// lists are the supplier's own page's (items/SupplierDrawer.jsx).

import { SupplierBody } from '../routes/suppliers.js'
import { ORDER_TIMES, SEND_METHODS, noticeWords } from '../../../shared/procurement.js'

export const forms = {
  supplier: {
    schema: SupplierBody,
    save: { method: 'POST', path: '/suppliers' },
    saved: 'Added the supplier {name}',
    fields: {
      name:         { label: 'Name', help: 'As it is on their invoices.', examples: ['Fresh Co', 'Brakes'] },
      contact_name: { label: 'Who to ask for' },
      phone:        { label: 'Phone', kind: 'tel' },
      email:        { label: 'Email for orders', kind: 'email', examples: ['orders@freshco.co.uk'] },
      send_method:  {
        label: 'Orders go by', help: 'How their orders reach them.',
        choices: Object.fromEntries(SEND_METHODS.map(m => [m.key, m.label])),
      },
      account_ref:  { label: 'Your account number', help: 'Printed on their orders. A venue can have its own, on the supplier\'s page.' },
      cutoff_time:  { label: 'Order by', list: ORDER_TIMES.map(t => ({ value: t, label: t })), none: 'Any time' },
      lead_days:    { label: 'How long before the delivery', list: Array.from({ length: 31 }, (_, n) => ({ value: n, label: noticeWords(n) })), none: false, start: 1 },
      min_order:    { label: 'Minimum order, before VAT (£)', kind: 'money', help: 'An order under it says so. Empty: none.' },
      delivery_charge: { label: 'Delivery charge (£)', kind: 'money', help: 'Added to each order. Empty: none.' },
      website:      { label: 'Website', kind: 'url' },
      notes:        { label: 'Notes', kind: 'textarea' },
    },
    leave: {
      cc_emails: 'Copies of order emails: set on the supplier\'s page',
      email_attachment: 'What an order email carries: set on the supplier\'s page',
      delivery_days: 'The days they deliver (a list of weekdays): set on the supplier\'s page',
      is_active: 'A new supplier is switched on',
      ref_required: 'Whether sending needs their order reference: set on the supplier\'s page',
      no_bank_holidays: 'Whether they stop for bank holidays: set on the supplier\'s page',
      quick_order: 'How their website wants a quick order: set on the supplier\'s page',
      credit_days: 'How long their credit notes may take: set on the supplier\'s page',
    },
  },
}
