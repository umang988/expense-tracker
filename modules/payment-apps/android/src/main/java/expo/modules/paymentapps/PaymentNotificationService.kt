package expo.modules.paymentapps

import android.app.Notification
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/**
 * Android delivers every notification here once the user grants notification access.
 * Only notifications from UPI apps that mention an amount are kept, in a small queue the JS
 * side drains on its next sync (the app may not be running when the payment happens).
 */
class PaymentNotificationService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    try {
      PaymentNotificationStore.handle(applicationContext, sbn)
    } catch (_: Exception) {
      // Never let a bad notification take the listener down.
    }
  }
}

object PaymentNotificationStore {
  private const val PREFS = "payment_app_notifications"
  private const val KEY = "queue"
  private const val MAX_QUEUE = 300
  private const val APPS_TTL_MS = 10 * 60 * 1000L
  private val MONEY = Regex("₹|\\b(rs\\.?|inr)\\s?\\d", RegexOption.IGNORE_CASE)

  /** Set while the JS module is listening, so a new payment is processed straight away. */
  @Volatile
  var onNew: (() -> Unit)? = null

  private var upiPackages: Set<String> = emptySet()
  private var upiPackagesAt = 0L

  /** Installed apps that can pay a upi:// link, as (package name, label). */
  fun upiApps(ctx: Context): List<Pair<String, String>> {
    val pm = ctx.packageManager
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay"))
    val infos = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
    }
    return infos
      .map { it.activityInfo.packageName to it.activityInfo.applicationInfo.loadLabel(pm).toString() }
      .filter { it.first != ctx.packageName }
      .distinctBy { it.first }
      .sortedBy { it.second.lowercase() }
  }

  @Synchronized
  private fun watched(ctx: Context): Set<String> {
    val now = System.currentTimeMillis()
    if (now - upiPackagesAt > APPS_TTL_MS) {
      upiPackages = upiApps(ctx).map { it.first }.toSet()
      upiPackagesAt = now
    }
    return upiPackages
  }

  fun handle(ctx: Context, sbn: StatusBarNotification) {
    val pkg = sbn.packageName ?: return
    if (pkg !in watched(ctx)) return
    val n = sbn.notification ?: return
    // Chats (WhatsApp and the like) are personal messages, not payment confirmations.
    if (n.category == Notification.CATEGORY_MESSAGE) return
    if ((n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

    val extras = n.extras
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
    val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
      ?.toString().orEmpty()
    if (!MONEY.containsMatchIn("$title $text")) return

    val label = try {
      ctx.packageManager.getApplicationLabel(ctx.packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) {
      pkg
    }

    synchronized(this) {
      val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val queue = JSONArray(prefs.getString(KEY, "[]"))
      // Apps re-post the same notification when it updates; keep one copy.
      for (i in 0 until queue.length()) {
        val q = queue.optJSONObject(i) ?: continue
        if (q.optString("key") == sbn.key && q.optString("title") == title && q.optString("text") == text) return
      }
      queue.put(
        JSONObject()
          .put("key", sbn.key)
          .put("packageName", pkg)
          .put("label", label)
          .put("title", title)
          .put("text", text)
          .put("date", sbn.postTime)
      )
      val start = maxOf(0, queue.length() - MAX_QUEUE)
      val trimmed = JSONArray()
      for (i in start until queue.length()) trimmed.put(queue.get(i))
      prefs.edit().putString(KEY, trimmed.toString()).apply()
    }
    onNew?.invoke()
  }

  /** Returns the queued payment notifications and empties the queue. */
  @Synchronized
  fun drain(ctx: Context): List<Map<String, Any?>> {
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val queue = JSONArray(prefs.getString(KEY, "[]"))
    prefs.edit().remove(KEY).apply()
    val out = mutableListOf<Map<String, Any?>>()
    for (i in 0 until queue.length()) {
      val q = queue.optJSONObject(i) ?: continue
      out.add(
        mapOf(
          "packageName" to q.optString("packageName"),
          "label" to q.optString("label"),
          "title" to q.optString("title"),
          "text" to q.optString("text"),
          "date" to q.optLong("date").toDouble()
        )
      )
    }
    return out
  }
}
