# Outstanding: dashboards

What is not built, known limits and follow-ups in this area (`docs/claude/areas/dashboards.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**38. Use level and dashboards per role — follow-ups** *(shipped with migration 229)*
- Use is offered on Checklists, Food safety logs and the H&S Action Log only. Other areas where a role may want the everyday work without the setup (Cash Recon days without settings, the rota without setup, online orders without ordering setup, purchasing ordering without the catalogue) still have only View / Manage, or their own split modules. *(Corrected 29 Nov 2026: Reports, Cash reconciliation, Stock and Purchasing offer Use too (`levelsOf()` in `api/src/config/modules.js`); Purchasing's Use fills in orders, sends them for approval and starts returns. The rota and online orders still have only View / Manage.)*
- Hiding a dashboard from a role tidies the tabs; it isn't access control for data (the widgets' own modules are). There's no per-person hiding, and a role made later sees every dashboard until someone unticks it.
- The built-in roles keep their defaults (Operator Manage, Viewer View on the H&S modules); nobody is moved to Use automatically.
- Browser checks ran in Chromium at 1280 / 1015 / 390 with a mouse; not tried on a real tablet.
