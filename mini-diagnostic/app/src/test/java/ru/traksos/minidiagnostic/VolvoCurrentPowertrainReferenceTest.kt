package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoCurrentPowertrainReferenceTest {
    @Test fun exactModelLinksAndNoIo(){
        val rows=VolvoCurrentPowertrainReference.entries
        assertEquals(16,rows.size)
        assertTrue(rows.all{it.type==TruckReferenceType.POWERTRAIN_FAMILY})
        assertTrue(rows.all{it.source.startsWith("https://www.volvotrucks.com/")})
        val c=TruckFamilyReferenceCatalog
        assertTrue(c.modelReferences("Volvo","FH16 Aero",TruckSystem.ENGINE).any{it.name=="D17 780"})
        assertFalse(c.modelReferences("Volvo","FH",TruckSystem.ENGINE).any{it.name.startsWith("D17")})
        assertTrue(c.modelReferences("Volvo","FH Aero Electric",TruckSystem.ENGINE).isEmpty())
        assertTrue(c.modelReferences("Volvo","FE Electric",TruckSystem.TRANSMISSION).any{it.name.contains("2-ступенчатая")})
        assertTrue(c.modelReferences("Volvo","FL",TruckSystem.TRANSMISSION).isEmpty())
        for(model in listOf("FH Electric","FH Aero Electric","FM Electric","FMX Electric","FM Low Entry","FE Electric","FL Electric")){
            val coverage=MiniModelCoverageIndex.forTruck("Volvo",model)
            assertTrue(coverage.hasLinkedEvidence)
            assertEquals(0,coverage.scopedManualCodes)
            assertFalse(coverage.liveVerified)
            assertTrue(coverage.named.any{it.name=="Защита высоковольтной системы"})
        }
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
