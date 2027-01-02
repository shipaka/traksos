package ru.traksos.app

import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/** Только предложение по конкретной заявке. Назначение подтверждает сервер. */
internal class IncomingCall private constructor(
    val orderId: String,
    val ringUntil: Long,
    val auction: Boolean,
) {
    // Одинаковая заявка заменяет своё уведомление. В URI и журнал уведомлений
    // не выносим идентификатор заказа или содержимое вызова.
    val tag = "call:" + UUID.nameUUIDFromBytes(orderId.toByteArray())
    val stamp = "$ringUntil:" + if (auction) "auction" else "priority"
    val answeredStamp = "$ringUntil:answered"

    fun shouldNotify(previous: String?, now: Long) =
        ringUntil - now > 1_000 && ringUntil > deadline(previous)

    fun isCurrent(current: String?, now: Long) = now < ringUntil && current == stamp

    companion object {
        private val uuid = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        private val utc = Regex("""[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z""")

        fun deadline(stamp: String?): Long = stamp?.substringBefore(':')?.toLongOrNull() ?: 0L

        fun fromPush(data: Map<String, String>): IncomingCall? {
            val value = data["ringUntil"]?.takeIf(utc::matches) ?: return null
            // orders.ts и auction.ts передают Date.toISOString(). Строгий UTC
            // без java.time, который недоступен на Android 7 (API 24 и 25).
            val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("UTC")
                isLenient = false
            }
            val until = format.parse(value, ParsePosition(0))?.time ?: return null
            val auction = when (data["auction"]) {
                null, "false" -> false
                "true" -> true
                else -> return null
            }
            return fromFields(data["orderId"], until, auction)
        }

        fun fromFields(id: String?, until: Long, auction: Boolean): IncomingCall? {
            val orderId = id?.lowercase(Locale.US)?.takeIf(uuid::matches) ?: return null
            if (until <= 0) return null
            return IncomingCall(orderId, until, auction)
        }
    }
}
