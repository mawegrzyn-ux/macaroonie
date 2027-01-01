// src/config/env.js
import { isIP } from 'node:net'
import { z } from 'zod'

/**
 * An Auth0 host as .env holds it, made plain once: trimmed, without a
 * leading https:// or http://, without trailing slashes, lower case. ''
 * when empty. "https://Auth.Example.com/" and "auth.example.com" are the
 * same host, so neither refuses every sign-in.
 */
export function authHost(value) {
  return String(value ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').trim().toLowerCase()
}

/**
 * HOST as .env holds it, made plain once: trimmed, and 0.0.0.0 (every
 * interface) when unset or empty. An IP address or localhost is kept; anything
 * else is '', which the settings refuse at start: a machine name (tcsh exports
 * HOST as one) would bind wherever the name resolves, and an address with a
 * port or a scheme is a mistake.
 */
export function listenHost(value) {
  const host = String(value ?? '').trim()
  if (!host) return '0.0.0.0'
  return host === 'localhost' || isIP(host) ? host : ''
}

const schema = z.object({
  NODE_ENV:              z.enum(['development', 'production', 'test']).default('development'),
  // Unset: info in production, debug otherwise. The tests run with silent.
  LOG_LEVEL:             z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  PORT:                  z.coerce.number().default(3000),
  // The address server.js listens on, made plain by listenHost(). Unset: every
  // interface, as on the server, where nginx reaches the API on 127.0.0.1:3000
  // and the firewall keeps 3000 closed from outside. 127.0.0.1 (or localhost)
  // answers this computer only: the simulator's launchers give it to the APIs
  // they start with the test sign-in (outstanding 268).
  HOST:                  z.string().optional().transform(listenHost)
                           .refine(Boolean, 'an IP address (127.0.0.1 for this computer only, 0.0.0.0 for every interface) or localhost'),

  // PostgreSQL
  DATABASE_URL:          z.string().url(),

  // Redis (BullMQ + hold sweep)
  REDIS_URL:             z.string().default('redis://localhost:6379'),
  // BullMQ's key prefix. Two runs on one Redis (a test run beside a dev
  // server, two agents' test runs) keep their queues apart with their own
  // prefix or their own Redis database (scripts/test-env.sh sets both).
  QUEUE_PREFIX:          z.string().default('bull'),

  // Auth0. AUTH0_DOMAIN is the tenant's own domain (e.g.
  // obscurekitty.uk.auth0.com): the key set and the Management API are read
  // there, and tokens issued on it are accepted. AUTH0_CUSTOM_DOMAIN
  // (optional, e.g. auth.macaroonie.com) is an Auth0 custom domain on the
  // same tenant: tokens issued on it are accepted too (middleware/auth.js
  // allowedIssuers()). Both made plain by authHost(); empty is unset.
  AUTH0_DOMAIN:          z.string().transform(authHost),
  AUTH0_CUSTOM_DOMAIN:   z.string().optional().transform(v => authHost(v) || undefined),
  AUTH0_AUDIENCE:        z.string(),           // API identifier in Auth0

  // Auth0 Management API (for team invites). All optional —
  // if unset, /team/invite creates a local row only and the operator
  // must invite the user via the Auth0 dashboard.
  AUTH0_MGMT_CLIENT_ID:     z.string().optional(),
  AUTH0_MGMT_CLIENT_SECRET: z.string().optional(),
  AUTH0_INVITE_CLIENT_ID:   z.string().optional(), // SPA client_id users land in after accepting

  // Stripe: card payments for online ordering, booking deposits and
  // Stripe card machines through the group's own Stripe account (Connect,
  // migration 215, services/stripeConnect.js): the platform's secret and
  // publishable keys and its Connect webhook endpoint's signing secret.
  // All three can be saved on the Platform page instead (Payments), which
  // wins over these.
  STRIPE_SECRET_KEY:             z.string().optional(),
  STRIPE_PUBLISHABLE_KEY:        z.string().optional(),
  STRIPE_CONNECT_WEBHOOK_SECRET: z.string().optional(),

  // Email (SendGrid)
  SENDGRID_API_KEY:      z.string().optional(),
  EMAIL_FROM:            z.string().email().default('noreply@macaroonie.com'),
  // Who gets an email for each register-interest form on the platform page
  // (routes/platformSite.js). Unset = stored only (Platform page lists them).
  INTEREST_NOTIFY_EMAIL: z.string().email().optional(),

  // Website CMS — file uploads + subdomain serving
  UPLOAD_DIR:            z.string().default('/home/ubuntu/app/uploads'),
  // Files only signed-in routes hand out (services/privateStore.js): report
  // files kept for past runs and schedules. Outside the app's folder, so the
  // deploy's clean-up never touches it and nginx never serves it.
  PRIVATE_DIR:           z.string().default('/home/ubuntu/macaroonie-private'),
  PUBLIC_ROOT_DOMAIN:    z.string().default('macaroonie.com'),
  PUBLIC_SITE_SCHEME:    z.enum(['http', 'https']).default('https'),

  // Apify (review scraper)
  APIFY_API_KEY:         z.string().optional(),
  // AI chat (migration 148). Unset = the assistant and the website chat are
  // off; the MCP connectors work without it (the client's AI does the talking).
  ANTHROPIC_API_KEY:     z.string().optional(),
  // Pepper's image makers (migration 336): every maker's calls go to this
  // address instead of its own (tests' stand-in, or a proxy). Unset in
  // production: each maker's own API. The keys are per group, sealed.
  AI_IMAGE_BASE_URL:     z.string().url().optional(),
  // Seals stored integration keys (services/vault.js, migration 179): 32
  // bytes, base64 or hex. Required in production; the deploy adds one to
  // api/.env when missing (scripts/ensure-secrets-key.sh). Back it up with
  // the .env: without it the stored keys can't be read.
  SECRETS_KEY:           z.string().optional(),
  // The main model, and the everyday one chats start on (src/ai/chat.js
  // moves a chat to the main model for files, big jobs and long chats).
  // AI_MODEL_FAST empty (or the same as AI_MODEL) = every chat on AI_MODEL.
  AI_MODEL:              z.string().default('claude-opus-5-5'),
  AI_MODEL_FAST:         z.string().default('claude-haiku-5-5'),
  AI_EFFORT:             z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),

  // WhatsApp (migration 434): Meta's Graph API, with its version. Changed when
  // Meta retires the version, or to test against a stand-in; keys are per
  // number, saved sealed on the Guest chats page.
  WHATSAPP_API_URL:      z.string().url().default('https://graph.facebook.com/v24.0'),

  // Whether a delivery postcode exists (services/postcodeCheck.js): free, no
  // key. Tests and browser checks reach nothing unless they start a stand-in.
  POSTCODES_API_URL:     z.string().url().default(process.env.NODE_ENV === 'test' ? 'http://127.0.0.1:9' : 'https://api.postcodes.io'),

  // A delivery postcode's addresses (services/addressLookup.js): Ideal
  // Postcodes, on each group's own key, saved in Online ordering setup. Tests
  // and browser checks reach nothing unless they start a stand-in.
  IDEAL_POSTCODES_API_URL: z.string().url().default(process.env.NODE_ENV === 'test' ? 'http://127.0.0.1:9' : 'https://api.ideal-postcodes.co.uk/v1'),

  // Text messages (services/textProviders/twilio.js): Twilio, on each group's
  // own account, saved on the Texts page. Tests and browser checks reach
  // nothing unless they start a stand-in.
  TWILIO_API_URL:        z.string().url().default(process.env.NODE_ENV === 'test' ? 'http://127.0.0.1:9' : 'https://api.twilio.com'),

  // Loyverse POS API (migration 154). Only changed for testing against a
  // stand-in server; tokens are per tenant, saved in Cash Recon settings.
  LOYVERSE_API_URL:      z.string().url().default('https://api.loyverse.com/v1.0'),

  // Square (sales import phase 5): Sign in with Square on the Integrations
  // page, only when both are set (an app on Square's developer site; a
  // sandbox app's id starts with "sandbox-"). Without them a Square account
  // is connected by pasting its access token.
  SQUARE_APPLICATION_ID:     z.string().optional(),
  SQUARE_APPLICATION_SECRET: z.string().optional(),

  // GloriaFood Accepted Orders API (poll). Only changed to test against a
  // stand-in server; keys are per venue, saved in Cash Recon settings.
  GLORIAFOOD_API_URL:    z.string().url().default('https://pos.globalfoodsoft.com'),
  // Wallet cards for loyalty (migration 211, services/walletSvc.js): Apple's
  // push service for pass updates, Google Wallet's API and token address.
  // Only changed to test against stand-in servers.
  APPLE_APNS_URL:        z.string().url().default('https://api.push.apple.com'),
  GOOGLE_WALLET_API_URL: z.string().url().default('https://walletobjects.googleapis.com'),
  GOOGLE_OAUTH_TOKEN_URL: z.string().url().default('https://oauth2.googleapis.com/token'),

  // Open-Meteo for local info weather captures (migration 240,
  // services/localInfoSvc.js): keyless. Only changed to test against
  // stand-in servers.
  OPEN_METEO_URL:         z.string().url().default('https://api.open-meteo.com'),
  OPEN_METEO_GEOCODE_URL: z.string().url().default('https://geocoding-api.open-meteo.com'),

  // The Testing page's GitHub client (migration 374, api/src/testing/
  // github.js): a stand-in server's address for the API tests and the
  // browser check. Read only under NODE_ENV=test: in production the client
  // always calls https://api.github.com, whatever this says.
  GITHUB_API_URL:         z.string().url().optional(),

  // Card machines on the till and kiosks (migration 193,
  // services/cardMachines/). The URLs are only changed to test against
  // stand-in servers; keys are per tenant, saved in Store tech. Dojo gives
  // a software house id (and a reseller id) to the till software, so those
  // two are the platform's, sent with every Dojo call when set.
  DOJO_API_URL:          z.string().url().default('https://api.dojo.tech'),
  DOJO_SOFTWARE_HOUSE_ID: z.string().optional(),
  DOJO_RESELLER_ID:      z.string().optional(),
  STRIPE_API_URL:        z.string().url().default('https://api.stripe.com'),
  SUMUP_API_URL:         z.string().url().default('https://api.sumup.com'),
  // SumUp's affiliate app id and key (SumUp's Affiliate Keys page), the
  // platform's like Dojo's ids: a reader checkout carries the payment's id
  // with them, so a sale whose answer was lost is found, never started twice.
  SUMUP_AFFILIATE_APP_ID: z.string().optional(),
  SUMUP_AFFILIATE_KEY:    z.string().optional(),

  // The report builder (docs/REPORTS.md 7.2): its own connections, and the
  // database's cost estimate above which a report is refused before it runs
  // (on screen; exports and scheduled runs get ten times as much).
  REPORT_POOL_SIZE:      z.coerce.number().int().min(1).max(10).default(4),
  REPORT_MAX_COST:       z.coerce.number().positive().default(3000000),

  // Storage driver — 'local' writes to UPLOAD_DIR, 's3' writes to an
  // S3-compatible bucket (AWS S3, DigitalOcean Spaces, Cloudflare R2, …).
  STORAGE_DRIVER:        z.enum(['local', 's3']).default('local'),
  S3_BUCKET:             z.string().optional(),
  S3_REGION:             z.string().optional(),
  S3_ENDPOINT:           z.string().optional(),        // e.g. https://fra1.digitaloceanspaces.com
  S3_PUBLIC_URL_BASE:    z.string().optional(),        // e.g. https://cdn.macaroonie.com
  S3_ACCESS_KEY_ID:      z.string().optional(),
  S3_SECRET_ACCESS_KEY:  z.string().optional(),
  S3_FORCE_PATH_STYLE:   z.coerce.boolean().default(false),
})

const parsed = schema.safeParse(process.env)

if (!parsed.success) {
  console.error('❌  Invalid environment variables:')
  console.error(parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const env = parsed.data
