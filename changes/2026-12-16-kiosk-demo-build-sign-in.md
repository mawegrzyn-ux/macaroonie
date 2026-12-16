# Deploys work again: the kiosk designer demo builds with the sign-in renewal

- Every deploy since 14 Dec 2026 stopped at the admin build, so nothing merged since then (the sign-in renewal onwards) had reached the server. The kiosk designer demo on macaroonie.com/try/kiosk is built from the office's own pages with a stand-in for the office's API, and that stand-in lacked the three sign-in renewal functions the pages now use. It has them now: the demo has no sign-in, so they do nothing.
- The next deploy brings everything merged since 14 Dec at once, with its migrations.
- For developers: build the admin with `npm run build` (the office and the demo, as the deploy does), not `npx vite build` alone. CI doesn't run the deploy's builds yet (outstanding 287).
- No migration.
