# Remote access: see and control venue tablets and PCs from Store tech

- **Store tech → Remote access** lists a location's Android tablets and Windows PCs that can be seen and controlled from the office, whether each is online and who is connected, and a record of every session (who, which device, view only or control, how long, how it ended).
- **Link a device**: a PC or tablet shows a six-letter code; type it, name the device and choose **Ask first** (the person at it taps Allow) or **Don't ask** (the session starts at once). The cog renames it, changes that choice, links it again with a new code (keeping its name) or removes it (asks first).
- **Connect** opens the device's screen in the browser: click, right click, drag, scroll and type on it; Type text sends words in one go; a tablet gets Back, Home, Recent apps and Notifications, a PC Ctrl+Alt+Del and a picker for its screens; picture quality and full screen. **View only** sends nothing. Disconnect, or leaving the page, ends it.
- The device always shows who is connected, with **Stop**. One person at a time per device.
- **Windows PCs**: Macaroonie Remote, downloaded from pos.macaroonie.com/remote (or one PowerShell command). It runs as the Windows service *Macaroonie remote*, so sign-in screens, the lock screen and Windows permission prompts can be seen and used. Windows 10 and 11.
- **Android tablets**: in the Macaroonie Player app (version 1.4), five taps in the top left corner, then **Remote support**. Control needs Macaroonie switched on in the tablet's accessibility settings (the app takes you there); Android asks someone to tap Start now when sharing starts, unless **Keep screen sharing on** is used (until the tablet restarts).
- Who can do what: View sees devices and sessions, Use connects, Manage links, changes and removes devices. Owners and admins manage it to start with.
- Not yet tried on a real Android tablet or a real venue PC (tested with the real tablet agent against a pretend Android, and Macaroonie Remote on GitHub's Windows machines).
- Migration 239 (`remote_agents`, `remote_pairings`, `remote_sessions`, module `remote_access`, menu link).
