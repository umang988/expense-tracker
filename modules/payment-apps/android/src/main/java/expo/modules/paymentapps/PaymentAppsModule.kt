package expo.modules.paymentapps

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NoContextException : CodedException("ERR_NO_CONTEXT", "Android context is not available", null)

class PaymentAppsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw NoContextException()

  override fun definition() = ModuleDefinition {
    Name("PaymentApps")

    Events("onPaymentNotification")

    // Installed apps that can make UPI payments, e.g. [{ packageName, label: "PhonePe" }].
    AsyncFunction("getUpiApps") {
      PaymentNotificationStore.upiApps(context).map { (pkg, label) ->
        mapOf("packageName" to pkg, "label" to label)
      }
    }

    Function("hasNotificationAccess") {
      val ctx = context
      val enabled = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners").orEmpty()
      enabled.split(':').any { ComponentName.unflattenFromString(it)?.packageName == ctx.packageName }
    }

    Function("openNotificationAccessSettings") {
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      (appContext.currentActivity ?: context).startActivity(intent)
    }

    Function("drainNotifications") {
      PaymentNotificationStore.drain(context)
    }

    OnStartObserving("onPaymentNotification") {
      PaymentNotificationStore.onNew = {
        this@PaymentAppsModule.sendEvent("onPaymentNotification", mapOf("pending" to true))
      }
    }

    OnStopObserving("onPaymentNotification") {
      PaymentNotificationStore.onNew = null
    }

    OnDestroy {
      PaymentNotificationStore.onNew = null
    }
  }
}
