// src/routes/aiImages.js — mounted at /api/ai/images
//
// Pepper makes pictures with an image maker (migration 336,
// shared/imageMakers.js, services/imageMakers.js). Under /api/ai so the
// longer proxy timeout for Pepper applies (rule 19): a picture takes up to a
// minute or two.
//
//   POST   /                    { prompt, provider?, shape?, name?, alt_text?, references? }
//          -> 201 { item, provider, provider_label, model, category, ms }
//          references: up to REFERENCES_MAX pictures to work from, each
//          { attachment_id } (one the caller attached in a Pepper chat) or
//          { media_item_id } (a Media library picture of the group); only a
//          maker that takes them is used (Grok draws from words only).
//          Asks the group's image maker (the one named, else its default)
//          for a picture, saves it to the Media library in the category
//          "Pepper pictures" (made when missing) and logs it in ai_images,
//          a failure too. Changing media (Website, Menus, Menu screens, Till
//          setup or Gift vouchers manage, as routes/media.js) + Pepper view,
//          Pepper on. The make_picture tool calls it after Confirm.
//   GET    /makers              -> { makers: [{ provider, label, short, model, is_default, references }] }
//          the group's makers that are switched on, never their keys.
//
// Platform admin (system mode, filtered by the tenant in the address):
//   GET    /platform/:tenantId                    the group's keys (hints only) and this month's pictures
//   PUT    /platform/:tenantId/:provider          { api_key?, model?, enabled?, is_default? }
//          a new key is checked with the maker first, then saved sealed
//   POST   /platform/:tenantId/:provider/test     checks the saved key
//   DELETE /platform/:tenantId/:provider          removes the key

import crypto from 'node:crypto'
import { z } from 'zod'
import { withTenant, systemSql, withSystem } from '../config/db.js'
import { requireAuth, requireAnyPermission, requirePermission, requirePlatformAdmin } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { getStorage } from '../services/storageSvc.js'
import { seal, unseal } from '../services/vault.js'
import { makePicture, checkMakerKey, MakerError, referencePicture } from '../services/imageMakers.js'
import { mediaBytes } from '../services/printDesignSvc.js'
import { loadOwnAttachment } from '../ai/attachments.js'
import { usageMonth, addUsage } from '../ai/context.js'
import { getAiSettings, PICTURE_WINDOW_MINUTES } from '../ai/settings.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'
import {
  IMAGE_MAKERS, IMAGE_MAKER_KEYS, IMAGE_SHAPES, PROMPT_MIN, PROMPT_MAX,
  imageMakerLabel, cleanModel, pickMaker, pictureFileName, keyHint, PICTURES_CATEGORY, PICTURE_MODULES,
  REFERENCES_MAX, noReferencesWords, pictureCost,
} from '../../../shared/imageMakers.js'

const MEDIA_MANAGE = requireAnyPermission(PICTURE_MODULES, 'manage')
// Each picture is charged to the group by the maker. Counted in ai_images
// (every attempt), in Postgres so every API process sees the same count, and
// for Pepper's own calls too: the route's rate limit lets in-process calls
// through (the internal header), and Pepper is this route's main caller.
// How many: the group's settings (pictures_per_person in
// PICTURE_WINDOW_MINUTES, pictures_per_day; migration 396, Pepper > Settings).
// Each picture the maker made is also counted in ai_usage (channel
// 'pictures') with its cost at the maker's list prices (pictureCost()).
const NO_MAKER = 'No image maker is set up for your group yet. Ask Macaroonie support to add one (ChatGPT, Gemini or Grok).'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const MakeBody = z.object({
  prompt:   z.string().trim()
    .min(PROMPT_MIN, 'Say a little more about the picture: at least ' + PROMPT_MIN + ' characters.')
    .max(PROMPT_MAX, 'That\'s too long: keep the instructions under ' + PROMPT_MAX + ' characters.'),
  provider: z.enum(IMAGE_MAKER_KEYS).nullable().optional(),
  shape:    z.enum(Object.keys(IMAGE_SHAPES)).default('square'),
  name:     z.string().trim().max(120).nullable().optional(),
  alt_text: z.string().trim().max(300).nullable().optional(),
  references: z.array(z.union([
    z.object({ attachment_id: z.string().uuid() }).strict(),
    z.object({ media_item_id: z.string().uuid() }).strict(),
  ])).max(REFERENCES_MAX, 'A picture can be made from at most ' + REFERENCES_MAX + ' others.').optional(),
})

/**
 * The pictures to work from, read and made ready for the maker: an
 * attachment must be the caller's own picture, a Media item the group's own
 * picture. [{ buffer, mimetype, name }]; a 404 or 422 says which one failed.
 */
async function loadReferences(req, refs) {
  const out = []
  for (const r of refs || []) {
    let name, bytes
    if (r.attachment_id) {
      const a = await loadOwnAttachment(req.tenantId, req.user?.sub || '', r.attachment_id)
      if (!a) throw httpError(404, 'The attached picture to work from wasn\'t found.')
      if (a.kind !== 'image') throw httpError(422, a.filename + ' isn\'t a picture, so a picture can\'t be made from it.')
      name = a.filename
      bytes = Buffer.from(a.data)
    } else {
      const [m] = await withTenant(req.tenantId, tx => tx`
        SELECT id, url, filename, mimetype FROM media_items WHERE id = ${r.media_item_id} AND tenant_id = ${req.tenantId}
      `)
      if (!m) throw httpError(404, 'The Media library picture to work from wasn\'t found.')
      if (!/^image\//.test(m.mimetype || '')) throw httpError(422, m.filename + ' is a video, so a picture can\'t be made from it.')
      name = m.filename
      // The file behind the group's own row, never an address a browser sent.
      bytes = await mediaBytes(m).catch(() => null)
      if (!bytes) throw httpError(422, 'Couldn\'t open ' + m.filename + ' in the Media library. Try again, or upload it again.')
    }
    const ready = await referencePicture(bytes)
    if (!ready) throw httpError(422, 'Couldn\'t read ' + name + ' as a picture to work from (a PNG, JPEG or WebP, not too big).')
    out.push({ ...ready, name })
  }
  return out
}

const KeyBody = z.object({
  api_key:    z.string().trim().min(20, 'That doesn\'t look like a whole key.').max(400, 'That\'s too long for a key.')
    .regex(/^\S+$/, 'A key has no spaces in it.').optional(),
  model:      z.string().trim().max(80).nullable().optional(),
  enabled:    z.boolean().optional(),
  is_default: z.boolean().optional(),
}).strict()

// sharp is loaded lazily, as in routes/media.js: a picture's size is kept
// when it can be read, and left out when sharp is missing.
let _sharp = null
async function loadSharp() {
  if (_sharp !== null) return _sharp
  try { const mod = await import('sharp'); _sharp = mod.default || mod } catch { _sharp = false }
  return _sharp
}
async function pictureSize(buffer) {
  const sharp = await loadSharp()
  if (!sharp) return { width: null, height: null }
  try {
    const meta = await sharp(buffer).metadata()
    return { width: meta.width || null, height: meta.height || null }
  } catch {
    return { width: null, height: null }
  }
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

function makerOut(k) {
  const m = IMAGE_MAKERS[k.provider]
  return { provider: k.provider, label: m.label, short: m.short, model: k.model || m.defaultModel, is_default: !!k.is_default, references: !!m.references }
}

// ── Platform admin ─────────────────────────────────────────
async function ownTenant(id) {
  if (!UUID.test(String(id || ''))) throw httpError(404, 'Tenant not found')
  const [t] = await systemSql`SELECT id, name FROM tenants WHERE id = ${id}`
  if (!t) throw httpError(404, 'Tenant not found')
  return t
}

function providerParam(p) {
  if (!IMAGE_MAKER_KEYS.includes(p)) throw httpError(404, 'That isn\'t an image maker Pepper knows.')
  return p
}

async function platformView(tenant) {
  const keys = await systemSql`
    SELECT provider, key_hint, model, enabled, is_default, updated_by, updated_at
      FROM ai_image_keys WHERE tenant_id = ${tenant.id}
  `
  const [month] = await systemSql`
    SELECT count(*) FILTER (WHERE ok)::int AS made, count(*) FILTER (WHERE NOT ok)::int AS failed
      FROM ai_images
     WHERE tenant_id = ${tenant.id} AND created_at >= ${usageMonth()}::date
  `
  const byProvider = Object.fromEntries(keys.map(k => [k.provider, k]))
  return {
    tenant: { id: tenant.id, name: tenant.name },
    month: { made: month?.made || 0, failed: month?.failed || 0 },
    makers: IMAGE_MAKER_KEYS.map(p => {
      const k = byProvider[p]
      const m = IMAGE_MAKERS[p]
      return {
        provider: p, label: m.label, short: m.short, default_model: m.defaultModel, models: m.models,
        has_key: !!k, key_hint: k?.key_hint || null, model: k?.model || null,
        enabled: k ? k.enabled : false, is_default: k ? k.is_default : false,
        updated_by: k?.updated_by || null, updated_at: k?.updated_at || null,
      }
    }),
  }
}

export default async function aiImageRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/makers', { preHandler: requirePermission('ai_assistant', 'view') }, async req => {
    const keys = await withTenant(req.tenantId, tx => tx`
      SELECT provider, model, is_default FROM ai_image_keys
       WHERE tenant_id = ${req.tenantId} AND enabled = true
    `)
    const ordered = IMAGE_MAKER_KEYS.map(p => keys.find(k => k.provider === p)).filter(Boolean)
    const def = pickMaker(ordered)
    return { makers: ordered.map(k => ({ ...makerOut(k), is_default: k.provider === def })), shapes: IMAGE_SHAPES }
  })

  app.post('/', {
    preHandler: [MEDIA_MANAGE, requirePermission('ai_assistant', 'view')],
    // A picture costs the group money at the maker: a few at a time.
    config: { rateLimit: { max: 20, timeWindow: '10 minutes' } },
  }, async (req, reply) => {
    const parsed = MakeBody.safeParse(req.body || {})
    if (!parsed.success) throw httpError(422, parsed.error.issues[0].message)
    const body = parsed.data
    await pepperOn(req.tenantId)

    const keys = await withTenant(req.tenantId, tx => tx`
      SELECT id, provider, api_key, model, is_default FROM ai_image_keys
       WHERE tenant_id = ${req.tenantId} AND enabled = true
    `)
    const withRefs = !!body.references?.length
    const picked = pickMaker(keys, body.provider || null, { references: withRefs })
    if (!picked) throw httpError(409, NO_MAKER)
    if (picked?.noReferences !== undefined) throw httpError(422, noReferencesWords(picked.noReferences, keys))
    if (typeof picked === 'object') {
      const have = IMAGE_MAKER_KEYS.filter(p => keys.some(k => k.provider === p)).map(p => IMAGE_MAKERS[p].short).join(', ')
      throw httpError(422, imageMakerLabel(picked.missing) + ' isn\'t set up for your group. It has: ' + have + '.')
    }
    const key = keys.find(k => k.provider === picked)
    const model = cleanModel(key.model) || IMAGE_MAKERS[picked].defaultModel
    const { pictures_per_person: perPerson, pictures_per_day: perDay } = await getAiSettings(req.tenantId)
    const [{ mine, in_group: group }] = await withTenant(req.tenantId, tx => tx`
      SELECT count(*) FILTER (WHERE user_sub = ${req.user?.sub || ''}
                                AND created_at > now() - make_interval(mins => ${PICTURE_WINDOW_MINUTES}))::int AS mine,
             count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS in_group
        FROM ai_images
       WHERE tenant_id = ${req.tenantId} AND created_at > now() - interval '1 day'
    `)
    if (mine >= perPerson) {
      throw httpError(429, 'You have asked for ' + perPerson + (perPerson === 1 ? ' picture' : ' pictures') + ' in the last ' + PICTURE_WINDOW_MINUTES + ' minutes, the most your group allows. Wait a few minutes, then ask again.')
    }
    if (group >= perDay) {
      throw httpError(429, 'Your group has asked for ' + perDay + (perDay === 1 ? ' picture' : ' pictures') + ' in the last day, the most it allows. Ask again later, or ask someone who manages ' + ASSISTANT_NAME + ' to allow more.')
    }
    // Read before the maker is asked: a picture that can't be used costs nothing.
    const references = withRefs ? await loadReferences(req, body.references) : []
    const started = Date.now()
    const log = (fields) => withTenant(req.tenantId, tx => tx`
      INSERT INTO ai_images (tenant_id, user_sub, user_email, provider, model, prompt, shape, media_item_id, ok, error, ms)
      VALUES (${req.tenantId}, ${req.user?.sub || null}, ${req.user?.email || null}, ${picked}, ${model},
              ${body.prompt}, ${body.shape}, ${fields.mediaItemId || null}, ${!!fields.ok}, ${fields.error || null}, ${Date.now() - started})
    `)

    let made
    try {
      made = await makePicture({ provider: picked, apiKey: unseal(key.api_key), model, prompt: body.prompt, shape: body.shape, references })
    } catch (err) {
      const message = err instanceof MakerError ? err.message : 'Couldn\'t make the picture: ' + (err?.message || 'unknown error')
      await log({ ok: false, error: message }).catch(e => req.log.warn({ err: e?.message }, 'ai_images log failed'))
      req.log.warn({ provider: picked, status: err?.status, err: err?.message }, 'Image maker failed')
      // A key the maker turned down is a setting to fix, not the caller's sign-in.
      const status = err instanceof MakerError ? (err.status === 401 ? 409 : err.status) : 502
      throw httpError(status, message)
    }

    // The maker has answered (and charged): counted in the usage with its
    // cost, whatever happens next. From here a failure is still logged, and
    // a file already stored is taken away again.
    await addUsage(req.tenantId, 'pictures', { pictures: 1, pictureUsd: pictureCost(picked, model, body.shape) })
    const hash = crypto.createHash('sha256').update(made.buffer).digest('hex')
    const filename = pictureFileName(body.name, body.prompt, made.mimetype)
    let stored = null
    let saved
    try {
      const { width, height } = await pictureSize(made.buffer)
      stored = await getStorage().put(req.tenantId, 'media', EXT[made.mimetype] || 'png', made.mimetype, made.buffer)
      saved = await withTenant(req.tenantId, async tx => {
        const [cat] = await tx`
          INSERT INTO media_categories (tenant_id, name)
          VALUES (${req.tenantId}, ${PICTURES_CATEGORY})
          ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name
          RETURNING id, name
        `
        const [row] = await tx`
          INSERT INTO media_items
            (tenant_id, category_id, scope, filename, url, storage_key, mimetype, bytes, width, height, hash, alt_text)
          VALUES
            (${req.tenantId}, ${cat.id}, 'shared', ${filename}, ${stored.url}, ${stored.key}, ${made.mimetype},
             ${made.buffer.length}, ${width}, ${height}, ${hash}, ${body.alt_text || null})
          RETURNING id, category_id, scope, filename, url, mimetype, bytes, width, height, alt_text, created_at
        `
        await tx`
          INSERT INTO ai_images (tenant_id, user_sub, user_email, provider, model, prompt, shape, media_item_id, ok, ms)
          VALUES (${req.tenantId}, ${req.user?.sub || null}, ${req.user?.email || null}, ${picked}, ${model},
                  ${body.prompt}, ${body.shape}, ${row.id}, true, ${Date.now() - started})
        `
        return { item: row, category: cat }
      })
    } catch (err) {
      const message = IMAGE_MAKERS[picked].short + ' made the picture, but it couldn\'t be saved to the Media library. Try again.'
      req.log.error({ err: err?.message, provider: picked }, 'Picture made but not saved')
      if (stored?.url) await getStorage().delete(stored.url).catch(() => {})
      await log({ ok: false, error: message + ' (' + String(err?.message || 'unknown').slice(0, 200) + ')' })
        .catch(e => req.log.warn({ err: e?.message }, 'ai_images log failed'))
      throw httpError(502, message)
    }
    const { item, category } = saved

    const out = {
      item, provider: picked, provider_label: IMAGE_MAKERS[picked].label, model,
      category: { id: category.id, name: category.name }, ms: Date.now() - started,
    }
    return reply.code(201).send(out)
  })

  // ── Platform admin: each group's image maker keys ──────────
  app.get('/platform/:tenantId', { preHandler: requirePlatformAdmin }, async req => {
    return platformView(await ownTenant(req.params.tenantId))
  })

  app.put('/platform/:tenantId/:provider', { preHandler: requirePlatformAdmin }, async req => {
    const tenant = await ownTenant(req.params.tenantId)
    const provider = providerParam(req.params.provider)
    const parsed = KeyBody.safeParse(req.body || {})
    if (!parsed.success) throw httpError(422, parsed.error.issues[0].message)
    const body = parsed.data
    let model
    if (body.model !== undefined) {
      const typed = String(body.model ?? '').trim()
      model = typed ? cleanModel(typed) : null
      if (typed && !model) throw httpError(422, 'A model name has letters, digits, dots, dashes, colons and slashes only.')
    }
    const [existing] = await systemSql`
      SELECT id, model FROM ai_image_keys WHERE tenant_id = ${tenant.id} AND provider = ${provider}
    `
    if (!existing && !body.api_key) throw httpError(422, 'Paste the group\'s ' + IMAGE_MAKERS[provider].short + ' key first.')
    let warning = null
    if (body.api_key) {
      const check = await checkMakerKey({ provider, apiKey: body.api_key, model: model !== undefined ? model : existing?.model })
      if (!check.ok) throw httpError(422, check.message)
      warning = check.warning || null
    }
    const by = req.user?.email || null
    await withSystem(async tx => {
      if (body.is_default === true) {
        await tx`UPDATE ai_image_keys SET is_default = false WHERE tenant_id = ${tenant.id} AND provider <> ${provider} AND is_default`
      }
      if (!existing) {
        // The group's first maker is its default.
        const [other] = await tx`SELECT 1 FROM ai_image_keys WHERE tenant_id = ${tenant.id} AND is_default LIMIT 1`
        await tx`
          INSERT INTO ai_image_keys (tenant_id, provider, api_key, key_hint, model, enabled, is_default, updated_by)
          VALUES (${tenant.id}, ${provider}, ${seal(body.api_key)}, ${keyHint(body.api_key)}, ${model ?? null},
                  ${body.enabled ?? true}, ${body.is_default ?? !other}, ${by})
        `
        return
      }
      await tx`
        UPDATE ai_image_keys SET
          api_key    = ${body.api_key ? seal(body.api_key) : tx`api_key`},
          key_hint   = ${body.api_key ? keyHint(body.api_key) : tx`key_hint`},
          model      = ${model !== undefined ? model : tx`model`},
          enabled    = ${body.enabled ?? tx`enabled`},
          is_default = ${body.is_default ?? tx`is_default`},
          updated_by = ${by},
          updated_at = now()
        WHERE id = ${existing.id} AND tenant_id = ${tenant.id}
      `
    })
    req.log.info({ by, tenant: tenant.id, provider, key: !!body.api_key }, 'Image maker key saved')
    return { ...(await platformView(tenant)), warning }
  })

  app.post('/platform/:tenantId/:provider/test', { preHandler: requirePlatformAdmin }, async req => {
    const tenant = await ownTenant(req.params.tenantId)
    const provider = providerParam(req.params.provider)
    const [k] = await systemSql`
      SELECT api_key, model FROM ai_image_keys WHERE tenant_id = ${tenant.id} AND provider = ${provider}
    `
    if (!k) return { ok: false, message: 'There is no key to check.' }
    let apiKey
    try { apiKey = unseal(k.api_key) } catch (err) { return { ok: false, message: err.message } }
    return checkMakerKey({ provider, apiKey, model: k.model })
  })

  app.delete('/platform/:tenantId/:provider', { preHandler: requirePlatformAdmin }, async req => {
    const tenant = await ownTenant(req.params.tenantId)
    const provider = providerParam(req.params.provider)
    await systemSql`DELETE FROM ai_image_keys WHERE tenant_id = ${tenant.id} AND provider = ${provider}`
    req.log.info({ by: req.user?.email || null, tenant: tenant.id, provider }, 'Image maker key removed')
    return platformView(tenant)
  })
}
