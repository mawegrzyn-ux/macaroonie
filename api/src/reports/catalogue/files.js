// src/reports/catalogue/files.js
//
// Every file of this folder that exports `subjects`, imported by name. The
// index and decisions gather from this list (gather.js) instead of reading
// the folder at start-up: a folder read needs a top-level await, and two
// modules that each wait for the other while they load never finish (the
// report tools import the catalogue, and Pepper's tool list imports the
// report tools). A new area's file is added here once; its subjects and
// order stay in its own file. The catalogue test fails if one is left out.

import * as bookings from './bookings.js'
import * as cash from './cash.js'
import * as common from './common.js'
import * as forecast from './forecast.js'
import * as group from './group.js'
import * as kiosks from './kiosks.js'
import * as kitchen from './kitchen.js'
import * as local from './local.js'
import * as loyalty from './loyalty.js'
import * as menus from './menus.js'
import * as online from './online.js'
import * as pepper from './pepper.js'
import * as purchasing from './purchasing.js'
import * as recipes from './recipes.js'
import * as runs from './runs.js'
import * as safety from './safety.js'
import * as sales from './sales.js'
import * as scene from './scene.js'
import * as screens from './screens.js'
import * as staff from './staff.js'
import * as stock from './stock.js'
import * as till from './till.js'
import * as today from './today.js'
import * as usage from './usage.js'
import * as vouchers from './vouchers.js'
import * as website from './website.js'
import * as work from './work.js'

export const FILES = [
  ['bookings.js', bookings],
  ['cash.js', cash],
  ['common.js', common],
  ['forecast.js', forecast],
  ['group.js', group],
  ['kiosks.js', kiosks],
  ['kitchen.js', kitchen],
  ['local.js', local],
  ['loyalty.js', loyalty],
  ['menus.js', menus],
  ['online.js', online],
  ['pepper.js', pepper],
  ['purchasing.js', purchasing],
  ['recipes.js', recipes],
  ['runs.js', runs],
  ['safety.js', safety],
  ['sales.js', sales],
  ['scene.js', scene],
  ['screens.js', screens],
  ['staff.js', staff],
  ['stock.js', stock],
  ['till.js', till],
  ['today.js', today],
  ['usage.js', usage],
  ['vouchers.js', vouchers],
  ['website.js', website],
  ['work.js', work],
]
