package ru.traksos.app

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat
import java.util.UUID

/** Входящая заявка: уведомление-звонок с экраном поверх блокировки и кнопками «Беру» / «Отклонить» */
object CallNotifier {
    private const val EXTRA_ORDER = "orderId"
    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    private const val EXTRA_RING_UNTIL = "ringUntil"
    private const val EXTRA_AUCTION = "auction"

    // Состояние переживает остановку процесса между push и нажатием. Храним
    // только метки срока и типа, удаляем истёкшие записи при следующем вызове.
    private fun state(ctx: Context) = ctx.getSharedPreferences("traksos_calls", Context.MODE_PRIVATE)

    internal fun invitation(intent: Intent) = IncomingCall.fromFields(
        intent.getStringExtra(EXTRA_ORDER),
        intent.getLongExtra(EXTRA_RING_UNTIL, 0L),
        intent.getBooleanExtra(EXTRA_AUCTION, false),
    )

    @Synchronized
    fun show(ctx: Context, data: Map<String, String>) {
        val call = IncomingCall.fromPush(data) ?: return
        val prefs = state(ctx)
        val now = System.currentTimeMillis()
        if (!call.shouldNotify(prefs.getString(call.tag, null), now)) return

        // PendingIntent не различает extras. Новое приглашение никогда
        // не подменяет адресата или срок уже доставленной кнопки.
        val callIntent = Intent(ctx, CallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION
            this.data = Uri.parse("traksos-call://open/${UUID.randomUUID()}")
            putExtra(EXTRA_ORDER, call.orderId)
            putExtra(EXTRA_TITLE, data["title"] ?: ctx.getString(R.string.incoming))
            putExtra(EXTRA_BODY, data["body"] ?: "")
            putExtra(EXTRA_RING_UNTIL, call.ringUntil)
            putExtra(EXTRA_AUCTION, call.auction)
        }
        val full = PendingIntent.getActivity(ctx, 0, callIntent, PendingIntent.FLAG_IMMUTABLE)

        val n = NotificationCompat.Builder(ctx, TrakSosApp.CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(ctx.getColor(R.color.accent))
            .setContentTitle(data["title"] ?: ctx.getString(R.string.incoming))
            .setContentText(data["body"] ?: "")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setTimeoutAfter(call.ringUntil - now)
            .setFullScreenIntent(full, true)
            .setContentIntent(full)
            .addAction(0, ctx.getString(R.string.decline), CallActionReceiver.pending(ctx, callIntent, CallActionReceiver.DECLINE))
            .addAction(0, ctx.getString(R.string.accept), CallActionReceiver.pending(ctx, callIntent, CallActionReceiver.ACCEPT))
            .build()
        n.flags = n.flags or android.app.Notification.FLAG_INSISTENT
        ctx.getSystemService(NotificationManager::class.java).notify(call.tag, 0, n)
        val edit = prefs.edit()
        for ((key, value) in prefs.all) {
            if (IncomingCall.deadline(value as? String) <= now) edit.remove(key)
        }
        edit.putString(call.tag, call.stamp).apply()
    }

    /** Экран гасит уведомление, ответ дополнительно блокирует повтор обеими кнопками. */
    @Synchronized
    internal fun take(ctx: Context, call: IncomingCall, answer: Boolean): Boolean {
        val prefs = state(ctx)
        if (!call.isCurrent(prefs.getString(call.tag, null), System.currentTimeMillis())) return false
        if (answer) prefs.edit().putString(call.tag, call.answeredStamp).apply()
        ctx.getSystemService(NotificationManager::class.java).cancel(call.tag, 0)
        return true
    }
}
