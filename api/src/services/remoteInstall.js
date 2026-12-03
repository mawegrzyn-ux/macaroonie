// src/services/remoteInstall.js
//
// Macaroonie Remote for Windows (remote access, migration 239): the files a
// PC downloads. Like the venue hub's Windows installer (hub/install), nothing
// is downloaded but text: install.ps1 carries the program's source
// (remote/windows/MacaroonieRemote.cs) and compiles it on the PC with the C#
// compiler Windows has, so there is no program file to sign.
//
//   remoteInstallScript('ps1' | 'cmd', api)  the installer / the file to double-click, with the API's address
//   remoteSetupPage({ api })                  pos.<root>/remote: where to get it, and the Android app

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const FILES = { ps1: 'remote/windows/install.ps1', cmd: 'remote/windows/setup.cmd' }

export function remoteInstallScript(kind, api, { root = ROOT } = {}) {
  let text = fs.readFileSync(path.join(root, FILES[kind] || FILES.ps1), 'utf8')
  if (kind === 'ps1') {
    const cs = fs.readFileSync(path.join(root, 'remote/windows/MacaroonieRemote.cs'), 'utf8').replace(/\s+$/, '')
    // A single-quoted here-string ends at a line starting with '@.
    if (/^'@/m.test(cs)) throw new Error("MacaroonieRemote.cs can't have a line starting with '@")
    text = text.replace(/^__MACAROONIE_REMOTE_CS__$/m, () => cs)
  }
  text = text.replaceAll('__MACAROONIE_API__', api.replace(/\/+$/, ''))
  // cmd.exe misreads some lines of a file without Windows line endings.
  return kind === 'cmd' ? text.replace(/\r?\n/g, '\r\n') : text
}

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export function remoteSetupPage({ api }) {
  const a = escapeHtml(api.replace(/\/+$/, ''))
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Macaroonie Remote</title>
<style>
  body { margin: 0; background: #eceef1; color: #1a1a1a; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 640px; margin: 0 auto; padding: 32px 16px 48px; }
  h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; }
  h2 { font-size: 19px; margin: 0 0 12px; }
  p { margin: 0 0 10px; }
  .lead { color: #4b5563; margin-bottom: 20px; }
  .card { background: #fff; border: 1px solid #d1d5db; border-radius: 14px; padding: 20px; margin-bottom: 16px; }
  .first { border: 2px solid #630812; }
  .btn { display: inline-flex; align-items: center; min-height: 48px; padding: 0 22px; margin-bottom: 14px; border-radius: 10px; background: #630812; color: #fff; font-weight: 600; text-decoration: none; touch-action: manipulation; }
  .btn:focus-visible { outline: 3px solid #f4a7b9; outline-offset: 2px; }
  ol { margin: 0; padding-left: 22px; }
  li { margin-bottom: 6px; }
  code { background: #f3f4f6; border-radius: 6px; padding: 2px 6px; font-size: 14px; word-break: break-all; }
  .muted { color: #6b7280; font-size: 14px; margin: 12px 0 0; }
</style></head>
<body><main>
  <h1>Macaroonie Remote</h1>
  <p class="lead">Lets someone in Store tech &rarr; Remote access see and control this computer's screen, to help from a distance. Each session is recorded, and the computer shows who is connected.</p>
  <section class="card first" id="windows">
    <h2>Windows 10 or 11</h2>
    <a class="btn" href="/remote-api/windows/setup.cmd" download="macaroonie-remote-setup.cmd">Download Macaroonie Remote</a>
    <ol>
      <li>Open <b>macaroonie-remote-setup.cmd</b> from your downloads. If the browser asks, choose <b>Keep</b>.</li>
      <li>If Windows says <i>Windows protected your PC</i>, press <b>More info</b>, then <b>Run anyway</b>.</li>
      <li>Answer <b>Yes</b> when Windows asks to allow changes.</li>
      <li>It shows a six-letter code: type it in Store tech &rarr; Remote access &rarr; <b>Link a device</b>.</li>
    </ol>
    <p class="muted">Run it again to link this computer again, or to remove Macaroonie Remote. Without the download, in PowerShell as administrator: <code>irm ${a}/remote-api/windows/install.ps1 | iex</code></p>
  </section>
  <section class="card" id="android">
    <h2>Android tablets</h2>
    <p>Remote access is part of the Macaroonie app: tap five times in the top left corner, then <b>Remote support</b>. It shows the code to link.</p>
    <p class="muted">No app yet? Open <code>${a}/android</code> on the tablet.</p>
  </section>
</main></body></html>
`
}
