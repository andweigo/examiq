package com.examiq.app.platform

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.examiq.app.MainActivity
import com.examiq.app.R
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.atomic.AtomicInteger

/**
 * Offline native Android device notification module.
 * Posts real system status-bar / heads-up notifications for ExamIQ alerts
 * without rendering any in-app alert banner.
 */
class ExamIQNotificationModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val CHANNEL_ID = "examiq_alerts_channel"
    private const val CHANNEL_NAME = "ExamIQ Alerts"
    private const val CHANNEL_DESC = "Offline exam grading, low-score, backup, and security alerts"
    private val notificationIdSeq = AtomicInteger(1000)
  }

  override fun getName(): String = "ExamIQNotification"

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) == null) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          CHANNEL_NAME,
          NotificationManager.IMPORTANCE_HIGH
        ).apply {
          description = CHANNEL_DESC
          enableVibration(true)
          setShowBadge(true)
        }
        manager.createNotificationChannel(channel)
      }
    }
  }

  private fun canPostNotifications(): Boolean {
    if (!NotificationManagerCompat.from(reactContext).areNotificationsEnabled()) {
      return false
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        reactContext,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) return false
    }
    return true
  }

  @ReactMethod
  fun notify(title: String, body: String, category: String?, promise: Promise) {
    try {
      ensureChannel()
      if (!canPostNotifications()) {
        promise.resolve(false)
        return
      }

      val launchIntent = Intent(reactContext, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        putExtra("examiq_alert_category", category ?: "exam")
      }
      val pendingFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }
      val contentIntent = PendingIntent.getActivity(
        reactContext,
        notificationIdSeq.get() and 0x7FFF,
        launchIntent,
        pendingFlags
      )

      val cleanTitle = title.trim().ifEmpty { "ExamIQ Alert" }
      val cleanBody = body.trim().ifEmpty { "Open ExamIQ to review details." }

      val notification = NotificationCompat.Builder(reactContext, CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher_round)
        .setContentTitle(cleanTitle)
        .setContentText(cleanBody)
        .setStyle(NotificationCompat.BigTextStyle().bigText(cleanBody))
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setDefaults(NotificationCompat.DEFAULT_ALL)
        .setCategory(NotificationCompat.CATEGORY_STATUS)
        .setAutoCancel(true)
        .setContentIntent(contentIntent)
        .build()

      val id = notificationIdSeq.incrementAndGet()
      NotificationManagerCompat.from(reactContext).notify(id, notification)
      promise.resolve(true)
    } catch (_: SecurityException) {
      promise.resolve(false)
    } catch (e: Exception) {
      promise.reject("NOTIFICATION_ERROR", e.message ?: "Failed to post device notification.", e)
    }
  }
}
