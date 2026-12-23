// Runs the supplier order emails asked for so far (services/poEmailSvc.js): the
// tests have no notification worker, so a test that places or sends an order by
// email calls this for them to go, as the queue would.
export async function sendPoEmails(tenantId) {
  const { sweepPoEmails } = await import('../../src/services/poEmailSvc.js')
  return sweepPoEmails(null, { olderThan: 0, tenantId })
}
