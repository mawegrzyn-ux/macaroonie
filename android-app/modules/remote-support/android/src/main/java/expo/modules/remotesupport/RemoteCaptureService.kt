// Remote support (remote access, migration 239): the tablet's screen for
// Store tech. A foreground service of type mediaProjection, started once a
// person has tapped Start now on Android's own prompt (the module asks for
// it). It mirrors the screen into an ImageReader (smaller than the screen
// on big displays) and keeps the newest picture; frame() hands it out as a
// JPEG, and only when the screen changed since the picture asked about
// (Android only draws a new picture when something on the screen moved).
// It runs until stopped or Android stops it (the status bar's chip, a restart).
package expo.modules.remotesupport

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.Base64
import android.view.Display
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class RemoteCaptureService : Service() {
  companion object {
    const val EXTRA_CODE = "code"
    const val EXTRA_DATA = "data"
    private const val CHANNEL = "macaroonie_remote"
    private const val NOTE_ID = 7391
    // The mirror's longest side: a big screen is mirrored smaller.
    private const val MAX_SIDE = 1600

    @Volatile var instance: RemoteCaptureService? = null
    val running: Boolean get() = instance?.projection != null
  }

  private var projection: MediaProjection? = null
  private var display: VirtualDisplay? = null
  private var reader: ImageReader? = null
  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  private val lock = Any()
  private var latest: Bitmap? = null
  private var version = 0L
  private var width = 0
  private var height = 0

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startAsForeground()
    if (projection != null) return START_NOT_STICKY
    val code = intent?.getIntExtra(EXTRA_CODE, 0) ?: 0
    val data: Intent? = if (Build.VERSION.SDK_INT >= 33) {
      intent?.getParcelableExtra(EXTRA_DATA, Intent::class.java)
    } else {
      @Suppress("DEPRECATION") intent?.getParcelableExtra(EXTRA_DATA)
    }
    if (data == null) { stopSelf(); return START_NOT_STICKY }
    val manager = getSystemService(MediaProjectionManager::class.java)
    val p = try { manager.getMediaProjection(code, data) } catch (e: Exception) { null }
    if (p == null) { stopSelf(); return START_NOT_STICKY }
    val t = HandlerThread("macaroonie-remote-capture").also { it.start() }
    thread = t
    val h = Handler(t.looper)
    handler = h
    // Android 14 wants the callback before the mirror is made.
    p.registerCallback(object : MediaProjection.Callback() {
      override fun onStop() { h.post { release(); stopSelf() } }
    }, h)
    projection = p
    instance = this
    try {
      makeMirror(p, h)
    } catch (e: Exception) {
      release()
      stopSelf()
      return START_NOT_STICKY
    }
    getSystemService(DisplayManager::class.java).registerDisplayListener(turned, h)
    return START_NOT_STICKY
  }

  private fun realSize(): Point {
    val d = getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    val size = Point()
    @Suppress("DEPRECATION") d.getRealSize(size)
    return size
  }

  private fun mirrorSize(): Point {
    val s = realSize()
    val scale = min(1.0, MAX_SIDE.toDouble() / max(s.x, s.y).coerceAtLeast(1))
    return Point(max(2, (s.x * scale).roundToInt()), max(2, (s.y * scale).roundToInt()))
  }

  private fun newReader(size: Point, h: Handler): ImageReader {
    val r = ImageReader.newInstance(size.x, size.y, PixelFormat.RGBA_8888, 2)
    r.setOnImageAvailableListener({ ir ->
      val image = try { ir.acquireLatestImage() } catch (e: Exception) { null } ?: return@setOnImageAvailableListener
      try {
        val plane = image.planes[0]
        val pixelStride = plane.pixelStride
        val rowWidth = plane.rowStride / pixelStride
        val padded = Bitmap.createBitmap(rowWidth, image.height, Bitmap.Config.ARGB_8888)
        padded.copyPixelsFromBuffer(plane.buffer)
        val bmp = if (rowWidth == image.width) padded else Bitmap.createBitmap(padded, 0, 0, image.width, image.height).also { padded.recycle() }
        synchronized(lock) {
          latest?.recycle()
          latest = bmp
          version++
        }
      } catch (e: Exception) {
        // A picture that couldn't be read: the next one will do.
      } finally {
        image.close()
      }
    }, h)
    return r
  }

  private fun makeMirror(p: MediaProjection, h: Handler) {
    val size = mirrorSize()
    width = size.x
    height = size.y
    val r = newReader(size, h)
    reader = r
    display = p.createVirtualDisplay(
      "macaroonie-remote", size.x, size.y, resources.displayMetrics.densityDpi,
      DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, r.surface, null, h,
    )
  }

  // The tablet turned: the same mirror at the new shape (Android 14 allows one
  // mirror per sharing, so it is resized, not made again).
  private val turned = object : DisplayManager.DisplayListener {
    override fun onDisplayAdded(id: Int) {}
    override fun onDisplayRemoved(id: Int) {}
    override fun onDisplayChanged(id: Int) {
      if (id != Display.DEFAULT_DISPLAY) return
      val d = display ?: return
      val h = handler ?: return
      val size = mirrorSize()
      if (size.x == width && size.y == height) return
      val old = reader
      val r = newReader(size, h)
      width = size.x
      height = size.y
      reader = r
      d.resize(size.x, size.y, resources.displayMetrics.densityDpi)
      d.surface = r.surface
      old?.close()
    }
  }

  /**
   * The newest picture as a JPEG (base64) at most maxWidth wide, or null when
   * nothing changed since `since` (a version this returned before).
   */
  fun frame(maxWidth: Int, quality: Int, since: Long): Map<String, Any>? {
    val bmp: Bitmap
    val v: Long
    synchronized(lock) {
      val l = latest ?: return null
      if (version == since) return null
      v = version
      val w = min(l.width, max(64, maxWidth))
      val hgt = max(1, (l.height * (w.toDouble() / l.width)).roundToInt())
      bmp = if (w == l.width) l.copy(Bitmap.Config.ARGB_8888, false) else Bitmap.createScaledBitmap(l, w, hgt, true)
    }
    val out = ByteArrayOutputStream()
    bmp.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(20, 95), out)
    val result = mapOf(
      "data" to Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP),
      "w" to bmp.width,
      "h" to bmp.height,
      "version" to v.toDouble(),
    )
    bmp.recycle()
    return result
  }

  fun stopNow() {
    handler?.post { release(); stopSelf() } ?: stopSelf()
  }

  private fun release() {
    try { getSystemService(DisplayManager::class.java).unregisterDisplayListener(turned) } catch (e: Exception) {}
    display?.release()
    display = null
    reader?.close()
    reader = null
    val p = projection
    projection = null
    try { p?.stop() } catch (e: Exception) {}
    synchronized(lock) { latest?.recycle(); latest = null }
    thread?.quitSafely()
    thread = null
    if (instance === this) instance = null
  }

  override fun onDestroy() {
    release()
    super.onDestroy()
  }

  private fun startAsForeground() {
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Remote support", NotificationManager.IMPORTANCE_LOW))
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
    val note = builder
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle("Remote support")
      .setContentText("This screen can be shared with Store tech. The Macaroonie app shows who is connected.")
      .setOngoing(true)
      .apply { if (open != null) setContentIntent(open) }
      .build()
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(NOTE_ID, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
    } else {
      startForeground(NOTE_ID, note)
    }
  }
}
