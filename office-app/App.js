// Macaroonie Office: the staff app for phones (OUTSTANDING 44 item 13,
// docs/PEPPER_FIRST.md 4.8, way C: a native shell around the existing phone
// pages). It signs in natively (auth.js: Auth0 in the phone's browser), then
// shows the phone pages of the admin (ops.<root>/mobile: Today, the cash-up,
// wages, orders, Pepper and the rest) in a web view, so they change with
// every deploy and never need a new build of this app. Before a page loads
// the app puts a bridge on it (bridge.js), which the pages use for what a web
// page can't do well inside an app:
//   - sign-in: the access token, refreshed here (admin/src/lib/officeApp.jsx)
//   - push: the app's Expo push token, for the Today task notices
//     (admin/src/lib/push.js; api/src/services/notices.js sends them)
//   - speech: the phone's own recognition and voice, for Pepper's dictation
//     and talk mode (admin/src/lib/speech.js)
//   - a barcode scanner (Scanner.js), for the order form's Scan button
//   - share: a picture (or a link or a note) shared to the app from the
//     gallery or another app, kept until the page takes it into Capture
//     (shareCore.js; Android only for now)
//   - start: what a tap on a home screen widget asked for (startCore.js,
//     widgets/; Android only), kept until the page takes it. The camera and
//     the phone's pictures are opened here, and go into Capture as a share
//   - files: a download the page made (a chat export, a card's CSV or PNG, a
//     slide deck), which a web view can't save itself: written to the app's
//     cache and handed to the phone's share sheet to save or send
//     (saveCore.js; 23 Dec 2026)
// Links off our two hosts open in the phone's browser; the back button goes
// back in the pages. Android and iPhone from the same code (README.md); what
// differs is kept in small files the tests run in Node: the keyboard and the
// page's padding (layout.js), how results join (speechCore.js), a UPC-A scan
// (scanCore.js), and the notice channel (Android only).
//
// Android draws the app edge to edge, under the status bar, the navigation
// buttons and the keyboard (always, from Expo SDK 54). The pages are kept
// clear of all three: the web view sits inside the safe area, and while the
// keyboard is up it ends where the keyboard starts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, Keyboard, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import Constants from 'expo-constants'
import { StatusBar } from 'expo-status-bar'
import * as Notifications from 'expo-notifications'
import * as Speech from 'expo-speech'
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'
import { createAuth } from './auth'
import { UNREACHABLE } from './authCore'
import { bridgeScript, makeHandler, sharedScript, startScript } from './bridge'
import { opsUrl, staysInApp, bridgeAllowed, noticeUrl, onPhonePages } from './links'
import { ShareIntentModule } from 'expo-share-intent'
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { createShareInbox, whatWasShared, readShared, fitWithin, SHARE_MAX_EDGE, SHARE_KEEP_MS, UNREADABLE } from './shareCore'
import { PICTURE_STARTS, NO_CAMERA, createStarts, pickedPicture } from './startCore'
import { Camera } from 'expo-camera'
import * as ImagePicker from 'expo-image-picker'
import { Directory, File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { cleanSave } from './saveCore'
import Scanner from './Scanner'
import { createSession } from './speechCore'
import { pagePadding, keyboardEvents } from './layout'

const EXTRA = Constants.expoConfig?.extra || {}
const ROOT = String(EXTRA.rootDomain || 'macaroonie.com').toLowerCase()
const VERSION = Constants.expoConfig?.version || '1'
const PROJECT_ID = EXTRA.eas?.projectId
const NAVY = '#1f2a44'
const PINK = '#f4a7b9'

const SCHEME = EXTRA.scheme || 'macaroonie-office'

const auth = createAuth({
  domain: EXTRA.auth0Domain, clientId: EXTRA.auth0ClientId, audience: EXTRA.auth0Audience, scheme: SCHEME,
})

/**
 * Saves a file the page made: written to the app's own cache folder (a file
 * of the same name replaced; earlier ones stay until the phone clears the
 * cache, as the app the person shared to may read one after the sheet has
 * closed) and handed to the share sheet, where the person saves it to their
 * files or Drive or sends it on. Resolves true once the sheet has been shown.
 */
async function saveFile(args) {
  const f = cleanSave(args)
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('This phone can\'t save files from the app. Open Macaroonie in your browser to download it.')
  }
  const dir = new Directory(Paths.cache, 'saved')
  if (!dir.exists) dir.create({ intermediates: true })
  const file = new File(dir, f.name)
  file.create({ overwrite: true })
  file.write(f.data, { encoding: 'base64' })
  await Sharing.shareAsync(file.uri, { mimeType: f.type, dialogTitle: f.name })
  return true
}

// Notices show while the app is open too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

async function pushToken() {
  if (Platform.OS === 'android') {
    // The API sends notices on this channel (channelId 'tasks').
    await Notifications.setNotificationChannelAsync('tasks', {
      name: 'Tasks due and late', importance: Notifications.AndroidImportance.HIGH,
    })
  }
  const { status } = await Notifications.requestPermissionsAsync()
  if (status !== 'granted') throw new Error('Notifications are off for Macaroonie Office. Allow them in the phone\'s settings.')
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: PROJECT_ID })
  return data
}

// One recognition at a time: the callbacks and the session (speechCore.js)
// of the one listening now. continuous (a hold, dictation) keeps listening
// through pauses until stop(); it is dropped for the rest of this run if the
// phone's recogniser turns out not to manage it.
let hearing = null
let continuousWorks = true
ExpoSpeechRecognitionModule.addListener('result', e => {
  const h = hearing
  if (!h) return
  const final = !!e.isFinal
  h.onText?.(h.session.text(e.results?.[0]?.transcript, final), final)
})
ExpoSpeechRecognitionModule.addListener('error', e => {
  const h = hearing
  if (h && h.session.error(e.error)) h.onError?.(e.message || e.error)
})
ExpoSpeechRecognitionModule.addListener('end', () => {
  const h = hearing
  hearing = null
  if (h?.session.end()) continuousWorks = false
  h?.onEnd?.()
})

const speech = {
  listen({ lang, continuous, hints, onText, onEnd, onError }) {
    // An iPhone's results each hold every word so far (speechCore.js).
    const session = createSession({ continuous: !!continuous && continuousWorks, cumulative: Platform.OS === 'ios' })
    const mine = { onText, onEnd, onError, session, started: false, stopped: false }
    hearing = mine
    ExpoSpeechRecognitionModule.requestPermissionsAsync().then(p => {
      if (hearing !== mine) return
      if (!p.granted) { onError?.('Macaroonie Office needs the microphone. Allow it in the phone\'s settings.'); hearing = null; onEnd?.(); return }
      // Let go before the microphone opened: nothing to listen to.
      if (mine.stopped) { hearing = null; onEnd?.(); return }
      mine.started = true
      // hints: the venue's own words (fridges, dishes, staff, suppliers) as the
      // recogniser's contextual strings (Android 13 and up, iOS).
      ExpoSpeechRecognitionModule.start({
        lang: lang || 'en-GB', interimResults: true, continuous: session.continuous,
        ...(hints?.length ? { contextualStrings: hints } : {}),
        // iPhone: words for a box, not a search; the default audio session
        // (play and record, to the speaker) lets answers be read aloud after.
        ...(Platform.OS === 'ios' ? { iosTaskHint: 'dictation' } : {}),
      })
    })
    return () => {
      if (hearing !== mine || mine.stopped) return
      mine.stopped = true
      session.stop()
      if (mine.started) ExpoSpeechRecognitionModule.stop()
    }
  },
  speak: ({ text, lang } = {}) => new Promise(resolve => Speech.speak(String(text || ''), { language: lang || 'en-GB', onDone: resolve, onStopped: resolve, onError: resolve })),
  stopSpeaking: () => Speech.stop(),
}

// Something shared to the app from another app: one item, in memory only,
// until the page takes it (share.take) or SHARE_KEEP_MS passes (shareCore.js).
const shareInbox = createShareInbox()

/** A shared picture as base64 JPEG data, its longest side at most SHARE_MAX_EDGE (decoded small, so a 50 MP photo never sits in memory whole). */
async function shrinkPicture(uri, quality) {
  const loaded = await ImageManipulator.manipulate(uri, { maxWidth: SHARE_MAX_EDGE, maxHeight: SHARE_MAX_EDGE }).renderAsync()
  const fit = fitWithin(loaded.width, loaded.height)
  const image = fit ? await ImageManipulator.manipulate(loaded).resize(fit).renderAsync() : loaded
  const saved = await image.saveAsync({ compress: quality, format: SaveFormat.JPEG, base64: true })
  return saved.base64
}

/**
 * The app as a share target (Android; the iPhone needs a share extension,
 * not built yet). expo-share-intent's module sends what arrived, when the
 * app was opened by the share and when a share reaches it while it is open
 * (onChange); getShareIntent() asks for one that opened the app. Its own
 * hook isn't used: it hands over only one address per file, and the content
 * address (with the read grant the sharing app gave) is the one to try first.
 */
function useShareTarget(onArrived) {
  const arrived = useRef(onArrived)
  arrived.current = onArrived
  useEffect(() => {
    if (Platform.OS !== 'android' || !ShareIntentModule) return undefined
    const changed = ShareIntentModule.addListener('onChange', async e => {
      try { ShareIntentModule.clearShareIntent('') } catch { /* nothing to clear */ }
      try {
        const item = await readShared(whatWasShared(e?.value), shrinkPicture)
        if (item) { shareInbox.put(item); arrived.current?.() }
      } catch { /* nothing kept */ }
    })
    const check = () => { Promise.resolve(ShareIntentModule.getShareIntent('')).catch(() => {}) }
    check()
    const state = AppState.addEventListener('change', s => { if (s === 'active') check() })
    return () => { changed.remove(); state.remove() }
  }, [])
}

// What a widget asked the page for, kept like a share: one, in memory only,
// until the page takes it (start.take) or SHARE_KEEP_MS passes.
const startBox = createShareInbox()
const starts = createStarts({ scheme: SCHEME })

/**
 * The picture a widget asked for, from the camera or the phone's pictures,
 * as Capture takes it ({ kind: 'image' | 'refused' }), or null when the
 * person backed out. answer: the picker's, when Android closed the app while
 * the camera was open and hands it over on the way back.
 */
async function takePicture(from, answer = null) {
  let uri = null
  try {
    let got = answer
    if (!got && from === 'photo') {
      if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return { kind: 'refused', message: NO_CAMERA }
      got = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
    } else if (!got) {
      got = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 })
    }
    const found = pickedPicture(got)
    uri = found?.uris[0]
    return await readShared(found, shrinkPicture)
  } catch {
    return { kind: 'refused', message: UNREADABLE }
  } finally {
    // The picker's own copy in the app's cache: read, so it goes.
    if (uri) { try { new File(uri).delete() } catch { /* gone already */ } }
  }
}

/**
 * Taps on the home screen widgets (Android): onStart(what) for the one that
 * opened the app and for each while it is open, and onStart('photo', answer)
 * for a picture taken just before Android closed the app.
 */
function useWidgetStarts(onStart) {
  const started = useRef(onStart)
  started.current = onStart
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined
    const open = url => { const what = starts.take(url); if (what) started.current?.(what) }
    ;(async () => {
      const answer = await ImagePicker.getPendingResultAsync().catch(() => null)
      const url = await Linking.getInitialURL().catch(() => null)
      // The tap that opened the camera is done: its picture is here, or the person backed out.
      if (!answer) { open(url); return }
      starts.skip(url)
      if (answer.assets) started.current?.('photo', answer)
    })()
    const sub = Linking.addEventListener('url', e => open(e?.url))
    return () => sub.remove()
  }, [])
}

export default function App() {
  return <SafeAreaProvider><Office /></SafeAreaProvider>
}

/** How much of the screen the keyboard takes above the navigation buttons (0 when it is down). */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    // Android gives the keyboard's height less the navigation bar's; an iPhone the whole of it.
    // An iPhone's will-events move with the keyboard (layout.js); Android has did-events only.
    const ev = keyboardEvents(Platform.OS)
    const shown = Keyboard.addListener(ev.show, e => setHeight(e.endCoordinates?.height || 0))
    const hidden = Keyboard.addListener(ev.hide, () => setHeight(0))
    return () => { shown.remove(); hidden.remove() }
  }, [])
  return height
}

function Office() {
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  const [user, setUser] = useState(undefined)   // undefined while the kept sign-in is checked
  // The kept sign-in couldn't be checked (no signal, Auth0 down): still signed in, Try again.
  const [unreachable, setUnreachable] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [problem, setProblem] = useState(null)
  const [scanning, setScanning] = useState(null) // the scan's resolve while the camera is open
  const [startUrl, setStartUrl] = useState(opsUrl(ROOT))
  const [webKey, setWebKey] = useState(0)
  const [shareWaiting, setShareWaiting] = useState(false)
  const [picture, setPicture] = useState(null)   // { from, answer, at }: asked for by a widget, until signed in
  const web = useRef(null)
  const canGoBack = useRef(false)
  const pageUrl = useRef(startUrl)

  // The kept sign-in, checked at start and by Try again. restore() gives up
  // after 15 s, so the spinner never stays.
  const check = useCallback(() => {
    setUser(undefined); setUnreachable(false)
    auth.restore()
      .then(u => { if (u === UNREACHABLE) { setUnreachable(true); setUser(null) } else setUser(u) })
      .catch(() => setUser(null))
  }, [])
  useEffect(() => { check() }, [check])
  const signOutHere = useCallback(async () => {
    await auth.signOut()
    setUnreachable(false); setUser(null)
  }, [])

  const signIn = useCallback(async () => {
    setSigningIn(true); setProblem(null)
    try {
      const u = await auth.signIn()
      if (u) { setUnreachable(false); setUser(u) }
    } catch (e) {
      setProblem(e?.message || 'Couldn\'t sign in.')
    }
    setSigningIn(false)
  }, [])

  const run = useCallback(script => web.current?.injectJavaScript(script), [])

  // A share arrived: on the phone pages the page is told (it opens the hub's
  // Capture); anywhere else, or before sign-in, the phone home opens and
  // takes it when it loads.
  const tellPage = useCallback(script => {
    if (onPhonePages(pageUrl.current, ROOT)) run(script)
    else { const home = opsUrl(ROOT); pageUrl.current = home; setStartUrl(home); setWebKey(n => n + 1) }
  }, [run])
  const shared = useCallback(() => { setShareWaiting(true); tellPage(sharedScript()) }, [tellPage])
  useShareTarget(shared)

  // A widget was tapped. Before sign-in it waits: the page takes its own once
  // it loads, and the camera opens once someone is signed in.
  useWidgetStarts((what, answer) => {
    if (PICTURE_STARTS.includes(what)) { setPicture({ from: what, answer, at: Date.now() }); return }
    startBox.put(what)
    // The page's box only gets the keyboard once the web view has the focus.
    web.current?.requestFocus()
    tellPage(startScript())
  })
  useEffect(() => {
    if (!user || !picture) return
    setPicture(null)
    // Signed in long after the tap: the camera doesn't open by itself then.
    if (Date.now() - picture.at > SHARE_KEEP_MS) return
    takePicture(picture.from, picture.answer).then(item => { if (item) { shareInbox.put(item); shared() } })
  }, [user, picture, shared])
  const handle = useMemo(() => makeHandler({
    run,
    allowed: url => bridgeAllowed(url, ROOT),
    services: {
      auth: {
        token: () => auth.token(),
        user: async () => auth.user(),
        signIn: async () => { const u = await auth.signIn(); if (u) setUser(u); return u },
        signOut: async () => { await auth.signOut(); setUser(null); return true },
      },
      push: { token: pushToken },
      speech,
      scanner: { scan: () => new Promise(resolve => setScanning(() => resolve)) },
      // true when the camera may be used (asked once; Android remembers the answer).
      share: { take: async () => { setShareWaiting(false); return shareInbox.take() } },
      start: { take: async () => { const what = startBox.take(); if (what) web.current?.requestFocus(); return what } },
      files: { save: saveFile },
      camera: {
        permission: async () => {
          const now = await Camera.getCameraPermissionsAsync()
          if (now.granted) return true
          if (!now.canAskAgain) return false
          return (await Camera.requestCameraPermissionsAsync()).granted
        },
      },
    },
  }), [run])

  // A tapped notice opens its page.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const url = noticeUrl(r.notification.request.content.data?.url, ROOT)
      setStartUrl(url); setWebKey(n => n + 1)
    })
    return () => sub.remove()
  }, [])

  // Back goes back in the pages; on the first page Android's own back leaves the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (scanning) { scanning(null); setScanning(null); return true }
      if (canGoBack.current) { web.current?.goBack(); return true }
      return false
    })
    return () => sub.remove()
  }, [scanning])

  const clear = { paddingTop: insets.top, paddingBottom: insets.bottom }
  if (user === undefined) {
    return <View style={[s.screen, s.center, clear]}><ActivityIndicator color={PINK} size="large" /><StatusBar style="light" /></View>
  }
  if (unreachable) {
    return (
      <View style={[s.screen, s.center, clear]}>
        <StatusBar style="light" />
        <Text style={s.title}>Macaroonie Office</Text>
        <Text style={s.lead}>Couldn&apos;t check your sign-in just now. Check the phone&apos;s signal, then try again. You&apos;re still signed in.</Text>
        <Pressable style={s.button} onPress={check} accessibilityRole="button">
          <Text style={s.buttonText}>Try again</Text>
        </Pressable>
        <Pressable style={s.secondary} onPress={signOutHere} accessibilityRole="button">
          <Text style={s.secondaryText}>Sign out</Text>
        </Pressable>
        {shareWaiting && <Text style={s.small}>Once you&apos;re back in, what you shared opens in Capture.</Text>}
      </View>
    )
  }
  if (!user) {
    return (
      <View style={[s.screen, s.center, clear]}>
        <StatusBar style="light" />
        <Text style={s.title}>Macaroonie Office</Text>
        <Text style={s.lead}>Today&apos;s tasks, the cash-up, orders and Pepper, with notices when something is due or late.</Text>
        <Pressable style={s.button} onPress={signIn} disabled={signingIn} accessibilityRole="button">
          {signingIn ? <ActivityIndicator color={NAVY} /> : <Text style={s.buttonText}>Sign in</Text>}
        </Pressable>
        {problem && <Text style={s.problem}>{problem}</Text>}
        {shareWaiting && <Text style={s.small}>Sign in, and what you shared opens in Capture.</Text>}
        <Text style={s.small}>Signing in opens your phone&apos;s browser, then comes back here.</Text>
      </View>
    )
  }
  return (
    <View style={s.screen}>
      {/* The pages are white: dark icons in the status bar. */}
      <StatusBar style="dark" />
      <View style={[s.page, pagePadding({ os: Platform.OS, insets, keyboard })]}>
        <WebView
          key={webKey}
          ref={web}
          source={{ uri: startUrl }}
          style={s.web}
          injectedJavaScriptBeforeContentLoaded={bridgeScript(VERSION, Platform.OS)}
          onMessage={e => handle(e.nativeEvent.data, e.nativeEvent.url)}
          onNavigationStateChange={n => { canGoBack.current = n.canGoBack; if (n.url) pageUrl.current = n.url }}
          onShouldStartLoadWithRequest={req => {
            if (staysInApp(req.url, ROOT)) return true
            Linking.openURL(req.url).catch(() => {})
            return false
          }}
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures
          mediaPlaybackRequiresUserAction={false}
          webviewDebuggingEnabled={!!EXTRA.webDebug}
          startInLoadingState
          renderLoading={() => <View style={[s.screen, s.center, StyleSheet.absoluteFill]}><ActivityIndicator color={PINK} size="large" /></View>}
        />
      </View>
      {scanning && <Scanner onDone={code => { scanning(code); setScanning(null) }} />}
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: NAVY },
  center: { alignItems: 'center', justifyContent: 'center', padding: 28 },
  page: { flex: 1, backgroundColor: '#ffffff' },
  web: { flex: 1, backgroundColor: '#ffffff' },
  title: { color: '#fff', fontSize: 28, fontWeight: '700', marginBottom: 12 },
  lead: { color: '#dbe1ee', fontSize: 16, textAlign: 'center', marginBottom: 28, lineHeight: 22 },
  button: { minHeight: 56, minWidth: 220, borderRadius: 14, backgroundColor: PINK, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  buttonText: { color: NAVY, fontSize: 18, fontWeight: '700' },
  secondary: { minHeight: 48, minWidth: 220, marginTop: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  secondaryText: { color: '#dbe1ee', fontSize: 16, fontWeight: '600' },
  problem: { color: '#ffb4b4', marginTop: 16, textAlign: 'center' },
  small: { color: '#9aa6bf', marginTop: 24, fontSize: 13, textAlign: 'center' },
})
