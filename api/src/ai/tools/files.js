// src/ai/tools/files.js
//
// Every staff tool file, imported by name. index.js gathers from this list
// instead of reading the folder at start-up: a folder read needs a
// top-level await, and two modules that each wait for the other while they
// load never finish (the report tools import the catalogue, which the app
// loads too). A new area's tool file is added here once; its tools, order,
// areas and prompt lines stay in its own file. pepper-tools-registry.test.mjs
// fails if one is left out.

import * as artifacts_ from './artifacts.js'
import * as backlog_ from './backlog.js'
import * as brand_ from './brand.js'
import * as briefing_ from './briefing.js'
import * as cash_ from './cash.js'
import * as costingChanges_ from './costingChanges.js'
import * as devices_ from './devices.js'
import * as done_ from './done.js'
import * as forecast_ from './forecast.js'
import * as forms_ from './forms.js'
import * as general_ from './general.js'
import * as hs_ from './hs.js'
import * as kitchen_ from './kitchen.js'
import * as kitchenNow_ from './kitchenNow.js'
import * as localInfo_ from './localInfo.js'
import * as locations_ from './locations.js'
import * as logins_ from './logins.js'
import * as loyalty_ from './loyalty.js'
import * as menus_ from './menus.js'
import * as orderingSetup_ from './orderingSetup.js'
import * as orders_ from './orders.js'
import * as purchasing_ from './purchasing.js'
import * as purchasingReturns_ from './purchasingReturns.js'
import * as recipeChanges_ from './recipeChanges.js'
import * as recipes_ from './recipes.js'
import * as reminders_ from './reminders.js'
import * as reportSchedules_ from './reportSchedules.js'
import * as reports_ from './reports.js'
import * as roles_ from './roles.js'
import * as rota_ from './rota.js'
import * as rules_ from './rules.js'
import * as scene_ from './scene.js'
import * as screens_ from './screens.js'
import * as site_ from './site.js'
import * as staff_ from './staff.js'
import * as stock_ from './stock.js'
import * as stockManage_ from './stockManage.js'
import * as tables_ from './tables.js'
import * as today_ from './today.js'
import * as vouchers_ from './vouchers.js'
import * as venue_ from './venue.js'
import * as work_ from './work.js'

export const FILES = [
  ['artifacts.js', artifacts_],
  ['backlog.js', backlog_],
  ['brand.js', brand_],
  ['briefing.js', briefing_],
  ['cash.js', cash_],
  ['costingChanges.js', costingChanges_],
  ['devices.js', devices_],
  ['done.js', done_],
  ['forecast.js', forecast_],
  ['forms.js', forms_],
  ['general.js', general_],
  ['hs.js', hs_],
  ['kitchen.js', kitchen_],
  ['kitchenNow.js', kitchenNow_],
  ['localInfo.js', localInfo_],
  ['locations.js', locations_],
  ['logins.js', logins_],
  ['loyalty.js', loyalty_],
  ['menus.js', menus_],
  ['orderingSetup.js', orderingSetup_],
  ['orders.js', orders_],
  ['purchasing.js', purchasing_],
  ['purchasingReturns.js', purchasingReturns_],
  ['recipeChanges.js', recipeChanges_],
  ['recipes.js', recipes_],
  ['reminders.js', reminders_],
  ['reportSchedules.js', reportSchedules_],
  ['reports.js', reports_],
  ['roles.js', roles_],
  ['rota.js', rota_],
  ['rules.js', rules_],
  ['scene.js', scene_],
  ['screens.js', screens_],
  ['site.js', site_],
  ['staff.js', staff_],
  ['stock.js', stock_],
  ['stockManage.js', stockManage_],
  ['tables.js', tables_],
  ['today.js', today_],
  ['vouchers.js', vouchers_],
  ['venue.js', venue_],
  ['work.js', work_],
]
