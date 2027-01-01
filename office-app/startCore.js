// What a tap on a home screen widget starts (widgets/, Android): the rules,
// kept apart from App.js (no React Native here) so the tests can run them in
// Node. A button opens the app with macaroonie-office://start/<what>?at=<ms>
// (WidgetStartActivity.java).
//
//   ask, talk     Pepper, ready to type or listening          } the page does these
//   voice, text   Capture, listening or ready to type         } (start.take(), bridge.js)
//   photo, phone  the camera or the phone's pictures, opened by the app: a web
//                 page may only open either on a tap of its own. The picture
//                 then goes into Capture as one shared to the app does
//                 (shareCore.js)
//
// Any app or web page can open such an address, so it only ever says which
// of these to open: never any words, never a send. Nothing in it is passed on.

import { pictureName } from './shareCore.js'

export const PAGE_STARTS = ['ask', 'talk', 'voice', 'text']
export const PICTURE_STARTS = ['photo', 'phone']

/**
 * How old an address may be. Android hands the app the last one again when
 * it is opened from Recents after being closed: an old one opens nothing. A
 * slow phone may need some seconds from the tap until the app reads it.
 */
export const START_FRESH_MS = 60 * 1000

export const NO_CAMERA = 'Macaroonie Office needs the camera to take a photo. Allow it in the phone\'s settings, or pick a picture with From phone.'

/** What an address starts, or null: not a start, one we don't know, or an old one. */
export function startFrom(url, { scheme = 'macaroonie-office', now = Date.now() } = {}) {
  const m = /^([a-z][a-z0-9+.-]*):\/\/start\/([a-z]{1,20})\?at=(\d{1,16})$/.exec(String(url || ''))
  if (!m || m[1] !== scheme) return null
  const age = now - Number(m[3])
  // A little ahead is a clock set back between the tap and now.
  if (age > START_FRESH_MS || age < -START_FRESH_MS) return null
  return PAGE_STARTS.includes(m[2]) || PICTURE_STARTS.includes(m[2]) ? m[2] : null
}

/** One address starts one thing: the app may be told of the same one twice (at start, and as an event). */
export function createStarts({ scheme, now = () => Date.now() } = {}) {
  let last = null
  return {
    /** What to start for this address, once. */
    take(url) {
      if (!url || url === last) return null
      const what = startFrom(url, { scheme, now: now() })
      if (what) last = url
      return what
    },
    /** This one is dealt with already. */
    skip(url) { last = url || last },
  }
}

/**
 * The picture in the camera's or the picker's answer, as whatWasShared()
 * (shareCore.js) gives a shared one, for readShared(); null when the person
 * backed out.
 */
export function pickedPicture(answer) {
  const a = !answer || answer.canceled ? null : answer.assets?.[0]
  return a?.uri ? { kind: 'image', uris: [a.uri], name: pictureName(a.fileName), more: 0 } : null
}
