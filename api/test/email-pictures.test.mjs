// Pictures that emails show come from another site than the page or app
// showing them: the office's email preview loads the logo from the tenant's
// site address, and a mail app loads it from wherever it runs. Helmet sends
// Cross-Origin-Resource-Policy: same-origin on every reply, and browsers
// refuse such a picture on another site, so the preview showed a broken
// logo. Uploaded files and template assets say cross-origin; API answers
// keep same-origin. (The voucher QR's own check is in vouchers-emails.)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { getApp, closeApp } from './support/app.mjs'
import { env } from '../src/config/env.js'

// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const name = 'email-pictures-' + randomUUID() + '.png'
const file = path.join(env.UPLOAD_DIR, name)

before(async () => {
  await mkdir(env.UPLOAD_DIR, { recursive: true })
  await writeFile(file, PNG)
})
after(async () => {
  await rm(file, { force: true })
  await closeApp()
})

const get = async (url, host = 'thaigarden.example.com') => (await getApp()).inject({ method: 'GET', url, headers: { host } })

test('an uploaded picture may be shown on another site', async () => {
  for (const host of ['thaigarden.example.com', 'office.example.com']) {
    const res = await get('/uploads/' + name, host)
    assert.equal(res.statusCode, 200, res.body)
    assert.equal(res.headers['content-type'], 'image/png')
    assert.equal(res.headers['cross-origin-resource-policy'], 'cross-origin', 'on ' + host)
  }
})

test('a template asset may be shown on another site', async () => {
  const res = await get('/template-assets/onethai/logo.png')
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['cross-origin-resource-policy'], 'cross-origin')
})

test('API answers stay same-origin', async () => {
  const res = await get('/api/health')
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin')
  const missing = await get('/uploads/' + randomUUID() + '.png')
  assert.equal(missing.statusCode, 404)
})
