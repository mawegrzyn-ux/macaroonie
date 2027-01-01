// When the office and the phone app start afresh to pick up a new version, the
// part with no browser in it: newVersion.js watches and acts on it. Tested in
// api/test/shell-new-version.test.mjs. No imports: the API's tests read it.

/** A page nobody has touched for this long can start afresh where it is. */
export const IDLE_MS = 10 * 60_000
/** Back on screen after being away this long, before anyone touches it, likewise. */
export const AWAY_MS = 5 * 60_000

/** The app's own script in a page's HTML ("/assets/index-Bx1.js"), or null. */
export function mainScript(html) {
  const tag = String(html ?? '').match(/<script\b[^>]*\btype=["']?module["']?[^>]*>/gi)?.find(t => /\bsrc=["']?\/assets\//i.test(t))
  return tag?.match(/\bsrc=["']?(\/assets\/[^"'\s>]+)/i)?.[1] ?? null
}

/** Whether the server has another copy than the one running. Unknown either side is no. */
export const isNewer = (running, served) => !!running && !!served && running !== served

/**
 * Whether to start afresh now. Nothing that matters is lost by it: what is on
 * screen is read again, and what isn't saved holds it back.
 *   ready    a newer copy is there
 *   busy     work not saved, a window open, a save on its way, Pepper open, or
 *            a person on a shared device (a fresh start would lock it)
 *   moved    a link was just tapped and the next page is opening
 *   typed    something was typed on this page, kept or not
 *   idleMs   since the last tap or key
 *   awayMs   how long the app was off the screen, when nobody has touched it
 *            since it came back; null otherwise
 */
export function startAfresh({ ready, busy, moved = false, typed = false, idleMs = 0, awayMs = null }) {
  if (!ready || busy) return false
  if (moved) return true
  return !typed && (idleMs >= IDLE_MS || (awayMs != null && awayMs >= AWAY_MS))
}

/** A part of the app that couldn't be fetched: after an update the old copy's files are gone. Chrome's, Safari's and Firefox's words. */
export const isMissingPart = message =>
  /dynamically imported module|importing a module script failed|unable to preload css/i.test(String(message ?? ''))
