// src/services/platformHost.js
//
// The platform's own hosts on PUBLIC_ROOT_DOMAIN (macaroonie.com):
//   apex  macaroonie.com (and www.)  the public platform page with the
//                                    register-interest form (routes/platformSite.js)
//   office office.macaroonie.com     the admin portal (nginx serves admin/dist)
//   ops    ops.macaroonie.com        the same admin build, opened on /mobile, so the
//                                    phone app installs as its own app on Android
//   pos    pos.macaroonie.com        the till app (pos/ build, served by routes/posSite.js)
//   kitchen kitchen.macaroonie.com   the kitchen screens: the same build, opened as the
//                                    kitchen app (kds.macaroonie.com forwards here)
//   kiosk  kiosk.macaroonie.com      the self-order kiosks: the same build, as the kiosk app
//   customerdisplay customerdisplay.macaroonie.com  the customer displays: the same build, as
//                                    the display app (display.macaroonie.com forwards here)
//   screens screens.macaroonie.com   the menu screens' player (screen/, served by
//                                    routes/screenSite.js)
//   installer installer.macaroonie.com  the admin build again, opened on /install: a
//                                    phone app for linking the devices at a venue
//                                    (served by routes/installerSite.js; migration 184)
//   loyalty loyalty.macaroonie.com   every tenant's loyalty web app at /<site slug>
//                                    (routes/loyaltySite.js; migration 211), beside
//                                    /loyalty on the tenant's own site
// Each device app has its own address so it installs as its own app and keeps
// its own pairing; the code a device shows can only become its address's
// kind (POST /pos-api/pairings).
// Tenant sites live on every other subdomain (routes/siteRenderer.js), which
// is why these names are in RESERVED_SUBDOMAINS.

import { env } from '../config/env.js'

export const OFFICE_SUBDOMAIN = 'office'
export const OPS_SUBDOMAIN = 'ops'
export const POS_SUBDOMAIN = 'pos'
export const KITCHEN_SUBDOMAIN = 'kitchen'
export const KIOSK_SUBDOMAIN = 'kiosk'
export const KDS_SUBDOMAIN = 'kds'          // forwards to kitchen.
export const DISPLAY_SUBDOMAIN = 'customerdisplay'
export const SCREENS_SUBDOMAIN = 'screens'
export const INSTALLER_SUBDOMAIN = 'installer'
export const LOYALTY_SUBDOMAIN = 'loyalty'

// The device app each host runs, as pos_devices.kind.
export const DEVICE_KIND_OF_HOST = { pos: 'terminal', kitchen: 'kds', kiosk: 'kiosk', customerdisplay: 'display' }
const SUBDOMAIN_OF_KIND = { terminal: POS_SUBDOMAIN, kds: KITCHEN_SUBDOMAIN, kiosk: KIOSK_SUBDOMAIN, display: DISPLAY_SUBDOMAIN }

const root = () => env.PUBLIC_ROOT_DOMAIN.toLowerCase()

/** 'apex' | 'office' | 'ops' | 'pos' | 'kitchen' | 'kiosk' | 'kds' | 'customerdisplay' | 'display' (forwards) | 'screens' | 'installer' | 'loyalty' | null for a Host header. */
export function platformHostKind(host) {
  if (!host) return null
  const h = String(host).split(':')[0].toLowerCase()
  if (h === root() || h === 'www.' + root()) return 'apex'
  if (h === OFFICE_SUBDOMAIN + '.' + root()) return 'office'
  if (h === OPS_SUBDOMAIN + '.' + root()) return 'ops'
  if (h === POS_SUBDOMAIN + '.' + root()) return 'pos'
  if (h === KITCHEN_SUBDOMAIN + '.' + root()) return 'kitchen'
  if (h === KIOSK_SUBDOMAIN + '.' + root()) return 'kiosk'
  if (h === KDS_SUBDOMAIN + '.' + root()) return 'kds'
  if (h === DISPLAY_SUBDOMAIN + '.' + root()) return 'customerdisplay'
  if (h === 'display.' + root()) return 'display'
  if (h === SCREENS_SUBDOMAIN + '.' + root()) return 'screens'
  if (h === INSTALLER_SUBDOMAIN + '.' + root()) return 'installer'
  if (h === LOYALTY_SUBDOMAIN + '.' + root()) return 'loyalty'
  return null
}

export function officeOrigin() {
  return `${env.PUBLIC_SITE_SCHEME}://${OFFICE_SUBDOMAIN}.${root()}`
}

export function posOrigin() {
  return `${env.PUBLIC_SITE_SCHEME}://${POS_SUBDOMAIN}.${root()}`
}

/** The address a device of this kind ('terminal' | 'kds' | 'kiosk' | 'display') opens. */
export function deviceOrigin(kind) {
  return `${env.PUBLIC_SITE_SCHEME}://${SUBDOMAIN_OF_KIND[kind] || POS_SUBDOMAIN}.${root()}`
}

export function screensOrigin() {
  return `${env.PUBLIC_SITE_SCHEME}://${SCREENS_SUBDOMAIN}.${root()}`
}

export function installerOrigin() {
  return `${env.PUBLIC_SITE_SCHEME}://${INSTALLER_SUBDOMAIN}.${root()}`
}

export function loyaltyOrigin() {
  return `${env.PUBLIC_SITE_SCHEME}://${LOYALTY_SUBDOMAIN}.${root()}`
}

export function opsOrigin() {
  return `${env.PUBLIC_SITE_SCHEME}://${OPS_SUBDOMAIN}.${root()}`
}
