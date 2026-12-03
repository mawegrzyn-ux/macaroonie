// The venue hub and printing: a network printer, one plugged into the till
// (made.tillDevice from till.mjs), the hub itself, a kitchen ticket design,
// a receipt design with a QR code and a test print of it.
// Hands on made.printer (kitchen.mjs puts it in a flow).
import { ok } from '../app.mjs'

export const order = 150

export async function fill(ctx) {
  const { V, mark, made, c, step, post, put } = ctx
  const { tillDevice } = made
  const printer = await step('printer', () => post(`/api/pos/venues/${V}/printers`, { name: mark + ' Kitchen', host: '192.168.1.50', language: 'star' }))
  made.printer = printer
  // Printers (migration 191): one plugged into the till, and a venue hub for the network ones.
  if (tillDevice?.device) {
    await step('device printer', () => post(`/api/pos/venues/${V}/printers`, { name: mark + ' Till printer', kind: 'receipt', connection: 'device', device_id: tillDevice.device.id }))
  }
  await step('venue hub', async () => {
    const shown = await ok(c.post('/pos-api/pairings', { app: 'hub' }), 'hub code')
    return post(`/api/pos/venues/${V}/link`, { code: shown.code, name: mark + ' Hub' })
  })
  // Print designs (migration 190): a kitchen ticket design used at Ware with its own words.
  const printDesign = await step('print design', () => post('/api/pos/print-designs', { kind: 'kitchen', name: mark + ' Tickets' }))
  if (printDesign) {
    await step('print design layout', () => put(`/api/pos/print-designs/${printDesign.id}`, { name: mark + ' Tickets', layout: { blocks: [
      { id: 'tt', type: 'title', opts: { main: 'tent' } }, { id: 'tx', type: 'text', opts: { text: mark + ' thanks' } }, { id: 'it', type: 'items', opts: {} },
    ] } }))
    await step('print design use', () => put('/api/pos/print-design-uses', { venue_id: V, use: 'kitchen', design_id: printDesign.id }))
    await step('print design words', () => put(`/api/pos/print-designs/${printDesign.id}/variations/${V}`, { texts: { tx: { text: mark + ' Ware words' } }, hidden: [] }))
  }
  // A receipt design with a QR code (29 Nov 2026), used nowhere (other areas'
  // receipts stay as they are), and a test print of it on a printer of its
  // own, taken out after: the job then waits for no one, so no test's hub or
  // till collects it among the tickets it counts.
  const qrDesign = await step('receipt design with a QR code', () => post('/api/pos/print-designs', { kind: 'receipt', name: mark + ' QR receipt', layout: { blocks: [
    { id: 'q', type: 'qr', opts: { text: 'https://example.com/visit?loc={venue_name}&r={check_no}', width_mm: 30, ecc: 'M' } },
    { id: 'i', type: 'items', opts: {} }, { id: 't', type: 'totals', opts: {} },
  ] } }))
  const testPrinter = await step('test printer', () => post(`/api/pos/venues/${V}/printers`, { name: mark + ' Test printer', kind: 'receipt', host: '192.168.1.99', impact: true }))
  if (qrDesign && testPrinter) {
    await step('test print', () => post(`/api/pos/print-designs/${qrDesign.id}/test-print`, { printer_id: testPrinter.id }))
    await step('test printer gone', () => ok(c.delete(`/api/pos/printers/${testPrinter.id}`), 'delete test printer'))
  }
}
