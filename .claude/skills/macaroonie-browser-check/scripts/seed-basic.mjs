// Harness seed: empty the harness database, make tenants A and B, and fill A
// with every area's fixtures (the same rows the cross-tenant sweep uses). Copy
// this file to the scratchpad and add the rows the check needs through the API
// (as(A.owner, ids.a).post(...)), then print the ids it reads as the last line.
// Run from api/ by start.sh: node --import ./test/support/register.mjs <this>
const root = process.env.HARNESS_REPO + '/api'
const { as, ok, sql, closeApp } = await import(root + '/test/support/app.mjs')
const { resetAndSeed, A } = await import(root + '/test/support/seed.mjs')
const { fillTenant } = await import(root + '/test/support/fixtures.mjs')

const ids = await resetAndSeed()
const filled = await fillTenant(A.owner, ids.a)
if (filled.failed?.length) console.error('fixture steps that failed:', JSON.stringify(filled.failed).slice(0, 2000))

// Example of an extra row made the way the page makes it:
// const owner = as(A.owner, ids.a)
// const venue = await ok(owner.post('/api/venues', { name: 'Zqx Soho', slug: 'zqx-soho-h', timezone: 'Europe/London', currency: 'GBP' }))
void as; void ok; void sql

console.log(JSON.stringify({ a: ids.a, b: ids.b, venue: filled.ids?.venue ?? null, ids: filled.ids }))
await closeApp()
process.exit(0)
