// src/ai/settings.js
//
// Per-tenant AI switches, the monthly allowance and each person's daily
// share of it (ai_settings, one row per tenant, no row = DEFAULTS), and the
// usage they are measured against (ai_usage per month and channel,
// ai_usage_people per person and day). Chats are paid by the platform, so
// the allowance counts both chat channels, in units: tokens weighted by
// price (usageUnits() in context.js). MCP calls are counted but not limited
// (the guest's or staff member's own AI app does the talking).
//
// web_search (migration 242): Pepper's staff chat may search the web (off
// until the group switches it on; chat.js adds the tool). Each search counts
// in the allowance like tokens do (usageUnits()).
//
// pictures_per_person, pictures_per_day (migration 396): how many pictures
// one person may ask the group's image makers for in PICTURE_WINDOW_MINUTES,
// and the whole group in a day (routes/aiImages.js). Pictures are counted in
// ai_usage under their own channel ('pictures'), with their cost as units,
// and never use up the chat allowance: the group's own key pays the maker.

import { withTenant } from '../config/db.js'
import { usageMonth, usageDay, unitsCost } from './context.js'
import { MONTHLY_UNITS } from '../../../shared/whatsapp.js'
import { PICTURE_WINDOW_MINUTES, PICTURES_PER_PERSON_MAX, PICTURES_PER_DAY_MAX } from '../../../shared/imageMakers.js'

export { chatConfigured } from './apiKey.js'

export const DEFAULTS = {
  guest_mcp_enabled:   true,
  guest_chat_enabled:  false,
  staff_enabled:       true,
  web_search:          false,
  monthly_token_limit: 2_000_000,
  person_daily_pct:    25,
  chat_retention_days: 90,
  voice_confirm:       false,
  pictures_per_person: 10,
  pictures_per_day:    100,
}

// What the API takes (SettingsBody in routes/ai.js): shared/imageMakers.js.
export { PICTURE_WINDOW_MINUTES, PICTURES_PER_PERSON_MAX, PICTURES_PER_DAY_MAX }

export async function getAiSettings(tenantId) {
  if (!tenantId) return { ...DEFAULTS }
  const [row] = await withTenant(tenantId, tx => tx`
    SELECT guest_mcp_enabled, guest_chat_enabled, staff_enabled, web_search, monthly_token_limit, person_daily_pct,
           chat_retention_days, voice_confirm, pictures_per_person, pictures_per_day
      FROM ai_settings WHERE tenant_id = ${tenantId}
  `)
  return row ? { ...row, monthly_token_limit: Number(row.monthly_token_limit) } : { ...DEFAULTS }
}

/** Upsert some settings fields for a tenant. */
export async function saveAiSettings(tenantId, fields) {
  const merged = { ...(await getAiSettings(tenantId)), ...fields }
  await withTenant(tenantId, tx => tx`
    INSERT INTO ai_settings (tenant_id, guest_mcp_enabled, guest_chat_enabled, staff_enabled, web_search,
                             monthly_token_limit, person_daily_pct, chat_retention_days, voice_confirm,
                             pictures_per_person, pictures_per_day)
    VALUES (${tenantId}, ${merged.guest_mcp_enabled}, ${merged.guest_chat_enabled},
            ${merged.staff_enabled}, ${merged.web_search}, ${merged.monthly_token_limit}, ${merged.person_daily_pct},
            ${merged.chat_retention_days}, ${merged.voice_confirm}, ${merged.pictures_per_person}, ${merged.pictures_per_day})
    ON CONFLICT (tenant_id) DO UPDATE SET
      guest_mcp_enabled   = EXCLUDED.guest_mcp_enabled,
      guest_chat_enabled  = EXCLUDED.guest_chat_enabled,
      staff_enabled       = EXCLUDED.staff_enabled,
      web_search          = EXCLUDED.web_search,
      monthly_token_limit = EXCLUDED.monthly_token_limit,
      person_daily_pct    = EXCLUDED.person_daily_pct,
      chat_retention_days = EXCLUDED.chat_retention_days,
      voice_confirm       = EXCLUDED.voice_confirm,
      pictures_per_person = EXCLUDED.pictures_per_person,
      pictures_per_day    = EXCLUDED.pictures_per_day,
      updated_at          = now()
  `)
  return getAiSettings(tenantId)
}

/** This month's usage rows plus the chat units the allowance applies to, the
 *  web searches made (the chats' and the local info captures'), and the
 *  pictures the image makers made with their units and cost in US dollars
 *  (an estimate at the makers' list prices). */
export async function monthUsage(tenantId) {
  const rows = await withTenant(tenantId, tx => tx`
    SELECT channel, requests, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, units, web_searches, pictures
      FROM ai_usage
     WHERE tenant_id = ${tenantId} AND month = ${usageMonth()}
  `)
  const channels = {}
  let chatUnits = 0, searches = 0
  for (const r of rows) {
    const c = {
      requests:           Number(r.requests),
      input_tokens:       Number(r.input_tokens),
      output_tokens:      Number(r.output_tokens),
      cache_read_tokens:  Number(r.cache_read_tokens),
      cache_write_tokens: Number(r.cache_write_tokens),
      units:              Number(r.units),
      web_searches:       Number(r.web_searches),
      pictures:           Number(r.pictures),
    }
    channels[r.channel] = c
    searches += c.web_searches
    if (r.channel === 'staff_chat' || r.channel === 'guest_chat') chatUnits += c.units
  }
  const pics = channels.pictures
  return {
    month: usageMonth(), channels, chat_units: chatUnits, web_searches: searches,
    pictures: pics?.pictures || 0, picture_units: pics?.units || 0, picture_cost: unitsCost(pics?.units || 0),
  }
}

/** Remaining chat units this month (0 or less = allowance used up). WhatsApp's
 *  guests have an allowance of their own, so they never use up the staff's. */
export async function chatUnitsLeft(tenantId, channel = null) {
  const [settings, usage] = await Promise.all([getAiSettings(tenantId), monthUsage(tenantId)])
  if (channel === 'guest_whatsapp') return MONTHLY_UNITS - (usage.channels.guest_whatsapp?.units || 0)
  return settings.monthly_token_limit - usage.chat_units
}

/** A person's daily share in units, or null when there is no cap. */
export const dailyShare = settings =>
  settings.person_daily_pct ? Math.floor(settings.monthly_token_limit * settings.person_daily_pct / 100) : null

/** What this person can still use today, or null when there is no cap. */
export async function personUnitsLeft(tenantId, userSub) {
  const settings = await getAiSettings(tenantId)
  const share = dailyShare(settings)
  if (share == null || !userSub) return null
  const [row] = await withTenant(tenantId, tx => tx`
    SELECT units FROM ai_usage_people WHERE tenant_id = ${tenantId} AND day = ${usageDay()} AND user_sub = ${userSub}
  `)
  return share - Number(row?.units || 0)
}

/** Each person's chat use this month and today, most first. */
export async function peopleUsage(tenantId) {
  const rows = await withTenant(tenantId, tx => tx`
    SELECT p.user_sub, max(p.user_email) AS user_email, max(u.full_name) AS full_name,
           sum(p.requests)::int AS requests, sum(p.units)::bigint AS units,
           COALESCE(sum(p.units) FILTER (WHERE p.day = ${usageDay()}), 0)::bigint AS today
      FROM ai_usage_people p
      LEFT JOIN users u ON u.tenant_id = p.tenant_id AND u.auth0_user_id = p.user_sub
     WHERE p.tenant_id = ${tenantId} AND p.day >= ${usageMonth()}
     GROUP BY p.user_sub
     ORDER BY sum(p.units) DESC
  `)
  return rows.map(r => ({
    user_sub: r.user_sub, name: r.full_name || r.user_email || 'Someone', email: r.user_email,
    requests: r.requests, units: Number(r.units), today: Number(r.today),
  }))
}
