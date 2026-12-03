// Remote support (remote access, migration 239): what the app's JavaScript
// (remote/agent.js) asks of Android. Seeing the screen needs a person to tap
// Start now on Android's prompt (requestCapture); controlling it needs the
// accessibility service switched on in Settings (openAccessibilitySettings).
package expo.modules.remotesupport

import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RemoteSupportModule : Module() {
  private val captureRequest = 7391
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("RemoteSupport")

    // { sharing, control, os, model }: whether the screen is shared and control is on.
    Function("status") {
      mapOf(
        "sharing" to RemoteCaptureService.running,
        "control" to (RemoteInputService.instance != null),
        "os" to "Android " + Build.VERSION.RELEASE,
        "model" to (Build.MANUFACTURER + " " + Build.MODEL).trim(),
      )
    }

    // Android's own Start now prompt; true once the screen is shared.
    AsyncFunction("requestCapture") { promise: Promise ->
      if (RemoteCaptureService.running) {
        promise.resolve(true)
        return@AsyncFunction
      }
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      val manager = activity.getSystemService(MediaProjectionManager::class.java)
      // The whole screen, not one app.
      val intent = if (Build.VERSION.SDK_INT >= 34) {
        manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
      } else {
        manager.createScreenCaptureIntent()
      }
      pending?.resolve(false)
      pending = promise
      activity.startActivityForResult(intent, captureRequest)
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != captureRequest) return@OnActivityResult
      val promise = pending
      pending = null
      val context = appContext.reactContext?.applicationContext
      if (payload.resultCode == Activity.RESULT_OK && payload.data != null && context != null) {
        val start = Intent(context, RemoteCaptureService::class.java)
          .putExtra(RemoteCaptureService.EXTRA_CODE, payload.resultCode)
          .putExtra(RemoteCaptureService.EXTRA_DATA, payload.data)
        try {
          if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(start) else context.startService(start)
          promise?.resolve(true)
        } catch (e: Exception) {
          promise?.resolve(false)
        }
      } else {
        promise?.resolve(false)
      }
    }

    Function("stopCapture") {
      RemoteCaptureService.instance?.stopNow()
      true
    }

    // The newest picture: { data (JPEG, base64), w, h, version } or null when nothing changed since `since`.
    AsyncFunction("frame") { maxWidth: Int, quality: Int, since: Double ->
      RemoteCaptureService.instance?.frame(maxWidth, quality, since.toLong())
    }

    Function("gesture") { points: List<Map<String, Double>>, duration: Double ->
      RemoteInputService.instance?.gesture(points.map { Pair(it["x"] ?: 0.0, it["y"] ?: 0.0) }, duration.toLong()) ?: false
    }

    Function("nav") { action: String ->
      RemoteInputService.instance?.nav(action) ?: false
    }

    Function("typeText") { text: String ->
      RemoteInputService.instance?.type(text) ?: false
    }

    Function("key") { key: String ->
      RemoteInputService.instance?.key(key) ?: false
    }

    Function("openAccessibilitySettings") {
      val activity = appContext.currentActivity ?: return@Function false
      activity.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
      true
    }
  }
}
