package ru.traksos.minidiagnostic

// Journal terminal classification only. No link state or ECU authorization.
internal object MiniSppJournalOutcome {
    fun stop(retained: Boolean, reason: String): String {
        if (retained) return reason
        return when (reason) {
            "LINK_LOST", "BLUETOOTH_UNAVAILABLE", "SERVICE_STOPPED", "FAILED" -> "FAILED"
            else -> "CANCELLED"
        }
    }
}
