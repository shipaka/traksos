package ru.traksos.minidiagnostic

/** Used only when the user explicitly starts another J1939 read on an open
 * link. A late *1, protocol name or DM1 cannot serve as the status barrier. */
internal object CdpJ1939Recovery {
    fun needsSync(last:CdpJ1939BenchReport):Boolean = when(last.transportFailure) {
        "RESPONSE_TIMEOUT" -> true
        "IDENTITY_OR_FIRMWARE_UNCONFIRMED" -> last.identity.failure == "TIMEOUT"
        null -> last.reference?.closeConfirmed == false
        else -> false
    }

    private val idle = Regex("""\*0 [0-9]{4}""")
    fun synchronize(ask:(String)->String):Boolean =
        idle.matches(ask("*203")) && ask("*607") == "*1" && idle.matches(ask("*203"))
}
