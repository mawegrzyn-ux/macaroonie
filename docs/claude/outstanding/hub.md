# Outstanding: hub

What is not built, known limits and follow-ups in this area (`docs/claude/areas/hub.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**35. Android app — follow-ups** *(shipped 27 Oct 2026, `android-app/`)*
- Not yet run on a real device (EAS builds work: expo.dev's Build from GitHub builds every platform with `production`, which makes an APK until the app goes on Google Play; the iOS build fails and can be cancelled): install the APK, pick each kind, link it, print a bill, scan a loyalty card, pull the network cable.
- The download (migration 213) is a copy a platform admin makes by pasting each new build's link: nothing notices a new EAS build by itself (an EAS build webhook could), and tablets already running the app aren't told about a newer one (install the new download over it). Reading expo.dev's build page for its .apk address is untested against the real page (blocked from the build environment); the Install / Download link always works. The copy is read into memory (up to 250 MB) and fetched while the admin waits (45 s).
- Printing goes through Android's print dialog (no silent printing); ticket printers belong on the venue hub. Device printers (`connection 'device'`) print through the same dialog, a batch at a time.
- QR scanning uses the web apps' `BarcodeDetector`, which Android WebView may not offer; a native scanner (expo-camera) behind the bridge would make it work everywhere.
- The hidden corner (five taps top left) has no PIN: anyone who knows it can switch a kiosk to the picker (it goes back by itself after a minute). Its taps also reach the page under it. Tablets on version 1.0 of the app don't have it until the 1.1 download is installed over them.
- Menu screens in the app (version 1.2) are tried only in Chromium with a stubbed bridge and with `expo prebuild`: not yet on a real Android TV box or smart TV (the leanback home screen tile, the remote's focus on the Picker, video autoplay with sound, the player's service worker inside the WebView). Sideloading on Android TV needs a file manager or a downloader app; there is no Play Store listing.
- No kiosk lock (Android app pinning or a device manager does it), no auto start after a reboot, no iPhone / iPad build, no app updates pushed by EAS Update (the web apps update themselves; the shell is updated by installing a new APK).
- A link inside an iframe on another domain is treated as top-level on Android (`isTopFrame` isn't sent there), so it is refused / opened in the browser.

**93. Hub: logos and QR codes as raster (29 Nov 2026) — not tried on a real printer** *(shipped 29 Nov 2026, migration 324; the till's side is item 92)*
- The ESC/POS (`GS v 0`, bands of 128 rows) and Star (`ESC * r A`, `ESC * r P 0`, `b n1 n2`, `ESC * r B`) bytes are checked byte for byte in `hub/test/raster.test.mjs` and the QR code read back from them decodes, but they have not been printed on an Epson, a clone or a Star printer. Old Star printers (TSP600, the first TSP700) may not take raster mode while in Star Line Mode: switch them to ESC/POS, or leave pictures off. Some cheap clones print bands with a thin white line between them; a smaller or larger band (`RASTER_BAND`) may suit them.
- A picture is sent as one block in the job: a 72 mm x 50 mm logo is about 29 KB of raster, slow on a 9600 baud serial printer (none are supported anyway) and a second or so on a cheap network printer.

**97. The hub's set-up and tickets after the offline flow switch (29 Nov 2026, no migration)**
- The hub's context still lists kitchen stations (`loadStations()`: sort_order, name), till staff (sort_order, name) and charge rules by orders that don't end on a unique column: two rows tied there that a scan returns the other way round change the version (a harmless set-up reload, not a re-decision). `printConfig()`'s lists and the kitchen config's lookups end on id since 29 Nov 2026.
- `hub_jobs` match by printer, kind, station, order and title (`printJobKey()`): a ticket whose title matches but whose dishes differ between the hub's decision and the cloud's (the same printer box, other dishes on it) counts as printed.
- The hub's status page doesn't show the flow in use or a switch waiting to go up.

**98. The hub following a kitchen flow its set-up hadn't got (29 Nov 2026, review fixes, no migration)**
- An office switch to a flow made or drawn moments ago waits at the hub (`flowWaiting`) until a set-up loaded after the hub heard of it: the hub keeps routing by the flow it followed before, and tries the set-up again each round. If the line drops in that window the hub trades on the old flow for the whole outage and the cloud decides those dishes again with the office's flow when they go up (deciding twice, outstanding 96).
- A set-up load that began before the hub heard of the switch and ends after it isn't trusted for it; the flow is taken at the next round's own load, one round later.
- A kitchen screen's switch the hub would refuse for want of a newer set-up waits at most 1.5 s for it (`SWITCH_SETUP_MS`), and only while the cloud answered the last round; a slower cloud leaves the old set-up and the refusal stands (the cook switches again).
- Links edited on the flow in use (not switched) still reach the hub at its next 30 s set-up load, as every other set-up change does (`hub.md`); only a switch, or a screen's switch it would refuse, loads it at once.
- The hub's status page and Store tech's hub row don't say that a switch from the office is waiting for the hub's set-up; the hub's status shows the failed set-up load as its error.

**100. The hub's own kitchen flow switch coming back (29 Nov 2026, second review fixes, no migration)**
- `follow()` still loads the set-up when the hub's own switch comes back from the cloud (its flow differs from `base.flow`), though the mirror takes that switch without it (`ownSwitchTaken()`): one set-up call more per switch, and a load that fails then shows as the hub's Set-up error until the next good load (30 s) although nothing waits.
- The hub's own switch is recognised by its flow and its event id in the reply, not its switched at: when the cloud also switched to that same flow after the hub's switch and before the reply, the base takes the cloud's stamp at once, set-up loaded or not (the hub has that flow; only links edited in the office in that window would be the old ones until the next load).
