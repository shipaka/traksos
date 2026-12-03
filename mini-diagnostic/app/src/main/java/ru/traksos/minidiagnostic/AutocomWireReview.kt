package ru.traksos.minidiagnostic

// Observed CDP+ ASCII envelope, offline classification only.
// Numeric command groups do not establish safe hardware semantics.
internal enum class AutocomWireKind {
    METADATA, SESSION_CANDIDATE, CHANNEL_CANDIDATE, PERIODIC_CANDIDATE,
    ECU_CANDIDATE, PARAMETER_REPLY, ADAPTER_STATUS, ADAPTER_ERROR, UNKNOWN
}
internal data class AutocomWireRecord(val tx: Boolean, val kind: AutocomWireKind, val length: Int)
internal data class AutocomWireReviewResult(val records: List<AutocomWireRecord>, val invalid: Int,
    val incomplete: Boolean)
internal class AutocomWireReview {
    private val pending = Array(2) { StringBuilder() }
    private val discard = BooleanArray(2)
    private val records = mutableListOf<AutocomWireRecord>()
    private var invalid = 0
    private var total = 0
    private var limited = false

    // Direction streams remain separate. No transmission, no raw trace persistence.
    fun feed(tx: Boolean, bytes: ByteArray) {
        if (limited) return
        if (bytes.size > 65536 - total) { limited = true; return }
        total += bytes.size
        val i = if (tx) 0 else 1
        val b = pending[i]
        for (byte in bytes) {
            val n = byte.toInt() and 255
            if (n == 13) {
                if (!discard[i] && b.length >= 2 && b[0] == '*') {
                    if (records.size >= 512) { limited = true; return }
                    val s = b.toString()
                    val k = if (tx) classify(s) else when(CdpReplyParser.parse(s+"\r")) {
                        is CdpReply.Parameter -> AutocomWireKind.PARAMETER_REPLY
                        is CdpReply.AdapterStatus -> AutocomWireKind.ADAPTER_STATUS
                        is CdpReply.AdapterError -> AutocomWireKind.ADAPTER_ERROR
                        CdpReply.Unknown -> AutocomWireKind.UNKNOWN
                    }
                    records.add(AutocomWireRecord(tx,k,b.length+1))
                } else invalid++
                b.clear()
                discard[i] = false
            } else if (!discard[i]) {
                if (n !in 32..126 || b.length >= 1024 || (b.isEmpty() && n != 42)) {
                    b.clear()
                    discard[i] = true
                } else b.append(n.toChar())
            }
        }
    }

    fun finish() = AutocomWireReviewResult(records.toList(),invalid,
        limited || pending.any { it.isNotEmpty() } || discard.any { it })

    private fun classify(s: String): AutocomWireKind {
        return when(CdpCommandVocabulary.role(s)) {
            CdpCommandRole.METADATA -> AutocomWireKind.METADATA
            CdpCommandRole.INITIALIZATION,CdpCommandRole.SESSION -> AutocomWireKind.SESSION_CANDIDATE
            CdpCommandRole.CAN_CONFIGURATION -> AutocomWireKind.CHANNEL_CANDIDATE
            CdpCommandRole.PERIODIC -> AutocomWireKind.PERIODIC_CANDIDATE
            CdpCommandRole.TIMING,CdpCommandRole.RECEIVE_MODE,CdpCommandRole.DTC_READ,CdpCommandRole.OTHER_ECU -> AutocomWireKind.ECU_CANDIDATE
            CdpCommandRole.UNKNOWN -> {
                // Preserve historical case-insensitive offline recognition, not live authorization.
                val u=s.uppercase(java.util.Locale.ROOT)
                when {
                    BenchMetaKey.entries.any{it.command==u}->AutocomWireKind.METADATA
                    u in listOf("*60B","*60BC","*607")->AutocomWireKind.SESSION_CANDIDATE
                    u.startsWith("*668_")||u.startsWith("*66A_")->AutocomWireKind.CHANNEL_CANDIDATE
                    u.startsWith("*606")->AutocomWireKind.PERIODIC_CANDIDATE
                    u.startsWith("*608_")||u.startsWith("*609_")->AutocomWireKind.ECU_CANDIDATE
                    else->AutocomWireKind.UNKNOWN
                }
            }
        }
    }
}
