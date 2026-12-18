package ru.traksos.minidiagnostic

// Standard J1939 read workflow, separate from the unverified CDP+ wire binding.
// Implementations must provide complete payloads, validated bus provenance and
// finite I/O deadlines. There is deliberately no physical binding in this file.
internal data class J1939ReadPayload(val pgn:Int,val source:Int,val bytes:ByteArray)
internal interface J1939ReadPort {
    // Must already be configured for the documented ECU and correct cable.
    // Returns a complete observation or null on timeout; no synthetic zero DTCs.
    fun observeActive(source:Int):J1939ReadPayload?
    fun requestPrevious(request:StandardCanRequest):J1939ReadPayload?
    // Close the vehicle session, not just the host socket.
    fun close():Unit
}
internal enum class J1939ReadOutcome {
    COMPLETE, PARTIAL, NO_RESPONSE, REJECTED, CANCELLED, TRANSPORT_ERROR, CLOSE_FAILED
}
internal data class J1939ReadSessionResult(
    val outcome:J1939ReadOutcome,val active:TruckDm?,val previous:TruckDm?,
    val notes:List<String>
)
internal object J1939ReadSession {
    // Caller owns the validated, already-open transport. Cancellation is
    // cooperative; a blocking transport must enforce its own deadline.
    fun run(port:J1939ReadPort, tester:Int, ecu:Int,
        running:()->Boolean={true}):J1939ReadSessionResult {
        var active:TruckDm?=null
        var previous:TruckDm?=null
        var outcome=J1939ReadOutcome.REJECTED
        val notes=mutableListOf<String>()
        fun decode(payload:J1939ReadPayload?,kind:TruckDmKind):TruckDm? {
            if(payload==null) { notes.add(kind.name+": NO_RESPONSE");return null }
            if(payload.source!=ecu || payload.pgn!=kind.pgn) {
                notes.add(kind.name+": WRONG_SOURCE_OR_PGN");return null
            }
            return TruckJ1939.decode(payload.pgn,payload.source,payload.bytes)
                .also { if(it==null)notes.add(kind.name+": INVALID_PAYLOAD") }
        }
        try {
            val request=AutocomTruckReadCore.dm2Request(tester,ecu)
            if(request==null)notes.add("INVALID_ADDRESS")
            else if(!running())outcome=J1939ReadOutcome.CANCELLED
            else {
                val activePayload=port.observeActive(ecu)
                val activeAccepted=running()
                if(activeAccepted) active=decode(activePayload,TruckDmKind.ACTIVE)
                if(!activeAccepted || !running()) {
                    active=null
                    outcome=J1939ReadOutcome.CANCELLED
                }
                else {
                    val previousPayload=port.requestPrevious(request)
                    val previousAccepted=running()
                    if(previousAccepted) previous=decode(previousPayload,TruckDmKind.PREVIOUS)
                    outcome=when {
                        !previousAccepted || !running()->{
                            previous=null
                            J1939ReadOutcome.CANCELLED
                        }
                        active!=null && previous!=null->J1939ReadOutcome.COMPLETE
                        active!=null || previous!=null->J1939ReadOutcome.PARTIAL
                        notes.all{it.endsWith("NO_RESPONSE")}->J1939ReadOutcome.NO_RESPONSE
                        else->J1939ReadOutcome.REJECTED
                    }
                }
            }
        } catch (_:Exception) {
            outcome=J1939ReadOutcome.TRANSPORT_ERROR
            notes.add("TRANSPORT_ERROR")
        } finally {
            try { port.close() } catch (_:Exception) {
                outcome=J1939ReadOutcome.CLOSE_FAILED
                notes.add("CLOSE_FAILED")
            }
        }
        return J1939ReadSessionResult(outcome,active,previous,notes.toList())
    }
}
