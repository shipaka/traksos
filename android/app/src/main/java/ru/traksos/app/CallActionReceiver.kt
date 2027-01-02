package ru.traksos.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import android.os.Handler
import android.os.Looper

/** Кнопки «Беру» / «Отклонить» прямо в уведомлении */
class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val accept = when (intent.action) {
            ACCEPT -> true
            DECLINE -> false
            else -> return
        }
        val call = CallNotifier.invitation(intent) ?: return
        if (!CallNotifier.take(ctx, call, answer = true)) return
        // Запрос может ждать сеть дольше лимита BroadcastReceiver.
        // Освобождаем результат один раз, даже если сеть вернулась позже.
        val pending = goAsync()
        val main = Handler(Looper.getMainLooper())
        var finished = false
        val release = Runnable {
            if (!finished) {
                finished = true
                pending.finish()
            }
        }
        main.postDelayed(release, 8_000)
        respond(ctx.applicationContext, call.orderId, accept, call.auction) {
            main.removeCallbacks(release)
            main.post(release)
        }
    }

    companion object {
        const val ACCEPT = "ru.traksos.app.ACCEPT"
        const val DECLINE = "ru.traksos.app.DECLINE"

        fun pending(ctx: Context, source: Intent, action: String): PendingIntent {
            val i = Intent(ctx, CallActionReceiver::class.java).setAction(action)
                .setData(source.data).putExtras(source)
            return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE)
        }

        /**
         * Ответ на вызов. Приоритетный звонок — accept/decline.
         * Торги — «Беру» отправляет отклик по обычной цене, «Отклонить» — отказ от торгов.
         */
        fun respond(ctx: Context, orderId: String, accept: Boolean, auction: Boolean = false, onDone: ((Boolean) -> Unit)? = null) {
            if (auction) {
                if (accept) {
                    Session.post(ctx, "/api/orders/$orderId/offers") { ok, code ->
                        Handler(Looper.getMainLooper()).post {
                            val text = when {
                                ok -> "Отклик отправлен — ждём выбора клиента"
                                code == 409 -> "Клиент уже выбрал исполнителя"
                                else -> "Не получилось — проверьте интернет"
                            }
                            Toast.makeText(ctx, text, Toast.LENGTH_LONG).show()
                            if (ok) MainActivity.emit("callAction", mapOf("orderId" to orderId, "action" to "offer", "handled" to "true"))
                            onDone?.invoke(ok)
                        }
                    }
                } else {
                    Session.delete(ctx, "/api/orders/$orderId/offers") { ok, _ -> onDone?.invoke(ok) }
                }
                return
            }
            val path = if (accept) "/api/orders/$orderId/accept" else "/api/orders/$orderId/decline"
            Session.post(ctx, path) { ok, code ->
                Handler(Looper.getMainLooper()).post {
                    if (accept && ok) {
                        ctx.startActivity(Intent(ctx, MainActivity::class.java).apply {
                            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                            putExtra(MainActivity.EXTRA_PATH, "order/$orderId")
                        })
                    } else if (accept) {
                        val text = if (code == 409) "Заявку уже забрали или время вышло" else "Не получилось — проверьте интернет"
                        Toast.makeText(ctx, text, Toast.LENGTH_LONG).show()
                    }
                    if (ok) MainActivity.emit("callAction", mapOf("orderId" to orderId, "action" to if (accept) "accept" else "decline", "handled" to "true"))
                    onDone?.invoke(ok)
                }
            }
        }
    }
}
