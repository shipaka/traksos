package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ChinaLabelResearchTest {
    @Test fun ambiguousSpokenNameDoesNotChooseWabcoOrInventBrand(){
        for(s in listOf("Tepsee","Тепси","тэпсе","tepse")){
            assertTrue(ChinaLabelResearch.unresolvedName(s))
            assertTrue(ModuleSearch.find(s).isEmpty())
        }
        assertFalse(ChinaLabelResearch.unresolvedName("WABCO TEBS E"))
        assertTrue(ModuleSearch.find("WABCO TEBS E").any{it.id=="zf-tebs-e"})
        assertEquals(ResearchStage.CANDIDATE,CoverageRoadmap.byId("kormee-research")?.stage)
    }
    @Test fun nonEcuNumbersRemainSeparate(){
        for(a in ChinaLabelResearch.accessories){
            assertEquals(a,ChinaLabelResearch.accessory(a.part))
            assertTrue(ModuleSearch.find(a.part).isEmpty())
            assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,a.part).isEmpty())
            assertTrue(CatalogModuleParts.targetIds(a.part).isEmpty())
        }
        assertEquals("36302900020",ChinaLabelResearch.accessory("363 029 00020")?.part)
        assertNull(ChinaLabelResearch.accessory("36302900021"))
    }
    @Test fun realSorlAssemblyIsNotTheTesterOrTebs(){
        val r=MiniPartCatalog.lookup(VehicleKind.TRAILER,"35503100090").single()
        assertEquals(PartRole.ASSEMBLY,r.role)
        assertEquals("TABS+RSS",r.family)
        assertEquals(PartEvidence.OEM,r.evidence)
        assertEquals("sorl-trailer-abs",ModuleSearch.find(r.part).single().id)
        assertEquals("sorl-research",ModuleSearch.find("35682030050").single().id)
    }
}
