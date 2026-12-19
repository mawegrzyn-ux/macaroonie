// shared/nav/testing.js: the Testing area's pages in the admin's search
// (docs/PARALLEL_WORK.md 3.6). The Testing page is for platform admins, so
// its record is search-only: never offered to the Navigation designer, and
// linked from the sidebar's platform list (AppShell's PLATFORM_NAV) and the
// search bar's Platform section (AskBar's PLATFORM_SECTION).

export const pages = [
  {
    path: '/testing', searchOnly: true,
    catalogOrder: 960,
    keywords: 'testing tests suites checks ci pipeline unit api test files coverage list',
    description: 'For platform admins: every test and check in the code, by suite, file and line.',
  },
]
