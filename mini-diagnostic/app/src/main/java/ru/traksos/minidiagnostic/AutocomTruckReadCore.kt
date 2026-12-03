package ru.traksos.minidiagnostic

// Standard protocol layer only. Not a CDP+ command encoder or physical bus selector.
// A future hardware binding must establish the exact VCI firmware, cable, channel,
// addressing and teardown. No connection or send operation is exposed here.
internal enum class TruckReadMode { J1939_ACTIVE, J1939_PREVIOUS, UDS_DTC }
internal data class StandardCanRequest(val id: Int, val payload: List<Int>)
internal object AutocomTruckReadCore {
    // SAE J1939 Request PGN 59904, destination-specific DM2 request.
    // Source address must be assigned by the validated transport, not guessed.
    fun dm2Request(source: Int, destination: Int): StandardCanRequest? {
        if (source !in 0..253 || destination !in 0..253 || source == destination) return null
        return StandardCanRequest(0x18EA0000 or (destination shl 8) or source,
            listOf(0xCB,0xFE,0x00))
    }

    // Default-session UDS ReadDTCInformation, reportDTCByStatusMask.
    // No session change, security access, clear or write.
    fun udsRequest(mask: Int): List<Int>? =
        if (mask in 1..255) listOf(0x19,0x02,mask) else null

    fun decode(mode: TruckReadMode, hex: String, source: String = ""): TruckReview {
        val protocol = when (mode) {
            TruckReadMode.J1939_ACTIVE -> TruckOfflineProtocol.DM1
            TruckReadMode.J1939_PREVIOUS -> TruckOfflineProtocol.DM2
            TruckReadMode.UDS_DTC -> TruckOfflineProtocol.UDS
        }
        return TruckOfflineReview.decode(protocol,hex,source)
    }

    // J1939 DM1 is normally broadcast; observe without soliciting a vehicle response.
    // This parser requires a separate complete normalized capture per physical bus.
    fun decodeCan(capture: String): TruckReview =
        TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,capture)
}
