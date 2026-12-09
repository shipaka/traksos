package ru.traksos.app

/** Navigation hints only. All protected reads still use the current server session. */
internal object NormalPushRoute {
    private val idPattern = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    fun destination(data: Map<String, String>): String {
        fun id(key: String) = data[key]?.takeIf { idPattern.matches(it) }
        // Some ECU alerts also carry the source order; the specific case wins.
        id("handoffId")?.let { return "ecu-handoff/$it" }
        id("ticketId")?.let { return "support/$it" }
        id("shopOrderId")?.let { return "shop-notice/$it" }
        id("bookingId")?.let { return "booking/$it" }
        id("orderId")?.let { return "order/$it" }
        // requestId is shared by several different service kinds; never guess
        // insurance from an arbitrary UUID or interpret an external URL.
        return "notifications"
    }
}
