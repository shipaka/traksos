package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class Iveco30RouteEvidenceTest {
    private val route = CdpJ1939Route.CAN_6_14_250
    private fun report(reply: String?, attempted: Boolean = true) = CdpJ1939ReferenceReport(
        if (attempted) listOf(CdpJ1939ReferenceStep(route.initCommand, reply)) else emptyList(),
        emptyMap(), "INIT_UNCONFIRMED", true
    )

    @Test fun v6NegativeIsNotBluetoothTimeout() {
        val r = report("!")
        assertEquals(Iveco30RouteEvidence.InitOutcome.ADAPTER_NEGATIVE, Iveco30RouteEvidence.classify(r, route))
        assertTrue(Iveco30RouteEvidence.failureLines(r, route).first().contains("*!"))
        assertTrue(Iveco30RouteEvidence.failureLines(r, route).last().contains("11/12"))
        assertTrue(r.results.isEmpty())
    }

    @Test fun exactReplyAndRouteRequired() {
        assertEquals(Iveco30RouteEvidence.InitOutcome.ACK, Iveco30RouteEvidence.classify(report("2"), route))
        assertEquals(Iveco30RouteEvidence.InitOutcome.NO_REPLY, Iveco30RouteEvidence.classify(report(null), route))
        assertEquals(Iveco30RouteEvidence.InitOutcome.OTHER_REPLY, Iveco30RouteEvidence.classify(report("!!"), route))
        assertEquals(Iveco30RouteEvidence.InitOutcome.NOT_ATTEMPTED, Iveco30RouteEvidence.classify(report("!", false), route))
        assertEquals(Iveco30RouteEvidence.InitOutcome.NOT_ATTEMPTED, Iveco30RouteEvidence.classify(report("!"), CdpJ1939Route.CAN_3_11_250))
        assertTrue(Iveco30RouteEvidence.failureLines(report(null), route).isEmpty())
    }
}
