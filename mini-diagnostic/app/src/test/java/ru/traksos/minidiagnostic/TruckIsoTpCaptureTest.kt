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
    @Test fun physicalAddressPairsAreEvidenceOnly(){
        val r=TruckIsoTpCapture.review("0 18DAAA55 02 19 02\n1 18DA55AA 03 59 02 FF","18DA55AA")
        assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        assertTrue(r.details.any{it.contains("обратный адрес (кандидат): кадров 1")})
        assertTrue(r.details.any{it.contains("совпадение адресов не доказывает")})
        val missing=TruckIsoTpCapture.review("0 18DAAA55 02 19 02","18DA55AA")
        assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,missing.outcome)
        assertTrue(missing.details.any{it.contains("обратный адрес (кандидат): кадров 1")})
    }
    @Test fun reciprocalHintDoesNotMixPriorityOrAddressingMode(){
        val wrong="0 1CDAAA55 02 19 02\n1 18DBAA55 02 19 02\n2 18DA55AA 03 59 02 FF"
        val r=TruckIsoTpCapture.review(wrong,"18DA55AA")
        assertTrue(r.details.any{it.contains("обратный адрес (кандидат): кадров 0")})
        val priority=TruckIsoTpCapture.review("0 1CDAAA55 02 19 02\n1 1CDA55AA 03 59 02 FF","1CDA55AA")
        assertTrue(priority.details.any{it.contains("обратный адрес (кандидат): кадров 1")})
        val other=TruckIsoTpCapture.review("0 1F4055AA 03 59 02 FF","1F4055AA")
        assertFalse(other.details.any{it.contains("обратный адрес")})
    }
    @Test fun javaHelperOnlyMatchesExistingValidPhysicalIds(){
        assertTrue(CdpCanAddressEvidence.swappedPair(0x18DA55AA,true,0x18DAAA55,true))
        assertFalse(CdpCanAddressEvidence.swappedPair(0x18DA55AA,false,0x18DAAA55,true))
        assertFalse(CdpCanAddressEvidence.swappedPair(0x18DA55AA,true,0x1CDAAA55,true))
        assertFalse(CdpCanAddressEvidence.swappedPair(0x18DA5555,true,0x18DA5555,true))
        assertFalse(CdpCanAddressEvidence.physicalShape(0x38DA55AA,true))
        assertFalse(CdpCanAddressEvidence.physicalShape(0x18DB55AA,true))
    }
}
