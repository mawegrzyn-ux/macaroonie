// Remote support (remote access, migration 239): playing Store tech's
// touches on the tablet. An accessibility service, which a person switches
// on once in Settings > Accessibility (Android allows nothing else to touch
// the screen for an app). The API turns the viewer's mouse and fingers into
// whole gestures (shared/remote.js createGestureRecorder()): taps, long
// presses and swipes, at positions 0..1 of the screen. It also presses
// Back, Home, Recent apps and Notifications, and types into the box that
// has the focus. It does nothing between sessions (the app only calls it
// while one is going on).
package expo.modules.remotesupport

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Path
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Bundle
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.math.max

class RemoteInputService : AccessibilityService() {
  companion object {
    @Volatile var instance: RemoteInputService? = null
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
  }

  override fun onUnbind(intent: Intent?): Boolean {
    if (instance === this) instance = null
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    super.onDestroy()
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
  override fun onInterrupt() {}

  private fun screen(): Point {
    val d = getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    val size = Point()
    @Suppress("DEPRECATION") d.getRealSize(size)
    return size
  }

  /** A finger along the points (0..1 of the screen) for durationMs; one point is a tap or a long press. */
  fun gesture(points: List<Pair<Double, Double>>, durationMs: Long): Boolean {
    if (points.isEmpty()) return false
    val s = screen()
    val px = { v: Double -> (v.coerceIn(0.0, 1.0) * (s.x - 1)).toFloat() }
    val py = { v: Double -> (v.coerceIn(0.0, 1.0) * (s.y - 1)).toFloat() }
    val path = Path()
    path.moveTo(px(points[0].first), py(points[0].second))
    for (p in points.drop(1)) path.lineTo(px(p.first), py(p.second))
    val stroke = GestureDescription.StrokeDescription(path, 0, max(1L, minOf(durationMs, 10_000L)))
    return dispatchGesture(GestureDescription.Builder().addStroke(stroke).build(), null, null)
  }

  fun nav(action: String): Boolean {
    val global = when (action) {
      "back" -> GLOBAL_ACTION_BACK
      "home" -> GLOBAL_ACTION_HOME
      "recents" -> GLOBAL_ACTION_RECENTS
      "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
      else -> return false
    }
    return performGlobalAction(global)
  }

  private fun focused(): AccessibilityNodeInfo? =
    rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: findFocus(AccessibilityNodeInfo.FOCUS_INPUT)

  private fun textOf(n: AccessibilityNodeInfo): String =
    if (Build.VERSION.SDK_INT >= 26 && n.isShowingHintText) "" else (n.text?.toString() ?: "")

  private fun setText(n: AccessibilityNodeInfo, text: String): Boolean {
    val args = Bundle()
    args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
    return n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
  }

  /** Add words to the end of the box that has the focus. */
  fun type(text: String): Boolean {
    val n = focused() ?: return false
    if (!n.isEditable) return false
    return setText(n, textOf(n) + text)
  }

  /** Backspace and Enter in the box that has the focus. */
  fun key(key: String): Boolean {
    val n = focused() ?: return false
    return when (key) {
      "Backspace" -> n.isEditable && setText(n, textOf(n).dropLast(1))
      "Enter" -> if (Build.VERSION.SDK_INT >= 30) n.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id) else false
      else -> false
    }
  }
}
