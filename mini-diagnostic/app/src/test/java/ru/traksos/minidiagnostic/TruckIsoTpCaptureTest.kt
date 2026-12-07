package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckIsoTpCaptureTest {
    private val first="0 7E8 10 0B 59 02 FF 12 34 56"
    private val last="10 7E8 21 01 22 33 44 01"
    @Test fun assemblesMultiFrameReport() {
        val r=TruckIsoTpCapture.review(first+"\n"+last,"7E8")
        assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        assertTrue(r.details.any{it.contains("123456")})
        assertTrue(r.details.any{it.contains("223344")})
    }
    @Test fun interleavedEcusStaySeparate() {
        val r=TruckIsoTpCapture.review(first+"\n5 7E9 07 59 02 FF AA BB CC 01\n"+last,"7E8,7E9")
        assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        assertTrue(r.details.any{it.contains("CAN 7E8")})
        assertTrue(r.details.any{it.contains("CAN 7E9")})
    }
    @Test fun noCrossAddressAssembly() {
        val r=TruckIsoTpCapture.review(first+"\n"+last.replace("7E8","7E9"),"7E8,7E9")
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertFalse(r.details.any{it.contains("123456")})
    }
    @Test fun wrongSequenceTimeoutAndIncompleteStayPartial() {
        assertEquals(AutocomRecordedOutcome.PARTIAL,TruckIsoTpCapture.review(first+"\n"+last.replace("21 ","22 "),"7E8").outcome)
        assertEquals(AutocomRecordedOutcome.PARTIAL,TruckIsoTpCapture.review(first+"\n"+last.replace("10 ","1000 "),"7E8").outcome)
        assertEquals(AutocomRecordedOutcome.PARTIAL,TruckIsoTpCapture.review(first,"7E8").outcome)
    }
    @Test fun explicitIdsAndStrictInput() {
        assertEquals(AutocomRecordedOutcome.REJECTED,TruckIsoTpCapture.review(first,"").outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,TruckIsoTpCapture.review(first,"7E8,7E8").outcome)
        assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,TruckIsoTpCapture.review(first+"\n"+last,"7E9").outcome)
        assertEquals(AutocomRecordedOutcome.REJECTED,TruckIsoTpCapture.review(first+"\n"+last.replace("10 ","-1 "),"7E8").outcome)
    }
    @Test fun missingSelectedAddressPreventsCompleteCombinedReview(){
        val r=TruckIsoTpCapture.review(first+"\n"+last,"7E8,7E9")
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertTrue(r.details.any{it.contains("CAN 7E9 · кадров: 0")&&it.contains("адрес отсутствует")})
        assertTrue(r.details.any{it.contains("CAN 7E8 · кадров: 2; списков DTC: 1")})
        assertTrue(r.details.any{it.contains("123456")})
    }
    @Test fun standardAndExtendedIdsAreDistinct(){
        val r=TruckIsoTpCapture.review("0 7E8 03 59 02 FF","7E8,000007E8")
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertTrue(r.details.any{it.contains("CAN 000007E8 · кадров: 0")})
        assertTrue(r.details.any{it.contains("CAN 7E8 · кадров: 1; списков DTC: 1")})
    }
    @Test fun pendingAndCountOnlyAreNotDtcLists(){
        val r=TruckIsoTpCapture.review("0 7E8 03 7F 19 78\n1 7E9 06 59 01 FF 01 00 01","7E8,7E9")
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertTrue(r.details.any{it.contains("CAN 7E8 · кадров: 1; списков DTC: 0; неполных/иных результатов: 1")})
        assertTrue(r.details.any{it.contains("CAN 7E9 · кадров: 1; списков DTC: 0; неполных/иных результатов: 1")})
    }
}
