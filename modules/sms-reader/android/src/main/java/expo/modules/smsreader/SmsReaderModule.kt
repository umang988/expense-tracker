package expo.modules.smsreader

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Telephony
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsPermissionException : CodedException("ERR_SMS_PERMISSION", "READ_SMS permission not granted", null)
class NoContextException : CodedException("ERR_NO_CONTEXT", "Android context is not available", null)

class SmsReaderModule : Module() {
  private var receiver: BroadcastReceiver? = null

  private val context: Context
    get() = appContext.reactContext ?: throw NoContextException()

  override fun definition() = ModuleDefinition {
    Name("SmsReader")

    Events("onSmsReceived")

    Function("hasPermission") {
      context.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
    }

    // Returns inbox messages received after `sinceMs` (epoch millis), newest first.
    AsyncFunction("getMessages") { sinceMs: Double, limit: Int ->
      val ctx = context
      if (ctx.checkSelfPermission(Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
        throw SmsPermissionException()
      }
      val result = mutableListOf<Map<String, Any?>>()
      val projection = arrayOf(
        Telephony.Sms._ID,
        Telephony.Sms.ADDRESS,
        Telephony.Sms.BODY,
        Telephony.Sms.DATE
      )
      ctx.contentResolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        projection,
        "${Telephony.Sms.DATE} > ?",
        arrayOf(sinceMs.toLong().toString()),
        "${Telephony.Sms.DATE} DESC"
      )?.use { c ->
        val idIdx = c.getColumnIndexOrThrow(Telephony.Sms._ID)
        val addrIdx = c.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
        val bodyIdx = c.getColumnIndexOrThrow(Telephony.Sms.BODY)
        val dateIdx = c.getColumnIndexOrThrow(Telephony.Sms.DATE)
        while (c.moveToNext() && result.size < limit) {
          result.add(
            mapOf(
              "id" to c.getLong(idIdx).toString(),
              "address" to (c.getString(addrIdx) ?: ""),
              "body" to (c.getString(bodyIdx) ?: ""),
              "date" to c.getLong(dateIdx).toDouble()
            )
          )
        }
      }
      result
    }

    OnStartObserving("onSmsReceived") {
      registerReceiver()
    }

    OnStopObserving("onSmsReceived") {
      unregisterReceiver()
    }

    OnDestroy {
      unregisterReceiver()
    }
  }

  private fun registerReceiver() {
    if (receiver != null) return
    val ctx = appContext.reactContext ?: return
    if (ctx.checkSelfPermission(Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) return

    val r = object : BroadcastReceiver() {
      override fun onReceive(c: Context?, intent: Intent?) {
        if (intent?.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        if (parts.isEmpty()) return
        // Multi-part SMS arrive as several PDUs; join them into one body.
        val body = parts.joinToString("") { it.messageBody ?: "" }
        val address = parts[0].originatingAddress ?: ""
        this@SmsReaderModule.sendEvent(
          "onSmsReceived",
          mapOf(
            "address" to address,
            "body" to body,
            "date" to System.currentTimeMillis().toDouble()
          )
        )
      }
    }
    val filter = IntentFilter(Telephony.Sms.Intents.SMS_RECEIVED_ACTION)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      ctx.registerReceiver(r, filter, Context.RECEIVER_EXPORTED)
    } else {
      ctx.registerReceiver(r, filter)
    }
    receiver = r
  }

  private fun unregisterReceiver() {
    val r = receiver ?: return
    try {
      appContext.reactContext?.unregisterReceiver(r)
    } catch (_: Exception) {
    }
    receiver = null
  }
}
