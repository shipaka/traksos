package ru.traksos.app

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import java.util.UUID
import androidx.core.app.NotificationCompat
import ru.rustore.sdk.pushclient.messaging.model.RemoteMessage
import ru.rustore.sdk.pushclient.messaging.service.RuStoreMessagingService

/**
 * Пуши RuStore. Сервер шлёт только data-сообщения:
 *   kind=call   — входящая заявка → экран вызова на 30 секунд;
 *   kind=normal — статус заявки, сообщение в чате → обычное уведомление.
 */
class PushService : RuStoreMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Session.savePushToken(this, token)
        Session.sendPushToken(this, token)
        MainActivity.emit("pushToken", mapOf("token" to token))
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        when (data["kind"]) {
            "call" -> if (!MainActivity.foreground) CallNotifier.show(this, data)
            else -> showNormal(data)
        }
    }

    private fun showNormal(data: Map<String, String>) {
        val path = NormalPushRoute.destination(data)
        // Each received normal notification has its own identity. An unrelated
        // support/delivery event must not replace another notification or its tap.
        // No provider event ID is required; duplicate deliveries are not deduped.
        val notificationKey = UUID.randomUUID().toString()
        val open = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_PATH, path)
            // PendingIntent equality ignores extras, so use a unique data URI
            // containing no account, order or message data.
            this.data = Uri.parse("traksos-notification://open/$notificationKey")
        }
        val pi = PendingIntent.getActivity(this, 0, open,
            PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(this, TrakSosApp.CHANNEL_GENERAL)
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(getColor(R.color.accent))
            .setContentTitle(data["title"] ?: getString(R.string.app_name))
            .setContentText(data["body"] ?: "")
            .setStyle(NotificationCompat.BigTextStyle().bigText(data["body"] ?: ""))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        getSystemService(NotificationManager::class.java).notify("normal:$notificationKey", 0, n)
    }
}
