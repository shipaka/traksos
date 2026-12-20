package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class IvecoWorkshopR1Test {
    @Test fun preservesAndExtendsIvecoSelection() {
        val models=TruckCatalog.candidates.single{it.maker=="IVECO"}.families
        assertEquals(99,models.size)
        assertTrue(IvecoWorkshopR1.choices.all{it in models})
        assertTrue(MiniTruckRegistry.observed.single{it.maker=="IVECO"}.families.all{old->models.any{it.equals(old,true)}})
    }
    @Test fun dailyDoesNotInheritAcrossGenerations() {
        fun systems(model:String)=IvecoWorkshopR1.entries.filter{model in it.families}.map{it.name}
        assertTrue("EDC 17" in systems("Daily (2019–2021)"))
        assertTrue("ASM Wabco (K-line)" in systems("Daily (2021–2024)"))
        assertTrue("EDC MD1" in systems("Daily (2024+)"))
        assertFalse("ASM Wabco (K-line)" in systems("Daily (2024+)"))
        for(label in listOf("Daily","Daily 50C","eDaily")) assertTrue(systems(label).isEmpty())
    }
    @Test fun exactGenerationAndControllerScope() {
        val refs=IvecoWorkshopR1.entries
        assertEquals(57,refs.size)
        assertEquals(refs.size,refs.map{it.id}.distinct().size)
        assertTrue(refs.all{it.maker=="IVECO" && it.families.size==1 && it.source.startsWith("https://")})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("IVECO","EuroStar LD Cursor",TruckSystem.ENGINE).any{it.name=="EDC MS6.2"})
        assertTrue(TruckFamilyReferenceCatalog.modelReferences("IVECO","S-Way (2019–2025)",TruckSystem.ENGINE).any{it.name=="EDC MD1"})
        assertFalse(TruckFamilyReferenceCatalog.modelReferences("IVECO","S-Way (2024+)",TruckSystem.ENGINE).any{it.name=="EDC MS6.2"})
        assertEquals(40,MiniModelCoverageIndex.forTruck("IVECO","EuroStar LD Cursor").scopedManualCodes)
        assertEquals(40,MiniModelCoverageIndex.forTruck("IVECO","EuroTrakker MP Cursor").scopedManualCodes)
        assertEquals(0,MiniModelCoverageIndex.forTruck("IVECO","EuroStar LD").scopedManualCodes)
        assertEquals(0,MiniModelCoverageIndex.forTruck("IVECO","S-Way (2019–2025)").scopedManualCodes)
        assertFalse(MiniModelCoverageIndex.forTruck("IVECO","EuroStar LD Cursor").liveVerified)
    }
}
