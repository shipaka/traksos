package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomSupportReportTest {
    private val rows=listOf(BenchMetaObservation(BenchMetaKey.DEVICE,"CDP+",null),
        BenchMetaObservation(BenchMetaKey.SERIAL,"123456789",null),
        BenchMetaObservation(BenchMetaKey.FIRMWARE,"1622",null),
        BenchMetaObservation(BenchMetaKey.VOLTAGE,"2415",1))
    @Test fun comparisonIncludedAndSerialOmitted(){
        val bt=AutocomLiveComparison.complete(rows)!!
        val usb=bt.copy(transport=BenchCaptureTransport.USB)
        val r=AutocomSupportReport.render(2,"metadata",MiniBenchOutcome.SPP_CONNECTED,bt,usb,
            AutocomBenchComparison.compare(usb,bt),"observed 123456789")
        assertTrue(r.contains("MATCHING_OBSERVATIONS"))
        assertTrue(r.contains("Firmware candidate: 1622"))
        assertFalse(r.contains("123456789"))
        assertTrue(r.contains("ECU read: NOT_PERFORMED"))
    }
    @Test fun failedProbeNeverClaimsComparison(){
        val r=AutocomSupportReport.render(2,"metadata",MiniBenchOutcome.FAILED,null,null,null,"TIMEOUT")
        assertTrue(r.contains("NOT_PERFORMED"))
        assertTrue(r.contains("TIMEOUT"))
        assertTrue(r.contains("Vehicle communication: NOT_VERIFIED"))
    }
}
