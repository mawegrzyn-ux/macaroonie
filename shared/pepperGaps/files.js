// shared/pepperGaps/files.js: each area's file, by name (CLAUDE.md rule 31). A new area
// adds its file here; shared/test/pepperGaps.test.mjs fails while a file in this
// folder is left out.

import * as bookings from './bookings.js'
import * as cash from './cash.js'
import * as core from './core.js'
import * as dashboards from './dashboards.js'
import * as display from './display.js'
import * as emails from './emails.js'
import * as forecast from './forecast.js'
import * as hs from './hs.js'
import * as hub from './hub.js'
import * as kiosk from './kiosk.js'
import * as kitchen from './kitchen.js'
import * as localInfo from './local-info.js'
import * as loyalty from './loyalty.js'
import * as menus from './menus.js'
import * as ordering from './ordering.js'
import * as pepper from './pepper.js'
import * as purchasing from './purchasing.js'
import * as recipes from './recipes.js'
import * as reports from './reports.js'
import * as rota from './rota.js'
import * as scene from './scene.js'
import * as screens from './screens.js'
import * as shell from './shell.js'
import * as stock from './stock.js'
import * as testing from './testing.js'
import * as texts from './texts.js'
import * as till from './till.js'
import * as vouchers from './vouchers.js'
import * as website from './website.js'
import * as work from './work.js'

export const FILES = [
  ['bookings', bookings],
  ['cash', cash],
  ['core', core],
  ['dashboards', dashboards],
  ['display', display],
  ['emails', emails],
  ['forecast', forecast],
  ['hs', hs],
  ['hub', hub],
  ['kiosk', kiosk],
  ['kitchen', kitchen],
  ['local-info', localInfo],
  ['loyalty', loyalty],
  ['menus', menus],
  ['ordering', ordering],
  ['pepper', pepper],
  ['purchasing', purchasing],
  ['recipes', recipes],
  ['reports', reports],
  ['rota', rota],
  ['scene', scene],
  ['screens', screens],
  ['shell', shell],
  ['stock', stock],
  ['testing', testing],
  ['texts', texts],
  ['till', till],
  ['vouchers', vouchers],
  ['website', website],
  ['work', work],
]
