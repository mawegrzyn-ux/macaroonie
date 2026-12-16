// src/reports/catalogue/forecast.js
//
// The sales forecast (docs/FORECAST.md 4.5 and 8.4; steps F2, F3 and F5,
// migrations 351, 353 and 354).
// No subject yet: a Forecast against actual subject with a starter is
// outstanding 202 (docs/claude/outstanding/forecast.md). Until then the
// forecast's tables carry their decisions here, so every table has one.
// `subjects` is empty rather than missing: a catalogue file with decisions
// must export subjects and an order (api/test/reports-catalogue.test.mjs).

/** Where this file comes in the catalogue (index.js gathers this folder by it). */
export const order = 128

export const subjects = []

/** The forecast's tables that no subject reads, and why (decisions.js gathers them). */
export const decisions = {
  // Each venue's forecast level, Delivery apps and Pepper's notes settings, and its parts of the day;
  // the days marked unusual or confirmed ordinary for Pepper's history (F3).
  settings: ['forecast_venue_settings', 'forecast_day_parts', 'forecast_day_marks'],
  out: {
    "the forecast's own records, read on the Forecast page; a report subject is outstanding 202": ['sales_forecasts', 'sales_forecast_saves', 'sales_forecast_proposals'],
    // Pepper's weekly notes and reviews (F5): model-written words about one venue's week, read on the Forecast page and by Pepper's tools.
    "Pepper's own words on a venue's week, read on the Forecast page and by Pepper's forecast tools": ['sales_forecast_notes'],
  },
}
