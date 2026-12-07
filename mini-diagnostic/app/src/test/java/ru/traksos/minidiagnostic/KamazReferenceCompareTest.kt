package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KamazReferenceCompareTest {
    private val dm = "0 18FECA03 00 FF 9D 00 03 01 FF FF"
    private val empty = "0 18FECA03 00 00 00 00 00 00 FF FF"
    private fun compare(reference: String = "SPN 157 FMI 3", capture: String = dm,
        source: Int = 3, kind: TruckDmKind = TruckDmKind.ACTIVE, declaredEmpty: Boolean = false) =
        KamazReferenceCompare.compare(reference,declaredEmpty,capture,source,kind)

    @Test fun matchingAndDifferentAreDistinct() {
        assertEquals(KamazCompareOutcome.MATCHING_OBSERVATIONS,compare().outcome)
        val r = compare(reference = "SPN 160 FMI 4")
        assertEquals(KamazCompareOutcome.DIFFERENT,r.outcome)
        assertTrue(r.details.any { it.contains("Только штатный прибор: SPN 160") })
        assertTrue(r.details.any { it.contains("Только запись CAN: SPN 157") })
    }
    @Test fun sourceAndStatusMustMatch() {
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(source=0).outcome)
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(kind=TruckDmKind.PREVIOUS).outcome)
        assertEquals(KamazCompareOutcome.MATCHING_OBSERVATIONS,compare(
            capture=dm.replace("18FECA03","18FECB03"),kind=TruckDmKind.PREVIOUS).outcome)
    }
    @Test fun explicitEmptyIsNotMissingData() {
        assertEquals(KamazCompareOutcome.MATCHING_OBSERVATIONS,compare(
            reference="",capture=empty,declaredEmpty=true).outcome)
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(reference="",capture=empty).outcome)
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(reference="",capture="0 18F00403 01",declaredEmpty=true).outcome)
        assertEquals(KamazCompareOutcome.DIFFERENT,compare(reference="",declaredEmpty=true).outcome)
    }
    @Test fun incompleteAndChangingObservationsNeverMatch() {
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(capture=dm+"\n1 18ECFF03 20 0A 00 02 FF CA FE 00").outcome)
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(capture=dm+"\n"+empty.replace("0 18","1 18")).outcome)
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(capture=dm.replace("03 01 FF","03 81 FF")).outcome)
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(reference="SPN 157 FMI 3\ninvalid").outcome)
    }
    @Test fun ambiguousAddressClaimsNeverMatch() {
        val claim = "0 18EEFF03 01 02 20 00 00 00 00 80"
        val moved = "1 18EEFF04 01 02 20 00 00 00 00 80"
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(capture=claim+"\n"+moved+"\n"+dm.replace("0 18","2 18")).outcome)
        val cannotClaim = "1 18EEFFFE 01 02 20 00 00 00 00 80"
        assertEquals(KamazCompareOutcome.INCOMPLETE,compare(capture=claim+"\n"+cannotClaim+"\n"+dm.replace("0 18","2 18")).outcome)
        assertEquals(KamazCompareOutcome.MATCHING_OBSERVATIONS,compare(capture="(1.0) can0 18FECA03#00FF9D000301FFFF").outcome)
    }
}
