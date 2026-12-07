package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesAsamExpandedReferenceTest {
    @Test fun exactPinSearchAndScope(){
        val a=MercedesAsamReference
        assertEquals(189,a.pins.size)
        assertEquals(189,a.pins.distinctBy{it.connector to it.pin}.size)
        assertEquals(1,a.search("X10/22").size)
        assertTrue(a.search("X1").all{it.connector=="X1"})
        assertTrue(a.search("X10/2").isEmpty())
        assertEquals(1,a.search("X2/3").size)
        assertEquals(22,a.search("X10.52/22").single().pin)
        assertTrue(a.search("X3 3").single().purpose.contains("ближнего"))
        assertTrue(a.search("X10 5").isEmpty())
        assertTrue(a.search("X12 31").single().purpose.contains("Корректор"))
        assertTrue(a.search("x3").any{it.pin==1})
        assertTrue(a.search("импульсное").any{it.connector=="X10"&&it.pin==22})
        assertTrue(a.search("\u0000").isEmpty())
        assertTrue(a.guidance.any{it.contains("0,7 А")})
        assertFalse(a.candidate("Mercedes-Benz","Actros 4"))
        assertFalse(a.candidate("Mercedes-Benz","Atego 3"))
    }
    @Test fun fifthGenerationNamesAreNotFaultCodeOrLiveEvidence(){
        val r=MiniModelCoverageIndex.forTruck("Mercedes-Benz","Actros 5")
        assertTrue(r.named.any{it.name=="A3a CPC5"})
        assertTrue(r.named.any{it.name=="A7 ASAM"})
        assertTrue(r.named.any{it.name.contains("715.352")})
        assertEquals(0,r.scopedManualCodes)
        assertFalse(r.liveVerified)
        assertTrue(MiniModelCoverageIndex.forTruck("Mercedes-Benz","Actros 4").named.none{it.id.startsWith("mb-gen5-")})
    }
}
