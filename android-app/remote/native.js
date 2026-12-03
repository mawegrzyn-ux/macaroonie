// Remote support's native part (modules/remote-support): seeing the screen
// and playing Store tech's touches. Missing (an older build, Expo Go), every
// call answers "not here" so the rest of the app is unaffected.
import { requireOptionalNativeModule } from 'expo-modules-core'

const mod = requireOptionalNativeModule('RemoteSupport')

export const hasNative = !!mod

export const native = mod
  ? {
      status: () => mod.status(),
      requestCapture: () => mod.requestCapture(),
      stopCapture: () => mod.stopCapture(),
      frame: (width, quality, since) => mod.frame(width, quality, since),
      gesture: (points, duration) => mod.gesture(points, duration),
      nav: action => mod.nav(action),
      typeText: text => mod.typeText(text),
      key: key => mod.key(key),
      openAccessibilitySettings: () => mod.openAccessibilitySettings(),
    }
  : {
      status: () => ({ sharing: false, control: false }),
      requestCapture: async () => false,
      stopCapture: () => false,
      frame: async () => null,
      gesture: () => false,
      nav: () => false,
      typeText: () => false,
      key: () => false,
      openAccessibilitySettings: () => false,
    }
