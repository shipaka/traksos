package ru.traksos.minidiagnostic

/** A background transition is not evidence that Bluetooth has disconnected.
 * Keep only the already-started bounded read-only vehicle J1939 session.
 * The caller still owns cancellation, socket fencing, deadlines, and journal. */
internal object MiniReadLifecycle {
    fun keepOnBackground(mode:String,busy:Boolean)=busy && mode=="j1939pilot"

    fun routeEvents(route:CdpJ1939Route,field:CdpFieldOutcome,report:CdpJ1939BenchReport):List<String>{
        val result="J1939_RESULT_"+route.name+"_"+field.stage.name
        val failures=listOfNotNull(report.transportFailure,report.reference?.failure)
        // Do not write free-form input or overflow the existing EVENT grammar.
        val failure=failures.map{reason->
            val safe=reason.takeIf{it.matches(Regex("[A-Z0-9_]{1,39}"))} ?: "OTHER"
            ("J1939_FAILURE_"+route.name+"_"+safe).take(64)
        }.distinct()
        return listOf(result,"J1939_RESULT_"+route.name+"_CLOSE_"+if(field.closeAcknowledged)"OK" else "UNCONFIRMED")+failure
    }
}
