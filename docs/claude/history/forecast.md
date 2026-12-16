# Sales forecast: what shipped

Completed work in this area, oldest first, as written at the time. Reference only: for how things work now read `docs/claude/areas/forecast.md` and the code. A later entry can supersede an earlier one. The plan is `docs/FORECAST.md`.

New entries: a few lines each (what shipped, the migration number, the date, where the code is). No test tallies.

- **Forecast F1: the forecast area and sales by channel, one reader** (16 Dec 2026, no migration; wave 1 of `docs/FORECAST.md`, after R0, S0 and A0) — the owner's ask (15 Dec 2026): "sales by channel (till, online, kiosk, etc) including imports like loyverse", shown in the Local info calendar and the base of the sales forecast. `salesByChannel()` in `api/src/services/channelSalesSvc.js` reads the till, kiosks, online orders, GloriaFood and the other till live, by day or half hour, with each day's final mark per channel; `shared/channelSales.js` holds the channels, who sees each, the grouping into days, parts and weeks, and compact money; `GET /api/forecast/sales` (`api/src/routes/salesForecast.js`) answers the calendar; `admin/src/components/forecast/shared.jsx` has `useDaySales()`, `CellSales` and `DaySales` for step L1. Docs → Sales forecast. The area itself: `areas.json`, `docs/claude/areas|history|outstanding/forecast.md`, `api/src/areas/forecast.js`, the fixture.
