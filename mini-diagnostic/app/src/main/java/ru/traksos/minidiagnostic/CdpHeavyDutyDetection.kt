package ru.traksos.minidiagnostic

// Offline interpretation of the original application's HeavyDuty selection
// results. This does not select physical pins, authorize or transmit commands.
internal enum class CdpHeavyDutyFamily { J1939, ISO15765, WWH_OBD }
internal data class CdpHeavyDutyProtocol(val family: CdpHeavyDutyFamily,
    val idBits: Int, val bitrateKbps: Int?)
internal sealed interface CdpHeavyDutyDecision {
    object SelectionRequested : CdpHeavyDutyDecision
    object InitializationRejected : CdpHeavyDutyDecision
    object Unknown : CdpHeavyDutyDecision
    data class Detected(val protocol: CdpHeavyDutyProtocol) : CdpHeavyDutyDecision
}
internal object CdpHeavyDutyDetection {
    // These are already normalized logical replies from a recorded exchange.
    fun prepare(reply: String): CdpHeavyDutyDecision = when (reply) {
        "1" -> CdpHeavyDutyDecision.SelectionRequested
        "0" -> CdpHeavyDutyDecision.InitializationRejected
        else -> CdpHeavyDutyDecision.Unknown
    }
    private val protocols = buildMap {
        put("SAE J1939-21", CdpHeavyDutyProtocol(CdpHeavyDutyFamily.J1939,29,null))
        for (bits in listOf(11,29)) for (rate in listOf(250,500)) {
            put("ISO 15765-4 (CAN $bits-$rate)",CdpHeavyDutyProtocol(CdpHeavyDutyFamily.ISO15765,bits,rate))
            put("ISO 27145-4 (CAN $bits-$rate)",CdpHeavyDutyProtocol(CdpHeavyDutyFamily.WWH_OBD,bits,rate))
        }
    }
    fun selection(reply: String): CdpHeavyDutyDecision = protocols[reply]
        ?.let { CdpHeavyDutyDecision.Detected(it) } ?: CdpHeavyDutyDecision.Unknown
}
