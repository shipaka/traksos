package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReportHistoryTest {
    private fun report(id:String,origin:MiniCaptureOrigin=MiniCaptureOrigin.UNKNOWN)=MiniReportHistory.create(
        id,1,VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,AutocomRecordedFormat.UDS,origin,"5902FF12345601","")
    @Test fun sameParserRegardlessOfDeclaredAdapter() {
        val a=report("a",MiniCaptureOrigin.TRAKSOS)
        val b=report("b",MiniCaptureOrigin.AUTOCOM)
        assertEquals(a.details,b.details)
        assertEquals(AutocomRecordedOutcome.DECODED,a.outcome)
        assertNotEquals(a.origin,b.origin)
        assertEquals(MiniCaptureOrigin.UNKNOWN,report("c").origin)
    }
    @Test fun malformedReportNotConfusedWithEmptyResult() {
        val a=MiniReportHistory.create("bad",1,VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,
            AutocomRecordedFormat.UDS,MiniCaptureOrigin.UNKNOWN,"00","")
        assertEquals(AutocomRecordedOutcome.REJECTED,a.outcome)
    }
    @Test fun newestFirstAndBounded() {
        var rows=emptyList<MiniRecordedReport>()
        repeat(MiniReportHistory.LIMIT+5){rows=MiniReportHistory.add(rows,report(it.toString()))}
        assertEquals(MiniReportHistory.LIMIT,rows.size)
        assertEquals((MiniReportHistory.LIMIT+4).toString(),rows.first().id)
        assertEquals("5",rows.last().id)
        assertEquals(MiniReportHistory.LIMIT,MiniReportHistory.add(rows,report("10")).size)
        assertEquals("10",MiniReportHistory.add(rows,report("10")).first().id)
        assertEquals(0,MiniReportHistory.lastPage(0))
        assertEquals(0,MiniReportHistory.lastPage(20))
        assertEquals(1,MiniReportHistory.lastPage(21))
        assertEquals(9,MiniReportHistory.lastPage(200))
    }
    @Test fun invalidRouteCannotEnterHistory() {
        assertFalse(MiniReportHistory.valid(report("a").copy(route=AutocomRecordedRoute.TRAILER_FRONT)))
    }
    @Test fun summariesLimitedAndCommandsDisabled() {
        assertFalse(MiniReportHistory.valid(report("a").copy(details=listOf("x".repeat(401)))))
        MiniAdapterKind.entries.forEach { assertFalse(MiniAdapterPolicy.liveReadAllowed(it)) }
    }
}
