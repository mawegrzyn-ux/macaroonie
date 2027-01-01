// The bridge between the phone pages and the app (admin/src/lib/officeApp.jsx
// is the page's side). BRIDGE_SCRIPT runs in the page before it loads and
// makes window.MacaroonieOffice; each call posts { id, type, args } to the
// app, which answers through window.__macaOffice.reply(id, ok, value) (a
// failure's value is its message, or { message, error } for an error with a
// code, which the page's Error carries as `error`: 13 Dec 2026), and
// sends speech events through window.__macaOffice.event(id, name, value).
// makeHandler() is the app's side: it routes a message to the app's own
// services and says what to run in the page. Kept apart from App.js (no
// React Native here) so the tests can run it in Node.

export const BRIDGE_VERSION = 1

// Calls the page may make, and the service that answers each.
export const CALLS = {
  'auth.token':          s => s.auth.token(),
  'auth.user':           s => s.auth.user(),
  'auth.signIn':         s => s.auth.signIn(),
  'auth.signOut':        s => s.auth.signOut(),
  'push.token':          s => s.push.token(),
  'speech.speak':        (s, a) => s.speech.speak(a),
  'speech.stopSpeaking': s => s.speech.stopSpeaking(),
  'scan':                s => s.scanner.scan(),
  // The camera for a photo picked by the page's file input: Android refuses
  // the camera to an app that declares it until it has been granted, so a
  // Photo button did nothing until someone had opened the scanner.
  'camera.permission':   s => s.camera.permission(),
  // A picture or words shared to the app from another app (shareCore.js),
  // once: { kind: 'image', name, type, dataBase64, more } | { kind: 'text',
  // text } | { kind: 'refused', message } | null. Older builds have no
  // share part: the page feature-detects MacaroonieOffice.share.
  'share.take':          s => (s.share ? s.share.take() : null),
  // What a tap on a home screen widget asked for (startCore.js), once:
  // 'ask' | 'talk' | 'voice' | 'text' | null. Older builds have no start
  // part: the page feature-detects MacaroonieOffice.start (1 Jan 2027).
  'start.take':          s => (s.start ? s.start.take() : null),
  // A file the page made (a download), handed to the app to save or send
  // through the phone's share sheet (saveCore.js; 23 Dec 2026). Builds before
  // this have no files part: the page feature-detects MacaroonieOffice.files.
  'files.save':          (s, a) => s.files.save(a),
}

/** platform: 'android' | 'ios' (React Native's Platform.OS), shown to the page as MacaroonieOffice.platform. */
export function bridgeScript(version, platform = 'android') {
  return `(function () {
  if (window.MacaroonieOffice) return;
  var seq = 0, waiting = {}, listeners = {}, sharedListeners = [], startListeners = [];
  function post(msg) { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }
  function call(type, args) {
    return new Promise(function (resolve, reject) {
      var id = 'c' + (++seq);
      waiting[id] = { resolve: resolve, reject: reject };
      post({ id: id, type: type, args: args || {} });
    });
  }
  window.__macaOffice = {
    reply: function (id, ok, value) {
      var w = waiting[id]; if (!w) return; delete waiting[id];
      if (ok) { w.resolve(value); return; }
      var coded = !!value && typeof value === 'object';
      var e = new Error((coded ? value.message : value) || 'The app could not do that.');
      if (coded && typeof value.error === 'string') e.error = value.error;
      w.reject(e);
    },
    event: function (id, name, value) {
      var l = listeners[id]; if (!l) return;
      if (name === 'text' && l.onText) l.onText(value.text, !!value.final);
      if (name === 'error' && l.onError) l.onError(value);
      if (name === 'end') { delete listeners[id]; if (l.onEnd) l.onEnd(); }
    },
    shared: function () {
      sharedListeners.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
    },
    started: function () {
      startListeners.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
    }
  };
  window.MacaroonieOffice = {
    version: ${JSON.stringify(String(version || BRIDGE_VERSION))},
    platform: ${JSON.stringify(platform === 'ios' ? 'ios' : 'android')},
    auth: {
      token: function () { return call('auth.token'); },
      user: function () { return call('auth.user'); },
      signIn: function () { return call('auth.signIn'); },
      signOut: function () { return call('auth.signOut'); }
    },
    push: { token: function () { return call('push.token'); } },
    speech: {
      listen: function (o) {
        o = o || {};
        var id = 'l' + (++seq);
        listeners[id] = { onText: o.onText, onEnd: o.onEnd, onError: o.onError };
        post({ id: id, type: 'speech.listen', args: { lang: o.lang, continuous: !!o.continuous, hints: Array.isArray(o.hints) ? o.hints.slice(0, 300) : undefined } });
        return function () { post({ id: id, type: 'speech.stop', args: {} }); };
      },
      speak: function (o) { return call('speech.speak', o); },
      stopSpeaking: function () { return call('speech.stopSpeaking'); }
    },
    scanner: { scan: function () { return call('scan'); } },
    camera: { permission: function () { return call('camera.permission'); } },
    files: { save: function (o) { o = o || {}; return call('files.save', { name: o.name, type: o.type, dataBase64: o.dataBase64 }); } },
    share: {
      take: function () { return call('share.take'); },
      onShared: function (fn) {
        if (typeof fn !== 'function') return function () {};
        sharedListeners.push(fn);
        return function () { sharedListeners = sharedListeners.filter(function (f) { return f !== fn; }); };
      }
    },
    start: {
      take: function () { return call('start.take'); },
      onStart: function (fn) {
        if (typeof fn !== 'function') return function () {};
        startListeners.push(fn);
        return function () { startListeners = startListeners.filter(function (f) { return f !== fn; }); };
      }
    }
  };
})(); true;`
}

const js = v => JSON.stringify(v === undefined ? null : v)
export const replyScript = (id, ok, value) => `window.__macaOffice && window.__macaOffice.reply(${js(id)}, ${ok ? 'true' : 'false'}, ${js(value)}); true;`
/** Tells the page something was shared to the app; the page then calls share.take(). The notice holds no data. */
export const sharedScript = () => 'window.__macaOffice && window.__macaOffice.shared && window.__macaOffice.shared(); true;'
/** Tells the page a widget was tapped; the page then calls start.take(). */
export const startScript = () => 'window.__macaOffice && window.__macaOffice.started && window.__macaOffice.started(); true;'
export const eventScript = (id, name, value) => `window.__macaOffice && window.__macaOffice.event(${js(id)}, ${js(name)}, ${js(value)}); true;`

/**
 * The app's side. services: { auth, push, speech, scanner, camera, share, start, files } (speech.listen
 * takes { lang, continuous, hints, onText, onEnd, onError } and returns stop();
 * hints: the venue's own words, cleanHints());
 * run(script)
 * runs JavaScript in the page; allowed(url) says whether the page the
 * message came from may use the bridge. Returns handle(data, url).
 */
/** The venue's words a page asks the recogniser to expect: strings only, capped. */
export const MAX_HINTS = 300
export const HINT_MAX = 60
export function cleanHints(list) {
  if (!Array.isArray(list)) return undefined
  const out = list.filter(h => typeof h === 'string').map(h => h.trim()).filter(h => h && h.length <= HINT_MAX).slice(0, MAX_HINTS)
  return out.length ? out : undefined
}

export function makeHandler({ services, run, allowed }) {
  const stops = new Map()
  return async function handle(data, url) {
    let msg
    try { msg = JSON.parse(data) } catch { return }
    if (!msg || typeof msg.id !== 'string' || typeof msg.type !== 'string') return
    if (!allowed(url)) { run(replyScript(msg.id, false, 'Not on a Macaroonie page.')); return }
    if (msg.type === 'speech.listen') {
      const stop = services.speech.listen({
        lang: msg.args?.lang,
        continuous: !!msg.args?.continuous,
        hints: cleanHints(msg.args?.hints),
        onText: (text, final) => run(eventScript(msg.id, 'text', { text, final: !!final })),
        onError: message => run(eventScript(msg.id, 'error', String(message || 'Couldn\'t hear that.'))),
        onEnd: () => { stops.delete(msg.id); run(eventScript(msg.id, 'end', null)) },
      })
      stops.set(msg.id, stop)
      return
    }
    if (msg.type === 'speech.stop') { stops.get(msg.id)?.(); return }
    const fn = CALLS[msg.type]
    if (!fn) { run(replyScript(msg.id, false, 'The app doesn\'t know ' + msg.type + '.')); return }
    try {
      run(replyScript(msg.id, true, await fn(services, msg.args || {})))
    } catch (e) {
      // An error with a code the page reads keeps it (auth.token's SIGNED_OUT
      // or NO_SIGNAL, authCore.js): the page's Error gets it as `error`.
      const message = e?.message || String(e)
      run(replyScript(msg.id, false, typeof e?.error === 'string' ? { message, error: e.error } : message))
    }
  }
}
