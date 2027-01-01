// Puts the home screen widgets (android/ beside this file) into the Android
// app when it is built (Expo's prebuild; app.json's plugins): the Java and
// the resources copied in, the two widgets and the activity their buttons
// open added to the manifest. Android only; an iPhone's would be a WidgetKit
// extension (docs/claude/outstanding/shell.md).
//
// The widgets are native and plain on purpose: their contents never change,
// so nothing of the app has to start to draw them.
const fs = require('fs')
const path = require('path')

const PACKAGE = 'com.macaroonie.office'   // the Java files' own package and R
const JAVA = PACKAGE + '.widgets'

/** The widgets: the class, its name in the phone's widget list and its settings (res/xml). */
const WIDGETS = [
  { name: 'AskPepperWidget', label: '@string/widget_ask_pepper_name', info: '@xml/widget_ask_pepper_info' },
  { name: 'CaptureWidget', label: '@string/widget_capture_name', info: '@xml/widget_capture_info' },
]
const START = JAVA + '.WidgetStartActivity'

/** The manifest's <application> with the widgets and their activity, once each however often it runs. */
function addToManifest(application) {
  const others = (list, names) => (list || []).filter(x => !names.includes(x.$?.['android:name']))
  application.receiver = [
    ...others(application.receiver, WIDGETS.map(w => JAVA + '.' + w.name)),
    ...WIDGETS.map(w => ({
      $: { 'android:name': JAVA + '.' + w.name, 'android:exported': 'false', 'android:label': w.label },
      'intent-filter': [{ action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] }],
      'meta-data': [{ $: { 'android:name': 'android.appwidget.provider', 'android:resource': w.info } }],
    })),
  ]
  application.activity = [
    ...others(application.activity, [START]),
    {
      $: {
        'android:name': START, 'android:exported': 'false', 'android:theme': '@android:style/Theme.NoDisplay',
        'android:taskAffinity': '', 'android:excludeFromRecents': 'true', 'android:noHistory': 'true',
      },
    },
  ]
  return application
}

/** Copies the Java and the resources into an Android project's app/src/main. */
function copyInto(main) {
  const from = path.join(__dirname, 'android')
  fs.cpSync(path.join(from, 'java'), path.join(main, 'java', ...JAVA.split('.')), { recursive: true })
  fs.cpSync(path.join(from, 'res'), path.join(main, 'res'), { recursive: true })
}

function withOfficeWidgets(config) {
  // Here, so the tests can read the rest without Expo.
  const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins')
  if (config.android?.package !== PACKAGE) {
    throw new Error('The widgets\' Java is written for ' + PACKAGE + ': change office-app/widgets with the app\'s package.')
  }
  config = withAndroidManifest(config, c => {
    addToManifest(AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults))
    return c
  })
  return withDangerousMod(config, ['android', c => {
    copyInto(path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main'))
    return c
  }])
}

module.exports = withOfficeWidgets
module.exports.WIDGETS = WIDGETS
module.exports.PACKAGE = PACKAGE
module.exports.JAVA = JAVA
module.exports.START = START
module.exports.addToManifest = addToManifest
module.exports.copyInto = copyInto
