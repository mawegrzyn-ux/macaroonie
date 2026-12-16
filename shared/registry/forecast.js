// shared/registry/forecast.js: the forecast area's business objects
// (shared/registry/index.js says what a record holds). Added with Pepper's
// first forecast tool (step F5, outstanding 213).

export const objects = [
  {
    key: 'forecast.figures', label: 'Sales forecast', plural: 'Sales forecasts', words: ['forecast', 'sales target', 'budget', 'projection'],
    table: 'sales_forecasts', subjects: [],
    page: '/forecast',
    open: { page: '/forecast', with: ['venue', 'week'] },
    actions: ['set_sales_forecast'],
    forms: [],
  },
]

export const notObjects = {}
