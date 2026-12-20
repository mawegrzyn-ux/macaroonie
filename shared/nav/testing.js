// shared/nav/testing.js: the Testing area's pages in the admin's search
// (docs/PARALLEL_WORK.md 3.6). The Testing page is for platform admins, so
// its record is search-only: never offered to the Navigation designer, and
// linked from the sidebar's platform list (AppShell's PLATFORM_NAV) and the
// search bar's Platform section (AskBar's PLATFORM_SECTION).

export const pages = [
  {
    path: '/testing', searchOnly: true,
    catalogOrder: 960,
    keywords: 'testing tests suites checks ci pipeline unit api test files coverage list runs run deploys deploy github actions workflows simulator builds failing passing manual checks by hand trials evidence record a run printer devices',
    description: 'For platform admins: the tools that test Macaroonie on GitHub and their runs, every test and check in the code, and the checks done by hand with their evidence.',
  },
]
